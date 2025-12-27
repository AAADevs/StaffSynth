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
 * This is called by the daily job scheduler
 * 
 * @param companyId Company ID
 * @param date Date to compute attendance for (typically yesterday)
 */
export async function computeDailyAttendance(
  companyId: string,
  date: Date
): Promise<void> {
  try {
    console.log(`[DailyAttendanceJob] Computing attendance for company ${companyId} on ${date.toISOString().split('T')[0]}`);
    
    // Get all active employees for this company
    const employees = await storage.getEmployees(companyId);
    const activeEmployees = employees.filter(emp => emp.status === 'active');
    
    // Compute AttendanceDay for each employee
    // attendanceDayService.recomputeAttendanceDay is idempotent and safe to call multiple times
    for (const employee of activeEmployees) {
      try {
        await attendanceDayService.recomputeAttendanceDay(companyId, employee.id, date);
      } catch (error: any) {
        console.error(
          `[DailyAttendanceJob] Failed to compute attendance for employee ${employee.id} on ${date.toISOString().split('T')[0]}:`,
          error.message
        );
        // Continue with other employees
      }
    }
    
    console.log(`[DailyAttendanceJob] Completed computing attendance for company ${companyId} on ${date.toISOString().split('T')[0]}`);
  } catch (error: any) {
    console.error(`[DailyAttendanceJob] Error computing attendance for company ${companyId}:`, error);
    throw error;
  }
}

/**
 * Run daily attendance computation for all companies
 * Typically called at end of day (e.g., 11:59 PM) to compute attendance for the day
 */
export async function runDailyAttendanceJob(): Promise<void> {
  try {
    console.log('[DailyAttendanceJob] Starting daily attendance computation job...');
    
    // Compute attendance for yesterday (end of day job runs at 11:59 PM)
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    yesterday.setHours(0, 0, 0, 0);
    
    // Get all unique company IDs from employees
    // This is a workaround - ideally we'd have a getCompanies() method
    const allEmployees = await storage.getEmployees();
    const companyIds = new Set<string>();
    allEmployees.forEach(emp => {
      if (emp.companyId) {
        companyIds.add(emp.companyId);
      }
    });
    
    if (companyIds.size === 0) {
      console.warn('[DailyAttendanceJob] No companies found. Skipping daily attendance computation.');
      return;
    }
    
    // Compute attendance for each company
    for (const companyId of companyIds) {
      try {
        await computeDailyAttendance(companyId, yesterday);
      } catch (error: any) {
        console.error(`[DailyAttendanceJob] Failed to compute attendance for company ${companyId}:`, error);
        // Continue with other companies
      }
    }
    
    console.log('[DailyAttendanceJob] Daily attendance computation job completed');
  } catch (error: any) {
    console.error('[DailyAttendanceJob] Error in daily attendance job:', error);
    throw error;
  }
}

