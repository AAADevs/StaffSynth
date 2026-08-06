/**
 * Bridges attendance-engine + shift-window to Prisma Attendance rows.
 * Ported logic from staffsynth-front unified-punch-ingestion + attendance-punch-processor.
 */

import { createHash } from "crypto";
import { prisma } from "../services/prisma.service";
import { AttendanceStatus, Prisma } from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";
import { fromZonedTime } from "date-fns-tz";
import logger from "../common/logger";
import { formatCompanyLocalDateTime } from "../common/company-time";
import {
  processPunch,
  computeAttendanceStatus,
  resolveStatusThresholds,
  ATTENDANCE_CONSTANTS,
  type AttendanceDayState,
  type AttendanceSessionState,
  type AttendanceState,
} from "./attendance-engine";
import { getShiftWindowForPunch } from "./shift-window.service";
import { isAttendancePayrollLocked } from "../payroll/payroll-period-lock.service";
import { isEmployeeOperational } from "../../modules/employee/employee.filters";

export interface ProcessRawPunchInput {
  id: string;
  employeeId: string;
  timestamp: Date;
  tenantId: string;
  deviceName?: string | null;
  deviceId?: string | null;
}

export interface TenantAttendanceSettings {
  timezone?: string;
  duplicatePunchWindowMinutes?: number;
  maxShiftDurationHours?: number;
  minHoursForPresent?: number;
  minHoursForHalfDay?: number;
  defaultShiftStartTime?: string;
  defaultShiftEndTime?: string;
}

type AttendancePolicyLike = {
  id: string;
  gracePeriodMinutes: number;
  lateThresholdMinutes: number;
  earlyOutThresholdMinutes: number;
  halfDayThresholdMinutes: number;
  presentThresholdMinutes: number;
  otThresholdMinutes: number;
  defaultBreakMinutes: number;
  maxShiftMinutes: number;
  requireOtApproval: boolean;
} | null;

function formatPunchLocal(timestamp: Date, timezone: string): string {
  return formatCompanyLocalDateTime(timestamp, timezone);
}

function deriveStateFromRecord(
  checkIn: string | null,
  checkOut: string | null,
): AttendanceState {
  if (!checkIn) return "NONE";
  if (!checkOut || checkOut === checkIn) return "IN";
  return "OUT";
}

function parseAttendanceLocal(value: string | null, timezone: string): Date | null {
  if (!value) return null;
  try {
    const normalized = value.includes("T") ? value : value.replace(" ", "T");
    const d = value.endsWith("Z")
      ? new Date(value)
      : fromZonedTime(normalized, timezone);
    return isNaN(d.getTime()) ? null : d;
  } catch {
    return null;
  }
}

function mapEngineStatusToPrisma(
  engineStatus: "present" | "halfday" | "absent",
  flags: { LATE?: boolean },
): AttendanceStatus {
  if (flags.LATE && engineStatus === "present") {
    return AttendanceStatus.LATE;
  }
  if (engineStatus === "halfday") return AttendanceStatus.HALF_DAY;
  if (engineStatus === "absent") return AttendanceStatus.ABSENT;
  return AttendanceStatus.PRESENT;
}

function recordToDayState(
  record: {
    checkIn: string | null;
    checkOut: string | null;
    totalHours: unknown;
    totalWorkedMinutes?: number | null;
    flags?: unknown;
  } | null,
  lastPunchAt: Date | null,
  timezone: string,
): AttendanceDayState | null {
  if (!record) return null;
  const flags = record.flags && typeof record.flags === "object"
    ? (record.flags as Record<string, unknown>)
    : {};
  const sessions = parseStoredSessions(flags.sessions, timezone);
  const clockIn = sessions[0]?.clockIn ?? parseAttendanceLocal(record.checkIn, timezone);
  const lastClosedSession = [...sessions].reverse().find((s) => s.clockOut);
  const clockOut =
    record.checkOut && record.checkOut !== record.checkIn
      ? (lastClosedSession?.clockOut ?? parseAttendanceLocal(record.checkOut, timezone))
      : null;
  const workMinutes =
    record.totalWorkedMinutes != null
      ? Number(record.totalWorkedMinutes)
      : sessions.length > 0
        ? sessions.reduce((total, session) => total + session.workedMinutes, 0)
        : Math.round(Number(record.totalHours || 0) * 60);
  return {
    state: deriveStateFromRecord(record.checkIn, record.checkOut),
    clockIn,
    clockOut,
    workMinutes,
    flags: flags as AttendanceDayState["flags"],
    sessions,
    lastPunchAt,
  };
}

