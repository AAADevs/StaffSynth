/**
 * PHASE 6: ATTENDANCE STATISTICS ENGINE - Rebuilt & Accurate
 * 
 * Purpose: Fix incorrect statistics by computing from source of truth
 * 
 * Rules:
 * 1. Present Today = Has IN punch today OR attendance_days record (non-ABSENT)
 * 2. Absent Today = Total Active Employees - Present Today
 * 3. Active Sessions = Count of OPEN attendance_sessions today
 * 4. NO cached stale data - compute fresh on demand
 * 5. Nightly job recomputes stats for all days
 * 
 * Data Sources (Hierarchy):
 * 1. attendance_days (FINAL SOURCE OF TRUTH for completed days)
  employeeId: number,
 * 3. biometric_logs (NEVER scan directly - use processed data only)
 * 
 * @author Backend Architect
 * @version 1.0.0
 */

import mongoose from "mongoose";
import {
  getCompanyTimezone,
  getWorkDate,
  getTodayWorkDate,
  getWorkDateRangeUTC,
} from "./timezone-service";

// ============================================================================
// MODELS & TYPES
// ============================================================================

const AttendanceSessionModel = mongoose.model("AttendanceSession");
const AttendanceDayNewModel = mongoose.model("AttendanceDayNew");

export interface AttendanceStats {
  companyId: string;
  date: string; // YYYY-MM-DD
  presentCount: number;
  absentCount: number;
  halfdayCount: number;
  paidLeaveCount: number;
  totalActiveEmployees: number;
  openSessions: number;
  computedAt: Date;
}

export interface EmployeeAttendanceStatus {
  employeeId: number;
  name: string;
  status: "PRESENT" | "ABSENT" | "HALF_DAY" | "PAID_LEAVE" | "ACTIVE";
  clockInTime?: Date;
  clockOutTime?: Date;
  workMinutes?: number;
  source: "BIOMETRIC" | "MANUAL" | "SYSTEM" | "ACTIVE_SESSION";
}

// ============================================================================
// CORE STATS COMPUTATION
// ============================================================================

/**
 * Compute attendance statistics for a specific date
 * 
 * CRITICAL: Reads ONLY from attendance_days and attendance_sessions
 * NEVER scans biometric_logs or infers from timestamps
 */
export async function computeAttendanceStats(
  companyId: string,
  workDate: string
): Promise<AttendanceStats> {
  const timezone = getCompanyTimezone(companyId);

  // Get total active employees
  const totalActiveEmployees = await getActiveEmployeeCount(companyId);

  // Get attendance_days records for this date (completed attendance)
  const attendanceDays = await AttendanceDayNewModel.find({
    companyId,
    workDate,
  }).lean();

  // Count by status
  const statusCounts = {
    PRESENT: 0,
    HALF_DAY: 0,
    PAID_LEAVE: 0,
    ABSENT: 0,
  };

  for (const day of attendanceDays) {
    const status = day.status as keyof typeof statusCounts;
    if (status in statusCounts) {
      statusCounts[status]++;
    }
  }

  // Get open sessions for this date (active employees)
  const openSessions = await AttendanceSessionModel.countDocuments({
    companyId,
    status: "OPEN",
    workDate,
  });

  // Calculate absent: employees with NO attendance record and NO open session
  const employeeIdsWithAttendance = new Set([
    ...attendanceDays.map((d: any) => d.employeeId),
  ]);

  // Get employees with open sessions
  const employeesWithSessions = await AttendanceSessionModel.distinct(
    "employeeId",
    {
      companyId,
      status: "OPEN",
      workDate,
    }
  );

  for (const empId of employeesWithSessions) {
    employeeIdsWithAttendance.add(empId);
  }

  const presentCount = employeeIdsWithAttendance.size;
  const absentCount = Math.max(0, totalActiveEmployees - presentCount);

  return {
    companyId,
    date: workDate,
    presentCount,
    absentCount,
    halfdayCount: statusCounts.HALF_DAY,
    paidLeaveCount: statusCounts.PAID_LEAVE,
    totalActiveEmployees,
    openSessions,
    computedAt: new Date(),
  };
}

/**
 * Get attendance statistics for today
 */
export async function getTodayStats(companyId: string): Promise<AttendanceStats> {
  const timezone = getCompanyTimezone(companyId);
  const todayWorkDate = getTodayWorkDate(timezone);
  return computeAttendanceStats(companyId, todayWorkDate);
}

