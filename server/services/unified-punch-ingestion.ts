/**
 * Unified Punch Ingestion Pipeline
 * 
 * This is the SINGLE entry point for ALL biometric punches, whether from:
 * - PUSH mode (device sends HTTP POST)
 * - PULL mode (server fetches via ZKLib)
 * 
 * PRINCIPLES:
 * 1. Every punch is written to raw_attendance_logs FIRST (audit trail)
 * 2. Mapping check is MANDATORY - no silent drops
 * 3. Idempotent processing - duplicate punches are detected and logged
 * 4. All rejections are recorded with reasons
 * 5. Uses the new attendance engine (attendance_days_v2)
 * 
 * @module services/unified-punch-ingestion
 */

import { storage, RawAttendanceLogModel } from '../storage';
import { processEmployeePunch } from './attendance-punch-processor';
import { shiftWindowService } from './shift-window-service';
import { logger } from '../lib/logger';
import { fromZonedTime, toZonedTime } from 'date-fns-tz';
import type { ProcessPunchOptions } from '../models/attendance-engine';
import { recordProcessing } from './punch-rejection-dashboard';
import mongoose from 'mongoose';

// ============================================================================
// TYPES
// ============================================================================

export type PunchSource = 'push' | 'pull';

export type RejectionReason = 
  | 'NO_EMPLOYEE_MAPPING'
  | 'DUPLICATE'
  | 'FUTURE_TIMESTAMP'
  | 'PAST_TIMESTAMP'
  | 'INVALID_DEVICE'
  | 'COMPANY_MISMATCH'
  | 'SESSION_CONFLICT'
  | 'PROCESSING_ERROR'
  | 'MANUAL_REJECTION';

export interface IngestPunchInput {
  companyId: string;
  deviceId: string;
  deviceUserId: string;           // biometricId from device
  punchTimeUTC: Date;             // Already in UTC
  source: PunchSource;
  rawPayload?: Record<string, unknown>;
}

export interface IngestPunchResult {
  success: boolean;
  rawLogId?: string;              // MongoDB _id of raw_attendance_logs entry
  employeeId?: number;
  action?: 'CLOCK_IN' | 'CLOCK_OUT' | 'IGNORED';
  rejectionReason?: RejectionReason;
  error?: string;
}

// ============================================================================
// CONSTANTS
// ============================================================================

const MIN_LOG_TIMESTAMP_MS = new Date('2020-01-01').getTime();
const MAX_FUTURE_DRIFT_MS = 24 * 60 * 60 * 1000; // 24 hours

// ============================================================================
// MAIN INGESTION FUNCTION
// ============================================================================

/**
 * Ingest a single punch through the unified pipeline.
 * This is the ONLY function that should be used to process biometric punches.
 */