function parseStoredSessions(
  raw: unknown,
  timezone: string,
): AttendanceSessionState[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((session: any) => {
      const clockIn = parseAttendanceLocal(session?.clockIn, timezone);
      const clockOut = parseAttendanceLocal(session?.clockOut, timezone);
      if (!clockIn) return null;
      const workedMinutes =
        clockOut && clockOut > clockIn
          ? Math.floor((clockOut.getTime() - clockIn.getTime()) / 60000)
          : Number(session?.workedMinutes ?? 0);
      return {
        clockIn,
        clockOut,
        workedMinutes: Math.max(0, workedMinutes),
      };
    })
    .filter(Boolean) as AttendanceSessionState[];
}

function serializeSessions(
  sessions: AttendanceSessionState[],
  timezone: string,
) {
  return sessions.map((session) => ({
    clockIn: formatPunchLocal(session.clockIn, timezone),
    clockOut: session.clockOut ? formatPunchLocal(session.clockOut, timezone) : null,
    workedMinutes: Math.max(0, session.workedMinutes),
  }));
}

function sumBreakMinutes(sessions: AttendanceSessionState[]): number {
  let total = 0;
  for (let i = 1; i < sessions.length; i++) {
    const previousOut = sessions[i - 1]?.clockOut;
    const currentIn = sessions[i]?.clockIn;
    if (!previousOut || !currentIn || currentIn <= previousOut) continue;
    total += Math.floor((currentIn.getTime() - previousOut.getTime()) / 60000);
  }
  return Math.max(0, total);
}

function resolveDailyMetrics({
  sessions,
  shiftStart,
  shiftEnd,
  graceInMinutes,
  graceOutMinutes,
  policy,
  existingApprovedOvertime,
}: {
  sessions: AttendanceSessionState[];
  shiftStart: Date;
  shiftEnd: Date;
  graceInMinutes: number;
  graceOutMinutes: number;
  policy: AttendancePolicyLike;
  existingApprovedOvertime: number;
}) {
  const completedSessions = sessions.filter((s) => s.clockOut);
  const firstIn = sessions[0]?.clockIn ?? null;
  const lastOut =
    completedSessions.length > 0
      ? completedSessions[completedSessions.length - 1].clockOut
      : null;
  const totalWorkedMinutes = sessions.reduce(
    (total, session) => total + Math.max(0, session.workedMinutes),
    0,
  );
  const actualBreakMinutes = sumBreakMinutes(completedSessions);
  const defaultBreakMinutes = policy?.defaultBreakMinutes ?? 0;
  const breakMinutes =
    completedSessions.length > 1
      ? actualBreakMinutes
      : totalWorkedMinutes > defaultBreakMinutes
        ? defaultBreakMinutes
        : 0;
  const netWorkedMinutes = Math.max(0, totalWorkedMinutes - breakMinutes);
  const lateGrace = policy?.gracePeriodMinutes ?? graceInMinutes;
  const earlyGrace = policy?.earlyOutThresholdMinutes ?? graceOutMinutes;
  const lateMinutes = firstIn
    ? Math.max(
        0,
        Math.floor((firstIn.getTime() - shiftStart.getTime()) / 60000) - lateGrace,
      )
    : 0;
  const earlyOutMinutes = lastOut
    ? Math.max(
        0,
        Math.floor((shiftEnd.getTime() - lastOut.getTime()) / 60000) - earlyGrace,
      )
    : 0;
  const otThreshold = policy?.otThresholdMinutes ?? 8 * 60;
  const overtimeMinutes = Math.max(0, netWorkedMinutes - otThreshold);
  const approvedOvertimeMinutes = Math.max(0, existingApprovedOvertime);
  const payableMinutes = policy?.requireOtApproval
    ? Math.min(netWorkedMinutes, otThreshold) + approvedOvertimeMinutes
    : netWorkedMinutes;

  return {
    breakMinutes,
    lateMinutes,
    earlyOutMinutes,
    overtimeMinutes,
    approvedOvertimeMinutes,
    totalWorkedMinutes,
    payableMinutes,
    statusReason:
      lateMinutes > 0
        ? `Late by ${lateMinutes} minute(s)`
        : earlyOutMinutes > 0
          ? `Early out by ${earlyOutMinutes} minute(s)`
          : overtimeMinutes > 0
            ? `Overtime ${overtimeMinutes} minute(s)`
            : null,
  };
}

