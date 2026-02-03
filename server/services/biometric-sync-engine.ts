/**
 * Biometric Sync Engine
 * 
 * Handles synchronization of biometric device punches to the attendance system.
 * 
 * CRITICAL RULES:
 * 1. Raw punches are stored as append-only audit logs
 * 2. Punches within 15 minutes of last punch are ignored (duplicate detection)
 * 3. Locked AttendanceDays (isLocked=true) are NEVER modified by biometric sync
 * 4. clockIn = earliest punch, clockOut = latest punch (NO alternating IN/OUT)
 * 5. Night shift clock-out punch must NOT create new AttendanceDay if one exists
 * 
 * @module services/biometric-sync-engine
 */

import { toZonedTime, fromZonedTime } from 'date-fns-tz';
import {
  RawPunchModel,
  AttendanceDayEngineModel,
  IRawPunchDocument,
  IAttendanceDayDocument,
  ATTENDANCE_CONSTANTS,
  SyncResult,
  PunchProcessingResult,
  AttendanceStatus,
} from '../models/attendance-engine';
import { computeAttendanceStatus } from './attendance-computation-engine';

// ============================================================================
// TIMEZONE UTILITIES
// ============================================================================

/**
 * Convert UTC timestamp to company timezone and extract workDate
 * workDate is 00:00 UTC representing the calendar date in company timezone
 * 
 * @param punchAtUTC - Punch timestamp in UTC
 * @param companyTimezone - Company timezone (e.g., 'Asia/Karachi')
 * @returns Date object representing workDate (00:00 UTC of the calendar date)
 */
export function deriveWorkDate(punchAtUTC: Date, companyTimezone: string): Date {
  // Convert UTC to company timezone
  const zonedTime = toZonedTime(punchAtUTC, companyTimezone);
  
  // Extract calendar date components in company timezone
  const year = zonedTime.getFullYear();
  const month = zonedTime.getMonth();
  const day = zonedTime.getDate();
  
  // Return 00:00 UTC representing this calendar date
  // This is stored as the workDate to ensure consistent comparison
  return new Date(Date.UTC(year, month, day, 0, 0, 0, 0));
}

/**
 * Format workDate as YYYY-MM-DD string for logging/display
 */
export function formatWorkDate(workDate: Date): string {
  return workDate.toISOString().slice(0, 10);
}

// ============================================================================
// DUPLICATE PUNCH DETECTION
// ============================================================================

/**
 * Check if a punch should be ignored due to duplicate detection
 * Rule: Ignore any punch within 15 minutes of the last punch of the same employee
 * 
 * @param companyId - Company identifier
 * @param employeeId - Employee identifier
 * @param punchAtUTC - New punch timestamp
 * @returns Reason string if should be ignored, null if valid
 */
async function checkDuplicatePunch(
  companyId: string,
  employeeId: number,
  punchAtUTC: Date
): Promise<string | null> {
  const windowStart = new Date(
    punchAtUTC.getTime() - ATTENDANCE_CONSTANTS.DUPLICATE_PUNCH_WINDOW_MINUTES * 60 * 1000
  );
  
  // Find any punch within the duplicate window
  const recentPunch = await RawPunchModel.findOne({
    companyId,
    employeeId,
    punchAtUTC: { $gte: windowStart, $lt: punchAtUTC },
    ignoredReason: null  // Only consider valid punches
  }).sort({ punchAtUTC: -1 }).lean();
  
  if (recentPunch) {
    const minutesDiff = Math.floor(
      (punchAtUTC.getTime() - recentPunch.punchAtUTC.getTime()) / (1000 * 60)
    );
    return `Duplicate punch ignored: ${minutesDiff} minutes since last punch (threshold: ${ATTENDANCE_CONSTANTS.DUPLICATE_PUNCH_WINDOW_MINUTES} min)`;
  }
  
  return null;
}

// ============================================================================
// ATTENDANCE DAY OPERATIONS
// ============================================================================

/**
 * Check if AttendanceDay is locked (manual override)
 * Locked days should NEVER be modified by biometric sync
 */
async function isAttendanceDayLocked(
  companyId: string,
  employeeId: number,
  workDate: Date
): Promise<boolean> {
  const attendanceDay = await AttendanceDayEngineModel.findOne({
    companyId,
    employeeId,
    workDate
  }).select('isLocked').lean();
  
  return attendanceDay?.isLocked === true;
}