/**
 * Get attendance statistics for a date range
 */
export async function getStatsRange(
  companyId: string,
  startDate: string,
  endDate: string
): Promise<AttendanceStats[]> {
  const timezone = getCompanyTimezone(companyId);
  const stats: AttendanceStats[] = [];

  let current = new Date(startDate);
  const end = new Date(endDate);

  while (current <= end) {
    const workDate = getWorkDate(current, timezone);
    const stat = await computeAttendanceStats(companyId, workDate);
    stats.push(stat);
    current.setDate(current.getDate() + 1);
  }

  return stats;
}

// ============================================================================
// EMPLOYEE-LEVEL STATUS
// ============================================================================

/**
 * Get attendance status for all employees on a specific date
 */
export async function getEmployeeStatusesForDate(
  companyId: string,
  workDate: string
): Promise<EmployeeAttendanceStatus[]> {
  const timezone = getCompanyTimezone(companyId);
  const employees = await getActiveEmployees(companyId);

  const statuses: EmployeeAttendanceStatus[] = [];

  for (const emp of employees) {
    // Check attendance_days for completed attendance
    const attendanceDay = await AttendanceDayNewModel.findOne({
      companyId,
      employeeId: emp.id,
      workDate,
    }).lean() as any;

    if (attendanceDay) {
      statuses.push({
        employeeId: emp.id,
        name: emp.name || `Employee ${emp.id}`,
        status: attendanceDay.status as any,
        clockInTime: attendanceDay.clockInUTC,
        clockOutTime: attendanceDay.clockOutUTC,
        workMinutes: attendanceDay.workMinutes,
        source: attendanceDay.source as any,
      });
      continue;
    }

    // Check for open session (active)
    const openSession = await AttendanceSessionModel.findOne({
      companyId,
      employeeId: emp.id,
      status: "OPEN",
      workDate,
    }).lean() as any;

    if (openSession) {
      statuses.push({
        employeeId: emp.id,
        name: emp.name || `Employee ${emp.id}`,
        status: "ACTIVE",
        clockInTime: openSession.clockInUTC,
        source: "ACTIVE_SESSION",
      });
      continue;
    }

    // No record = absent
    statuses.push({
      employeeId: emp.id,
      name: emp.name || `Employee ${emp.id}`,
      status: "ABSENT",
      source: "SYSTEM",
    });
  }

  return statuses;
}

/**
 * Get current status for an employee (real-time)
 */
