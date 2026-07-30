// modules/payroll/payroll.service.ts
import { prisma } from "../../src/services/prisma.service";
import { payrollSnapshotBuilder } from "../../src/payroll/payroll-snapshot-builder.service";
import { payrollRuleEngine } from "../../src/payroll/payroll-rule-engine";
import { generateSalarySlipPDF } from "../../src/payroll/salary-slip-pdf.service";
import {
  buildBankPaymentCsv,
  hasBankPaymentDetails,
} from "../../src/payroll/bank-payment-export.util";
import {
  isPeriodClosed,
  lockAttendanceForPeriod,
  unlockAttendanceForPeriod,
  assertPayrollDateRangeEditable,
} from "../../src/payroll/payroll-period-lock.service";
import { formatInTimeZone } from "date-fns-tz";
import {
  resolveInactiveDateKey,
  shouldIncludeInactiveEmployeeInPayrollPeriod,
} from "../employee/employee-inactive.util";
import {
  assertEmployeeInApprovalScope,
  assertPeriodInApprovalScope,
  type PayrollApprovalScope,
} from "./payroll-approval-scope";
import {
  buildPayrollPeriodLabel,
  buildSalarySlipFileName,
  mapWithConcurrency,
  sendSalarySlipEmail,
} from "../../src/services/payroll-email.service";
import logger from "../../src/common/logger";

const db = prisma as any;

function toNumber(value: unknown): number {
  if (value === null || value === undefined) return 0;
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function toStatus(value: unknown): string {
  return String(value || "DRAFT").toLowerCase();
}

function parseRequiredDate(value: unknown, fieldName: string): Date {
  if (!value) throw new Error(`${fieldName} is required`);
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) {
    throw new Error(`${fieldName} is invalid`);
  }
  return date;
}

function getMonthYear(date: Date) {
  return {
    month: date.getMonth() + 1,
    year: date.getFullYear(),
  };
}

function mapPeriod(period: any) {
  return {
    ...period,
    companyId: period.tenantId,
    status: String(period.status || "draft").toLowerCase(),
    departmentId: period.departmentId || null,
    department: period.department
      ? {
          id: period.department.id,
          name: period.department.name,
        }
      : period.departmentId
        ? { id: period.departmentId, name: null }
        : null,
  };
}

function mapPayrollEntry(record: any) {
  const grossPay = toNumber(record.grossSalary);
  const netPay = toNumber(record.netSalary);

  return {
    id: record.id,
    payrollPeriodId: record.periodId,
    employeeId: record.employeeId,
    employee: record.employee
      ? {
          id: record.employee.id,
          firstName: record.employee.firstName,
          lastName: record.employee.lastName,
          employeeId: record.employee.employeeId,
        }
      : undefined,
    baseSalary: toNumber(record.baseSalary),
    regularPay: toNumber(record.regularPay),
    overtimeHours: toNumber(record.overtimeHours),
    overtimeRate: toNumber(record.overtimeRate),
    overtimePay: toNumber(record.overtimePay),
    medicalAllowance: toNumber(record.medicalAllowance),
    transportationAllowance: toNumber(record.transportationAllowance),
    houseAllowance: toNumber(record.houseAllowance),
    otherAllowances: toNumber(record.otherAllowances),
    absentDeduction: toNumber(record.absentDeduction),
    grossPay,
    taxDeduction: toNumber(record.taxDeduction),
    loanDeduction: toNumber(record.loanDeduction),
    advanceDeduction: toNumber(record.advanceDeduction),
    otherDeductions: toNumber(record.otherDeductions),
    totalDeductions: toNumber(record.totalDeductions),
    netPay,
    currency: record.currency || record.employee?.currency || "PKR",
    calculationType: record.calculationType || "MONTHLY",
    status: toStatus(record.status),
    onHold: Boolean(record.onHold),
    calculatedAt: record.calculatedAt || record.createdAt,
    calculatedBy: record.calculatedBy,
    notes: record.notes,
    snapshotData: record.snapshotData,
  };
}

export class PayrollService {
  private async getPayrollEligibleEmployees(
    tenantId: string,
    periodStart: Date,
    options?: { departmentId?: string | null },
  ) {
    const settings = await prisma.tenantSetting.findUnique({
      where: { tenantId },
    });
    const timezone = settings?.timezone || "UTC";
    const periodStartKey = formatInTimeZone(periodStart, timezone, "yyyy-MM-dd");

    const employees = await prisma.employee.findMany({
      where: {
        tenantId,
        deletedAt: null,
        ...(options?.departmentId
          ? { departmentId: options.departmentId }
          : {}),
      },
    });

    return employees.filter((employee) => {
      if (employee.status === "active") {
        return true;
      }

      const inactiveDateKey = resolveInactiveDateKey(employee, timezone);
      return shouldIncludeInactiveEmployeeInPayrollPeriod(
        inactiveDateKey,
        periodStartKey,
      );
    });
  }

