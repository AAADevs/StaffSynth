/**
 * Manual Override Handler
 * 
 * Handles HR/Admin manual edits to attendance records.
 * 
 * CRITICAL RULES:
 * 1. Manual edits ALWAYS set isLocked = true
 * 2. Manual edits ALWAYS set source = 'manual'
 * 3. Device sync must NEVER override or create records for locked days
 * 4. Paid leave status is ONLY set via manual override
 * 
 * @module services/manual-override-handler
 */

import { toZonedTime, fromZonedTime } from 'date-fns-tz';
import {
  RawPunchModel,
  AttendanceDayEngineModel,
  IAttendanceDayDocument,
  AttendanceStatus,
  AttendanceSource,
  ManualOverrideResult,
  ATTENDANCE_CONSTANTS,
} from '../models/attendance-engine';
import { computeAttendanceStatus } from './attendance-computation-engine';

// ============================================================================
// MANUAL OVERRIDE TYPES
// ============================================================================

export interface ManualAttendanceInput {
  companyId: string;
  employeeId: number;
  workDate: Date;          // 00:00 UTC representing the work date
  clockIn?: Date | null;   // Optional: set specific clock-in time
  clockOut?: Date | null;  // Optional: set specific clock-out time
  status?: AttendanceStatus; // Optional: override computed status
  notes?: string;          // Optional: reason for override
  overrideBy: string;      // User ID performing the override
}

export interface ManualPunchInput {
  companyId: string;
  employeeId: number;
  punchAtUTC: Date;        // Punch time in UTC
  overrideBy: string;      // User ID performing the override
}

// ============================================================================
// AUDIT LOGGING
// ============================================================================

interface OverrideAuditEntry {
  action: 'create' | 'update' | 'lock' | 'unlock';
  companyId: string;
  employeeId: number;
  workDate: Date;
  previousState: Partial<IAttendanceDayDocument> | null;
  newState: Partial<IAttendanceDayDocument>;
  overrideBy: string;
  notes?: string;
  timestamp: Date;
}

const auditLog: OverrideAuditEntry[] = [];

/**
 * Log manual override action for audit trail
 */
function logOverrideAudit(entry: OverrideAuditEntry): void {
  auditLog.push(entry);
  
  console.log(
    `[MANUAL OVERRIDE] ${entry.action.toUpperCase()}: ` +
    `employee=${entry.employeeId} ` +
    `workDate=${entry.workDate.toISOString().slice(0, 10)} ` +
    `by=${entry.overrideBy} ` +
    `${entry.notes ? `notes="${entry.notes}"` : ''}`
  );
}

/**
 * Get recent override audit entries (for debugging/reporting)
 */
export function getRecentOverrideAudit(limit: number = 100): OverrideAuditEntry[] {
  return auditLog.slice(-limit);
}

// ============================================================================
// MANUAL ATTENDANCE OVERRIDE
// ============================================================================

/**
 * Create or update attendance day via manual override
 * 
 * This is the PRIMARY function for HR/Admin to edit attendance.
 * 
 * CRITICAL BEHAVIOR:
 * - Sets isLocked = true (blocks future biometric sync)
 * - Sets source = 'manual'
 * - Can set any status including 'paid_leave'
 * - Computes workMinutes if clockIn and clockOut provided
 * 
 * @param input - Manual attendance data
 * @returns Override result with previous and new state
 */
