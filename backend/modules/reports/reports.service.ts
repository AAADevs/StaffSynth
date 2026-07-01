// modules/reports/reports.service.ts
import { prisma } from "../../src/services/prisma.service";
import { AttendanceStatus } from "@prisma/client";

const PRESENT_STATUSES = new Set<AttendanceStatus>([
  AttendanceStatus.PRESENT,
  AttendanceStatus.LATE,
  AttendanceStatus.HALF_DAY,
]);

const NON_ATTENDANCE_STATUSES = new Set<AttendanceStatus>([
  AttendanceStatus.ABSENT,
  AttendanceStatus.HOLIDAY,
  AttendanceStatus.LEAVE,
  AttendanceStatus.PAID_LEAVE,
]);

function countsAsPresentForChart(record: {
  status: AttendanceStatus;
  checkIn: string | null;
}): boolean {
  if (PRESENT_STATUSES.has(record.status)) return true;
  return Boolean(record.checkIn) && !NON_ATTENDANCE_STATUSES.has(record.status);
}

type ChartBucket = {
  name: string;
  month: string;
  present: number;
  absent: number;
  hours: number;
  payableHours: number;
};

function parseDateKey(value: string) {
  return new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
}

function formatShortDate(dateKey: string) {
  return parseDateKey(dateKey).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function monthKey(dateKey: string) {
  return dateKey.slice(0, 7);
}

function formatMonth(dateKey: string) {
  return parseDateKey(`${monthKey(dateKey)}-01`).toLocaleDateString("en-US", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });
}

function daysBetween(startDate: string, endDate: string) {
  const start = parseDateKey(startDate).getTime();
  const end = parseDateKey(endDate).getTime();
  return Math.max(1, Math.round((end - start) / 86400000) + 1);
}

