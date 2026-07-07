/**
 * Attendance Absence Engine — 24-hour no-punch absent rule (Prisma).
 */

import { AttendanceStatus, LeaveStatus } from "@prisma/client";
import { addDays } from "date-fns";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { prisma } from "../services/prisma.service";
import { getDateKey } from "../common/date-key";
import logger from "../common/logger";
import { isAttendancePayrollLocked } from "../payroll/payroll-period-lock.service";
import {
  holidayDateKey,
  parseCompanyLocalDateTime,
} from "../common/company-time";

export interface AbsenceEvaluationResult {
  employeeId: string;
  action:
    | "MARKED_ABSENT"
    | "SKIPPED_MANUAL"
    | "SKIPPED_LEAVE"
    | "SKIPPED_HOLIDAY"
    | "SKIPPED_TOO_EARLY"
    | "SKIPPED_ALREADY_EXISTS"
    | "SKIPPED_HAS_CLOCKIN"
    | "SKIPPED_NO_HISTORY"
    | "SKIPPED_PAYROLL_LOCKED"
    | "ERROR";
  absentDate?: string;
  reason?: string;
}

export interface CompanyAbsenceResult {
  tenantId: string;
  evaluatedAt: Date;
  totalEmployees: number;
  markedAbsent: number;
  skipped: number;
  errors: string[];
  details: AbsenceEvaluationResult[];
}

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export function is24hAbsentRuleEnabled(): boolean {
  return process.env.USE_24H_ABSENT_RULE === "true";
}

async function isEmployeeOnLeave(
  employeeId: string,
  tenantId: string,
  workDateKey: string,
  timezone: string,
): Promise<boolean> {
  const dayStart = fromZonedTime(`${workDateKey}T00:00:00`, timezone);
  const dayEnd = fromZonedTime(`${workDateKey}T23:59:59.999`, timezone);

  const leave = await prisma.leaveApplication.findFirst({
    where: {
      employeeId,
      tenantId,
      status: LeaveStatus.APPROVED,
      startDate: { lte: dayEnd },
      endDate: { gte: dayStart },
    },
  });
  return !!leave;
}

async function isCompanyHoliday(
  tenantId: string,
  workDateKey: string,
  timezone: string,
): Promise<boolean> {
  const holidays = await prisma.holiday.findMany({ where: { tenantId } });
  return holidays.some((h) => {
    const hStartStr = holidayDateKey(h.startDate, timezone);
    const hEndStr = h.endDate
      ? holidayDateKey(h.endDate, timezone)
      : hStartStr;
    return workDateKey >= hStartStr && workDateKey <= hEndStr;
  });
}

function parseCheckOut(checkOut: string | null, timezone: string): Date | null {
  if (!checkOut) return null;
  try {
    const d = parseCompanyLocalDateTime(checkOut, timezone);
    return isNaN(d.getTime()) ? null : d;
  } catch {
    return null;
  }
}

