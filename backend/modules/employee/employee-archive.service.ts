import { Prisma } from "@prisma/client";
import { prisma } from "../../src/services/prisma.service";

type DbClient = Prisma.TransactionClient | typeof prisma;

/**
 * Clean up operational data when an employee is soft-deleted.
 * Attendance rows are kept in DB but hidden via employee.deletedAt in queries.
 * Payroll, leave balances, loans, and audit trails are preserved.
 */
export async function archiveEmployeeOperationalData(
  employeeId: string,
  tenantId: string,
  db: DbClient = prisma,
): Promise<{
  leaveApplicationsCancelled: number;
  overrideRequestsCancelled: number;
  rawPunchesInvalidated: number;
}> {
  const now = new Date();

  const leaveResult = await db.leaveApplication.updateMany({
    where: { employeeId, tenantId, status: "PENDING" },
    data: {
      status: "REJECTED",
      reason: "Employee removed from organization",
    },
  });

  const overrideResult = await db.attendanceOverrideRequest.updateMany({
    where: { employeeId, tenantId, status: "pending" },
    data: {
      status: "rejected",
      approvalReason: "Employee removed from organization",
      approvedAt: now,
    },
  });

  const punchResult = await db.rawPunch.updateMany({
    where: { employeeId, tenantId },
    data: {
      isValid: false,
      isProcessed: true,
      rejectedReason: "EMPLOYEE_DELETED",
    },
  });

  return {
    leaveApplicationsCancelled: leaveResult.count,
    overrideRequestsCancelled: overrideResult.count,
    rawPunchesInvalidated: punchResult.count,
  };
}

/**
 * Undo mistaken attendance archiving (Attendance.deletedAt) for active employees.
 */
export async function restoreActiveEmployeeAttendance(tenantId: string) {
  const result = await prisma.attendance.updateMany({
    where: {
      tenantId,
      deletedAt: { not: null },
      employee: { deletedAt: null },
    },
    data: { deletedAt: null },
  });

  return { attendanceRestored: result.count };
}
