/**
 * Shift Window Service
 * Determines shift windows for attendance grouping.
 * Groups attendance by shift boundaries instead of calendar dates.
 *
 * Night shifts (e.g. 21:00 → 05:00) use the shift START calendar day as the
 * logical work date. Punches after midnight (e.g. 03:00) stay under that
 * same work date — they are not split onto the next calendar day.
 */

import { storage } from '../storage';
import { policyResolverService } from './policy-resolver-service';
import type { Shift } from '@shared/schema';
import { fromZonedTime, formatInTimeZone } from 'date-fns-tz';
import { getDateKey } from '../utils/date-key';
import { DEFAULT_BUFFERS } from './shift-punch-classifier';

export interface ShiftWindow {
  shiftStart: Date;
  shiftEnd: Date;
  windowKey: string;
  shiftStartDatetime: Date;
  shiftEndDatetime: Date;
  /** Policy-resolved work date = local midnight of the shift anchor day (UTC) */
  workDate: Date;
}

export interface ShiftTimingInput {
  startTime: string;
  endTime: string;
  crossesMidnight?: boolean;
  earlyClockInBuffer?: number;
  lateClockOutBuffer?: number;
}

/** Normalize time string to "HH:MM:SS" format */
function normalizeTimeStr(t: string): string {
  const parts = t.split(':');
  if (parts.length === 2) return `${t}:00`;
  return t.slice(0, 8);
}

function timeToMinutes(time: string): number {
  const [h, m] = normalizeTimeStr(time).split(':').map((v) => parseInt(v, 10));
  return h * 60 + m;
}

function doesShiftCrossMidnightSync(startTime: string, endTime: string): boolean {
  return timeToMinutes(endTime) <= timeToMinutes(startTime);
}

/** Previous calendar day string in company timezone (YYYY-MM-DD). */
export function previousDateStr(dateStr: string, timezone: string): string {
  const noon = fromZonedTime(`${dateStr}T12:00:00`, timezone);
  return formatInTimeZone(
    new Date(noon.getTime() - 86_400_000),
    timezone,
    'yyyy-MM-dd',
  );
}

/** Build UTC shift bounds for a given anchor date (shift start day). */
export function buildShiftWindowBounds(
  anchorDateStr: string,
  shiftStartTime: string,
  shiftEndTime: string,
  crossesMidnight: boolean,
  timezone: string,
): { windowStart: Date; windowEnd: Date } {
  const windowStart = fromZonedTime(
    `${anchorDateStr}T${normalizeTimeStr(shiftStartTime)}`,
    timezone,
  );

  let windowEnd = fromZonedTime(
    `${anchorDateStr}T${normalizeTimeStr(shiftEndTime)}`,
    timezone,
  );

  if (crossesMidnight) {
    windowEnd = new Date(windowEnd.getTime() + 86_400_000);
  }

  return { windowStart, windowEnd };
}

export function isPunchWithinShiftWindow(
  punchUTC: Date,
  windowStart: Date,
  windowEnd: Date,
  graceInMinutes: number,
  graceOutMinutes: number,
): boolean {
  const start = new Date(windowStart.getTime() - graceInMinutes * 60_000);
  const end = new Date(windowEnd.getTime() + graceOutMinutes * 60_000);
  return punchUTC >= start && punchUTC <= end;
}

/**
 * Resolve the logical work-date key (YYYY-MM-DD) for a punch.
 * For overnight shifts, post-midnight punches map to the previous calendar day
 * (the day the shift started).
 */
export function resolveLogicalWorkDateKey(
  punchUTC: Date,
  timezone: string,
  timing: ShiftTimingInput,
): string {
  const punchDateStr = formatInTimeZone(punchUTC, timezone, 'yyyy-MM-dd');

  const crossesMidnight =
    timing.crossesMidnight === true
      ? true
      : doesShiftCrossMidnightSync(timing.startTime, timing.endTime);

  if (!crossesMidnight) {
    return punchDateStr;
  }

  const graceIn = timing.earlyClockInBuffer ?? DEFAULT_BUFFERS.earlyClockInBuffer;
  const graceOut = timing.lateClockOutBuffer ?? DEFAULT_BUFFERS.lateClockOutBuffer;

  const candidates = [punchDateStr, previousDateStr(punchDateStr, timezone)];

  for (const anchor of candidates) {
    const { windowStart, windowEnd } = buildShiftWindowBounds(
      anchor,
      timing.startTime,
      timing.endTime,
      true,
      timezone,
    );

    if (isPunchWithinShiftWindow(punchUTC, windowStart, windowEnd, graceIn, graceOut)) {
      return anchor;
    }
  }

  return punchDateStr;
}

