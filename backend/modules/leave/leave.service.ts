import { Decimal } from "@prisma/client/runtime/library";
import { prisma } from "../../src/services/prisma.service";
import {
  AttendanceStatus,
  LeaveStatus,
  LeaveType,
  Prisma,
} from "@prisma/client";
import { formatInTimeZone } from "date-fns-tz";
import {
  computeCountableLeaveDays,
  type HolidayDateRange,
} from "./leave-days.util";
import { assertWorkDatesMutable } from "../../src/payroll/payroll-period-lock.service";
import { leaveAccrualService } from "./leave-accrual.service";
import { assertEmployeeOperational } from "../employee/employee.filters";
import { sendLeaveApprovedEmail } from "../../src/services/leave-email.service";
import logger from "../../src/common/logger";

function inferLeaveType(name: string): LeaveType {
  const normalized = name.toLowerCase();
  if (normalized.includes("sick")) return LeaveType.SICK;
  if (normalized.includes("casual")) return LeaveType.CASUAL;
  if (normalized.includes("unpaid")) return LeaveType.UNPAID;
  return LeaveType.ANNUAL;
}

function forbiddenError(message: string): Error {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = 403;
  return err;
}

function notFoundError(message: string): Error {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = 404;
  return err;
}

function validationError(message: string): Error {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = 400;
  return err;
}

type LeaveCalendarContext = {
  timezone: string;
  workingDays: Record<string, boolean> | null;
  holidays: HolidayDateRange[];
};

type TxClient = Prisma.TransactionClient;

export class LeaveService {
  private async loadLeaveCalendarContext(
    tenantId: string,
  ): Promise<LeaveCalendarContext> {
    const [settings, holidays] = await Promise.all([
      prisma.tenantSetting.findUnique({ where: { tenantId } }),
      prisma.holiday.findMany({ where: { tenantId } }),
    ]);

    return {
      timezone: settings?.timezone || "UTC",
      workingDays: (settings?.workingDays as Record<string, boolean> | null) ?? null,
      holidays,
    };
  }

  private resolveLeaveDays(
    startDate: Date,
    endDate: Date,
    calendar: LeaveCalendarContext,
  ) {
    const result = computeCountableLeaveDays({
      startDate,
      endDate,
      timezone: calendar.timezone,
      workingDays: calendar.workingDays,
      holidays: calendar.holidays,
    });

    if (result.totalDays <= 0) {
      throw validationError(
        "Leave range has no countable working days (weekends/holidays only).",
      );
    }

    return result;
  }

  private async assertNoOverlappingLeave(
    tenantId: string,
    employeeId: string,
    startDate: Date,
    endDate: Date,
    excludeLeaveId?: string,
  ) {
    const overlapping = await prisma.leaveApplication.findFirst({
      where: {
        tenantId,
        employeeId,
        status: { in: [LeaveStatus.PENDING, LeaveStatus.APPROVED] },
        ...(excludeLeaveId ? { id: { not: excludeLeaveId } } : {}),
        startDate: { lte: endDate },
        endDate: { gte: startDate },
      },
      select: { id: true, startDate: true, endDate: true, status: true },
    });

    if (overlapping) {
      throw validationError(
        `Leave dates overlap an existing ${overlapping.status.toLowerCase()} request (${formatInTimeZone(overlapping.startDate, "UTC", "yyyy-MM-dd")} – ${formatInTimeZone(overlapping.endDate, "UTC", "yyyy-MM-dd")}).`,
      );
    }
  }

  private async ensureLeaveBalanceRecord(
    tx: TxClient,
    tenantId: string,
    employeeId: string,
    leavePolicyId: string,
    year: number,
  ) {
    const existing = await tx.leaveBalance.findUnique({
      where: {
        employeeId_leavePolicyId_year: {
          employeeId,
          leavePolicyId,
          year,
        },
      },
    });
    if (existing) return existing;

    const policy = await tx.leavePolicy.findFirst({
      where: { id: leavePolicyId, tenantId },
    });
    if (!policy) {
      throw notFoundError("Leave policy not found");
    }

    const initial = leaveAccrualService.getInitialBalanceForPolicy(policy);
    return tx.leaveBalance.create({
      data: {
        tenantId,
        employeeId,
        leavePolicyId,
        year,
        totalAllocated: initial.totalAllocated,
        used: initial.used,
        available: initial.available,
      },
    });
  }

