/**
 * Biometric Attendance Engine - MongoDB Schema Definitions
 */

import mongoose, { Schema, Document, Model } from 'mongoose';

/* ============================================================================
   TYPES
============================================================================ */

export type AttendanceState = 'NONE' | 'IN' | 'OUT' | 'CLOSED';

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

export type PunchSource = 'biometric' | 'manual';

export type AttendanceStatus =
  | 'present'
  | 'absent'
  | 'halfday'
  | 'paid_leave';

export type AttendanceSource =
  | 'biometric'
  | 'system'
  | 'manual';

/* ============================================================================
   ATTENDANCE DAY MODEL
============================================================================ */

export interface IAttendanceDay {
  companyId: string;
  employeeId: number;
  workDate: Date;
  state: AttendanceState;
  clockIn: Date | null;
  clockOut: Date | null;
  workMinutes: number;
  status: AttendanceStatus;
  source: AttendanceSource;
  deviceId: string | null;
  flags: PunchFlags;
  lastPunchAt: Date | null;
  isLocked: boolean;
  updatedAt: Date;
  createdAt: Date;
}

export interface IAttendanceDayDocument
  extends IAttendanceDay,
    Document {}

const AttendanceDayEngineSchema =
  new Schema<IAttendanceDayDocument>(
    {
      companyId: { type: String, required: true },

      employeeId: { type: Number, required: true },

      workDate: { type: Date, required: true },

      state: {
        type: String,
        enum: ['NONE', 'IN', 'OUT', 'CLOSED'],
        default: 'NONE',
        required: true,
      },

      clockIn: { type: Date, default: null },

      clockOut: { type: Date, default: null },

      workMinutes: {
        type: Number,
        default: 0,
        min: 0,
      },

      status: {
        type: String,
        enum: ['present', 'absent', 'halfday', 'paid_leave', 'urgency'],
        required: true,
      },

      source: {
        type: String,
        enum: ['biometric', 'system', 'manual'],
        default: 'system',
        required: true,
      },

      deviceId: { type: String, default: null },

      flags: {
        type: mongoose.Schema.Types.Mixed,
        default: {},
      },

      lastPunchAt: { type: Date, default: null },

      isLocked: {
        type: Boolean,
        default: false,
        index: true,
      },

      updatedAt: { type: Date, default: Date.now },

      createdAt: {
        type: Date,
        default: Date.now,
        immutable: true,
      },
    },
    {
      collection: 'attendance_days',
      strict: true,
      timestamps: false,
    }
  );

/* Indexes */

AttendanceDayEngineSchema.index(
  { companyId: 1, employeeId: 1, workDate: 1 },
  { unique: true }
);

AttendanceDayEngineSchema.index({
  companyId: 1,
  workDate: 1,
});

AttendanceDayEngineSchema.index({
  companyId: 1,
  employeeId: 1,
});

AttendanceDayEngineSchema.index({
  companyId: 1,
  status: 1,
  workDate: 1,
});

AttendanceDayEngineSchema.index({
  companyId: 1,
  source: 1,
  workDate: 1,
});

/* Hooks */

AttendanceDayEngineSchema.pre('save', function (next) {
  this.updatedAt = new Date();
  next();
});

AttendanceDayEngineSchema.pre(
  'findOneAndUpdate',
  function (next) {
    this.set({ updatedAt: new Date() });
    next();
  }
);

/* ============================================================================
   CONSTANTS
============================================================================ */

export const ATTENDANCE_CONSTANTS = {
  PRESENT_MIN_MINUTES: 7 * 60,
  HALFDAY_MIN_MINUTES: 5 * 60,

  DUPLICATE_PUNCH_WINDOW_MINUTES: 2,

  AUTO_ABSENT_HOURS: 17,
  AUTO_ABSENT_MINUTES: 17 * 60,

  MAX_SHIFT_HOURS: 16,
  MAX_SHIFT_MINUTES: 16 * 60,
} as const;

/* ============================================================================
   STATE MACHINE
============================================================================ */

const VALID_TRANSITIONS: Record<
  AttendanceState,
  AttendanceState[]
> = {
  NONE: ['IN', 'OUT'],
  IN: ['OUT', 'CLOSED'],
  OUT: ['IN', 'CLOSED'],
  CLOSED: [],
};

