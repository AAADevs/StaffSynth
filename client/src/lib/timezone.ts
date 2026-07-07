import { formatInTimeZone, toZonedTime, fromZonedTime } from 'date-fns-tz';
import { format as formatDate } from 'date-fns';

/**
 * Get company timezone from settings
 * Falls back to UTC if not set
 */
export async function getCompanyTimezone(): Promise<string> {
  try {
    const response = await fetch('/api/settings/timezone');
    if (!response.ok) return 'Asia/Karachi';
    const data = await response.json();
    return data?.timezone || 'Asia/Karachi';
  } catch {
    return 'Asia/Karachi';
  }
}

/**
 * Convert a UTC date to company timezone
 */
export function toCompanyTimezone(date: Date | string, timezone: string = 'UTC'): Date {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  return toZonedTime(dateObj, timezone);
}

/**
 * Convert a company timezone date to UTC
 */
export function fromCompanyTimezone(date: Date | string, timezone: string = 'UTC'): Date {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  return fromZonedTime(dateObj, timezone);
}

/**
 * Format a date in company timezone
 */
export function formatInCompanyTimezone(
  date: Date | string,
  formatStr: string,
  timezone: string = 'UTC'
): string {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  return formatInTimeZone(dateObj, timezone, formatStr);
}

/**
 * Format a date/time for display using company timezone
 */
export function formatDateTimeForDisplay(
  date: Date | string,
  timezone: string = 'UTC',
  dateFormat: string = 'MM/dd/yyyy',
  timeFormat: string = 'hh:mm a'
): string {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  const dateStr = formatInTimeZone(dateObj, timezone, dateFormat);
  const timeStr = formatInTimeZone(dateObj, timezone, timeFormat);
  return `${dateStr} ${timeStr}`;
}

/**
 * Get current time in company timezone
 */
export function getCurrentCompanyTime(timezone: string = 'UTC'): Date {
  return toZonedTime(new Date(), timezone);
}

/** yyyy-MM-dd in company timezone */
export function companyDateKey(date: Date | string, timezone: string): string {
  return formatInCompanyTimezone(date, 'yyyy-MM-dd', timezone);
}

/** Today's yyyy-MM-dd in company timezone */
export function companyTodayKey(timezone: string): string {
  return companyDateKey(new Date(), timezone);
}

