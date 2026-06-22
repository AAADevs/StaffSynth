// modules/payroll/payroll.service.ts
import { prisma } from "../../src/services/prisma.service";
import { payrollSnapshotBuilder } from "../../src/payroll/payroll-snapshot-builder.service";
import { payrollRuleEngine } from "../../src/payroll/payroll-rule-engine";
import { generateSalarySlipPDF } from "../../src/payroll/salary-slip-pdf.service";

export class PayrollService {
  async calculateDraftPayroll(
    tenantId: string,
    startDate: string,
    endDate: string,
  ) {
    const periodStart = new Date(startDate);
    const periodEnd = new Date(endDate);

    const employees = await prisma.employee.findMany({
      where: { tenantId, status: "active", deletedAt: null },
    });

    const drafts = [];
    for (const emp of employees) {
      const snapshot = await payrollSnapshotBuilder.buildSnapshot({
        employeeId: emp.id,
        tenantId,
        periodStart,
        periodEnd,
      });

      const calc = payrollRuleEngine.calculate({ snapshot, employee: emp });
      const tax = Number(emp.monthlyTaxDeduction || 0);
      const totalHours = snapshot.workHours + snapshot.overtimeHours;
      const netSalary = calc.grossPay - tax;

      drafts.push({
        employeeId: emp.id,
        employeeName: `${emp.firstName} ${emp.lastName}`,
        presentDays: snapshot.presentDays,
        absentDays: snapshot.absentDays,
        leaveDays: snapshot.leaveDays,
        totalHours: totalHours.toFixed(2),
        basicSalary: Number(emp.basicSalary || 0).toFixed(2),
        medical: Number(emp.medicalAllowance || 0).toFixed(2),
        transport: Number(emp.transportationAllowance || 0).toFixed(2),
        hoursPay: calc.regularPay.toFixed(2),
        grossSalary: calc.grossPay.toFixed(2),
        tax: tax.toFixed(2),
        netSalary: netSalary.toFixed(2),
      });
    }

    return drafts;
  }

  async savePayrollRecord(tenantId: string, data: any) {
    const payrollData: any = {
      tenantId,
      employeeId: data.employeeId,
      month: Number(data.month),
      year: Number(data.year),
      totalHours: data.totalHours || 0,
      presentDays: Number(data.presentDays || 0),
      absentDays: Number(data.absentDays || 0),
      leaveDays: Number(data.leaveDays || 0),
      grossSalary: data.grossSalary || 0,
      netSalary: data.netSalary || 0,
      status: "PENDING_APPROVAL",
    };

    return prisma.payroll.upsert({
      where: {
        employeeId_month_year: {
          employeeId: data.employeeId,
          month: Number(data.month),
          year: Number(data.year),
        },
      },
      update: payrollData,
      create: payrollData,
    });
  }

  async approvePayroll(tenantId: string, payrollId: string, adminId: string) {
    const updateData: any = {
      status: "APPROVED",
      approvedBy: adminId,
      approvedAt: new Date(),
    };

    return prisma.payroll.update({
      where: { id: payrollId, tenantId },
      data: updateData,
    });
  }

  async getEmployeePayrollSummary(
    tenantId: string,
    employeeId: string,
    year: number,
  ) {
    const records = await prisma.payroll.findMany({
      where: {
        tenantId,
        employeeId,
        year,
      },
      orderBy: { month: "desc" },
    });

    const summary = records.reduce(
      (acc, curr) => {
        const gross = Number(curr.grossSalary || 0);
        const net = Number(curr.netSalary || 0);

        acc.totalGross += gross;
        acc.totalNetPay += net;
        acc.totalDeductions += gross - net;

        return acc;
      },
      { totalGross: 0, totalDeductions: 0, totalNetPay: 0 },
    );

    return {
      summary,
      history: records,
    };
  }

  async generateSalarySlipPdf(tenantId: string, payrollId: string) {
    const record = await prisma.payroll.findFirst({
      where: { id: payrollId, tenantId },
      include: {
        employee: { include: { department: true } },
      },
    });

    if (!record) {
      throw new Error("Payroll record not found");
    }

    const settings = await prisma.tenantSetting.findUnique({
      where: { tenantId },
    });

    const grossPay = Number(record.grossSalary || 0);
    const netPay = Number(record.netSalary || 0);
    const taxDeduction = grossPay - netPay;

    const periodStart = new Date(record.year, record.month - 1, 1);
    const periodEnd = new Date(record.year, record.month, 0);

    return generateSalarySlipPDF({
      tenantId,
      companySettings: {
        companyName: settings?.companyName ?? undefined,
        timezone: settings?.timezone ?? undefined,
        currency: record.employee.currency ?? "PKR",
      },
      employee: {
        id: record.employee.id,
        employeeId: record.employee.employeeId,
        firstName: record.employee.firstName,
        lastName: record.employee.lastName,
        email: record.employee.email,
        department: record.employee.department?.name,
        designation: record.employee.position ?? undefined,
        hireDate: record.employee.hireDate,
      },
      entry: {
        id: record.id,
        grossPay,
        netPay,
        taxDeduction: taxDeduction > 0 ? taxDeduction : undefined,
        currency: record.employee.currency ?? "PKR",
        calculatedAt: record.createdAt,
        status: String(record.status ?? "DRAFT"),
      },
      period: {
        periodStart,
        periodEnd,
        status: String(record.status ?? "DRAFT"),
      },
    });
  }
}