export async function manualAttendanceOverride(
  input: ManualAttendanceInput
): Promise<ManualOverrideResult> {
  try {
    const { companyId, employeeId, workDate, clockIn, clockOut, status, notes, overrideBy } = input;
    
    // Get existing attendance day if any
    const existingDay = await AttendanceDayEngineModel.findOne({
      companyId,
      employeeId,
      workDate
    }).lean();
    
    // Calculate work minutes if times provided
    let workMinutes = 0;
    if (clockIn && clockOut) {
      workMinutes = Math.max(0, Math.floor((clockOut.getTime() - clockIn.getTime()) / (1000 * 60)));
      
      // Cap at maximum shift duration
      if (workMinutes > ATTENDANCE_CONSTANTS.MAX_SHIFT_MINUTES) {
        workMinutes = ATTENDANCE_CONSTANTS.MAX_SHIFT_MINUTES;
      }
    } else if (existingDay) {
      // Preserve existing work minutes if not recalculating
      workMinutes = existingDay.workMinutes;
    }
    
    // Determine final status
    let finalStatus: AttendanceStatus;
    if (status) {
      // Use explicitly provided status
      finalStatus = status;
    } else if (clockIn && clockOut) {
      // Compute from work minutes
      finalStatus = computeAttendanceStatus(workMinutes);
    } else if (existingDay) {
      // Preserve existing status
      finalStatus = existingDay.status as AttendanceStatus;
    } else {
      // Default for new manual entries without times
      finalStatus = 'absent';
    }
    
    // Prepare update data
    const updateData: any = {
      clockIn: clockIn !== undefined ? clockIn : existingDay?.clockIn || null,
      clockOut: clockOut !== undefined ? clockOut : existingDay?.clockOut || null,
      workMinutes,
      status: finalStatus,
      source: 'manual' as AttendanceSource,  // CRITICAL: Always set to manual
      isLocked: true,  // CRITICAL: Always lock on manual override
      updatedAt: new Date()
    };
    
    // Upsert attendance day
    const result = await AttendanceDayEngineModel.findOneAndUpdate(
      { companyId, employeeId, workDate },
      {
        $set: updateData,
        $setOnInsert: {
          companyId,
          employeeId,
          workDate,
          deviceId: null,
          createdAt: new Date()
        }
      },
      { upsert: true, new: true, runValidators: true }
    );
    
    // Log audit entry
    logOverrideAudit({
      action: existingDay ? 'update' : 'create',
      companyId,
      employeeId,
      workDate,
      previousState: existingDay ? {
        clockIn: existingDay.clockIn,
        clockOut: existingDay.clockOut,
        workMinutes: existingDay.workMinutes,
        status: existingDay.status as AttendanceStatus,
        source: existingDay.source as AttendanceSource,
        isLocked: existingDay.isLocked
      } : null,
      newState: updateData,
      overrideBy,
      notes,
      timestamp: new Date()
    });
    
    return {
      success: true,
      attendanceDay: result,
      previousState: existingDay ? {
        clockIn: existingDay.clockIn,
        clockOut: existingDay.clockOut,
        workMinutes: existingDay.workMinutes,
        status: existingDay.status as AttendanceStatus,
        source: existingDay.source as AttendanceSource,
        isLocked: existingDay.isLocked
      } : null
    };
  } catch (error: any) {
    console.error(`[MANUAL OVERRIDE] Error: ${error.message}`);
    return {
      success: false,
      attendanceDay: null,
      previousState: null,
      error: error.message
    };
  }
}

// ============================================================================
// MANUAL PUNCH ADDITION
// ============================================================================

/**
 * Add a manual punch to raw_punches
 * 
 * This allows HR to add missed punches.
 * The punch will be marked as source='manual'.
 * 
 * Note: This does NOT automatically recompute the attendance day.
 * Call recomputeAndUpdateAttendanceDay after if needed (but remember
 * that locked days won't be updated).
 */
export async function addManualPunch(input: ManualPunchInput): Promise<{ success: boolean; punchId: string | null; error?: string }> {
  try {
    const { companyId, employeeId, punchAtUTC, overrideBy } = input;
    
    // Create manual punch record
    const punch = await RawPunchModel.create({
      companyId,
      employeeId,
      punchAtUTC,
      source: 'manual',
      deviceId: null,
      processed: true,  // Manual punches are considered processed
      ignoredReason: null,
      createdAt: new Date()
    });
    
    console.log(`[MANUAL PUNCH] Added: employee=${employeeId} punchAt=${punchAtUTC.toISOString()} by=${overrideBy}`);
    
    return {
      success: true,
      punchId: punch._id.toString()
    };
  } catch (error: any) {
    console.error(`[MANUAL PUNCH] Error: ${error.message}`);
    return {
      success: false,
      punchId: null,
      error: error.message
    };
  }
}

