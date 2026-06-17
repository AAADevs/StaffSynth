/**
 * This module does NOT decide attendance.
 * All logic is centralized in attendance-engine.ts.
 */
import ZKLib from 'zklib-js';
import { storage } from '../storage';
import { Request } from 'express';
import mongoose from 'mongoose';
import { fromZonedTime, toZonedTime } from 'date-fns-tz';
import type { ProcessPunchOptions } from '../models/attendance-engine';
import { processEmployeePunch } from './attendance-punch-processor';
import { shiftWindowService } from './shift-window-service';
import { recordSync } from './punch-rejection-dashboard';
import { logger } from '../lib/logger';

// ============================================================================
// CONSTANTS
// ============================================================================
const DEVICE_CONNECTION_TIMEOUT_MS = 15000; // 15 seconds for initial connection
const DEVICE_OPERATION_TIMEOUT_MS = 30000; // 30 seconds for fetching logs
const MIN_LOG_TIMESTAMP_MS = new Date('2020-01-01').getTime(); // Ignore logs before this
const MAX_FUTURE_DRIFT_MS = 24 * 60 * 60 * 1000; // 24 hours max future drift
const SAFE_CURSOR_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours buffer to avoid hard-stop skips
const CURSOR_DRIFT_RESET_MS = 2 * 60 * 60 * 1000; // Reset cursor if it drifts >2h ahead of device logs

async function recordDeviceSyncLog(data: {
  deviceId: number | string;
  companyId: string;
  status: "success" | "failed" | "partial";
  recordsProcessed?: number;
  recordsCreated?: number;
  recordsUpdated?: number;
  recordsFailed?: number;
  errorMessage?: string;
  duration?: number;
}) {
  try {
    await storage.createDeviceSyncLog({
      deviceId: String(data.deviceId),
      companyId: data.companyId,
      syncType: "attendance",
      status: data.status,
      recordsProcessed: data.recordsProcessed ?? 0,
      recordsCreated: data.recordsCreated ?? 0,
      recordsUpdated: data.recordsUpdated ?? 0,
      recordsFailed: data.recordsFailed ?? 0,
      errorMessage: data.errorMessage ?? null,
      completedAt: new Date(),
      duration: data.duration ?? 0,
    });
  } catch (logError: any) {
    console.warn("[BIOMETRIC SYNC] Failed to write sync log:", logError?.message);
  }
}

export interface SyncAttendanceLogsResult {
  success: boolean;
  created: number;
  skipped: number;
  error?: string;
  logsReceived?: number;
  syncDurationMs?: number;
}

export interface SyncAttendanceLogsOptions {
  source?: string;
  forceBackfill?: boolean;
  requestSourceIp?: string | null;
}

/**
 * Extract client IP from request
 */
export function extractClientIP(req: Request): string | null {
  const cfIP = req.headers['cf-connecting-ip'];
  if (cfIP && typeof cfIP === 'string') {
    return cfIP;
  }
  const xForwardedFor = req.headers['x-forwarded-for'];
  if (xForwardedFor) {
    const ips = typeof xForwardedFor === 'string' ? xForwardedFor.split(',') : xForwardedFor;
    const firstIP = typeof ips[0] === 'string' ? ips[0].trim() : null;
    if (firstIP) {
      return firstIP;
    }
  }
  if (req.ip) {
    return req.ip;
  }
  const remoteAddress = req.connection?.remoteAddress || req.socket?.remoteAddress;
  if (remoteAddress) {
    return remoteAddress;
  }
  return null;
}

export interface TestConnectionResult {
  success: boolean;
  message: string;
  details?: {
    ip: string;
    port: number;
    protocol: string;
    connectionTimeMs?: number;
    errorType?: string;
    errorCode?: string;
    logsCount?: number;
  };
}

/**
 * Test connection to a biometric device with detailed diagnostics
 */
