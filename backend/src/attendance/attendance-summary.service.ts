import { prisma } from "../services/prisma.service";
import { tenantVisibleAttendance } from "./attendance.filters";
import { AttendanceStatus } from "@prisma/client";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { addCompanyDays } from "../common/company-time";

const PRESENT_STATUSES = new Set<AttendanceStatus>([
  AttendanceStatus.PRESENT,
  AttendanceStatus.LATE,
  AttendanceStatus.HALF_DAY,
]);

const LEAVE_STATUSES = new Set<AttendanceStatus>([
  AttendanceStatus.PAID_LEAVE,
  AttendanceStatus.LEAVE,
]);

type DayRecord = {
  employeeId: string;
  status: AttendanceStatus;
  checkIn: string | null;
  checkOut: string | null;
};

function hasOpenAttendanceSession(record: DayRecord): boolean {
  if (!record.checkIn) return false;
  if (record.status === AttendanceStatus.ABSENT || record.status === AttendanceStatus.HOLIDAY) {
    // Derived/off-shift absent rows may attach a single punch as checkIn only —
    // treat unpaired checkIn as an open session (matches attendance list UI).
    return !record.checkOut || record.checkOut === record.checkIn;
  }
  return !record.checkOut || record.checkOut === record.checkIn;
}

function isPresentRecord(record: DayRecord): boolean {
  if (LEAVE_STATUSES.has(record.status) || record.status === AttendanceStatus.HOLIDAY) {
    return false;
  }
  if (record.status === AttendanceStatus.ABSENT) {
    // ABSENT with an open punch pair mirrors "Clocked In" in the UI list.
    return hasOpenAttendanceSession(record);
  }
  return PRESENT_STATUSES.has(record.status) || Boolean(record.checkIn);
}

async function loadValidPunchEmployeeIds(
  tenantId: string,
  dateKey: string,
  timezone: string,
): Promise<Map<string, number>> {
  const dayStart = fromZonedTime(`${dateKey}T00:00:00`, timezone);
  const dayEnd = fromZonedTime(`${dateKey}T23:59:59.999`, timezone);

  const [activeEmployeeIds, punches] = await Promise.all([
    prisma.employee.findMany({
      where: { tenantId, status: "active", deletedAt: null },
      select: { id: true },
    }),
    prisma.rawPunch.findMany({
      where: {
        tenantId,
        isValid: true,
        employeeId: { not: "" },
        timestamp: { gte: dayStart, lte: dayEnd },
      },
      select: { employeeId: true },
      orderBy: { timestamp: "asc" },
    }),
  ]);

  const activeIdSet = new Set(activeEmployeeIds.map((e) => e.id));
  const punchCounts = new Map<string, number>();
  for (const punch of punches) {
    if (!punch.employeeId || !activeIdSet.has(punch.employeeId)) continue;
    punchCounts.set(punch.employeeId, (punchCounts.get(punch.employeeId) ?? 0) + 1);
  }

  return punchCounts;
}

async function summarizeForDateKey(tenantId: string, dateKey: string, timezone: string) {
  const [activeEmployees, dayRecords, punchCounts] = await Promise.all([
    prisma.employee.count({ where: { tenantId, status: "active", deletedAt: null } }),
    prisma.attendance.findMany({
      where: tenantVisibleAttendance(tenantId, { workDate: dateKey }),
      select: {
        employeeId: true,
        status: true,
        checkIn: true,
        checkOut: true,
      },
    }),
    loadValidPunchEmployeeIds(tenantId, dateKey, timezone),
  ]);

  const recordByEmployee = new Map<string, DayRecord>();
  for (const record of dayRecords) {
    if (!recordByEmployee.has(record.employeeId)) {
      recordByEmployee.set(record.employeeId, record);
    }
  }

  const presentIds = new Set<string>();
  const onLeaveIds = new Set<string>();
  const flaggedAbsentIds = new Set<string>();
  const activeSessionIds = new Set<string>();

  for (const [employeeId, record] of recordByEmployee) {
    if (LEAVE_STATUSES.has(record.status)) {
      onLeaveIds.add(employeeId);
      continue;
    }
    if (record.status === AttendanceStatus.HOLIDAY) {
      continue;
    }
    if (hasOpenAttendanceSession(record)) {
      activeSessionIds.add(employeeId);
      presentIds.add(employeeId);
      continue;
    }
    if (isPresentRecord(record)) {
      presentIds.add(employeeId);
      continue;
    }
    if (record.status === AttendanceStatus.ABSENT) {
      flaggedAbsentIds.add(employeeId);
    }
  }

  // Unprocessed biometric punches: list UI shows these via derived rows.
  // Odd count ⇒ clocked in; even count with no present attendance ⇒ absent (paired punch).
  for (const [employeeId, count] of punchCounts) {
    if (onLeaveIds.has(employeeId)) continue;
    if (count % 2 === 1) {
      presentIds.add(employeeId);
      activeSessionIds.add(employeeId);
      flaggedAbsentIds.delete(employeeId);
    } else if (!presentIds.has(employeeId)) {
      flaggedAbsentIds.add(employeeId);
    }
  }

  const accountedPresentOrLeave = new Set([...presentIds, ...onLeaveIds]);
  const noShow = Math.max(0, activeEmployees - accountedPresentOrLeave.size - flaggedAbsentIds.size);
  // Only count closed ABSENT rows (paired punches / true absent) + no-shows
  const absentToday = flaggedAbsentIds.size + noShow;

  return {
    totalEmployees: activeEmployees,
    presentToday: presentIds.size,
    absentToday,
    activeSessions: activeSessionIds.size,
    onLeave: onLeaveIds.size,
    date: dateKey,
  };
}

export async function getAttendanceSummary(
  tenantId: string,
  timezone: string,
  targetDate = new Date(),
) {
  const todayDateKey = formatInTimeZone(targetDate, timezone, "yyyy-MM-dd");
  return summarizeForDateKey(tenantId, todayDateKey, timezone);
}

export async function getDashboardStats(tenantId: string, timezone: string) {
  const todayKey = formatInTimeZone(new Date(), timezone, "yyyy-MM-dd");
  const yesterdayKey = addCompanyDays(todayKey, -1, timezone);

  const [today, yesterday] = await Promise.all([
    summarizeForDateKey(tenantId, todayKey, timezone),
    summarizeForDateKey(tenantId, yesterdayKey, timezone),
  ]);

  return {
    totalEmployees: today.totalEmployees,
    presentToday: today.presentToday,
    absentToday: today.absentToday,
    activeSessions: today.activeSessions,
    onLeaveToday: today.onLeave,
    date: today.date,
    comparison: {
      period: "yesterday",
      label: "vs yesterday",
      presentToday: yesterday.presentToday,
      absentToday: yesterday.absentToday,
      totalEmployees: yesterday.totalEmployees,
      activeSessions: yesterday.activeSessions,
    },
  };
}