// ============================================================================
// PAID LEAVE MANAGEMENT
// ============================================================================

/**
 * Mark attendance day as paid leave
 * 
 * This is a specialized override that:
 * - Sets status = 'paid_leave'
 * - Sets isLocked = true
 * - Clears clockIn/clockOut (leave days have no punch times)
 * - Sets workMinutes = 0
 */
export async function markAsPaidLeave(
  companyId: string,
  employeeId: number,
  workDate: Date,
  overrideBy: string,
  notes?: string
): Promise<ManualOverrideResult> {
  return manualAttendanceOverride({
    companyId,
    employeeId,
    workDate,
    clockIn: null,
    clockOut: null,
    status: 'paid_leave',
    notes: notes || 'Approved paid leave',
    overrideBy
  });
}

/**
 * Bulk mark multiple dates as paid leave for an employee
 * Useful for vacation periods
 */
export async function bulkMarkAsPaidLeave(
  companyId: string,
  employeeId: number,
  startDate: Date,
  endDate: Date,
  overrideBy: string,
  notes?: string
): Promise<{ success: number; failed: number; errors: string[] }> {
  let success = 0;
  let failed = 0;
  const errors: string[] = [];
  
  const currentDate = new Date(startDate);
  while (currentDate <= endDate) {
    const workDate = new Date(Date.UTC(
      currentDate.getUTCFullYear(),
      currentDate.getUTCMonth(),
      currentDate.getUTCDate(),
      0, 0, 0, 0
    ));
    
    const result = await markAsPaidLeave(companyId, employeeId, workDate, overrideBy, notes);
    
    if (result.success) {
      success++;
    } else {
      failed++;
      errors.push(`${workDate.toISOString().slice(0, 10)}: ${result.error}`);
    }
    
    currentDate.setUTCDate(currentDate.getUTCDate() + 1);
  }
  
  console.log(`[BULK PAID LEAVE] Complete: employee=${employeeId} success=${success} failed=${failed}`);
  
  return { success, failed, errors };
}

// ============================================================================
// UNLOCK ATTENDANCE DAY
// ============================================================================

/**
 * Unlock an attendance day to allow biometric sync to update it
 * 
 * WARNING: This removes manual override protection.
 * Future biometric syncs will overwrite the manual data.
 */
export async function unlockAttendanceDay(
  companyId: string,
  employeeId: number,
  workDate: Date,
  overrideBy: string,
  notes?: string
): Promise<ManualOverrideResult> {
  try {
    const existingDay = await AttendanceDayEngineModel.findOne({
      companyId,
      employeeId,
      workDate
    }).lean();
    
    if (!existingDay) {
      return {
        success: false,
        attendanceDay: null,
        previousState: null,
        error: 'Attendance day not found'
      };
    }
    
    if (!existingDay.isLocked) {
      return {
        success: false,
        attendanceDay: null,
        previousState: null,
        error: 'Attendance day is not locked'
      };
    }
    
    // Unlock the day
    const result = await AttendanceDayEngineModel.findOneAndUpdate(
      { companyId, employeeId, workDate },
      {
        $set: {
          isLocked: false,
          updatedAt: new Date()
        }
      },
      { new: true }
    );
    
    // Log audit entry
    logOverrideAudit({
      action: 'unlock',
      companyId,
      employeeId,
      workDate,
      previousState: { isLocked: true },
      newState: { isLocked: false },
      overrideBy,
      notes,
      timestamp: new Date()
    });
    
    return {
      success: true,
      attendanceDay: result,
      previousState: {
        clockIn: existingDay.clockIn,
        clockOut: existingDay.clockOut,
        workMinutes: existingDay.workMinutes,
        status: existingDay.status as AttendanceStatus,
        source: existingDay.source as AttendanceSource,
        isLocked: true
      }
    };
  } catch (error: any) {
    console.error(`[UNLOCK] Error: ${error.message}`);
    return {
      success: false,
      attendanceDay: null,
      previousState: null,
      error: error.message
    };
  }
}

