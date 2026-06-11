/**
 * Shift Punch Classifier
 *
 * Takes a raw biometric punch (just an employee + a UTC timestamp) and decides
 * whether it represents a CLOCK_IN or CLOCK_OUT based on the employee's shift.
 *
 * This replaces the device-dependent "state" field that was unreliable. The
 * server is now the authority on what a punch means, not the device.
 *
 * CLASSIFICATION ALGORITHM:
 *
 *   For an employee with shift 09:00–18:00 and ±30 min buffers:
 *
 *     SHIFT START WINDOW: 08:30 → 10:00  (start - earlyBuffer to start + lateBuffer)
 *     SHIFT END WINDOW:   17:30 → 20:00  (end - earlyBuffer to end + lateBuffer)
 *
 *     08:52 → falls in start window  → CLOCK_IN
 *     18:10 → falls in end window    → CLOCK_OUT
 *     13:00 → falls in neither       → UNCLASSIFIED (flagged for review)
 *
 *   When the windows OVERLAP (very short shifts), the rule is:
 *     - If employee currently has no clock-in for the day → CLOCK_IN
 *     - If employee currently has a clock-in but no clock-out → CLOCK_OUT
 *
 * NIGHT SHIFTS:
 *   For shifts that cross midnight (e.g. 22:00 → 06:00), the windows wrap
 *   around the day boundary. The classifier handles this by computing the
 *   shift's anchor date and treating the shift as a continuous block.
 */

import { toZonedTime, formatInTimeZone } from "date-fns-tz";

// ============================================================================
// TYPES
// ============================================================================

export type PunchClassification = "CLOCK_IN" | "CLOCK_OUT" | "UNCLASSIFIED";

export interface ShiftConfig {
  startTime: string;            // "HH:mm" format, e.g. "09:00"
  endTime: string;              // "HH:mm" format, e.g. "18:00"
  crossesMidnight?: boolean;    // true if shift wraps past midnight
  earlyClockInBuffer?: number;  // minutes before shift start, default 30
  lateClockInBuffer?: number;   // minutes after shift start, default 60
  earlyClockOutBuffer?: number; // minutes before shift end, default 30
  lateClockOutBuffer?: number;  // minutes after shift end, default 120
}

export interface CurrentDayState {
  hasClockIn: boolean;
  hasClockOut: boolean;
}

export interface ClassificationResult {
  classification: PunchClassification;
  punchMinutesLocal: number;    // minutes since midnight in company TZ
  shiftStartMinutes: number;
  shiftEndMinutes: number;
  inStartWindow: boolean;
  inEndWindow: boolean;
  reason: string;
}

// ============================================================================
// DEFAULTS
// ============================================================================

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

// ============================================================================
// HELPERS
// ============================================================================

/**
 * Converts "HH:mm" string into minutes since midnight.
 * "09:00" → 540, "18:30" → 1110
 */
export function timeStringToMinutes(time: string): number {
  if (!time || !/^\d{1,2}:\d{2}/.test(time)) {
    throw new Error(`Invalid time format: "${time}". Expected HH:mm`);
  }
  const [hours, minutes] = time.split(":").map((v) => parseInt(v, 10));
  return hours * 60 + minutes;
}

/**
 * Converts a UTC Date to minutes since midnight in the given timezone.
 */
export function getPunchMinutesInTimezone(
  punchTimeUTC: Date,
  timezone: string,
): number {
  const localStr = formatInTimeZone(punchTimeUTC, timezone, "HH:mm");
  return timeStringToMinutes(localStr);
}

/**
 * Checks if a minute value falls within [start, end] inclusive,
 * handling wrap-around when end < start (night shifts).
 */
function isInWindow(minutes: number, start: number, end: number): boolean {
  if (start <= end) {
    return minutes >= start && minutes <= end;
  }
  // Wraps around midnight (e.g. 23:00 → 02:00)
  return minutes >= start || minutes <= end;
}

// ============================================================================
// CORE CLASSIFIER
// ============================================================================

