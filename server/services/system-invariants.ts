/**
 * System Invariants and Assertions
 * 
 * Runtime invariant checks and startup validation to ensure data integrity.
 * Goal: Fail fast, fail loud, never silently corrupt data.
 */

import mongoose from 'mongoose';
import { getAttendanceView } from '../repositories/attendance-view';
import { storage } from '../storage';
import { getDateKey } from '../utils/date-key';

export interface InvariantCheckResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

const LEGACY_ATTENDANCE_COLLECTIONS = new Set([
  'attendance_days_v2',
  'attendance_sessions_v2',
  'raw_punches',
]);

const CANONICAL_ATTENDANCE_COLLECTIONS = new Set([
  'attendance_days',
  'attendance_sessions',
  'raw_attendance_logs',
  'biometric_logs',
  'attendance_employee_locks',
  'attendance_alerts',
  'attendance_manual_audits',
]);

/**
 * Runtime invariant: Check for overlapping open sessions
 * An employee cannot have multiple active sessions (clockOut = null) at the same time
 */
export async function checkNoOverlappingOpenSessions(
  employeeId: number,
  companyId: string,
  excludeRecordId?: number
): Promise<InvariantCheckResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  
  try {
    const AttendanceRecordModel = mongoose.model('AttendanceRecord');
    
    // Find all active sessions (clockOut = null) for this employee
    const query: any = {
      employeeId,
      companyId,
      $or: [
        { clockOut: null },
        { clockOut: { $exists: false } }
      ]
    };
    
    if (excludeRecordId) {
      query.id = { $ne: excludeRecordId };
    }
    
    const activeSessions = await AttendanceRecordModel.find(query);
    
    if (activeSessions.length > 1) {
      const sessionIds = activeSessions.map((s: any) => s.id).join(', ');
      const errorMsg = `[INVARIANT VIOLATION] Employee ${employeeId} has ${activeSessions.length} overlapping open sessions (IDs: ${sessionIds}). ` +
        `Only one active session per employee is allowed.`;
      errors.push(errorMsg);
      console.error(errorMsg);
    } else if (activeSessions.length === 1 && excludeRecordId) {
      // This is expected - we're updating an existing session
      // But log it for visibility
      warnings.push(`Employee ${employeeId} has one existing active session (ID: ${activeSessions[0].id}). This is expected when updating.`);
    }
    
    return {
      valid: errors.length === 0,
      errors,
      warnings
    };
  } catch (error: any) {
    const errorMsg = `[INVARIANT CHECK FAILED] Error checking overlapping sessions for employee ${employeeId}: ${error.message}`;
    console.error(errorMsg);
    return {
      valid: false,
      errors: [errorMsg],
      warnings
    };
  }
}

/**
 * Runtime invariant: Check one AttendanceDay per employee per date
 * Only one AttendanceDay record should exist for each (companyId, employeeId, workDate)
 */
export async function checkOneAttendanceDayPerDate(
  companyId: string,
  employeeId: number,
  workDate: Date
): Promise<InvariantCheckResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  
  try {
    // Normalize workDate using company timezone (company-local midnight as UTC)
    const { storage } = await import('../storage');
    const settingsForTz = await storage.getCompanySettings(companyId);
    const tz = settingsForTz?.timezone || 'UTC';
    const { normalizeWorkDateRange } = await import('../utils/work-date');
    const { start, end } = normalizeWorkDateRange(workDate, tz);
    
    // Find all AttendanceDay records for this (companyId, employeeId, workDate)
    // Use range query for backward compatibility with old UTC-midnight normalization
    const existingDays = await getAttendanceView({
      op: 'find',
      filters: {
        companyId,
        employeeId,
        workDate: { $gte: start, $lte: end }
      }
    }) as any[];
    
    if (existingDays.length > 1) {
      const dayIds = existingDays.map((d: any) => d.id).join(', ');
      const errorMsg = `[INVARIANT VIOLATION] Multiple AttendanceDay records found for employee ${employeeId} on ${getDateKey(start)} ` +
        `(IDs: ${dayIds}). Only one AttendanceDay per employee per date is allowed.`;
      errors.push(errorMsg);
      console.error(errorMsg);
    }
    
    return {
      valid: errors.length === 0,
      errors,
      warnings
    };
  } catch (error: any) {
    const errorMsg = `[INVARIANT CHECK FAILED] Error checking AttendanceDay uniqueness for employee ${employeeId} on ${getDateKey(workDate)}: ${error.message}`;
    console.error(errorMsg);
    return {
      valid: false,
      errors: [errorMsg],
      warnings
    };
  }
}