// ============================================================================
// ATTENDANCE CORRECTION
// ============================================================================

/**
 * Correct clock-in time only
 */
export async function correctClockIn(
  companyId: string,
  employeeId: number,
  workDate: Date,
  newClockIn: Date,
  overrideBy: string,
  notes?: string
): Promise<ManualOverrideResult> {
  const existingDay = await AttendanceDayEngineModel.findOne({
    companyId,
    employeeId,
    workDate
  }).lean();
  
  return manualAttendanceOverride({
    companyId,
    employeeId,
    workDate,
    clockIn: newClockIn,
    clockOut: existingDay?.clockOut || undefined,
    notes: notes || `Clock-in corrected by ${overrideBy}`,
    overrideBy
  });
}

/**
 * Correct clock-out time only
 */
export async function correctClockOut(
  companyId: string,
  employeeId: number,
  workDate: Date,
  newClockOut: Date,
  overrideBy: string,
  notes?: string
): Promise<ManualOverrideResult> {
  const existingDay = await AttendanceDayEngineModel.findOne({
    companyId,
    employeeId,
    workDate
  }).lean();
  
  return manualAttendanceOverride({
    companyId,
    employeeId,
    workDate,
    clockIn: existingDay?.clockIn || undefined,
    clockOut: newClockOut,
    notes: notes || `Clock-out corrected by ${overrideBy}`,
    overrideBy
  });
}

/**
 * Force status override without changing times
 * Useful for exceptional cases
 */
export async function forceStatusOverride(
  companyId: string,
  employeeId: number,
  workDate: Date,
  status: AttendanceStatus,
  overrideBy: string,
  notes?: string
): Promise<ManualOverrideResult> {
  const existingDay = await AttendanceDayEngineModel.findOne({
    companyId,
    employeeId,
    workDate
  }).lean();
  
  return manualAttendanceOverride({
    companyId,
    employeeId,
    workDate,
    clockIn: existingDay?.clockIn || undefined,
    clockOut: existingDay?.clockOut || undefined,
    status,
    notes: notes || `Status forced to ${status} by ${overrideBy}`,
    overrideBy
  });
}

// ============================================================================
// QUERY HELPERS
// ============================================================================

/**
 * Get all locked attendance days for a company
 */
export async function getLockedAttendanceDays(
  companyId: string,
  startDate?: Date,
  endDate?: Date
): Promise<IAttendanceDayDocument[]> {
  const query: any = {
    companyId,
    isLocked: true
  };
  
  if (startDate && endDate) {
    query.workDate = { $gte: startDate, $lte: endDate };
  } else if (startDate) {
    query.workDate = { $gte: startDate };
  } else if (endDate) {
    query.workDate = { $lte: endDate };
  }
  
  const results = await AttendanceDayEngineModel.find(query)
    .sort({ workDate: -1 })
    .lean();
  return results as unknown as IAttendanceDayDocument[];
}

/**
 * Get manual overrides count by user
 */
export async function getOverrideCountByUser(
  companyId: string,
  startDate: Date,
  endDate: Date
): Promise<Map<string, number>> {
  const overrides = auditLog.filter(
    entry =>
      entry.companyId === companyId &&
      entry.timestamp >= startDate &&
      entry.timestamp <= endDate
  );
  
  const countByUser = new Map<string, number>();
  for (const entry of overrides) {
    const count = countByUser.get(entry.overrideBy) || 0;
    countByUser.set(entry.overrideBy, count + 1);
  }
  
  return countByUser;
}
