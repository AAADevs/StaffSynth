/**
 * Auto-Absent Cron Service
 * 
 * Handles automatic detection and marking of absent employees.
 * 
 * CRITICAL RULES:
 * 1. Absent = No valid punch within 17 hours of expected shift start
 * 2. Only run at end of business day (company timezone)
 * 3. NEVER mark locked days as absent
 * 4. NEVER override existing attendance records
 * 5. Paid leave overrides absent (if approved leave exists)
 * 
 * @module services/auto-absent-cron
 */

import { toZonedTime, fromZonedTime } from 'date-fns-tz';
import {
  IAttendanceDayDocument,
  ATTENDANCE_CONSTANTS,
} from '../models/attendance-engine';
import { storage } from "../storage";
import { notificationService } from "./notifications/notification.service";
import { persistComputedAttendance } from './attendance-writer';
import { getAttendanceView } from '../repositories/attendance-view';
import { RawAttendanceLogModel } from '../storage';
import { withTransaction } from '../lib/with-transaction';
import { getDateKey } from '../utils/date-key';

// ============================================================================
// TYPES
// ============================================================================

export interface AutoAbsentResult {
  companyId: string;
  workDate: Date;
  employeesChecked: number;
  employeesMarkedAbsent: number;
  employeesSkipped: number;
  employeesWithLeave: number;
  errors: string[];
}

