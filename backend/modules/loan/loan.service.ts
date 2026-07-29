import { LoanStatus, LoanType, Prisma } from "@prisma/client";
import { prisma } from "../../src/services/prisma.service";
import { assertEmployeeOperational } from "../employee/employee.filters";

type CreateLoanInput = {
  employeeId: string;
  loanType: "loan" | "advance";
  totalAmount: number;
  monthlyDeduction: number;
  startDate: string;
  notes?: string;
};

function mapStatusToLegacy(status: LoanStatus): string {
  switch (status) {
    case "APPROVED":
    case "ACTIVE":
      return "active";
    case "COMPLETED":
      return "completed";
    case "REJECTED":
      return "cancelled";
    default:
      return "pending";
  }
}

function mapLegacyType(type: LoanType): "loan" | "advance" {
  return type === "ADVANCE" ? "advance" : "loan";
}

export function mapLoanToLegacy(
  loan: Prisma.LoanGetPayload<{
    include: {
      employee: { select: { id: true; firstName: true; lastName: true; employeeId: true } };
    };
  }>,
) {
  return {
    id: loan.id,
    employeeId: loan.employeeId,
    loanType: mapLegacyType(loan.type),
    totalAmount: Number(loan.amount),
    monthlyDeduction: Number(loan.installmentAmount),
    remainingBalance: Number(loan.remainingBalance),
    startDate: loan.disbursementDate ?? loan.createdAt,
    expectedEndDate: null,
    status: mapStatusToLegacy(loan.status),
    notes: loan.reason ?? "",
    createdAt: loan.createdAt,
    updatedAt: loan.updatedAt,
    employee: loan.employee,
    employeeName: `${loan.employee.firstName} ${loan.employee.lastName}`.trim(),
    isArchived: loan.archivedAt != null,
    archivedAt: loan.archivedAt,
  };
}

