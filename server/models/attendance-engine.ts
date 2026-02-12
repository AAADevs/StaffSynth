/**
 * Biometric Attendance Engine - MongoDB Schema Definitions
 * 
 * CORE PRINCIPLES:
 * 1. raw_punches are append-only audit logs - NEVER delete or modify
 * 2. attendance_days is the SINGLE SOURCE OF TRUTH for attendance status
 * 3. Manual edits (isLocked=true) ALWAYS override biometric/system logic
 * 4. Device sync NEVER creates duplicate attendance records
 * 
 * @module models/attendance-engine
 */

import mongoose, { Schema, Document, Model } from 'mongoose';

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

/**
 * Daily attendance state machine states
 * NONE: No punch recorded yet
 * IN: Employee clocked in (session open)
 * OUT: Employee clocked out (session may reopen)
 * CLOSED: Day is finalized (no more changes)
 */
export type AttendanceState = 'NONE' | 'IN' | 'OUT' | 'CLOSED';

/**
 * Punch processing flags (can be combined)
 */
export interface PunchFlags {
  LATE?: boolean;             // Punch after grace period
  EARLY_EXIT?: boolean;       // Left before shift end - grace period
  DUPLICATE?: boolean;        // Within 2-minute debounce window
  MISSING_OUT?: boolean;      // No corresponding OUT for IN
  OT?: boolean;               // Overtime: beyond shift.end + graceOut
  MANUAL?: boolean;           // HR/Admin manual entry
  AUTO_CLOSED_STUCK?: boolean; // Session auto-closed due to being stuck >24h
  SESSION_CONFLICT?: boolean;  // Invalid state transition attempted
}

/**
 * Raw punch source types
 * biometric: Direct from biometric device
 * manual: HR/Admin manual entry
 */
export type PunchSource = 'biometric' | 'manual';

/**
 * Attendance status types
 * present: >= 7 hours worked
 * halfday: 5 to <7 hours worked
 * absent: No valid punch or < 5 hours
 * paid_leave: Admin approved leave (manual lock)
 */
export type AttendanceStatus = 'present' | 'absent' | 'halfday' | 'paid_leave';

/**
 * Attendance source types
 * biometric: Derived from biometric punches
 * system: Auto-generated (e.g., auto-absent)
 * manual: HR/Admin manual override
 */
export type AttendanceSource = 'biometric' | 'system' | 'manual';

// ============================================================================
// RAW PUNCHES COLLECTION (Append-Only Audit Log)
// ============================================================================

export interface IRawPunch {
  companyId: string;
  employeeId: number;
  punchAtUTC: Date;           // Always stored in UTC
  source: PunchSource;
  deviceId: string | null;
  processed: boolean;          // Whether punch has been processed into attendance_days
  ignoredReason: string | null; // Reason if punch was ignored (duplicate, locked day, etc.)
  createdAt: Date;
}

export interface IRawPunchDocument extends IRawPunch, Document {}

const RawPunchSchema = new Schema<IRawPunchDocument>({
  companyId: { 
    type: String, 
    required: true, 
    index: true 
  },
  employeeId: { 
    type: Number, 
    required: true, 
    index: true 
  },
  punchAtUTC: { 
    type: Date, 
    required: true 
  },
  source: { 
    type: String, 
    enum: ['biometric', 'manual'], 
    required: true 
  },
  deviceId: { 
    type: String, 
    default: null 
  },
  processed: { 
    type: Boolean, 
    default: false, 
    index: true 
  },
  ignoredReason: { 
    type: String, 
    default: null 
  },
  createdAt: { 
    type: Date, 
    default: Date.now, 
    immutable: true  // Append-only: creation time is immutable
  }
}, {
  collection: 'raw_punches',
  strict: true,
  timestamps: false  // We manage createdAt manually for immutability
});

