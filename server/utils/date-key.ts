import { format } from 'date-fns';

// Branded type for YYYY-MM-DD date keys
export type DateKey = string & { __brand: 'DateKey' };

const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Create a validated DateKey from a Date or date-string.
 * Throws if value cannot be normalized to YYYY-MM-DD.
 */
export function getDateKey(input: Date | string): DateKey {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (!(date instanceof Date) || isNaN(date.getTime())) {
    throw new Error(`Invalid date input for getDateKey(): ${input}`);
  }

  const key = format(date, 'yyyy-MM-dd');
  if (!DATE_KEY_REGEX.test(key)) {
    throw new Error(`getDateKey produced invalid dateKey: ${key}`);
  }

  return key as DateKey;
}

