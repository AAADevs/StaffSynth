import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { prisma } from "../services/prisma.service";

export const DEFAULT_COMPANY_TIMEZONE = "Asia/Karachi";

export async function getCompanyTimezone(tenantId: string): Promise<string> {
  const settings = await prisma.tenantSetting.findUnique({ where: { tenantId } });
  return settings?.timezone ?? DEFAULT_COMPANY_TIMEZONE;
}

/** yyyy-MM-dd calendar key in company timezone. */
export function companyDateKey(instant: Date, timezone: string): string {
  return formatInTimeZone(instant, timezone, "yyyy-MM-dd");
}

/** Today's yyyy-MM-dd in company timezone. */
export function companyTodayKey(timezone: string): string {
  return companyDateKey(new Date(), timezone);
}

export function formatInCompanyTz(
  instant: Date | string,
  timezone: string,
  pattern: string,
): string {
  const d = typeof instant === "string" ? new Date(instant) : instant;
  return formatInTimeZone(d, timezone, pattern);
}

/** Parse naive DB datetime ("yyyy-MM-dd HH:mm:ss") as company-local wall time → UTC. */
export function parseCompanyLocalDateTime(naive: string, timezone: string): Date {
  const normalized = naive.includes("T") ? naive : naive.replace(" ", "T");
  return fromZonedTime(normalized, timezone);
}

/** UTC instant → naive DB datetime string in company timezone. */
export function formatCompanyLocalDateTime(instant: Date, timezone: string): string {
  return formatInTimeZone(instant, timezone, "yyyy-MM-dd HH:mm:ss");
}

/** Inclusive calendar-day range for a month in company timezone. */
export function companyMonthRange(
  year: number,
  month: number,
  timezone: string,
): { start: string; end: string } {
  const monthPadded = String(month).padStart(2, "0");
  const start = `${year}-${monthPadded}-01`;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const nextStartUtc = fromZonedTime(
    `${nextYear}-${String(nextMonth).padStart(2, "0")}-01T00:00:00`,
    timezone,
  );
  const end = formatInTimeZone(
    new Date(nextStartUtc.getTime() - 86_400_000),
    timezone,
    "yyyy-MM-dd",
  );
  return { start, end };
}

export function addCompanyDays(dateKey: string, days: number, timezone: string): string {
  const anchor = fromZonedTime(`${dateKey}T12:00:00`, timezone);
  return formatInTimeZone(
    new Date(anchor.getTime() + days * 86_400_000),
    timezone,
    "yyyy-MM-dd",
  );
}

export function iterateCompanyDateKeys(
  startKey: string,
  endKey: string,
  timezone: string,
): string[] {
  const keys: string[] = [];
  let cursor = startKey;
  while (cursor <= endKey) {
    keys.push(cursor);
    if (cursor === endKey) break;
    cursor = addCompanyDays(cursor, 1, timezone);
  }
  return keys;
}

const UTC_ISO_SUFFIX = /(?:Z|[+-]\d{2}:?\d{2})$/i;

/** Strip JS-style " GMT+0500" suffix from device strings before parsing. */
export function normalizeDeviceTimeInput(raw: string): string {
  return raw.trim().split(" GMT")[0].trim();
}

function padTimeToHms(timePart: string): string {
  const withoutMs = timePart.replace(/\.\d+$/, "");
  if (/^\d{1,2}:\d{2}:\d{2}$/.test(withoutMs)) {
    const [h, m, s] = withoutMs.split(":");
    return `${h.padStart(2, "0")}:${m}:${s}`;
  }
  if (/^\d{1,2}:\d{2}$/.test(withoutMs)) {
    const [h, m] = withoutMs.split(":");
    return `${h.padStart(2, "0")}:${m}:00`;
  }
  return withoutMs;
}

function parseNaiveWallClock(
  datePart: string,
  timePart: string,
  timezone: string,
): Date | null {
  try {
    return fromZonedTime(`${datePart}T${padTimeToHms(timePart)}`, timezone);
  } catch {
    return null;
  }
}

/**
 * Parse device-local punch strings using company timezone (never server TZ).
 * Naive wall-clock values (no Z/offset) are interpreted in `timezone`.
 */