export async function ingestPunch(input: IngestPunchInput): Promise<IngestPunchResult> {
  const startTime = Date.now();
  
  // Step 1: Write to raw_attendance_logs FIRST (audit trail)
  let rawLog: any;
  try {
    rawLog = await RawAttendanceLogModel.findOneAndUpdate(
      {
        companyId: input.companyId,
        deviceId: input.deviceId,
        deviceUserId: input.deviceUserId,
        punchTimeUTC: input.punchTimeUTC,
      },
      {
        $setOnInsert: {
          companyId: input.companyId,
          deviceId: input.deviceId,
          deviceUserId: input.deviceUserId,
          punchTimeUTC: input.punchTimeUTC,
          receivedAt: new Date(),
          source: input.source,
          isValid: true,
          isProcessed: false,
          rejectedReason: null,
          processedAt: null,
          employeeId: null,
          rawPayload: input.rawPayload || null,
          processingAttempts: 0,
          lastProcessingError: null,
        },
      },
      {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true,
      }
    );
  } catch (error: any) {
    // Check for duplicate key error (E11000)
    if (error.code === 11000) {
      // This punch already exists - find it
      rawLog = await RawAttendanceLogModel.findOne({
        companyId: input.companyId,
        deviceId: input.deviceId,
        deviceUserId: input.deviceUserId,
        punchTimeUTC: input.punchTimeUTC,
      });
      
      if (rawLog?.isProcessed) {
        logger.attendance({
          stage: 'INGESTION',
          action: 'DUPLICATE_DETECTED',
          success: false,
          reason: 'DUPLICATE',
          companyId: input.companyId,
          deviceId: input.deviceId,
          deviceUserId: input.deviceUserId,
          punchTimeUTC: input.punchTimeUTC,
          employeeId: rawLog.employeeId,
        });
        
        return {
          success: false,
          rawLogId: rawLog._id.toString(),
          employeeId: rawLog.employeeId,
          rejectionReason: 'DUPLICATE',
          error: 'Punch already processed',
        };
      }
    } else {
      logger.attendanceRejection('INGESTION', 'PROCESSING_ERROR', {
        companyId: input.companyId,
        deviceId: input.deviceId,
        deviceUserId: input.deviceUserId,
        data: { error: error.message },
      });
      
      return {
        success: false,
        rejectionReason: 'PROCESSING_ERROR',
        error: `Failed to create raw log: ${error.message}`,
      };
    }
  }
  
  const rawLogId = rawLog._id.toString();
  
  // Check if already processed (idempotent check)
  if (rawLog.isProcessed) {
    logger.attendance({
      stage: 'INGESTION',
      action: 'ALREADY_PROCESSED',
      success: false,
      reason: 'DUPLICATE',
      companyId: input.companyId,
      deviceId: input.deviceId,
      deviceUserId: input.deviceUserId,
      employeeId: rawLog.employeeId,
    });
    
    return {
      success: false,
      rawLogId,
      employeeId: rawLog.employeeId,
      rejectionReason: 'DUPLICATE',
      error: 'Punch already processed',
    };
  }
  
  // Increment processing attempts
  await RawAttendanceLogModel.updateOne(
    { _id: rawLog._id },
    { $inc: { processingAttempts: 1 } }
  );
  
  // Step 2: Validate timestamp
  const punchTimeMs = input.punchTimeUTC.getTime();
  const now = Date.now();
  
  if (punchTimeMs < MIN_LOG_TIMESTAMP_MS) {
    await markAsRejected(rawLog._id, 'PAST_TIMESTAMP', 'Punch time before 2020-01-01');
    logger.attendanceRejection('VALIDATION', 'PAST_TIMESTAMP', {
      companyId: input.companyId,
      deviceId: input.deviceId,
      deviceUserId: input.deviceUserId,
      punchTimeUTC: input.punchTimeUTC,
    });
    
    return {
      success: false,
      rawLogId,
      rejectionReason: 'PAST_TIMESTAMP',
      error: 'Punch time too old (before 2020)',
    };
  }
  
  if (punchTimeMs > now + MAX_FUTURE_DRIFT_MS) {
    await markAsRejected(rawLog._id, 'FUTURE_TIMESTAMP', 'Punch time more than 24h in future');
    logger.attendanceRejection('VALIDATION', 'FUTURE_TIMESTAMP', {
      companyId: input.companyId,
      deviceId: input.deviceId,
      deviceUserId: input.deviceUserId,
      punchTimeUTC: input.punchTimeUTC,
    });
    
    return {
      success: false,
      rawLogId,
      rejectionReason: 'FUTURE_TIMESTAMP',
      error: 'Punch time too far in future (>24h)',
    };
  }
  
  // Step 3: Employee mapping (MANDATORY)
  let employee = await storage.findEmployeeByBiometricId(input.deviceUserId);
  
  // Fallback: try by employeeId if biometricId not found
  if (!employee) {
    employee = await storage.findEmployeeByEmployeeId(input.deviceUserId);
  }
  
  if (!employee) {
    await markAsRejected(rawLog._id, 'NO_EMPLOYEE_MAPPING', `No employee mapped to device user ${input.deviceUserId}`);
    
    // Also log to device_unmapped_logs for admin visibility
    try {
      await storage.createDeviceUnmappedLog({
        deviceId: input.deviceId,
        companyId: input.companyId,
        biometricId: input.deviceUserId,
        logTime: input.punchTimeUTC,
        reason: 'NO_EMPLOYEE_MAPPING',
      });
    } catch (e) {
      // Don't fail if unmapped log creation fails
    }
    
    logger.attendanceRejection('MAPPING', 'NO_EMPLOYEE_MAPPING', {
      companyId: input.companyId,
      deviceId: input.deviceId,
      deviceUserId: input.deviceUserId,
      punchTimeUTC: input.punchTimeUTC,
    });
    
    return {
      success: false,
      rawLogId,
      rejectionReason: 'NO_EMPLOYEE_MAPPING',
      error: `No employee found for biometric ID: ${input.deviceUserId}`,
    };
  }
  
  // Verify company match
  if (employee.companyId !== input.companyId) {
    await markAsRejected(rawLog._id, 'COMPANY_MISMATCH', `Employee ${employee.id} belongs to different company`);
    logger.attendanceRejection('MAPPING', 'COMPANY_MISMATCH', {
      companyId: input.companyId,
      deviceId: input.deviceId,
      deviceUserId: input.deviceUserId,
      employeeId: employee.id,
      data: { employeeCompanyId: employee.companyId },
    });
    
    return {
      success: false,
      rawLogId,
      employeeId: employee.id,
      rejectionReason: 'COMPANY_MISMATCH',
      error: 'Employee belongs to different company',
    };
  }
  
  // Update raw log with employee mapping
  await RawAttendanceLogModel.updateOne(
    { _id: rawLog._id },
    { $set: { employeeId: employee.id } }
  );
  
  logger.attendanceSuccess('MAPPING', 'EMPLOYEE_MAPPED', {
    companyId: input.companyId,
    deviceId: input.deviceId,
    deviceUserId: input.deviceUserId,
    employeeId: employee.id,
    punchTimeUTC: input.punchTimeUTC,
  });
  
  // Step 4: Get shift window for processing
  const companySettings = await storage.getCompanySettings(input.companyId);
  const companyTimezone = companySettings?.timezone || 'UTC';
  
  let shiftWindow: ProcessPunchOptions['shiftWindow'] | undefined;
  
  try {
    if (employee.shiftId) {
      const shift = await storage.getShift(employee.shiftId);
      if (shift) {
        const normalizedShift = {
          id: shift.id,
          name: shift.name,
          description: shift.description ?? null,
          createdAt: shift.createdAt,
          startTime: shift.startTime,
          endTime: shift.endTime,
          daysOfWeek: shift.daysOfWeek,
          clockInLateMargin: shift.clockInLateMargin ?? null,
          clockOutEarlyMargin: shift.clockOutEarlyMargin ?? null,
        };
        
        const sw = await shiftWindowService.getShiftWindow(
          input.punchTimeUTC,
          normalizedShift,
          input.companyId,
          employee.id
        );
        
        shiftWindow = {
          startUTC: sw.shiftStartDatetime,
          endUTC: sw.shiftEndDatetime,
          graceInMinutes: shift.clockInLateMargin ?? 0,
          graceOutMinutes: shift.clockOutEarlyMargin ?? 0,
        };
      }
    }
    
    // Fallback to default shift window if no shift assigned
    if (!shiftWindow) {
      shiftWindow = shiftWindowService.getDefaultShiftWindow(input.punchTimeUTC, companyTimezone);
    }
  } catch (shiftError: any) {
    // Use default if shift window calculation fails
    shiftWindow = shiftWindowService.getDefaultShiftWindow(input.punchTimeUTC, companyTimezone);
  }
  
  // Step 5: Process through punch processor
  try {
    const result = await processEmployeePunch(
      employee.id,
      input.companyId,
      input.punchTimeUTC,
      input.deviceId,
      {
        shiftWindow,
        source: input.source === 'push' ? 'biometric' : 'biometric',
        employeeTimezone: companyTimezone,
      }
    );
    
    // Mark as processed
    await RawAttendanceLogModel.updateOne(
      { _id: rawLog._id },
      {
        $set: {
          isProcessed: true,
          processedAt: new Date(),
          isValid: true,
          rejectedReason: null,
          lastProcessingError: null,
        },
      }
    );
    
    const durationMs = Date.now() - startTime;
    
    logger.attendanceSuccess('PROCESSING', result.action, {
      companyId: input.companyId,
      deviceId: input.deviceId,
      deviceUserId: input.deviceUserId,
      employeeId: employee.id,
      punchTimeUTC: input.punchTimeUTC,
      durationMs,
      data: {
        state: result.state,
        status: result.status,
        flags: result.flags,
      },
    });
    
    // Emit WebSocket event for real-time UI updates
    try {
      const { attendanceWebSocketService } = await import('./attendance-websocket');
      attendanceWebSocketService.emitPunchProcessed(
        input.companyId,
        employee.id,
        result.action,
        {
          deviceId: input.deviceId,
          punchTimeUTC: input.punchTimeUTC,
          state: result.state,
          status: result.status,
        }
      );
    } catch {
      // WebSocket not initialized - ignore
    }
    
    // Track processing for alert health monitoring
    recordProcessing(input.companyId);

    // Mirror attendance into legacy views (attendance_days + attendance_sessions)
    await syncLegacyAttendanceViews({
      companyId: input.companyId,
      employeeId: employee.id,
      deviceId: input.deviceId,
      deviceUserId: input.deviceUserId,
      punchTimeUTC: input.punchTimeUTC,
      action: result.action,
      status: result.status,
      clockIn: result.clockIn,
      clockOut: result.clockOut,
      workMinutes: result.workMinutes,
      companyTimezone,
    });
    
    return {
      success: true,
      rawLogId,
      employeeId: employee.id,
      action: result.action,
    };
  } catch (processingError: any) {
    await markAsRejected(rawLog._id, 'PROCESSING_ERROR', processingError.message);
    
    logger.attendanceRejection('PROCESSING', 'PROCESSING_ERROR', {
      companyId: input.companyId,
      deviceId: input.deviceId,
      deviceUserId: input.deviceUserId,
      employeeId: employee.id,
      punchTimeUTC: input.punchTimeUTC,
      data: { error: processingError.message },
    });
    
    return {
      success: false,
      rawLogId,
      employeeId: employee.id,
      rejectionReason: 'PROCESSING_ERROR',
      error: processingError.message,
    };
  }
}