export function isValidTransition(
  from: AttendanceState,
  to: AttendanceState
): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

/* ============================================================================
   SHIFT / OPTIONS
============================================================================ */

export interface ShiftWindow {
  startUTC: Date;
  endUTC: Date;
  graceInMinutes: number;
  graceOutMinutes: number;
  otAllowanceMinutes?: number;
}

export interface ProcessPunchOptions {
  shiftWindow: ShiftWindow;
  employeeTimezone: string;
  source: PunchSource;
  /** Logical shift work date (local midnight UTC). Required for overnight shifts. */
  workDate?: Date;
  deviceId?: string | null;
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

/* ============================================================================
   CORE ENGINE
============================================================================ */

export function processPunch(
  empId: number,
  timestamp: Date,
  deviceId: string | null,
  currentState: IAttendanceDay | null,
  options: ProcessPunchOptions
): ProcessPunchResult {
  const { shiftWindow, manualOverride } = options;

  const flags: PunchFlags = {};

  const currentStateVal: AttendanceState =
    currentState?.state || 'NONE';

  /* --------------------------------------------------
     CLOSED GUARD
  -------------------------------------------------- */

  if (currentStateVal === 'CLOSED') {
    return {
      success: false,
      state: 'CLOSED',
      clockIn: currentState?.clockIn || null,
      clockOut: currentState?.clockOut || null,
      workMinutes: currentState?.workMinutes || 0,
      flags: currentState?.flags || {},
      ignored: true,
      ignoredReason: 'Day is CLOSED',
      message: 'Day locked',
    };
  }

  /* --------------------------------------------------
     DUPLICATE DEBOUNCE
  -------------------------------------------------- */

  if (
    currentState?.lastPunchAt &&
    !manualOverride
  ) {
    const diff =
      timestamp.getTime() -
      currentState.lastPunchAt.getTime();

    if (
      diff <
      ATTENDANCE_CONSTANTS.DUPLICATE_PUNCH_WINDOW_MINUTES *
        60_000
    ) {
      flags.DUPLICATE = true;

      return {
        success: false,
        state: currentStateVal,
        clockIn: currentState.clockIn,
        clockOut: currentState.clockOut,
        workMinutes: currentState.workMinutes,
        flags,
        ignored: true,
        ignoredReason: 'Duplicate punch',
        message: 'Duplicate ignored',
      };
    }
  }

  /* --------------------------------------------------
     AUTO CLOSE STUCK SESSION
  -------------------------------------------------- */

  if (
    currentState?.state === 'IN' &&
    currentState.lastPunchAt
  ) {
    const openMinutes =
      (timestamp.getTime() -
        currentState.lastPunchAt.getTime()) /
      60000;

    if (
      openMinutes >
      ATTENDANCE_CONSTANTS.MAX_SHIFT_MINUTES
    ) {
      flags.AUTO_CLOSED_STUCK = true;

      return {
        success: true,
        state: 'OUT',
        clockIn: currentState.clockIn,
        clockOut: timestamp,
        workMinutes: Math.min(
          (currentState.workMinutes || 0) +
          Math.floor(openMinutes),
          ATTENDANCE_CONSTANTS.MAX_SHIFT_MINUTES
        ),
        flags,
        ignored: false,
        ignoredReason: null,
        message: 'Auto closed stuck session',
      };
    }
  }

  /* --------------------------------------------------
     DETERMINE PUNCH TYPE
  -------------------------------------------------- */

  let punchType: 'IN' | 'OUT';

  if (currentStateVal === 'NONE') {
    punchType = 'IN';
  } else if (currentStateVal === 'IN') {
    punchType = 'OUT';
  } else {
    punchType = 'IN';
  }

  /* --------------------------------------------------
     WINDOW VALIDATION
  -------------------------------------------------- */

  const clockInWindowStart = new Date(
    shiftWindow.startUTC.getTime() -
      shiftWindow.graceInMinutes * 60000
  );

  const clockInWindowEnd = new Date(
    shiftWindow.startUTC.getTime() + 2 * 3600000
  );

  const clockOutWindowStart = new Date(
    shiftWindow.endUTC.getTime() - 2 * 3600000
  );

  const clockOutWindowEnd =
    shiftWindow.otAllowanceMinutes
      ? new Date(
          shiftWindow.endUTC.getTime() +
            (shiftWindow.graceOutMinutes +
              shiftWindow.otAllowanceMinutes) *
              60000
        )
      : new Date(
          shiftWindow.endUTC.getTime() +
            shiftWindow.graceOutMinutes *
              60000
        );

  if (punchType === 'IN') {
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
        ignoredReason: 'Too early',
        message: 'Invalid IN',
      };
    }

