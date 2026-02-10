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

// ============================================================================
// CONSTANTS
// ============================================================================
const DEVICE_CONNECTION_TIMEOUT_MS = 15000; // 15 seconds for initial connection
const DEVICE_OPERATION_TIMEOUT_MS = 30000; // 30 seconds for fetching logs
const MIN_LOG_TIMESTAMP_MS = new Date('2020-01-01').getTime(); // Ignore logs before this
const MAX_FUTURE_DRIFT_MS = 24 * 60 * 60 * 1000; // 24 hours max future drift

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
}

/**
 * Test connection to a biometric device
 */
export async function testBiometricConnection(device: any): Promise<TestConnectionResult> {
  try {
    if (!device || !device.ipAddress || !device.port) {
      return {
        success: false,
        message: 'Device IP address or port not configured',
      };
    }

    const zk = new ZKLib(device.ipAddress, device.port, device.timeout || 10000, device.port);
    await zk.createSocket();
    await zk.getAttendances();
    await zk.disconnect();

    return {
      success: true,
      message: 'Connection successful',
    };
  } catch (error: any) {
    return {
      success: false,
      message: error.message || 'Connection failed',
    };
  }
}

const BiometricLogModel = mongoose.model('BiometricLog');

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
 * Save raw biometric logs (IMMUTABLE)
 */