type LegacySyncInput = {
  companyId: string;
  employeeId: number;
  deviceId: string;
  deviceUserId: string;
  punchTimeUTC: Date;
  action: 'CLOCK_IN' | 'CLOCK_OUT' | 'IGNORED';
  status: 'present' | 'absent' | 'halfday' | 'paid_leave';
  clockIn: Date | null;
  clockOut: Date | null;
  workMinutes: number;
  companyTimezone: string;
};

function formatWorkDateString(punchTimeUTC: Date, timezone: string): string {
  const zoned = toZonedTime(punchTimeUTC, timezone);
  const year = zoned.getFullYear();
  const month = String(zoned.getMonth() + 1).padStart(2, '0');
  const day = String(zoned.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function mapLegacyStatus(status: LegacySyncInput["status"]): string {
  if (status === 'present') return 'PRESENT';
  if (status === 'halfday') return 'HALF_DAY';
  if (status === 'paid_leave') return 'PAID_LEAVE';
  return 'ABSENT';
}

async function syncLegacyAttendanceViews(input: LegacySyncInput): Promise<void> {
  if (input.action === 'IGNORED') return;

  const AttendanceDayNewModel = mongoose.model("AttendanceDayNew");
  const AttendanceSessionModel = mongoose.model("AttendanceSession");

  const workDateAnchor = input.clockIn ?? input.punchTimeUTC;
  const workDate = formatWorkDateString(workDateAnchor, input.companyTimezone);
  const status = mapLegacyStatus(input.status);

  const existingDay = await AttendanceDayNewModel.findOne({
    companyId: input.companyId,
    employeeId: input.employeeId,
    workDate,
  }).select({ isOverridden: 1 }).lean<{ isOverridden?: boolean }>();

  if (existingDay?.isOverridden) {
    return;
  }

  await AttendanceDayNewModel.updateOne(
    { companyId: input.companyId, employeeId: input.employeeId, workDate },
    {
      $set: {
        clockInUTC: input.clockIn ?? null,
        clockOutUTC: input.clockOut ?? null,
        workMinutes: input.workMinutes ?? 0,
        source: "BIOMETRIC",
        deviceId: input.deviceId,
        status,
        isOverridden: false,
      },
    },
    { upsert: true }
  );

  if (input.action === 'CLOCK_IN') {
    await AttendanceSessionModel.updateOne(
      { companyId: input.companyId, employeeId: input.employeeId },
      {
        $set: {
          companyId: input.companyId,
          employeeId: input.employeeId,
          biometricId: input.deviceUserId,
          clockInUTC: input.clockIn ?? input.punchTimeUTC,
          deviceId: input.deviceId,
          workDate,
          status: "OPEN",
          source: "BIOMETRIC",
          createdAt: new Date(),
        },
      },
      { upsert: true }
    );
  } else if (input.action === 'CLOCK_OUT') {
    await AttendanceSessionModel.deleteOne({
      companyId: input.companyId,
      employeeId: input.employeeId,
      status: "OPEN",
    });
  }
}

// ============================================================================
// BATCH INGESTION
// ============================================================================

export interface BatchIngestResult {
  total: number;
  successful: number;
  failed: number;
  duplicates: number;
  results: IngestPunchResult[];
}

/**
 * Ingest multiple punches in batch.
 * Each punch is processed independently - one failure doesn't affect others.
 */
export async function ingestPunchBatch(
  punches: IngestPunchInput[]
): Promise<BatchIngestResult> {
  const results: IngestPunchResult[] = [];
  let successful = 0;
  let failed = 0;
  let duplicates = 0;
  
  for (const punch of punches) {
    const result = await ingestPunch(punch);
    results.push(result);
    
    if (result.success) {
      successful++;
    } else if (result.rejectionReason === 'DUPLICATE') {
      duplicates++;
    } else {
      failed++;
    }
  }
  
  return {
    total: punches.length,
    successful,
    failed,
    duplicates,
    results,
  };
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

async function markAsRejected(
  rawLogId: any,
  reason: RejectionReason,
  errorMessage: string
): Promise<void> {
  await RawAttendanceLogModel.updateOne(
    { _id: rawLogId },
    {
      $set: {
        isValid: false,
        isProcessed: true,
        processedAt: new Date(),
        rejectedReason: reason,
        lastProcessingError: errorMessage,
      },
    }
  );
}

/**
 * Get statistics about raw attendance logs for a company
 */
export async function getRawLogStats(companyId: string): Promise<{
  total: number;
  processed: number;
  pending: number;
  rejected: number;
  rejectionsByReason: Record<string, number>;
}> {
  const [
    total,
    processed,
    pending,
    rejectionCounts,
  ] = await Promise.all([
    RawAttendanceLogModel.countDocuments({ companyId }),
    RawAttendanceLogModel.countDocuments({ companyId, isProcessed: true, isValid: true }),
    RawAttendanceLogModel.countDocuments({ companyId, isProcessed: false }),
    RawAttendanceLogModel.aggregate([
      { $match: { companyId, isValid: false } },
      { $group: { _id: '$rejectedReason', count: { $sum: 1 } } },
    ]),
  ]);
  
  const rejectionsByReason: Record<string, number> = {};
  let rejected = 0;
  for (const rc of rejectionCounts) {
    rejectionsByReason[rc._id || 'UNKNOWN'] = rc.count;
    rejected += rc.count;
  }
  
  return {
    total,
    processed,
    pending,
    rejected,
    rejectionsByReason,
  };
}

/**
 * Retry processing for failed punches
 */
export async function retryFailedPunches(
  companyId: string,
  options?: {
    maxAttempts?: number;
    reason?: RejectionReason;
    limit?: number;
  }
): Promise<BatchIngestResult> {
  const maxAttempts = options?.maxAttempts ?? 3;
  const limit = options?.limit ?? 100;
  
  const query: any = {
    companyId,
    isProcessed: true,
    isValid: false,
    processingAttempts: { $lt: maxAttempts },
  };
  
  if (options?.reason) {
    query.rejectedReason = options.reason;
  }
  
  // Don't retry NO_EMPLOYEE_MAPPING - those need admin action
  query.rejectedReason = { $ne: 'NO_EMPLOYEE_MAPPING' };
  
  const failedLogs = await RawAttendanceLogModel.find(query)
    .sort({ receivedAt: 1 })
    .limit(limit);
  
  const punches: IngestPunchInput[] = failedLogs.map((log: any) => ({
    companyId: log.companyId,
    deviceId: log.deviceId,
    deviceUserId: log.deviceUserId,
    punchTimeUTC: log.punchTimeUTC,
    source: log.source,
    rawPayload: log.rawPayload,
  }));
  
  // Reset the logs for reprocessing
  await RawAttendanceLogModel.updateMany(
    { _id: { $in: failedLogs.map((l: any) => l._id) } },
    { $set: { isProcessed: false, isValid: true, rejectedReason: null } }
  );
  
  return ingestPunchBatch(punches);
}

/**
 * Reprocess raw logs for a company (optionally scoped to a device).
 * Resets failed/unprocessed logs and replays them through unified ingestion.
 */
export async function reprocessRawLogs(
  companyId: string,
  options?: {
    deviceId?: string;
    limit?: number;
  }
): Promise<BatchIngestResult> {
  const limit = options?.limit ?? 500;

  const query: any = {
    companyId,
    $or: [
      { isProcessed: false },
      { isProcessed: true, isValid: false, rejectedReason: { $ne: 'NO_EMPLOYEE_MAPPING' } },
    ],
  };

  if (options?.deviceId) {
    query.deviceId = options.deviceId;
  }

  const logs = await RawAttendanceLogModel.find(query)
    .sort({ receivedAt: 1 })
    .limit(limit)
    .lean();

  if (logs.length === 0) {
    return { total: 0, successful: 0, failed: 0, duplicates: 0, results: [] };
  }

  await RawAttendanceLogModel.updateMany(
    { _id: { $in: logs.map((l: any) => l._id) } },
    { $set: { isProcessed: false, isValid: true, rejectedReason: null, lastProcessingError: null } }
  );

  const punches: IngestPunchInput[] = logs.map((log: any) => ({
    companyId: log.companyId,
    deviceId: log.deviceId,
    deviceUserId: log.deviceUserId,
    punchTimeUTC: log.punchTimeUTC,
    source: log.source,
    rawPayload: log.rawPayload ?? undefined,
  }));

  return ingestPunchBatch(punches);
}

/**
 * Reprocess raw logs from the last N days (optionally scoped to a device).
 * Useful for recovering from cursor issues without a full rebuild.
 */
export async function reprocessLastNDays(
  companyId: string,
  daysBack: number = 7,
  options?: {
    deviceId?: string;
    batchSize?: number;
  }
): Promise<BatchIngestResult> {
  const batchSize = options?.batchSize ?? 500;
  const deviceId = options?.deviceId;
  const since = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000);

  const query: any = { companyId, punchTimeUTC: { $gte: since } };
  if (deviceId) query.deviceId = deviceId;

  await RawAttendanceLogModel.updateMany(
    query,
    { $set: { isProcessed: false, isValid: true, rejectedReason: null, lastProcessingError: null } }
  );

  let total = 0;
  let successful = 0;
  let failed = 0;
  let duplicates = 0;
  let results: IngestPunchResult[] = [];

  const cursor = RawAttendanceLogModel.find(query)
    .sort({ punchTimeUTC: 1 })
    .lean()
    .cursor({ batchSize });

  let batch: IngestPunchInput[] = [];
  for await (const log of cursor) {
    batch.push({
      companyId: log.companyId,
      deviceId: log.deviceId,
      deviceUserId: log.deviceUserId,
      punchTimeUTC: log.punchTimeUTC,
      source: log.source,
      rawPayload: log.rawPayload ?? undefined,
    });

    if (batch.length >= batchSize) {
      const result = await ingestPunchBatch(batch);
      total += result.total;
      successful += result.successful;
      failed += result.failed;
      duplicates += result.duplicates;
      results = results.concat(result.results);
      batch = [];
    }
  }

  if (batch.length > 0) {
    const result = await ingestPunchBatch(batch);
    total += result.total;
    successful += result.successful;
    failed += result.failed;
    duplicates += result.duplicates;
    results = results.concat(result.results);
  }

  return { total, successful, failed, duplicates, results };
}

/**
 * Full rebuild of attendance views from raw_attendance_logs.
 * Clears attendance_days/attendance_sessions and replays raw logs in time order.
 */
export async function rebuildAttendanceFromRawLogs(
  companyId: string,
  options?: {
    deviceId?: string;
    batchSize?: number;
  }
): Promise<{
  total: number;
  successful: number;
  failed: number;
  duplicates: number;
}> {
  const batchSize = options?.batchSize ?? 500;
  const deviceId = options?.deviceId;

  const AttendanceDayNewModel = mongoose.model("AttendanceDayNew");
  const AttendanceSessionModel = mongoose.model("AttendanceSession");
  const AttendanceDayEngineModel = mongoose.model("AttendanceDayEngine");

  const deleteQuery = deviceId ? { companyId, deviceId } : { companyId };

  await AttendanceSessionModel.deleteMany(deleteQuery);
  await AttendanceDayNewModel.deleteMany(deleteQuery);
  await AttendanceDayEngineModel.deleteMany(deleteQuery);

  const resetQuery: any = { companyId };
  if (deviceId) resetQuery.deviceId = deviceId;

  await RawAttendanceLogModel.updateMany(
    resetQuery,
    { $set: { isProcessed: false, isValid: true, rejectedReason: null, lastProcessingError: null } }
  );

  let total = 0;
  let successful = 0;
  let failed = 0;
  let duplicates = 0;

  const cursor = RawAttendanceLogModel.find(resetQuery)
    .sort({ punchTimeUTC: 1 })
    .lean()
    .cursor({ batchSize });

  let batch: IngestPunchInput[] = [];
  for await (const log of cursor) {
    batch.push({
      companyId: log.companyId,
      deviceId: log.deviceId,
      deviceUserId: log.deviceUserId,
      punchTimeUTC: log.punchTimeUTC,
      source: log.source,
      rawPayload: log.rawPayload ?? undefined,
    });

    if (batch.length >= batchSize) {
      const result = await ingestPunchBatch(batch);
      total += result.total;
      successful += result.successful;
      failed += result.failed;
      duplicates += result.duplicates;
      batch = [];
    }
  }

  if (batch.length > 0) {
    const result = await ingestPunchBatch(batch);
    total += result.total;
    successful += result.successful;
    failed += result.failed;
    duplicates += result.duplicates;
  }

  return { total, successful, failed, duplicates };
}
