/**
 * Centralized Attendance State Service
 * 
 * This service provides a single source of truth for attendance state computation:
 * - Active sessions
 * - Present today
 * - Absent today
 * 
 * All endpoints (stats, attendance logs, reports, heatmaps) must use this service
 * to ensure consistency across the application.
 * 
 * CRITICAL: Company timezone is respected in all calculations.
 */

import { storage } from '../storage';
import mongoose from 'mongoose';

const AttendanceRecordModel = mongoose.model('AttendanceRecord');

export interface AttendanceState {
  presentToday: number;
  absentToday: number;
  activeSessions: number;
}

export interface AttendanceStateOptions {
  companyId: string;
  targetDate?: Date; // Defaults to today in company timezone
}

/**
 * Get today's workDate in company timezone
 */
async function getTodayWorkDate(companyId: string): Promise<Date> {
  const companySettings = await storage.getCompanySettings(companyId);
  const timezone = companySettings?.timezone || 'UTC';
  const { toZonedTime } = await import('date-fns-tz');
  const now = new Date();
  const zonedNow = toZonedTime(now, timezone);
  const todayWorkDate = new Date(Date.UTC(
    zonedNow.getFullYear(),
    zonedNow.getMonth(),
    zonedNow.getDate(),
    0, 0, 0, 0
  ));
  return todayWorkDate;
}

/**
 * Compute attendance state for a specific date
 * 
 * Rules:
 * - presentToday: Count of AttendanceDay records with status "present" or "half_day"
 * - absentToday: Count of AttendanceDay records with status "absent"
 * - activeSessions: Count of AttendanceRecord where:
 *   - clockIn IS NOT NULL
 *   - clockOut IS NULL
 *   - attendanceStatus != 'absent'
 *   - workDate = targetDate (company timezone)
 *   - payrollLocked != true
 *   - Manual entries without clockOut are included ONLY if created on targetDate
 */