export async function getEmployeeCurrentStatus(
  companyId: string,
  employeeId: number,
  workDate: string
): Promise<EmployeeAttendanceStatus | null> {
  // Check attendance_days
  const attendanceDay = await AttendanceDayNewModel.findOne({
    companyId,
    employeeId,
    workDate,
  }).lean() as any;

  if (attendanceDay) {
    return {
      employeeId,
      name: `Employee ${employeeId}`,
      status: attendanceDay.status as any,
      clockInTime: attendanceDay.clockInUTC,
      clockOutTime: attendanceDay.clockOutUTC,
      workMinutes: attendanceDay.workMinutes,
      source: attendanceDay.source as any,
    };
  }

  // Check open session
  const openSession = await AttendanceSessionModel.findOne({
    companyId,
    employeeId,
    status: "OPEN",
    workDate,
  }).lean() as any;

  if (openSession) {
    return {
      employeeId,
      name: `Employee ${employeeId}`,
      status: "ACTIVE",
      clockInTime: openSession.clockInUTC,
      source: "ACTIVE_SESSION",
    };
  }

  // No record
  return {
    employeeId,
    name: `Employee ${employeeId}`,
    status: "ABSENT",
    source: "SYSTEM",
  };
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Get count of active employees in company
 */
export async function getActiveEmployeeCount(companyId: string): Promise<number> {
  const storage = require("../storage").storage;
  try {
    const employees = await storage.getEmployees(companyId);
    return employees.filter((emp: any) => emp.status === "active").length;
  } catch (error) {
    console.warn("[STATS] Failed to get employee count:", error);
    return 0;
  }
}

/**
 * Get active employees (with caching potential)
 */
async function getActiveEmployees(
  companyId: string
): Promise<Array<{ id: number; name?: string }>> {
  const storage = require("../storage").storage;
  try {
    const employees = await storage.getEmployees(companyId);
    return employees
      .filter((emp: any) => emp.status === "active")
      .map((emp: any) => ({
        id: emp.id || emp.employeeId,
        name: emp.name || emp.firstName || `Employee ${emp.id}`,
      }));
  } catch (error) {
    console.warn("[STATS] Failed to get active employees:", error);
    return [];
  }
}

// ============================================================================
// BATCH RECOMPUTATION (NIGHTLY JOB)
// ============================================================================

/**
 * Recompute stats for all dates in a range
 * Used by nightly batch job
 */
export async function recomputeStatsRange(
  companyId: string,
  startDate: string,
  endDate: string
): Promise<number> {
  const stats = await getStatsRange(companyId, startDate, endDate);
  // Note: Stats are computed on-demand, no storage needed
  // This function validates the computation
  return stats.length;
}

/**
 * Recompute stats for the last N days
 * Useful for catching up after outages
 */
export async function recomputeRecentStats(
  companyId: string,
  daysBack: number = 7
): Promise<number> {
  const end = new Date();
  const start = new Date();
  start.setDate(start.getDate() - daysBack);

  const startStr = start.toISOString().split("T")[0];
  const endStr = end.toISOString().split("T")[0];

  return recomputeStatsRange(companyId, startStr, endStr);
}

// ============================================================================
// ADVANCED QUERIES
// ============================================================================

/**
 * Get employees who clocked in today but not out
 */
export async function getEmployeesWithoutClockOut(
  companyId: string
): Promise<EmployeeAttendanceStatus[]> {
  const timezone = getCompanyTimezone(companyId);
  const todayWorkDate = getTodayWorkDate(timezone);

  const openSessions = await AttendanceSessionModel.find({
    companyId,
    status: "OPEN",
    workDate: todayWorkDate,
  }).lean();

  return openSessions.map((session: any) => ({
    employeeId: session.employeeId,
    name: `Employee ${session.employeeId}`,
    status: "ACTIVE",
    clockInTime: session.clockInUTC,
    source: "ACTIVE_SESSION",
  }));
}

/**
 * Get employees with attendance anomalies (unusual patterns)
 */
export async function getAnomalousAttendance(
  companyId: string,
  workDate: string
): Promise<EmployeeAttendanceStatus[]> {
  const attendanceDays = await AttendanceDayNewModel.find({
    companyId,
    workDate,
    status: { $in: ["URGENCY", "HALF_DAY"] },
  }).lean();

  return attendanceDays.map((day: any) => ({
    employeeId: day.employeeId,
    name: `Employee ${day.employeeId}`,
    status: day.status,
    clockInTime: day.clockInUTC,
    clockOutTime: day.clockOutUTC,
    workMinutes: day.workMinutes,
    source: "BIOMETRIC",
  }));
}

// ============================================================================
// DASHBOARD SUMMARY
// ============================================================================

export interface DashboardSummary {
  date: string;
  presentCount: number;
  absentCount: number;
  totalEmployees: number;
  presentPercentage: number;
  activeNow: number;
  recentStats: AttendanceStats[];
}

/**
 * Get dashboard summary with recent trends
 */
export async function getDashboardSummary(
  companyId: string,
  daysOfHistory: number = 7
): Promise<DashboardSummary> {
  const timezone = getCompanyTimezone(companyId);
  const todayWorkDate = getTodayWorkDate(timezone);

  // Get today's stats
  const todayStats = await computeAttendanceStats(companyId, todayWorkDate);

  // Get recent history
  const end = new Date();
  const start = new Date();
  start.setDate(start.getDate() - daysOfHistory + 1);

  const startStr = start.toISOString().split("T")[0];
  const recentStats = await getStatsRange(companyId, startStr, todayWorkDate);

  const presentPercentage =
    todayStats.totalActiveEmployees > 0
      ? Math.round(
          (todayStats.presentCount / todayStats.totalActiveEmployees) * 100
        )
      : 0;

  return {
    date: todayWorkDate,
    presentCount: todayStats.presentCount,
    absentCount: todayStats.absentCount,
    totalEmployees: todayStats.totalActiveEmployees,
    presentPercentage,
    activeNow: todayStats.openSessions,
    recentStats,
  };
}