export function resolveLogicalWorkDate(
  punchUTC: Date,
  timezone: string,
  timing: ShiftTimingInput,
): Date {
  const key = resolveLogicalWorkDateKey(punchUTC, timezone, timing);
  return fromZonedTime(`${key}T00:00:00`, timezone);
}

class ShiftWindowService {
  /**
   * Get shift window for a punch time.
   * All returned Date values are true UTC timestamps.
   */
  async getShiftWindow(
    clockIn: Date,
    shift: Shift | null,
    companyId: string,
    employeeId: number,
    prefetchedSettings?: { timezone?: string } | null,
  ): Promise<ShiftWindow> {
    const settings = prefetchedSettings ?? await storage.getCompanySettings(companyId);
    const timezone = settings?.timezone || 'UTC';

    let shiftStartTime: string;
    let shiftEndTime: string;
    let crossesMidnightFlag: boolean | undefined;
    let graceIn = DEFAULT_BUFFERS.earlyClockInBuffer;
    let graceOut = DEFAULT_BUFFERS.lateClockOutBuffer;

    if (shift) {
      shiftStartTime = shift.startTime;
      shiftEndTime = shift.endTime;
      crossesMidnightFlag = shift.crossesMidnight ?? undefined;
      graceIn = (shift as any).clockInLateMargin ?? graceIn;
      graceOut = (shift as any).lateClockOutBuffer ?? (shift as any).clockOutEarlyMargin ?? graceOut;
    } else {
      const defaultShift = await policyResolverService.getDefaultShiftBoundaries(companyId);
      shiftStartTime = defaultShift.startTime;
      shiftEndTime = defaultShift.endTime;
    }

    const crossesMidnight =
      crossesMidnightFlag === true
        ? true
        : crossesMidnightFlag === false
          ? false
          : await policyResolverService.doesShiftCrossMidnight(shiftStartTime, shiftEndTime);

    const timing: ShiftTimingInput = {
      startTime: shiftStartTime,
      endTime: shiftEndTime,
      crossesMidnight,
      earlyClockInBuffer: graceIn,
      lateClockOutBuffer: graceOut,
    };

    const anchorDateStr = resolveLogicalWorkDateKey(clockIn, timezone, timing);
    const { windowStart, windowEnd } = buildShiftWindowBounds(
      anchorDateStr,
      shiftStartTime,
      shiftEndTime,
      crossesMidnight,
      timezone,
    );

    const workDate = fromZonedTime(`${anchorDateStr}T00:00:00`, timezone);
    const windowKey = `${employeeId}-${windowStart.toISOString()}`;

    return {
      shiftStart: windowStart,
      shiftEnd: windowEnd,
      windowKey,
      shiftStartDatetime: windowStart,
      shiftEndDatetime: windowEnd,
      workDate,
    };
  }

  async getShiftWindowKey(
    clockIn: Date,
    shift: Shift | null,
    companyId: string,
    employeeId: number,
    windowStart?: Date,
  ): Promise<string> {
    if (windowStart) {
      return `${employeeId}-${windowStart.toISOString()}`;
    }

    const window = await this.getShiftWindow(clockIn, shift, companyId, employeeId);
    return window.windowKey;
  }

  async isClockOutInSameWindow(
    clockIn: Date,
    clockOut: Date,
    shift: Shift | null,
    companyId: string,
    employeeId: number,
  ): Promise<boolean> {
    const window = await this.getShiftWindow(clockIn, shift, companyId, employeeId);
    return clockOut >= window.shiftStart && clockOut <= window.shiftEnd;
  }

  getShiftWindowKeySync(
    clockIn: Date,
    employeeId: number,
    windowStart?: Date,
  ): string {
    if (windowStart) {
      return `${employeeId}-${windowStart.toISOString()}`;
    }

    const dateKey = getDateKey(clockIn);
    return `${employeeId}-${dateKey}`;
  }

  getDefaultShiftWindow(
    punchTimeUTC: Date,
    companyTimezone: string = 'UTC',
  ): { startUTC: Date; endUTC: Date; graceInMinutes: number; graceOutMinutes: number } {
    const DEFAULT_GRACE_MINUTES = 15;
    const dateStr = formatInTimeZone(punchTimeUTC, companyTimezone, 'yyyy-MM-dd');
    const startUTC = fromZonedTime(`${dateStr}T09:00:00`, companyTimezone);
    const endUTC = fromZonedTime(`${dateStr}T18:00:00`, companyTimezone);

    return {
      startUTC,
      endUTC,
      graceInMinutes: DEFAULT_GRACE_MINUTES,
      graceOutMinutes: DEFAULT_GRACE_MINUTES,
    };
  }
}

export const shiftWindowService = new ShiftWindowService();