  async calculateDraftPayroll(
    tenantId: string,
    startDate: string,
    endDate: string,
  ) {
    const periodStart = new Date(startDate);
    const periodEnd = new Date(endDate);

    const employees = await this.getPayrollEligibleEmployees(tenantId, periodStart);

    const drafts = [];
    for (const emp of employees) {
      const snapshot = await payrollSnapshotBuilder.buildSnapshot({
        employeeId: emp.id,
        tenantId,
        periodStart,
        periodEnd,
      });

      const calc = payrollRuleEngine.calculate({ snapshot, employee: emp });
      const tax = toNumber(emp.monthlyTaxDeduction);
      const loanDeductions = await this.getLoanDeductionsForEmployee(
        tenantId,
        emp.id,
        periodEnd,
      );
      const totalHours = snapshot.workHours + snapshot.overtimeHours;
      const netSalary = calc.grossPay - tax - loanDeductions.total;

      drafts.push({
        employeeId: emp.id,
        employeeName: `${emp.firstName} ${emp.lastName}`,
        presentDays: snapshot.presentDays,
        absentDays: snapshot.absentDays,
        leaveDays: snapshot.leaveDays,
        unpaidLeaveDays: snapshot.unpaidLeaveDays,
        holidayDays: snapshot.holidayDays,
        totalDays: snapshot.totalDays,
        totalHours: totalHours.toFixed(2),
        basicSalary: Number(emp.basicSalary || 0).toFixed(2),
        medical: Number(emp.medicalAllowance || 0).toFixed(2),
        transport: Number(emp.transportationAllowance || 0).toFixed(2),
        house: Number(emp.houseAllowance || 0).toFixed(2),
        otherAllowances: Number(emp.otherAllowances || 0).toFixed(2),
        hoursPay: calc.regularPay.toFixed(2),
        overtimeHours: snapshot.overtimeHours.toFixed(2),
        overtimePay: calc.overtimePay.toFixed(2),
        grossSalary: calc.grossPay.toFixed(2),
        absentDeduction: calc.absentDeduction.toFixed(2),
        tax: tax.toFixed(2),
        loanDeduction: loanDeductions.loan.toFixed(2),
        advanceDeduction: loanDeductions.advance.toFixed(2),
        netSalary: netSalary.toFixed(2),
      });
    }

    return drafts;
  }

  async listPeriods(tenantId: string) {
    const periods = await db.payrollPeriod.findMany({
      where: { tenantId },
      include: {
        department: { select: { id: true, name: true } },
      },
      orderBy: [{ year: "desc" }, { month: "desc" }, { periodStart: "desc" }],
    });
    return periods.map(mapPeriod);
  }

  async createPeriod(
    tenantId: string,
    data: {
      periodStart?: string;
      periodEnd?: string;
      notes?: string;
      departmentId?: string;
    },
  ) {
    const periodStart = parseRequiredDate(data.periodStart, "periodStart");
    const periodEnd = parseRequiredDate(data.periodEnd, "periodEnd");

    if (periodEnd < periodStart) {
      throw new Error("periodEnd must be after periodStart");
    }

    const departmentId = data.departmentId ? String(data.departmentId) : "";
    if (!departmentId) {
      throw new Error("departmentId is required");
    }

    const department = await prisma.department.findFirst({
      where: { id: departmentId, tenantId },
      select: { id: true, name: true, isActive: true },
    });
    if (!department) {
      throw new Error("Department not found");
    }
    if (department.isActive === false) {
      throw new Error("Cannot create payroll for an inactive department");
    }

    await assertPayrollDateRangeEditable(tenantId, periodStart, periodEnd, {
      departmentId,
    });

    const { month, year } = getMonthYear(periodStart);
    try {
      const period = await db.payrollPeriod.create({
        data: {
          tenantId,
          departmentId,
          periodStart,
          periodEnd,
          month,
          year,
          notes: data.notes || null,
          status: "draft",
        },
        include: {
          department: { select: { id: true, name: true } },
        },
      });

      return mapPeriod(period);
    } catch (error: any) {
      if (error?.code === "P2002") {
        throw new Error(
          "A payroll period already exists for this department and date range",
        );
      }
      throw error;
    }
  }

  async deletePeriod(tenantId: string, periodId: string) {
    const period = await this.getPeriodOrThrow(tenantId, periodId);
    const status = String(period.status || "").toLowerCase();

    await prisma.$transaction(async (tx) => {
      if (status === "approved" || status === "locked") {
        await unlockAttendanceForPeriod(tenantId, period.id, tx);
      }

      const payrolls = await tx.payroll.findMany({
        where: { tenantId, periodId: period.id },
        select: { id: true },
      });
      const payrollIds = payrolls.map((p) => p.id);

      if (payrollIds.length > 0) {
        await tx.loanInstallment.updateMany({
          where: { payrollId: { in: payrollIds } },
          data: { payrollId: null },
        });

        await tx.payroll.deleteMany({
          where: { id: { in: payrollIds } },
        });
      }

      await (tx as any).payrollPeriod.delete({
        where: { id: period.id },
      });
    });

    return { periodId: period.id, deleted: true };
  }

