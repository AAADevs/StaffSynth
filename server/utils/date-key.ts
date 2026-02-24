import { format } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';

// Branded type for YYYY-MM-DD date keys
export type DateKey = string & { __brand: 'DateKey' };

const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Create a validated DateKey from a Date or date-string.
 *
 * @param input  - Date object (UTC) or ISO string
 * @param timezone - Optional IANA timezone string (e.g. 'Asia/Karachi').
 *                   When provided, the date key is computed in that timezone
 *                   so that e.g. a UTC midnight that falls on a different
 *                   calendar day in the company timezone is handled correctly.
 *                   When omitted, the key is derived from the UTC date
 *                   (legacy behaviour, safe when the caller already holds a
 *                   UTC-midnight value that encodes the local calendar day).
 *
 * Throws if value cannot be normalized to YYYY-MM-DD.
 */
export function getDateKey(input: Date | string, timezone?: string): DateKey {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (!(date instanceof Date) || isNaN(date.getTime())) {
    throw new Error(`Invalid date input for getDateKey(): ${input}`);
  }

  const key = timezone
    ? formatInTimeZone(date, timezone, 'yyyy-MM-dd')
    : format(date, 'yyyy-MM-dd');

  if (!DATE_KEY_REGEX.test(key)) {
    throw new Error(`getDateKey produced invalid dateKey: ${key}`);
  }

  return key as DateKey;
}
