/**
 * Employee self-service attendance — GET /api/my/attendance
 */

import { prisma } from "../services/prisma.service";
import { tenantVisibleAttendance } from "./attendance.filters";
import {
  companyMonthRange,
  companyTodayKey,
  DEFAULT_COMPANY_TIMEZONE,
} from "../common/company-time";

export async function getMyAttendance(
  tenantId: string,
  employeeId: string,
  options: {
    startDate?: Date;
    endDate?: Date;
    month?: number;
    year?: number;
    timezone?: string;
  },
) {
  const tz = options.timezone ?? DEFAULT_COMPANY_TIMEZONE;
  let dateFilter: { gte?: string; lte?: string } = {};

  if (options.month !== undefined && options.year !== undefined) {
    const { start, end } = companyMonthRange(options.year, options.month, tz);
    dateFilter = { gte: start, lte: end };
  } else if (options.startDate && options.endDate) {
    dateFilter = {
      gte: options.startDate.toISOString().slice(0, 10),
      lte: options.endDate.toISOString().slice(0, 10),
    };
  } else {
    const todayKey = companyTodayKey(tz);
    const [yearStr, monthStr] = todayKey.split("-");
    const year = Number(yearStr);
    const month = Number(monthStr);
    const { start, end } = companyMonthRange(year, month, tz);
    dateFilter = { gte: start, lte: end };
  }

  const records = await prisma.attendance.findMany({
    where: tenantVisibleAttendance(tenantId, {
      employeeId,
      workDate: dateFilter,
    }),
    orderBy: { workDate: "desc" },
  });

  return records.map((r) => {
    const workHours = Number(r.totalHours ?? 0);
    const overtimeHours = Math.max(0, workHours - 8);
    return {
      workDate: r.workDate,
      status: r.status.toLowerCase(),
      firstIn: r.checkIn?.slice(11, 16) ?? r.checkIn,
      lastOut: r.checkOut?.slice(11, 16) ?? r.checkOut,
      workHours,
      overtimeHours,
      breakMinutes: 0,
      clockIn: r.checkIn,
      clockOut: r.checkOut,
      workMinutes: Math.round(workHours * 60),
    };
  });
}
