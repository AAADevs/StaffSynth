/**
 * Manual attendance overrides with audit trail.
 * Ported from staffsynth-front applyManualAttendanceOverride (Mongo → Prisma).
 */

import { prisma } from "../services/prisma.service";
import { AttendanceStatus } from "@prisma/client";
import { formatInTimeZone } from "date-fns-tz";
import {
  appendAttendanceManualAudit,
  resolveOverrideReason,
  toAttendanceAuditSnapshot,
  validateOverrideReason,
} from "./manual-audit.service";
import {
  assertAttendanceMutable,
  isAttendancePayrollLocked,
} from "../payroll/payroll-period-lock.service";
import { resolveLogicalWorkDateKey } from "./shift-window.service";
import { buildShiftConfig } from "./shift-punch-classifier";
import { assertEmployeeOperational } from "../../modules/employee/employee.filters";

export interface ManualUpsertPayload {
  employeeId: string;
  workDate: string;
  status: string;
  checkIn?: string | null;
  checkOut?: string | null;
  overrideReason?: string;
  reason?: string;
  waiveLate?: boolean;
  existingFlags?: Record<string, unknown>;
}

export interface ManualUpdatePayload {
  clockIn?: string | null;
  clockOut?: string | null;
  attendanceStatus?: string;
  overrideReason?: string;
  reason?: string;
  employeeId?: string;
  workDate?: string;
  checkIn?: string | null;
  checkOut?: string | null;
  status?: string;
  waiveLate?: boolean;
}

function normalizeStatus(raw?: string): AttendanceStatus {
  const s = String(raw || "PRESENT")
    .toUpperCase()
    .replace(/\s+/g, "_")
    .replace("HALFDAY", "HALF_DAY");
  if (Object.values(AttendanceStatus).includes(s as AttendanceStatus)) {
    return s as AttendanceStatus;
  }
  return AttendanceStatus.PRESENT;
}

function parseIsoOrKeepLocal(
  value: string | null | undefined,
  timezone: string,
): string | null {
  if (value == null || value === "") return null;
  if (/^\d{4}-\d{2}-\d{2}T/.test(value)) {
    const d = new Date(value);
    if (isNaN(d.getTime())) return null;
    return formatInTimeZone(d, timezone, "yyyy-MM-dd HH:mm:ss");
  }
  if (/^\d{4}-\d{2}-\d{2} /.test(value)) return value;
  return value;
}

/** Resolve logical work date when ISO clock times cross midnight. */
export function resolveWorkDateForManualEdit(
  punchUtc: Date,
  shift: {
    startTime: string;
    endTime: string;
    crossesMidnight?: boolean;
    clockInLateMargin?: number;
    clockOutEarlyMargin?: number;
  } | null,
  timezone: string,
  fallbackWorkDate: string,
  defaults?: { defaultShiftStartTime?: string; defaultShiftEndTime?: string },
): string {
  if (!shift) return fallbackWorkDate;
  return resolveLogicalWorkDateKey(
    punchUtc,
    timezone,
    buildShiftConfig(shift, defaults),
  );
}

export async function applyManualUpsertWithAudit(
  tenantId: string,
  payload: ManualUpsertPayload,
  adminId: string,
  buildUpsert: (
    tenantId: string,
    update: ManualUpsertPayload & { overrideReason?: string | null },
    adminId: string,
    employee: any,
  ) => { where: any; update: any; create: any },
  requestId?: string | null,
) {
  const employee = await prisma.employee.findFirst({
    where: { id: payload.employeeId, tenantId, deletedAt: null },
    include: {
      shift: true,
      policy: true,
      department: { include: { policy: true } },
    },
  });
  if (!employee) {
    throw new Error(`Employee not found: ${payload.employeeId}`);
  }

  assertEmployeeOperational(employee);

  const existing = await prisma.attendance.findUnique({
    where: {
      employeeId_workDate: {
        employeeId: payload.employeeId,
        workDate: payload.workDate,
      },
    },
  });

  if (existing && isAttendancePayrollLocked(existing.flags)) {
    throw new Error(
      `Attendance for ${payload.workDate} is locked by an approved payroll period.`,
    );
  }

  await assertAttendanceMutable(tenantId, payload.workDate, {
    employeeId: payload.employeeId,
  });

  const needsReason =
    !!existing || normalizeStatus(payload.status) === AttendanceStatus.ABSENT;
  const reason = resolveOverrideReason(
    payload.overrideReason ?? payload.reason,
    { required: needsReason },
  );

  const before = toAttendanceAuditSnapshot(existing);

  const record = await prisma.attendance.upsert(
    buildUpsert(
      tenantId,
      { ...payload, overrideReason: reason ?? undefined },
      adminId,
      employee,
    ),
  );

  if (reason) {
    await appendAttendanceManualAudit({
      tenantId,
      employeeId: payload.employeeId,
      workDate: payload.workDate,
      before,
      after: toAttendanceAuditSnapshot(record),
      adminId,
      reason,
      requestId,
    });
  }

  return record;
}