export async function computeAttendanceState(
  options: AttendanceStateOptions
): Promise<AttendanceState> {
  const { companyId, targetDate } = options;
  
  // Get target date (defaults to today in company timezone)
  const workDate = targetDate 
    ? await normalizeWorkDate(targetDate, companyId)
    : await getTodayWorkDate(companyId);
  
  // Calculate date range for manual entry filtering
  const tomorrowWorkDate = new Date(workDate);
  tomorrowWorkDate.setDate(tomorrowWorkDate.getDate() + 1);
  const todayStart = new Date(workDate);
  const todayEnd = new Date(tomorrowWorkDate);
  todayEnd.setMilliseconds(todayEnd.getMilliseconds() - 1);
  
  // Read from AttendanceDay for present/absent counts (finalized days)
  const attendanceDays = await storage.getAttendanceDays(companyId, undefined, workDate, workDate);
  
  // FIX 1: Dashboard Visibility - Use AttendanceRecord for realtime if no finalized days
  let presentToday = 0;
  let absentToday = 0;
  
  if (attendanceDays.length > 0) {
    // Use finalized AttendanceDay records
    presentToday = attendanceDays.filter(
      d => d.status === "present" || d.status === "half_day"
    ).length;
    absentToday = attendanceDays.filter(d => d.status === "absent").length;
  } else {
    // Fallback: Use raw AttendanceRecord for realtime stats
    // Count employees with biometric OR override records for today
    const allRecords = await storage.getAllAttendanceRecords(companyId);
    const todayRecords = allRecords.filter((record: any) => {
      const recordWorkDate = (record as any).workDate;
      if (!recordWorkDate) return false;
      const recordWorkDateObj = new Date(recordWorkDate);
      return recordWorkDateObj.getTime() === workDate.getTime();
    });
    
    // PART 4: Dashboard Visibility - Include overridden records, exclude voided originals
    // Get unique employee IDs with present records (biometric or override)
    const presentEmployeeIds = new Set<number>();
    for (const record of todayRecords) {
      // Exclude voided records
      if ((record as any).attendanceStatus === 'voided') {
        continue;
      }
      
      // Include biometric records and override records
      const isOverride = (record as any).isOverride === true;
      const isBiometric = record.source === 'biometric' || 
                         (record.biometricStatus === 'success' && record.deviceId);
      
      // If override exists, use override; otherwise use original (if not voided)
      if (isOverride) {
        // Override record - use it
        if (record.attendanceStatus !== 'absent' && record.attendanceStatus !== 'paid_leave' && record.attendanceStatus !== 'voided') {
          presentEmployeeIds.add(record.employeeId);
        }
      } else if (isBiometric) {
        // Check if there's an override for this record
        const override = await storage.getOverrideRecord(record.id, companyId);
        if (override) {
          // Use override instead of original
          if (override.attendanceStatus !== 'absent' && override.attendanceStatus !== 'paid_leave' && override.attendanceStatus !== 'voided') {
            presentEmployeeIds.add(record.employeeId);
          }
        } else {
          // No override, use original
          if (record.attendanceStatus !== 'absent' && record.attendanceStatus !== 'paid_leave' && record.attendanceStatus !== 'voided') {
            presentEmployeeIds.add(record.employeeId);
          }
        }
      }
    }
    
    presentToday = presentEmployeeIds.size;
    
    // Absent is derived only after finalization - for realtime, show 0
    // (Absent computation requires scheduled job to finalize days)
    absentToday = 0;
  }
  
  // Count active sessions: ONLY from AttendanceRecords with strict criteria
  const activeSessionsQuery: any = {
    companyId,
    clockIn: { $ne: null, $exists: true }, // clockIn IS NOT NULL
    $or: [
      { clockOut: null },
      { clockOut: { $exists: false } }
    ], // clockOut IS NULL
    attendanceStatus: { $nin: ['absent', 'voided'] }, // attendanceStatus != 'absent' and != 'voided'
    workDate: workDate, // workDate = targetDate (company timezone)
    $and: [
      // payrollLocked != true
      {
        $or: [
          { payrollLocked: { $ne: true } },
          { payrollLocked: { $exists: false } }
        ]
      },
      // Manual entries without clockOut: only include if created on targetDate
      {
        $or: [
          { source: { $ne: 'manual' } }, // Non-manual entries
          { clockOut: { $ne: null, $exists: true } }, // Manual entries with clockOut
          { // Manual entries without clockOut created on targetDate
            source: 'manual',
            clockOut: { $in: [null] },
            createdAt: { $gte: todayStart, $lte: todayEnd }
          }
        ]
      }
    ]
  };
  
  const activeSessionsRecords = await AttendanceRecordModel.find(activeSessionsQuery).select('employeeId');
  const activeSessions = activeSessionsRecords.length;
  
  return {
    presentToday,
    absentToday,
    activeSessions
  };
}

/**
 * Normalize a date to workDate format (start of day in company timezone, then UTC)
 */
async function normalizeWorkDate(date: Date, companyId: string): Promise<Date> {
  const companySettings = await storage.getCompanySettings(companyId);
  const timezone = companySettings?.timezone || 'UTC';
  const { toZonedTime } = await import('date-fns-tz');
  const zonedDate = toZonedTime(date, timezone);
  const normalizedDate = new Date(Date.UTC(
    zonedDate.getFullYear(),
    zonedDate.getMonth(),
    zonedDate.getDate(),
    0, 0, 0, 0
  ));
  return normalizedDate;
}

/**
 * Compute attendance state for a date range
 * Returns a map of date (ISO string) to AttendanceState
 */
export async function computeAttendanceStateRange(
  companyId: string,
  startDate: Date,
  endDate: Date
): Promise<Map<string, AttendanceState>> {
  const results = new Map<string, AttendanceState>();
  
  // Normalize dates to company timezone
  const normalizedStart = await normalizeWorkDate(startDate, companyId);
  const normalizedEnd = await normalizeWorkDate(endDate, companyId);
  
  // Iterate through each date in the range
  const currentDate = new Date(normalizedStart);
  while (currentDate <= normalizedEnd) {
    const dateKey = currentDate.toISOString().split('T')[0];
    const state = await computeAttendanceState({
      companyId,
      targetDate: new Date(currentDate)
    });
    results.set(dateKey, state);
    
    // Move to next day
    currentDate.setDate(currentDate.getDate() + 1);
  }
  
  return results;
}