  async activatePeriod(tenantId: string, periodId: string) {
    const period = await this.getPeriodOrThrow(tenantId, periodId);
    if (period.status === "locked") {
      throw new Error("Locked payroll periods cannot be activated");
    }

    const updated = await db.payrollPeriod.update({
      where: { id: period.id },
      data: { status: "processing" },
    });
    return mapPeriod(updated);
  }

  async closePeriod(tenantId: string, periodId: string, userId?: string) {
    return this.markPeriodPaid(tenantId, periodId, userId);
  }

  async calculatePeriodPayroll(
    tenantId: string,
    periodId: string,
    calculatedBy?: string,
    options?: { excludeEmployeeIds?: string[] },
  ) {
    const period = await this.getPeriodOrThrow(tenantId, periodId);
    if (period.status === "approved" || period.status === "locked") {
      throw new Error("Approved or locked payroll periods cannot be recalculated");
    }

    const excludeIds = new Set(
      (options?.excludeEmployeeIds || []).map((id) => String(id)),
    );

    const employees = (
      await this.getPayrollEligibleEmployees(tenantId, period.periodStart, {
        departmentId: period.departmentId || null,
      })
    ).filter((employee) => !excludeIds.has(employee.id));

    // Mark excluded employees as on-hold if they already have an entry in this period.
    if (excludeIds.size > 0) {
      const excludedEntries = await prisma.payroll.findMany({
        where: {
          tenantId,
          periodId: period.id,
          employeeId: { in: Array.from(excludeIds) },
        },
        select: { id: true },
      });
      if (excludedEntries.length > 0) {
        const excludedPayrollIds = excludedEntries.map((e) => e.id);
        await prisma.payroll.updateMany({
          where: { id: { in: excludedPayrollIds } },
          data: { onHold: true } as any,
        });
        await prisma.loanInstallment.updateMany({
          where: {
            status: "PENDING",
            payrollId: { in: excludedPayrollIds },
          },
          data: { payrollId: null },
        });
      }
    }

    const entries = [];
    for (const employee of employees) {
      const entry = await this.calculateEmployeeForPeriod(
        tenantId,
        period,
        employee,
        calculatedBy,
      );
      entries.push(entry);
    }

    await db.payrollPeriod.update({
      where: { id: period.id },
      data: { status: "processing" },
    });

    return {
      periodId,
      entriesCalculated: entries.length,
      entriesExcluded: excludeIds.size,
      entries,
    };
  }

  async getPeriodEntries(tenantId: string, periodId: string) {
    await this.getPeriodOrThrow(tenantId, periodId);
    const records = await prisma.payroll.findMany({
      where: { tenantId, periodId },
      include: {
        employee: { select: { id: true, firstName: true, lastName: true, employeeId: true, currency: true } },
      },
      orderBy: { employee: { firstName: "asc" } },
    } as any);

    return records.map(mapPayrollEntry);
  }

  async getEntry(tenantId: string, payrollId: string) {
    const record: any = await prisma.payroll.findFirst({
      where: { id: payrollId, tenantId },
      include: {
        employee: { select: { id: true, firstName: true, lastName: true, employeeId: true, currency: true } },
      },
    } as any);
    if (!record) throw new Error("Payroll entry not found");
    return mapPayrollEntry(record);
  }

  async getEntrySnapshot(tenantId: string, payrollId: string) {
    const record: any = await db.payroll.findFirst({
      where: { id: payrollId, tenantId },
      select: { snapshotData: true },
    } as any);
    if (!record) throw new Error("Payroll entry not found");
    return record.snapshotData || null;
  }

