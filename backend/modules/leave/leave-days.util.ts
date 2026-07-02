import { formatInTimeZone } from "date-fns-tz";
import {
  buildWorkingDayIndexSet,
  listWorkingDateKeysInRange,
  resolveWorkingDays,
} from "../../src/attendance/working-days.util";

export type HolidayDateRange = {
  startDate: Date;
  endDate: Date | null;
};

/** True when dateKey (yyyy-MM-dd) falls within a company holiday range. */
export function isDateKeyOnHoliday(
  dateKey: string,
  holidays: HolidayDateRange[],
): boolean {
  return holidays.some((holiday) => {
    const startStr = holiday.startDate.toISOString().split("T")[0];
    const endStr = holiday.endDate
      ? holiday.endDate.toISOString().split("T")[0]
      : startStr;
    return dateKey >= startStr && dateKey <= endStr;
  });
}

export type CountableLeaveDaysInput = {
  startDate: Date;
  endDate: Date;
  timezone: string;
  workingDays?: Record<string, boolean> | null;
  holidays?: HolidayDateRange[];
};

export type CountableLeaveDaysResult = {
  totalDays: number;
  workDateKeys: string[];
};

/**
 * Count leave days as company working days in range, excluding holidays.
 * Matches payroll snapshot working-day semantics.
 */
export function computeCountableLeaveDays(
  input: CountableLeaveDaysInput,
): CountableLeaveDaysResult {
  const { startDate, endDate, timezone, workingDays, holidays = [] } = input;

  if (startDate > endDate) {
    throw new Error("End date must be on or after start date.");
  }

  const workingDayIndexSet = buildWorkingDayIndexSet(
    resolveWorkingDays({ workingDays }),
  );
  const startKey = formatInTimeZone(startDate, timezone, "yyyy-MM-dd");
  const endKey = formatInTimeZone(endDate, timezone, "yyyy-MM-dd");

  const workingKeys = listWorkingDateKeysInRange(
    startKey,
    endKey,
    timezone,
    workingDayIndexSet,
  );
  const workDateKeys = workingKeys.filter(
    (key) => !isDateKeyOnHoliday(key, holidays),
  );

  return {
    totalDays: workDateKeys.length,
    workDateKeys,
  };
}