  private async applyApprovedLeaveSideEffects(
    tx: TxClient,
    tenantId: string,
    leave: {
      employeeId: string;
      leavePolicyId: string;
      startDate: Date;
      endDate: Date;
      totalDays: number;
    },
    workDateKeys: string[],
  ) {
    await assertWorkDatesMutable(tenantId, workDateKeys, {
      employeeId: leave.employeeId,
    });

    for (const workDate of workDateKeys) {
      await tx.attendance.upsert({
        where: {
          employeeId_workDate: {
            employeeId: leave.employeeId,
            workDate,
          },
        },
        update: {
          status: AttendanceStatus.LEAVE,
          checkIn: null,
          checkOut: null,
          totalHours: new Decimal(0),
          breakMinutes: 0,
          lateMinutes: 0,
          earlyOutMinutes: 0,
          overtimeMinutes: 0,
          approvedOvertimeMinutes: 0,
          totalWorkedMinutes: 0,
          payableMinutes: 0,
          statusReason: "Approved leave",
          method: "LEAVE",
          source: "system",
        },
        create: {
          tenantId,
          employeeId: leave.employeeId,
          workDate,
          status: AttendanceStatus.LEAVE,
          totalHours: new Decimal(0),
          breakMinutes: 0,
          lateMinutes: 0,
          earlyOutMinutes: 0,
          overtimeMinutes: 0,
          approvedOvertimeMinutes: 0,
          totalWorkedMinutes: 0,
          payableMinutes: 0,
          statusReason: "Approved leave",
          method: "LEAVE",
          source: "system",
        },
      });
    }

    const leaveYear = new Date(leave.startDate).getFullYear();
    const days = Number(leave.totalDays);

    await this.ensureLeaveBalanceRecord(
      tx,
      tenantId,
      leave.employeeId,
      leave.leavePolicyId,
      leaveYear,
    );

    const balance = await tx.leaveBalance.update({
      where: {
        employeeId_leavePolicyId_year: {
          employeeId: leave.employeeId,
          leavePolicyId: leave.leavePolicyId,
          year: leaveYear,
        },
      },
      data: {
        used: { increment: days },
        available: { decrement: days },
      },
    });

    const allocated = Number(balance.totalAllocated);
    const used = Number(balance.used);
    if (used < 0 || Number(balance.available) < 0) {
      throw validationError("Leave balance cannot go negative.");
    }
    if (used > allocated && allocated > 0) {
      throw validationError("Insufficient leave balance for approval.");
    }
  }

  private async revertApprovedLeaveSideEffects(
    tx: TxClient,
    tenantId: string,
    leave: {
      employeeId: string;
      leavePolicyId: string;
      startDate: Date;
      endDate: Date;
      totalDays: number;
    },
    workDateKeys: string[],
  ) {
    for (const workDate of workDateKeys) {
      const row = await tx.attendance.findUnique({
        where: {
          employeeId_workDate: {
            employeeId: leave.employeeId,
            workDate,
          },
        },
      });

      if (
        row &&
        row.method === "LEAVE" &&
        row.source === "system" &&
        row.status === AttendanceStatus.LEAVE
      ) {
        await tx.attendance.delete({
          where: { id: row.id },
        });
      }
    }

    const leaveYear = new Date(leave.startDate).getFullYear();
    const days = Number(leave.totalDays);

    const balance = await tx.leaveBalance.findUnique({
      where: {
        employeeId_leavePolicyId_year: {
          employeeId: leave.employeeId,
          leavePolicyId: leave.leavePolicyId,
          year: leaveYear,
        },
      },
    });

    if (!balance) return;

    await tx.leaveBalance.update({
      where: {
        employeeId_leavePolicyId_year: {
          employeeId: leave.employeeId,
          leavePolicyId: leave.leavePolicyId,
          year: leaveYear,
        },
      },
      data: {
        used: { decrement: days },
        available: { increment: days },
      },
    });
  }

  async createLeavePolicy(tenantId: string, data: any) {
    return prisma.leavePolicy.create({
      data: {
        name: data.name,
        type: data.type || inferLeaveType(data.name),
        isPaid: data.isPaid ?? true,
        requiresApproval: data.requiresApproval ?? true,
        isAccrued: data.isAccrued ?? false,
        accrualPerMonth: new Decimal(data.accrualPerMonth || 0),
        carryForwardPercent: data.carryForwardPercent || 0,
        maxDaysPerYear: Number(data.maxDaysPerYear || 0),
        tenantId,
      },
    });
  }

