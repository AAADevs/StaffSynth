/**
 * Attendance Computation Engine
 * 
 * Computes attendance status and metrics from raw punch data.
 * 
 * STATUS RULES:
 * - present: >= 7 hours worked (420 minutes)
 * - halfday: 5 to <7 hours worked (300-419 minutes)
 * - absent: < 5 hours or no valid punch
 * - paid_leave: Only via admin approval (manual lock)
 * 
 * @module services/attendance-computation-engine
 */

import { toZonedTime, fromZonedTime } from 'date-fns-tz';
import {
  RawPunchModel,
  AttendanceDayEngineModel,
  IAttendanceDayDocument,
  AttendanceStatus,
  ATTENDANCE_CONSTANTS,
} from '../models/attendance-engine';

// ============================================================================
// STATUS COMPUTATION
// ============================================================================

/**
 * Compute attendance status from work minutes
 * 
 * Rules:
 * - present: >= 420 minutes (7 hours)
 * - halfday: >= 300 and < 420 minutes (5-7 hours)
 * - absent: < 300 minutes (< 5 hours)
 * 
 * Note: paid_leave is ONLY set via manual override, never computed
 */
export function computeAttendanceStatus(workMinutes: number): AttendanceStatus {
  if (workMinutes >= ATTENDANCE_CONSTANTS.PRESENT_MIN_MINUTES) {
    return 'present';
  }
  
  if (workMinutes >= ATTENDANCE_CONSTANTS.HALFDAY_MIN_MINUTES) {
    return 'halfday';
  }
  
  return 'absent';
}

/**
 * Compute overtime minutes (work beyond 8 hours)
 */
export function computeOvertimeMinutes(workMinutes: number): number {
  const standardWorkMinutes = 8 * 60; // 480 minutes
  if (workMinutes > standardWorkMinutes) {
    return workMinutes - standardWorkMinutes;
  }
  return 0;
}

/**
 * Compute late minutes (clock-in after shift start)
 */
export function computeLateMinutes(
  clockIn: Date,
  shiftStartTime: string, // Format: "HH:MM"
  companyTimezone: string
): number {
  // Convert clockIn to company timezone
  const zonedClockIn = toZonedTime(clockIn, companyTimezone);
  
  // Parse shift start time
  const [shiftHour, shiftMinute] = shiftStartTime.split(':').map(Number);
  
  // Create shift start datetime for the clock-in date
  const shiftStart = new Date(zonedClockIn);
  shiftStart.setHours(shiftHour, shiftMinute, 0, 0);
  
  // Calculate late minutes
  if (zonedClockIn > shiftStart) {
    return Math.floor((zonedClockIn.getTime() - shiftStart.getTime()) / (1000 * 60));
  }
  
  return 0;
}

/**
 * Compute early leave minutes (clock-out before shift end)
 */
export function computeEarlyLeaveMinutes(
  clockOut: Date,
  shiftEndTime: string, // Format: "HH:MM"
  companyTimezone: string
): number {
  // Convert clockOut to company timezone
  const zonedClockOut = toZonedTime(clockOut, companyTimezone);
  
  // Parse shift end time
  const [shiftHour, shiftMinute] = shiftEndTime.split(':').map(Number);
  
  // Create shift end datetime for the clock-out date
  const shiftEnd = new Date(zonedClockOut);
  shiftEnd.setHours(shiftHour, shiftMinute, 0, 0);
  
  // Calculate early leave minutes
  if (zonedClockOut < shiftEnd) {
    return Math.floor((shiftEnd.getTime() - zonedClockOut.getTime()) / (1000 * 60));
  }
  
  return 0;
}

// ============================================================================
// ATTENDANCE DAY COMPUTATION
// ============================================================================

export interface ComputedAttendanceDay {
  companyId: string;
  employeeId: number;
  workDate: Date;
  clockIn: Date | null;
  clockOut: Date | null;
  workMinutes: number;
  status: AttendanceStatus;
  punchCount: number;
  overtimeMinutes: number;
}

/**
 * Compute attendance day from all valid punches
 * 
 * @param companyId - Company identifier
 * @param employeeId - Employee identifier
 * @param workDate - Work date (00:00 UTC)
 * @param companyTimezone - Company timezone
 * @returns Computed attendance data
 */