export interface EmployeeShiftInfo {
  employeeId: number;
  shiftStartTime: string;  // "HH:MM" format
  shiftEndTime: string;    // "HH:MM" format
  isWorkingDay: boolean;
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Check if employee has any valid punch for a workDate
 */
async function hasValidPunchForDate(
  companyId: string,
  employeeId: number,
  workDate: Date,
  companyTimezone: string
): Promise<boolean> {
  // Calculate UTC time range for this workDate in company timezone
  const dayStartCompanyTime = new Date(workDate);
  const dayStartUTC = fromZonedTime(dayStartCompanyTime, companyTimezone);
  
  const dayEndCompanyTime = new Date(workDate);
  dayEndCompanyTime.setUTCHours(23, 59, 59, 999);
  const dayEndUTC = fromZonedTime(dayEndCompanyTime, companyTimezone);
  
  const punch = await RawAttendanceLogModel.findOne({
    companyId,
    employeeId,
    punchTimeUTC: { $gte: dayStartUTC, $lte: dayEndUTC },
    isValid: true
  }).select('_id').lean();
  
  return punch !== null;
}

/**
 * Check if employee has an open session (clock-in but no clock-out)
 * This indicates they may still be working - don't mark as absent
 */
async function hasOpenSession(
  companyId: string,
  employeeId: number,
  workDate: Date
): Promise<boolean> {
  const attendanceDay = await getAttendanceView({
    op: 'findOne',
    filters: {
      companyId,
      employeeId,
      workDate,
      clockIn: { $ne: null },
      clockOut: null,
    },
    select: '_id',
  }) as any;
  
  return attendanceDay !== null;
}

/**
 * Check if employee is on approved leave for a date
 * This should integrate with your leave management system
 */
async function isOnApprovedLeave(
  companyId: string,
  employeeId: number,
  workDate: Date,
  leaveChecker?: (companyId: string, employeeId: number, date: Date) => Promise<boolean>
): Promise<boolean> {
  // If a leave checker function is provided, use it
  if (leaveChecker) {
    return leaveChecker(companyId, employeeId, workDate);
  }
  
  // Default: Check if there's already a paid_leave record
  const existingLeave = await getAttendanceView({
    op: 'findOne',
    filters: {
      companyId,
      employeeId,
      workDate,
      status: 'paid_leave'
    },
    select: '_id',
  }) as any;
  
  return existingLeave !== null;
}

/**
 * Check if AttendanceDay already exists for employee/date
 */
async function attendanceDayExists(
  companyId: string,
  employeeId: number,
  workDate: Date
): Promise<boolean> {
  const existing = await getAttendanceView({
    op: 'findOne',
    filters: {
      companyId,
      employeeId,
      workDate
    },
    select: '_id',
  }) as any;
  
  return existing !== null;
}

/**
 * Calculate the absent detection cutoff time
 * Rule: If no valid punch within 17 hours of shift start, mark as absent
 * 
 * @param workDate - The work date to check
 * @param shiftStartTime - Shift start time in "HH:MM" format
 * @param companyTimezone - Company timezone
 * @returns The cutoff time (17 hours after shift start)
 */
function calculateAbsentCutoff(
  workDate: Date,
  shiftStartTime: string,
  companyTimezone: string
): Date {
  // Parse shift start time
  const [shiftHour, shiftMinute] = shiftStartTime.split(':').map(Number);
  
  // Create shift start datetime in company timezone
  const shiftStartCompanyTime = new Date(workDate);
  shiftStartCompanyTime.setUTCHours(shiftHour, shiftMinute, 0, 0);
  
  // Convert to UTC
  const shiftStartUTC = fromZonedTime(shiftStartCompanyTime, companyTimezone);
  
  // Add 17 hours for cutoff
  const cutoffUTC = new Date(shiftStartUTC.getTime() + ATTENDANCE_CONSTANTS.AUTO_ABSENT_MINUTES * 60 * 1000);
  
  return cutoffUTC;
}

// ============================================================================
// MAIN AUTO-ABSENT FUNCTION
// ============================================================================

/**
 * Process auto-absent detection for a company
 * 
 * This function:
 * 1. Gets all active employees
 * 2. For each employee working on the given date:
 *    - Skip if AttendanceDay already exists
 *    - Skip if locked
 *    - Skip if on approved leave
 *    - Skip if has valid punch
 *    - Check if current time > cutoff (17 hours after shift start)
 *    - If cutoff passed, create absent AttendanceDay
 * 
 * @param companyId - Company identifier
 * @param workDate - The date to process
 * @param companyTimezone - Company timezone
 * @param employeeShifts - Array of employee shift information
 * @param options - Additional options
 */
export async function processAutoAbsent(
  companyId: string,
  workDate: Date,
  companyTimezone: string,
  employeeShifts: EmployeeShiftInfo[],
  options?: {
    leaveChecker?: (companyId: string, employeeId: number, date: Date) => Promise<boolean>;
    dryRun?: boolean;  // If true, don't actually create records
  }
): Promise<AutoAbsentResult> {
  const result: AutoAbsentResult = {
    companyId,
    workDate,
    employeesChecked: 0,
    employeesMarkedAbsent: 0,
    employeesSkipped: 0,
    employeesWithLeave: 0,
    errors: []
  };
  
  const now = new Date();
  const dryRun = options?.dryRun ?? false;
  
  for (const shift of employeeShifts) {
    result.employeesChecked++;
    
    try {
      // Skip non-working days
      if (!shift.isWorkingDay) {
        result.employeesSkipped++;
        continue;
      }
      
      // Skip if AttendanceDay already exists
      if (await attendanceDayExists(companyId, shift.employeeId, workDate)) {
        result.employeesSkipped++;
        continue;
      }
      
      // Check if on approved leave
      const onLeave = await isOnApprovedLeave(
        companyId,
        shift.employeeId,
        workDate,
        options?.leaveChecker
      );
      
      if (onLeave) {
        result.employeesWithLeave++;
        result.employeesSkipped++;
        continue;
      }
      
      // Check if has valid punch
      const hasPunch = await hasValidPunchForDate(
        companyId,
        shift.employeeId,
        workDate,
        companyTimezone
      );
      
      if (hasPunch) {
        // Has punch but no AttendanceDay - this shouldn't happen
        // The biometric sync should have created it
        // Log warning but don't mark absent
        console.warn(
          `[AUTO-ABSENT] Employee ${shift.employeeId} has punches but no AttendanceDay for ${getDateKey(workDate)}`
        );
        result.employeesSkipped++;
        continue;
      }
      
      // Calculate absent cutoff
      const cutoff = calculateAbsentCutoff(workDate, shift.shiftStartTime, companyTimezone);
      
      // Check if we're past the cutoff
      if (now < cutoff) {
        // Not yet past cutoff - employee might still clock in
        result.employeesSkipped++;
        continue;
      }
      
      // Past cutoff with no punch - mark as absent
      if (!dryRun) {
        await withTransaction(async (session) => {
          await persistComputedAttendance({
            companyId,
            employeeId: shift.employeeId,
            workDate,
            state: 'NONE',
            clockIn: null,
            clockOut: null,
            workMinutes: 0,
            status: 'absent',
            source: 'system',
            deviceId: null,
            flags: {},
            lastPunchAt: null,
            isLocked: false,
            createdAt: new Date(),
            updatedAt: new Date(),
          } as any, session);
        });

        try {
          const employee = await storage.getEmployee(shift.employeeId, companyId).catch(() => null);
          const displayName = employee
            ? `${employee.firstName || ""} ${employee.lastName || ""}`.trim() || `Employee ${shift.employeeId}`
            : `Employee ${shift.employeeId}`;
          const shiftEndLocal = new Date(workDate);
          const [endHour, endMinute] = shift.shiftEndTime.split(":").map(Number);
          shiftEndLocal.setUTCHours(endHour, endMinute, 0, 0);
          const shiftEndUTC = fromZonedTime(shiftEndLocal, companyTimezone);
          const shiftEndDisplay = new Intl.DateTimeFormat("en-US", {
            timeZone: companyTimezone,
            month: "short",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          }).format(shiftEndUTC);

          const { formatMissedPunchMessage } = await import("./integrations/whatsapp.service");
          const message = formatMissedPunchMessage({
            name: displayName,
            shiftEnd: shiftEndDisplay,
          });

          await notificationService.sendWhatsApp({
            companyId,
            eventType: "missed",
            text: message,
            payload: {
              employeeId: shift.employeeId,
              workDate: getDateKey(workDate),
              shiftEnd: shiftEndDisplay,
            },
          });
        } catch (err) {
          console.error("[WhatsApp] auto-absent missed punch send failed", err);
        }
      }
      
      console.log(
        `[AUTO-ABSENT] ${dryRun ? '(DRY RUN) ' : ''}Marked absent: ` +
        `employee=${shift.employeeId} workDate=${getDateKey(workDate)}`
      );
      
      result.employeesMarkedAbsent++;
      
    } catch (error: any) {
      // Handle duplicate key error gracefully
      if (error.code === 11000) {
        // AttendanceDay was created by another process - skip
        result.employeesSkipped++;
        continue;
      }
      
      result.errors.push(`Employee ${shift.employeeId}: ${error.message}`);
    }
  }
  
  console.log(
    `[AUTO-ABSENT] Complete: ` +
    `workDate=${getDateKey(workDate)} ` +
    `checked=${result.employeesChecked} ` +
    `absent=${result.employeesMarkedAbsent} ` +
    `skipped=${result.employeesSkipped} ` +
    `onLeave=${result.employeesWithLeave} ` +
    `errors=${result.errors.length}`
  );
  
  return result;
}

// ============================================================================
// OPEN SESSION CLOSER
// ============================================================================

/**
 * Close open sessions that have exceeded maximum shift duration
 * 
 * This handles cases where:
 * - Employee clocked in but forgot to clock out
 * - Device failed to record clock-out
 * 
 * Rule: If session open for > 17 hours, auto-close and mark status accordingly
 */
export async function closeExpiredOpenSessions(
  companyId: string,
  companyTimezone: string
): Promise<{ closed: number; errors: string[] }> {
  const result = { closed: 0, errors: [] as string[] };
  
  const now = new Date();
  const maxSessionMs = ATTENDANCE_CONSTANTS.AUTO_ABSENT_MINUTES * 60 * 1000;
  const cutoffTime = new Date(now.getTime() - maxSessionMs);
  
  // Find open sessions older than cutoff
  const expiredSessions = await getAttendanceView({
    op: 'find',
    filters: {
      companyId,
      clockIn: { $ne: null, $lte: cutoffTime },
      clockOut: null,
      isLocked: false,
    },
  }) as any[];
  
  for (const session of expiredSessions) {
    try {
      // Calculate work minutes from clock-in to now (capped at max)
      let workMinutes = Math.floor((now.getTime() - session.clockIn!.getTime()) / (1000 * 60));
      if (workMinutes > ATTENDANCE_CONSTANTS.MAX_SHIFT_MINUTES) {
        workMinutes = ATTENDANCE_CONSTANTS.MAX_SHIFT_MINUTES;
      }
      
      // Determine status
      const status = workMinutes >= ATTENDANCE_CONSTANTS.PRESENT_MIN_MINUTES
        ? 'present'
        : workMinutes >= ATTENDANCE_CONSTANTS.HALFDAY_MIN_MINUTES
          ? 'halfday'
          : 'absent';
      
      // Close the session
      await withTransaction(async (txSession) => {
        await persistComputedAttendance({
          ...session,
          companyId: session.companyId,
          employeeId: session.employeeId,
          workDate: session.workDate,
          clockOut: now,
          workMinutes,
          status,
          updatedAt: new Date(),
        } as any, txSession);
      });
      
      console.log(
        `[AUTO-CLOSE] Closed expired session: ` +
        `employee=${session.employeeId} ` +
        `workDate=${session.workDate} ` +
        `workMinutes=${workMinutes} ` +
        `status=${status}`
      );
      
      result.closed++;
      
    } catch (error: any) {
      result.errors.push(`Session ${session._id}: ${error.message}`);
    }
  }
  
  return result;
}

// ============================================================================
// CRON JOB WRAPPER
// ============================================================================

export interface CronJobConfig {
  companyId: string;
  companyTimezone: string;
  defaultShiftStart: string;  // Default "09:00"
  defaultShiftEnd: string;    // Default "18:00"
  getActiveEmployees: () => Promise<number[]>;
  getEmployeeShift: (employeeId: number) => Promise<{ startTime: string; endTime: string } | null>;
  isWorkingDay: (employeeId: number, date: Date) => Promise<boolean>;
  leaveChecker?: (companyId: string, employeeId: number, date: Date) => Promise<boolean>;
}

/**
 * Run the complete auto-absent cron job
 * 
 * This should be scheduled to run at end of business day
 * (e.g., 23:59 company timezone)
 */
export async function runAutoAbsentCronJob(config: CronJobConfig): Promise<AutoAbsentResult> {
  const { companyId, companyTimezone, defaultShiftStart, defaultShiftEnd } = config;
  
  // Get today's date in company timezone
  const nowUTC = new Date();
  const nowCompany = toZonedTime(nowUTC, companyTimezone);
  const workDate = new Date(Date.UTC(
    nowCompany.getFullYear(),
    nowCompany.getMonth(),
    nowCompany.getDate(),
    0, 0, 0, 0
  ));
  
  // First, close any expired open sessions
  const closeResult = await closeExpiredOpenSessions(companyId, companyTimezone);
  if (closeResult.closed > 0) {
    console.log(`[CRON] Closed ${closeResult.closed} expired sessions`);
  }
  
  // Get active employees
  const employeeIds = await config.getActiveEmployees();
  
  // Build employee shift info
  const employeeShifts: EmployeeShiftInfo[] = await Promise.all(
    employeeIds.map(async (employeeId) => {
      const shift = await config.getEmployeeShift(employeeId);
      const isWorking = await config.isWorkingDay(employeeId, workDate);
      
      return {
        employeeId,
        shiftStartTime: shift?.startTime || defaultShiftStart,
        shiftEndTime: shift?.endTime || defaultShiftEnd,
        isWorkingDay: isWorking
      };
    })
  );
  
  // Run auto-absent processing
  return processAutoAbsent(
    companyId,
    workDate,
    companyTimezone,
    employeeShifts,
    { leaveChecker: config.leaveChecker }
  );
}

// ============================================================================
// BACKFILL FUNCTION
// ============================================================================

/**
 * Backfill absent records for past dates
 * 
 * Useful when:
 * - System was down and missed running cron jobs
 * - Migrating from another system
 * 
 * @param companyId - Company identifier
 * @param startDate - Start date (inclusive)
 * @param endDate - End date (inclusive)
 * @param companyTimezone - Company timezone
 * @param employeeShifts - Employee shift configurations
 */
export async function backfillAbsentRecords(
  companyId: string,
  startDate: Date,
  endDate: Date,
  companyTimezone: string,
  employeeShifts: EmployeeShiftInfo[],
  options?: {
    leaveChecker?: (companyId: string, employeeId: number, date: Date) => Promise<boolean>;
    dryRun?: boolean;
  }
): Promise<{ totalProcessed: number; totalAbsent: number; byDate: Map<string, AutoAbsentResult> }> {
  const results = {
    totalProcessed: 0,
    totalAbsent: 0,
    byDate: new Map<string, AutoAbsentResult>()
  };
  
  const currentDate = new Date(startDate);
  
  while (currentDate <= endDate) {
    const workDate = new Date(Date.UTC(
      currentDate.getUTCFullYear(),
      currentDate.getUTCMonth(),
      currentDate.getUTCDate(),
      0, 0, 0, 0
    ));
    
    const dateStr = getDateKey(workDate);
    
    const result = await processAutoAbsent(
      companyId,
      workDate,
      companyTimezone,
      employeeShifts,
      options
    );
    
    results.byDate.set(dateStr, result);
    results.totalProcessed += result.employeesChecked;
    results.totalAbsent += result.employeesMarkedAbsent;
    
    // Move to next day
    currentDate.setUTCDate(currentDate.getUTCDate() + 1);
  }
  
  console.log(
    `[BACKFILL] Complete: ` +
    `processed=${results.totalProcessed} ` +
    `absent=${results.totalAbsent} ` +
    `days=${results.byDate.size}`
  );
  
  return results;
}