/**
 * Get all valid punches for an employee on a specific workDate
 * Used to compute clockIn/clockOut/workMinutes
 */
async function getValidPunchesForWorkDate(
  companyId: string,
  employeeId: number,
  workDate: Date,
  companyTimezone: string
): Promise<Date[]> {
  // Calculate the UTC time range for this workDate in company timezone
  // workDate represents 00:00 company time
  // We need to find all punches that fall within this calendar date
  
  // Start: 00:00:00 company time -> UTC
  const dayStartCompanyTime = new Date(workDate);
  const dayStartUTC = fromZonedTime(dayStartCompanyTime, companyTimezone);
  
  // End: 23:59:59.999 company time -> UTC
  const dayEndCompanyTime = new Date(workDate);
  dayEndCompanyTime.setUTCHours(23, 59, 59, 999);
  const dayEndUTC = fromZonedTime(dayEndCompanyTime, companyTimezone);
  
  const punches = await RawPunchModel.find({
    companyId,
    employeeId,
    punchAtUTC: { $gte: dayStartUTC, $lte: dayEndUTC },
    ignoredReason: null  // Only valid punches
  }).sort({ punchAtUTC: 1 }).lean();
  
  return punches.map(p => p.punchAtUTC);
}

/**
 * Upsert AttendanceDay from punches
 * 
 * CRITICAL LOGIC:
 * - clockIn = earliest punch of the workDate
 * - clockOut = latest punch of the workDate  
 * - workMinutes = clockOut - clockIn (if both exist)
 * - status = computed from workMinutes
 * - NEVER create/update if day is locked
 * 
 * @returns Updated or created AttendanceDay, or null if locked
 */