/**
 * Startup validation: Check database indexes
 * Validates that required indexes exist and are properly configured
 */
export async function validateDatabaseIndexes(): Promise<InvariantCheckResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  
  try {
    const db = mongoose.connection.db;
    if (!db) {
      errors.push('[STARTUP VALIDATION] MongoDB connection not available');
      return { valid: false, errors, warnings };
    }
    
    // Check AttendanceRecord indexes
    const attendanceCollection = db.collection('attendancerecords');
    const attendanceIndexes = await attendanceCollection.indexes();
    
    // Required indexes for AttendanceRecord (by key pattern, not name)
    // NOTE: (companyId, employeeId, workDate) is NOT unique - multiple records per employee per date are allowed
    const requiredAttendanceIndexes = [
      { key: { companyId: 1, employeeId: 1, workDate: 1 }, unique: false, informational: true }, // Non-unique index for query performance
      { key: { companyId: 1, employeeId: 1 }, unique: false },
      { key: { companyId: 1, workDate: 1 }, unique: false },
      { key: { deviceLogHash: 1, companyId: 1 }, unique: true }, // Unique for idempotency
    ];
    
    for (const requiredIndex of requiredAttendanceIndexes) {
      const requiredKeyPattern = JSON.stringify(requiredIndex.key);
      
      // Find index by key pattern (not by name)
      const found = attendanceIndexes.find((idx: any) => {
        const idxKeyPattern = JSON.stringify(idx.key);
        return idxKeyPattern === requiredKeyPattern;
      });
      
      if (!found) {
        const errorMsg = `[STARTUP VALIDATION] Missing required index on attendancerecords with key pattern: ${requiredKeyPattern}`;
        errors.push(errorMsg);
        console.error(errorMsg);
      } else {
        // For informational indexes (like date index), just log that it exists
        if (requiredIndex.informational) {
          console.log(`[STARTUP VALIDATION] ℹ Index on attendancerecords with key pattern ${requiredKeyPattern} exists (name: ${found.name}, may differ) - informational`);
        } else if (requiredIndex.unique && !found.unique) {
          // Validate uniqueness if required (only for deviceLogHash)
          const errorMsg = `[STARTUP VALIDATION] Index on attendancerecords with key pattern ${requiredKeyPattern} exists (name: ${found.name}) but is not unique (should be unique)`;
          errors.push(errorMsg);
          console.error(errorMsg);
        } else if (requiredIndex.unique && found.unique) {
          // Index exists with correct uniqueness
          console.log(`[STARTUP VALIDATION] ✓ Index on attendancerecords with key pattern ${requiredKeyPattern} exists and is unique (name: ${found.name}, may differ)`);
        } else {
          // Index exists (non-unique, as expected)
          console.log(`[STARTUP VALIDATION] ✓ Index on attendancerecords with key pattern ${requiredKeyPattern} exists (name: ${found.name}, may differ)`);
        }
      }
    }
    
    // Check AttendanceDay indexes
    const attendanceDayCollection = db.collection('attendance_days');
    const attendanceDayIndexes = await attendanceDayCollection.indexes();
    
    // Required indexes for AttendanceDay (by key pattern, not name)
    const requiredAttendanceDayIndexes = [
      { key: { companyId: 1, employeeId: 1, workDate: 1 }, unique: true },
      { key: { companyId: 1, workDate: 1 }, unique: false },
      { key: { companyId: 1, employeeId: 1 }, unique: false },
      { key: { companyId: 1, status: 1, workDate: 1 }, unique: false },
    ];
    
    for (const requiredIndex of requiredAttendanceDayIndexes) {
      const requiredKeyPattern = JSON.stringify(requiredIndex.key);
      
      // Find index by key pattern (not by name)
      const found = attendanceDayIndexes.find((idx: any) => {
        const idxKeyPattern = JSON.stringify(idx.key);
        return idxKeyPattern === requiredKeyPattern;
      });
      
      if (!found) {
          const errorMsg = `[STARTUP VALIDATION] Missing required index on attendance_days with key pattern: ${requiredKeyPattern}`;
        errors.push(errorMsg);
        console.error(errorMsg);
      } else {
        // Validate uniqueness if required
        if (requiredIndex.unique && !found.unique) {
          const errorMsg = `[STARTUP VALIDATION] Index on attendance_days with key pattern ${requiredKeyPattern} exists (name: ${found.name}) but is not unique (should be unique)`;
          errors.push(errorMsg);
          console.error(errorMsg);
        } else if (requiredIndex.unique && found.unique) {
          // Index exists with correct uniqueness
          console.log(`[STARTUP VALIDATION] ✓ Index on attendance_days with key pattern ${requiredKeyPattern} exists and is unique (name: ${found.name}, may differ)`);
        } else {
          // Index exists (non-unique, as expected)
          console.log(`[STARTUP VALIDATION] ✓ Index on attendance_days with key pattern ${requiredKeyPattern} exists (name: ${found.name}, may differ)`);
        }
      }
    }
    
    return {
      valid: errors.length === 0,
      errors,
      warnings
    };
  } catch (error: any) {
    const errorMsg = `[STARTUP VALIDATION] Error validating database indexes: ${error.message}`;
    console.error(errorMsg);
    return {
      valid: false,
      errors: [errorMsg],
      warnings
    };
  }
}