    if (timestamp > clockInWindowEnd) {
      flags.LATE = true;
    }
  }

  if (punchType === 'OUT') {
    if (timestamp < clockOutWindowStart) {
      flags.EARLY_EXIT = true;
    }

    if (timestamp > clockOutWindowEnd) {
      flags.OT = true;
    }
  }

  /* --------------------------------------------------
     STATE TRANSITION
  -------------------------------------------------- */

  const newState: AttendanceState =
    punchType === 'IN' ? 'IN' : 'OUT';

  if (
    !isValidTransition(currentStateVal, newState)
  ) {
    flags.SESSION_CONFLICT = true;

    return {
      success: false,
      state: currentStateVal,
      clockIn: currentState?.clockIn || null,
      clockOut: currentState?.clockOut || null,
      workMinutes: currentState?.workMinutes || 0,
      flags,
      ignored: true,
      ignoredReason: 'Invalid transition',
      message: 'Invalid sequence',
    };
  }

  /* --------------------------------------------------
     UPDATE SESSION
  -------------------------------------------------- */

  let newClockIn = currentState?.clockIn || null;
  let newClockOut = currentState?.clockOut || null;

  let newWorkMinutes =
    currentState?.workMinutes || 0;

  if (punchType === 'IN') {
    if (!newClockIn) {
      newClockIn = timestamp;
    }
  }

  if (punchType === 'OUT') {
    if (!newClockOut) {
      newClockOut = timestamp;
    }
  }

  /* Always use clockIn as session start */

  if (
    punchType === 'OUT' &&
    currentStateVal === 'IN'
  ) {
    const sessionStart =
      currentState?.clockIn || null;

    if (sessionStart && timestamp > sessionStart) {
      const mins = Math.floor(
        (timestamp.getTime() -
          sessionStart.getTime()) /
          60000
      );

      if (mins < 1) {
        flags.DUPLICATE = true;

        return {
          success: false,
          state: currentStateVal,
          clockIn: newClockIn,
          clockOut: newClockOut,
          workMinutes:
            currentState?.workMinutes || 0,
          flags,
          ignored: true,
          ignoredReason: 'Invalid duration',
          message: 'Bad OUT',
        };
      }

      newWorkMinutes += mins;
      // Cap at MAX_SHIFT_MINUTES to prevent corrupted values compounding
      newWorkMinutes = Math.min(newWorkMinutes, ATTENDANCE_CONSTANTS.MAX_SHIFT_MINUTES);
    } else {
      flags.MISSING_OUT = true;
    }
  }

  if (manualOverride) {
    flags.MANUAL = true;
  }

  /* --------------------------------------------------
     SUCCESS
  -------------------------------------------------- */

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

/* ============================================================================
   STATUS
============================================================================ */

export function computeAttendanceStatus(
  workMinutes: number,
  thresholds?: { presentMinMinutes?: number; halfdayMinMinutes?: number }
): AttendanceStatus {
  const presentMin = thresholds?.presentMinMinutes ?? ATTENDANCE_CONSTANTS.PRESENT_MIN_MINUTES;
  const halfdayMin = thresholds?.halfdayMinMinutes ?? ATTENDANCE_CONSTANTS.HALFDAY_MIN_MINUTES;

  if (workMinutes >= presentMin) {
    return 'present';
  }

  if (workMinutes >= halfdayMin) {
    return 'halfday';
  }

  return 'absent';
}

/* ============================================================================
   MODEL
============================================================================ */

export const AttendanceDayModel: Model<IAttendanceDayDocument> =
  mongoose.models.AttendanceDay ||
  mongoose.model<IAttendanceDayDocument>(
    'AttendanceDay',
    AttendanceDayEngineSchema
  );
