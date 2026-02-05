/**
 * PHASE 5: TIMEZONE NORMALIZATION SERVICE
 * 
 * Purpose: Ensure all timestamps are stored in UTC and converted correctly
 * 
 * Rules:
 * 1. All timestamps stored in MongoDB as UTC
 * 2. Always convert to company timezone for display
 * 3. Use date-fns-tz for conversions
 * 4. Work dates are YYYY-MM-DD in company timezone
 * 5. Default timezone: Asia/Karachi
 * 
 * Usage:
 * - Convert device timestamp to UTC: toUTC(timestamp, timezone)
 * - Convert UTC to company timezone: toCompanyTime(utcDate, timezone)
 * - Get work date in timezone: getWorkDate(utcDate, timezone)
 * 
 * @author Backend Architect
 * @version 1.0.0
 */

import { fromZonedTime, toZonedTime, formatInTimeZone } from "date-fns-tz";
import { format, startOfDay, endOfDay, parseISO } from "date-fns";

// ============================================================================
// CONFIGURATION
// ============================================================================

export const TIMEZONE_CONFIG = {
  DEFAULT_TIMEZONE: "Asia/Karachi",
  VALID_TIMEZONES: [
    "Asia/Karachi",
    "Asia/Dubai",
    "Asia/Bangkok",
    "Asia/Hong_Kong",
    "Asia/Singapore",
    "Asia/Manila",
    "America/New_York",
    "America/Los_Angeles",
    "Europe/London",
    "Europe/Paris",
    "Europe/Zurich",
  ],
};

// ============================================================================
// CORE CONVERSION FUNCTIONS
// ============================================================================

/**
 * Convert a zoned time (in timezone) to UTC Date
 * Use when receiving timestamps in company timezone
 * 
 * Example:
 * - Device sends: 2025-02-05 14:30:00 (in Asia/Karachi)
 * - Result: Date object representing that moment in UTC
 */
export function toUTC(
  date: Date | string | number,
  timezone: string = TIMEZONE_CONFIG.DEFAULT_TIMEZONE
): Date {
  try {
    const inputDate = parseDate(date);
    // fromZonedTime interprets inputDate as being in the timezone and converts to UTC
    return fromZonedTime(inputDate, timezone);
  } catch (error) {
    console.warn(
      `[TIMEZONE] Failed to convert to UTC:`,
      { date, timezone, error }
    );
    // Fallback: assume already UTC
    return parseDate(date);
  }
}

/**
 * Convert UTC Date to company timezone
 * Use when displaying timestamps to users
 * 
 * Example:
 * - Input: 2025-02-05T08:30:00Z (UTC)
 * - Timezone: Asia/Karachi
 * - Result: 2025-02-05T13:30:00 (local time)
 */
export function toCompanyTime(
  utcDate: Date,
  timezone: string = TIMEZONE_CONFIG.DEFAULT_TIMEZONE
): Date {
  try {
    // toZonedTime converts UTC Date to the local time in the timezone
    return toZonedTime(utcDate, timezone);
  } catch (error) {
    console.warn(
      `[TIMEZONE] Failed to convert to company time:`,
      { utcDate, timezone, error }
    );
    return utcDate;
  }
}

/**
 * Get work date as YYYY-MM-DD string in company timezone
 * Use for attendance day grouping
 * 
 * Example:
 * - UTC: 2025-02-05T08:30:00Z
 * - Timezone: Asia/Karachi
 * - Result: "2025-02-05" (the date as seen in Karachi)
 */
export function getWorkDate(
  utcDate: Date,
  timezone: string = TIMEZONE_CONFIG.DEFAULT_TIMEZONE
): string {
  try {
    const zoned = toZonedTime(utcDate, timezone);
    return format(zoned, "yyyy-MM-dd");
  } catch (error) {
    console.warn(`[TIMEZONE] Failed to get work date:`, { utcDate, timezone });
    return format(utcDate, "yyyy-MM-dd");
  }
}

