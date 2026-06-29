/**
 * Ported from staffsynth-front/server/models/attendance-engine.ts
 * Punch state machine — no Mongo/Mongoose dependencies.
 */

export type AttendanceState = "NONE" | "IN" | "OUT" | "CLOSED";

export interface PunchFlags {
  LATE?: boolean;
  EARLY_EXIT?: boolean;
  DUPLICATE?: boolean;
  MISSING_OUT?: boolean;
  OT?: boolean;
  MANUAL?: boolean;
  AUTO_CLOSED_STUCK?: boolean;
  SESSION_CONFLICT?: boolean;
}

export interface AttendanceDayState {
  state: AttendanceState;
  clockIn: Date | null;
  clockOut: Date | null;
  workMinutes: number;
  flags?: PunchFlags;
  lastPunchAt: Date | null;
}

export interface ShiftWindow {
  startUTC: Date;
  endUTC: Date;
  graceInMinutes: number;
  graceOutMinutes: number;
  otAllowanceMinutes?: number;
}

export interface ProcessPunchOptions {
  shiftWindow: ShiftWindow;
  duplicateWindowMinutes?: number;
  maxShiftDurationHours?: number;
  manualOverride?: boolean;
}

export interface ProcessPunchResult {
  success: boolean;
  state: AttendanceState;
  clockIn: Date | null;
  clockOut: Date | null;
  workMinutes: number;
  flags: PunchFlags;
  ignored: boolean;
  ignoredReason: string | null;
  message: string;
}

export const ATTENDANCE_CONSTANTS = {
  PRESENT_MIN_MINUTES: 7 * 60,
  HALFDAY_MIN_MINUTES: 5 * 60,
  DUPLICATE_PUNCH_WINDOW_MINUTES: 2,
  MAX_SHIFT_MINUTES: 16 * 60,
} as const;

const VALID_TRANSITIONS: Record<AttendanceState, AttendanceState[]> = {
  NONE: ["IN", "OUT"],
  IN: ["OUT", "CLOSED"],
  OUT: ["IN", "CLOSED"],
  CLOSED: [],
};

export function isValidTransition(from: AttendanceState, to: AttendanceState): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