  async applyLeave(data: {
    tenantId: string;
    employeeId: string;
    leavePolicyId: string;
    startDate: Date;
    endDate: Date;
    reason?: string | null;
    reviewedByUserId?: string;
  }) {
    const { tenantId, employeeId, leavePolicyId, startDate, endDate } = data;

    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
      throw validationError("Invalid leave date range.");
    }

    const policy = await prisma.leavePolicy.findFirst({
      where: { id: leavePolicyId, tenantId, isActive: true },
    });
    if (!policy) {
      throw notFoundError("Leave policy not found");
    }

    const employee = await prisma.employee.findFirst({
      where: {
        id: employeeId,
        tenantId,
        deletedAt: null,
      },
      select: {
        id: true,
        status: true,
        isActive: true,
        deletedAt: true,
        reportingManagerId: true,
      },
    });

    if (!employee) {
      throw notFoundError("Employee not found");
    }

    assertEmployeeOperational(employee);

    const calendar = await this.loadLeaveCalendarContext(tenantId);
    const { totalDays, workDateKeys } = this.resolveLeaveDays(
      startDate,
      endDate,
      calendar,
    );

    await this.assertNoOverlappingLeave(
      tenantId,
      employeeId,
      startDate,
      endDate,
    );

    await this.validateLeaveRequest(
      tenantId,
      employeeId,
      leavePolicyId,
      totalDays,
      startDate,
    );

    const leave = await prisma.leaveApplication.create({
      data: {
        tenantId,
        employeeId,
        leavePolicyId,
        startDate,
        endDate,
        totalDays,
        reason: data.reason ?? null,
        status: LeaveStatus.PENDING,
        assignedApproverEmployeeId: employee.reportingManagerId ?? null,
      },
    });

    if (!policy.requiresApproval) {
      return this.updateLeaveStatus(leave.id, tenantId, LeaveStatus.APPROVED, {
        isAdminOverride: true,
        reviewedByUserId: data.reviewedByUserId,
        workDateKeys,
      });
    }

