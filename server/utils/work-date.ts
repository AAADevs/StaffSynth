/**
 * Centralized workDate normalization utility.
 *
 * A "workDate" is ALWAYS stored as the company's local midnight expressed in UTC.
 * Example: For Asia/Karachi (UTC+5), 2026-03-03 midnight local = 2026-03-02T19:00:00Z
 *
 * EVERY place that creates, queries, or compares a workDate MUST use these helpers.
 * Never use Date.UTC(zoned.getFullYear(), ...) or setHours(0,0,0,0) for workDate normalization.
 */
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

/**
 * Normalize a date to the company's local midnight expressed as a UTC Date.
 *
 * @param date     - Any Date/timestamp (e.g. now, a clockIn, a raw query param)
 * @param timezone - IANA timezone from company settings (e.g. 'Asia/Karachi')
 * @returns Date representing midnight in the company timezone, stored as UTC
 *
 * Example:
 *   normalizeWorkDate(new Date('2026-03-03T02:30:00Z'), 'Asia/Karachi')
 *   // → 2026-03-02T19:00:00Z  (Mar 3 midnight PKT = Mar 2 19:00 UTC)
 */
export function normalizeWorkDate(date: Date, timezone: string): Date {
  const dateStr = formatInTimeZone(date, timezone, 'yyyy-MM-dd');
  return fromZonedTime(`${dateStr}T00:00:00`, timezone);
}

/**
 * Get the start and end of a company-local day as UTC Dates (for range queries).
 *
 * @param date     - Any Date
 * @param timezone - IANA timezone from company settings
 * @returns { start, end } where start = local midnight, end = local 23:59:59.999
 */
export function normalizeWorkDateRange(date: Date, timezone: string): { start: Date; end: Date } {
  const dateStr = formatInTimeZone(date, timezone, 'yyyy-MM-dd');
  return {
    start: fromZonedTime(`${dateStr}T00:00:00`, timezone),
    end:   fromZonedTime(`${dateStr}T23:59:59.999`, timezone),
  };
}

/**
 * Parse a "YYYY-MM-DD" string to a company-timezone-aware workDate (local midnight as UTC).
 *
 * @param dateStr  - e.g. "2026-03-03"
 * @param timezone - IANA timezone from company settings
 */
export function parseWorkDate(dateStr: string, timezone: string): Date {
  return fromZonedTime(`${dateStr}T00:00:00`, timezone);
}

/**
 * Get today's workDate in a company timezone (local midnight of today as UTC).
 *
 * @param timezone - IANA timezone from company settings
 */
export function getTodayWorkDate(timezone: string): Date {
  return normalizeWorkDate(new Date(), timezone);
}