/**
 * Startup validation: Check unique constraints
 * Validates that unique constraints are enforced at database level
 */
export async function validateUniqueConstraints(): Promise<InvariantCheckResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  
  try {
    const db = mongoose.connection.db;
    if (!db) {
      errors.push('[STARTUP VALIDATION] MongoDB connection not available');
      return { valid: false, errors, warnings };
    }
    
    // Check for duplicate AttendanceDay records (should be prevented by unique index)
    const attendanceDayCollection = db.collection('attendance_days');
    
    // Sample check: Find any duplicates
    const duplicates = await attendanceDayCollection.aggregate([
      {
        $group: {
          _id: {
            companyId: "$companyId",
            employeeId: "$employeeId",
            workDate: "$workDate"
          },
          count: { $sum: 1 },
          ids: { $push: "$id" }
        }
      },
      {
        $match: {
          count: { $gt: 1 }
        }
      }
    ]).toArray();
    
    if (duplicates.length > 0) {
      for (const dup of duplicates) {
        const errorMsg = `[STARTUP VALIDATION] Found ${dup.count} duplicate AttendanceDay records for ` +
          `companyId=${dup._id.companyId}, employeeId=${dup._id.employeeId}, workDate=${dup._id.workDate} ` +
          `(IDs: ${dup.ids.join(', ')}). This violates the one-per-date invariant.`;
        errors.push(errorMsg);
        console.error(errorMsg);
      }
    }
    
    // Check for duplicate deviceLogHash (should be prevented by unique index)
    const attendanceCollection = db.collection('attendancerecords');
    
    const hashDuplicates = await attendanceCollection.aggregate([
      {
        $match: {
          deviceLogHash: { $ne: null, $exists: true }
        }
      },
      {
        $group: {
          _id: {
            deviceLogHash: "$deviceLogHash",
            companyId: "$companyId"
          },
          count: { $sum: 1 },
          ids: { $push: "$id" }
        }
      },
      {
        $match: {
          count: { $gt: 1 }
        }
      }
    ]).toArray();
    
    if (hashDuplicates.length > 0) {
      for (const dup of hashDuplicates) {
        const errorMsg = `[STARTUP VALIDATION] Found ${dup.count} duplicate deviceLogHash records ` +
          `(hash: ${dup._id.deviceLogHash}, companyId: ${dup._id.companyId}, IDs: ${dup.ids.join(', ')}). ` +
          `This violates the idempotency invariant.`;
        errors.push(errorMsg);
        console.error(errorMsg);
      }
    }
    
    return {
      valid: errors.length === 0,
      errors,
      warnings
    };
  } catch (error: any) {
    const errorMsg = `[STARTUP VALIDATION] Error validating unique constraints: ${error.message}`;
    console.error(errorMsg);
    return {
      valid: false,
      errors: [errorMsg],
      warnings
    };
  }
}

/**
 * Startup validation: Detect unexpected attendance collections
 * Fails fast on known legacy collections and warns on unknown attendance_* names.
 */
