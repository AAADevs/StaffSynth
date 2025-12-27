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
  try {
    console.log(`[DailyAttendanceJob] Finalizing attendance for company ${companyId} on ${targetDate.toISOString().split('T')[0]}`);
    
    // Get all active employees for this company
    const employees = await storage.getEmployees(companyId);
    const activeEmployees = employees.filter(emp => emp.status === 'active');
    
    // Finalize AttendanceDay for each employee
    // attendanceDayService.recomputeAttendanceDay is idempotent and ensures exactly ONE per employee per date
    for (const employee of activeEmployees) {
      try {
        await attendanceDayService.recomputeAttendanceDay(companyId, employee.id, targetDate);
      } catch (error: any) {
        console.error(
          `[DailyAttendanceJob] Failed to finalize attendance for employee ${employee.id} on ${targetDate.toISOString().split('T')[0]}:`,
          error.message
        );
        // Continue with other employees
      }
    }
    
    console.log(`[DailyAttendanceJob] Completed finalizing attendance for company ${companyId} on ${targetDate.toISOString().split('T')[0]}`);
  } catch (error: any) {
    console.error(`[DailyAttendanceJob] Error finalizing attendance for company ${companyId}:`, error);
    throw error;
  }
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
    console.log('[DailyAttendanceJob] Starting daily attendance finalization job...');
    
    // Get all unique company IDs from employees
    const allEmployees = await storage.getEmployees();
    const companyIds = new Set<string>();
    allEmployees.forEach(emp => {
      if (emp.companyId) {
        companyIds.add(emp.companyId);
      }
    });
    
    if (companyIds.size === 0) {
      console.warn('[DailyAttendanceJob] No companies found. Skipping daily attendance finalization.');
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
        console.error(`[DailyAttendanceJob] Failed to finalize attendance for company ${companyId}:`, error);
        // Continue with other companies
      }
    }
    
    console.log('[DailyAttendanceJob] Daily attendance finalization job completed');
  } catch (error: any) {
    console.error('[DailyAttendanceJob] Error in daily attendance finalization job:', error);
    throw error;
  }
}

