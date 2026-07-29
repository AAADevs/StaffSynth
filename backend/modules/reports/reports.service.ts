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
      deletedAt: null,
      ...(departmentId && { departmentId }),
      ...(employeeType && { salaryType: employeeType }) // e.g., 'monthly' or 'hourly'
    };

    // Active / Disabled / All — do not filter status when "all" (or omitted as all)
    if (status && status !== "all") {
      employeeWhere.status = status;
    }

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

  async getEmployeeAnalytics(
    tenantId: string,
    employeeId: string,
    options: { period: string; startDate: string; endDate: string },
  ) {
    const { period, startDate, endDate } = options;

    const employee = await prisma.employee.findFirst({
      where: { id: employeeId, tenantId },
      include: { department: true, shift: true },
    });

    if (!employee) {
      const err = new Error("Employee not found") as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }

    const records = await prisma.attendance.findMany({
      where: {
        tenantId,
        employeeId,
        workDate: { gte: startDate, lte: endDate },
      },
      include: { shift: true },
      orderBy: { workDate: "asc" },
    });

    const expectedDailyHours = employee.shift
      ? (() => {
          const start = String(employee.shift.startTime || "09:00:00");
          const end = String(employee.shift.endTime || "17:00:00");
          const [sh, sm] = start.split(":").map(Number);
          const [eh, em] = end.split(":").map(Number);
          const hours = eh + em / 60 - (sh + sm / 60);
          return hours > 0 ? hours : 8;
        })()
      : 8;

    const workingDaysInPeriod = daysBetween(startDate, endDate);
    const expectedTotalHours = Number((workingDaysInPeriod * expectedDailyHours).toFixed(2));

    let totalHours = 0;
    let presentDays = 0;
    let lateArrivals = 0;
    let onTimeArrivals = 0;
    let earlyDepartures = 0;
    const dailyHours: Array<{
      date: string;
      name: string;
      hours: number;
      expected: number;
    }> = [];
    const weeklyMap = new Map<string, number>();

    for (const record of records) {
      const workDate = String(record.workDate).slice(0, 10);
      const hours = Number(record.totalHours ?? 0);
      const isPresent = countsAsPresentForChart(record);

      if (isPresent) {
        presentDays += 1;
        totalHours += hours;
        dailyHours.push({
          date: workDate,
          name: formatShortDate(workDate),
          hours: Number(hours.toFixed(1)),
          expected: expectedDailyHours,
        });

        const shiftStart = record.shift?.startTime || employee.shift?.startTime;
        if (record.checkIn && shiftStart) {
          if (record.checkIn > shiftStart) lateArrivals += 1;
          else onTimeArrivals += 1;
        } else if (record.checkIn) {
          onTimeArrivals += 1;
        }

        const shiftEnd = record.shift?.endTime || employee.shift?.endTime;
        if (record.checkOut && shiftEnd && record.checkOut < shiftEnd) {
          earlyDepartures += 1;
        }

        const weekStart = parseDateKey(workDate);
        weekStart.setUTCDate(weekStart.getUTCDate() - weekStart.getUTCDay());
        const weekKey = weekStart.toISOString().slice(0, 10);
        weeklyMap.set(weekKey, (weeklyMap.get(weekKey) || 0) + hours);
      }
    }

    const averageHoursPerDay = presentDays > 0 ? totalHours / presentDays : 0;
    const attendanceRate =
      workingDaysInPeriod > 0
        ? Math.round((presentDays / workingDaysInPeriod) * 100)
        : 0;
    const hoursScore =
      expectedTotalHours > 0
        ? Math.min(100, Math.round((totalHours / expectedTotalHours) * 100))
        : 0;
    const punctualityScore =
      presentDays > 0 ? Math.round((onTimeArrivals / presentDays) * 100) : 100;
    const performanceScore = Math.round((hoursScore + punctualityScore) / 2);

    const weeklyHours = Array.from(weeklyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([weekKey, hours]) => ({
        week: `Week of ${formatShortDate(weekKey)}`,
        hours: Number(hours.toFixed(1)),
        expected: Number((expectedDailyHours * 5).toFixed(1)),
      }));

    return {
      employee: {
        id: employee.id,
        firstName: employee.firstName,
        lastName: employee.lastName,
        position: employee.position,
        departmentId: employee.departmentId,
        status: employee.status,
      },
      period,
      stats: {
        totalHours: Number(totalHours.toFixed(1)),
        presentDays,
        attendanceRate,
        averageHoursPerDay: Number(averageHoursPerDay.toFixed(1)),
      },
      summary: {
        totalHours: Number(totalHours.toFixed(1)),
        totalDays: presentDays,
        averageHoursPerDay: Number(averageHoursPerDay.toFixed(1)),
        attendanceRate,
        performanceScore,
        hoursScore,
        punctualityScore,
      },
      attendance: {
        onTimeArrivals,
        lateArrivals,
        earlyDepartures,
        totalRecords: records.length,
      },
      charts: {
        hours: dailyHours.slice(-60),
        weeklyHours: weeklyHours.slice(-16),
      },
      expectedHours: expectedTotalHours,
      workingDaysInPeriod,
    };
  }
}
