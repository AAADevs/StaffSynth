import { Decimal } from "@prisma/client/runtime/library";
import { prisma } from "../../src/services/prisma.service";
import { AttendanceStatus, LeaveStatus, LeaveType } from "@prisma/client";
import { eachDayOfInterval } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";

function inferLeaveType(name: string): LeaveType {
  const normalized = name.toLowerCase();
  if (normalized.includes("sick")) return LeaveType.SICK;
  if (normalized.includes("casual")) return LeaveType.CASUAL;
  if (normalized.includes("unpaid")) return LeaveType.UNPAID;
  return LeaveType.ANNUAL;
}

export class LeaveService {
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

  async applyLeave(data: any) {
    if (data.leavePolicyId && data.totalDays) {
      await this.validateLeaveRequest(
        data.tenantId,
        data.employeeId,
        data.leavePolicyId,
        Number(data.totalDays),
        data.startDate, // Pass the date from the request body
      );
    }

    return prisma.leaveApplication.create({
      data: {
        ...data,
        totalDays: new Decimal(data.totalDays || 0),
      },
    });
  }

  async updateLeaveStatus(id: string, tenantId: string, status: string) {
  const normalizedStatus = status.toUpperCase() as LeaveStatus;

  return prisma.$transaction(async (tx) => {
    // 1. Update the leave application status
    const leave = await tx.leaveApplication.update({
      where: { id, tenantId },
      data: { status: normalizedStatus },
    });

    if (normalizedStatus === LeaveStatus.APPROVED) {
      // 2. Upsert Attendance rows so approved leave never appears as absent.
      const settings = await tx.tenantSetting.findUnique({ where: { tenantId } });
      const timezone = settings?.timezone || "UTC";
      const leaveDays = eachDayOfInterval({
        start: leave.startDate,
        end: leave.endDate,
      });

      for (const day of leaveDays) {
        const workDate = formatInTimeZone(day, timezone, "yyyy-MM-dd");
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

      // 3. Update the LeaveBalance table (Stateful update)
      const leaveYear = new Date(leave.startDate).getFullYear();

      await tx.leaveBalance.update({
        where: {
          employeeId_leavePolicyId_year: {
            employeeId: leave.employeeId,
            leavePolicyId: leave.leavePolicyId,
            year: leaveYear,
          },
        },
        data: {
          used: { increment: leave.totalDays },
          available: { decrement: leave.totalDays },
        },
      });
    }

    return leave;
  });
}


  async getLeavePolicies(tenantId: string) {
    return prisma.leavePolicy.findMany({
      where: {
        tenantId,
        isActive: true,
        deletedAt: null,
      },
      orderBy: { createdAt: "desc" },
    });
  }

  async getLeavePolicyById(id: string, tenantId: string) {
    return prisma.leavePolicy.findFirst({
      where: { id, tenantId, deletedAt: null },
    });
  }

  async updateLeavePolicy(id: string, tenantId: string, data: Record<string, unknown>) {
    const existing = await prisma.leavePolicy.findFirst({ where: { id, tenantId, deletedAt: null } });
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
    const existing = await prisma.leavePolicy.findFirst({ where: { id, tenantId, deletedAt: null } });
    if (!existing) throw new Error("Leave type not found");

    await prisma.leavePolicy.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });
  }

  // modules/leave/leave.service.ts
  // modules/leave/leave.service.ts