export async function testBiometricConnection(device: any): Promise<TestConnectionResult> {
  const startTime = Date.now();
  let zk: any = null;
  
  try {
    // Validate device configuration
    if (!device) {
      return {
        success: false,
        message: 'Device configuration is missing',
        details: { ip: 'N/A', port: 0, protocol: 'unknown', errorType: 'INVALID_CONFIG' },
      };
    }
    
    if (!device.ipAddress) {
      return {
        success: false,
        message: 'Device IP address is not configured',
        details: { ip: 'N/A', port: device.port || 0, protocol: 'ZKTeco', errorType: 'MISSING_IP' },
      };
    }
    
    if (!device.port) {
      return {
        success: false,
        message: 'Device port is not configured',
        details: { ip: device.ipAddress, port: 0, protocol: 'ZKTeco', errorType: 'MISSING_PORT' },
      };
    }

    // Validate IP format
    const ipRegex = /^((25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
    if (!ipRegex.test(String(device.ipAddress))) {
      return {
        success: false,
        message: `Invalid IP address format: ${device.ipAddress}`,
        details: { ip: device.ipAddress, port: device.port, protocol: 'ZKTeco', errorType: 'INVALID_IP_FORMAT' },
      };
    }

    console.log(`[BIOMETRIC TEST] Testing connection to ${device.ipAddress}:${device.port}`);
    
    const timeout = Math.min(device.timeout || 10000, DEVICE_CONNECTION_TIMEOUT_MS);
    zk = new ZKLib(device.ipAddress, device.port, timeout, device.port);
    
    // Connection with timeout
    const connectPromise = zk.createSocket();
    const connectTimeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error(`Connection timeout after ${timeout}ms`)), timeout);
    });
    
    await Promise.race([connectPromise, connectTimeoutPromise]);
    
    const connectionTimeMs = Date.now() - startTime;
    
    // Try to fetch a small sample of logs to verify full connectivity
    let logsCount = 0;
    try {
      const response = await zk.getAttendances();
      logsCount = Array.isArray(response?.data) ? response.data.length : 0;
    } catch (fetchError: any) {
      console.warn(`[BIOMETRIC TEST] Connected but failed to fetch logs:`, fetchError.message);
      // Connection successful even if fetch fails
    }
    
    // Disconnect gracefully
    try {
      await zk.disconnect();
    } catch (disconnectError) {
      // Ignore disconnect errors
    }

    console.log(`[BIOMETRIC TEST] Connection successful to ${device.ipAddress}:${device.port} (${connectionTimeMs}ms, ${logsCount} logs)`);
    
    return {
      success: true,
      message: `Connection successful (${connectionTimeMs}ms latency, ${logsCount} logs available)`,
      details: {
        ip: device.ipAddress,
        port: device.port,
        protocol: 'ZKTeco UDP',
        connectionTimeMs,
        logsCount,
      },
    };
  } catch (error: any) {
    const connectionTimeMs = Date.now() - startTime;
    const errorMessage = error.message || 'Unknown connection error';
    
    // Categorize the error
    let errorType = 'UNKNOWN';
    let errorCode = undefined;
    
    if (errorMessage.includes('timeout')) {
      errorType = 'TIMEOUT';
    } else if (errorMessage.includes('ECONNREFUSED')) {
      errorType = 'CONNECTION_REFUSED';
      errorCode = 'ECONNREFUSED';
    } else if (errorMessage.includes('EHOSTUNREACH')) {
      errorType = 'HOST_UNREACHABLE';
      errorCode = 'EHOSTUNREACH';
    } else if (errorMessage.includes('ENETUNREACH')) {
      errorType = 'NETWORK_UNREACHABLE';
      errorCode = 'ENETUNREACH';
    } else if (errorMessage.includes('ENOTFOUND')) {
      errorType = 'DNS_FAILURE';
      errorCode = 'ENOTFOUND';
    } else if (errorMessage.includes('ECONNRESET')) {
      errorType = 'CONNECTION_RESET';
      errorCode = 'ECONNRESET';
    }
    
    console.error(`[BIOMETRIC TEST] Connection failed to ${device?.ipAddress}:${device?.port}:`, errorMessage, `(${errorType})`);
    
    // Attempt disconnect on error
    if (zk) {
      try {
        await zk.disconnect();
      } catch (disconnectError) {
        // Ignore disconnect errors
      }
    }
    
    return {
      success: false,
      message: errorMessage,
      details: {
        ip: device?.ipAddress || 'N/A',
        port: device?.port || 0,
        protocol: 'ZKTeco UDP',
        connectionTimeMs,
        errorType,
        errorCode,
      },
    };
  }
}

