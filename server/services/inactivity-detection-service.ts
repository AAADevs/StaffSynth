/**
 * Inactivity Detection Service
 * NOTE: This service no longer creates absent records.
 * Absence is derived at query-time. Never persist absent rows.
 * This service is kept for backward compatibility but does not create attendance records.
 */

import { storage } from '../storage';
import { policyResolverService } from './policy-resolver-service';
import { leaveService } from './leave-service';
import { addDays, startOfDay, isSameDay } from 'date-fns';

export interface InactivityCheckResult {
  checked: number;
  marked: number;
  errors: string[];
}

/**
 * Get the next working day after a given date
 * @param fromDate Starting date
 * @param companyId Company ID for policy resolution
 * @param maxDays Maximum days to look ahead (default: 30)
 * @returns Next working day or null if not found
 */
async function getNextWorkingDay(
  fromDate: Date,
  companyId: string,
  maxDays: number = 30
): Promise<Date | null> {
  let currentDate = startOfDay(addDays(fromDate, 1)); // Start from next day
  
  for (let i = 0; i < maxDays; i++) {
    const isWorkingDay = await policyResolverService.isWorkingDay(companyId, currentDate);
    
    if (isWorkingDay) {
      return currentDate;
    }
    
    currentDate = addDays(currentDate, 1);
  }
  
  return null; // No working day found in reasonable timeframe
}

class InactivityDetectionService {
  /**
   * Get inactivity threshold in hours (configurable per company, default 24)
   */
  private async getInactivityThreshold(companyId?: string): Promise<number> {
    if (companyId) {
      try {
        const companySettings = await storage.getCompanySettings(companyId);
        if (companySettings && (companySettings as any).inactivityThresholdHours) {
          return (companySettings as any).inactivityThresholdHours;
        }
      } catch (e) {
        // Ignore errors, use default
      }
    }
    return 24; // Default 24 hours
  }