/**
 * Format a UTC date as readable string in company timezone
 * Use for logs, reports, UI display
 * 
 * Format: "2025-02-05 14:30:45"
 */
export function formatInTimezone(
  utcDate: Date,
  timezone: string = TIMEZONE_CONFIG.DEFAULT_TIMEZONE,
  fmt: string = "yyyy-MM-dd HH:mm:ss"
): string {
  try {
    return formatInTimeZone(utcDate, timezone, fmt);
  } catch (error) {
    console.warn(`[TIMEZONE] Failed to format date:`, {
      utcDate,
      timezone,
      error,
    });
    return utcDate.toISOString();
  }
}

// ============================================================================
// DAY RANGE CONVERSIONS
// ============================================================================

/**
 * Get start of work day (00:00) in UTC for a given work date
 * 
 * Example:
 * - Work date: "2025-02-05"
 * - Timezone: Asia/Karachi
 * - Result: UTC time representing 2025-02-05 00:00:00 Karachi time
 */
export function getDayStartUTC(
  workDate: string,
  timezone: string = TIMEZONE_CONFIG.DEFAULT_TIMEZONE
): Date {
  try {
    const localDate = parseISO(workDate);
    const localStartOfDay = startOfDay(localDate);
    return fromZonedTime(localStartOfDay, timezone);
  } catch (error) {
    console.warn(`[TIMEZONE] Failed to get day start:`, { workDate, timezone });
    return new Date(workDate);
  }
}

/**
 * Get end of work day (23:59:59) in UTC for a given work date
 * 
 * Example:
 * - Work date: "2025-02-05"
 * - Timezone: Asia/Karachi
 * - Result: UTC time representing 2025-02-05 23:59:59 Karachi time
 */
export function getDayEndUTC(
  workDate: string,
  timezone: string = TIMEZONE_CONFIG.DEFAULT_TIMEZONE
): Date {
  try {
    const localDate = parseISO(workDate);
    const localEndOfDay = endOfDay(localDate);
    return fromZonedTime(localEndOfDay, timezone);
  } catch (error) {
    console.warn(`[TIMEZONE] Failed to get day end:`, { workDate, timezone });
    const date = new Date(workDate);
    date.setHours(23, 59, 59, 999);
    return date;
  }
}

/**
 * Get UTC range for a work date
 * Returns [startUTC, endUTC]
 */
export function getWorkDateRangeUTC(
  workDate: string,
  timezone: string = TIMEZONE_CONFIG.DEFAULT_TIMEZONE
): [Date, Date] {
  return [getDayStartUTC(workDate, timezone), getDayEndUTC(workDate, timezone)];
}

// ============================================================================
// QUICK CONVERSIONS
// ============================================================================

/**
 * Get today's work date in company timezone
 */
export function getTodayWorkDate(
  timezone: string = TIMEZONE_CONFIG.DEFAULT_TIMEZONE
): string {
  return getWorkDate(new Date(), timezone);
}

/**
 * Get yesterday's work date
 */
export function getYesterdayWorkDate(
  timezone: string = TIMEZONE_CONFIG.DEFAULT_TIMEZONE
): string {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  return getWorkDate(yesterday, timezone);
}

/**
 * Get tomorrow's work date
 */
export function getTomorrowWorkDate(
  timezone: string = TIMEZONE_CONFIG.DEFAULT_TIMEZONE
): string {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return getWorkDate(tomorrow, timezone);
}

// ============================================================================
// VALIDATION
// ============================================================================

/**
 * Check if timezone is valid
 */
export function isValidTimezone(timezone: string): boolean {
  try {
    // Try to create a date in the timezone
    formatInTimeZone(new Date(), timezone, "yyyy-MM-dd");
    return true;
  } catch {
    return false;
  }
}

/**
 * Get timezone or default if invalid
 */
export function getTimezoneOrDefault(timezone?: string): string {
  if (!timezone) return TIMEZONE_CONFIG.DEFAULT_TIMEZONE;
  if (isValidTimezone(timezone)) return timezone;
  console.warn(
    `[TIMEZONE] Invalid timezone "${timezone}", using default "${TIMEZONE_CONFIG.DEFAULT_TIMEZONE}"`
  );
  return TIMEZONE_CONFIG.DEFAULT_TIMEZONE;
}