export function parseDeviceLocalTimeString(
  localTime: string,
  timezone: string,
): Date | null {
  const trimmed = normalizeDeviceTimeInput(localTime);
  if (!trimmed) return null;

  if (UTC_ISO_SUFFIX.test(trimmed)) {
    const instant = new Date(trimmed);
    return isNaN(instant.getTime()) ? null : instant;
  }

  const naiveMatch = trimmed.match(
    /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?)/,
  );
  if (naiveMatch) {
    return parseNaiveWallClock(naiveMatch[1], naiveMatch[2], timezone);
  }

  const slashMatch = trimmed.match(
    /^(\d{4})\/(\d{2})\/(\d{2})\s+(\d{1,2}:\d{2}(?::\d{2})?)/,
  );
  if (slashMatch) {
    return parseNaiveWallClock(
      `${slashMatch[1]}-${slashMatch[2]}-${slashMatch[3]}`,
      slashMatch[4],
      timezone,
    );
  }

  if (/^\d{10,13}$/.test(trimmed)) {
    const ms =
      trimmed.length === 13
        ? parseInt(trimmed, 10)
        : parseInt(trimmed, 10) * 1000;
    const instant = new Date(ms);
    return isNaN(instant.getTime()) ? null : instant;
  }

  return null;
}

export function reinterpretHostLocalWallAsCompanyInstant(
  hostLocalWall: Date,
  timezone: string,
): Date {
  const y = hostLocalWall.getFullYear();
  const mo = String(hostLocalWall.getMonth() + 1).padStart(2, "0");
  const d = String(hostLocalWall.getDate()).padStart(2, "0");
  const h = String(hostLocalWall.getHours()).padStart(2, "0");
  const mi = String(hostLocalWall.getMinutes()).padStart(2, "0");
  const s = String(hostLocalWall.getSeconds()).padStart(2, "0");
  return fromZonedTime(`${y}-${mo}-${d}T${h}:${mi}:${s}`, timezone);
}

/**
 * Normalize ZKTeco / node-zklib punch times (Date, epoch, or string) to a UTC instant.
 * Date values are treated as host-local wall clock (node-zklib), not true UTC instants.
 */
export function coerceDevicePunchInstant(
  value: unknown,
  timezone: string = DEFAULT_COMPANY_TIMEZONE,
): Date | null {
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return null;
    return reinterpretHostLocalWallAsCompanyInstant(value, timezone);
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value < 1e12 ? value * 1000 : value;
    const instant = new Date(ms);
    return isNaN(instant.getTime()) ? null : instant;
  }

  const rawTime = String(value ?? "").trim();
  if (!rawTime) return null;

  const parsed = parseDeviceLocalTimeString(rawTime, timezone);
  if (parsed) return parsed;

  const fallback = new Date(normalizeDeviceTimeInput(rawTime));
  return isNaN(fallback.getTime()) ? null : fallback;
}

/**
 * UTC-server bug: device wall clock was stored as a UTC instant (e.g. 10:54Z instead of 05:54Z).
 * Reinterpret the UTC date/time digits as company-local wall clock.
 */
export function correctWallClockMisstoredUtcInstant(
  instant: Date,
  timezone: string,
): Date {
  const utcWall = formatInTimeZone(instant, "UTC", "yyyy-MM-dd HH:mm:ss");
  return fromZonedTime(utcWall.replace(" ", "T"), timezone);
}

/** Heuristic for punches ingested before the wall-clock parser fix on UTC servers. */
export function isLikelyWallClockStoredAsUtc(
  instant: Date,
  timezone: string,
): boolean {
  const utcHour = parseInt(formatInTimeZone(instant, "UTC", "H"), 10);
  const tzHour = parseInt(formatInTimeZone(instant, timezone, "H"), 10);
  let hourDiff = tzHour - utcHour;
  if (hourDiff < 0) hourDiff += 24;
  return hourDiff >= 4 && hourDiff <= 6 && utcHour >= 8 && utcHour <= 12;
}

export function holidayDateKey(date: Date, timezone: string): string {
  return formatInTimeZone(date, timezone, "yyyy-MM-dd");
}
