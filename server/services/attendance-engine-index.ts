/**
 * Biometric Attendance Engine - Main Entry Point
 * 
 * This module provides a complete attendance management system with:
 * 
 * 1. MongoDB Schema Definitions
 *    - raw_punches: Append-only biometric punch audit log
 *    - attendance_days: Authoritative attendance records
 * 
 * 2. Biometric Sync Engine
 *    - Process device punches with duplicate detection (15-min rule)
 *    - Night shift handling
 *    - Locked day protection
 * 
 * 3. Attendance Computation
 *    - Status calculation (present/halfday/absent)
 *    - Work minutes computation
 *    - Batch recomputation
 * 
 * 4. Manual Override Handler
 *    - HR attendance corrections
 *    - Paid leave management
 *    - Lock/unlock functionality
 * 
 * 5. Auto-Absent Cron
 *    - 17-hour rule detection
 *    - Open session closer
 *    - Backfill utilities
 * 
 * CORE INVARIANTS:
 * - Only ONE AttendanceDay per (companyId, employeeId, workDate)
 * - Manual edits (isLocked=true) ALWAYS override biometric/system
 * - raw_punches are append-only (never modified or deleted)
 * - Device sync never creates duplicates
 * 
 * @module services/attendance-engine
 */

// ============================================================================
// SCHEMA & MODELS
// ============================================================================

export {
  // Models
  RawPunchModel,
  AttendanceDayEngineModel,
  
  // Types
  type IRawPunch,
  type IRawPunchDocument,
  type IAttendanceDay,
  type IAttendanceDayDocument,
  type PunchSource,
  type AttendanceStatus,
  type AttendanceSource,
  
  // Helper Types
  type PunchProcessingResult,
  type AttendanceDayUpsertData,
  type SyncResult,
  type ManualOverrideResult,
  
  // Constants
  ATTENDANCE_CONSTANTS,
} from '../models/attendance-engine';

// ============================================================================
// BIOMETRIC SYNC ENGINE
// ============================================================================

export {
  // Main sync function
  syncBiometricPunches,
  
  // Recovery function
  reprocessUnprocessedPunches,
  
  // Utilities
  deriveWorkDate,
  formatWorkDate,
  
  // Types
  type BiometricPunchInput,
  type EmployeeLookup,
} from './biometric-sync-engine';

// ============================================================================
// ATTENDANCE COMPUTATION
// ============================================================================

export {
  // Status computation
  computeAttendanceStatus,
  computeOvertimeMinutes,
  computeLateMinutes,
  computeEarlyLeaveMinutes,
  
  // Day computation
  computeAttendanceDayFromPunches,
  recomputeAndUpdateAttendanceDay,
  
  // Batch operations
  batchRecomputeAttendance,
  
  // Queries
  getDailyAttendanceSummary,
  getEmployeeAttendanceHistory,
  getEmployeesWithoutClockIn,
  
  // Types
  type ComputedAttendanceDay,
  type DailySummary,
} from './attendance-computation-engine';

// ============================================================================
// MANUAL OVERRIDE HANDLER
// ============================================================================

export {
  // Main override function
  manualAttendanceOverride,
  
  // Manual punch
  addManualPunch,
  
  // Paid leave
  markAsPaidLeave,
  bulkMarkAsPaidLeave,
  
  // Lock management
  unlockAttendanceDay,
  
  // Corrections
  correctClockIn,
  correctClockOut,
  forceStatusOverride,
  
  // Queries
  getLockedAttendanceDays,
  getOverrideCountByUser,
  getRecentOverrideAudit,
  
  // Types
  type ManualAttendanceInput,
  type ManualPunchInput,
} from './manual-override-handler';

// ============================================================================
// AUTO-ABSENT CRON
// ============================================================================

export {
  // Main cron function
  processAutoAbsent,
  runAutoAbsentCronJob,
  
  // Open session management
  closeExpiredOpenSessions,
  
  // Backfill
  backfillAbsentRecords,
  
  // Types
  type AutoAbsentResult,
  type EmployeeShiftInfo,
  type CronJobConfig,
} from './auto-absent-cron';

// ============================================================================
// USAGE EXAMPLE
// ============================================================================

/**
 * EXAMPLE: Full biometric sync flow
 * 
 * ```typescript
 * import {
 *   syncBiometricPunches,
 *   ATTENDANCE_CONSTANTS,
 * } from './attendance-engine-index';
 * 
 * // Build employee lookup from your employee service
 * const employees = await employeeService.getAll(companyId);
 * const employeeLookup = new Map<string, number>();
 * for (const emp of employees) {
 *   if (emp.biometricId) {
 *     employeeLookup.set(emp.biometricId, emp.id);
 *   }
 * }
 * 
 * // Sync punches from device
 * const result = await syncBiometricPunches(
 *   companyId,
 *   'Asia/Karachi',
 *   devicePunches.map(p => ({
 *     employeeId: 0,  // Will be resolved from biometricId
 *     biometricId: p.userId,
 *     punchAtUTC: new Date(p.timestamp),
 *     deviceId: device.deviceId
 *   })),
 *   { get: (id) => employeeLookup.get(id) }
 * );
 * 
 * console.log(`Synced: ${result.punchesProcessed} punches`);
 * ```
 * 
 * EXAMPLE: Manual override
 * 
 * ```typescript
 * import { manualAttendanceOverride, markAsPaidLeave } from './attendance-engine-index';
 * 
 * // Correct clock-in time
 * await manualAttendanceOverride({
 *   companyId,
 *   employeeId: 123,
 *   workDate: new Date('2024-01-15'),
 *   clockIn: new Date('2024-01-15T09:00:00Z'),
 *   clockOut: new Date('2024-01-15T17:00:00Z'),
 *   overrideBy: 'admin-user-id',
 *   notes: 'Corrected missed punch'
 * });
 * 
 * // Mark as paid leave
 * await markAsPaidLeave(
 *   companyId,
 *   123,
 *   new Date('2024-01-16'),
 *   'admin-user-id',
 *   'Approved annual leave'
 * );
 * ```
 * 
 * EXAMPLE: Run auto-absent cron
 * 
 * ```typescript
 * import { runAutoAbsentCronJob } from './attendance-engine-index';
 * 
 * const result = await runAutoAbsentCronJob({
 *   companyId,
 *   companyTimezone: 'Asia/Karachi',
 *   defaultShiftStart: '09:00',
 *   defaultShiftEnd: '18:00',
 *   getActiveEmployees: async () => employeeService.getActiveIds(companyId),
 *   getEmployeeShift: async (id) => shiftService.getEmployeeShift(id),
 *   isWorkingDay: async (id, date) => scheduleService.isWorkingDay(id, date),
 *   leaveChecker: async (cid, eid, date) => leaveService.isOnLeave(cid, eid, date)
 * });
 * 
 * console.log(`Auto-absent: marked ${result.employeesMarkedAbsent} employees`);
 * ```
 */