export async function evaluateAbsence(
  employeeId: string,
  tenantId: string,
  now: Date,
  timezone: string,
  dryRun = false,
): Promise<AbsenceEvaluationResult> {
  const TAG = `[ABSENCE-ENGINE] emp=${employeeId} tenant=${tenantId}`;

  try {
    const lastRow = await prisma.attendance.findFirst({
      where: {
        tenantId,
        employeeId,
        deletedAt: null,
        checkOut: { not: null },
      },
      orderBy: { updatedAt: "desc" },
      select: { checkOut: true, workDate: true },
    });

    const lastClockOut = parseCheckOut(lastRow?.checkOut ?? null, timezone);
    if (!lastClockOut) {
      return {
        employeeId,
        action: "SKIPPED_NO_HISTORY",
        reason: "No clock-out history found",
      };
    }

    const elapsedMs = now.getTime() - lastClockOut.getTime();
    if (elapsedMs < TWENTY_FOUR_HOURS_MS) {
      return {
        employeeId,
        action: "SKIPPED_TOO_EARLY",
        reason: `Only ${Math.round(elapsedMs / (60 * 1000))} min since last clock-out (need 24h)`,
      };
    }

    const clockOutDateKey = getDateKey(lastClockOut, timezone);
    const [y, m, d] = clockOutDateKey.split("-").map(Number);
    const absentDateUTC = fromZonedTime(
      addDays(new Date(y, m - 1, d, 0, 0, 0, 0), 1),
      timezone,
    );
    const absentDateKey = getDateKey(absentDateUTC, timezone);

    const existingRecord = await prisma.attendance.findUnique({
      where: {
        employeeId_workDate: { employeeId, workDate: absentDateKey },
      },
    });

    if (existingRecord) {
      if (isAttendancePayrollLocked(existingRecord.flags)) {
        return {
          employeeId,
          action: "SKIPPED_PAYROLL_LOCKED",
          absentDate: absentDateKey,
          reason: "Payroll-locked record exists",
        };
      }

      if (
        existingRecord.isManualEdit ||
        existingRecord.source === "manual" ||
        existingRecord.isOverride
      ) {
        return {
          employeeId,
          action: "SKIPPED_MANUAL",
          absentDate: absentDateKey,
          reason: "Manual/locked record exists",
        };
      }

      if (existingRecord.checkIn) {
        return {
          employeeId,
          action: "SKIPPED_HAS_CLOCKIN",
          absentDate: absentDateKey,
          reason: "Employee has a clock-in for this date",
        };
      }

      if (existingRecord.status === AttendanceStatus.ABSENT) {
        return {
          employeeId,
          action: "SKIPPED_ALREADY_EXISTS",
          absentDate: absentDateKey,
          reason: "Absent record already exists",
        };
      }
    }

    if (await isEmployeeOnLeave(employeeId, tenantId, absentDateKey, timezone)) {
      return {
        employeeId,
        action: "SKIPPED_LEAVE",
        absentDate: absentDateKey,
        reason: "Employee is on approved leave",
      };
    }

    if (await isCompanyHoliday(tenantId, absentDateKey, timezone)) {
      return {
        employeeId,
        action: "SKIPPED_HOLIDAY",
        absentDate: absentDateKey,
        reason: "Date is a company holiday",
      };
    }

    if (!dryRun) {
      await prisma.attendance.upsert({
        where: {
          employeeId_workDate: { employeeId, workDate: absentDateKey },
        },
        create: {
          tenantId,
          employeeId,
          workDate: absentDateKey,
          status: AttendanceStatus.ABSENT,
          source: "system",
          totalHours: 0,
        },
        update: {
          status: AttendanceStatus.ABSENT,
          source: "system",
        },
      });
    }

    logger.info(
      `${TAG} ${dryRun ? "(DRY RUN) " : ""}MARKED ABSENT for ${absentDateKey}`,
    );

    return {
      employeeId,
      action: "MARKED_ABSENT",
      absentDate: absentDateKey,
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error(`${TAG} Error:`, error);
    return { employeeId, action: "ERROR", reason: message };
  }
}

export async function evaluateAbsenceForTenant(
  tenantId: string,
  now: Date,
  dryRun = false,
): Promise<CompanyAbsenceResult> {
  const result: CompanyAbsenceResult = {
    tenantId,
    evaluatedAt: now,
    totalEmployees: 0,
    markedAbsent: 0,
    skipped: 0,
    errors: [],
    details: [],
  };

  try {
    const settings = await prisma.tenantSetting.findUnique({
      where: { tenantId },
    });
    const timezone = settings?.timezone || "Asia/Karachi";

    const employees = await prisma.employee.findMany({
      where: { tenantId, status: "active", deletedAt: null },
      select: { id: true },
    });
    result.totalEmployees = employees.length;

    for (const emp of employees) {
      const evalResult = await evaluateAbsence(
        emp.id,
        tenantId,
        now,
        timezone,
        dryRun,
      );
      result.details.push(evalResult);

      if (evalResult.action === "MARKED_ABSENT") {
        result.markedAbsent++;
      } else if (evalResult.action === "ERROR") {
        result.errors.push(`Employee ${emp.id}: ${evalResult.reason}`);
      } else {
        result.skipped++;
      }
    }

    logger.info(
      `[ABSENCE-ENGINE] Tenant ${tenantId}: total=${result.totalEmployees} absent=${result.markedAbsent} skipped=${result.skipped} errors=${result.errors.length}${dryRun ? " (DRY RUN)" : ""}`,
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error(`[ABSENCE-ENGINE] Fatal error for tenant ${tenantId}:`, error);
    result.errors.push(message);
  }

  return result;
}
