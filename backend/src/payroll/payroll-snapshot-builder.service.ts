/**
 * Payroll Snapshot Builder — builds immutable payroll snapshots from Prisma attendance.
 */

import { AttendanceStatus, LeaveStatus } from "@prisma/client";
import { eachDayOfInterval, parseISO } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import { prisma } from "../services/prisma.service";
import {
  buildWorkingDayIndexSet,
  isCompanyWorkingDateKey,
  resolveWorkingDays,
} from "../attendance/working-days.util";

export interface PayrollSnapshot {
  employeeId: string;
  periodStart: Date;
  periodEnd: Date;
  workHours: number;
  absentDays: number;
  overtimeHours: number;
  totalDays: number;
  presentDays: number;
  leaveDays: number;
  holidayDays: number;
  snapshotDate: Date;
}

export interface PayrollSnapshotOptions {
  employeeId: string;
  tenantId: string;
  periodStart: Date;
  periodEnd: Date;
}

const REGULAR_SHIFT_HOURS = 8;

function toDateKey(date: Date, timezone: string): string {
  return formatInTimeZone(date, timezone, "yyyy-MM-dd");
}

async function isEmployeeOnLeave(
  employeeId: string,
  tenantId: string,
  date: Date,
): Promise<boolean> {
  const dayStart = new Date(date);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(date);
  dayEnd.setHours(23, 59, 59, 999);

  const leave = await prisma.leaveApplication.findFirst({
    where: {
      employeeId,
      tenantId,
      status: LeaveStatus.APPROVED,
      startDate: { lte: dayEnd },
      endDate: { gte: dayStart },
    },
  });
  return !!leave;
}

async function isCompanyHoliday(
  tenantId: string,
  dateKey: string,
  holidays: { startDate: Date; endDate: Date | null }[],
): Promise<boolean> {
  return holidays.some((h) => {
    const hStartStr = h.startDate.toISOString().split("T")[0];
    const hEndStr = h.endDate
      ? h.endDate.toISOString().split("T")[0]
      : hStartStr;
    return dateKey >= hStartStr && dateKey <= hEndStr;
  });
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

    const [employee, attendanceRows, holidays] = await Promise.all([
      prisma.employee.findFirst({
        where: { id: employeeId, tenantId, deletedAt: null },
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
    ]);

    const isExempt = employee?.isExemptEmployee === true;
    const canEarnOvertime = employee?.overtimeEligible === true && !isExempt;

    let totalWorkHours = 0;
    let totalOvertimeHours = 0;
    let absentDays = 0;
    let presentDays = 0;
    let leaveDays = 0;
    let holidayDays = 0;

    const attendanceDateKeys = new Set<string>();

    for (const row of attendanceRows) {
      attendanceDateKeys.add(row.workDate);

      switch (row.status) {
        case AttendanceStatus.ABSENT:
          absentDays++;
          continue;
        case AttendanceStatus.LEAVE:
        case AttendanceStatus.PAID_LEAVE:
          leaveDays++;
          continue;
        case AttendanceStatus.HOLIDAY:
          holidayDays++;
          continue;
        case AttendanceStatus.PRESENT:
        case AttendanceStatus.LATE:
        case AttendanceStatus.HALF_DAY:
          presentDays++;
          break;
        default:
          break;
      }

      const workedHours = Number(row.totalHours || 0);

      if (isExempt || !canEarnOvertime) {
        totalWorkHours += workedHours;
      } else if (workedHours > REGULAR_SHIFT_HOURS) {
        totalWorkHours += REGULAR_SHIFT_HOURS;
        totalOvertimeHours += workedHours - REGULAR_SHIFT_HOURS;
      } else {
        totalWorkHours += workedHours;
      }
    }

    if (attendanceRows.length === 0) {
      const start = parseISO(startKey);
      const end = parseISO(endKey);
      const days = eachDayOfInterval({ start, end });

      for (const day of days) {
        const dateKey = toDateKey(day, timezone);
        if (attendanceDateKeys.has(dateKey)) continue;

        if (
          !isCompanyWorkingDateKey(dateKey, timezone, workingDayIndexSet)
        ) {
          continue;
        }

        if (await isCompanyHoliday(tenantId, dateKey, holidays)) {
          holidayDays++;
          continue;
        }

        if (await isEmployeeOnLeave(employeeId, tenantId, day)) {
          leaveDays++;
          continue;
        }

        absentDays++;
      }
    }

    const totalDays =
      Math.ceil(
        (periodEnd.getTime() - periodStart.getTime()) / (1000 * 60 * 60 * 24),
      ) + 1;

    return {
      employeeId,
      periodStart,
      periodEnd,
      workHours: Math.round(totalWorkHours * 100) / 100,
      absentDays,
      overtimeHours: Math.round(totalOvertimeHours * 100) / 100,
      totalDays,
      presentDays,
      leaveDays,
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
