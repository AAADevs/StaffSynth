import fs from "fs/promises";
import path from "path";
import { prisma } from "../../src/services/prisma.service";
import { disabledEmployeeFilter } from "./employee.filters";
import logger from "../../src/common/logger";

function employeeNotFoundError(): Error {
  const err = new Error("Employee not found") as Error & { statusCode: number };
  err.statusCode = 404;
  return err;
}

async function safeUnlinkLocalUpload(fileUrl: string | null | undefined) {
  if (!fileUrl || typeof fileUrl !== "string") return;
  const normalized = fileUrl.replace(/\\/g, "/");
  if (!normalized.includes("/uploads/") && !normalized.startsWith("uploads/")) return;

  const relative = normalized.includes("/uploads/")
    ? normalized.slice(normalized.indexOf("/uploads/") + 1)
    : normalized;

  const absolute = path.join(process.cwd(), relative);
  const uploadsRoot = path.join(process.cwd(), "uploads");
  if (!absolute.startsWith(uploadsRoot)) return;

  try {
    await fs.unlink(absolute);
  } catch (error) {
    logger.warn(`Could not delete upload file during hard delete: ${absolute}`, error);
  }
}

/**
 * Permanently removes an offboarded employee and all employee-scoped records.
 * Always scoped by both employee UUID and tenantId to prevent cross-tenant/employee leaks.
 */
export async function hardDeleteOffboardedEmployee(
  employeeId: string,
  tenantId: string,
): Promise<{ employeeCode: string; deletedAt: Date }> {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, tenantId, ...disabledEmployeeFilter },
    include: { documents: { select: { fileUrl: true } } },
  });

  if (!employee) {
    throw employeeNotFoundError();
  }

  const fileUrls = employee.documents.map((d) => d.fileUrl);
  if (employee.photoUrl) fileUrls.push(employee.photoUrl);

  await prisma.$transaction(async (tx) => {
    // Break payroll ↔ installment links before deleting either side
    const loans = await tx.loan.findMany({
      where: { employeeId, tenantId },
      select: { id: true },
    });
    const loanIds = loans.map((l) => l.id);

    if (loanIds.length > 0) {
      await tx.loanInstallment.updateMany({
        where: { loanId: { in: loanIds } },
        data: { payrollId: null },
      });
      await tx.loanInstallment.deleteMany({
        where: { loanId: { in: loanIds } },
      });
      await tx.loan.deleteMany({
        where: { id: { in: loanIds }, tenantId, employeeId },
      });
    }

    await tx.payroll.deleteMany({ where: { employeeId, tenantId } });

    await tx.attendanceOverrideRequest.deleteMany({
      where: { employeeId, tenantId },
    });
    await tx.attendance.deleteMany({ where: { employeeId, tenantId } });
    await tx.attendanceManualAudit.deleteMany({
      where: { employeeId, tenantId },
    });
    await tx.attendanceActivityLog.deleteMany({
      where: { employeeId, tenantId },
    });
    await tx.rawPunch.deleteMany({ where: { employeeId, tenantId } });

    await tx.leaveApplication.deleteMany({ where: { employeeId, tenantId } });
    await tx.leaveApplication.updateMany({
      where: { assignedApproverEmployeeId: employeeId, tenantId },
      data: { assignedApproverEmployeeId: null },
    });
    await tx.leaveBalance.deleteMany({ where: { employeeId, tenantId } });

    await tx.task.deleteMany({
      where: { assignedEmployeeId: employeeId, tenantId },
    });

    await tx.employeeDocument.deleteMany({ where: { employeeId } });
    await tx.employeeOffboarding.deleteMany({ where: { employeeId, tenantId } });

    await tx.user.updateMany({
      where: { employeeId, tenantId },
      data: {
        employeeId: null,
        isActive: false,
        authTokenVersion: { increment: 1 },
      },
    });

    await tx.employee.updateMany({
      where: { tenantId, reportingManagerId: employeeId },
      data: { reportingManagerId: null },
    });

    await tx.employee.delete({
      where: { id: employeeId },
    });
  });

  await Promise.all(fileUrls.map((url) => safeUnlinkLocalUpload(url)));

  return { employeeCode: employee.employeeId, deletedAt: new Date() };
}

/**
 * Hard-delete all offboarded employees whose retention window has expired.
 */
export async function hardDeleteExpiredOffboardedEmployees(retentionDays: number) {
  const cutoff = new Date();
  cutoff.setUTCDate(cutoff.getUTCDate() - retentionDays);
  cutoff.setUTCHours(23, 59, 59, 999);

  const expired = await prisma.employee.findMany({
    where: {
      ...disabledEmployeeFilter,
      offboardedAt: { not: null, lte: cutoff },
    },
    select: { id: true, tenantId: true, employeeId: true, offboardedAt: true },
  });

  const results: Array<{
    id: string;
    tenantId: string;
    employeeCode: string;
    ok: boolean;
    error?: string;
  }> = [];

  for (const row of expired) {
    try {
      const deleted = await hardDeleteOffboardedEmployee(row.id, row.tenantId);
      results.push({
        id: row.id,
        tenantId: row.tenantId,
        employeeCode: deleted.employeeCode,
        ok: true,
      });
      logger.info("Hard-deleted expired offboarded employee", {
        employeeId: row.id,
        employeeCode: deleted.employeeCode,
        tenantId: row.tenantId,
        offboardedAt: row.offboardedAt,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      results.push({
        id: row.id,
        tenantId: row.tenantId,
        employeeCode: row.employeeId,
        ok: false,
        error: message,
      });
      logger.error("Failed hard-deleting expired offboarded employee", {
        employeeId: row.id,
        tenantId: row.tenantId,
        error: message,
      });
    }
  }

  return {
    cutoff,
    scanned: expired.length,
    deleted: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    results,
  };
}