export async function validateAttendanceCollections(): Promise<InvariantCheckResult> {
  const errors: string[] = [];
  const warnings: string[] = [];

  try {
    const db = mongoose.connection.db;
    if (!db) {
      errors.push('[STARTUP VALIDATION] MongoDB connection not available');
      return { valid: false, errors, warnings };
    }

    const collections = await db.listCollections().toArray();
    const names = collections.map((c) => c.name);

    const legacyFound = names.filter((name) => LEGACY_ATTENDANCE_COLLECTIONS.has(name));
    if (legacyFound.length > 0) {
      errors.push(
        `[STARTUP VALIDATION] Unexpected legacy attendance collections detected: ${legacyFound.join(', ')}. ` +
        `Run attendance migration/cleanup before continuing.`
      );
    }

    const unknownAttendanceCollections = names.filter((name) => {
      if (!name.startsWith('attendance_')) {
        return false;
      }

      if (CANONICAL_ATTENDANCE_COLLECTIONS.has(name)) {
        return false;
      }

      return !name.endsWith('_history');
    });

    if (unknownAttendanceCollections.length > 0) {
      warnings.push(
        `[STARTUP VALIDATION] Unrecognized attendance collections found: ${unknownAttendanceCollections.join(', ')}. ` +
        `Confirm these are intentional.`
      );
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
    };
  } catch (error: any) {
    const errorMsg = `[STARTUP VALIDATION] Error validating attendance collections: ${error.message}`;
    return {
      valid: false,
      errors: [errorMsg],
      warnings,
    };
  }
}

/**
 * Run all startup validations
 * Called during server startup to ensure database integrity
 */
export async function runStartupValidations(): Promise<InvariantCheckResult> {
  console.log('[STARTUP VALIDATION] Starting system invariant checks...');
  
  const allErrors: string[] = [];
  const allWarnings: string[] = [];
  
  // Validate indexes
  console.log('[STARTUP VALIDATION] Checking database indexes...');
  const indexCheck = await validateDatabaseIndexes();
  allErrors.push(...indexCheck.errors);
  allWarnings.push(...indexCheck.warnings);
  
  // Validate unique constraints
  console.log('[STARTUP VALIDATION] Checking unique constraints...');
  const constraintCheck = await validateUniqueConstraints();
  allErrors.push(...constraintCheck.errors);
  allWarnings.push(...constraintCheck.warnings);

  // Validate attendance collection names and detect legacy leftovers
  console.log('[STARTUP VALIDATION] Checking attendance collections...');
  const collectionCheck = await validateAttendanceCollections();
  allErrors.push(...collectionCheck.errors);
  allWarnings.push(...collectionCheck.warnings);
  
  if (allErrors.length > 0) {
    console.error(`[STARTUP VALIDATION] FAILED: ${allErrors.length} error(s) found:`);
    allErrors.forEach(err => console.error(`  - ${err}`));
  }
  
  if (allWarnings.length > 0) {
    console.warn(`[STARTUP VALIDATION] WARNINGS: ${allWarnings.length} warning(s):`);
    allWarnings.forEach(warn => console.warn(`  - ${warn}`));
  }
  
  if (allErrors.length === 0) {
    console.log('[STARTUP VALIDATION] ✓ All checks passed');
  }
  
  return {
    valid: allErrors.length === 0,
    errors: allErrors,
    warnings: allWarnings
  };
}

/**
 * Assert runtime invariant (throws if violated)
 * Use this for critical checks that should never fail in production
 */
export function assertInvariant(
  condition: boolean,
  message: string,
  context?: Record<string, any>
): void {
  if (!condition) {
    const contextStr = context ? ` Context: ${JSON.stringify(context)}` : '';
    const errorMsg = `[INVARIANT ASSERTION FAILED] ${message}${contextStr}`;
    console.error(errorMsg);
    throw new Error(errorMsg);
  }
}

/**
 * Guard clause: Validate required parameters
 * Throws descriptive error if validation fails
 */
export function guardRequired(
  value: any,
  paramName: string,
  context?: string
): void {
  if (value === undefined || value === null) {
    const contextStr = context ? ` in ${context}` : '';
    throw new Error(`[GUARD CLAUSE] Required parameter '${paramName}' is missing${contextStr}`);
  }
}

/**
 * Guard clause: Validate companyId is provided
 * Throws descriptive error if missing
 */
export function guardCompanyId(companyId: string | undefined, operation: string): void {
  if (!companyId || companyId.trim() === '') {
    throw new Error(`[GUARD CLAUSE] companyId is required for ${operation}. This is required for tenant safety.`);
  }
}

/**
 * Guard clause: Validate employeeId is provided
 * Throws descriptive error if missing
 */
export function guardEmployeeId(employeeId: number | undefined, operation: string): void {
  if (employeeId === undefined || employeeId === null) {
    throw new Error(`[GUARD CLAUSE] employeeId is required for ${operation}`);
  }
}

