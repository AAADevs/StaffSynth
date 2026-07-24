/**
 * Payroll period lock — freezes attendance for approved/locked pay periods.
 * When a period is department-scoped, only that department's attendance is locked.
 */

import { Prisma } from "@prisma/client";
import { formatInTimeZone } from "date-fns-tz";
import { prisma } from "../services/prisma.service";

const CLOSED_PERIOD_STATUSES = new Set(["approved", "locked"]);

export type PayrollPeriodLike = {
  id: string;
  status: string;
  periodStart: Date;
  periodEnd: Date;
  departmentId?: string | null;
};

function payrollLockError(message: string): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = 409;
  return err;
}

export function isWorkDateInRange(
  workDateKey: string,
  startKey: string,
  endKey: string,
): boolean {
  return workDateKey >= startKey && workDateKey <= endKey;
}

export function periodToWorkDateRange(
  period: Pick<PayrollPeriodLike, "periodStart" | "periodEnd">,
  timezone: string,
): { startKey: string; endKey: string } {
  return {
    startKey: formatInTimeZone(period.periodStart, timezone, "yyyy-MM-dd"),
    endKey: formatInTimeZone(period.periodEnd, timezone, "yyyy-MM-dd"),
  };
}

export function isPeriodClosed(status: string): boolean {
  return CLOSED_PERIOD_STATUSES.has(String(status || "").toLowerCase());
}

export function isAttendancePayrollLocked(flags: unknown): boolean {
  if (!flags || typeof flags !== "object") return false;
  return (flags as Record<string, unknown>).payrollLocked === true;
}

export async function getTenantTimezone(tenantId: string): Promise<string> {
  const settings = await prisma.tenantSetting.findUnique({ where: { tenantId } });
  return settings?.timezone ?? "UTC";
}

function periodAppliesToDepartment(
  period: Pick<PayrollPeriodLike, "departmentId">,
  departmentId: string | null | undefined,
): boolean {
  // Legacy company-wide periods (no department) lock everyone.
  if (!period.departmentId) return true;
  if (!departmentId) return false;
  return period.departmentId === departmentId;
}

export async function findClosedPeriodForWorkDate(
  tenantId: string,
  workDateKey: string,
  options?: { departmentId?: string | null; employeeId?: string },
): Promise<PayrollPeriodLike | null> {
  const timezone = await getTenantTimezone(tenantId);

  let departmentId = options?.departmentId;
  if (departmentId === undefined && options?.employeeId) {
    const employee = await prisma.employee.findFirst({
      where: { id: options.employeeId, tenantId },
      select: { departmentId: true },
    });
    departmentId = employee?.departmentId ?? null;
  }

  const periods = await prisma.payrollPeriod.findMany({
    where: {
      tenantId,
      status: { in: ["approved", "locked"] },
    },
    select: {
      id: true,
      status: true,
      periodStart: true,
      periodEnd: true,
      departmentId: true,
    },
  });

  for (const period of periods) {
    if (!periodAppliesToDepartment(period, departmentId)) continue;
    const { startKey, endKey } = periodToWorkDateRange(period, timezone);
    if (isWorkDateInRange(workDateKey, startKey, endKey)) {
      return period;
    }
  }

  return null;
}

export async function assertAttendanceMutable(
  tenantId: string,
  workDateKey: string,
  options?: { employeeId?: string; departmentId?: string | null },
): Promise<void> {
  const period = await findClosedPeriodForWorkDate(tenantId, workDateKey, options);
  if (period) {
    throw payrollLockError(
      `Attendance for ${workDateKey} is locked by payroll period (${period.status}).`,
    );
  }
}

export async function assertWorkDatesMutable(
  tenantId: string,
  workDateKeys: string[],
  options?: { employeeId?: string; departmentId?: string | null },
): Promise<void> {
  const unique = [...new Set(workDateKeys)];
  for (const workDateKey of unique) {
    await assertAttendanceMutable(tenantId, workDateKey, options);
  }
}