// INDEXES for raw_punches
// Primary lookup: Find all punches for an employee on a given day
RawPunchSchema.index({ companyId: 1, employeeId: 1, punchAtUTC: 1 });
// Unprocessed punches queue
RawPunchSchema.index({ companyId: 1, processed: 1, punchAtUTC: 1 });
// Device-based queries for sync reconciliation
RawPunchSchema.index({ companyId: 1, deviceId: 1, punchAtUTC: 1 });
// Duplicate detection: same employee, same timestamp (within tolerance)
RawPunchSchema.index({ companyId: 1, employeeId: 1, punchAtUTC: 1, source: 1 });

// ============================================================================
// ATTENDANCE DAYS COLLECTION (Authoritative Source of Truth)
// ============================================================================

export interface IAttendanceDay {
  companyId: string;
  employeeId: number;
  workDate: Date;              // 00:00 UTC representing the work date in company timezone
  state: AttendanceState;      // Current FSM state: NONE|IN|OUT|CLOSED
  clockIn: Date | null;
  clockOut: Date | null;
  workMinutes: number;
  status: AttendanceStatus;
  source: AttendanceSource;
  deviceId: string | null;
  flags: PunchFlags;           // Processing flags (LATE, EARLY_EXIT, DUPLICATE, etc.)
  lastPunchAt: Date | null;    // Timestamp of last punch for debounce checking
  isLocked: boolean;           // Manual edit flag - biometric sync ignores locked records
  updatedAt: Date;
  createdAt: Date;
}

export interface IAttendanceDayDocument extends IAttendanceDay, Document {}

const AttendanceDayEngineSchema = new Schema<IAttendanceDayDocument>({
  companyId: { 
    type: String, 
    required: true 
  },
  employeeId: { 
    type: Number, 
    required: true 
  },
  workDate: { 
    type: Date, 
    required: true 
  },
  state: {
    type: String,
    enum: ['NONE', 'IN', 'OUT', 'CLOSED'],
    default: 'NONE',
    required: true
  },
  clockIn: { 
    type: Date, 
    default: null 
  },
  clockOut: { 
    type: Date, 
    default: null 
  },
  workMinutes: { 
    type: Number, 
    default: 0,
    min: 0
  },
  status: { 
    type: String, 
    enum: ['present', 'absent', 'halfday', 'paid_leave'], 
    required: true,
    default: 'absent'
  },
  source: { 
    type: String, 
    enum: ['biometric', 'system', 'manual'], 
    required: true,
    default: 'system'
  },
  deviceId: { 
    type: String, 
    default: null 
  },
  flags: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
  lastPunchAt: {
    type: Date,
    default: null
  },
  isLocked: { 
    type: Boolean, 
    default: false,
    index: true  // Fast lookup for locked records
  },
  updatedAt: { 
    type: Date, 
    default: Date.now 
  },
  createdAt: { 
    type: Date, 
    default: Date.now, 
    immutable: true
  }
}, {
  collection: 'attendance_days_v2',  // Versioned collection name
  strict: true,
  timestamps: false  // We manage timestamps manually
});

// CRITICAL: Unique index ensures ONE AttendanceDay per (companyId, employeeId, workDate)
// This is the core constraint that prevents duplicate attendance records
AttendanceDayEngineSchema.index(
  { companyId: 1, employeeId: 1, workDate: 1 }, 
  { unique: true }
);

// Secondary indexes for common query patterns
AttendanceDayEngineSchema.index({ companyId: 1, workDate: 1 });           // Daily reports
AttendanceDayEngineSchema.index({ companyId: 1, employeeId: 1 });         // Employee history
AttendanceDayEngineSchema.index({ companyId: 1, status: 1, workDate: 1 }); // Status filtering
AttendanceDayEngineSchema.index({ companyId: 1, source: 1, workDate: 1 }); // Source filtering

// Pre-save hook to auto-update timestamps
AttendanceDayEngineSchema.pre('save', function(next) {
  this.updatedAt = new Date();
  next();
});

// Pre-update hook to auto-update timestamps
AttendanceDayEngineSchema.pre('findOneAndUpdate', function(next) {
  this.set({ updatedAt: new Date() });
  next();
});

