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
import { fromZonedTime } from 'date-fns-tz';
import type { ProcessPunchOptions } from '../models/attendance-engine';
import { recordProcessing } from './punch-rejection-dashboard';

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
