/**
 * Ported from staffsynth-front/server/services/shift-window-service.ts
 * Night-shift logical work date + shift window bounds (PostgreSQL backend).
 */

import { fromZonedTime, formatInTimeZone } from "date-fns-tz";
import { DEFAULT_BUFFERS } from "./shift-punch-classifier";

export interface ShiftTimingInput {
  startTime: string;
  endTime: string;
  crossesMidnight?: boolean;
  earlyClockInBuffer?: number;
  lateClockOutBuffer?: number;
  maxShiftDurationHours?: number;
}

export interface ShiftWindowResult {
  shiftStart: Date;
  shiftEnd: Date;
  workDateKey: string;
  graceInMinutes: number;
  graceOutMinutes: number;
}

function normalizeTimeStr(t: string): string {
  const parts = t.split(":");
  if (parts.length === 2) return `${t}:00`;
  return t.slice(0, 8);
}

function timeToMinutes(time: string): number {
  const [h, m] = normalizeTimeStr(time).split(":").map((v) => parseInt(v, 10));
  return h * 60 + m;
}

function doesShiftCrossMidnightSync(startTime: string, endTime: string): boolean {
  return timeToMinutes(endTime) <= timeToMinutes(startTime);
}

export function previousDateStr(dateStr: string, timezone: string): string {
  const noon = fromZonedTime(`${dateStr}T12:00:00`, timezone);
  return formatInTimeZone(
    new Date(noon.getTime() - 86_400_000),
    timezone,
    "yyyy-MM-dd",
  );
}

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

function resolveWindowEndForWorkDate(
  windowStart: Date,
  windowEnd: Date,
  graceOutMinutes: number,
  maxShiftDurationHours?: number,
): Date {
  const graceEnd = new Date(windowEnd.getTime() + graceOutMinutes * 60_000);
  if (!maxShiftDurationHours || maxShiftDurationHours <= 0) {
    return graceEnd;
  }

  const maxDurationEnd = new Date(
    windowStart.getTime() + maxShiftDurationHours * 3_600_000,
  );
  return maxDurationEnd > graceEnd ? maxDurationEnd : graceEnd;
}

export function resolveLogicalWorkDateKey(
  punchUTC: Date,
  timezone: string,
  timing: ShiftTimingInput,
): string {
  const punchDateStr = formatInTimeZone(punchUTC, timezone, "yyyy-MM-dd");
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
    const extendedWindowEnd = resolveWindowEndForWorkDate(
      windowStart,
      windowEnd,
      graceOut,
      timing.maxShiftDurationHours,
    );
    if (isPunchWithinShiftWindow(punchUTC, windowStart, extendedWindowEnd, graceIn, 0)) {
      return anchor;
    }
  }

  return punchDateStr;
}

export function getShiftWindowForPunch(
  punchUTC: Date,
  shift: {
    startTime: string;
    endTime: string;
    crossesMidnight?: boolean;
    clockInLateMargin?: number;
    clockOutEarlyMargin?: number;
  } | null,
  timezone: string,
  defaults?: { startTime?: string; endTime?: string },
  options?: { maxShiftDurationHours?: number },
): ShiftWindowResult {
  const shiftStartTime = shift?.startTime ?? defaults?.startTime ?? "09:00:00";
  const shiftEndTime = shift?.endTime ?? defaults?.endTime ?? "18:00:00";
  const graceIn = shift?.clockInLateMargin ?? DEFAULT_BUFFERS.earlyClockInBuffer;
  const graceOut = shift?.clockOutEarlyMargin ?? DEFAULT_BUFFERS.lateClockOutBuffer;

  const crossesMidnight =
    shift?.crossesMidnight === true
      ? true
      : shift?.crossesMidnight === false
        ? false
        : doesShiftCrossMidnightSync(shiftStartTime, shiftEndTime);

  const timing: ShiftTimingInput = {
    startTime: shiftStartTime.slice(0, 5),
    endTime: shiftEndTime.slice(0, 5),
    crossesMidnight,
    earlyClockInBuffer: graceIn,
    lateClockOutBuffer: graceOut,
    maxShiftDurationHours: options?.maxShiftDurationHours,
  };

  const workDateKey = resolveLogicalWorkDateKey(punchUTC, timezone, timing);
  const { windowStart, windowEnd } = buildShiftWindowBounds(
    workDateKey,
    shiftStartTime,
    shiftEndTime,
    crossesMidnight,
    timezone,
  );

  return {
    shiftStart: windowStart,
    shiftEnd: windowEnd,
    workDateKey,
    graceInMinutes: graceIn,
    graceOutMinutes: graceOut,
  };
}