/**
 * Validate work date format (YYYY-MM-DD)
 */
export function isValidWorkDate(workDate: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(workDate);
}

// ============================================================================
// BATCH OPERATIONS
// ============================================================================

/**
 * Convert array of UTC dates to work dates in timezone
 */
export function toWorkDates(
  utcDates: Date[],
  timezone: string = TIMEZONE_CONFIG.DEFAULT_TIMEZONE
): string[] {
  return utcDates.map((date) => getWorkDate(date, timezone));
}

/**
 * Get unique work dates from UTC dates
 */
export function getUniqueWorkDates(
  utcDates: Date[],
  timezone: string = TIMEZONE_CONFIG.DEFAULT_TIMEZONE
): string[] {
  const workDates = toWorkDates(utcDates, timezone);
  return [...new Set(workDates)];
}

// ============================================================================
// INTERNAL HELPERS
// ============================================================================

/**
 * Parse various date formats to Date object
 */
function parseDate(date: Date | string | number): Date {
  if (date instanceof Date) return date;
  if (typeof date === "number") return new Date(date);
  if (typeof date === "string") {
    const parsed = parseISO(date);
    if (!isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

// ============================================================================
// COMPANY TIMEZONE MANAGER
// ============================================================================

let companyTimezoneMap = new Map<string, string>();

/**
 * Set company timezone (cached per company)
 */
export function setCompanyTimezone(
  companyId: string,
  timezone: string
): void {
  const validTz = getTimezoneOrDefault(timezone);
  companyTimezoneMap.set(companyId, validTz);
}

/**
 * Get company timezone (from cache or default)
 */
export function getCompanyTimezone(companyId: string): string {
  return (
    companyTimezoneMap.get(companyId) || TIMEZONE_CONFIG.DEFAULT_TIMEZONE
  );
}

/**
 * Clear timezone cache (e.g., after settings update)
 */
export function clearTimezoneCache(): void {
  companyTimezoneMap.clear();
}

// ============================================================================
// STATS & REPORTING HELPERS
// ============================================================================

/**
 * Get midnight-to-midnight UTC range for a work date in company timezone
 * Used for stats queries on a specific day
 */
export function getAttendanceDayRange(
  workDate: string,
  companyId: string
): [Date, Date] {
  const timezone = getCompanyTimezone(companyId);
  return getWorkDateRangeUTC(workDate, timezone);
}

/**
 * Get UTC time ranges for a range of work dates
 */
export function getWorkDateRangesUTC(
  startWorkDate: string,
  endWorkDate: string,
  companyId: string
): Array<[Date, Date]> {
  const timezone = getCompanyTimezone(companyId);
  const ranges: Array<[Date, Date]> = [];

  let current = new Date(startWorkDate);
  const end = new Date(endWorkDate);

  while (current <= end) {
    const workDateStr = format(current, "yyyy-MM-dd");
    ranges.push(getWorkDateRangeUTC(workDateStr, timezone));
    current.setDate(current.getDate() + 1);
  }

  return ranges;
}

// ============================================================================
// EXPORT SUMMARY
// ============================================================================

export default {
  // Core conversions
  toUTC,
  toCompanyTime,
  getWorkDate,
  formatInTimezone,

  // Day ranges
  getDayStartUTC,
  getDayEndUTC,
  getWorkDateRangeUTC,

  // Quick accessors
  getTodayWorkDate,
  getYesterdayWorkDate,
  getTomorrowWorkDate,

  // Validation
  isValidTimezone,
  isValidWorkDate,
  getTimezoneOrDefault,

  // Batch operations
  toWorkDates,
  getUniqueWorkDates,

  // Company timezone management
  setCompanyTimezone,
  getCompanyTimezone,
  clearTimezoneCache,

  // Stats helpers
  getAttendanceDayRange,
  getWorkDateRangesUTC,
};
