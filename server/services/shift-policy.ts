/**
 * Shift Policy Engine
 * Provides shift policy rules and validation
 * - Detects overnight shifts
 * - Identifies exempt employees
 * - Provides shift rules (fixedStartTime, lateThresholdHours, overnightAllowed)
 * - Validates attendance records don't split incorrectly
 * 
 * Rules:
 * - Exempt employees bypass late checks
 * - Overnight shifts must not split attendance incorrectly
 * - No database writes (read-only service)
 */

import { storage } from '../storage';
import type { Shift, Employee } from '@shared/schema';
import { toZonedTime } from 'date-fns-tz';

export interface ShiftPolicyRules {
  fixedStartTime?: Date; // Optional fixed start time for the shift
  lateThresholdHours: number; // Hours threshold for late arrival (default: 0.5)
  overnightAllowed: boolean; // Whether overnight shifts are allowed for this shift/employee
  isExempt: boolean; // Whether employee is exempt from late checks
}

export interface OvernightShiftDetection {
  isOvernight: boolean; // Whether this is an overnight shift
  clockInDate: Date; // Clock-in date
  clockOutDate: Date; // Clock-out date (may be next day)
  durationHours: number; // Total duration in hours
  crossesMidnight: boolean; // Whether shift crosses midnight
}

class ShiftPolicyService {
  /**
   * Detect if a shift is overnight (clockOut < clockIn means next day)
   * @param clockIn Clock-in timestamp
   * @param clockOut Clock-out timestamp (optional)
   * @param companyId Company ID for timezone resolution
   * @returns Overnight shift detection result
   */
  async detectOvernightShift(
    clockIn: Date,
    clockOut: Date | null,
    companyId: string
  ): Promise<OvernightShiftDetection> {
    // Get company timezone
    const settings = await storage.getCompanySettings(companyId);
    const timezone = settings?.timezone || 'UTC';
    
    // Convert to company timezone
    const zonedClockIn = toZonedTime(clockIn, timezone);
    const zonedClockOut = clockOut ? toZonedTime(clockOut, timezone) : null;
    
    // Extract dates (without time)
    const clockInDate = new Date(zonedClockIn);
    clockInDate.setHours(0, 0, 0, 0);
    
    let clockOutDate: Date;
    let crossesMidnight = false;
    let durationHours = 0;
    
    if (zonedClockOut) {
      clockOutDate = new Date(zonedClockOut);
      clockOutDate.setHours(0, 0, 0, 0);
      
      // Check if clock-out is on a different calendar date
      const clockInDay = clockInDate.getTime();
      const clockOutDay = clockOutDate.getTime();
      crossesMidnight = clockOutDay > clockInDay;
      
      // Calculate duration
      const diffMs = zonedClockOut.getTime() - zonedClockIn.getTime();
      durationHours = diffMs / (1000 * 60 * 60);
      
      // If clockOut appears to be before clockIn (negative duration), it's likely next day
      // This handles cases where clockOut < clockIn in raw timestamps
      if (diffMs < 0) {
        // Clock-out is on next day: add 24 hours
        durationHours = (diffMs + (24 * 60 * 60 * 1000)) / (1000 * 60 * 60);
        crossesMidnight = true;
      }
    } else {
      // No clock-out yet, use clock-in date
      clockOutDate = new Date(clockInDate);
      crossesMidnight = false;
    }
    
    // Overnight shift: crosses midnight OR clockOut < clockIn (in raw timestamps)
    const isOvernight = crossesMidnight || (clockOut ? clockOut.getTime() < clockIn.getTime() : false);
    
    return {
      isOvernight,
      clockInDate,
      clockOutDate,
      durationHours: Math.max(0, durationHours),
      crossesMidnight,
    };
  }

  /**
   * Check if employee is exempt from late checks
   * @param employee Employee record
   * @returns True if employee is exempt
   */
  isExemptEmployee(employee: Employee | null): boolean {
    if (!employee) {
      return false;
    }
    
    // Check isExemptEmployee field (defaults to false)
    // Handle backward compatibility: field may not exist in old records
    const employeeAny = employee as any;
    return employeeAny.isExemptEmployee === true;
  }