export async function findClosedPeriodOverlappingRange(
  tenantId: string,
  rangeStart: Date,
  rangeEnd: Date,
  options?: { departmentId?: string | null },
): Promise<PayrollPeriodLike | null> {
  const timezone = await getTenantTimezone(tenantId);
  const startKey = formatInTimeZone(rangeStart, timezone, "yyyy-MM-dd");
  const endKey = formatInTimeZone(rangeEnd, timezone, "yyyy-MM-dd");

  const periods = await prisma.payrollPeriod.findMany({
    where: {
      tenantId,
      status: { in: ["approved", "locked"] },
      periodStart: { lte: rangeEnd },
      periodEnd: { gte: rangeStart },
    },
    select: {
      id: true,
      status: true,
      periodStart: true,
      periodEnd: true,
      departmentId: true,
    },
  });

  for (const period of periods) {
    if (!periodAppliesToDepartment(period, options?.departmentId)) continue;
    const periodRange = periodToWorkDateRange(period, timezone);
    if (
      isWorkDateInRange(startKey, periodRange.startKey, periodRange.endKey) ||
      isWorkDateInRange(endKey, periodRange.startKey, periodRange.endKey) ||
      isWorkDateInRange(periodRange.startKey, startKey, endKey)
    ) {
      return period;
    }
  }

  return null;
}

export async function assertPayrollDateRangeEditable(
  tenantId: string,
  rangeStart: Date,
  rangeEnd: Date,
  options?: { departmentId?: string | null },
): Promise<void> {
  const period = await findClosedPeriodOverlappingRange(
    tenantId,
    rangeStart,
    rangeEnd,
    options,
  );
  if (period) {
    throw payrollLockError(
      `Payroll for this date range is locked by period status "${period.status}".`,
    );
  }
}

export async function lockAttendanceForPeriod(
  tenantId: string,
  periodId: string,
  tx?: Prisma.TransactionClient,
): Promise<number> {
  const client = tx ?? prisma;
  const period = await client.payrollPeriod.findFirst({
    where: { id: periodId, tenantId },
  });
  if (!period) {
    throw new Error("Payroll period not found");
  }

  const timezone = await getTenantTimezone(tenantId);
  const { startKey, endKey } = periodToWorkDateRange(period, timezone);
  const nowIso = new Date().toISOString();

  const departmentId = (period as { departmentId?: string | null }).departmentId;

  const records = await client.attendance.findMany({
    where: {
      tenantId,
      deletedAt: null,
      workDate: { gte: startKey, lte: endKey },
      ...(departmentId
        ? { employee: { departmentId } }
        : {}),
    },
    select: { id: true, flags: true },
  });

  let locked = 0;
  for (const record of records) {
    const flags =
      record.flags && typeof record.flags === "object"
        ? { ...(record.flags as Record<string, unknown>) }
        : {};

    if (flags.payrollLocked === true) {
      continue;
    }

    await client.attendance.update({
      where: { id: record.id },
      data: {
        flags: {
          ...flags,
          payrollLocked: true,
          payrollPeriodId: periodId,
          payrollLockedAt: nowIso,
          ...(departmentId ? { payrollDepartmentId: departmentId } : {}),
        },
      },
    });
    locked++;
  }

  return locked;
}

export async function unlockAttendanceForPeriod(
  tenantId: string,
  periodId: string,
  tx?: Prisma.TransactionClient,
): Promise<number> {
  const client = tx ?? prisma;
  const period = await client.payrollPeriod.findFirst({
    where: { id: periodId, tenantId },
  });
  if (!period) {
    throw new Error("Payroll period not found");
  }

  const timezone = await getTenantTimezone(tenantId);
  const { startKey, endKey } = periodToWorkDateRange(period, timezone);
  const departmentId = (period as { departmentId?: string | null }).departmentId;

  const records = await client.attendance.findMany({
    where: {
      tenantId,
      deletedAt: null,
      workDate: { gte: startKey, lte: endKey },
      ...(departmentId ? { employee: { departmentId } } : {}),
    },
    select: { id: true, flags: true },
  });

  let unlocked = 0;
  for (const record of records) {
    const flags =
      record.flags && typeof record.flags === "object"
        ? { ...(record.flags as Record<string, unknown>) }
        : {};

    if (flags.payrollLocked !== true) continue;
    if (
      flags.payrollPeriodId != null &&
      String(flags.payrollPeriodId) !== String(periodId)
    ) {
      continue;
    }

    const {
      payrollLocked: _locked,
      payrollPeriodId: _periodId,
      payrollLockedAt: _lockedAt,
      payrollDepartmentId: _deptId,
      ...rest
    } = flags;

    await client.attendance.update({
      where: { id: record.id },
      data: {
        flags: Object.keys(rest).length > 0 ? rest : {},
      },
    });
    unlocked++;
  }

  return unlocked;
}
