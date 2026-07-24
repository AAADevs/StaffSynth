import { prisma } from "../../src/services/prisma.service";
import { AuthRequest } from "../../src/middlewares/auth.middleware";
import { requesterHasPermission } from "../../src/middlewares/rbac.middleware";

export type PayrollApprovalScope =
  | { mode: "all" }
  | { mode: "department"; departmentId: string };

function scopeError(message: string, statusCode = 403): Error & { statusCode: number } {
  const error = new Error(message) as Error & { statusCode: number };
  error.statusCode = statusCode;
  return error;
}

/**
 * Company-wide approve/hold if user has payroll edit or manage.
 * Approve-only users are limited to their linked employee's department.
 */
export async function resolvePayrollApprovalScope(
  req: AuthRequest,
): Promise<PayrollApprovalScope> {
  const tenantId = req.tenantId;
  const userId = req.user?.id;
  if (!tenantId || !userId) {
    throw scopeError("Unauthorized", 401);
  }

  const canEdit =
    (await requesterHasPermission(req, "payroll", "edit")) ||
    (await requesterHasPermission(req, "payroll", "manage"));

  if (canEdit) {
    return { mode: "all" };
  }

  const canApprove = await requesterHasPermission(req, "payroll", "approve");
  if (!canApprove) {
    throw scopeError("Forbidden: Missing permission payroll:approve");
  }

  const user = await prisma.user.findFirst({
    where: { id: userId, tenantId, isActive: true },
    select: {
      employee: {
        select: { departmentId: true },
      },
    },
  });

  const departmentId = user?.employee?.departmentId;
  if (!departmentId) {
    throw scopeError(
      "Link this user to an employee in a department to approve or hold that department's payroll.",
    );
  }

  return { mode: "department", departmentId };
}

export function assertPeriodInApprovalScope(
  period: { departmentId?: string | null },
  scope: PayrollApprovalScope,
) {
  if (scope.mode === "all") return;
  if (!period.departmentId || period.departmentId !== scope.departmentId) {
    throw scopeError(
      "You can only approve payroll for your own department.",
    );
  }
}

export function assertEmployeeInApprovalScope(
  employeeDepartmentId: string | null | undefined,
  scope: PayrollApprovalScope,
) {
  if (scope.mode === "all") return;
  if (!employeeDepartmentId || employeeDepartmentId !== scope.departmentId) {
    throw scopeError(
      "You can only hold or release salary for employees in your own department.",
    );
  }
}
