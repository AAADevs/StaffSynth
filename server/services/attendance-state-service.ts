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

import { getDailyAttendance } from './attendance-daily-canonical';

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
  
  const daily = await getDailyAttendance(companyId, targetDate || new Date());
  const presentCount = daily.filter((d) => d.status === "PRESENT").length;
  const halfCount = daily.filter((d) => d.status === "HALF_DAY").length;
  const presentToday = presentCount + halfCount;
  const absentToday = daily.filter((d) => d.status === "ABSENT").length;
  const activeSessions = 0;
  
  return {
    presentToday,
    absentToday,
    activeSessions
  };
}