export async function computeAttendanceDayFromPunches(
  companyId: string,
  employeeId: number,
  workDate: Date,
  companyTimezone: string
): Promise<ComputedAttendanceDay> {
  // Calculate UTC time range for this workDate in company timezone
  const dayStartCompanyTime = new Date(workDate);
  const dayStartUTC = fromZonedTime(dayStartCompanyTime, companyTimezone);
  
  const dayEndCompanyTime = new Date(workDate);
  dayEndCompanyTime.setUTCHours(23, 59, 59, 999);
  const dayEndUTC = fromZonedTime(dayEndCompanyTime, companyTimezone);
  
  // Get all valid punches for this date
  const punches = await RawPunchModel.find({
    companyId,
    employeeId,
    punchAtUTC: { $gte: dayStartUTC, $lte: dayEndUTC },
    ignoredReason: null
  }).sort({ punchAtUTC: 1 }).lean();
  
  // Default values for no punches
  if (punches.length === 0) {
    return {
      companyId,
      employeeId,
      workDate,
      clockIn: null,
      clockOut: null,
      workMinutes: 0,
      status: 'absent',
      punchCount: 0,
      overtimeMinutes: 0
    };
  }
  
  // clockIn = earliest punch, clockOut = latest punch
  const clockIn = punches[0].punchAtUTC;
  const clockOut = punches.length > 1 ? punches[punches.length - 1].punchAtUTC : null;
  
  // Calculate work minutes
  let workMinutes = 0;
  if (clockIn && clockOut) {
    workMinutes = Math.max(0, Math.floor((clockOut.getTime() - clockIn.getTime()) / (1000 * 60)));
    
    // Cap at maximum shift duration
    if (workMinutes > ATTENDANCE_CONSTANTS.MAX_SHIFT_MINUTES) {
      workMinutes = ATTENDANCE_CONSTANTS.MAX_SHIFT_MINUTES;
    }
  }
  
  const status = computeAttendanceStatus(workMinutes);
  const overtimeMinutes = computeOvertimeMinutes(workMinutes);
  
  return {
    companyId,
    employeeId,
    workDate,
    clockIn,
    clockOut,
    workMinutes,
    status,
    punchCount: punches.length,
    overtimeMinutes
  };
}

/**
 * Recompute attendance day and update database
 * Use this when punches have been added/modified and attendance day needs refresh
 * 
 * IMPORTANT: This respects the isLocked flag - locked days are NOT recomputed
 */
export async function recomputeAndUpdateAttendanceDay(
  companyId: string,
  employeeId: number,
  workDate: Date,
  companyTimezone: string,
  deviceId?: string | null
): Promise<IAttendanceDayDocument | null> {
  // Check if day is locked
  const existingDay = await AttendanceDayEngineModel.findOne({
    companyId,
    employeeId,
    workDate
  }).lean();
  
  if (existingDay?.isLocked) {
    console.log(`[ATTENDANCE COMPUTE] Skipping locked day: employee=${employeeId} workDate=${workDate.toISOString().slice(0, 10)}`);
    return null;
  }
  
  // Compute from punches
  const computed = await computeAttendanceDayFromPunches(
    companyId,
    employeeId,
    workDate,
    companyTimezone
  );
  
  // Only create/update if there are punches
  if (computed.punchCount === 0) {
    // No punches - don't auto-create absent record here
    // Absent records are created by auto-absent cron job
    return null;
  }
  
  // Upsert attendance day
  const result = await AttendanceDayEngineModel.findOneAndUpdate(
    { companyId, employeeId, workDate },
    {
      $set: {
        clockIn: computed.clockIn,
        clockOut: computed.clockOut,
        workMinutes: computed.workMinutes,
        status: computed.status,
        source: 'biometric',
        deviceId: deviceId || null,
        updatedAt: new Date()
      },
      $setOnInsert: {
        companyId,
        employeeId,
        workDate,
        isLocked: false,
        createdAt: new Date()
      }
    },
    { upsert: true, new: true, runValidators: true }
  );
  
  return result;
}

// ============================================================================
// BATCH COMPUTATION
// ============================================================================

/**
 * Recompute attendance for all employees for a date range
 * Useful for bulk reconciliation or data repair
 * 
 * @param companyId - Company identifier
 * @param startDate - Start date (inclusive)
 * @param endDate - End date (inclusive)
 * @param companyTimezone - Company timezone
 * @param employeeIds - Optional: specific employees to recompute
 */
