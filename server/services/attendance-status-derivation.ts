/**
 * Attendance Status Derivation Service
 * 
 * Derives attendanceStatus from clockIn/clockOut duration.
 * 
 * Rules:
 * - attendanceStatus is NEVER "absent" (absence is derived at query-time)
 * - half_day: 4.5-5.5 hours worked
 * - present: >5.5 hours worked
 * - paid_leave: manual-only, cannot be derived
 * 
 * CRITICAL: This function is used to derive status from duration.
 * Do NOT allow creating records with attendanceStatus="absent".
 */

import { storage } from '../storage';

export interface DeriveStatusOptions {
  clockIn: Date | string;
  clockOut?: Date | string | null;
  companyId?: string;
}

/**
 * Derive attendance status from clockIn/clockOut duration
 * 
 * @param options Clock-in/out times and company ID
 * @returns Derived attendance status: "present" | "half_day" | null (if no clockOut)
 */
export async function deriveAttendanceStatus(
  options: DeriveStatusOptions
): Promise<'present' | 'half_day' | null> {
  const { clockIn, clockOut, companyId } = options;
  
  // If no clockOut, cannot derive status (will be derived when clockOut is set)
  if (!clockOut) {
    return null;
  }
  
  const clockInDate = clockIn instanceof Date ? clockIn : new Date(clockIn);
  const clockOutDate = clockOut instanceof Date ? clockOut : new Date(clockOut);
  
  // Validate dates
  if (isNaN(clockInDate.getTime()) || isNaN(clockOutDate.getTime())) {
    throw new Error('Invalid clock-in or clock-out time');
  }
  
  // Calculate hours worked
  const timeDiff = clockOutDate.getTime() - clockInDate.getTime();
  const hoursWorked = timeDiff / (1000 * 60 * 60);
  
  // Get company settings for thresholds (if available)
  let minHoursForHalfDay = 4.5;
  let minHoursForPresent = 5.5;
  
  if (companyId) {
    try {
      const companySettings = await storage.getCompanySettings(companyId);
      if (companySettings) {
        minHoursForHalfDay = companySettings.minHoursForHalfDay || 4.5;
        minHoursForPresent = companySettings.minHoursForPresent || 5.5;
      }
    } catch (error) {
      // Use defaults if settings fetch fails
      console.warn(`[StatusDerivation] Failed to fetch company settings for ${companyId}, using defaults`);
    }
  }
  
  // Derive status based on hours worked
  if (hoursWorked >= minHoursForHalfDay && hoursWorked < minHoursForPresent) {
    return 'half_day';
  } else if (hoursWorked >= minHoursForPresent) {
    return 'present';
  } else {
    // Less than half-day threshold: still present (partial attendance)
    return 'present';
  }
}