  async updateEntry(
    tenantId: string,
    payrollId: string,
    data: {
      grossPay?: number;
      taxDeduction?: number;
      loanDeduction?: number;
      advanceDeduction?: number;
      otherDeductions?: number;
      notes?: string;
    },
  ) {
    const existing = await prisma.payroll.findFirst({
      where: { id: payrollId, tenantId },
    });
    if (!existing) throw new Error("Payroll entry not found");
    if (String(existing.status) === "PAID") {
      throw new Error("Paid payroll entries cannot be edited");
    }

    if ((existing as any).periodId) {
      const period = await db.payrollPeriod.findFirst({
        where: { id: (existing as any).periodId, tenantId },
      });
      if (period && isPeriodClosed(period.status)) {
        throw new Error(
          "Payroll entries in approved or locked periods cannot be edited",
        );
      }
    }

    const grossPay =
      data.grossPay !== undefined ? toNumber(data.grossPay) : toNumber((existing as any).grossSalary);
    const taxDeduction =
      data.taxDeduction !== undefined ? toNumber(data.taxDeduction) : toNumber((existing as any).taxDeduction);
    const loanDeduction =
      data.loanDeduction !== undefined ? toNumber(data.loanDeduction) : toNumber((existing as any).loanDeduction);
    const advanceDeduction =
      data.advanceDeduction !== undefined ? toNumber(data.advanceDeduction) : toNumber((existing as any).advanceDeduction);
    const otherDeductions =
      data.otherDeductions !== undefined ? toNumber(data.otherDeductions) : toNumber((existing as any).otherDeductions);
    const totalDeductions = roundMoney(
      taxDeduction + loanDeduction + advanceDeduction + otherDeductions,
    );
    const netSalary = roundMoney(grossPay - totalDeductions);

    const record = await prisma.payroll.update({
      where: { id: payrollId },
      data: {
        grossSalary: grossPay,
        netSalary,
        taxDeduction,
        loanDeduction,
        advanceDeduction,
        otherDeductions,
        totalDeductions,
        notes: data.notes ?? (existing as any).notes,
      } as any,
      include: {
        employee: { select: { id: true, firstName: true, lastName: true, employeeId: true, currency: true } },
      },
    } as any);

    return mapPayrollEntry(record);
  }

