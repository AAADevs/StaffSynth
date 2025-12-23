/**
 * Inactivity Detection Service
 * Checks for employees with no activity for 24+ hours and marks them absent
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
            
            // 4. Already has attendance record for that day
            // CRITICAL: Check for manual entries - if manual entry exists, skip auto-absent
            const existingRecordsForDay = employeeRecords.filter(record => {
              const recordDate = new Date(record.clockIn);
              return isSameDay(recordDate, nextWorkingDay);
            });
            
            if (existingRecordsForDay.length > 0) {
              // Check if it's a manual entry - if so, never overwrite
              const { isManualEntry } = await import('../constants/attendance-constants');
              const hasManualEntry = existingRecordsForDay.some(record => {
                // Handle null biometricStatus by converting to undefined
                const recordForCheck = {
                  ...record,
                  biometricStatus: record.biometricStatus ?? undefined,
                  source: (record as any).source
                };
                return isManualEntry(recordForCheck);
              });
              
              if (hasManualEntry) {
                console.log(`[Inactivity] Employee ${employee.id} has manual entry for ${nextWorkingDay.toISOString().split('T')[0]}, skipping auto-absent`);
                continue;
              }
              // If biometric record exists, also skip (employee already has attendance)
              continue;
            }
            
            // All checks passed - create absent record
            try {
              const { AttendanceSource } = await import('../constants/attendance-constants');
              
              // Create absent record for next working day
              // Mark as system-generated to distinguish from manual entries
              const absentRecord = {
                employeeId: employee.id,
                companyId: employeeCompanyId,
                clockIn: startOfDay(nextWorkingDay),
                clockOut: null,
                biometricStatus: 'manual' as const, // Keep for backward compatibility
                source: AttendanceSource.SYSTEM, // Explicit system source (not const assertion on enum)
                attendanceStatus: 'absent' as const,
                notes: 'Auto-marked absent: No activity detected for 24+ hours',
              };
              
              // System-generated records don't need user validation, but we need to ensure it's valid
              // Skip validation for system records - they're created by system rules
              
              // System-generated absent records are always valid (created by system rule)
              // No need for user validation - this is an automated process
              const record = await storage.createAttendanceRecord(
                absentRecord as any,
                { skipValidation: false } // Storage layer will validate source
              );
              
              // Initialize state machine state for auto-absent
              // Map record to expected type for initializeState
              const { attendanceStateMachineService, TransitionReason } = await import('./attendance-state-machine-service');
              const recordForStateMachine = record as any;
              await attendanceStateMachineService.initializeState(
                recordForStateMachine,
                TransitionReason.AUTO_ABSENT,
                { id: "system", role: "system" },
                { inactivity: true, lastClockOut: lastClockOut }
              );
              
              // Emit event for real-time sync
              const { attendanceEventsService } = await import('./attendance-events-service');
              attendanceEventsService.emitCreated(record.id, employeeCompanyId);
              
              result.marked++;
              console.log(`[Inactivity] Marked employee ${employee.id} as absent for ${nextWorkingDay.toISOString().split('T')[0]}`);
            } catch (createError: any) {
              result.errors.push(`Employee ${employee.id}: Failed to create absent record - ${createError.message}`);
            }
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