/**
 * Classifies a single punch as CLOCK_IN, CLOCK_OUT, or UNCLASSIFIED.
 *
 * @param punchTimeUTC   The raw punch timestamp in UTC
 * @param timezone       The company's IANA timezone (e.g. "Asia/Karachi")
 * @param shift          The employee's shift configuration
 * @param currentState   Current attendance state for the day (used as tiebreaker)
 */
export function classifyPunch(
  punchTimeUTC: Date,
  timezone: string,
  shift: ShiftConfig,
  currentState: CurrentDayState = { hasClockIn: false, hasClockOut: false },
): ClassificationResult {
  // Apply default buffers
  const earlyIn = shift.earlyClockInBuffer ?? DEFAULT_BUFFERS.earlyClockInBuffer;
  const lateIn = shift.lateClockInBuffer ?? DEFAULT_BUFFERS.lateClockInBuffer;
  const earlyOut = shift.earlyClockOutBuffer ?? DEFAULT_BUFFERS.earlyClockOutBuffer;
  const lateOut = shift.lateClockOutBuffer ?? DEFAULT_BUFFERS.lateClockOutBuffer;

  const shiftStartMinutes = timeStringToMinutes(shift.startTime);
  const shiftEndMinutes = timeStringToMinutes(shift.endTime);

  const punchMinutesLocal = getPunchMinutesInTimezone(punchTimeUTC, timezone);

  // Compute classification windows (in minutes since local midnight)
  // Negative or > 1440 is fine — isInWindow handles wrap-around.
  const startWindowFrom = (shiftStartMinutes - earlyIn + 1440) % 1440;
  const startWindowTo = (shiftStartMinutes + lateIn) % 1440;
  const endWindowFrom = (shiftEndMinutes - earlyOut + 1440) % 1440;
  const endWindowTo = (shiftEndMinutes + lateOut) % 1440;

  const inStartWindow = isInWindow(
    punchMinutesLocal,
    startWindowFrom,
    startWindowTo,
  );
  const inEndWindow = isInWindow(
    punchMinutesLocal,
    endWindowFrom,
    endWindowTo,
  );

  // ---- Decision tree ----

  // Both windows match (overlap case — short shifts)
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
    // Already clocked out — extra punch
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

  // Only start window matches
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

  // Only end window matches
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

  // Neither window matches
  // Fallback: if employee has clock-in but no clock-out, treat as CLOCK_OUT
  // (handles long overtime past the late-out buffer)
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

  // Truly orphan punch
  return {
    classification: "UNCLASSIFIED",
    punchMinutesLocal,
    shiftStartMinutes,
    shiftEndMinutes,
    inStartWindow,
    inEndWindow,
    reason: `Punch at ${Math.floor(punchMinutesLocal / 60)
      .toString()
      .padStart(2, "0")}:${(punchMinutesLocal % 60)
      .toString()
      .padStart(2, "0")} falls outside shift windows`,
  };
}

// ============================================================================
// CONVENIENCE WRAPPER
// ============================================================================

/**
 * Builds a ShiftConfig from a database shift row, applying company defaults
 * for any missing fields.
 */
export function buildShiftConfig(
  dbShift: any | null,
  companyDefaults: { defaultShiftStartTime?: string; defaultShiftEndTime?: string } = {},
): ShiftConfig {
  return {
    startTime:
      dbShift?.startTime?.slice(0, 5) ||
      companyDefaults.defaultShiftStartTime ||
      DEFAULT_SHIFT.startTime,
    endTime:
      dbShift?.endTime?.slice(0, 5) ||
      companyDefaults.defaultShiftEndTime ||
      DEFAULT_SHIFT.endTime,
    crossesMidnight:
      dbShift?.crossesMidnight ??
      timeStringToMinutes(
        dbShift?.endTime?.slice(0, 5) || companyDefaults.defaultShiftEndTime || DEFAULT_SHIFT.endTime,
      ) <=
        timeStringToMinutes(
          dbShift?.startTime?.slice(0, 5) || companyDefaults.defaultShiftStartTime || DEFAULT_SHIFT.startTime,
        ),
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
