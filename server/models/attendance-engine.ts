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
  clockIn: Date | null;
  clockOut: Date | null;
  workMinutes: number;
  status: AttendanceStatus;
  source: AttendanceSource;
  deviceId: string | null;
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
  DUPLICATE_PUNCH_WINDOW_MINUTES: 15, // Ignore punches within 15 min of last punch
  
  // Auto-absent rule
  AUTO_ABSENT_HOURS: 17,             // No valid punch within 17 hours = Absent
  AUTO_ABSENT_MINUTES: 17 * 60,      // 1020 minutes
  
  // Night shift allowance
  MAX_SHIFT_HOURS: 16,               // Maximum shift duration allowed
  MAX_SHIFT_MINUTES: 16 * 60,        // 960 minutes
} as const;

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
