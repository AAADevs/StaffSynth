/**
 * Shift Window Service
 * Determines shift windows for attendance grouping
 * Groups attendance by shift boundaries instead of calendar dates
 */

import { storage } from '../storage';
import { policyResolverService } from './policy-resolver-service';
import type { Shift } from '@shared/schema';
import { toZonedTime } from 'date-fns-tz';
import { getDateKey } from '../utils/date-key';

export interface ShiftWindow {
  shiftStart: Date;
  shiftEnd: Date;
  windowKey: string;
  shiftStartDatetime: Date; // Actual datetime for shift start
  shiftEndDatetime: Date; // Actual datetime for shift end
  workDate: Date; // Policy-resolved work date (not calendar date)
}

class ShiftWindowService {
  /**
   * Get shift window for a clock-in time
   * @param clockIn Clock-in timestamp
   * @param shift Employee's shift (null if no shift assigned)
   * @param companyId Company ID for policy resolution
   * @param employeeId Employee ID for window key generation
   * @returns Shift window with start, end, and key
   */
  async getShiftWindow(
    clockIn: Date,
    shift: Shift | null,
    companyId: string,
    employeeId: number
  ): Promise<ShiftWindow> {
    // Get company timezone
    const settings = await storage.getCompanySettings(companyId);
    const timezone = settings?.timezone || 'UTC';
    
    // Convert clock-in to company timezone
    const zonedClockIn = toZonedTime(clockIn, timezone);
    
    let shiftStartTime: string;
    let shiftEndTime: string;
    
    if (shift) {
      // Use employee's assigned shift
      shiftStartTime = shift.startTime;
      shiftEndTime = shift.endTime;
    } else {
      // Use company default shift boundaries
      const defaultShift = await policyResolverService.getDefaultShiftBoundaries(companyId);
      shiftStartTime = defaultShift.startTime;
      shiftEndTime = defaultShift.endTime;
    }
    
    // Parse shift times (format: "HH:MM" or "HH:MM:SS")
    const [startHour, startMin] = shiftStartTime.split(':').map(Number);
    const [endHour, endMin] = shiftEndTime.split(':').map(Number);
    
    // Calculate shift window start: clock-in date + shift start time
    const windowStart = new Date(zonedClockIn);
    windowStart.setHours(startHour, startMin, 0, 0);
    
    // Calculate shift window end
    const windowEnd = new Date(windowStart);
    windowEnd.setHours(endHour, endMin, 0, 0);
    
    // Check if shift crosses midnight
    const crossesMidnight = await policyResolverService.doesShiftCrossMidnight(shiftStartTime, shiftEndTime);
    
    if (crossesMidnight) {
      // If shift crosses midnight, add 24 hours to end time
      windowEnd.setDate(windowEnd.getDate() + 1);
    }
    
    // Generate window key: employeeId-shiftStartISO
    const windowKey = await this.getShiftWindowKey(clockIn, shift, companyId, employeeId, windowStart);
    
    // Calculate work date: Use shift start date (handles midnight crossing)
    // The work date is the date of the shift start, not the clock-in date
    const workDate = new Date(windowStart);
    workDate.setHours(0, 0, 0, 0); // Reset to start of day
    
    return {
      shiftStart: windowStart,
      shiftEnd: windowEnd,
      windowKey,
      shiftStartDatetime: windowStart, // Actual datetime for shift start
      shiftEndDatetime: windowEnd, // Actual datetime for shift end
      workDate, // Policy-resolved work date
    };
  }

  /**
   * Get shift window key for grouping
   * @param clockIn Clock-in timestamp
   * @param shift Employee's shift (null if no shift assigned)
   * @param companyId Company ID for policy resolution
   * @param employeeId Employee ID for window key generation
   * @param windowStart Optional pre-calculated window start (for efficiency)
   * @returns Window key string
   */
  async getShiftWindowKey(
    clockIn: Date,
    shift: Shift | null,
    companyId: string,
    employeeId: number,
    windowStart?: Date
  ): Promise<string> {
    if (windowStart) {
      // Use provided window start
      return `${employeeId}-${windowStart.toISOString()}`;
    }
    
    // Calculate window start if not provided
    const window = await this.getShiftWindow(clockIn, shift, companyId, employeeId);
    return window.windowKey;
  }

  /**
   * Check if a clock-out is in the same shift window as clock-in
   * @param clockIn Clock-in timestamp
   * @param clockOut Clock-out timestamp
   * @param shift Employee's shift (null if no shift assigned)
   * @param companyId Company ID for policy resolution
   * @param employeeId Employee ID for window key generation
   * @returns True if clock-out is in the same window
   */
  async isClockOutInSameWindow(
    clockIn: Date,
    clockOut: Date,
    shift: Shift | null,
    companyId: string,
    employeeId: number
  ): Promise<boolean> {
    const window = await this.getShiftWindow(clockIn, shift, companyId, employeeId);
    
    // Clock-out should be between window start and window end
    return clockOut >= window.shiftStart && clockOut <= window.shiftEnd;
  }

  /**
   * Get shift window key synchronously (for cases where async is not needed)
   * Falls back to date-based key if shift info is not available
   */
  getShiftWindowKeySync(
    clockIn: Date,
    employeeId: number,
    windowStart?: Date
  ): string {
    if (windowStart) {
      return `${employeeId}-${windowStart.toISOString()}`;
    }
    
    // Fallback to date-based key
    const dateKey = getDateKey(clockIn);
    return `${employeeId}-${dateKey}`;
  }

  /**
   * Get a default shift window for a punch time when no shift is assigned.
   * Uses standard 9 AM to 6 PM window in the company timezone.
   * This is used by the unified ingestion pipeline as a fallback.
   * 
   * @param punchTimeUTC Punch timestamp in UTC
   * @param companyTimezone Company timezone (e.g., 'Asia/Karachi')
   * @returns ProcessPunchOptions-compatible shift window
   */
  getDefaultShiftWindow(
    punchTimeUTC: Date,
    companyTimezone: string = 'UTC'
  ): { startUTC: Date; endUTC: Date; graceInMinutes: number; graceOutMinutes: number } {
    // Convert punch time to company timezone to determine the work day
    const zonedPunchTime = toZonedTime(punchTimeUTC, companyTimezone);
    
    // Default shift: 9:00 AM to 6:00 PM in company timezone
    const DEFAULT_START_HOUR = 9;
    const DEFAULT_END_HOUR = 18;
    const DEFAULT_GRACE_MINUTES = 15;
    
    // Create shift start at 9 AM on the punch day
    const shiftStart = new Date(zonedPunchTime);
    shiftStart.setHours(DEFAULT_START_HOUR, 0, 0, 0);
    
    // Create shift end at 6 PM on the punch day
    const shiftEnd = new Date(zonedPunchTime);
    shiftEnd.setHours(DEFAULT_END_HOUR, 0, 0, 0);
    
    // If punch is before shift start, it might be for previous day's shift
    // If punch is after shift end + grace, it might be early clock-in for next day
    // For simplicity, we use the same day boundaries
    
    return {
      startUTC: shiftStart,
      endUTC: shiftEnd,
      graceInMinutes: DEFAULT_GRACE_MINUTES,
      graceOutMinutes: DEFAULT_GRACE_MINUTES,
    };
  }
}

export const shiftWindowService = new ShiftWindowService();