export function processPunch(
  timestamp: Date,
  currentState: AttendanceDayState | null,
  options: ProcessPunchOptions,
): ProcessPunchResult {
  const { shiftWindow, manualOverride } = options;
  const duplicateWindow =
    options.duplicateWindowMinutes ??
    ATTENDANCE_CONSTANTS.DUPLICATE_PUNCH_WINDOW_MINUTES;
  const maxShiftMinutes =
    options.maxShiftDurationHours != null
      ? Math.round(options.maxShiftDurationHours * 60)
      : ATTENDANCE_CONSTANTS.MAX_SHIFT_MINUTES;

  const flags: PunchFlags = { ...(currentState?.flags ?? {}) };
  const currentStateVal: AttendanceState = currentState?.state || "NONE";

  if (currentStateVal === "CLOSED") {
    return {
      success: false,
      state: "CLOSED",
      clockIn: currentState?.clockIn || null,
      clockOut: currentState?.clockOut || null,
      workMinutes: currentState?.workMinutes || 0,
      flags: currentState?.flags || {},
      ignored: true,
      ignoredReason: "Day is CLOSED",
      message: "Day locked",
    };
  }

  if (currentState?.lastPunchAt && !manualOverride) {
    const diff = timestamp.getTime() - currentState.lastPunchAt.getTime();
    if (diff < duplicateWindow * 60_000) {
      flags.DUPLICATE = true;
      return {
        success: false,
        state: currentStateVal,
        clockIn: currentState.clockIn,
        clockOut: currentState.clockOut,
        workMinutes: currentState.workMinutes,
        flags,
        ignored: true,
        ignoredReason: "Duplicate punch",
        message: "Duplicate ignored",
      };
    }
  }

  if (currentState?.state === "IN" && currentState.lastPunchAt) {
    const openMinutes =
      (timestamp.getTime() - currentState.lastPunchAt.getTime()) / 60000;
    if (openMinutes > maxShiftMinutes) {
      flags.AUTO_CLOSED_STUCK = true;
      return {
        success: true,
        state: "OUT",
        clockIn: currentState.clockIn,
        clockOut: timestamp,
        workMinutes: Math.min(
          (currentState.workMinutes || 0) + Math.floor(openMinutes),
          maxShiftMinutes,
        ),
        flags,
        ignored: false,
        ignoredReason: null,
        message: "Auto closed stuck session",
      };
    }
  }

  let punchType: "IN" | "OUT";
  if (currentStateVal === "NONE") {
    punchType = "IN";
  } else if (currentStateVal === "IN") {
    punchType = "OUT";
  } else {
    punchType = "IN";
  }

  const clockInWindowStart = new Date(
    shiftWindow.startUTC.getTime() - shiftWindow.graceInMinutes * 60000,
  );
  const clockInLateCutoff = new Date(
    shiftWindow.startUTC.getTime() + shiftWindow.graceInMinutes * 60000,
  );
  const clockOutWindowStart = new Date(shiftWindow.endUTC.getTime() - 2 * 3600000);
  const clockOutWindowEnd = shiftWindow.otAllowanceMinutes
    ? new Date(
        shiftWindow.endUTC.getTime() +
          (shiftWindow.graceOutMinutes + shiftWindow.otAllowanceMinutes) * 60000,
      )
    : new Date(shiftWindow.endUTC.getTime() + shiftWindow.graceOutMinutes * 60000);

  if (punchType === "IN") {
    if (timestamp < clockInWindowStart) {
      flags.EARLY_EXIT = true;
      return {
        success: false,
        state: currentStateVal,
        clockIn: currentState?.clockIn || null,
        clockOut: currentState?.clockOut || null,
        workMinutes: currentState?.workMinutes || 0,
        flags,
        ignored: true,
        ignoredReason: "Too early",
        message: "Invalid IN",
      };
    }
    if (timestamp > clockInLateCutoff) {
      flags.LATE = true;
    }
  }

  if (punchType === "OUT") {
    if (timestamp < clockOutWindowStart) {
      flags.EARLY_EXIT = true;
    }
    if (timestamp > clockOutWindowEnd) {
      flags.OT = true;
    }
  }

  const newState: AttendanceState = punchType === "IN" ? "IN" : "OUT";
  if (!isValidTransition(currentStateVal, newState)) {
    flags.SESSION_CONFLICT = true;
    return {
      success: false,
      state: currentStateVal,
      clockIn: currentState?.clockIn || null,
      clockOut: currentState?.clockOut || null,
      workMinutes: currentState?.workMinutes || 0,
      flags,
      ignored: true,
      ignoredReason: "Invalid transition",
      message: "Invalid sequence",
    };
  }

  let newClockIn = currentState?.clockIn || null;
  let newClockOut = currentState?.clockOut || null;
  let newWorkMinutes = currentState?.workMinutes || 0;

  if (punchType === "IN" && !newClockIn) {
    newClockIn = timestamp;
  }

  if (punchType === "OUT" && currentStateVal === "IN") {
    const sessionStart = currentState?.clockIn || null;
    if (sessionStart && timestamp > sessionStart) {
      const mins = Math.floor((timestamp.getTime() - sessionStart.getTime()) / 60000);
      if (mins < 1) {
        flags.DUPLICATE = true;
        return {
          success: false,
          state: currentStateVal,
          clockIn: newClockIn,
          clockOut: currentState?.clockOut || null,
          workMinutes: currentState?.workMinutes || 0,
          flags,
          ignored: true,
          ignoredReason: "Invalid duration",
          message: "Bad OUT",
        };
      }
      newClockOut = timestamp;
      newWorkMinutes += mins;
      newWorkMinutes = Math.min(newWorkMinutes, maxShiftMinutes);
    } else {
      flags.MISSING_OUT = true;
    }
  } else if (punchType === "OUT" && !newClockOut) {
    newClockOut = timestamp;
  }

  if (manualOverride) {
    flags.MANUAL = true;
  }

  return {
    success: true,
    state: newState,
    clockIn: newClockIn,
    clockOut: newClockOut,
    workMinutes: newWorkMinutes,
    flags,
    ignored: false,
    ignoredReason: null,
    message: `Processed (${punchType})`,
  };
}

export function computeAttendanceStatus(
  workMinutes: number,
  thresholds?: { presentMinMinutes?: number; halfdayMinMinutes?: number },
): "present" | "halfday" | "absent" {
  const presentMin =
    thresholds?.presentMinMinutes ?? ATTENDANCE_CONSTANTS.PRESENT_MIN_MINUTES;
  const halfdayMin =
    thresholds?.halfdayMinMinutes ?? ATTENDANCE_CONSTANTS.HALFDAY_MIN_MINUTES;
  if (workMinutes >= presentMin) return "present";
  if (workMinutes >= halfdayMin) return "halfday";
  return "absent";
}
