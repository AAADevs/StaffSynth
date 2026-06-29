/**
 * Bridges attendance-engine + shift-window to Prisma Attendance rows.
 * Ported logic from staffsynth-front unified-punch-ingestion + attendance-punch-processor.
 */

import { createHash } from "crypto";
import { prisma } from "../services/prisma.service";
import { AttendanceStatus, Prisma } from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";
import { formatInTimeZone } from "date-fns-tz";
import { parse } from "date-fns";
import logger from "../common/logger";
import {
  processPunch,
  computeAttendanceStatus,
  type AttendanceDayState,
  type AttendanceState,
} from "./attendance-engine";
import { getShiftWindowForPunch } from "./shift-window.service";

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

function formatPunchLocal(timestamp: Date, timezone: string): string {
  return formatInTimeZone(timestamp, timezone, "yyyy-MM-dd HH:mm:ss");
}

function deriveStateFromRecord(
  checkIn: string | null,
  checkOut: string | null,
): AttendanceState {
  if (!checkIn) return "NONE";
  if (!checkOut || checkOut === checkIn) return "IN";
  return "OUT";
}

function parseCheckInDate(checkIn: string | null): Date | null {
  if (!checkIn) return null;
  try {
    const d = parse(checkIn, "yyyy-MM-dd HH:mm:ss", new Date());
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
    flags?: unknown;
  } | null,
  lastPunchAt: Date | null,
): AttendanceDayState | null {
  if (!record) return null;
  const clockIn = parseCheckInDate(record.checkIn);
  const clockOut =
    record.checkOut && record.checkOut !== record.checkIn
      ? parseCheckInDate(record.checkOut)
      : null;
  const workMinutes = Math.round(Number(record.totalHours || 0) * 60);
  return {
    state: deriveStateFromRecord(record.checkIn, record.checkOut),
    clockIn,
    clockOut,
    workMinutes,
    flags:
      record.flags && typeof record.flags === "object"
        ? (record.flags as AttendanceDayState["flags"])
        : {},
    lastPunchAt,
  };
}

export async function processRawPunchForPrisma(
  punch: ProcessRawPunchInput,
  settings?: TenantAttendanceSettings,
) {
  const { employeeId, timestamp, tenantId } = punch;

  try {
    const employee = await prisma.employee.findFirst({
      where: { id: employeeId, deletedAt: null },
      include: { shift: true },
    });

    if (!employee || !employee.shift) {
      await prisma.rawPunch.update({
        where: { id: punch.id },
        data: { isProcessed: true },
      });
      return { success: false, reason: "NO_SHIFT" };
    }

    const tz = settings?.timezone || "Asia/Karachi";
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

    const presentMin =
      settings?.minHoursForPresent != null
        ? Math.round(settings.minHoursForPresent * 60)
        : undefined;
    const halfdayMin =
      settings?.minHoursForHalfDay != null
        ? Math.round(settings.minHoursForHalfDay * 60)
        : undefined;

    const engineStatus =
      machine.state === "IN"
        ? "present"
        : computeAttendanceStatus(machine.workMinutes, {
            presentMinMinutes: presentMin,
            halfdayMinMinutes: halfdayMin,
          });

    const prismaStatus = mapEngineStatusToPrisma(engineStatus, machine.flags);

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
      Math.max(0, machine.workMinutes / 60).toFixed(2),
    );

    await prisma.$transaction(
      async (tx) => {
        const bioFields = {
          source: "biometric",
          biometricStatus: "success",
          flags: machine.flags as Prisma.InputJsonValue,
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