function normalizeToUTC(deviceTimestamp: Date, companyTimezone: string = 'Asia/Karachi'): Date {
  return fromZonedTime(deviceTimestamp, companyTimezone);
}

function deriveWorkDate(punchTimeUTC: Date, timezone: string): string {
  const zoned = toZonedTime(punchTimeUTC, timezone);
  const year = zoned.getFullYear();
  const month = String(zoned.getMonth() + 1).padStart(2, '0');
  const day = String(zoned.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

type NormalizedLog = {
  biometricId: string;
  punchTimeUTC: Date;
  employeeId: number;
  workDate: string;
  explicitPunchType: "IN" | "OUT" | null;
};

/**
 * Fetch logs from device with timeout and error handling
 * CRITICAL: Always fetches fresh device config from storage to handle IP changes
 */
async function fetchLogsFromDevice(device: any): Promise<{ logs: any[]; error: string | null }> {
  let zk: any = null;
  const deviceId = device.id;
  const deviceName = device.deviceName || `Device ${deviceId}`;
  
  try {
    // Validate device config
    if (!device.ipAddress || !device.port) {
      return { logs: [], error: `Device ${deviceName} missing IP or port configuration` };
    }
    
    const timeout = Math.min(device.timeout || DEVICE_CONNECTION_TIMEOUT_MS, DEVICE_CONNECTION_TIMEOUT_MS);
    
    console.log(`[BIOMETRIC FETCH] Connecting to device ${deviceName} at ${device.ipAddress}:${device.port}`);
    
    // Create socket with timeout
    zk = new ZKLib(device.ipAddress, device.port, timeout, device.port);
    
    // Connection with timeout
    const connectPromise = zk.createSocket();
    const connectTimeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error(`Connection timeout after ${timeout}ms`)), timeout);
    });
    
    await Promise.race([connectPromise, connectTimeoutPromise]);
    
    // Fetch attendances with timeout
    const fetchPromise = zk.getAttendances();
    const fetchTimeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error(`Fetch timeout after ${DEVICE_OPERATION_TIMEOUT_MS}ms`)), DEVICE_OPERATION_TIMEOUT_MS);
    });
    
    const response = await Promise.race([fetchPromise, fetchTimeoutPromise]) as any;
    
    // Disconnect gracefully (don't await - non-blocking)
    zk.disconnect().catch((e: any) => {
      console.warn(`[BIOMETRIC FETCH] Disconnect warning for ${deviceName}:`, e.message);
    });
    
    const logs = Array.isArray(response?.data) ? response.data : [];
    console.log(`[BIOMETRIC FETCH] Received ${logs.length} logs from device ${deviceName}`);
    
    return { logs, error: null };
  } catch (error: any) {
    const errorMessage = error.message || 'Unknown device error';
    console.error(`[BIOMETRIC FETCH] Error fetching from device ${deviceName}:`, errorMessage);
    
    // Attempt disconnect on error
    if (zk) {
      try {
        await zk.disconnect();
      } catch (disconnectError) {
        // Ignore disconnect errors
      }
    }
    
    return { logs: [], error: errorMessage };
  }
}

/**
 * Resolve process options for a punch (shift window + timezone)
 */
async function resolveProcessOptions(
  companyId: string,
  employee: any,
  punchTimeUTC: Date,
  employeeTimezone: string
): Promise<ProcessPunchOptions | null> {
  try {
    const shift = employee?.shift ?? null;
    const window = await shiftWindowService.getShiftWindow(punchTimeUTC, shift as any, companyId, employee.id);
    const shiftWindow = {
      startUTC: window.shiftStart,
      endUTC: window.shiftEnd,
      graceInMinutes: (shift && (shift.clockInLateMargin ?? shift.clockInLateMargin === 0) ? (shift.clockInLateMargin as number) : 0),
      graceOutMinutes: (shift && (shift.clockOutEarlyMargin ?? shift.clockOutEarlyMargin === 0) ? (shift.clockOutEarlyMargin as number) : 0),
    };
    return {
      shiftWindow,
      employeeTimezone,
      source: 'biometric',
      workDate: window.workDate,
    };
  } catch {
    return null;
  }
}

export async function cleanupOrphanOpenSessions(): Promise<number> {
  // No-op: attendance cleanup decisions are handled by attendance-engine.ts.
  return 0;
}

