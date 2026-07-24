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

export interface AttendanceSessionState {
  clockIn: Date;
  clockOut: Date | null;
  workedMinutes: number;
}

export interface AttendanceDayState {
  state: AttendanceState;
  clockIn: Date | null;
  clockOut: Date | null;
  workMinutes: number;
  flags?: PunchFlags;
  sessions?: AttendanceSessionState[];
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
  sessions: AttendanceSessionState[];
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
  const sessions: AttendanceSessionState[] = normalizeSessions(currentState);
  const hasOpenSession = sessions.some((s) => !s.clockOut);
  const currentStateVal: AttendanceState =
    currentState?.state === "CLOSED"
      ? "CLOSED"
      : sessions.length === 0
        ? "NONE"
        : hasOpenSession
          ? "IN"
          : "OUT";

  if (currentStateVal === "CLOSED") {
    return {
      success: false,
      state: "CLOSED",
      clockIn: currentState?.clockIn || null,
      clockOut: currentState?.clockOut || null,
      workMinutes: currentState?.workMinutes || 0,
      flags: currentState?.flags || {},
      sessions,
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
        sessions,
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
      const closedSessions = closeOpenSession(sessions, timestamp, maxShiftMinutes);
      const workMinutes = computeSessionWorkMinutes(closedSessions, maxShiftMinutes);
      return {
        success: true,
        state: "OUT",
        clockIn: closedSessions[0]?.clockIn ?? currentState.clockIn,
        clockOut: timestamp,
        workMinutes,
        flags,
        sessions: closedSessions,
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
    if (sessions.length === 0 && timestamp < clockInWindowStart) {
      flags.EARLY_EXIT = true;
      return {
        success: false,
        state: currentStateVal,
        clockIn: currentState?.clockIn || null,
        clockOut: currentState?.clockOut || null,
        workMinutes: currentState?.workMinutes || 0,
        flags,
        sessions,
        ignored: true,
        ignoredReason: "Too early",
        message: "Invalid IN",
      };
    }
    if (sessions.length === 0 && timestamp > clockInLateCutoff) {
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
      sessions,
      ignored: true,
      ignoredReason: "Invalid transition",
      message: "Invalid sequence",
    };
  }

  let newClockIn = currentState?.clockIn || null;
  let newClockOut = currentState?.clockOut || null;
  let newWorkMinutes = currentState?.workMinutes || 0;
  let newSessions = sessions;

  if (punchType === "IN") {
    newSessions = [
      ...sessions,
      { clockIn: timestamp, clockOut: null, workedMinutes: 0 },
    ];
    if (!newClockIn) {
      newClockIn = timestamp;
    }
    newClockOut = null;
  }

  if (punchType === "OUT" && currentStateVal === "IN") {
    const openSession = [...sessions].reverse().find((s) => !s.clockOut);
    const sessionStart = openSession?.clockIn ?? null;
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
          sessions,
          ignored: true,
          ignoredReason: "Invalid duration",
          message: "Bad OUT",
        };
      }
      newSessions = closeOpenSession(sessions, timestamp, maxShiftMinutes);
      newClockOut = timestamp;
      newWorkMinutes = computeSessionWorkMinutes(newSessions, maxShiftMinutes);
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
    sessions: newSessions,
    ignored: false,
    ignoredReason: null,
    message: `Processed (${punchType})`,
  };
}

function normalizeSessions(
  currentState: AttendanceDayState | null,
): AttendanceSessionState[] {
  const source = currentState?.sessions ?? [];
  const normalized = source
    .filter((s) => s.clockIn instanceof Date && !isNaN(s.clockIn.getTime()))
    .map((s) => {
      const clockOut =
        s.clockOut instanceof Date && !isNaN(s.clockOut.getTime())
          ? s.clockOut
          : null;
      const workedMinutes =
        clockOut && clockOut > s.clockIn
          ? Math.floor((clockOut.getTime() - s.clockIn.getTime()) / 60000)
          : 0;
      return { clockIn: s.clockIn, clockOut, workedMinutes };
    });

  if (normalized.length > 0) return normalized;
  if (!currentState?.clockIn) return [];

  return [
    {
      clockIn: currentState.clockIn,
      clockOut: currentState.clockOut,
      workedMinutes:
        currentState.clockOut && currentState.clockOut > currentState.clockIn
          ? Math.floor(
              (currentState.clockOut.getTime() - currentState.clockIn.getTime()) /
                60000,
            )
          : 0,
    },
  ];
}

function closeOpenSession(
  sessions: AttendanceSessionState[],
  clockOut: Date,
  maxShiftMinutes: number,
): AttendanceSessionState[] {
  let closed = false;
  return sessions.map((session) => {
    if (closed || session.clockOut) return session;
    closed = true;
    const workedMinutes = Math.min(
      Math.max(0, Math.floor((clockOut.getTime() - session.clockIn.getTime()) / 60000)),
      maxShiftMinutes,
    );
    return { ...session, clockOut, workedMinutes };
  });
}

function computeSessionWorkMinutes(
  sessions: AttendanceSessionState[],
  maxShiftMinutes: number,
): number {
  return Math.min(
    sessions.reduce((total, session) => total + Math.max(0, session.workedMinutes), 0),
    maxShiftMinutes,
  );
}

/**
 * Full-day shifts keep company Present/Half-Day minute thresholds.
 * Custom/short shifts (scheduled length below the Present bar) scale those
 * thresholds to the assigned shift so completing the shift counts as Present.
 */
export function resolveStatusThresholds(params: {
  presentMinMinutes?: number;
  halfdayMinMinutes?: number;
  shiftDurationMinutes?: number | null;
  /** Minutes short of full shift still counted as Present (punch/early-out slack). */
  presentCompletionBufferMinutes?: number;
}): { presentMinMinutes: number; halfdayMinMinutes: number } {
  const presentMin =
    params.presentMinMinutes ?? ATTENDANCE_CONSTANTS.PRESENT_MIN_MINUTES;
  const halfdayMin =
    params.halfdayMinMinutes ?? ATTENDANCE_CONSTANTS.HALFDAY_MIN_MINUTES;
  const shiftMinutes = params.shiftDurationMinutes;
  const buffer = Math.max(0, params.presentCompletionBufferMinutes ?? 15);

  if (shiftMinutes == null || shiftMinutes <= 0 || shiftMinutes >= presentMin) {
    return { presentMinMinutes: presentMin, halfdayMinMinutes: halfdayMin };
  }

  const scale = shiftMinutes / presentMin;
  let presentForShift = Math.max(1, shiftMinutes - buffer);
  let halfdayForShift = Math.max(1, Math.round(halfdayMin * scale));

  if (halfdayForShift >= presentForShift) {
    halfdayForShift = Math.max(1, presentForShift - 1);
  }

  return {
    presentMinMinutes: presentForShift,
    halfdayMinMinutes: halfdayForShift,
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