export async function batchRecomputeAttendance(
  companyId: string,
  startDate: Date,
  endDate: Date,
  companyTimezone: string,
  employeeIds?: number[]
): Promise<{ processed: number; skipped: number; errors: number }> {
  let processed = 0;
  let skipped = 0;
  let errors = 0;
  
  // Get distinct employees with punches in the date range
  const employeeQuery: any = { companyId };
  if (employeeIds && employeeIds.length > 0) {
    employeeQuery.employeeId = { $in: employeeIds };
  }
  
  const distinctEmployees = await RawPunchModel.distinct('employeeId', {
    ...employeeQuery,
    punchAtUTC: { $gte: startDate, $lte: endDate }
  });
  
  // Iterate through each day in the range
  const currentDate = new Date(startDate);
  while (currentDate <= endDate) {
    const workDate = new Date(Date.UTC(
      currentDate.getUTCFullYear(),
      currentDate.getUTCMonth(),
      currentDate.getUTCDate(),
      0, 0, 0, 0
    ));
    
    for (const employeeId of distinctEmployees) {
      try {
        const result = await recomputeAndUpdateAttendanceDay(
          companyId,
          employeeId,
          workDate,
          companyTimezone
        );
        
        if (result) {
          processed++;
        } else {
          skipped++;
        }
      } catch (error: any) {
        console.error(`[BATCH COMPUTE] Error: employee=${employeeId} date=${workDate.toISOString().slice(0, 10)} error=${error.message}`);
        errors++;
      }
    }
    
    // Move to next day
    currentDate.setUTCDate(currentDate.getUTCDate() + 1);
  }
  
  console.log(`[BATCH COMPUTE] Complete: processed=${processed} skipped=${skipped} errors=${errors}`);
  
  return { processed, skipped, errors };
}

// ============================================================================
// ATTENDANCE SUMMARY QUERIES
// ============================================================================

export interface DailySummary {
  date: string;
  presentCount: number;
  absentCount: number;
  halfdayCount: number;
  paidLeaveCount: number;
  totalEmployees: number;
}

/**
 * Get daily attendance summary for a company
 */
export async function getDailyAttendanceSummary(
  companyId: string,
  workDate: Date
): Promise<DailySummary> {
  const summary = await AttendanceDayEngineModel.aggregate([
    {
      $match: {
        companyId,
        workDate
      }
    },
    {
      $group: {
        _id: null,
        presentCount: { $sum: { $cond: [{ $eq: ['$status', 'present'] }, 1, 0] } },
        absentCount: { $sum: { $cond: [{ $eq: ['$status', 'absent'] }, 1, 0] } },
        halfdayCount: { $sum: { $cond: [{ $eq: ['$status', 'halfday'] }, 1, 0] } },
        paidLeaveCount: { $sum: { $cond: [{ $eq: ['$status', 'paid_leave'] }, 1, 0] } },
        totalEmployees: { $sum: 1 }
      }
    }
  ]);
  
  const result = summary[0] || {
    presentCount: 0,
    absentCount: 0,
    halfdayCount: 0,
    paidLeaveCount: 0,
    totalEmployees: 0
  };
  
  return {
    date: workDate.toISOString().slice(0, 10),
    ...result
  };
}

/**
 * Get attendance history for an employee
 */
export async function getEmployeeAttendanceHistory(
  companyId: string,
  employeeId: number,
  startDate: Date,
  endDate: Date
): Promise<IAttendanceDayDocument[]> {
  const results = await AttendanceDayEngineModel.find({
    companyId,
    employeeId,
    workDate: { $gte: startDate, $lte: endDate }
  })
    .sort({ workDate: -1 })
    .lean();
  return results as unknown as IAttendanceDayDocument[];
}

/**
 * Get employees who have not clocked in for a specific date
 * Useful for identifying potential absents before cron job runs
 */
export async function getEmployeesWithoutClockIn(
  companyId: string,
  workDate: Date,
  allEmployeeIds: number[]
): Promise<number[]> {
  const employeesWithAttendance = await AttendanceDayEngineModel.distinct('employeeId', {
    companyId,
    workDate,
    clockIn: { $ne: null }
  });
  
  const employeesWithAttendanceSet = new Set(employeesWithAttendance);
  
  return allEmployeeIds.filter(id => !employeesWithAttendanceSet.has(id));
}
