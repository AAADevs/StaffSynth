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
 * 5. Uses the attendance engine (attendance_days)
 * 
 * @module services/unified-punch-ingestion
 */

import { storage, RawAttendanceLogModel } from '../storage';
import { processEmployeePunch } from './attendance-punch-processor';
import { IAttendanceDay } from '../models/attendance-engine';
import { shiftWindowService } from './shift-window-service';
import { fromZonedTime, toZonedTime } from 'date-fns-tz';
import type { ProcessPunchOptions } from '../models/attendance-engine';
import { recordProcessing } from './punch-rejection-dashboard';
import mongoose from 'mongoose';
import { deleteAttendanceDays, upsertAttendanceDay } from './attendance-writer';
import { resetRawLogsForReplay, updateRawLog, upsertRawLogAndReturn } from './raw-log-writer';
import { getAttendanceView } from '../repositories/attendance-view';
import { withTransaction } from '../lib/with-transaction';
import { getDateKey } from '../utils/date-key';
import { acquireEmployeeLock, releaseEmployeeLock } from './employee-lock';
import { logger } from '../lib/logger';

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
  employeeId?: number | undefined; // Updated to allow undefined
  action?: 'CLOCK_IN' | 'CLOCK_OUT' | 'IGNORED';
  rejectionReason?: RejectionReason;
  error?: string;
}

// ============================================================================
// CONSTANTS
// ============================================================================

const MIN_LOG_TIMESTAMP_MS = new Date('2020-01-01').getTime();
const MAX_FUTURE_DRIFT_MS = 24 * 60 * 60 * 1000; // 24 hours
const EMPLOYEE_LOCK_TTL_MS = 90_000;
const EMPLOYEE_LOCK_TIMEOUT_MS = 15_000;
const EMPLOYEE_LOCK_RETRIES = 3;
const LOCK_RETRY_BASE_MS = 150;

