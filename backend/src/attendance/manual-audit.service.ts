/**
 * Ported from staffsynth-front/server/services/attendance-manual-audit-writer.ts
 * PostgreSQL persistence for manual attendance override audit trail.
 */

import { prisma } from "../services/prisma.service";
import { Prisma } from "@prisma/client";

export interface AttendanceManualAuditEntry {
  tenantId: string;
  employeeId: string;
  workDate: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  adminId: string;
  reason: string;
  requestId?: string | null;
}

export function validateOverrideReason(
  reasonRaw: string | undefined | null,
  fieldName = "overrideReason",
): string {
  const reason = String(reasonRaw ?? "").trim();
  if (!reason || reason.length < 5) {
    throw new Error(
      `${fieldName} (or reason) is required (min 5 chars) for audit compliance`,
    );
  }
  return reason;
}

export function resolveOverrideReason(
  reasonRaw: string | undefined | null,
  options?: { required?: boolean; fieldName?: string },
): string | null {
  const reason = String(reasonRaw ?? "").trim();
  if (!reason) {
    if (options?.required) {
      validateOverrideReason(reason, options.fieldName);
    }
    return null;
  }
  if (reason.length < 5) {
    validateOverrideReason(reason, options?.fieldName);
  }
  return reason;
}

export function toAttendanceAuditSnapshot(record: {
  id?: string;
  employeeId?: string;
  workDate?: string;
  checkIn?: string | null;
  checkOut?: string | null;
  status?: string;
  totalHours?: unknown;
  breakMinutes?: number | null;
  lateMinutes?: number | null;
  earlyOutMinutes?: number | null;
  overtimeMinutes?: number | null;
  approvedOvertimeMinutes?: number | null;
  totalWorkedMinutes?: number | null;
  payableMinutes?: number | null;
  statusReason?: string | null;
  method?: string | null;
  overrideReason?: string | null;
  isManualEdit?: boolean;
  updatedBy?: string | null;
  shiftId?: string | null;
  policyId?: string | null;
} | null): Record<string, unknown> | null {
  if (!record) return null;
  return {
    id: record.id ?? null,
    employeeId: record.employeeId ?? null,
    workDate: record.workDate ?? null,
    checkIn: record.checkIn ?? null,
    checkOut: record.checkOut ?? null,
    status: record.status ?? null,
    totalHours: record.totalHours != null ? Number(record.totalHours) : null,
    breakMinutes: record.breakMinutes ?? 0,
    lateMinutes: record.lateMinutes ?? 0,
    earlyOutMinutes: record.earlyOutMinutes ?? 0,
    overtimeMinutes: record.overtimeMinutes ?? 0,
    approvedOvertimeMinutes: record.approvedOvertimeMinutes ?? 0,
    totalWorkedMinutes: record.totalWorkedMinutes ?? 0,
    payableMinutes: record.payableMinutes ?? 0,
    statusReason: record.statusReason ?? null,
    method: record.method ?? null,
    overrideReason: record.overrideReason ?? null,
    isManualEdit: record.isManualEdit ?? false,
    updatedBy: record.updatedBy ?? null,
    shiftId: record.shiftId ?? null,
    policyId: record.policyId ?? null,
  };
}

export async function appendAttendanceManualAudit(
  entry: AttendanceManualAuditEntry,
): Promise<string> {
  const doc = await prisma.attendanceManualAudit.create({
    data: {
      tenantId: entry.tenantId,
      employeeId: entry.employeeId,
      workDate: entry.workDate,
      before: (entry.before ?? null) as Prisma.InputJsonValue,
      after: (entry.after ?? null) as Prisma.InputJsonValue,
      adminId: entry.adminId,
      reason: entry.reason,
      requestId: entry.requestId ?? null,
    },
  });
  return doc.id;
}

export async function listAttendanceManualAudits(
  tenantId: string,
  filters?: {
    employeeId?: string;
    workDate?: string;
    limit?: number;
  },
) {
  return prisma.attendanceManualAudit.findMany({
    where: {
      tenantId,
      ...(filters?.employeeId ? { employeeId: filters.employeeId } : {}),
      ...(filters?.workDate ? { workDate: filters.workDate } : {}),
    },
    orderBy: { timestamp: "desc" },
    take: filters?.limit ?? 100,
  });
}