async getEmployeeBalance(tenantId: string, employeeId: string, year: number) {
  // 1. Fetch employee, existing balances, and global policies in parallel
    if (!employeeId) {
    throw new Error("User is not linked to an employee profile.");
  }

  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { firstName: true, lastName: true }
  });

  // If no employee record is found, return empty or throw error
  if (!employee) {
    console.warn(`No employee found for ID: ${employeeId}`);
    return []; 
  }
  const [existingBalances, policies] = await Promise.all([
    prisma.leaveBalance.findMany({
      where: { tenantId, employeeId, year },
      include: { policy: { select: { name: true } } }
    }),
    prisma.leavePolicy.findMany({
      where: { tenantId, isActive: true, deletedAt: null }
    })
  ]);

  const employeeName = employee ? `${employee.firstName} ${employee.lastName}` : "Unknown";

  // 2. If records exist in LeaveBalance, return them
  if (existingBalances.length > 0) {
    return existingBalances.map((b) => ({
      entitlement: Number(b.totalAllocated || 0),
      policyId: b.leavePolicyId,
      policyName: b.policy?.name || "Unknown Policy",
      remaining: Number(b.available || 0),
      used: Number(b.used || 0),
      year: b.year,
      employeeId: b.employeeId,
      employeeName: employeeName
    }));
  }

  // 3. Fallback: Create balance records from Policies if they don't exist yet
  // This ensures your table gets populated automatically
  const newBalances = await Promise.all(
    policies.map(async (policy) => {
      const entitlement = Number(policy.maxDaysPerYear || 0);
      
      const created = await prisma.leaveBalance.create({
        data: {
          tenantId,
          employeeId,
          leavePolicyId: policy.id,
          year: year,
          totalAllocated: entitlement,
          used: 0,
          available: entitlement,
        },
        include: { policy: { select: { name: true } } }
      });

      return {
        entitlement: Number(created.totalAllocated),
        policyId: created.leavePolicyId,
        policyName: created.policy?.name,
        remaining: Number(created.available),
        used: Number(created.used),
        year: created.year,
        employeeId: employeeId,
        employeeName: employeeName
      };
    })
  );

  return newBalances;
}

async getAllEmployeeBalances(tenantId: string, year: number, page: number, limit: number) {
  const skip = (page - 1) * limit;

  // 1. Get paginated active employees
  const [employees, total] = await Promise.all([
    prisma.employee.findMany({
      where: { tenantId, status: "active", deletedAt: null },
      skip,
      take: limit,
      select: { id: true, firstName: true, lastName: true },
    }),
    prisma.employee.count({ where: { tenantId, status: "active", deletedAt: null } }),
  ]);

  // 2. Map through employees and collect all policy balances
  const flatBalances = [];

  for (const emp of employees) {
    // This will now either fetch or INITIALIZE the balances
    const balances = await this.getEmployeeBalance(tenantId, emp.id, year);
    
    for (const b of balances) {
      flatBalances.push({
        ...b,
        employeeId: emp.id,
        employeeName: `${emp.firstName} ${emp.lastName}`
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

  // modules/leave/leave.service.ts
  async getLeaveApplications(tenantId: string, filters: any) {
    try {
      const {
        employeeId,
        status,
        startDate,
        endDate,
        page = 1,
        limit = 10,
      } = filters;
      
      const skip = Math.max(0, (Number(page) - 1) * Number(limit));
      const take = Number(limit);

      // Build dynamic where clause
      const where: any = {
        tenantId,
        employee: { deletedAt: null },
      };
      if (employeeId) where.employeeId = employeeId;
      if (status) where.status = status.toUpperCase() as LeaveStatus;
      if (startDate || endDate) {
        where.startDate = {
          ...(startDate && { gte: new Date(startDate) }),
          ...(endDate && { lte: new Date(endDate) }),
        };
      }

      // Execute sequentially to prevent "Server closed connection" during high load
      const total = await prisma.leaveApplication.count({ where });
      
      const data = await prisma.leaveApplication.findMany({
        where,
        skip,
        take,
        include: {
          employee: { select: { firstName: true, lastName: true } },
          policy: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
      });

      return { 
        data, 
        meta: { 
          total, 
          page: Number(page), 
          limit: Number(limit),
          totalPages: Math.ceil(total / take)
        } 
      };
    } catch (error) {
      console.error("Leave search error:", error);
      throw new Error("Failed to fetch leave applications. Database connection may be unstable.");
    }
  }


  async adjustBalance(
    tenantId: string,
    data: {
      employeeId: string;
      leavePolicyId: string;
      year: number;
      adjustmentAmount: number; // e.g., 2 to add, -2 to remove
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
    startDate: Date, // Add startDate to determine which year's balance to check
  ) {
    // 1. Get the year from the leave start date
    const year = new Date(startDate).getFullYear();

    // 2. Pass the year to the balance checker
    const balances = await this.getEmployeeBalance(tenantId, employeeId, year);

    const targetPolicy = balances.find((b) => b.policyId === policyId);

    // 3. Validation logic
    if (targetPolicy && targetPolicy.entitlement > 0) {
      if (targetPolicy.remaining < requestedDays) {
        throw new Error(
          `Insufficient leave balance for ${year}. Remaining: ${targetPolicy.remaining} days.`,
        );
      }
    }
    return true;
  }

  async initializeDefaultLeaveTypes(tenantId: string) {
    const existing = await prisma.leavePolicy.count({ where: { tenantId, deletedAt: null } });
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