    return leave;
  }

  async cancelPendingLeave(
    tenantId: string,
    leaveId: string,
    employeeId: string,
  ) {
    const existing = await prisma.leaveApplication.findFirst({
      where: {
        id: leaveId,
        tenantId,
        employeeId,
        status: LeaveStatus.PENDING,
      },
    });

    if (!existing) {
      throw notFoundError("Pending leave request not found");
    }

    await prisma.leaveApplication.delete({ where: { id: existing.id } });
    return { success: true, deletedId: existing.id };
  }

  async updateLeaveStatus(
    id: string,
    tenantId: string,
    status: string,
    options: {
      reviewedByUserId?: string;
      reviewerEmployeeId?: string;
      isAdminOverride?: boolean;
      approvalComment?: string | null;
      /** Precomputed at apply time to keep approval consistent */
      workDateKeys?: string[];
    } = {},
  ) {
    const normalizedStatus = status.toUpperCase() as LeaveStatus;

    const { leave, newlyApproved } = await prisma.$transaction(async (tx) => {
      const existingLeave = await tx.leaveApplication.findFirst({
        where: { id, tenantId },
        include: {
          employee: {
            select: {
              reportingManagerId: true,
            },
          },
        },
      });

      if (!existingLeave) {
        throw notFoundError("Leave application not found");
      }

      const leaveWithApproval = existingLeave as typeof existingLeave & {
        assignedApproverEmployeeId?: string | null;
      };

      if (!options.isAdminOverride) {
        const reviewerEmployeeId = options.reviewerEmployeeId;
        const assignedApproverEmployeeId =
          leaveWithApproval.assignedApproverEmployeeId ??
          existingLeave.employee.reportingManagerId;

        if (
          !reviewerEmployeeId ||
          assignedApproverEmployeeId !== reviewerEmployeeId
        ) {
          throw forbiddenError(
            "You can only review leave requests assigned to your team.",
          );
        }
      }

      const wasApproved = existingLeave.status === LeaveStatus.APPROVED;
      const willBeApproved = normalizedStatus === LeaveStatus.APPROVED;
      const isReversal =
        wasApproved &&
        (normalizedStatus === LeaveStatus.REJECTED ||
          normalizedStatus === LeaveStatus.PENDING);

      if (willBeApproved && !wasApproved) {
        const calendar = await this.loadLeaveCalendarContext(tenantId);
        const { workDateKeys } = this.resolveLeaveDays(
          existingLeave.startDate,
          existingLeave.endDate,
          calendar,
        );

        await this.assertNoOverlappingLeave(
          tenantId,
          existingLeave.employeeId,
          existingLeave.startDate,
          existingLeave.endDate,
          existingLeave.id,
        );

        await this.validateLeaveRequest(
          tenantId,
          existingLeave.employeeId,
          existingLeave.leavePolicyId,
          Number(existingLeave.totalDays),
          existingLeave.startDate,
        );

        options.workDateKeys = workDateKeys;
      }

      const reviewData =
        normalizedStatus === LeaveStatus.PENDING
          ? {
              reviewedByUserId: null,
              reviewedAt: null,
              approvalComment: null,
            }
          : {
              reviewedByUserId: options.reviewedByUserId ?? null,
              reviewedAt: new Date(),
              approvalComment: options.approvalComment ?? null,
            };

      const leave = await tx.leaveApplication.update({
        where: { id, tenantId },
        data: {
          status: normalizedStatus,
          ...reviewData,
        },
      });

      if (isReversal) {
        const calendar = await this.loadLeaveCalendarContext(tenantId);
        const { workDateKeys } = this.resolveLeaveDays(
          existingLeave.startDate,
          existingLeave.endDate,
          calendar,
        );

        await this.revertApprovedLeaveSideEffects(
          tx,
          tenantId,
          existingLeave,
          workDateKeys,
        );
      }

      if (willBeApproved && !wasApproved) {
        const workDateKeys =
          options.workDateKeys ??
          this.resolveLeaveDays(
            existingLeave.startDate,
            existingLeave.endDate,
            await this.loadLeaveCalendarContext(tenantId),
          ).workDateKeys;

        await this.applyApprovedLeaveSideEffects(
          tx,
          tenantId,
          existingLeave,
          workDateKeys,
        );
      }

      return {
        leave,
        newlyApproved: willBeApproved && !wasApproved,
      };
    });

    if (newlyApproved) {
      void this.notifyLeaveApproved(leave.id, tenantId).catch((error) => {
        logger.error("Failed to send leave approved email", {
          leaveId: leave.id,
          tenantId,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }

    return leave;
  }

  private async notifyLeaveApproved(leaveId: string, tenantId: string) {
    const leave = await prisma.leaveApplication.findFirst({
      where: { id: leaveId, tenantId },
      include: {
        employee: {
          select: {
            firstName: true,
            lastName: true,
            email: true,
            user: { select: { email: true } },
          },
        },
        policy: {
          select: { name: true },
        },
      },
    });

    if (!leave) return;

    const to = leave.employee.email?.trim() || leave.employee.user?.email?.trim();
    if (!to) {
      logger.warn("Leave approved email skipped: employee has no email", {
        leaveId,
        tenantId,
        employeeId: leave.employeeId,
      });
      return;
    }

    await sendLeaveApprovedEmail({
      to,
      firstName: leave.employee.firstName,
      leaveTypeName: leave.policy.name,
      startDateLabel: formatInTimeZone(leave.startDate, "UTC", "yyyy-MM-dd"),
      endDateLabel: formatInTimeZone(leave.endDate, "UTC", "yyyy-MM-dd"),
      totalDays: Number(leave.totalDays),
      approvalComment: leave.approvalComment,
    });

    logger.info("Leave approved email sent", {
      leaveId,
      tenantId,
      to,
    });
  }

  async getLeavePolicies(tenantId: string) {
    return prisma.leavePolicy.findMany({
      where: {
        tenantId,
        isActive: true,
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async getLeavePolicyById(id: string, tenantId: string) {
    return prisma.leavePolicy.findFirst({
      where: { id, tenantId },
    });
  }

  async updateLeavePolicy(id: string, tenantId: string, data: Record<string, unknown>) {
    const existing = await prisma.leavePolicy.findFirst({ where: { id, tenantId } });
    if (!existing) throw new Error("Leave type not found");

    return prisma.leavePolicy.update({
      where: { id },
      data: {
        ...(data.name !== undefined && {
          name: String(data.name),
          type: inferLeaveType(String(data.name)),
        }),
        ...(data.maxDaysPerYear !== undefined && {
          maxDaysPerYear: Number(data.maxDaysPerYear),
        }),
        ...(data.isPaid !== undefined && { isPaid: Boolean(data.isPaid) }),
        ...(data.isAccrued !== undefined && { isAccrued: Boolean(data.isAccrued) }),
        ...(data.accrualPerMonth !== undefined && {
          accrualPerMonth: new Decimal(Number(data.accrualPerMonth) || 0),
        }),
        ...(data.carryForwardPercent !== undefined && {
          carryForwardPercent: Number(data.carryForwardPercent),
        }),
        ...(data.requiresApproval !== undefined && {
          requiresApproval: Boolean(data.requiresApproval),
        }),
        ...(data.isActive !== undefined && { isActive: Boolean(data.isActive) }),
      },
    });
  }

  async deleteLeavePolicy(id: string, tenantId: string) {
    const existing = await prisma.leavePolicy.findFirst({ where: { id, tenantId } });
    if (!existing) throw new Error("Leave type not found");

    const [balanceCount, applicationCount] = await Promise.all([
      prisma.leaveBalance.count({ where: { tenantId, leavePolicyId: id } }),
      prisma.leaveApplication.count({ where: { tenantId, leavePolicyId: id } }),
    ]);

    if (balanceCount > 0 || applicationCount > 0) {
      throw new Error(
        "This leave type is already allotted to employees and cannot be deleted. Mark it inactive instead.",
      );
    }

    await prisma.leavePolicy.delete({
      where: { id },
    });
  }

  async getEmployeeBalance(tenantId: string, employeeId: string, year: number) {
    if (!employeeId) {
      throw new Error("User is not linked to an employee profile.");
    }

    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      select: { firstName: true, lastName: true },
    });

    if (!employee) {
      console.warn(`No employee found for ID: ${employeeId}`);
      return [];
    }

    const employeeName = `${employee.firstName} ${employee.lastName}`;
    return leaveAccrualService.syncEmployeeYearBalances(
      tenantId,
      employeeId,
      year,
      employeeName,
    );
  }

  async syncTenantAccruals(tenantId: string, year?: number) {
    return leaveAccrualService.syncTenantAccruals(
      tenantId,
      year ?? new Date().getFullYear(),
    );
  }

  async getAllEmployeeBalances(
    tenantId: string,
    year: number,
    page: number,
    limit: number,
  ) {
    const skip = (page - 1) * limit;

    const [employees, total] = await Promise.all([
      prisma.employee.findMany({
        where: { tenantId, status: "active", deletedAt: null },
        skip,
        take: limit,
        select: { id: true, firstName: true, lastName: true },
      }),
      prisma.employee.count({ where: { tenantId, status: "active", deletedAt: null } }),
    ]);

    const flatBalances = [];

    for (const emp of employees) {
      const balances = await this.getEmployeeBalance(tenantId, emp.id, year);

      for (const b of balances) {
        flatBalances.push({
          ...b,
          employeeId: emp.id,
          employeeName: `${emp.firstName} ${emp.lastName}`,
        });
      }
    }

    return {
      data: flatBalances,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async getLeaveApplications(tenantId: string, filters: any) {
    try {
      const {
        employeeId,
        assignedApproverEmployeeId,
        status,
        startDate,
        endDate,
        page = 1,
        limit = 10,
      } = filters;

      const skip = Math.max(0, (Number(page) - 1) * Number(limit));
      const take = Number(limit);

      const where: any = {
        tenantId,
        employee: { deletedAt: null },
      };
      if (employeeId) where.employeeId = employeeId;
      if (assignedApproverEmployeeId) {
        where.assignedApproverEmployeeId = assignedApproverEmployeeId;
      }
      if (status) where.status = status.toUpperCase() as LeaveStatus;
      if (startDate || endDate) {
        where.startDate = {
          ...(startDate && { gte: new Date(startDate) }),
          ...(endDate && { lte: new Date(endDate) }),
        };
      }

      const total = await prisma.leaveApplication.count({ where });

      const data = await prisma.leaveApplication.findMany({
        where,
        skip,
        take,
        include: {
          employee: { select: { firstName: true, lastName: true } },
          policy: { select: { name: true } },
          assignedApprover: { select: { id: true, firstName: true, lastName: true } },
          reviewedByUser: { select: { id: true, firstName: true, lastName: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
      });

      return {
        data,
        meta: {
          total,
          page: Number(page),
          limit: Number(limit),
          totalPages: Math.ceil(total / take),
        },
      };
    } catch (error) {
      console.error("Leave search error:", error);
      throw new Error(
        "Failed to fetch leave applications. Database connection may be unstable.",
      );
    }
  }

  async getTeamLeaveApplications(
    tenantId: string,
    managerEmployeeId: string,
    filters: any,
  ) {
    const { status, page = 1, limit = 100 } = filters;

    const skip = Math.max(0, (Number(page) - 1) * Number(limit));
    const take = Number(limit);
    const where: any = {
      tenantId,
      employee: { deletedAt: null },
      OR: [
        { assignedApproverEmployeeId: managerEmployeeId },
        {
          assignedApproverEmployeeId: null,
          employee: {
            reportingManagerId: managerEmployeeId,
            deletedAt: null,
          },
        },
      ],
    };

    if (status) where.status = String(status).toUpperCase() as LeaveStatus;

    const [total, data] = await Promise.all([
      prisma.leaveApplication.count({ where }),
      prisma.leaveApplication.findMany({
        where,
        skip,
        take,
        include: {
          employee: { select: { firstName: true, lastName: true } },
          policy: { select: { name: true } },
          assignedApprover: { select: { id: true, firstName: true, lastName: true } },
          reviewedByUser: { select: { id: true, firstName: true, lastName: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    return {
      data,
      meta: {
        total,
        page: Number(page),
        limit: take,
        totalPages: Math.ceil(total / take),
      },
    };
  }

  async adjustBalance(
    tenantId: string,
    data: {
      employeeId: string;
      leavePolicyId: string;
      year: number;
      adjustmentAmount: number;
    },
  ) {
    return prisma.leaveBalance.upsert({
      where: {
        employeeId_leavePolicyId_year: {
          employeeId: data.employeeId,
          leavePolicyId: data.leavePolicyId,
          year: data.year,
        },
      },
      update: {
        totalAllocated: { increment: data.adjustmentAmount },
        available: { increment: data.adjustmentAmount },
      },
      create: {
        tenantId,
        employeeId: data.employeeId,
        leavePolicyId: data.leavePolicyId,
        year: data.year,
        totalAllocated: data.adjustmentAmount,
        available: data.adjustmentAmount,
        used: 0,
      },
    });
  }

  async validateLeaveRequest(
    tenantId: string,
    employeeId: string,
    policyId: string,
    requestedDays: number,
    startDate: Date,
  ) {
    const year = new Date(startDate).getFullYear();
    const balances = await this.getEmployeeBalance(tenantId, employeeId, year);
    const targetPolicy = balances.find((b) => b.policyId === policyId);

    if (targetPolicy && targetPolicy.entitlement > 0) {
      if (targetPolicy.remaining < requestedDays) {
        throw validationError(
          `Insufficient leave balance for ${year}. Remaining: ${targetPolicy.remaining} days.`,
        );
      }
    }

    return true;
  }

  /** Preview countable days for a date range (ESS / admin UI). */
  async previewLeaveDays(
    tenantId: string,
    startDate: Date,
    endDate: Date,
  ) {
    const calendar = await this.loadLeaveCalendarContext(tenantId);
    return this.resolveLeaveDays(startDate, endDate, calendar);
  }

  async initializeDefaultLeaveTypes(tenantId: string) {
    const existing = await prisma.leavePolicy.count({ where: { tenantId } });
    if (existing > 0) return;

    const defaults = [
      {
        name: "Annual Leave",
        maxDaysPerYear: 15,
        isPaid: true,
        requiresApproval: true,
      },
      {
        name: "Sick Leave",
        maxDaysPerYear: 10,
        isPaid: true,
        requiresApproval: false,
      },
      {
        name: "Casual Leave",
        maxDaysPerYear: 5,
        isPaid: true,
        requiresApproval: true,
      },
      {
        name: "Unpaid Leave",
        maxDaysPerYear: 0,
        isPaid: false,
        requiresApproval: true,
      },
    ];

    for (const d of defaults) {
      await this.createLeavePolicy(tenantId, d);
    }
  }
}