async function upsertAttendanceDayFromPunches(
  companyId: string,
  employeeId: number,
  workDate: Date,
  companyTimezone: string,
  deviceId: string | null
): Promise<IAttendanceDayDocument | null> {
  // CRITICAL: Check if day is locked FIRST
  const isLocked = await isAttendanceDayLocked(companyId, employeeId, workDate);
  if (isLocked) {
    console.log(`[BIOMETRIC SYNC] Skipping locked AttendanceDay: employee=${employeeId} workDate=${formatWorkDate(workDate)}`);
    return null;
  }
  
  // Get all valid punches for this workDate
  const punches = await getValidPunchesForWorkDate(companyId, employeeId, workDate, companyTimezone);
  
  if (punches.length === 0) {
    // No valid punches - don't create an absent record via biometric sync
    // Absent records are created by the auto-absent cron job
    return null;
  }
  
  // clockIn = earliest punch, clockOut = latest punch
  const clockIn = punches[0];
  const clockOut = punches.length > 1 ? punches[punches.length - 1] : null;
  
  // Calculate workMinutes
  let workMinutes = 0;
  if (clockIn && clockOut) {
    workMinutes = Math.max(0, Math.floor((clockOut.getTime() - clockIn.getTime()) / (1000 * 60)));
    
    // Cap at maximum shift duration to handle edge cases
    if (workMinutes > ATTENDANCE_CONSTANTS.MAX_SHIFT_MINUTES) {
      console.warn(`[BIOMETRIC SYNC] Work minutes capped: employee=${employeeId} calculated=${workMinutes} max=${ATTENDANCE_CONSTANTS.MAX_SHIFT_MINUTES}`);
      workMinutes = ATTENDANCE_CONSTANTS.MAX_SHIFT_MINUTES;
    }
  }
  
  // Compute status from workMinutes
  const status = computeAttendanceStatus(workMinutes);
  
  // Upsert AttendanceDay
  const result = await AttendanceDayEngineModel.findOneAndUpdate(
    { companyId, employeeId, workDate },
    {
      $set: {
        clockIn,
        clockOut,
        workMinutes,
        status,
        source: 'biometric',
        deviceId,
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
    { 
      upsert: true, 
      new: true,
      runValidators: true
    }
  );
  
  console.log(`[BIOMETRIC SYNC] AttendanceDay upserted: employee=${employeeId} workDate=${formatWorkDate(workDate)} status=${status} workMinutes=${workMinutes}`);
  
  return result;
}

// ============================================================================
// PUNCH PROCESSING
// ============================================================================

/**
 * Process a single biometric punch
 * 
 * Steps:
 * 1. Store raw punch (append-only)
 * 2. Check for duplicates (15-min rule)
 * 3. Check if workDate AttendanceDay is locked
 * 4. Upsert AttendanceDay with computed values
 */
async function processSinglePunch(
  companyId: string,
  employeeId: number,
  punchAtUTC: Date,
  deviceId: string,
  companyTimezone: string
): Promise<PunchProcessingResult> {
  // Step 1: Derive workDate from punch
  const workDate = deriveWorkDate(punchAtUTC, companyTimezone);
  
  // Step 2: Check for duplicate punch
  const duplicateReason = await checkDuplicatePunch(companyId, employeeId, punchAtUTC);
  
  // Step 3: Store raw punch (always, even if duplicate)
  const rawPunch = await RawPunchModel.create({
    companyId,
    employeeId,
    punchAtUTC,
    source: 'biometric',
    deviceId,
    processed: duplicateReason === null,
    ignoredReason: duplicateReason,
    createdAt: new Date()
  });
  
  if (duplicateReason) {
    console.log(`[BIOMETRIC SYNC] Punch ignored: employee=${employeeId} reason="${duplicateReason}"`);
    return {
      punchId: rawPunch._id.toString(),
      employeeId,
      processed: false,
      ignored: true,
      ignoredReason: duplicateReason,
      attendanceDayUpdated: false
    };
  }
  
  // Step 4: Check if day is locked
  const isLocked = await isAttendanceDayLocked(companyId, employeeId, workDate);
  if (isLocked) {
    // Mark punch as processed but ignored due to lock
    await RawPunchModel.updateOne(
      { _id: rawPunch._id },
      { $set: { processed: true, ignoredReason: 'AttendanceDay is locked (manual override)' } }
    );
    
    return {
      punchId: rawPunch._id.toString(),
      employeeId,
      processed: true,
      ignored: true,
      ignoredReason: 'AttendanceDay is locked (manual override)',
      attendanceDayUpdated: false
    };
  }
  
  // Step 5: CRITICAL EDGE CASE - Night shift employee punches only at clock-out
  // Check if an AttendanceDay already exists for the PREVIOUS workDate with an open session
  // If so, this punch should update that day's clockOut, not create a new day
  const previousWorkDate = new Date(workDate);
  previousWorkDate.setUTCDate(previousWorkDate.getUTCDate() - 1);
  
  const previousDay = await AttendanceDayEngineModel.findOne({
    companyId,
    employeeId,
    workDate: previousWorkDate,
    clockIn: { $ne: null },
    clockOut: null,  // Open session (no clock-out yet)
    isLocked: false  // Not locked
  }).lean();
  
  if (previousDay) {
    // This punch is likely the clock-out for the previous day's night shift
    // Check if the time difference is reasonable (within max shift duration)
    const hoursSinceClockIn = (punchAtUTC.getTime() - previousDay.clockIn!.getTime()) / (1000 * 60 * 60);
    
    if (hoursSinceClockIn <= ATTENDANCE_CONSTANTS.MAX_SHIFT_HOURS) {
      // Update previous day's clock-out instead of creating new day
      const workMinutes = Math.floor((punchAtUTC.getTime() - previousDay.clockIn!.getTime()) / (1000 * 60));
      const status = computeAttendanceStatus(workMinutes);
      
      await AttendanceDayEngineModel.updateOne(
        { _id: previousDay._id },
        {
          $set: {
            clockOut: punchAtUTC,
            workMinutes,
            status,
            updatedAt: new Date()
          }
        }
      );
      
      console.log(`[BIOMETRIC SYNC] Night shift clock-out: employee=${employeeId} prevWorkDate=${formatWorkDate(previousWorkDate)} clockOut=${punchAtUTC.toISOString()}`);
      
      return {
        punchId: rawPunch._id.toString(),
        employeeId,
        processed: true,
        ignored: false,
        ignoredReason: null,
        attendanceDayUpdated: true
      };
    }
  }
  
  // Step 6: Upsert AttendanceDay for the punch's workDate
  const attendanceDay = await upsertAttendanceDayFromPunches(
    companyId,
    employeeId,
    workDate,
    companyTimezone,
    deviceId
  );
  
  return {
    punchId: rawPunch._id.toString(),
    employeeId,
    processed: true,
    ignored: false,
    ignoredReason: null,
    attendanceDayUpdated: attendanceDay !== null
  };
}

// ============================================================================
// MAIN SYNC FUNCTION
// ============================================================================

export interface BiometricPunchInput {
  employeeId: number;
  biometricId: string;     // Device user ID (for employee lookup)
  punchAtUTC: Date;        // Already in UTC
  deviceId: string;
}

export interface EmployeeLookup {
  get(biometricId: string): number | undefined;
}

/**
 * Sync biometric device logs to attendance system
 * 
 * @param companyId - Company identifier
 * @param companyTimezone - Company timezone (e.g., 'Asia/Karachi')
 * @param punches - Array of raw punch inputs from device
 * @param employeeLookup - Map to resolve biometricId -> employeeId
 * @returns Sync result with statistics
 */
export async function syncBiometricPunches(
  companyId: string,
  companyTimezone: string,
  punches: BiometricPunchInput[],
  employeeLookup: EmployeeLookup
): Promise<SyncResult> {
  const result: SyncResult = {
    success: true,
    punchesReceived: punches.length,
    punchesProcessed: 0,
    punchesIgnored: 0,
    attendanceDaysCreated: 0,
    attendanceDaysUpdated: 0,
    errors: []
  };
  
  if (punches.length === 0) {
    return result;
  }
  
  // Sort punches chronologically for proper processing order
  const sortedPunches = [...punches].sort(
    (a, b) => a.punchAtUTC.getTime() - b.punchAtUTC.getTime()
  );
  
  // Track which attendance days were touched to calculate created vs updated
  const touchedDays = new Map<string, boolean>(); // key -> existed before
  
  for (const punch of sortedPunches) {
    try {
      // Resolve employeeId from biometricId
      const employeeId = punch.employeeId || employeeLookup.get(punch.biometricId);
      if (!employeeId) {
        result.errors.push(`Unknown biometricId: ${punch.biometricId}`);
        result.punchesIgnored++;
        continue;
      }
      
      // Check if AttendanceDay existed before processing
      const workDate = deriveWorkDate(punch.punchAtUTC, companyTimezone);
      const dayKey = `${employeeId}_${formatWorkDate(workDate)}`;
      
      if (!touchedDays.has(dayKey)) {
        const existingDay = await AttendanceDayEngineModel.findOne({
          companyId,
          employeeId,
          workDate
        }).select('_id').lean();
        touchedDays.set(dayKey, existingDay !== null);
      }
      
      // Process the punch
      const processResult = await processSinglePunch(
        companyId,
        employeeId,
        punch.punchAtUTC,
        punch.deviceId,
        companyTimezone
      );
      
      if (processResult.ignored) {
        result.punchesIgnored++;
      } else {
        result.punchesProcessed++;
      }
      
      if (processResult.attendanceDayUpdated) {
        if (touchedDays.get(dayKey) === false) {
          result.attendanceDaysCreated++;
          touchedDays.set(dayKey, true); // Mark as existing now
        } else {
          result.attendanceDaysUpdated++;
        }
      }
    } catch (error: any) {
      result.errors.push(`Error processing punch: ${error.message}`);
      result.punchesIgnored++;
    }
  }
  
  result.success = result.errors.length === 0;
  
  console.log(`[BIOMETRIC SYNC] Complete: received=${result.punchesReceived} processed=${result.punchesProcessed} ignored=${result.punchesIgnored} daysCreated=${result.attendanceDaysCreated} daysUpdated=${result.attendanceDaysUpdated} errors=${result.errors.length}`);
  
  return result;
}

/**
 * Reprocess unprocessed punches for a company
 * Useful for recovery after system issues
 */
export async function reprocessUnprocessedPunches(
  companyId: string,
  companyTimezone: string,
  employeeLookup: EmployeeLookup
): Promise<SyncResult> {
  const unprocessedPunches = await RawPunchModel.find({
    companyId,
    processed: false,
    ignoredReason: null
  }).sort({ punchAtUTC: 1 }).lean();
  
  const punchInputs: BiometricPunchInput[] = unprocessedPunches.map(p => ({
    employeeId: p.employeeId,
    biometricId: '',  // Not needed since we have employeeId
    punchAtUTC: p.punchAtUTC,
    deviceId: p.deviceId || ''
  }));
  
  return syncBiometricPunches(companyId, companyTimezone, punchInputs, employeeLookup);
}
