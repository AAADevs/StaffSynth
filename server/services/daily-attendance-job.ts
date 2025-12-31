/**
 * Daily Attendance Computation Job
 * 
 * Computes attendance for all companies at end of day
 * This job runs daily and computes AttendanceDay records for the previous day
 * 
 * CRITICAL: This is the ONLY place where absent computation should happen
 * GET requests must NEVER compute absents - they read from AttendanceDay
 */

import { storage } from '../storage';
import { attendanceDayService } from './attendance-day-service';

/**
 * Compute daily attendance for a specific company and date
 * @deprecated Use finalizeAttendanceForCompany instead
 * This function is kept for backward compatibility but delegates to finalizeAttendanceForCompany
 * 
 * @param companyId Company ID
 * @param date Date to compute attendance for
 */
export async function computeDailyAttendance(
  companyId: string,
  date: Date
): Promise<void> {
  // Delegate to finalizeAttendanceForCompany
  return finalizeAttendanceForCompany(companyId, date);
}

// STEP 2: Restore Daily Finalization - Prevent duplicate execution
const finalizationLocks = new Map<string, Promise<void>>(); // key: `${companyId}:${date}`

/**
 * Run daily attendance finalization for a specific company and date
 * 
 * CRITICAL: This is the ONLY place where AttendanceDay records are created
 * Do NOT create AttendanceDay records during real-time attendance record creation/updates
 * 
 * Logic:
 * - If attendance record exists → Present / Half Day
 * - If approved leave exists → Leave
 * - Else → Absent
 * 
 * Ensures exactly ONE AttendanceDay per employee per date
 */
export async function finalizeAttendanceForCompany(
  companyId: string,
  targetDate: Date
): Promise<void> {
  const lockKey = `${companyId}:${targetDate.toISOString().split('T')[0]}`;
  
  // STEP 2: Prevent duplicate execution - if already running, wait for it
  if (finalizationLocks.has(lockKey)) {
    await finalizationLocks.get(lockKey);
    return; // Already finalized or in progress
  }
  
  // Create lock promise
  const lockPromise = (async () => {
    try {
      // STEP 5: Stop log flooding - log once per company per day
      const { devLog, devError } = await import('../utils/dev-log');
      devLog(`[DailyAttendanceJob] Finalizing attendance for company ${companyId} on ${targetDate.toISOString().split('T')[0]}`);
      
      // Get all active employees for this company
      const employees = await storage.getEmployees(companyId);
      const activeEmployees = employees.filter(emp => emp.status === 'active');
      
      let successCount = 0;
      let errorCount = 0;
      
      // Finalize AttendanceDay for each employee
      // attendanceDayService.recomputeAttendanceDay is idempotent and ensures exactly ONE per employee per date
      for (const employee of activeEmployees) {
        try {
          await attendanceDayService.recomputeAttendanceDay(companyId, employee.id, targetDate);
          successCount++;
        } catch (error: any) {
          errorCount++;
          // STEP 5: Stop log flooding - only log errors, not per-employee
          if (errorCount <= 3) { // Log first 3 errors only
            devError(`[DailyAttendanceJob] Failed to finalize employee ${employee.id}: ${error.message}`);
          }
          // Continue with other employees
        }
      }
      
      // STEP 5: Stop log flooding - log summary only
      devLog(`[DailyAttendanceJob] Completed: ${successCount} employees finalized, ${errorCount} errors for company ${companyId} on ${targetDate.toISOString().split('T')[0]}`);
    } catch (error: any) {
      const { devError } = await import('../utils/dev-log');
      devError(`[DailyAttendanceJob] Error finalizing attendance for company ${companyId}:`, error);
      throw error;
    } finally {
      // Remove lock after completion
      finalizationLocks.delete(lockKey);
    }
  })();
  
  finalizationLocks.set(lockKey, lockPromise);
  await lockPromise;
}

/**
 * Run daily attendance finalization for all companies
 * Called at 11:59 PM company timezone to finalize attendance for the day
 * 
 * CRITICAL: This is the ONLY place where AttendanceDay records are created automatically
 * Do NOT create AttendanceDay records during real-time attendance record creation/updates
 */
export async function runDailyAttendanceJob(): Promise<void> {
  try {
    // STEP 5: Stop log flooding - log once only
    const { devLog, devWarn, devError } = await import('../utils/dev-log');
    devLog('[DailyAttendanceJob] Starting daily attendance finalization job...');
    
    // Get all unique company IDs from employees
    const allEmployees = await storage.getEmployees();
    const companyIds = new Set<string>();
    allEmployees.forEach(emp => {
      if (emp.companyId) {
        companyIds.add(emp.companyId);
      }
    });
    
    if (companyIds.size === 0) {
      devWarn('[DailyAttendanceJob] No companies found. Skipping daily attendance finalization.');
      return;
    }
    
    // Finalize attendance for each company (for today in each company's timezone)
    for (const companyId of companyIds) {
      try {
        // Get today's date in company timezone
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
        
        // Finalize attendance for today (job runs at 11:59 PM, so finalize today)
        await finalizeAttendanceForCompany(companyId, todayWorkDate);
      } catch (error: any) {
        devError(`[DailyAttendanceJob] Failed to finalize attendance for company ${companyId}:`, error);
        // Continue with other companies
      }
    }
    
    devLog('[DailyAttendanceJob] Daily attendance finalization job completed');
  } catch (error: any) {
    const { devError } = await import('../utils/dev-log');
    devError('[DailyAttendanceJob] Error in daily attendance finalization job:', error);
    throw error;
  }
}
