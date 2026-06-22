/**
 * Employee self-service attendance — GET /api/my/attendance
 */

import { prisma } from "../services/prisma.service";
import { tenantVisibleAttendance } from "./attendance.filters";

export async function getMyAttendance(
  tenantId: string,
  employeeId: string,
  options: {
    startDate?: Date;
    endDate?: Date;
    month?: number;
    year?: number;
  },
) {
  let dateFilter: { gte?: string; lte?: string } = {};

  if (options.month !== undefined && options.year !== undefined) {
    const m = String(options.month).padStart(2, "0");
    const lastDay = new Date(options.year, options.month, 0).getDate();
    dateFilter = {
      gte: `${options.year}-${m}-01`,
      lte: `${options.year}-${m}-${String(lastDay).padStart(2, "0")}`,
    };
  } else if (options.startDate && options.endDate) {
    dateFilter = {
      gte: options.startDate.toISOString().slice(0, 10),
      lte: options.endDate.toISOString().slice(0, 10),
    };
  } else {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const lastDay = new Date(y, now.getMonth() + 1, 0).getDate();
    dateFilter = {
      gte: `${y}-${m}-01`,
      lte: `${y}-${m}-${String(lastDay).padStart(2, "0")}`,
    };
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