export async function applyManualBulkWithAudit(
  tenantId: string,
  updates: ManualUpsertPayload[],
  adminId: string,
  buildUpsert: (
    tenantId: string,
    update: ManualUpsertPayload & { overrideReason?: string | null },
    adminId: string,
    employee: any,
  ) => { where: any; update: any; create: any },
  defaultReason?: string,
  requestId?: string | null,
) {
  const results = [];
  for (const update of updates) {
    const merged: ManualUpsertPayload = {
      ...update,
      overrideReason: update.overrideReason ?? update.reason ?? defaultReason,
    };
    const record = await applyManualUpsertWithAudit(
      tenantId,
      merged,
      adminId,
      buildUpsert,
      requestId,
    );
    results.push(record);
  }
  return results;
}

export async function applyManualUpdateByIdWithAudit(
  tenantId: string,
  attendanceId: string,
  body: ManualUpdatePayload,
  adminId: string,
  timezone: string,
  buildUpsert: (
    tenantId: string,
    update: ManualUpsertPayload & { overrideReason?: string | null },
    adminId: string,
    employee: any,
  ) => { where: any; update: any; create: any },
  requestId?: string | null,
) {
  const reason = validateOverrideReason(body.overrideReason ?? body.reason);

  const existing = await prisma.attendance.findFirst({
    where: { id: attendanceId, tenantId, employee: { deletedAt: null } },
    include: {
      employee: {
        include: {
          shift: true,
          policy: true,
          department: { include: { policy: true } },
        },
      },
    },
  });
  if (!existing) {
    throw new Error("Attendance record not found");
  }

  if (isAttendancePayrollLocked(existing.flags)) {
    throw new Error(
      `Attendance for ${existing.workDate} is locked by an approved payroll period.`,
    );
  }

  const before = toAttendanceAuditSnapshot(existing);
  const employee = existing.employee;
  const shift = employee?.shift ?? null;

  let workDate =
    body.workDate?.slice(0, 10) ?? existing.workDate;

  const clockInIso = body.clockIn ?? body.checkIn;
  const clockOutIso = body.clockOut ?? body.checkOut;

  let checkInLocal = parseIsoOrKeepLocal(clockInIso, timezone);
  let checkOutLocal = parseIsoOrKeepLocal(clockOutIso, timezone);

  if (clockInIso && /^\d{4}-\d{2}-\d{2}T/.test(clockInIso)) {
    const anchor = new Date(clockInIso);
    workDate = resolveWorkDateForManualEdit(
      anchor,
      shift,
      timezone,
      workDate,
    );
  } else if (clockOutIso && /^\d{4}-\d{2}-\d{2}T/.test(clockOutIso)) {
    const anchor = new Date(clockOutIso);
    workDate = resolveWorkDateForManualEdit(
      anchor,
      shift,
      timezone,
      workDate,
    );
  }

  const statusRaw =
    body.attendanceStatus ?? body.status ?? existing.status;

  const normalizedStatus = normalizeStatus(statusRaw);

  let checkInHHmm: string | null = null;
  let checkOutHHmm: string | null = null;

  if (checkInLocal) {
    checkInHHmm = checkInLocal.includes(" ")
      ? checkInLocal.split(" ")[1]?.substring(0, 5) ?? null
      : checkInLocal.substring(0, 5);
  }
  if (checkOutLocal) {
    checkOutHHmm = checkOutLocal.includes(" ")
      ? checkOutLocal.split(" ")[1]?.substring(0, 5) ?? null
      : checkOutLocal.substring(0, 5);
  }

  const payload: ManualUpsertPayload & { overrideReason: string } = {
    employeeId: body.employeeId ?? existing.employeeId,
    workDate,
    status: normalizedStatus,
    checkIn: checkInHHmm,
    checkOut: checkOutHHmm,
    overrideReason: reason,
    waiveLate: body.waiveLate === true,
    existingFlags:
      existing.flags && typeof existing.flags === "object"
        ? (existing.flags as Record<string, unknown>)
        : {},
  };

  await assertAttendanceMutable(tenantId, workDate, {
    employeeId: payload.employeeId,
  });

  const record = await prisma.attendance.upsert(
    buildUpsert(tenantId, payload, adminId, employee),
  );

  await appendAttendanceManualAudit({
    tenantId,
    employeeId: record.employeeId,
    workDate: record.workDate,
    before,
    after: toAttendanceAuditSnapshot(record),
    adminId,
    reason,
    requestId,
  });

  return record;
}

export async function applyManualDeleteWithAudit(
  tenantId: string,
  attendanceId: string,
  adminId: string,
  reasonRaw: string | undefined,
  requestId?: string | null,
) {
  const reason = validateOverrideReason(reasonRaw);

  const existing = await prisma.attendance.findFirst({
    where: { id: attendanceId, tenantId, employee: { deletedAt: null } },
  });
  if (!existing) {
    throw new Error("Attendance record not found");
  }

  if (isAttendancePayrollLocked(existing.flags)) {
    throw new Error(
      `Attendance for ${existing.workDate} is locked by an approved payroll period.`,
    );
  }

  await assertAttendanceMutable(tenantId, existing.workDate, {
    employeeId: existing.employeeId,
  });

  const before = toAttendanceAuditSnapshot(existing);

  await prisma.attendance.delete({ where: { id: attendanceId } });

  await appendAttendanceManualAudit({
    tenantId,
    employeeId: existing.employeeId,
    workDate: existing.workDate,
    before,
    after: null,
    adminId,
    reason,
    requestId,
  });

  return { deletedId: attendanceId };
}
