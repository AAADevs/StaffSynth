/**
 * Ported from staffsynth-front/server/services/shift-punch-classifier.ts
 * Shift-based CLOCK_IN / CLOCK_OUT classification (no Mongo dependencies).
 */

import { formatInTimeZone } from "date-fns-tz";

export type PunchClassification = "CLOCK_IN" | "CLOCK_OUT" | "UNCLASSIFIED";

export interface ShiftConfig {
  startTime: string;
  endTime: string;
  crossesMidnight?: boolean;
  earlyClockInBuffer?: number;
  lateClockInBuffer?: number;
  earlyClockOutBuffer?: number;
  lateClockOutBuffer?: number;
}

export interface CurrentDayState {
  hasClockIn: boolean;
  hasClockOut: boolean;
}

export interface ClassificationResult {
  classification: PunchClassification;
  punchMinutesLocal: number;
  shiftStartMinutes: number;
  shiftEndMinutes: number;
  inStartWindow: boolean;
  inEndWindow: boolean;
  reason: string;
}

export const DEFAULT_BUFFERS = {
  earlyClockInBuffer: 30,
  lateClockInBuffer: 60,
  earlyClockOutBuffer: 30,
  lateClockOutBuffer: 120,
};

export const DEFAULT_SHIFT: ShiftConfig = {
  startTime: "09:00",
  endTime: "18:00",
  crossesMidnight: false,
  ...DEFAULT_BUFFERS,
};

export function timeStringToMinutes(time: string): number {
  if (!time || !/^\d{1,2}:\d{2}/.test(time)) {
    throw new Error(`Invalid time format: "${time}". Expected HH:mm`);
  }
  const [hours, minutes] = time.split(":").map((v) => parseInt(v, 10));
  return hours * 60 + minutes;
}

export function getPunchMinutesInTimezone(
  punchTimeUTC: Date,
  timezone: string,
): number {
  const localStr = formatInTimeZone(punchTimeUTC, timezone, "HH:mm");
  return timeStringToMinutes(localStr);
}

function isInWindow(minutes: number, start: number, end: number): boolean {
  if (start <= end) {
    return minutes >= start && minutes <= end;
  }
  return minutes >= start || minutes <= end;
}

export function classifyPunch(
  punchTimeUTC: Date,
  timezone: string,
  shift: ShiftConfig,
  currentState: CurrentDayState = { hasClockIn: false, hasClockOut: false },
): ClassificationResult {
  const earlyIn = shift.earlyClockInBuffer ?? DEFAULT_BUFFERS.earlyClockInBuffer;
  const lateIn = shift.lateClockInBuffer ?? DEFAULT_BUFFERS.lateClockInBuffer;
  const earlyOut = shift.earlyClockOutBuffer ?? DEFAULT_BUFFERS.earlyClockOutBuffer;
  const lateOut = shift.lateClockOutBuffer ?? DEFAULT_BUFFERS.lateClockOutBuffer;

  const shiftStartMinutes = timeStringToMinutes(shift.startTime);
  const shiftEndMinutes = timeStringToMinutes(shift.endTime);
  const punchMinutesLocal = getPunchMinutesInTimezone(punchTimeUTC, timezone);

  const startWindowFrom = (shiftStartMinutes - earlyIn + 1440) % 1440;
  const startWindowTo = (shiftStartMinutes + lateIn) % 1440;
  const endWindowFrom = (shiftEndMinutes - earlyOut + 1440) % 1440;
  const endWindowTo = (shiftEndMinutes + lateOut) % 1440;

  const inStartWindow = isInWindow(punchMinutesLocal, startWindowFrom, startWindowTo);
  const inEndWindow = isInWindow(punchMinutesLocal, endWindowFrom, endWindowTo);

  if (inStartWindow && inEndWindow) {
    if (!currentState.hasClockIn) {
      return {
        classification: "CLOCK_IN",
        punchMinutesLocal,
        shiftStartMinutes,
        shiftEndMinutes,
        inStartWindow,
        inEndWindow,
        reason: "Both windows match; no clock-in yet → CLOCK_IN",
      };
    }
    if (currentState.hasClockIn && !currentState.hasClockOut) {
      return {
        classification: "CLOCK_OUT",
        punchMinutesLocal,
        shiftStartMinutes,
        shiftEndMinutes,
        inStartWindow,
        inEndWindow,
        reason: "Both windows match; clock-in exists → CLOCK_OUT",
      };
    }
    return {
      classification: "UNCLASSIFIED",
      punchMinutesLocal,
      shiftStartMinutes,
      shiftEndMinutes,
      inStartWindow,
      inEndWindow,
      reason: "Both windows match; already clocked out — extra punch",
    };
  }

  if (inStartWindow) {
    return {
      classification: "CLOCK_IN",
      punchMinutesLocal,
      shiftStartMinutes,
      shiftEndMinutes,
      inStartWindow,
      inEndWindow,
      reason: "In shift start window → CLOCK_IN",
    };
  }

  if (inEndWindow) {
    return {
      classification: "CLOCK_OUT",
      punchMinutesLocal,
      shiftStartMinutes,
      shiftEndMinutes,
      inStartWindow,
      inEndWindow,
      reason: "In shift end window → CLOCK_OUT",
    };
  }

  if (currentState.hasClockIn && !currentState.hasClockOut) {
    return {
      classification: "CLOCK_OUT",
      punchMinutesLocal,
      shiftStartMinutes,
      shiftEndMinutes,
      inStartWindow,
      inEndWindow,
      reason:
        "Outside both windows; clock-in exists with no clock-out → CLOCK_OUT (overtime)",
    };
  }

  return {
    classification: "UNCLASSIFIED",
    punchMinutesLocal,
    shiftStartMinutes,
    shiftEndMinutes,
    inStartWindow,
    inEndWindow,
    reason: `Punch falls outside shift windows`,
  };
}

export function buildShiftConfig(
  dbShift: {
    startTime?: string;
    endTime?: string;
    crossesMidnight?: boolean;
    clockInLateMargin?: number;
    clockOutEarlyMargin?: number;
    earlyClockInBuffer?: number;
    lateClockInBuffer?: number;
    earlyClockOutBuffer?: number;
    lateClockOutBuffer?: number;
  } | null,
  companyDefaults: { defaultShiftStartTime?: string; defaultShiftEndTime?: string } = {},
): ShiftConfig {
  const startTime =
    dbShift?.startTime?.slice(0, 5) ||
    companyDefaults.defaultShiftStartTime?.slice(0, 5) ||
    DEFAULT_SHIFT.startTime;
  const endTime =
    dbShift?.endTime?.slice(0, 5) ||
    companyDefaults.defaultShiftEndTime?.slice(0, 5) ||
    DEFAULT_SHIFT.endTime;

  return {
    startTime,
    endTime,
    crossesMidnight:
      dbShift?.crossesMidnight ??
      timeStringToMinutes(endTime) <= timeStringToMinutes(startTime),
    earlyClockInBuffer:
      dbShift?.earlyClockInBuffer ?? DEFAULT_BUFFERS.earlyClockInBuffer,
    lateClockInBuffer:
      dbShift?.clockInLateMargin ??
      dbShift?.lateClockInBuffer ??
      DEFAULT_BUFFERS.lateClockInBuffer,
    earlyClockOutBuffer:
      dbShift?.clockOutEarlyMargin ??
      dbShift?.earlyClockOutBuffer ??
      DEFAULT_BUFFERS.earlyClockOutBuffer,
    lateClockOutBuffer:
      dbShift?.lateClockOutBuffer ?? DEFAULT_BUFFERS.lateClockOutBuffer,
  };
}