export class LoanService {
  async getAll(
    tenantId: string,
    filters?: { employeeId?: string; loanType?: string; archived?: boolean },
  ) {
    const where: Prisma.LoanWhereInput = { tenantId };

    if (filters?.archived === true) {
      where.archivedAt = { not: null };
    } else if (filters?.archived === false) {
      where.archivedAt = null;
    }

    if (filters?.employeeId) {
      where.employeeId = filters.employeeId;
    }

    if (filters?.loanType) {
      where.type =
        filters.loanType.toLowerCase() === "advance" ? "ADVANCE" : "LOAN";
    }

    const loans = await prisma.loan.findMany({
      where,
      include: {
        employee: {
          select: { id: true, firstName: true, lastName: true, employeeId: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return loans.map(mapLoanToLegacy);
  }

  async create(tenantId: string, data: CreateLoanInput) {
    const employee = await prisma.employee.findFirst({
      where: { id: data.employeeId, tenantId, deletedAt: null },
    });
    if (!employee) {
      throw new Error("Employee not found");
    }
    assertEmployeeOperational(employee);

    const totalAmount = Number(data.totalAmount);
    const monthlyDeduction = Number(data.monthlyDeduction);

    if (totalAmount <= 0) {
      throw new Error("Total amount must be greater than zero");
    }
    if (monthlyDeduction <= 0) {
      throw new Error("Monthly deduction must be greater than zero");
    }

    const totalInstallments = Math.max(1, Math.ceil(totalAmount / monthlyDeduction));

    const loan = await prisma.loan.create({
      data: {
        tenantId,
        employeeId: data.employeeId,
        type: data.loanType === "advance" ? "ADVANCE" : "LOAN",
        amount: totalAmount,
        installmentAmount: monthlyDeduction,
        totalInstallments,
        remainingBalance: totalAmount,
        reason: data.notes ?? null,
        disbursementDate: new Date(data.startDate),
        status: "ACTIVE",
      },
      include: {
        employee: {
          select: { id: true, firstName: true, lastName: true, employeeId: true },
        },
      },
    });

    return mapLoanToLegacy(loan);
  }

  async update(
    tenantId: string,
    id: string,
    data: Partial<{
      loanType: string;
      totalAmount: number;
      monthlyDeduction: number;
      remainingBalance: number;
      startDate: string;
      status: string;
      notes: string;
    }>,
  ) {
    const existing = await prisma.loan.findFirst({ where: { id, tenantId } });
    if (!existing) {
      throw new Error("Loan not found");
    }
    if (existing.archivedAt) {
      throw new Error("Cannot edit an archived loan");
    }

    const updateData: Prisma.LoanUpdateInput = {};

    if (data.notes !== undefined) updateData.reason = data.notes || null;

    if (data.loanType !== undefined) {
      updateData.type = data.loanType.toLowerCase() === "advance" ? "ADVANCE" : "LOAN";
    }

    let amount = Number(existing.amount);
    let installmentAmount = Number(existing.installmentAmount);
    let remainingBalance = Number(existing.remainingBalance);

    if (data.totalAmount !== undefined) {
      amount = Number(data.totalAmount);
      if (amount <= 0) {
        throw new Error("Total amount must be greater than zero");
      }
      updateData.amount = amount;
    }

    if (data.monthlyDeduction !== undefined) {
      installmentAmount = Number(data.monthlyDeduction);
      if (installmentAmount <= 0) {
        throw new Error("Monthly deduction must be greater than zero");
      }
      updateData.installmentAmount = installmentAmount;
    }

    if (data.remainingBalance !== undefined) {
      remainingBalance = Number(data.remainingBalance);
      if (remainingBalance < 0) {
        throw new Error("Remaining balance cannot be negative");
      }
      updateData.remainingBalance = remainingBalance;
    } else if (data.totalAmount !== undefined && remainingBalance > amount) {
      updateData.remainingBalance = amount;
      remainingBalance = amount;
    }

    if (data.totalAmount !== undefined || data.monthlyDeduction !== undefined) {
      updateData.totalInstallments = Math.max(1, Math.ceil(amount / installmentAmount));
    }

    if (data.startDate !== undefined) {
      updateData.disbursementDate = new Date(data.startDate);
    }

    if (data.status !== undefined) {
      const statusMap: Record<string, LoanStatus> = {
        active: "ACTIVE",
        completed: "COMPLETED",
        cancelled: "REJECTED",
        pending: "PENDING",
        approved: "APPROVED",
      };
      updateData.status = statusMap[data.status.toLowerCase()] ?? existing.status;
    }

    const loan = await prisma.loan.update({
      where: { id },
      data: updateData,
      include: {
        employee: {
          select: { id: true, firstName: true, lastName: true, employeeId: true },
        },
      },
    });

    return mapLoanToLegacy(loan);
  }

  async archive(tenantId: string, id: string) {
    const existing = await prisma.loan.findFirst({ where: { id, tenantId } });
    if (!existing) {
      throw new Error("Loan not found");
    }
    if (existing.archivedAt) {
      throw new Error("Loan is already archived");
    }

    const loan = await prisma.loan.update({
      where: { id },
      data: { archivedAt: new Date() },
      include: {
        employee: {
          select: { id: true, firstName: true, lastName: true, employeeId: true },
        },
      },
    });

    return mapLoanToLegacy(loan);
  }

  async restore(tenantId: string, id: string) {
    const existing = await prisma.loan.findFirst({ where: { id, tenantId } });
    if (!existing) {
      throw new Error("Loan not found");
    }
    if (!existing.archivedAt) {
      throw new Error("Loan is not archived");
    }

    const loan = await prisma.loan.update({
      where: { id },
      data: { archivedAt: null },
      include: {
        employee: {
          select: { id: true, firstName: true, lastName: true, employeeId: true },
        },
      },
    });

    return mapLoanToLegacy(loan);
  }

  async delete(tenantId: string, id: string) {
    const existing = await prisma.loan.findFirst({ where: { id, tenantId } });
    if (!existing) {
      throw new Error("Loan not found");
    }
    await prisma.loan.delete({ where: { id } });
  }
}
