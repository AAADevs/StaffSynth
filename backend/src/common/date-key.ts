import { format } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";

export type DateKey = string & { __brand: "DateKey" };

const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/** Normalize a Date or ISO string to yyyy-MM-dd in an optional IANA timezone. */
export function getDateKey(input: Date | string, timezone?: string): DateKey {
  const date = typeof input === "string" ? new Date(input) : input;
  if (!(date instanceof Date) || isNaN(date.getTime())) {
    throw new Error(`Invalid date input for getDateKey(): ${input}`);
  }

  const key = timezone
    ? formatInTimeZone(date, timezone, "yyyy-MM-dd")
    : format(date, "yyyy-MM-dd");

  if (!DATE_KEY_REGEX.test(key)) {
    throw new Error(`getDateKey produced invalid dateKey: ${key}`);
  }

  return key as DateKey;
}