/**
 * RAW + DUMB BIOMETRIC SYNC
 * 
 * Pipeline:
 * fetchLogsFromDevice() → normalizeToUTC() → ingestPunchBatch() → raw_attendance_logs + attendance_days
 * 
 * CRITICAL FIXES:
 * 1. Always fetch fresh device config (handles IP changes)
 * 2. Always update lastSyncAt even if no new logs
 * 3. Proper timeout handling
 * 4. Multi-device isolation (one failure doesn't block others)
 * 5. Device time drift handling
 */
export async function syncAttendanceLogs(
  deviceId: number,
  options?: SyncAttendanceLogsOptions
): Promise<SyncAttendanceLogsResult> {
  const syncStartTime = Date.now();
  let created = 0;
  let skipped = 0;
  let logsReceived = 0;
  const source = options?.source || "unknown";

  // Helper to update device sync status
  const updateDeviceSyncStatus = async (success: boolean, error?: string) => {
    try {
      const BiometricDeviceModel = mongoose.model('BiometricDevice');
      const updateResult = await BiometricDeviceModel.updateOne(
        { id: deviceId },
        { 
          $set: { 
            lastSyncAt: new Date(),
            lastSyncStatus: success ? "success" : "failed",
            lastSyncError: error || null,
            lastSyncSource: source
          } 
        }
      );
      if (updateResult.matchedCount === 0) {
        console.warn(`[BIOMETRIC SYNC] updateDeviceSyncStatus: No document matched for device id=${deviceId}`);
      }
    } catch (updateError: any) {
      console.warn(`[BIOMETRIC SYNC] Failed to update sync status for device ${deviceId}:`, updateError.message);
    }
  };

  let mutexAcquired = false;

  try {
    // CRITICAL: Always fetch fresh device config to handle IP changes
    const device = await storage.getBiometricDevice(deviceId).catch(() => null);
    if (!device || !device.companyId) {
      const error = "Device not found or missing company";
      await updateDeviceSyncStatus(false, error);
      return { success: false, created: 0, skipped: 0, error, logsReceived: 0 };
    }

    const companyId = String(device.companyId);

    // Validate IP if present
    if (device.ipAddress) {
      const ipRegex = /^((25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
      if (!ipRegex.test(String(device.ipAddress))) {
        const error = "Invalid device IP address format";
        await updateDeviceSyncStatus(false, error);
        await recordDeviceSyncLog({
          deviceId,
          companyId,
          status: "failed",
          errorMessage: error,
          duration: Date.now() - syncStartTime,
        });
        return { success: false, created: 0, skipped: 0, error, logsReceived: 0 };
      }
    }

    if (!device.ipAddress || !device.port) {
      const error = "Device missing IP/port configuration";
      await updateDeviceSyncStatus(false, error);
      await recordDeviceSyncLog({
        deviceId,
        companyId,
        status: "failed",
        errorMessage: error,
        duration: Date.now() - syncStartTime,
      });
      return { success: false, created: 0, skipped: 0, error, logsReceived: 0 };
    }

    // Atomic mutex: acquire lock only if not already held (or stale > 5 min)
    const STALE_LOCK_MS = 5 * 60 * 1000; // 5 minutes
    const BiometricDeviceModel = mongoose.model('BiometricDevice');
    const lockResult = await BiometricDeviceModel.findOneAndUpdate(
      {
        id: deviceId,
        $or: [
          { isSyncing: { $ne: true } },
          { syncStartedAt: { $lt: new Date(Date.now() - STALE_LOCK_MS) } },
          { syncStartedAt: { $exists: false } }
        ]
      },
      { $set: { isSyncing: true, syncStartedAt: new Date() } },
      { new: true }
    );
    if (!lockResult) {
      console.log(`[BIOMETRIC SYNC] Device ${deviceId} already syncing, skipping duplicate invocation`);
      return { success: true, created: 0, skipped: 0, logsReceived: 0 };
    }
    mutexAcquired = true;

    const company = await storage.getCompanySettings(companyId).catch(() => null);
    const companyTimezone = company?.timezone || 'Asia/Karachi';
    const normalizedDeviceId = String(device.deviceId || deviceId);
    const deviceName = device.deviceName || `Device ${deviceId}`;
    const lastSuccessfulLogTime = device.lastSuccessfulLogTime ? new Date(device.lastSuccessfulLogTime) : null;
    let cursorTime: Date | null = lastSuccessfulLogTime && !isNaN(lastSuccessfulLogTime.getTime())
      ? lastSuccessfulLogTime
      : null;
    if (cursorTime && cursorTime.getTime() > Date.now() + MAX_FUTURE_DRIFT_MS) {
      // logger.warn("PROCESS_SKIP", {
      //   reason: "Cursor in future; ignoring cursor",
      //   deviceId: normalizedDeviceId,
      //   lastCursor: cursorTime.toISOString(),
      // });
      cursorTime = null;
    }

    // Step 1: Fetch logs from device (with timeout handling)
    console.log(`[BIOMETRIC SYNC] Starting sync for device ${deviceName} (source: ${source})`);
    const fetchResult = await fetchLogsFromDevice(device);
    
    if (fetchResult.error) {
      // Device connection failed - update status but don't throw
      await updateDeviceSyncStatus(false, fetchResult.error);
      await recordDeviceSyncLog({
        deviceId,
        companyId,
        status: "failed",
        errorMessage: fetchResult.error,
        duration: Date.now() - syncStartTime,
      });
      return { success: false, created: 0, skipped: 0, error: fetchResult.error, logsReceived: 0 };
    }
    
    const rawLogs = fetchResult.logs;
    logsReceived = rawLogs.length;

    // console.log(rawLogs, "raw logs ===============")
    // CRITICAL: Update lastSyncAt even if no logs (device is reachable)
    if (rawLogs.length === 0) {
      await updateDeviceSyncStatus(true);
      const syncDurationMs = Date.now() - syncStartTime;
      await recordDeviceSyncLog({
        deviceId,
        companyId,
        status: "success",
        recordsProcessed: 0,
        duration: syncDurationMs,
      });
      console.log(`[BIOMETRIC SYNC] No logs from device ${deviceName} (sync took ${syncDurationMs}ms)`);
      return { success: true, created: 0, skipped: 0, logsReceived: 0, syncDurationMs };
    }

    // Step 2: Convert raw logs to unified ingestion format and process through unified pipeline
    // This ensures consistent handling between PUSH and PULL modes
    const { ingestPunchBatch } = await import('./unified-punch-ingestion');
    type IngestPunchInput = Parameters<typeof ingestPunchBatch>[0][number];
    
    const punchInputs: IngestPunchInput[] = [];
    const parsedPunches: IngestPunchInput[] = [];
    let skippedByCursor = 0;
    let maxParsedLogMs: number | null = null;
    
    for (const raw of rawLogs) {
      // Extract biometric ID
      const biometricIdRaw = raw?.deviceUserId ?? raw?.userId ?? raw?.uid ?? raw?.enrollNumber ?? null;
      if (!biometricIdRaw) {
        skipped += 1;
        continue;
      }

      const deviceUserId = String(biometricIdRaw).trim();
      if (!deviceUserId) {
        skipped += 1;
        continue;
      }

      // Extract timestamp
      const rawTime = raw?.recordTime ?? raw?.timestamp ?? raw?.time;
      if (!rawTime) {
        skipped += 1;
        continue;
      }

      const deviceTimestamp = rawTime instanceof Date ? rawTime : new Date(rawTime);
      if (isNaN(deviceTimestamp.getTime()) || !isFinite(deviceTimestamp.getTime())) {
        skipped += 1;
        continue;
      }

      // Normalize to UTC
      const punchTimeUTC = normalizeToUTC(deviceTimestamp, companyTimezone);
      const punchTimeMs = punchTimeUTC.getTime();
      if (!Number.isFinite(punchTimeMs)) {
        skipped += 1;
        continue;
      }

      const punchInput: IngestPunchInput = {
        companyId,
        deviceId: normalizedDeviceId,
        deviceUserId,
        punchTimeUTC,
        source: 'pull' as const,
        activitySource: 'device_sync',
        rawPayload: raw,
      };

      parsedPunches.push(punchInput);
      if (maxParsedLogMs === null || punchTimeMs > maxParsedLogMs) {
        maxParsedLogMs = punchTimeMs;
      }

      if (cursorTime) {
        const safeThreshold = cursorTime.getTime() - SAFE_CURSOR_WINDOW_MS;
        if (punchTimeMs < safeThreshold) {
          skippedByCursor += 1;
          // logger.warn("PROCESS_SKIP", {
          //   logTime: punchTimeUTC.toISOString(),
          //   lastCursor: cursorTime.toISOString(),
          //   deviceId: normalizedDeviceId,
          // });
          continue;
        }
      }

      // Add to batch for unified processing
      punchInputs.push(punchInput);
    }

    if (cursorTime && punchInputs.length === 0 && parsedPunches.length > 0 && maxParsedLogMs !== null) {
      const safeThreshold = cursorTime.getTime() - SAFE_CURSOR_WINDOW_MS;
      if (maxParsedLogMs < safeThreshold) {
        // logger.warn("PROCESS_SKIP", {
        //   reason: "Cursor ahead of latest log; reprocessing without cursor",
        //   deviceId: normalizedDeviceId,
        //   lastCursor: cursorTime.toISOString(),
        //   latestLogTime: new Date(maxParsedLogMs).toISOString(),
        // });
        cursorTime = null;
        punchInputs.push(...parsedPunches);
        skipped = Math.max(0, skipped - skippedByCursor);
        skippedByCursor = 0;
      }
    }

    if (cursorTime && parsedPunches.length > 0 && maxParsedLogMs !== null) {
      const cursorAheadMs = cursorTime.getTime() - maxParsedLogMs;
      if (cursorAheadMs > CURSOR_DRIFT_RESET_MS) {
        // logger.warn('PROCESS_SKIP', {
        //   reason: 'Cursor drift detected; reprocessing without cursor',
        //   deviceId: normalizedDeviceId,
        //   lastCursor: cursorTime.toISOString(),
        //   latestLogTime: new Date(maxParsedLogMs).toISOString(),
        //   cursorAheadMs,
        // });
        cursorTime = null;
        punchInputs.length = 0;
        punchInputs.push(...parsedPunches);
        skipped = Math.max(0, skipped - skippedByCursor);
        skippedByCursor = 0;
      }
    }

    if (skippedByCursor > 0) {
      skipped += skippedByCursor;
    }

    // Step 3: Process through unified ingestion pipeline
    // This handles: raw_attendance_logs write, mapping, validation, processEmployeePunch
    let batchResult: { results: Array<{ success: boolean; rejectionReason?: string | null; error?: string | null }> } | null = null;
    if (punchInputs.length > 0) {
      const result = await ingestPunchBatch(punchInputs);
      batchResult = result;
      
      created = result.successful;
      skipped += result.failed + result.duplicates;
      
      logger.attendanceSuccess('SYNC', 'PULL_BATCH_COMPLETE', {
        companyId,
        deviceId: normalizedDeviceId,
        data: {
          total: result.total,
          successful: result.successful,
          failed: result.failed,
          duplicates: result.duplicates,
        },
      });

      const rejectionCounts = result.results.reduce<Record<string, number>>((acc, item) => {
        if (item.success) return acc;
        const key = item.rejectionReason || 'PROCESSING_ERROR';
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {});
      if (Object.keys(rejectionCounts).length > 0) {
        logger.warn('[BIOMETRIC SYNC] Rejection reasons', {
          companyId,
          deviceId: normalizedDeviceId,
          rejectionCounts,
        });
      }
    }

    // Update device pointer to most recent eligible log time
    if (punchInputs.length > 0 && batchResult) {
      const nowMs = Date.now();
      const eligibleTimes: number[] = [];
      const cursorEligibleReasons = new Set([
        "DUPLICATE",
        "COMPANY_MISMATCH",
        "SESSION_CONFLICT",
        "MANUAL_REJECTION",
        "INVALID_DEVICE",
      ]);
      for (let i = 0; i < punchInputs.length; i++) {
        const punch = punchInputs[i];
        const res = batchResult.results[i];
        if (!res) continue;
        if (res.success || (res.rejectionReason && cursorEligibleReasons.has(res.rejectionReason))) {
          const ts = punch.punchTimeUTC.getTime();
          if (ts <= nowMs + MAX_FUTURE_DRIFT_MS) {
            eligibleTimes.push(ts);
          }
        }
      }

      const latestLogTime = eligibleTimes.length > 0 ? new Date(Math.max(...eligibleTimes)) : null;
      try {
        const BiometricDeviceModel = mongoose.model('BiometricDevice');
        if (latestLogTime) {
          await BiometricDeviceModel.updateOne(
            { id: deviceId },
            { $set: { lastSuccessfulLogTime: latestLogTime } }
          );
        }
      } catch (updateError: any) {
        console.warn(`[BIOMETRIC SYNC] Failed to update lastSuccessfulLogTime:`, updateError.message);
      }
    }

    // Step 4: Summary
    const syncDurationMs = Date.now() - syncStartTime;
    console.log(`[BIOMETRIC SYNC] Completed for device ${deviceName}: ${created} created, ${skipped} skipped, ${logsReceived} logs received (${syncDurationMs}ms)`);

    // CRITICAL: Always update lastSyncAt on successful sync
    await updateDeviceSyncStatus(true);

    const failedCount = batchResult
      ? batchResult.results.filter((r) => !r.success && r.rejectionReason !== "DUPLICATE").length
      : 0;
    const duplicateCount = batchResult
      ? batchResult.results.filter((r) => r.rejectionReason === "DUPLICATE").length
      : 0;

    await recordDeviceSyncLog({
      deviceId,
      companyId,
      status:
        failedCount > 0 && created === 0
          ? "failed"
          : failedCount > 0
            ? "partial"
            : "success",
      recordsProcessed: logsReceived,
      recordsCreated: created,
      recordsUpdated: duplicateCount + Math.max(0, skipped - duplicateCount),
      recordsFailed: failedCount,
      duration: syncDurationMs,
    });
    
      // Track sync for alert health monitoring
      recordSync(companyId);

      // Emit sync update event for realtime UI refresh
      try {
        const { unifiedEventsService } = await import('./unified-events-service');
        unifiedEventsService.emitManual("EMPLOYEE_SYNC_UPDATED", {
          type: "EMPLOYEE_SYNC_UPDATED",
          companyId,
          deviceId: normalizedDeviceId,
        });
      } catch {
        // Unified events service not initialized - ignore
      }

      // Notify clients to refresh employee sync status
      try {
        const { attendanceWebSocketService } = await import('./attendance-websocket');
        attendanceWebSocketService.emitEmployeeSyncUpdated(companyId, {
          deviceId: normalizedDeviceId,
          created,
          skipped,
          logsReceived,
          syncedAt: new Date().toISOString(),
        });
      } catch {
        // WebSocket not initialized - ignore
      }

      return { success: true, created, skipped, logsReceived, syncDurationMs };
  } catch (error: any) {
    const errorMessage = error.message || "Device sync failed";
    console.error(`[BIOMETRIC SYNC] Fatal error for device ${deviceId}:`, errorMessage);

    try {
      const failedDevice = await storage.getBiometricDevice(deviceId).catch(() => null);
      if (failedDevice?.companyId) {
        await recordDeviceSyncLog({
          deviceId,
          companyId: String(failedDevice.companyId),
          status: "failed",
          recordsProcessed: logsReceived,
          recordsCreated: created,
          errorMessage: errorMessage,
          duration: Date.now() - syncStartTime,
        });
      }
    } catch {
      // ignore logging failures
    }
    
    // Update device status on failure
    try {
      const BiometricDeviceModel = mongoose.model('BiometricDevice');
      await BiometricDeviceModel.updateOne(
        { id: deviceId },
        { 
          $set: { 
            lastSyncAt: new Date(),
            lastSyncStatus: "failed",
            lastSyncError: errorMessage,
            lastSyncSource: source
          } 
        }
      );
    } catch (updateError: any) {
      console.warn(`[BIOMETRIC SYNC] Failed to update error status for device ${deviceId}:`, updateError.message);
    }
    
    return { success: false, created: 0, skipped: 0, error: errorMessage, logsReceived };
  } finally {
    // Always release the mutex so subsequent syncs can proceed,
    // regardless of success or error path taken above.
    if (mutexAcquired) {
      try {
        await mongoose.model('BiometricDevice').updateOne(
          { id: deviceId },
          { $set: { isSyncing: false }, $unset: { syncStartedAt: 1 } }
        );
      } catch { /* ignore — startup cleanup will clear stale locks */ }
    }
  }
}
