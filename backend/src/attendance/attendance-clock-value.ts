/**
 * Attendance checkIn/checkOut string semantics:
 * - Naive company-local wall times (space or "T" without offset) are stored/displayed as-is.
 * - True UTC ISO strings (Z or numeric offset) convert through company timezone.
 */

import { formatInTimeZone } from "date-fns-tz";
import { formatCompanyLocalDateTime } from "../common/company-time";

const NAIVE_SPACE_DATETIME =
  /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?)/;

const NAIVE_T_DATETIME =
  /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?)$/;

function padSeconds(timePart: string): string {
  if (/^\d{2}:\d{2}:\d{2}/.test(timePart)) {
    return timePart.slice(0, 8);
  }
  if (/^\d{2}:\d{2}$/.test(timePart)) {
    return `${timePart}:00`;
  }
  const match = timePart.match(/^(\d{2}:\d{2}:\d{2})/);
  return match ? match[1] : timePart;
}

/** True when value is an explicit UTC/offset instant (not company-local wall time). */
export function isUtcIsoClockValue(value: string): boolean {
  const trimmed = value.trim();
  return /(?:Z|[+-]\d{2}:\d{2})$/i.test(trimmed);
}

/**
 * Normalize naive company-local datetimes to "yyyy-MM-dd HH:mm:ss".
 * Returns null for UTC/offset strings or unparseable values.
 */
export function normalizeNaiveCompanyLocal(value: string): string | null {
  const trimmed = value.trim();

  const spaceMatch = trimmed.match(NAIVE_SPACE_DATETIME);
  if (spaceMatch) {
    return `${spaceMatch[1]} ${padSeconds(spaceMatch[2])}`;
  }

  if (isUtcIsoClockValue(trimmed)) {
    return null;
  }

  const tMatch = trimmed.match(NAIVE_T_DATETIME);
  if (tMatch) {
    return `${tMatch[1]} ${padSeconds(tMatch[2])}`;
  }

  return null;
}

/** HH:mm display for list UI — naive values are not re-converted. */
export function toAttendanceClockDisplay(
  value: string | null | undefined,
  timezone: string,
): string | null {
  if (!value) return null;

  const naive = normalizeNaiveCompanyLocal(value);
  if (naive) {
    return naive.slice(11, 16);
  }

  if (isUtcIsoClockValue(value)) {
    try {
      const instant = new Date(value);
      if (isNaN(instant.getTime())) return null;
      return formatInTimeZone(instant, timezone, "HH:mm");
    } catch {
      return null;
    }
  }

  return value.length >= 16 ? value.slice(11, 16) : null;
}

/** API clock value — prefer naive company-local "yyyy-MM-dd HH:mm:ss". */
export function toAttendanceApiClockValue(
  value: string | null | undefined,
  timezone: string,
): string | null {
  if (!value) return null;

  const naive = normalizeNaiveCompanyLocal(value);
  if (naive) {
    return naive;
  }

  if (isUtcIsoClockValue(value)) {
    try {
      const instant = new Date(value);
      if (isNaN(instant.getTime())) return null;
      return formatCompanyLocalDateTime(instant, timezone);
    } catch {
      return null;
    }
  }

  return null;
}