  async setEntryOnHold(
    tenantId: string,
    payrollId: string,
    onHold: boolean,
    options?: {
      scope?: PayrollApprovalScope;
    },
  ) {
    const existing = await prisma.payroll.findFirst({
      where: { id: payrollId, tenantId },
      include: {
        period: true,
        employee: { select: { id: true, departmentId: true } },
      } as any,
    } as any);
    if (!existing) throw new Error("Payroll entry not found");

    if (options?.scope) {
      assertEmployeeInApprovalScope(
        (existing as any).employee?.departmentId,
        options.scope,
      );
    }

    const periodStatus = String((existing as any).period?.status || "").toLowerCase();
    if (periodStatus === "locked") {
      throw new Error("Cannot change hold status on a locked payroll period");
    }
    if (String(existing.status) === "PAID") {
      throw new Error("Paid payroll entries cannot be held or released");
    }

    const record = await prisma.payroll.update({
      where: { id: payrollId },
      data: {
        onHold,
        ...(onHold && String(existing.status) === "APPROVED"
          ? {
              status: "PENDING_APPROVAL",
              approvedBy: null,
              approvedAt: null,
            }
          : !onHold && periodStatus === "approved"
            ? {
                status: "APPROVED",
                approvedAt: new Date(),
              }
            : {}),
      } as any,
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeId: true,
            currency: true,
          },
        },
      },
    } as any);

    if (onHold) {
      await prisma.loanInstallment.updateMany({
        where: { payrollId, status: "PENDING" },
        data: { payrollId: null },
      });
    }

    return mapPayrollEntry(record);
  }

  async exportPeriodPaymentFile(tenantId: string, periodId: string) {
    const period = await this.getPeriodOrThrow(tenantId, periodId);
    const status = String(period.status || "").toLowerCase();
    if (status !== "approved" && status !== "locked") {
      throw new Error(
        "Payment export is available after the period is approved or locked",
      );
    }

    const records = await prisma.payroll.findMany({
      where: {
        tenantId,
        periodId,
        onHold: false,
        status: { in: ["APPROVED", "PAID"] } as any,
      } as any,
      include: {
        employee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            employeeId: true,
            currency: true,
            bankName: true,
            accountTitle: true,
            accountNumber: true,
            iban: true,
            bankBranchName: true,
          },
        },
      },
      orderBy: { employee: { firstName: "asc" } },
    } as any);

    const periodStart = period.periodStart
      ? new Date(period.periodStart).toISOString().slice(0, 10)
      : "";
    const periodEnd = period.periodEnd
      ? new Date(period.periodEnd).toISOString().slice(0, 10)
      : "";

    const rows = [];
    for (const record of records as any[]) {
      const employee = record.employee || {};
      const amount = toNumber(record.netSalary);
      if (amount <= 0) continue;
      rows.push({
        employeeCode: String(employee.employeeId || employee.id || ""),
        employeeName:
          `${employee.firstName || ""} ${employee.lastName || ""}`.trim() ||
          "Unknown",
        accountTitle: String(employee.accountTitle || ""),
        bankName: String(employee.bankName || ""),
        accountNumber: String(employee.accountNumber || ""),
        iban: String(employee.iban || ""),
        bankBranchName: String(employee.bankBranchName || ""),
        amount,
        currency: String(record.currency || employee.currency || "PKR"),
        periodStart,
        periodEnd,
        missingBankDetails: !hasBankPaymentDetails(employee),
      });
    }

    const csv = buildBankPaymentCsv(rows);
    const missingBankCount = rows.filter((r) => r.missingBankDetails).length;
    const deptSlug = String(period.department?.name || period.departmentId || "all")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "all";
    const filename = `payroll-payment-${deptSlug}-${period.year}-${String(period.month).padStart(2, "0")}.csv`;

    return {
      filename,
      csv,
      rowCount: rows.length,
      missingBankCount,
      totalAmount: rows.reduce((sum, row) => sum + row.amount, 0),
    };
  }

  async approvePeriodPayroll(
    tenantId: string,
    periodId: string,
    adminId: string,
    options?: {
      scope?: PayrollApprovalScope;
    },
  ) {
    const period = await this.getPeriodOrThrow(tenantId, periodId);
    if (period.status === "locked") {
      throw new Error("Locked payroll periods are already closed");
    }

    if (options?.scope) {
      assertPeriodInApprovalScope(period, options.scope);
    }

    const result = await prisma.$transaction(async (tx) => {
      const update = await tx.payroll.updateMany({
        where: { tenantId, periodId, onHold: false } as any,
        data: {
          status: "APPROVED",
          approvedBy: adminId,
          approvedAt: new Date(),
        } as any,
      });
      const updatedPeriod = await (tx as any).payrollPeriod.update({
        where: { id: period.id },
        data: {
          status: "approved",
          approvedBy: adminId,
          approvedAt: new Date(),
        },
      });
      const attendanceRecordsLocked = await lockAttendanceForPeriod(
        tenantId,
        periodId,
        tx,
      );
      return { update, updatedPeriod, attendanceRecordsLocked };
    });

    const heldCount = await prisma.payroll.count({
      where: { tenantId, periodId, onHold: true } as any,
    });

    return {
      periodId,
      entriesApproved: result.update.count,
      entriesHeld: heldCount,
      attendanceRecordsLocked: result.attendanceRecordsLocked,
      period: mapPeriod(result.updatedPeriod),
    };
  }

  async markPeriodPaid(tenantId: string, periodId: string, userId?: string) {
    const period = await this.getPeriodOrThrow(tenantId, periodId);
    if (period.status !== "approved" && period.status !== "locked") {
      throw new Error("Only approved payroll periods can be locked/paid");
    }

    // Only email slips on the first lock transition (approved → locked).
    const shouldEmailSalarySlips = period.status === "approved";

    const now = new Date();
    const result = await prisma.$transaction(async (tx) => {
      const payrolls = await tx.payroll.findMany({
        where: { tenantId, periodId, onHold: false } as any,
        select: { id: true },
      });
      const payrollIds = payrolls.map((p) => p.id);

      if (payrollIds.length > 0) {
        await tx.payroll.updateMany({
          where: { id: { in: payrollIds } },
          data: { status: "PAID", paidBy: userId || null, paidAt: now } as any,
        });
      }

      if (payrollIds.length > 0) {
        const installments = await tx.loanInstallment.findMany({
          where: {
            payrollId: { in: payrollIds },
            status: "PENDING",
          },
          include: { loan: true },
        });

        for (const installment of installments) {
          await tx.loanInstallment.update({
            where: { id: installment.id },
            data: { status: "PAID", paidDate: now },
          });

          const remainingBalance = Math.max(
            0,
            toNumber(installment.loan.remainingBalance) - toNumber(installment.amount),
          );
          await tx.loan.update({
            where: { id: installment.loanId },
            data: {
              remainingBalance,
              status: remainingBalance <= 0 ? "COMPLETED" : installment.loan.status,
            } as any,
          });
        }
      }

      const updatedPeriod = await (tx as any).payrollPeriod.update({
        where: { id: period.id },
        data: { status: "locked", lockedBy: userId || null, lockedAt: now },
      });

      const attendanceRecordsLocked = await lockAttendanceForPeriod(
        tenantId,
        periodId,
        tx,
      );

      return {
        updatedPeriod,
        paidCount: payrollIds.length,
        payrollIds,
        attendanceRecordsLocked,
      };
    });

    if (shouldEmailSalarySlips && result.payrollIds.length > 0) {
      void this.notifySalarySlipsForPaidPayrolls(
        tenantId,
        result.updatedPeriod,
        result.payrollIds,
      ).catch((error) => {
        logger.error("Failed to send salary slip emails after payroll lock", {
          tenantId,
          periodId,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }

    const heldCount = await prisma.payroll.count({
      where: { tenantId, periodId, onHold: true } as any,
    });

    return {
      periodId,
      entriesPaid: result.paidCount,
      entriesHeld: heldCount,
      attendanceRecordsLocked: result.attendanceRecordsLocked,
      period: mapPeriod(result.updatedPeriod),
    };
  }

  private async notifySalarySlipsForPaidPayrolls(
    tenantId: string,
    period: { periodStart?: Date | string; periodEnd?: Date | string },
    payrollIds: string[],
  ) {
    const records = await db.payroll.findMany({
      where: {
        tenantId,
        id: { in: payrollIds },
        onHold: false,
        status: "PAID",
      },
      select: {
        id: true,
        netSalary: true,
        employee: {
          select: {
            employeeId: true,
            firstName: true,
            lastName: true,
            email: true,
            currency: true,
          },
        },
      },
    });

    const periodLabel = buildPayrollPeriodLabel(
      period.periodStart ?? new Date(),
      period.periodEnd ?? new Date(),
    );

    await mapWithConcurrency(records, 3, async (record: any) => {
      const to = record.employee?.email?.trim();
      if (!to) {
        logger.warn("Salary slip email skipped: employee has no email", {
          tenantId,
          payrollId: record.id,
          employeeCode: record.employee?.employeeId,
        });
        return;
      }

      try {
        const pdfBuffer = await this.generateSalarySlipPdfForEmployee(
          tenantId,
          record.id,
        );
        const pdfFileName = buildSalarySlipFileName({
          employeeCode: record.employee.employeeId,
          periodStart: period.periodStart ?? new Date(),
        });

        await sendSalarySlipEmail({
          to,
          firstName: record.employee.firstName,
          lastName: record.employee.lastName,
          employeeCode: record.employee.employeeId,
          periodLabel,
          netSalary: toNumber(record.netSalary),
          currency: record.employee.currency || "PKR",
          pdfBuffer,
          pdfFileName,
        });

        logger.info("Salary slip email sent", {
          tenantId,
          payrollId: record.id,
          to,
        });
      } catch (error) {
        logger.error("Failed to send salary slip email", {
          tenantId,
          payrollId: record.id,
          to,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    });
  }

  async savePayrollRecord(tenantId: string, data: any) {
    const month = Number(data.month);
    const year = Number(data.year);
    const rangeStart = new Date(year, month - 1, 1);
    const rangeEnd = new Date(year, month, 0, 23, 59, 59, 999);
    await assertPayrollDateRangeEditable(tenantId, rangeStart, rangeEnd);

    const grossSalary = toNumber(data.grossSalary);
    const taxDeduction = toNumber(data.taxDeduction ?? data.tax);
    const loanDeduction = toNumber(data.loanDeduction);
    const advanceDeduction = toNumber(data.advanceDeduction);
    const otherDeductions = toNumber(data.otherDeductions);
    const totalDeductions =
      taxDeduction + loanDeduction + advanceDeduction + otherDeductions;
    const payrollData: any = {
      tenantId,
      employeeId: data.employeeId,
      month: Number(data.month),
      year: Number(data.year),
      totalHours: data.totalHours || 0,
      presentDays: Number(data.presentDays || 0),
      absentDays: Number(data.absentDays || 0),
      leaveDays: Number(data.leaveDays || 0),
      grossSalary,
      netSalary: data.netSalary ?? roundMoney(grossSalary - totalDeductions),
      baseSalary: toNumber(data.baseSalary ?? data.basicSalary),
      regularPay: toNumber(data.regularPay ?? data.hoursPay),
      overtimeHours: toNumber(data.overtimeHours),
      overtimePay: toNumber(data.overtimePay),
      medicalAllowance: toNumber(data.medicalAllowance ?? data.medical),
      transportationAllowance: toNumber(data.transportationAllowance ?? data.transport),
      houseAllowance: toNumber(data.houseAllowance ?? data.house),
      otherAllowances: toNumber(data.otherAllowances),
      taxDeduction,
      loanDeduction,
      advanceDeduction,
      otherDeductions,
      totalDeductions,
      currency: data.currency || "PKR",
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
    const existing = await prisma.payroll.findFirst({
      where: { id: payrollId, tenantId },
      include: { period: true } as any,
    });
    if (!existing) {
      throw new Error("Payroll entry not found");
    }

    if ((existing as any).period) {
      if (isPeriodClosed((existing as any).period.status)) {
        throw new Error(
          "Payroll entries in approved or locked periods cannot be approved individually",
        );
      }
    } else {
      const rangeStart = new Date(existing.year, existing.month - 1, 1);
      const rangeEnd = new Date(existing.year, existing.month, 0, 23, 59, 59, 999);
      await assertPayrollDateRangeEditable(tenantId, rangeStart, rangeEnd);
    }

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
      include: { period: true } as any,
      orderBy: { month: "desc" },
    } as any);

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

  async generateSalarySlipPdf(
    tenantId: string,
    payrollId: string,
    employeeId?: string,
  ) {
    return this.generateSalarySlipPdfForEmployee(tenantId, payrollId, employeeId);
  }

  async generateSalarySlipPdfForEmployee(
    tenantId: string,
    payrollId: string,
    employeeId?: string,
  ) {
    const record: any = await db.payroll.findFirst({
      where: {
        id: payrollId,
        tenantId,
        ...(employeeId ? { employeeId } : {}),
      },
      include: {
        employee: { include: { department: true } },
        period: true,
      },
    } as any);

    if (!record) {
      throw new Error("Payroll record not found");
    }

    const settings = await prisma.tenantSetting.findUnique({
      where: { tenantId },
    });

    const grossPay = toNumber(record.grossSalary);
    const netPay = toNumber(record.netSalary);
    const taxDeduction = toNumber((record as any).taxDeduction);

    const periodStart = (record as any).period?.periodStart ?? new Date(record.year, record.month - 1, 1);
    const periodEnd = (record as any).period?.periodEnd ?? new Date(record.year, record.month, 0);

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
        baseSalary: toNumber((record as any).baseSalary),
        regularPay: toNumber((record as any).regularPay),
        overtimePay: toNumber((record as any).overtimePay),
        medicalAllowance: toNumber((record as any).medicalAllowance),
        transportationAllowance: toNumber((record as any).transportationAllowance),
        houseAllowance: toNumber((record as any).houseAllowance),
        otherAllowances: toNumber((record as any).otherAllowances),
        absentDeduction: toNumber((record as any).absentDeduction),
        grossPay,
        netPay,
        taxDeduction: taxDeduction > 0 ? taxDeduction : undefined,
        loanDeduction: toNumber((record as any).loanDeduction) || undefined,
        advanceDeduction: toNumber((record as any).advanceDeduction) || undefined,
        currency: record.employee.currency ?? "PKR",
        calculatedAt: record.createdAt,
        paidAt: (record as any).paidAt,
        status: String(record.status ?? "DRAFT"),
      },
      period: {
        periodStart,
        periodEnd,
        status: String(record.status ?? "DRAFT"),
      },
    });
  }

  async getPayrollByMonth(tenantId: string, year: number, month: number) {
    const records = await prisma.payroll.findMany({
      where: { tenantId, year, month },
      include: {
        employee: { select: { id: true, firstName: true, lastName: true, employeeId: true, currency: true } },
      },
      orderBy: { employee: { firstName: "asc" } },
    } as any);
    return records.map(mapPayrollEntry);
  }

  async listEmployeePayslips(tenantId: string, employeeId: string, year?: number) {
    const records = await prisma.payroll.findMany({
      where: {
        tenantId,
        employeeId,
        ...(year ? { year } : {}),
        status: { in: ["APPROVED", "PAID"] } as any,
      },
      include: { period: true } as any,
      orderBy: [{ year: "desc" }, { month: "desc" }],
    } as any);

    return records.map((record: any) => ({
      id: record.id,
      grossPay: toNumber(record.grossSalary),
      netPay: toNumber(record.netSalary),
      status: toStatus(record.status),
      currency: record.currency || "PKR",
      periodStart: record.period?.periodStart ?? null,
      periodEnd: record.period?.periodEnd ?? null,
      calculatedAt: record.calculatedAt || record.createdAt,
      paidAt: record.paidAt,
      month: record.month,
      year: record.year,
    }));
  }

  private async calculateEmployeeForPeriod(
    tenantId: string,
    period: any,
    employee: any,
    calculatedBy?: string,
  ) {
    const snapshot = await payrollSnapshotBuilder.buildSnapshot({
      employeeId: employee.id,
      tenantId,
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
    });
    const calc = payrollRuleEngine.calculate({ snapshot, employee });
    const deductions = await this.getLoanDeductionsForEmployee(
      tenantId,
      employee.id,
      period.periodEnd,
    );
    const taxDeduction = toNumber(employee.monthlyTaxDeduction);
    const totalDeductions = roundMoney(
      taxDeduction + deductions.loan + deductions.advance,
    );
    const netSalary = roundMoney(calc.grossPay - totalDeductions);
    const overtimeRate =
      toNumber(employee.overtimeHourlyRate) ||
      toNumber(employee.hourlyRate) * toNumber(employee.overtimeRate || 1.5) ||
      toNumber(employee.overtimeRate);

    const existing = await prisma.payroll.findFirst({
      where: { employeeId: employee.id, month: period.month, year: period.year },
    });
    const preserveOnHold = Boolean((existing as any)?.onHold);

    const payrollData = {
      tenantId,
      employeeId: employee.id,
      periodId: period.id,
      month: period.month,
      year: period.year,
      totalHours: roundMoney(snapshot.workHours + snapshot.overtimeHours),
      presentDays: snapshot.presentDays,
      absentDays: snapshot.absentDays,
      leaveDays: snapshot.leaveDays,
      grossSalary: calc.grossPay,
      netSalary,
      baseSalary: calc.baseSalary,
      regularPay: calc.regularPay,
      overtimeHours: snapshot.overtimeHours,
      overtimeRate,
      overtimePay: calc.overtimePay,
      medicalAllowance: calc.medicalAllowance,
      transportationAllowance: calc.transportationAllowance,
      houseAllowance: calc.houseAllowance,
      otherAllowances: calc.otherAllowances,
      absentDeduction: calc.absentDeduction,
      taxDeduction,
      loanDeduction: deductions.loan,
      advanceDeduction: deductions.advance,
      otherDeductions: 0,
      totalDeductions,
      currency: calc.currency,
      calculationType: calc.calculationType,
      snapshotData: {
        ...snapshot,
        loanInstallmentIds: deductions.installmentIds,
        generatedLoanInstallments: deductions.generatedInstallments.map((i) => i.loanId),
      },
      calculatedAt: new Date(),
      calculatedBy: calculatedBy || null,
      status: "PENDING_APPROVAL",
      onHold: preserveOnHold,
    };

    const record = existing
      ? await prisma.payroll.update({
          where: { id: existing.id },
          data: payrollData as any,
          include: { employee: { select: { id: true, firstName: true, lastName: true, employeeId: true, currency: true } } },
        } as any)
      : await prisma.payroll.create({
          data: payrollData as any,
          include: { employee: { select: { id: true, firstName: true, lastName: true, employeeId: true, currency: true } } },
        } as any);

    await prisma.loanInstallment.updateMany({
      where: { payrollId: record.id, status: "PENDING" },
      data: { payrollId: null },
    });
    if (!preserveOnHold && deductions.installmentIds.length > 0) {
      await prisma.loanInstallment.updateMany({
        where: { id: { in: deductions.installmentIds }, status: "PENDING" },
        data: { payrollId: record.id },
      });
    }
    if (!preserveOnHold) {
      for (const planned of deductions.generatedInstallments) {
        const created = await prisma.loanInstallment.create({
          data: {
            loanId: planned.loanId,
            amount: planned.amount,
            scheduledDate: period.periodEnd,
            status: "PENDING",
            payrollId: record.id,
          },
        });
        deductions.installmentIds.push(created.id);
      }
    }

    return mapPayrollEntry({
      ...record,
      snapshotData: {
        ...payrollData.snapshotData,
        loanInstallmentIds: deductions.installmentIds,
      },
    });
  }

  private async getPeriodOrThrow(tenantId: string, periodId: string) {
    const period = await db.payrollPeriod.findFirst({
      where: { id: periodId, tenantId },
      include: {
        department: { select: { id: true, name: true } },
      },
    });
    if (!period) throw new Error("Payroll period not found");
    return period;
  }

  private async getLoanDeductionsForEmployee(
    tenantId: string,
    employeeId: string,
    periodEnd: Date,
  ): Promise<{
    loan: number;
    advance: number;
    total: number;
    installmentIds: string[];
    generatedInstallments: { loanId: string; amount: number }[];
  }> {
    const installments: any[] = await prisma.loanInstallment.findMany({
      where: {
        status: "PENDING",
        scheduledDate: { lte: periodEnd },
        loan: {
          tenantId,
          employeeId,
          status: { in: ["APPROVED", "ACTIVE"] },
          archivedAt: null,
        },
      },
      include: { loan: true },
    } as any);

    const loansWithInstallments = new Set(installments.map((i) => i.loanId));
    const activeLoans = await prisma.loan.findMany({
      where: {
        tenantId,
        employeeId,
        status: { in: ["APPROVED", "ACTIVE"] },
        remainingBalance: { gt: 0 },
        archivedAt: null,
        NOT: { id: { in: Array.from(loansWithInstallments) } },
      },
    } as any);

    let loan = 0;
    let advance = 0;
    const installmentIds: string[] = [];
    const generatedInstallments: { loanId: string; amount: number }[] = [];

    for (const installment of installments) {
      const amount = Math.min(
        toNumber(installment.amount),
        toNumber(installment.loan.remainingBalance) || toNumber(installment.amount),
      );
      if (installment.loan.type === "ADVANCE") advance += amount;
      else loan += amount;
      installmentIds.push(installment.id);
    }

    for (const activeLoan of activeLoans) {
      const amount = Math.min(
        toNumber(activeLoan.installmentAmount) || toNumber(activeLoan.remainingBalance),
        toNumber(activeLoan.remainingBalance),
      );
      if (amount <= 0) continue;
      if (activeLoan.type === "ADVANCE") advance += amount;
      else loan += amount;
      generatedInstallments.push({ loanId: activeLoan.id, amount });
    }

    loan = roundMoney(loan);
    advance = roundMoney(advance);
    return {
      loan,
      advance,
      total: roundMoney(loan + advance),
      installmentIds,
      generatedInstallments,
    };
  }
}
