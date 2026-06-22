import type { Prisma } from "@prisma/client";

/**
 * Attendance visible in UI — hide rows belonging to soft-deleted employees.
 * We do NOT soft-delete attendance rows; the employee relation is the source of truth.
 */
export const visibleAttendanceFilter = {
  employee: { deletedAt: null },
} satisfies Prisma.AttendanceWhereInput;

/** Standard list/report filter for a tenant's attendance page. */
export function tenantVisibleAttendance(
  tenantId: string,
  extra?: Prisma.AttendanceWhereInput,
): Prisma.AttendanceWhereInput {
  const { employee: _employee, employeeId, ...rest } = extra ?? {};
  const normalizedEmployeeId =
    employeeId && String(employeeId).trim() !== "" && String(employeeId) !== "all"
      ? String(employeeId).trim()
      : undefined;

  // When filtering a specific employee, match by employeeId only (avoids Prisma
  // relation-filter quirks). For "all employees", exclude soft-deleted staff.
  if (normalizedEmployeeId) {
    return {
      tenantId,
      employeeId: normalizedEmployeeId,
      ...rest,
    };
  }

  return {
    tenantId,
    ...rest,
    employee: { deletedAt: null },
  };
}