  /**
   * Get shift policy rules for an employee and shift
   * @param employee Employee record
   * @param shift Shift record (optional)
   * @param companyId Company ID for policy resolution
   * @param clockIn Clock-in timestamp (for fixed start time calculation)
   * @returns Shift policy rules
   */
  async getShiftPolicyRules(
    employee: Employee | null,
    shift: Shift | null,
    companyId: string,
    clockIn: Date
  ): Promise<ShiftPolicyRules> {
    const isExempt = this.isExemptEmployee(employee);
    
    // Get company timezone
    const settings = await storage.getCompanySettings(companyId);
    const timezone = settings?.timezone || 'UTC';
    const zonedClockIn = toZonedTime(clockIn, timezone);
    
    // Determine fixed start time if shift is defined
    let fixedStartTime: Date | undefined;
    if (shift && shift.startTime) {
      // Parse shift start time (format: "HH:MM" or "HH:MM:SS")
      const [startHour, startMin] = shift.startTime.split(':').map(Number);
      
      // Create fixed start time on clock-in date
      fixedStartTime = new Date(zonedClockIn);
      fixedStartTime.setHours(startHour, startMin, 0, 0);
    }
    
    // Calculate late threshold from shift's clockInLateMargin (in minutes)
    // Convert to hours (default: 0.5 hours = 30 minutes)
    let lateThresholdHours = 0.5; // Default 30 minutes
    if (shift && shift.clockInLateMargin !== null && shift.clockInLateMargin !== undefined) {
      lateThresholdHours = shift.clockInLateMargin / 60; // Convert minutes to hours
    }
    
    // Determine if overnight shifts are allowed
    // Check if shift crosses midnight
    let overnightAllowed = false;
    if (shift) {
      const { policyResolverService } = await import('./policy-resolver-service');
      overnightAllowed = await policyResolverService.doesShiftCrossMidnight(
        shift.startTime,
        shift.endTime
      );
    } else {
      // No shift assigned: check company default
      const { policyResolverService } = await import('./policy-resolver-service');
      const defaultShift = await policyResolverService.getDefaultShiftBoundaries(companyId);
      overnightAllowed = await policyResolverService.doesShiftCrossMidnight(
        defaultShift.startTime,
        defaultShift.endTime
      );
    }
    
    return {
      fixedStartTime,
      lateThresholdHours,
      overnightAllowed,
      isExempt,
    };
  }

  /**
   * Validate that an overnight shift doesn't split attendance incorrectly
   * @param clockIn Clock-in timestamp
   * @param clockOut Clock-out timestamp
   * @param shift Shift record (optional)
   * @param companyId Company ID for policy resolution
   * @param employeeId Employee ID
   * @returns True if valid (doesn't split incorrectly), false if invalid
   */
  async validateOvernightShift(
    clockIn: Date,
    clockOut: Date,
    shift: Shift | null,
    companyId: string,
    employeeId: number
  ): Promise<boolean> {
    // Detect if this is an overnight shift
    const detection = await this.detectOvernightShift(clockIn, clockOut, companyId);
    
    if (!detection.isOvernight) {
      // Not an overnight shift, always valid
      return true;
    }
    
    // Check if overnight shifts are allowed
    const employee = (await storage.getEmployee(employeeId, companyId)) ?? null;
    const rules = await this.getShiftPolicyRules(employee as any, shift, companyId, clockIn);
    
    if (!rules.overnightAllowed) {
      // Overnight shifts not allowed for this shift
      return false;
    }
    
    // Validate that clock-out is within reasonable bounds (not split across multiple days incorrectly)
    // Clock-out should be within 24-36 hours of clock-in for overnight shifts
    const diffMs = clockOut.getTime() - clockIn.getTime();
    const diffHours = diffMs / (1000 * 60 * 60);
    
    // Valid overnight shift: between 8 and 36 hours (allows for extended shifts)
    // This prevents incorrect splitting where clock-out is days later
    if (diffHours < 0) {
      // Clock-out before clock-in: add 24 hours for next-day calculation
      const nextDayDiffHours = (diffMs + (24 * 60 * 60 * 1000)) / (1000 * 60 * 60);
      return nextDayDiffHours >= 0 && nextDayDiffHours <= 36;
    }
    
    return diffHours >= 0 && diffHours <= 36;
  }

  /**
   * Check if employee is late based on shift policy
   * @param clockIn Clock-in timestamp
   * @param employee Employee record
   * @param shift Shift record (optional)
   * @param companyId Company ID for policy resolution
   * @returns True if late (and not exempt), false otherwise
   */
  async isLate(
    clockIn: Date,
    employee: Employee | null,
    shift: Shift | null,
    companyId: string
  ): Promise<boolean> {
    // Exempt employees bypass late checks
    if (this.isExemptEmployee(employee)) {
      return false;
    }
    
    // Get shift policy rules
    const rules = await this.getShiftPolicyRules(employee, shift, companyId, clockIn);
    
    // If no fixed start time, can't determine lateness
    if (!rules.fixedStartTime) {
      return false;
    }
    
    // Calculate difference between clock-in and fixed start time
    const diffMs = clockIn.getTime() - rules.fixedStartTime.getTime();
    const diffHours = diffMs / (1000 * 60 * 60);
    
    // Late if clock-in is more than lateThresholdHours after fixed start time
    return diffHours > rules.lateThresholdHours;
  }
}

export const shiftPolicyService = new ShiftPolicyService();