// ============================================================================
// ATTENDANCE CONSTANTS
// ============================================================================

export const ATTENDANCE_CONSTANTS = {
  // Status thresholds (in minutes)
  PRESENT_MIN_MINUTES: 7 * 60,      // >= 420 minutes (7 hours) = Present
  HALFDAY_MIN_MINUTES: 5 * 60,      // >= 300 minutes (5 hours) = Half Day
  
  // Punch rules
  DUPLICATE_PUNCH_WINDOW_MINUTES: 2, // Debounce: ignore punches within 2 minutes
  
  // Auto-absent rule
  AUTO_ABSENT_HOURS: 17,             // No valid punch within 17 hours = Absent
  AUTO_ABSENT_MINUTES: 17 * 60,      // 1020 minutes
  
  // Night shift allowance
  MAX_SHIFT_HOURS: 16,               // Maximum shift duration allowed
  MAX_SHIFT_MINUTES: 16 * 60,        // 960 minutes
} as const;

// ============================================================================
// STATE MACHINE: Valid Transitions
// ============================================================================

/**
 * Deterministic state transition rules
 * Prevents invalid punch sequences (e.g., OUT without IN)
 */
const VALID_TRANSITIONS: Record<AttendanceState, AttendanceState[]> = {
  'NONE': ['IN', 'OUT'],           // First punch can be IN or OUT (recovery)
  'IN': ['OUT', 'CLOSED'],         // IN can transition to OUT or CLOSED (day end without OUT)
  'OUT': ['IN', 'CLOSED'],         // OUT can transition back to IN (multiple sessions) or CLOSED
  'CLOSED': [],                     // CLOSED is terminal
};

/**
 * Check if transition is valid under state machine rules
 */
export function isValidTransition(from: AttendanceState, to: AttendanceState): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

// ============================================================================
// PUNCH PROCESSING ENGINE
// ============================================================================

export interface ShiftWindow {
  startUTC: Date;    // Shift start in UTC
  endUTC: Date;      // Shift end in UTC
  graceInMinutes: number;    // Early clock-in grace period
  graceOutMinutes: number;   // Late clock-out grace period
  otAllowanceMinutes?: number; // Additional OT allowance after shift end + grace
}

