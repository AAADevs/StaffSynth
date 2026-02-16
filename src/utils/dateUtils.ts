import { format } from 'date-fns';

/**
 * Converts a Date object to a standardized date key in YYYY-MM-DD format.
 * @param date - The Date object to format.
 * @returns The formatted date key as a string.
 */
export function getDateKey(date: Date): string {
  return format(date, 'yyyy-MM-dd');
}