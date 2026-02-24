/**
 * Shift Window Service
 * Determines shift windows for attendance grouping
 * Groups attendance by shift boundaries instead of calendar dates
 */

import { storage } from '../storage';
import { policyResolverService } from './policy-resolver-service';
import type { Shift } from '@shared/schema';
import { fromZonedTime, formatInTimeZone } from 'date-fns-tz';
import { getDateKey } from '../utils/date-key';

export interface ShiftWindow {
  shiftStart: Date;
  shiftEnd: Date;
  windowKey: string;
  shiftStartDatetime: Date; // Actual datetime for shift start
  shiftEndDatetime: Date; // Actual datetime for shift end
  workDate: Date; // Policy-resolved work date (not calendar date)
}

/** Normalize time string to "HH:MM:SS" format */
function normalizeTimeStr(t: string): string {
  const parts = t.split(':');
  if (parts.length === 2) return `${t}:00`;
  return t.slice(0, 8);
}

class ShiftWindowService {
  /**
   * Get shift window for a clock-in time.
   * All returned Date values are true UTC timestamps.
   */
  async getShiftWindow(
    clockIn: Date,
    shift: Shift | null,
    companyId: string,
    employeeId: number,
    prefetchedSettings?: { timezone?: string } | null
  ): Promise<ShiftWindow> {
    // Use pre-fetched settings if provided to avoid redundant DB lookup
    const settings = prefetchedSettings ?? await storage.getCompanySettings(companyId);
    const timezone = settings?.timezone || 'UTC';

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

    // Get the calendar date of the punch in company timezone (e.g. "2026-02-23")
    const dateStr = formatInTimeZone(clockIn, timezone, 'yyyy-MM-dd');

    // Convert shift times to UTC by treating them as company-timezone times.
    // fromZonedTime("2026-02-23T09:15:00", "Asia/Karachi") → correct UTC timestamp.
    const windowStart = fromZonedTime(
      `${dateStr}T${normalizeTimeStr(shiftStartTime)}`,
      timezone
    );

    let windowEnd = fromZonedTime(
      `${dateStr}T${normalizeTimeStr(shiftEndTime)}`,
      timezone
    );

    // Check if shift crosses midnight — use stored flag if explicitly set, else auto-detect
    const crossesMidnight = shift?.crossesMidnight === true
      ? true
      : await policyResolverService.doesShiftCrossMidnight(shiftStartTime, shiftEndTime);

    if (crossesMidnight) {
      // Add exactly 24 hours so end lands on the next calendar day
      windowEnd = new Date(windowEnd.getTime() + 86_400_000);
    }

    // Generate window key
    const windowKey = `${employeeId}-${windowStart.toISOString()}`;

    // Work date = company-timezone midnight of the shift day, expressed as UTC
    const workDate = fromZonedTime(`${dateStr}T00:00:00`, timezone);

    return {
      shiftStart: windowStart,
      shiftEnd: windowEnd,
      windowKey,
      shiftStartDatetime: windowStart,
      shiftEndDatetime: windowEnd,
      workDate,
    };
  }

  /**
   * Get shift window key for grouping
   */
  async getShiftWindowKey(
    clockIn: Date,
    shift: Shift | null,
    companyId: string,
    employeeId: number,
    windowStart?: Date
  ): Promise<string> {
    if (windowStart) {
      return `${employeeId}-${windowStart.toISOString()}`;
    }

    // Calculate window start if not provided
    const window = await this.getShiftWindow(clockIn, shift, companyId, employeeId);
    return window.windowKey;
  }

  /**
   * Check if a clock-out is in the same shift window as clock-in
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
   * Get shift window key synchronously (fallback for cases where async is not needed)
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
    const DEFAULT_GRACE_MINUTES = 15;

    // Get the calendar date of the punch in company timezone
    const dateStr = formatInTimeZone(punchTimeUTC, companyTimezone, 'yyyy-MM-dd');

    // Convert 9 AM and 6 PM company-timezone times to real UTC timestamps
    const startUTC = fromZonedTime(`${dateStr}T09:00:00`, companyTimezone);
    const endUTC   = fromZonedTime(`${dateStr}T18:00:00`, companyTimezone);

    return {
      startUTC,
      endUTC,
      graceInMinutes: DEFAULT_GRACE_MINUTES,
      graceOutMinutes: DEFAULT_GRACE_MINUTES,
    };
  }
}

export const shiftWindowService = new ShiftWindowService();
