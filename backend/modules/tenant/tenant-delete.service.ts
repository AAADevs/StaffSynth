import { prisma } from "../../src/services/prisma.service";

/** Permanently remove a tenant and all tenant-scoped data. */
export async function deleteTenantAndAllData(tenantId: string) {
  await prisma.$transaction(async (tx) => {
    await tx.attendanceOverrideRequest.deleteMany({ where: { tenantId } });
    await tx.attendanceManualAudit.deleteMany({ where: { tenantId } });
    await tx.attendanceAlert.deleteMany({ where: { tenantId } });
    await tx.reconciliationReport.deleteMany({ where: { tenantId } });
    await tx.rawPunch.deleteMany({ where: { tenantId } });
    await tx.attendanceActivityLog.deleteMany({ where: { tenantId } });
    await tx.attendance.deleteMany({ where: { tenantId } });
    await tx.loanInstallment.deleteMany({
      where: { loan: { tenantId } },
    });
    await tx.payroll.deleteMany({ where: { tenantId } });
    await tx.loan.deleteMany({ where: { tenantId } });
    await tx.leaveApplication.deleteMany({ where: { tenantId } });
    await tx.leaveBalance.deleteMany({ where: { tenantId } });
    await tx.employeeDocument.deleteMany({
      where: { employee: { tenantId } },
    });
    await tx.user.updateMany({
      where: { tenantId },
      data: { employeeId: null, customRoleId: null },
    });
    await tx.employee.deleteMany({ where: { tenantId } });
    await tx.deviceSyncLog.deleteMany({ where: { tenantId } });
    await tx.device.deleteMany({ where: { tenantId } });
    await tx.holiday.deleteMany({ where: { tenantId } });
    await tx.leavePolicy.deleteMany({ where: { tenantId } });
    await tx.shift.deleteMany({ where: { tenantId } });
    await tx.department.deleteMany({ where: { tenantId } });
    await tx.roleDefinition.deleteMany({ where: { tenantId } });
    await tx.user.deleteMany({ where: { tenantId } });
    await tx.tenantSetting.deleteMany({ where: { tenantId } });
    await tx.tenant.delete({ where: { id: tenantId } });
  });
}
