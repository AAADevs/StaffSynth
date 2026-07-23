/**
 * Payroll Snapshot Builder — builds immutable payroll snapshots from Prisma attendance.
 */

import { LeaveStatus } from "@prisma/client";
import { formatInTimeZone } from "date-fns-tz";
import { prisma } from "../services/prisma.service";
import {
  buildWorkingDayIndexSet,
  listWorkingDateKeysInRange,
  resolveWorkingDays,
} from "../attendance/working-days.util";
import {
  accumulateAttendanceHours,
  classifyPayrollWorkDay,
} from "./payroll-snapshot.util";
import { resolveInactiveDateKey } from "../../modules/employee/employee-inactive.util";

export interface PayrollSnapshot {
  employeeId: string;
  periodStart: Date;
  periodEnd: Date;
  workHours: number;
  absentDays: number;
  overtimeHours: number;
  /** Eligible company working days in period (post-hire). */
  totalDays: number;
  /** All company working days in the pay period. */
  fullPeriodWorkingDays: number;
  presentDays: number;
  leaveDays: number;
  /** Unpaid leave days (also included in absentDays for deduction). */
  unpaidLeaveDays: number;
  holidayDays: number;
  snapshotDate: Date;
}

export interface PayrollSnapshotOptions {
  employeeId: string;
  tenantId: string;
  periodStart: Date;
  periodEnd: Date;
}

function toDateKey(date: Date, timezone: string): string {
  return formatInTimeZone(date, timezone, "yyyy-MM-dd");
}

function resolveEmployeePolicy(employee: {
  policy?: { requireOtApproval?: boolean } | null;
  department?: { policy?: { requireOtApproval?: boolean } | null } | null;
}) {
  return employee.policy ?? employee.department?.policy ?? null;
}

class PayrollSnapshotBuilder {
  async buildSnapshot(options: PayrollSnapshotOptions): Promise<PayrollSnapshot> {
    const { employeeId, tenantId, periodStart, periodEnd } = options;

    const settings = await prisma.tenantSetting.findUnique({
      where: { tenantId },
    });
    const timezone = settings?.timezone || "UTC";
    const workingDayIndexSet = buildWorkingDayIndexSet(
      resolveWorkingDays(
        settings
          ? {
              workingDays: settings.workingDays as
                | Record<string, boolean>
                | null
                | undefined,
            }
          : undefined,
      ),
    );

    const startKey = toDateKey(periodStart, timezone);
    const endKey = toDateKey(periodEnd, timezone);

    const [employee, attendanceRows, holidays, approvedLeaves] =
      await Promise.all([
        prisma.employee.findFirst({
          where: { id: employeeId, tenantId, deletedAt: null },
          include: {
            policy: true,
            department: { include: { policy: true } },
          },
        }),
        prisma.attendance.findMany({
          where: {
            tenantId,
            employeeId,
            deletedAt: null,
            workDate: { gte: startKey, lte: endKey },
          },
        }),
        prisma.holiday.findMany({ where: { tenantId } }),
        prisma.leaveApplication.findMany({
          where: {
            tenantId,
            employeeId,
            status: LeaveStatus.APPROVED,
            startDate: { lte: periodEnd },
            endDate: { gte: periodStart },
          },
          select: {
            startDate: true,
            endDate: true,
            policy: { select: { isPaid: true, type: true } },
          },
        }),
      ]);

    if (!employee) {
      throw new Error(`Employee not found for payroll snapshot: ${employeeId}`);
    }

    const policy = resolveEmployeePolicy(employee);
    const requireOtApproval = policy?.requireOtApproval === true;
    const isExempt = employee.isExemptEmployee === true;
    const canEarnOvertime =
      employee.overtimeEligible === true && !isExempt;
    const hireDateKey = employee.hireDate
      ? toDateKey(employee.hireDate, timezone)
      : null;
    const inactiveDateKey = resolveInactiveDateKey(employee, timezone);

    const attendanceByDate = new Map(
      attendanceRows.map((row) => [row.workDate, row]),
    );
    const leaveRanges = approvedLeaves.map((leave) => ({
      startDate: leave.startDate,
      endDate: leave.endDate,
      isPaid: leave.policy.isPaid !== false && leave.policy.type !== "UNPAID",
    }));
    const workingDateKeys = listWorkingDateKeysInRange(
      startKey,
      endKey,
      timezone,
      workingDayIndexSet,
    );

    let totalWorkHours = 0;
    let totalOvertimeHours = 0;
    let absentDays = 0;
    let presentDays = 0;
    let leaveDays = 0;
    let unpaidLeaveDays = 0;
    let holidayDays = 0;
    let totalDays = 0;
    let fullPeriodWorkingDays = 0;

    for (const dateKey of workingDateKeys) {
      fullPeriodWorkingDays++;

      const attendance = attendanceByDate.get(dateKey) ?? null;
      const classification = classifyPayrollWorkDay({
        dateKey,
        hireDateKey,
        inactiveDateKey,
        holidays,
        leaveRanges,
        attendance,
      });

      if (classification === "before_hire" || classification === "after_inactive") {
        continue;
      }

      totalDays++;

      switch (classification) {
        case "holiday":
          holidayDays++;
          break;
        case "leave":
          leaveDays++;
          break;
        case "unpaid_leave":
          unpaidLeaveDays++;
          absentDays++;
          break;
        case "absent":
          absentDays++;
          break;
        case "present": {
          presentDays++;
          if (attendance) {
            const hours = accumulateAttendanceHours({
              row: attendance,
              requireOtApproval,
              canEarnOvertime,
              isExempt,
            });
            totalWorkHours += hours.workHours;
            totalOvertimeHours += hours.overtimeHours;
          }
          break;
        }
        default:
          break;
      }
    }

    return {
      employeeId,
      periodStart,
      periodEnd,
      workHours: Math.round(totalWorkHours * 100) / 100,
      absentDays,
      overtimeHours: Math.round(totalOvertimeHours * 100) / 100,
      totalDays,
      fullPeriodWorkingDays,
      presentDays,
      leaveDays,
      unpaidLeaveDays,
      holidayDays,
      snapshotDate: new Date(),
    };
  }

  async buildSnapshots(
    options: PayrollSnapshotOptions[],
  ): Promise<PayrollSnapshot[]> {
    return Promise.all(options.map((opt) => this.buildSnapshot(opt)));
  }
}

export const payrollSnapshotBuilder = new PayrollSnapshotBuilder();