function addDaysUtc(dateKey: string, days: number): string {
  const next = parseDateKey(dateKey);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

/** Every calendar day in [startDate, endDate], inclusive (UTC date keys). */
function listDateKeysInRange(startDate: string, endDate: string): string[] {
  const start = startDate.slice(0, 10);
  const end = endDate.slice(0, 10);
  const keys: string[] = [];
  let current = start;
  while (current <= end) {
    keys.push(current);
    current = addDaysUtc(current, 1);
  }
  return keys;
}

/** Every calendar month in [startDate, endDate], inclusive (YYYY-MM). */
function listMonthKeysInRange(startDate: string, endDate: string): string[] {
  const keys: string[] = [];
  let year = Number(startDate.slice(0, 4));
  let month = Number(startDate.slice(5, 7));
  const endYear = Number(endDate.slice(0, 4));
  const endMonth = Number(endDate.slice(5, 7));

  while (year < endYear || (year === endYear && month <= endMonth)) {
    keys.push(`${year}-${String(month).padStart(2, "0")}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return keys;
}

function emptyBucket(key: string, bucketByMonth: boolean): ChartBucket {
  const label = bucketByMonth
    ? formatMonth(`${key}-01`)
    : formatShortDate(key);
  return {
    name: label,
    month: label,
    present: 0,
    absent: 0,
    hours: 0,
    payableHours: 0,
  };
}

function buildChartSeries(
  startDate: string,
  endDate: string,
  bucketMap: Map<string, ChartBucket>,
): ChartBucket[] {
  const bucketByMonth = daysBetween(startDate, endDate) > 45;
  const keys = bucketByMonth
    ? listMonthKeysInRange(startDate, endDate)
    : listDateKeysInRange(startDate, endDate);

  return keys.map((key) => {
    const bucket = bucketMap.get(key) ?? emptyBucket(key, bucketByMonth);
    return {
      ...bucket,
      hours: Number(bucket.hours.toFixed(2)),
      payableHours: Number(bucket.payableHours.toFixed(2)),
    };
  });
}

export class ReportsService {
  async getHRStats(tenantId: string, filters: any) {
    const { departmentId, startDate, endDate, employeeType, status = 'active' } = filters;

    // 1. Build Dynamic Employee Filter
    const employeeWhere: any = { 
      tenantId, 
      status: status,
      deletedAt: null,
      ...(departmentId && { departmentId }),
      ...(employeeType && { salaryType: employeeType }) // e.g., 'monthly' or 'hourly'
    };

    // 2. Fetch Data (Headcount and Attendance in Parallel)
    const [totalEmployees, attendanceRecords] = await Promise.all([
      prisma.employee.count({ where: employeeWhere }),
      prisma.attendance.findMany({
        where: {
          tenantId,
          employee: employeeWhere,
          workDate: { gte: startDate, lte: endDate },
        },
        include: { shift: true }
      })
    ]);

    // 3. Calculation Logic
    const totalRecords = attendanceRecords.length;
    
    // Attendance Rate
    const presentCount = attendanceRecords.filter((record) =>
      countsAsPresentForChart(record),
    ).length;
    const attendanceRate = totalRecords > 0 ? (presentCount / totalRecords) * 100 : 0;

    // Absenteeism Rate
    const absentCount = attendanceRecords.filter(a => a.status === AttendanceStatus.ABSENT).length;
    const absenteeismRate = totalRecords > 0 ? (absentCount / totalRecords) * 100 : 0;

    // Late Arrivals (Comparison against Shift Start Time)
    const lateCount = attendanceRecords.filter(a => {
      if (!a.checkIn || !a.shift?.startTime) return false;
      // Simple string comparison for "HH:mm:ss"
      return a.checkIn > a.shift.startTime;
    }).length;

    const bucketByMonth = daysBetween(startDate, endDate) > 45;
    const bucketMap = new Map<string, ChartBucket>();

    const rangeKeys = bucketByMonth
      ? listMonthKeysInRange(startDate, endDate)
      : listDateKeysInRange(startDate, endDate);
    for (const key of rangeKeys) {
      bucketMap.set(key, emptyBucket(key, bucketByMonth));
    }

    for (const record of attendanceRecords) {
      const workDate = String(record.workDate).slice(0, 10);
      const key = bucketByMonth ? monthKey(workDate) : workDate;
      const bucket = bucketMap.get(key);
      if (!bucket) continue;
      const statusToken = String(record.status).toUpperCase();
      if (countsAsPresentForChart(record)) {
        bucket.present += 1;
      }
      if (statusToken === AttendanceStatus.ABSENT) {
        bucket.absent += 1;
      }
      const hours = Number(record.totalHours ?? 0);
      bucket.hours += hours;
      bucket.payableHours += hours;
      bucketMap.set(key, bucket);
    }

    const sortedBuckets = buildChartSeries(startDate, endDate, bucketMap);

    const activeSessions = attendanceRecords.filter((record) => {
      const statusToken = String(record.status).toUpperCase();
      return statusToken === "ACTIVE" || record.checkOut === null;
    }).length;

    return {
      totalEmployees,
      totalHours: Number(
        attendanceRecords
          .reduce((sum, record) => sum + Number(record.totalHours ?? 0), 0)
          .toFixed(2),
      ),
      activeSessions,
      headcount: {
        value: totalEmployees,
        label: "Active employees"
      },
      attendanceRate: {
        value: Math.round(attendanceRate),
        details: `${presentCount}/${totalRecords} days`
      },
      absenteeismRate: {
        value: Math.round(absenteeismRate),
        details: `${absentCount} working days in period`
      },
      lateArrivals: {
        value: lateCount,
        details: "After shift start time"
      },
      chartData: sortedBuckets,
      trendData: sortedBuckets.map((bucket) => ({
        month: bucket.month,
        hours: bucket.hours,
        payableHours: bucket.payableHours,
      })),
    };
  }

  // Placeholder for Payroll Analytics (The 3rd tab in your Figma)
  async getPayrollStats(tenantId: string, month: number, year: number) {
    const payrolls = await prisma.payroll.findMany({
      where: { tenantId, month, year }
    });

    const totalCost = payrolls.reduce((sum, p) => sum + Number(p.netSalary), 0);
    
    return {
      totalPayrollCost: totalCost,
      employeeCount: payrolls.length,
      averageSalary: payrolls.length > 0 ? totalCost / payrolls.length : 0
    };
  }
}