export interface ProcessPunchOptions {
  shiftWindow: ShiftWindow;
  employeeTimezone: string;
  source: PunchSource;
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

/**
 * CORE: Process a single punch deterministically
 * 
 * Implements the state machine with shift-based windows and debounce filtering.
 * This is the ONLY function that modifies attendance state.
 * 
 * @param empId         Employee ID
 * @param timestamp     Punch time in UTC
 * @param deviceId      Device that recorded the punch
 * @param currentState  Current attendance record (or null if new day)
 * @param options       Shift window, timezone, source, etc.
 * @returns             Processing result with new state and flags
 */
export function processPunch(
  empId: number,
  timestamp: Date,
  deviceId: string | null,
  currentState: IAttendanceDay | null,
  options: ProcessPunchOptions
): ProcessPunchResult {
  const { shiftWindow, source, manualOverride } = options;
  const flags: PunchFlags = {};

  // ========== GUARD: No punch after day is CLOSED ==========
  if (currentState?.state === 'CLOSED') {
    return {
      success: false,
      state: 'CLOSED',
      clockIn: currentState.clockIn,
      clockOut: currentState.clockOut,
      workMinutes: currentState.workMinutes,
      flags: currentState.flags,
      ignored: true,
      ignoredReason: 'Day is CLOSED; no more punches accepted',
      message: `Employee ${empId}: Day locked`,
    };
  }

  // ========== DEBOUNCE: Skip duplicate punches within 2 minutes ==========
  if (
    currentState?.lastPunchAt &&
    !manualOverride &&
    (timestamp.getTime() - currentState.lastPunchAt.getTime()) < ATTENDANCE_CONSTANTS.DUPLICATE_PUNCH_WINDOW_MINUTES * 60_000
  ) {
    flags.DUPLICATE = true;
    return {
      success: false,
      state: currentState.state,
      clockIn: currentState.clockIn,
      clockOut: currentState.clockOut,
      workMinutes: currentState.workMinutes,
      flags,
      ignored: true,
      ignoredReason: `Duplicate punch within ${ATTENDANCE_CONSTANTS.DUPLICATE_PUNCH_WINDOW_MINUTES} minutes`,
      message: `Employee ${empId}: Duplicate punch ignored`,
    };
  }

  // ========== DETERMINE PUNCH TYPE (IN or OUT) based on state ==========
  let punchType: 'IN' | 'OUT';
  const currentState_val = currentState?.state || 'NONE';

  if (currentState_val === 'NONE') {
    // First punch of day: heuristically determine if it's IN or OUT
    // Usually IN, but if timestamp is after shift.end + grace, treat as OUT (recovery)
    punchType = timestamp < shiftWindow.endUTC ? 'IN' : 'OUT';
  } else if (currentState_val === 'IN') {
    // Next punch after IN should be OUT (unless it's another IN for recovery)
    punchType = 'OUT';
  } else if (currentState_val === 'OUT') {
    // After OUT, next punch is IN (multiple sessions)
    punchType = 'IN';
  } else {
    // CLOSED: should have been caught above
    punchType = 'IN'; // fallback
  }

  // ========== VALIDATE PUNCH AGAINST SHIFT WINDOW ==========
  const clockInWindowStart = new Date(shiftWindow.startUTC.getTime() - options.shiftWindow.graceInMinutes * 60_000);
  const clockInWindowEnd = new Date(shiftWindow.startUTC.getTime() + 2 * 60 * 60_000); // +2 hours grace

  const clockOutWindowStart = new Date(shiftWindow.endUTC.getTime() - 2 * 60 * 60_000); // -2 hours grace
  const clockOutWindowEnd = shiftWindow.otAllowanceMinutes
    ? new Date(shiftWindow.endUTC.getTime() + (options.shiftWindow.graceOutMinutes + shiftWindow.otAllowanceMinutes) * 60_000)
    : new Date(shiftWindow.endUTC.getTime() + options.shiftWindow.graceOutMinutes * 60_000);

  if (punchType === 'IN') {
    if (timestamp < clockInWindowStart) {
      // Too early
      flags.EARLY_EXIT = true; // Misnomer; really "wrong time" but reuse flag
      return {
        success: false,
        state: currentState_val as AttendanceState,
        clockIn: currentState?.clockIn || null,
        clockOut: currentState?.clockOut || null,
        workMinutes: currentState?.workMinutes || 0,
        flags,
        ignored: true,
        ignoredReason: `Clock-IN outside valid window (before ${clockInWindowStart.toISOString()})`,
        message: `Employee ${empId}: Clock-IN too early`,
      };
    }
    if (timestamp > clockInWindowEnd) {
      // Too late (after shift grace)
      flags.LATE = true;
    }
  } else if (punchType === 'OUT') {
    if (timestamp < clockOutWindowStart) {
      flags.EARLY_EXIT = true;
    }
    if (timestamp > clockOutWindowEnd) {
      flags.OT = true;
    }
  }

  // ========== STATE TRANSITION ==========
  let newState: AttendanceState = currentState_val as AttendanceState;
  if (punchType === 'IN') {
    newState = 'IN';
  } else if (punchType === 'OUT') {
    newState = 'OUT';
  }

  if (!isValidTransition(currentState_val as AttendanceState, newState)) {
    return {
      success: false,
      state: currentState_val as AttendanceState,
      clockIn: currentState?.clockIn || null,
      clockOut: currentState?.clockOut || null,
      workMinutes: currentState?.workMinutes || 0,
      flags,
      ignored: true,
      ignoredReason: `Invalid state transition: ${currentState_val} → ${newState}`,
      message: `Employee ${empId}: Invalid punch sequence`,
    };
  }

  // ========== UPDATE CLOCK IN/OUT AND COMPUTE WORK MINUTES ==========
  let newClockIn = currentState?.clockIn || null;
  let newClockOut = currentState?.clockOut || null;

  if (punchType === 'IN') {
    newClockIn = timestamp;
  } else if (punchType === 'OUT') {
    newClockOut = timestamp;
  }

  let newWorkMinutes = 0;
  if (newClockIn && newClockOut) {
    newWorkMinutes = Math.max(0, Math.floor((newClockOut.getTime() - newClockIn.getTime()) / (1000 * 60)));
    if (newWorkMinutes < 1) {
      flags.DUPLICATE = true;
      return {
        success: false,
        state: currentState_val as AttendanceState,
        clockIn: newClockIn,
        clockOut: newClockOut,
        workMinutes: 0,
        flags,
        ignored: true,
        ignoredReason: `Work duration < 1 minute (duplicate or error)`,
        message: `Employee ${empId}: Invalid work duration`,
      };
    }
  }

  if (manualOverride) {
    flags.MANUAL = true;
  }

  // ========== SUCCESS: Return new state ==========
  return {
    success: true,
    state: newState,
    clockIn: newClockIn,
    clockOut: newClockOut,
    workMinutes: newWorkMinutes,
    flags,
    ignored: false,
    ignoredReason: null,
    message: `Employee ${empId}: Punch processed (state=${punchType})`,
  };
}

// ============================================================================
// STATUS COMPUTATION UTILITY
// ============================================================================

/**
 * Compute attendance status from work minutes
 * 
 * Rules:
 * - present: >= 420 minutes (7 hours)
 * - halfday: >= 300 and < 420 minutes (5-7 hours)
 * - absent: < 300 minutes (< 5 hours)
 * 
 * Note: paid_leave is ONLY set via manual override, never computed
 */
export function computeAttendanceStatus(workMinutes: number): AttendanceStatus {
  if (workMinutes >= ATTENDANCE_CONSTANTS.PRESENT_MIN_MINUTES) {
    return 'present';
  }
  
  if (workMinutes >= ATTENDANCE_CONSTANTS.HALFDAY_MIN_MINUTES) {
    return 'halfday';
  }
  
  return 'absent';
}

// ============================================================================
// MODEL EXPORTS
// ============================================================================

// Use existing model if already registered, otherwise create new
export const RawPunchModel: Model<IRawPunchDocument> = 
  mongoose.models.RawPunch || mongoose.model<IRawPunchDocument>('RawPunch', RawPunchSchema);

export const AttendanceDayEngineModel: Model<IAttendanceDayDocument> = 
  mongoose.models.AttendanceDayEngine || mongoose.model<IAttendanceDayDocument>('AttendanceDayEngine', AttendanceDayEngineSchema);

// ============================================================================
// HELPER TYPES FOR SERVICE LAYER
// ============================================================================

export interface PunchProcessingResult {
  punchId: string;
  employeeId: number;
  processed: boolean;
  ignored: boolean;
  ignoredReason: string | null;
  attendanceDayUpdated: boolean;
}

export interface AttendanceDayUpsertData {
  companyId: string;
  employeeId: number;
  workDate: Date;
  clockIn?: Date | null;
  clockOut?: Date | null;
  workMinutes?: number;
  status?: AttendanceStatus;
  source?: AttendanceSource;
  deviceId?: string | null;
  isLocked?: boolean;
}

export interface SyncResult {
  success: boolean;
  punchesReceived: number;
  punchesProcessed: number;
  punchesIgnored: number;
  attendanceDaysCreated: number;
  attendanceDaysUpdated: number;
  errors: string[];
}

export interface ManualOverrideResult {
  success: boolean;
  attendanceDay: IAttendanceDayDocument | null;
  previousState: Partial<IAttendanceDay> | null;
  error?: string;
}