async function logUnmappedDeviceUser(input: IngestPunchInput, reason: string): Promise<void> {
  try {
    const mongooseModule = await import('mongoose');
    const DeviceUnmappedLogModel = mongooseModule.default.model('DeviceUnmappedLog');
    const latest = await DeviceUnmappedLogModel.findOne().sort({ id: -1 }).select({ id: 1 }).lean<any>();
    const nextId = latest && latest.id ? Number(latest.id) + 1 : 1;
    const payloadHash = JSON.stringify(input.rawPayload || null);
    const deviceLogHash = Buffer
      .from(`${input.companyId}|${input.deviceId}|${input.deviceUserId}|${new Date(input.punchTimeUTC).toISOString()}|${payloadHash}`)
      .toString('base64')
      .slice(0, 120);

    await DeviceUnmappedLogModel.updateOne(
      {
        companyId: input.companyId,
        biometricId: input.deviceUserId,
        logTime: input.punchTimeUTC,
      },
      {
        $setOnInsert: {
          id: nextId,
          deviceId: input.deviceId,
          companyId: input.companyId,
          biometricId: input.deviceUserId,
          deviceUserName: String((input.rawPayload as any)?.name || (input.rawPayload as any)?.deviceUserName || ''),
          logTime: input.punchTimeUTC,
          verifyMode: typeof (input.rawPayload as any)?.verifyMode === 'number' ? (input.rawPayload as any).verifyMode : undefined,
          deviceLogHash,
          reason,
          createdAt: new Date(),
        },
      },
      { upsert: true }
    );
  } catch (error) {
    logger.warn('[INGEST] Failed to log unmapped device user', {
      companyId: input.companyId,
      deviceId: input.deviceId,
      deviceUserId: input.deviceUserId,
      reason,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

function rawLogUniqueFilter(input: IngestPunchInput) {
  return {
    companyId: String(input.companyId).trim(),
    deviceId: String(input.deviceId).trim(),
    deviceUserId: String(input.deviceUserId).trim(),
    punchTimeUTC: new Date(input.punchTimeUTC),
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function acquireEmployeeProcessingLock(companyId: string, employeeId: number): Promise<string> {
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= EMPLOYEE_LOCK_RETRIES; attempt++) {
    try {
      return await acquireEmployeeLock(companyId, employeeId, EMPLOYEE_LOCK_TTL_MS, EMPLOYEE_LOCK_TIMEOUT_MS);
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (attempt === EMPLOYEE_LOCK_RETRIES) break;
      const jitter = Math.floor(Math.random() * LOCK_RETRY_BASE_MS);
      const backoffMs = Math.min(2_000, LOCK_RETRY_BASE_MS * 2 ** (attempt - 1) + jitter);
      await delay(backoffMs);
    }
  }

  throw new Error(
    `[INGEST] Failed to acquire employee lock company=${companyId} employee=${employeeId}: ${lastError?.message || 'unknown error'}`
  );
}

// ============================================================================
// MAIN INGESTION FUNCTION
// ============================================================================

/**
 * Ingest a single punch through the unified pipeline.
 * This is the ONLY function that should be used to process biometric punches.
 */
export async function ingestPunch(input: IngestPunchInput): Promise<IngestPunchResult> {
  const startTime = Date.now();
  const normalizedInput: IngestPunchInput = {
    ...input,
    companyId: String(input.companyId).trim(),
    deviceId: String(input.deviceId).trim(),
    deviceUserId: String(input.deviceUserId).trim(),
    punchTimeUTC: new Date(input.punchTimeUTC),
  };

  return withTransaction(async (session) => {
    let rawLog: any;
    try {
      rawLog = await upsertRawLogAndReturn(
        rawLogUniqueFilter(normalizedInput),
        {
          companyId: normalizedInput.companyId,
          deviceId: normalizedInput.deviceId,
          deviceUserId: normalizedInput.deviceUserId,
          punchTimeUTC: normalizedInput.punchTimeUTC,
          receivedAt: new Date(),
          source: normalizedInput.source,
          isValid: true,
          isProcessed: false,
          rejectedReason: null,
          processedAt: null,
          employeeId: null,
          rawPayload: normalizedInput.rawPayload || null,
          processingAttempts: 0,
          lastProcessingError: null,
        },
        session
      );
    } catch (error: any) {
      if (error?.code === 11000) {
        const existing = await RawAttendanceLogModel.findOne(rawLogUniqueFilter(normalizedInput)).session(session);
        return {
          success: false,
          rawLogId: existing?._id?.toString(),
          employeeId: existing?.employeeId ?? undefined,
          rejectionReason: 'DUPLICATE',
          error: 'Duplicate raw punch (unique index)',
        };
      }
      throw error;
    }

    if (!rawLog) {
      throw new Error('[INGEST] Failed to create or load raw attendance log');
    }

    if (rawLog.isProcessed) {
      const employeeId = rawLog.employeeId ?? undefined;
      return {
        success: false,
        rawLogId: rawLog._id.toString(),
        employeeId,
        rejectionReason: 'DUPLICATE' as const,
        error: 'Punch already processed',
      };
    }

    await updateRawLog(
      { _id: rawLog._id },
      { $inc: { processingAttempts: 1 } },
      session
    );

    const punchTimeMs = normalizedInput.punchTimeUTC.getTime();
    const now = Date.now();

    if (punchTimeMs < MIN_LOG_TIMESTAMP_MS) {
      await markAsRejected(rawLog._id, 'PAST_TIMESTAMP', 'Punch time before 2020-01-01', session, normalizedInput);
      return {
        success: false,
        rawLogId: rawLog._id.toString(),
        rejectionReason: 'PAST_TIMESTAMP',
        error: 'Punch time too old (before 2020)',
      };
    }

    if (punchTimeMs > now + MAX_FUTURE_DRIFT_MS) {
      await markAsRejected(rawLog._id, 'FUTURE_TIMESTAMP', 'Punch time more than 24h in future', session, normalizedInput);
      return {
        success: false,
        rawLogId: rawLog._id.toString(),
        rejectionReason: 'FUTURE_TIMESTAMP',
        error: 'Punch time too far in future (>24h)',
      };
    }

    const employee = await storage.findEmployeeByDeviceIdentifierForCompany(
      normalizedInput.companyId,
      normalizedInput.deviceUserId
    );

    if (!employee) {
      await markAsRejected(rawLog._id, 'NO_EMPLOYEE_MAPPING', `No employee mapped to device user ${normalizedInput.deviceUserId}`, session, normalizedInput);
      await logUnmappedDeviceUser(normalizedInput, 'NO_EMPLOYEE_MAPPING');
      return {
        success: false,
        rawLogId: rawLog._id.toString(),
        rejectionReason: 'NO_EMPLOYEE_MAPPING',
        error: `No employee found for biometric ID: ${normalizedInput.deviceUserId}`,
      };
    }

    if (employee.companyId !== normalizedInput.companyId) {
      await markAsRejected(rawLog._id, 'COMPANY_MISMATCH', `Employee ${employee.id} belongs to different company`, session, normalizedInput, employee.id);
      return {
        success: false,
        rawLogId: rawLog._id.toString(),
        employeeId: employee.id,
        rejectionReason: 'COMPANY_MISMATCH',
        error: 'Employee belongs to different company',
      };
    }

    await updateRawLog(
      { _id: rawLog._id },
      { $set: { employeeId: employee.id } },
      session
    );

    const lockOwnerId = await acquireEmployeeProcessingLock(normalizedInput.companyId, employee.id);

    try {

      const companySettings = await storage.getCompanySettings(normalizedInput.companyId);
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
              normalizedInput.punchTimeUTC,
              normalizedShift,
              normalizedInput.companyId,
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

        if (!shiftWindow) {
          shiftWindow = shiftWindowService.getDefaultShiftWindow(normalizedInput.punchTimeUTC, companyTimezone);
        }
      } catch {
        shiftWindow = shiftWindowService.getDefaultShiftWindow(normalizedInput.punchTimeUTC, companyTimezone);
      }

      const currentDay = (await getAttendanceView({
        op: 'findOne',
        filters: {
          companyId: normalizedInput.companyId,
          employeeId: employee.id,
          workDate: shiftWindow!.startUTC,
        },
      })) as IAttendanceDay | null;

      const { result: procResult, attendance } = await processEmployeePunch(
        employee.id,
        normalizedInput.companyId,
        normalizedInput.punchTimeUTC,
        normalizedInput.deviceId,
        {
          shiftWindow,
          source: normalizedInput.source === 'push' ? 'biometric' : 'biometric',
          employeeTimezone: companyTimezone,
        },
        currentDay
      );

      await upsertAttendanceDay(attendance, session);

      await updateRawLog(
        { _id: rawLog._id },
        {
          $set: {
            isProcessed: true,
            processedAt: new Date(),
            isValid: true,
            rejectedReason: null,
            lastProcessingError: null,
          },
        },
        session
      );

      recordProcessing(normalizedInput.companyId);

      return {
        success: true,
        rawLogId: rawLog._id.toString(),
        employeeId: employee.id,
        action: procResult.action,
      };
    } catch (error: any) {
      const message = error?.message || 'Unexpected processing error';
      await markAsRejected(rawLog._id, 'PROCESSING_ERROR', message, session, normalizedInput, employee.id);
      return {
        success: false,
        rawLogId: rawLog._id.toString(),
        employeeId: employee.id,
        rejectionReason: 'PROCESSING_ERROR',
        error: message,
      };
    } finally {
      await releaseEmployeeLock(normalizedInput.companyId, employee.id, lockOwnerId).catch(() => null);
    }
  });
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
    let result: IngestPunchResult;
    try {
      result = await ingestPunch(punch);
    } catch (error) {
      const parsed = error instanceof Error ? error : new Error(String(error));
      result = {
        success: false,
        rejectionReason: 'PROCESSING_ERROR',
        error: parsed.message,
      };
    }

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
  errorMessage: string,
  session?: mongoose.ClientSession,
  input?: IngestPunchInput,
  employeeId?: number
): Promise<void> {
  if (!session) {
    throw new Error('[INGEST] markAsRejected requires active transaction session');
  }

  await updateRawLog(
    { _id: rawLogId },
    {
      $set: {
        isValid: false,
        isProcessed: true,
        processedAt: new Date(),
        rejectedReason: reason,
        lastProcessingError: errorMessage,
      },
    },
    session
  );

  if (input) {
    logger.attendanceRejection('INGESTION', reason, {
      companyId: input.companyId,
      deviceId: input.deviceId,
      deviceUserId: input.deviceUserId,
      employeeId,
      punchTimeUTC: input.punchTimeUTC,
      data: {
        rawLogId: String(rawLogId),
        errorMessage,
      },
    });
  }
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
  
  const rejectedReasonFilter = options?.reason
    ? { $eq: options.reason }
    : { $ne: 'NO_EMPLOYEE_MAPPING' };

  const query: any = {
    companyId,
    isProcessed: true,
    isValid: false,
    processingAttempts: { $lt: maxAttempts },
    rejectedReason: rejectedReasonFilter,
  };
  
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
  await withTransaction(async (session) => {
    await resetRawLogsForReplay(
      { _id: { $in: failedLogs.map((l: any) => l._id) } },
      session
    );
  });
  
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
    includeNoEmployeeMapping?: boolean;
  }
): Promise<BatchIngestResult> {
  const limit = options?.limit ?? 500;

  const failedFilter = options?.includeNoEmployeeMapping
    ? { isProcessed: true, isValid: false }
    : { isProcessed: true, isValid: false, rejectedReason: { $ne: 'NO_EMPLOYEE_MAPPING' } };

  const query: any = {
    companyId,
    $or: [
      { isProcessed: false },
      failedFilter,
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

  await withTransaction(async (session) => {
    await resetRawLogsForReplay(
      { _id: { $in: logs.map((l: any) => l._id) } },
      session
    );
  });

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

export async function getUnmappedDeviceUsersFromRawLogs(
  companyId: string,
  options?: {
    startDate?: Date;
    endDate?: Date;
    limit?: number;
  }
): Promise<Array<{ deviceUserId: string; occurrences: number; firstSeen: Date; lastSeen: Date; deviceIds: string[] }>> {
  const match: any = {
    companyId,
    rejectedReason: 'NO_EMPLOYEE_MAPPING',
  };

  if (options?.startDate || options?.endDate) {
    match.punchTimeUTC = {} as any;
    if (options.startDate) match.punchTimeUTC.$gte = options.startDate;
    if (options.endDate) match.punchTimeUTC.$lte = options.endDate;
  }

  const rows = await RawAttendanceLogModel.aggregate([
    { $match: match },
    {
      $group: {
        _id: '$deviceUserId',
        occurrences: { $sum: 1 },
        firstSeen: { $min: '$punchTimeUTC' },
        lastSeen: { $max: '$punchTimeUTC' },
        deviceIds: { $addToSet: '$deviceId' },
      },
    },
    { $sort: { occurrences: -1, lastSeen: -1 } },
    { $limit: Math.max(1, options?.limit ?? 100) },
  ]);

  return rows.map((row: any) => ({
    deviceUserId: String(row._id),
    occurrences: Number(row.occurrences || 0),
    firstSeen: new Date(row.firstSeen),
    lastSeen: new Date(row.lastSeen),
    deviceIds: Array.isArray(row.deviceIds) ? row.deviceIds.map((v: unknown) => String(v)) : [],
  }));
}

export async function reprocessNoEmployeeMappingRange(
  companyId: string,
  startDate: Date,
  endDate: Date,
  options?: {
    deviceId?: string;
    batchSize?: number;
  }
): Promise<BatchIngestResult> {
  const batchSize = Math.max(1, options?.batchSize ?? 500);
  const query: any = {
    companyId,
    rejectedReason: 'NO_EMPLOYEE_MAPPING',
    punchTimeUTC: { $gte: startDate, $lte: endDate },
  };
  if (options?.deviceId) query.deviceId = options.deviceId;

  const rejectedLogs = await RawAttendanceLogModel.find(query)
    .sort({ punchTimeUTC: 1 })
    .lean();

  if (rejectedLogs.length === 0) {
    return { total: 0, successful: 0, failed: 0, duplicates: 0, results: [] };
  }

  const affectedDeviceUserIds = Array.from(new Set(rejectedLogs.map((log: any) => String(log.deviceUserId)).filter(Boolean)));
  const affectedEmployeeIds = new Set<number>();
  for (const deviceUserId of affectedDeviceUserIds) {
    const employee = await storage.findEmployeeByDeviceIdentifierForCompany(companyId, deviceUserId);
    if (employee?.id) {
      affectedEmployeeIds.add(employee.id);
    }
  }

  const replayQuery: any = {
    companyId,
    punchTimeUTC: { $gte: startDate, $lte: endDate },
    $or: [
      { deviceUserId: { $in: affectedDeviceUserIds } },
      ...(affectedEmployeeIds.size > 0 ? [{ employeeId: { $in: Array.from(affectedEmployeeIds) } }] : []),
    ],
  };
  if (options?.deviceId) replayQuery.deviceId = options.deviceId;

  const logs = await RawAttendanceLogModel.find(replayQuery)
    .sort({ punchTimeUTC: 1 })
    .lean();

  if (logs.length === 0) {
    return { total: 0, successful: 0, failed: 0, duplicates: 0, results: [] };
  }

  const workStart = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate(), 0, 0, 0, 0));
  const workEnd = new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), endDate.getUTCDate(), 23, 59, 59, 999));

  await withTransaction(async (session) => {
    if (affectedEmployeeIds.size > 0) {
      await deleteAttendanceDays(
        {
          companyId,
          employeeId: { $in: Array.from(affectedEmployeeIds) },
          workDate: { $gte: workStart, $lte: workEnd },
        },
        session
      );
    }

    await resetRawLogsForReplay(
      { _id: { $in: logs.map((l: any) => l._id) } },
      session
    );
  });

  let total = 0;
  let successful = 0;
  let failed = 0;
  let duplicates = 0;
  let results: IngestPunchResult[] = [];

  for (let i = 0; i < logs.length; i += batchSize) {
    const batch = logs.slice(i, i + batchSize).map((log: any) => ({
      companyId: log.companyId,
      deviceId: log.deviceId,
      deviceUserId: log.deviceUserId,
      punchTimeUTC: log.punchTimeUTC,
      source: log.source,
      rawPayload: log.rawPayload ?? undefined,
    }));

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

  await withTransaction(async (session) => {
    await resetRawLogsForReplay(query, session);
  });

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

  const deleteQuery = deviceId ? { companyId, deviceId } : { companyId };

  const resetQuery: any = { companyId };
  if (deviceId) resetQuery.deviceId = deviceId;

  await withTransaction(async (session) => {
    await deleteAttendanceDays(deleteQuery, session);
    await resetRawLogsForReplay(resetQuery, session);
  });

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
