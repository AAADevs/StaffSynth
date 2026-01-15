/**
 * Centralized Attendance State Service
 * 
 * NUCLEAR RESET: Stats computed from attendance_days and attendance_sessions only
 * 
 * Rules:
 * - Present Today: Employees with OPEN session today OR attendance_days record today (non-ABSENT)
 * - Absent Today: totalEmployees - presentToday
 * - Active Sessions: count of OPEN attendance_sessions for today
 * 
 * 🚫 NEVER scan biometric_logs
 * 🚫 NEVER infer from timestamps
 */

import { storage } from '../storage';
import mongoose from 'mongoose';

const AttendanceSessionModel = mongoose.model('AttendanceSession');
const AttendanceDayNewModel = mongoose.model('AttendanceDayNew');

export interface AttendanceState {
  presentToday: number;
  absentToday: number;
  activeSessions: number;
}

export interface AttendanceStateOptions {
  companyId: string;
  targetDate?: Date;
}

/**
 * Get today's workDate as YYYY-MM-DD string
 */
function getTodayWorkDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Compute attendance state for a specific date
 * 
 * Rules:
 * - presentToday: Employees with ACTIVE session today OR attendance_days record today
 * - activeSessions: count of OPEN attendance_sessions for today
 * - absentToday: Total Employees - Present Today
 */
export async function computeAttendanceState(
  options: AttendanceStateOptions
): Promise<AttendanceState> {
  const { companyId, targetDate } = options;
  
  // Get target date (defaults to today)
  const workDate = targetDate 
    ? targetDate.toISOString().slice(0, 10)
    : getTodayWorkDate();
  
  // Get total active employees
  const employees = await storage.getEmployees(companyId);
  const totalEmployees = employees.filter((emp: any) => emp.status === 'active').length;
  
  // Count OPEN sessions for the target workDate (today)
  const activeSessions = await AttendanceSessionModel.countDocuments({
    companyId,
    status: "OPEN",
    workDate
  });
  
  // Get unique employee IDs with attendance_days record for today
  const attendanceDaysToday = await AttendanceDayNewModel.distinct('employeeId', {
    companyId,
    workDate,
    status: { $ne: "ABSENT" } // Present-ish: PRESENT, HALF_DAY, PAID_LEAVE
  });
  
  // Get unique employee IDs with OPEN sessions today
  const activeSessionEmployeeIds = await AttendanceSessionModel.distinct('employeeId', {
    companyId,
    status: "OPEN",
    workDate
  });
  
  // Present Today: Employees with ACTIVE session OR attendance_days record today
  const presentEmployeeIds = new Set([
    ...attendanceDaysToday,
    ...activeSessionEmployeeIds
  ]);
  
  const presentToday = presentEmployeeIds.size;
  
  // Absent Today: Total Employees - Present Today
  const absentToday = Math.max(0, totalEmployees - presentToday);
  
  return {
    presentToday,
    absentToday,
    activeSessions
  };
}
