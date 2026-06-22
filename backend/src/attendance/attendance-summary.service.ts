import { prisma } from "../services/prisma.service";
import { tenantVisibleAttendance } from "./attendance.filters";
import { AttendanceStatus } from "@prisma/client";
import { formatInTimeZone } from "date-fns-tz";

const PRESENT_STATUSES = new Set<AttendanceStatus>([
  AttendanceStatus.PRESENT,
  AttendanceStatus.LATE,
  AttendanceStatus.HALF_DAY,
]);

const LEAVE_STATUSES = new Set<AttendanceStatus>([
  AttendanceStatus.PAID_LEAVE,
  AttendanceStatus.LEAVE,
]);

export async function getAttendanceSummary(
  tenantId: string,
  timezone: string,
  targetDate = new Date(),
) {
  const todayDateKey = formatInTimeZone(targetDate, timezone, "yyyy-MM-dd");

  const [activeEmployees, dayRecords, activeSessions] = await Promise.all([
    prisma.employee.count({ where: { tenantId, status: "active", deletedAt: null } }),
    prisma.attendance.findMany({
      where: tenantVisibleAttendance(tenantId, { workDate: todayDateKey }),
      select: { employeeId: true, status: true },
    }),
    prisma.attendance.count({
      where: tenantVisibleAttendance(tenantId, {
        workDate: todayDateKey,
        checkIn: { not: null },
        checkOut: null,
        status: { notIn: [AttendanceStatus.ABSENT, AttendanceStatus.HOLIDAY] },
      }),
    }),
  ]);

  const statusByEmployee = new Map<string, AttendanceStatus>();
  for (const r of dayRecords) {
    if (!statusByEmployee.has(r.employeeId)) {
      statusByEmployee.set(r.employeeId, r.status);
    }
  }

  let presentToday = 0;
  let onLeave = 0;
  let flaggedAbsent = 0;

  for (const status of statusByEmployee.values()) {
    if (PRESENT_STATUSES.has(status)) {
      presentToday++;
    } else if (LEAVE_STATUSES.has(status)) {
      onLeave++;
    } else if (status === AttendanceStatus.ABSENT) {
      flaggedAbsent++;
    }
  }

  const absentToday = Math.max(
    0,
    activeEmployees - presentToday - onLeave - flaggedAbsent,
  );

  return {
    totalEmployees: activeEmployees,
    presentToday,
    absentToday,
    activeSessions,
    onLeave,
    date: todayDateKey,
  };
}