async function saveBiometricLogs(
  companyId: string,
  deviceId: string,
  logs: Array<{ biometricId: string; punchTimeUTC: Date; punchType: "IN" | "OUT"; workDate: string; }>
): Promise<number> {
  let saved = 0;
  for (const log of logs) {
    try {
      await BiometricLogModel.create({
        companyId,
        deviceId,
        biometricId: log.biometricId,
        punchTimeUTC: log.punchTimeUTC,
        workDate: log.workDate,
        punchType: log.punchType
      });
      saved++;
    } catch (error: any) {
      // Skip duplicates (index violation)
      if (error.code !== 11000) {
        console.warn(`[BIOMETRIC RAW] Failed to save log:`, error.message);
      }
    }
  }
  return saved;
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
 * fetchLogsFromDevice() → normalizeToUTC() → processEmployeePunch() → save biometric_logs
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

  try {
    // CRITICAL: Always fetch fresh device config to handle IP changes
    const device = await storage.getBiometricDevice(deviceId).catch(() => null);
    if (!device || !device.companyId) {
      const error = "Device not found or missing company";
      await updateDeviceSyncStatus(false, error);
      return { success: false, created: 0, skipped: 0, error, logsReceived: 0 };
    }

    // Validate IP if present
    if (device.ipAddress) {
      const ipRegex = /^((25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
      if (!ipRegex.test(String(device.ipAddress))) {
        const error = "Invalid device IP address format";
        await updateDeviceSyncStatus(false, error);
        return { success: false, created: 0, skipped: 0, error, logsReceived: 0 };
      }
    }

    if (!device.ipAddress || !device.port) {
      const error = "Device missing IP/port configuration";
      await updateDeviceSyncStatus(false, error);
      return { success: false, created: 0, skipped: 0, error, logsReceived: 0 };
    }

    const companyId = String(device.companyId);
    const company = await storage.getCompanySettings(companyId).catch(() => null);
    const companyTimezone = company?.timezone || 'Asia/Karachi';
    const normalizedDeviceId = String(device.deviceId || deviceId);
    const deviceName = device.deviceName || `Device ${deviceId}`;

    // Step 1: Fetch logs from device (with timeout handling)
    console.log(`[BIOMETRIC SYNC] Starting sync for device ${deviceName} (source: ${source})`);
    const fetchResult = await fetchLogsFromDevice(device);
    
    if (fetchResult.error) {
      // Device connection failed - update status but don't throw
      await updateDeviceSyncStatus(false, fetchResult.error);
      return { success: false, created: 0, skipped: 0, error: fetchResult.error, logsReceived: 0 };
    }
    
    const rawLogs = fetchResult.logs;
    logsReceived = rawLogs.length;

    // CRITICAL: Update lastSyncAt even if no logs (device is reachable)
    if (rawLogs.length === 0) {
      await updateDeviceSyncStatus(true);
      const syncDurationMs = Date.now() - syncStartTime;
      console.log(`[BIOMETRIC SYNC] No logs from device ${deviceName} (sync took ${syncDurationMs}ms)`);
      return { success: true, created: 0, skipped: 0, logsReceived: 0, syncDurationMs };
    }

    // Step 2: Build employee lookup
    const employees = await storage.getEmployees(companyId).catch(() => [] as any[]);
    const employeeLookup = new Map<string, number>();
    for (const emp of employees) {
      if (emp?.biometricId) {
        const normalized = String(emp.biometricId).trim();
        if (normalized) employeeLookup.set(normalized, emp.id);
      }
      if (emp?.employeeId) {
        const normalized = String(emp.employeeId).trim();
        if (normalized) employeeLookup.set(normalized, emp.id);
      }
    }

    // Step 3: Normalize and filter logs
    const normalizedLogs: NormalizedLog[] = [];

    for (const raw of rawLogs) {
      // Extract biometric ID
      const biometricIdRaw = raw?.deviceUserId ?? raw?.userId ?? raw?.uid ?? raw?.enrollNumber ?? null;
      if (!biometricIdRaw) {
        skipped += 1;
        continue;
      }

      const biometricId = String(biometricIdRaw).trim();
      if (!biometricId) {
        skipped += 1;
        continue;
      }

      // Resolve employee
      const employeeId = employeeLookup.get(biometricId);
      if (!employeeId) {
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

      // CRITICAL: Device time drift protection
      // Reject logs that are too far in the future (device clock ahead) or too old
      const timestampMs = deviceTimestamp.getTime();
      const now = Date.now();
      if (timestampMs > now + MAX_FUTURE_DRIFT_MS) {
        // Device clock is too far ahead - skip this log
        console.warn(`[BIOMETRIC SYNC] Skipping future log from device ${normalizedDeviceId}: timestamp ${deviceTimestamp.toISOString()} is ${Math.round((timestampMs - now) / 1000 / 60)} minutes in the future`);
        skipped += 1;
        continue;
      }
      if (timestampMs < MIN_LOG_TIMESTAMP_MS) {
        // Log is too old (before 2020) - likely invalid
        skipped += 1;
        continue;
      }

      // Normalize to UTC
      const punchTimeUTC = normalizeToUTC(deviceTimestamp, companyTimezone);
      const workDate = deriveWorkDate(punchTimeUTC, companyTimezone);

      const explicitPunchType = raw.type === "IN" || raw.punchType === "IN"
        ? "IN"
        : raw.type === "OUT" || raw.punchType === "OUT"
          ? "OUT"
          : null;
      normalizedLogs.push({
        biometricId,
        punchTimeUTC,
        employeeId,
        workDate,
        explicitPunchType
      });
    }

    // Step 4: Process logs sequentially through centralized attendance engine
    normalizedLogs.sort((a, b) => a.punchTimeUTC.getTime() - b.punchTimeUTC.getTime());
    const employeeMap = new Map<number, any>((employees || []).map((emp: any) => [emp.id, emp]));
    const processedLogs: Array<{ biometricId: string; punchTimeUTC: Date; punchType: "IN" | "OUT"; workDate: string; }> = [];

    for (const log of normalizedLogs) {
      const employee = employeeMap.get(log.employeeId);
      if (!employee) {
        skipped += 1;
        continue;
      }

      const options = await resolveProcessOptions(companyId, employee, log.punchTimeUTC, companyTimezone);
      if (!options) {
        skipped += 1;
        continue;
      }

      let result: Awaited<ReturnType<typeof processEmployeePunch>> | null = null;
      try {
        result = await processEmployeePunch(
          log.employeeId,
          companyId,
          log.punchTimeUTC,
          normalizedDeviceId,
          options
        );
      } catch (error: any) {
        console.warn(`[BIOMETRIC] Error processing punch for employee ${log.employeeId}:`, error?.message || error);
        if (log.explicitPunchType) {
          processedLogs.push({
            biometricId: log.biometricId,
            punchTimeUTC: log.punchTimeUTC,
            workDate: log.workDate,
            punchType: log.explicitPunchType,
          });
        } else {
          skipped += 1;
        }
        continue;
      }

      if (result.success && !result.ignored) {
        created += 1;
      }

      const punchType = log.explicitPunchType ?? result.punchType;
      processedLogs.push({
        biometricId: log.biometricId,
        punchTimeUTC: log.punchTimeUTC,
        workDate: log.workDate,
        punchType,
      });
    }

    // Step 5: Save raw biometric logs
    const savedLogs = await saveBiometricLogs(companyId, normalizedDeviceId, processedLogs);
    console.log(`[BIOMETRIC RAW] Saved ${savedLogs} raw logs`);

    // Step 6: Summary
    const syncDurationMs = Date.now() - syncStartTime;
    console.log(`[BIOMETRIC SYNC] Completed for device ${deviceName}: ${created} created, ${skipped} skipped, ${logsReceived} logs received (${syncDurationMs}ms)`);

    // CRITICAL: Always update lastSyncAt on successful sync
    await updateDeviceSyncStatus(true);

    return { success: true, created, skipped, logsReceived, syncDurationMs };
  } catch (error: any) {
    const errorMessage = error.message || "Device sync failed";
    console.error(`[BIOMETRIC SYNC] Fatal error for device ${deviceId}:`, errorMessage);
    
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
  }
}
