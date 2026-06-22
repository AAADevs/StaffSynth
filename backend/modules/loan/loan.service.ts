import { LoanStatus, LoanType, Prisma } from "@prisma/client";
import { prisma } from "../../src/services/prisma.service";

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
  };
}

export class LoanService {
  async getAll(
    tenantId: string,
    filters?: { employeeId?: string; loanType?: string },
  ) {
    const where: Prisma.LoanWhereInput = { tenantId };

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
      status: string;
      monthlyDeduction: number;
      remainingBalance: number;
      notes: string;
    }>,
  ) {
    const existing = await prisma.loan.findFirst({ where: { id, tenantId } });
    if (!existing) {
      throw new Error("Loan not found");
    }

    const updateData: Prisma.LoanUpdateInput = {};

    if (data.notes !== undefined) updateData.reason = data.notes;
    if (data.monthlyDeduction !== undefined) {
      updateData.installmentAmount = data.monthlyDeduction;
    }
    if (data.remainingBalance !== undefined) {
      updateData.remainingBalance = data.remainingBalance;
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

  async delete(tenantId: string, id: string) {
    const existing = await prisma.loan.findFirst({ where: { id, tenantId } });
    if (!existing) {
      throw new Error("Loan not found");
    }
    await prisma.loan.delete({ where: { id } });
  }
}