async function resolveAttendancePolicy(employee: any): Promise<AttendancePolicyLike> {
  if (employee.policy) return employee.policy;
  if (employee.department?.policy) return employee.department.policy;
  return prisma.attendancePolicy.findFirst({
    where: {
      tenantId: employee.tenantId,
      isDefault: true,
      isActive: true,
    },
  });
}

export async function processRawPunchForPrisma(
  punch: ProcessRawPunchInput,
  settings?: TenantAttendanceSettings,
) {
  const { employeeId, timestamp, tenantId } = punch;

  try {
    const employee = await prisma.employee.findFirst({
      where: { id: employeeId, deletedAt: null },
      include: {
        shift: true,
        policy: true,
        department: { include: { policy: true } },
      },
    });

    if (!employee || !employee.shift) {
      await prisma.rawPunch.update({
        where: { id: punch.id },
        data: { isProcessed: true },
      });
      return { success: false, reason: "NO_SHIFT" };
    }

    if (!isEmployeeOperational(employee)) {
      await prisma.rawPunch.update({
        where: { id: punch.id },
        data: { isProcessed: true },
      });
      return { success: false, reason: "EMPLOYEE_DISABLED" };
    }

    const tz = settings?.timezone || "Asia/Karachi";
    const policy = await resolveAttendancePolicy(employee);
    const window = getShiftWindowForPunch(
      timestamp,
      employee.shift,
      tz,
      {
        startTime: settings?.defaultShiftStartTime,
        endTime: settings?.defaultShiftEndTime,
      },
      {
        maxShiftDurationHours: settings?.maxShiftDurationHours,
      },
    );

    const workDateStr = window.workDateKey;

    const existing = await prisma.attendance.findUnique({
      where: {
        employeeId_workDate: {
          employeeId: employee.id,
          workDate: workDateStr,
        },
      },
    });

    if (existing && isAttendancePayrollLocked(existing.flags)) {
      await prisma.rawPunch.update({
        where: { id: punch.id },
        data: { isProcessed: true, rejectedReason: "PAYROLL_LOCKED" },
      });
      return {
        success: false,
        reason: "PAYROLL_LOCKED",
        workDate: workDateStr,
      };
    }

    if (
      existing?.checkIn &&
      existing.checkOut &&
      existing.checkOut === existing.checkIn
    ) {
      await prisma.attendance.update({
        where: { id: existing.id },
        data: { checkOut: null },
      });
      existing.checkOut = null;
    }

    const lastPunch = await prisma.rawPunch.findFirst({
      where: {
        employeeId: employee.id,
        tenantId,
        isProcessed: true,
        timestamp: { lt: timestamp },
      },
      orderBy: { timestamp: "desc" },
    });

    const currentDay = recordToDayState(
      existing,
      lastPunch?.timestamp ?? null,
      tz,
    );

    const shiftWindow = {
      startUTC: window.shiftStart,
      endUTC: window.shiftEnd,
      graceInMinutes: window.graceInMinutes,
      graceOutMinutes: window.graceOutMinutes,
    };

    const machine = processPunch(timestamp, currentDay, {
      shiftWindow,
      duplicateWindowMinutes: settings?.duplicatePunchWindowMinutes,
      maxShiftDurationHours: settings?.maxShiftDurationHours,
    });

    if (machine.ignored) {
      await prisma.rawPunch.update({
        where: { id: punch.id },
        data: { isProcessed: true },
      });
      return {
        success: false,
        reason: machine.ignoredReason || "IGNORED",
        workDate: workDateStr,
      };
    }

    const basePresentMin =
      policy?.presentThresholdMinutes ??
      (settings?.minHoursForPresent != null
        ? Math.round(settings.minHoursForPresent * 60)
        : ATTENDANCE_CONSTANTS.PRESENT_MIN_MINUTES);
    const baseHalfdayMin =
      policy?.halfDayThresholdMinutes ??
      (settings?.minHoursForHalfDay != null
        ? Math.round(settings.minHoursForHalfDay * 60)
        : ATTENDANCE_CONSTANTS.HALFDAY_MIN_MINUTES);
    const shiftDurationMinutes = Math.max(
      0,
      Math.round(
        (window.shiftEnd.getTime() - window.shiftStart.getTime()) / 60_000,
      ),
    );
    const { presentMinMinutes, halfdayMinMinutes } = resolveStatusThresholds({
      presentMinMinutes: basePresentMin,
      halfdayMinMinutes: baseHalfdayMin,
      shiftDurationMinutes,
      presentCompletionBufferMinutes: Math.max(
        window.graceOutMinutes ?? 0,
        employee.shift.clockOutEarlyMargin ?? 0,
        15,
      ),
    });
    const metrics = resolveDailyMetrics({
      sessions: machine.sessions,
      shiftStart: window.shiftStart,
      shiftEnd: window.shiftEnd,
      graceInMinutes: window.graceInMinutes,
      graceOutMinutes: window.graceOutMinutes,
      policy,
      existingApprovedOvertime: Number(existing?.approvedOvertimeMinutes ?? 0),
    });

    const engineStatus =
      machine.state === "IN"
        ? "present"
        : computeAttendanceStatus(metrics.payableMinutes, {
            presentMinMinutes,
            halfdayMinMinutes,
          });

    const prismaStatus = mapEngineStatusToPrisma(engineStatus, {
      ...machine.flags,
      LATE: machine.flags.LATE || metrics.lateMinutes > 0,
    });

    const checkInStr = machine.clockIn
      ? formatPunchLocal(machine.clockIn, tz)
      : existing?.checkIn ?? null;
    let checkOutStr =
      machine.state === "IN"
        ? null
        : machine.clockOut
          ? formatPunchLocal(machine.clockOut, tz)
          : existing?.checkOut ?? null;

    if (checkOutStr && checkInStr && checkOutStr === checkInStr) {
      checkOutStr = null;
    }

    const totalHours = new Decimal(
      Math.max(0, metrics.payableMinutes / 60).toFixed(2),
    );

    await prisma.$transaction(
      async (tx) => {
        const bioFields = {
          source: "biometric",
          method: "BIOMETRIC",
          biometricStatus: "success",
          flags: {
            ...machine.flags,
            sessions: serializeSessions(machine.sessions, tz),
          } as Prisma.InputJsonValue,
          deviceLogHash: createHash("sha256")
            .update(`${punch.id}:${timestamp.toISOString()}`)
            .digest("hex"),
        };

        if (!existing) {
          await tx.attendance.create({
            data: {
              employeeId: employee.id,
              shiftId: employee.shiftId!,
              workDate: workDateStr,
              checkIn: checkInStr,
              checkOut: checkOutStr,
              tenantId,
              status: prismaStatus,
              totalHours,
              policyId: policy?.id ?? null,
              breakMinutes: metrics.breakMinutes,
              lateMinutes: metrics.lateMinutes,
              earlyOutMinutes: metrics.earlyOutMinutes,
              overtimeMinutes: metrics.overtimeMinutes,
              approvedOvertimeMinutes: metrics.approvedOvertimeMinutes,
              totalWorkedMinutes: metrics.totalWorkedMinutes,
              payableMinutes: metrics.payableMinutes,
              statusReason: metrics.statusReason,
              deviceId: punch.deviceId ?? null,
              ...bioFields,
            },
          });
        } else {
          await tx.attendance.update({
            where: { id: existing.id },
            data: {
              checkIn: checkInStr,
              checkOut: checkOutStr,
              totalHours,
              status: prismaStatus,
              shiftId: employee.shiftId!,
              policyId: policy?.id ?? existing.policyId ?? null,
              breakMinutes: metrics.breakMinutes,
              lateMinutes: metrics.lateMinutes,
              earlyOutMinutes: metrics.earlyOutMinutes,
              overtimeMinutes: metrics.overtimeMinutes,
              approvedOvertimeMinutes: metrics.approvedOvertimeMinutes,
              totalWorkedMinutes: metrics.totalWorkedMinutes,
              payableMinutes: metrics.payableMinutes,
              statusReason: metrics.statusReason,
              deviceId: punch.deviceId ?? existing.deviceId,
              ...bioFields,
            },
          });
        }

        await tx.rawPunch.update({
          where: { id: punch.id },
          data: { isProcessed: true },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    return {
      success: true,
      workDate: workDateStr,
      state: machine.state,
      action: machine.state === "OUT" ? "CLOCK_OUT" : "CLOCK_IN",
    };
  } catch (error) {
    logger.error(`Error processing punch for Employee ID ${employeeId}:`, error);
    throw error;
  }
}
