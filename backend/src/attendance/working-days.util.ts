import { eachDayOfInterval } from "date-fns";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

export type WorkingDaysFlags = {
  monday: boolean;
  tuesday: boolean;
  wednesday: boolean;
  thursday: boolean;
  friday: boolean;
  saturday: boolean;
  sunday: boolean;
};

const DEFAULT_WORKING_DAYS: WorkingDaysFlags = {
  monday: true,
  tuesday: true,
  wednesday: true,
  thursday: true,
  friday: true,
  saturday: false,
  sunday: false,
};

/** Resolve tenant workingDays JSON from settings (defaults Mon–Fri). */
export function resolveWorkingDays(settings?: {
  workingDays?: Record<string, boolean> | null;
}): WorkingDaysFlags {
  const raw = settings?.workingDays;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return {
      monday: raw.monday ?? true,
      tuesday: raw.tuesday ?? true,
      wednesday: raw.wednesday ?? true,
      thursday: raw.thursday ?? true,
      friday: raw.friday ?? true,
      saturday: raw.saturday ?? false,
      sunday: raw.sunday ?? false,
    };
  }
  return { ...DEFAULT_WORKING_DAYS };
}

export function buildWorkingDayIndexSet(flags: WorkingDaysFlags): Set<number> {
  const dayMap: Record<number, keyof WorkingDaysFlags> = {
    0: "sunday",
    1: "monday",
    2: "tuesday",
    3: "wednesday",
    4: "thursday",
    5: "friday",
    6: "saturday",
  };
  const set = new Set<number>();
  for (const [index, name] of Object.entries(dayMap)) {
    if (flags[name]) set.add(Number(index));
  }
  return set;
}

/** True when workDateKey (yyyy-MM-dd) is a configured company working day. */
export function isCompanyWorkingDateKey(
  workDateKey: string,
  timezone: string,
  workingDayIndexSet: Set<number>,
): boolean {
  const dayOfWeekStr = formatInTimeZone(
    fromZonedTime(`${workDateKey}T12:00:00`, timezone),
    timezone,
    "i",
  );
  const isoDay = parseInt(dayOfWeekStr, 10);
  const jsDay = isoDay === 7 ? 0 : isoDay;
  return workingDayIndexSet.has(jsDay);
}

/** Working-day date keys within an inclusive yyyy-MM-dd range. */
export function listWorkingDateKeysInRange(
  startDate: string,
  endDate: string,
  timezone: string,
  workingDayIndexSet: Set<number>,
): string[] {
  const start = fromZonedTime(`${startDate}T12:00:00`, timezone);
  const end = fromZonedTime(`${endDate}T12:00:00`, timezone);
  if (start > end) return [];

  return eachDayOfInterval({ start, end })
    .map((d) => formatInTimeZone(d, timezone, "yyyy-MM-dd"))
    .filter((key) =>
      isCompanyWorkingDateKey(key, timezone, workingDayIndexSet),
    );
}

export function getDayNameForWorkDate(
  workDateStr: string,
  timezone: string,
): string {
  return formatInTimeZone(
    fromZonedTime(`${workDateStr}T12:00:00`, timezone),
    timezone,
    "EEEE",
  ).toLowerCase();
}

/** Shift daysOfWeek check; passes when shift has no days configured. */
export function isShiftDayForDate(
  workDateStr: string,
  timezone: string,
  daysOfWeek?: string[] | null,
): boolean {
  if (!daysOfWeek || daysOfWeek.length === 0) return true;
  const dayName = getDayNameForWorkDate(workDateStr, timezone);
  return daysOfWeek.map((d) => d.toLowerCase()).includes(dayName);
}

/** Company working day AND (optional) employee shift day. */
export function isEmployeeExpectedWorkDay(
  workDateStr: string,
  timezone: string,
  workingDayIndexSet: Set<number>,
  shiftDaysOfWeek?: string[] | null,
): boolean {
  return (
    isCompanyWorkingDateKey(workDateStr, timezone, workingDayIndexSet) &&
    isShiftDayForDate(workDateStr, timezone, shiftDaysOfWeek)
  );
}