  /**
   * Check and mark inactive employees as absent
   * @param companyId Optional company ID to limit check to specific company
   */
  async checkAndMarkInactiveEmployees(companyId?: string): Promise<InactivityCheckResult> {
    const result: InactivityCheckResult = {
      checked: 0,
      marked: 0,
      errors: [],
    };

    try {
      // Get inactivity threshold (configurable per company)
      const inactivityThresholdHours = await this.getInactivityThreshold(companyId);
      const inactivityThresholdMs = inactivityThresholdHours * 60 * 60 * 1000;
      
      console.log(`[Inactivity] Starting check for company ${companyId || 'all'}, threshold: ${inactivityThresholdHours} hours`);
      
      // Get all employees (optionally filtered by company)
      const allEmployees = await storage.getEmployees(companyId);
      
      const now = new Date();
      const thresholdTime = new Date(now.getTime() - inactivityThresholdMs);
      
      console.log(`[Inactivity] Checking ${allEmployees.length} employees, threshold time: ${thresholdTime.toISOString()}`);

      for (const employee of allEmployees) {
        try {
          result.checked++;
          
          // Get employee's last clock-out - use getAllAttendanceRecords with companyId filter
          const employeeCompanyId = employee.companyId || companyId;
          if (!employeeCompanyId) {
            result.errors.push(`Employee ${employee.id}: Missing companyId`);
            continue;
          }
          
          const allRecords = await storage.getAllAttendanceRecords(employeeCompanyId);
          const employeeRecords = allRecords.filter(rec => rec.employeeId === employee.id);
          
          // Find the most recent clock-out
          let lastClockOut: Date | null = null;
          for (const record of employeeRecords) {
            if (record.clockOut) {
              const clockOut = new Date(record.clockOut);
              if (!lastClockOut || clockOut > lastClockOut) {
                lastClockOut = clockOut;
              }
            }
          }
          
          // If no clock-out found or last clock-out is more than threshold hours ago
          if (!lastClockOut || lastClockOut < thresholdTime) {
            const hoursSinceLastActivity = lastClockOut 
              ? (now.getTime() - lastClockOut.getTime()) / (1000 * 60 * 60)
              : null;
            
            console.log(`[Inactivity] Employee ${employee.id} (${employee.firstName} ${employee.lastName}): ` +
              `lastClockOut=${lastClockOut?.toISOString() || 'never'}, ` +
              `hoursSinceActivity=${hoursSinceLastActivity?.toFixed(2) || 'N/A'}, ` +
              `threshold=${inactivityThresholdHours}h`);
            
            // Calculate next working day
            // If no lastClockOut, use thresholdTime (when inactivity period started)
            const referenceDate = lastClockOut || thresholdTime;
            const nextWorkingDay = await getNextWorkingDay(
              referenceDate,
              employeeCompanyId
            );
            
            if (!nextWorkingDay) {
              // No working day found in reasonable timeframe (e.g., next 30 days)
              continue;
            }
            
            // Check if next working day is:
            // 1. A day-off (shouldn't happen, but double-check)
            const isDayOff = await policyResolverService.isDayOff(
              employeeCompanyId,
              nextWorkingDay
            );
            if (isDayOff) {
              continue;
            }
            
            // 2. Employee is on leave
            // DEFENSIVE: Guard against missing storage method - if check fails, treat as NOT on leave (fail-safe)
            let isOnLeave = false;
            try {
              isOnLeave = await leaveService.isEmployeeOnLeave(
                employee.id,
                nextWorkingDay,
                employeeCompanyId
              );
            } catch (error: any) {
              // Storage method doesn't exist or check failed - treat as NOT on leave to allow inactivity detection
              console.warn(`[Inactivity] Leave check failed for employee ${employee.id}: ${error.message}. Treating as NOT on leave.`);
              isOnLeave = false;
            }
            if (isOnLeave) {
              continue;
            }
            
            // 3. Company holiday - skip marking absent if it's a company holiday
            // Use company timezone for date evaluation (handled by storage.isCompanyHoliday)
            let isHoliday = false;
            try {
              isHoliday = await storage.isCompanyHoliday(employeeCompanyId, nextWorkingDay);
            } catch (error: any) {
              // If holiday check fails, log warning but continue (fail-safe)
              console.warn(`[Inactivity] Holiday check failed for company ${employeeCompanyId} on ${nextWorkingDay.toISOString().split('T')[0]}: ${error.message}. Treating as NOT a holiday.`);
              isHoliday = false;
            }
            if (isHoliday) {
              console.log(`[Inactivity] Skipping absence for employee ${employee.id} - ${nextWorkingDay.toISOString().split('T')[0]} is a company holiday`);
              continue;
            }
            
            // 4. FIXED: Check for existing attendance record by workDate (idempotency)
            // Use workDate instead of clockIn date for accurate day comparison
            // Derive workDate for nextWorkingDay using company timezone
            const { toZonedTime } = await import('date-fns-tz');
            const companySettings = await storage.getCompanySettings(employeeCompanyId);
            const companyTimezone = companySettings?.timezone || 'UTC';
            
            // Convert nextWorkingDay to company timezone to derive workDate
            const zonedNextWorkingDay = toZonedTime(nextWorkingDay, companyTimezone);
            const workDateForNextWorkingDay = new Date(Date.UTC(
              zonedNextWorkingDay.getFullYear(),
              zonedNextWorkingDay.getMonth(),
              zonedNextWorkingDay.getDate(),
              0, 0, 0, 0
            ));
            
            // Check if record already exists for this workDate (idempotency check)
            const existingRecord = await storage.findAttendanceByWorkDate(employee.id, employeeCompanyId, workDateForNextWorkingDay);
            if (existingRecord) {
              // Record already exists for this workDate - skip (idempotent)
              // This prevents duplicate absent records if job runs multiple times
              console.log(`[Inactivity] Employee ${employee.id} already has attendance record for workDate ${workDateForNextWorkingDay.toISOString().split('T')[0]} (record ID: ${existingRecord.id}), skipping auto-absent (idempotent)`);
              continue;
            }
            
            // TODO: Attendance mutation temporarily disabled for stabilization
            // REMOVED: Absent record creation
            // Absence is derived at query-time. Never persist absent rows.
            // Employees without attendance records for a workDate are considered absent when queried.
            // No attendance record is created for absent employees - absence is calculated in stats/reports.
            console.log(`[Inactivity] Employee ${employee.id} has been inactive but no absent record created (absence is derived, not persisted)`);
            console.log(`[Inactivity] [STABILIZATION] Would have marked employee ${employee.id} as absent for workDate ${workDateForNextWorkingDay.toISOString().split('T')[0]}, but attendance mutations are disabled`);
            // Note: result.marked is intentionally not incremented as we're no longer creating records
          }
        } catch (employeeError: any) {
          result.errors.push(`Employee ${employee.id}: ${employeeError.message}`);
        }
      }
    } catch (error: any) {
      result.errors.push(`Inactivity check failed: ${error.message}`);
    }

    return result;
  }
}

export const inactivityDetectionService = new InactivityDetectionService();
