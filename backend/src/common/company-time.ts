import { parse } from "date-fns";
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

/** Parse device-local punch strings using company timezone (not server TZ). */
export function parseDeviceLocalTimeString(
  localTime: string,
  timezone: string,
): Date | null {
  const trimmed = localTime.trim();
  const formats = [
    "yyyy-MM-dd HH:mm:ss",
    "yyyy-MM-dd HH:mm",
    "yyyy/MM/dd HH:mm:ss",
  ];
  for (const fmt of formats) {
    try {
      const local = parse(trimmed, fmt, new Date());
      if (!isNaN(local.getTime())) {
        return fromZonedTime(local, timezone);
      }
    } catch {
      // try next format
    }
  }
  const d = new Date(trimmed);
  return isNaN(d.getTime()) ? null : d;
}

export function holidayDateKey(date: Date, timezone: string): string {
  return formatInTimeZone(date, timezone, "yyyy-MM-dd");
}
