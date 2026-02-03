import ZKLib from 'zklib-js';
import { storage } from '../storage';
import { Request } from 'express';
import mongoose from 'mongoose';
import { fromZonedTime, toZonedTime } from 'date-fns-tz';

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
const AttendanceSessionModel = mongoose.model('AttendanceSession');
const AttendanceDayNewModel = mongoose.model('AttendanceDayNew');
const AttendanceRecordModel = mongoose.model('AttendanceRecord');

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

function getTodayWorkDate(timezone: string): string {
  return deriveWorkDate(new Date(), timezone);
}

const FULL_SHIFT_MINUTES = 8 * 60;
const HALF_SHIFT_MINUTES = 4.5 * 60;
const SHORT_PUNCH_MINUTES = 15;

function determineDayStatus(workMinutes: number, paidLeave = false) {
  if (paidLeave) return 'PAID_LEAVE';
  if (workMinutes >= FULL_SHIFT_MINUTES) return 'PRESENT';
  if (workMinutes >= HALF_SHIFT_MINUTES && workMinutes < 6 * 60) return 'HALF_DAY';
  if (workMinutes >= 6 * 60) return 'PRESENT';
  return 'URGENCY';
}

async function getNextNumericId(model: any): Promise<number> {
  const max = await model.findOne({ id: { $exists: true, $ne: null } }).sort({ id: -1 }).lean();
  const next = (max && typeof max.id === "number") ? (max.id + 1) : 1;
  return next;
}

async function ensureDayNumericId(doc: any): Promise<number> {
  if (doc && typeof doc.id === "number") return doc.id;
  let nextId = await getNextNumericId(AttendanceDayNewModel);
  // Retry on duplicate (rare, but possible under concurrency)
  for (let i = 0; i < 5; i++) {
    try {
      const updated = await AttendanceDayNewModel.findByIdAndUpdate(
        doc._id,
        { $set: { id: nextId } },
        { new: true }
      ).lean() as any;
      if (updated?.id) return updated.id;
    } catch (e: any) {
      if (e?.code === 11000) {
        nextId = await getNextNumericId(AttendanceDayNewModel);
        continue;
      }
      throw e;
    }
  }
  // Best-effort fallback: return NaN-like sentinel
  return -1;
}

async function ensureSessionNumericId(doc: any): Promise<number> {
  if (doc && typeof doc.id === "number") return doc.id;
  let nextId = await getNextNumericId(AttendanceSessionModel);
  for (let i = 0; i < 5; i++) {
    try {
      const updated = await AttendanceSessionModel.findByIdAndUpdate(
        doc._id,
        { $set: { id: nextId } },
        { new: true }
      ).lean() as any;
      if (updated?.id) return updated.id;
    } catch (e: any) {
      if (e?.code === 11000) {
        nextId = await getNextNumericId(AttendanceSessionModel);
        continue;
      }
      throw e;
    }
  }
  return -1;
}

/**
 * Determine punch type from device log
 * Most devices don't provide explicit IN/OUT, so we infer from context
 */
function determinePunchType(log: any, previousLogs: any[]): "IN" | "OUT" {
  // If device provides type, use it
  if (log.type === "IN" || log.punchType === "IN") return "IN";
  if (log.type === "OUT" || log.punchType === "OUT") return "OUT";
  
  // Infer from sequence: first punch of day = IN, subsequent = OUT
  const sameDayLogs = previousLogs.filter(l => {
    const logDate = new Date(l.punchTimeUTC || l.timestamp || l.recordTime);
    const currentDate = new Date(log.timestamp || log.recordTime);
    return logDate.toISOString().slice(0, 10) === currentDate.toISOString().slice(0, 10);
  });
  
  return sameDayLogs.length === 0 ? "IN" : "OUT";
}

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
  logs: Array<{ biometricId: string; punchTimeUTC: Date; punchType: "IN" | "OUT"; workDate: string; punchTypeSource?: "device" | "inferred" }>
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
 * Process logs sequentially
 * IN creates session, OUT closes session and moves to attendance_days
 */
async function processLogsSequentially(
  companyId: string,
  deviceId: string,
  logs: Array<{ biometricId: string; punchTimeUTC: Date; punchType: "IN" | "OUT"; employeeId: number; workDate: string; punchTypeSource?: "device" | "inferred" }>
): Promise<{ sessionsOpened: number; sessionsClosed: number; daysCreated: number }> {
  let sessionsOpened = 0;
  let sessionsClosed = 0;
  let daysCreated = 0;

  // Sort logs chronologically
  logs.sort((a, b) => a.punchTimeUTC.getTime() - b.punchTimeUTC.getTime());

  for (const log of logs) {
    try {
      const openSession = await AttendanceSessionModel.findOne({
        companyId,
        employeeId: log.employeeId,
        status: "OPEN",
      }).sort({ clockInUTC: -1 });

      const effectivePunchType = (log.punchType === "IN" && openSession) ? "OUT" : log.punchType;

      if (effectivePunchType === "IN") {
        const existingSession = await AttendanceSessionModel.findOne({
          companyId,
          employeeId: log.employeeId,
          status: "OPEN",
          workDate: log.workDate
        });

        if (!existingSession) {
          try {
            const createdSession = await AttendanceSessionModel.create({
              id: undefined,
              companyId,
              employeeId: log.employeeId,
              biometricId: log.biometricId,
              clockInUTC: log.punchTimeUTC,
              deviceId,
              workDate: log.workDate,
              status: "OPEN",
              source: "BIOMETRIC",
            });
            await ensureSessionNumericId(createdSession);
            sessionsOpened++;
            console.log(`[ATTENDANCE STATUS] Employee ${log.employeeId} status=ACTIVE workDate=${log.workDate} clockInUTC=${log.punchTimeUTC.toISOString()}`);
          } catch (error: any) {
            if (error?.code === 11000) {
              const existingAfterConflict = await AttendanceSessionModel.findOne({
                companyId,
                employeeId: log.employeeId,
                status: "OPEN",
              }).lean();
              if (existingAfterConflict) {
                continue;
              }
            }
            throw error;
          }
        }
      } else if (effectivePunchType === "OUT") {
        const activeSession = openSession || (await AttendanceSessionModel.findOne({
          companyId,
          employeeId: log.employeeId,
          status: "OPEN",
        }).sort({ clockInUTC: -1 }));

        if (activeSession) {
          if (activeSession.clockInUTC && log.punchTimeUTC <= activeSession.clockInUTC) {
            console.warn(`[BIOMETRIC] Ignoring OUT punch before clockIn employee=${log.employeeId} clockIn=${activeSession.clockInUTC.toISOString()} punch=${log.punchTimeUTC.toISOString()}`);
            continue;
          }
          // Honor manual overrides: never overwrite an overridden/day-manual final record with biometric data
          const workDateForDay = activeSession.workDate || log.workDate;
          const existingDay = await AttendanceDayNewModel.findOne({
            companyId,
            employeeId: log.employeeId,
            workDate: workDateForDay,
          }).lean() as any;
          
          if (existingDay && (existingDay.isOverridden === true || existingDay.source === "MANUAL")) {
            await AttendanceSessionModel.deleteOne({ _id: activeSession._id });
            sessionsClosed++;
            console.log(`[SESSION CLOSED] Employee ${log.employeeId} workDate=${workDateForDay} status=ACTIVE→(manual_override_kept)`);
            continue;
          }
          
          const clockInUTC = activeSession.clockInUTC;
          const clockOutUTC = log.punchTimeUTC;
          const workMinutes = Math.max(0, Math.floor((clockOutUTC.getTime() - clockInUTC.getTime()) / (1000 * 60)));
          if (workMinutes < 1) {
            console.warn(`[BIOMETRIC] Ignoring duplicate punch (minutes<1) employee=${log.employeeId} clockIn=${clockInUTC.toISOString()} clockOut=${clockOutUTC.toISOString()}`);
            continue;
          }
          const isInferredOut = log.punchTypeSource !== "device" && effectivePunchType === "OUT";
          if (isInferredOut && workMinutes < SHORT_PUNCH_MINUTES) {
            console.warn(
              `[BIOMETRIC] Ignoring inferred OUT for short punch (<${SHORT_PUNCH_MINUTES}m) employee=${log.employeeId} workMinutes=${workMinutes}`
            );
            continue;
          }
          const status = determineDayStatus(workMinutes);

          let dayDoc = await AttendanceDayNewModel.findOne({ companyId, employeeId: log.employeeId, workDate: workDateForDay }) as any;
          if (!dayDoc) {
            dayDoc = await AttendanceDayNewModel.create({
              id: undefined,
              companyId,
              employeeId: log.employeeId,
              workDate: workDateForDay,
              clockInUTC,
              clockOutUTC,
              workMinutes,
              source: "BIOMETRIC",
              deviceId,
              status,
              isOverridden: false,
            });
          } else {
            dayDoc.clockInUTC = clockInUTC;
            dayDoc.clockOutUTC = clockOutUTC;
            dayDoc.workMinutes = workMinutes;
            dayDoc.source = "BIOMETRIC";
            dayDoc.deviceId = deviceId;
            dayDoc.status = status;
            await dayDoc.save();
          }
          await ensureDayNumericId(dayDoc);

          await AttendanceSessionModel.deleteOne({ _id: activeSession._id });
          sessionsClosed++;
          daysCreated++;
          console.log(`[ATTENDANCE STATUS] Employee ${log.employeeId} status=${status} workDate=${log.workDate} clockInUTC=${clockInUTC.toISOString()} clockOutUTC=${clockOutUTC.toISOString()}`);
        }
      }
    } catch (error: any) {
      console.warn(`[BIOMETRIC] Error processing log:`, error.message);
    }
  }

  return { sessionsOpened, sessionsClosed, daysCreated };
}

async function autoClosePastSessions(companyId: string, timezone: string): Promise<number> {
  const todayWorkDate = getTodayWorkDate(timezone);
  const staleSessions = await AttendanceSessionModel.find({
    companyId,
    status: "OPEN",
    workDate: { $lt: todayWorkDate }
  }).lean() as any[];

  if (staleSessions.length === 0) {
    return 0;
  }

  let totalClosed = 0;

  for (const session of staleSessions) {
    try {
      const lastOutLog = session.source === "BIOMETRIC" && session.biometricId
        ? await BiometricLogModel.findOne({
            companyId,
            biometricId: session.biometricId,
            workDate: session.workDate,
            punchType: "OUT"
          })
            .sort({ punchTimeUTC: -1 })
            .lean() as any
        : null;

      if (session.source === "BIOMETRIC" && !lastOutLog) {
        // No OUT punch for this session — do not create an URGENCY day.
        await AttendanceSessionModel.deleteOne({ _id: session._id });
        totalClosed++;
        console.log(`[SESSION CLOSED] Auto-closed employee ${session.employeeId} workDate=${session.workDate} (no OUT punch, skipped day creation)`);
        continue;
      }

      const fallbackEnd = fromZonedTime(new Date(`${session.workDate}T23:59:59.999`), timezone);
      const clockOutUTC = lastOutLog?.punchTimeUTC ?? fallbackEnd;
      if (clockOutUTC.getTime() <= session.clockInUTC.getTime()) {
        await AttendanceSessionModel.deleteOne({ _id: session._id });
        totalClosed++;
        console.log(`[SESSION CLOSED] Auto-closed employee ${session.employeeId} workDate=${session.workDate} (invalid OUT, skipped day creation)`);
        continue;
      }
      const workMinutes = Math.max(0, Math.floor((clockOutUTC.getTime() - session.clockInUTC.getTime()) / (1000 * 60)));

      const status = determineDayStatus(workMinutes);
      
      const existingDay = await AttendanceDayNewModel.findOne({
        companyId,
        employeeId: session.employeeId,
        workDate: session.workDate
      }) as any;
      
      if (existingDay && (existingDay.isOverridden === true || existingDay.source === "MANUAL")) {
        // Keep manual override and just clear the orphan session
        await AttendanceSessionModel.deleteOne({ _id: session._id });
        totalClosed++;
        console.log(`[SESSION CLOSED] Auto-closed employee ${session.employeeId} workDate=${session.workDate} status=ACTIVE→(manual_override_kept)`);
        continue;
      }
      
      let dayDoc = existingDay;
      if (!dayDoc) {
        dayDoc = await AttendanceDayNewModel.create({
          id: undefined,
          companyId,
          employeeId: session.employeeId,
          workDate: session.workDate,
          clockInUTC: session.clockInUTC,
          clockOutUTC,
          workMinutes,
          source: "BIOMETRIC",
          deviceId: session.deviceId,
          status,
          isOverridden: false,
        });
      } else {
        dayDoc.clockInUTC = session.clockInUTC;
        dayDoc.clockOutUTC = clockOutUTC;
        dayDoc.workMinutes = workMinutes;
        dayDoc.source = "BIOMETRIC";
        dayDoc.deviceId = session.deviceId;
        dayDoc.status = status;
        await dayDoc.save();
      }
      await ensureDayNumericId(dayDoc);

      await AttendanceSessionModel.deleteOne({ _id: session._id });
      totalClosed++;
      console.log(`[ATTENDANCE STATUS] Employee ${session.employeeId} status=${status} workDate=${session.workDate} (auto_close_orphan_session)`);
    } catch (error: any) {
      console.warn(`[BIOMETRIC SYNC] Failed to auto-close session ${session._id}:`, error.message);
    }
  }

  return totalClosed;
}

export async function cleanupOrphanOpenSessions(): Promise<number> {
  const employees = await storage.getEmployees();
  const companyIds = Array.from(new Set(employees.map(emp => emp.companyId).filter(Boolean)));
  let totalClosed = 0;

  for (const companyId of companyIds) {
    const settings = await storage.getCompanySettings(companyId);
    const timezone = settings?.timezone || 'Asia/Karachi';
    const closed = await autoClosePastSessions(companyId, timezone);
    if (closed > 0) {
      console.log(`[BIOMETRIC SYNC] Auto-closed ${closed} stale session(s) for company ${companyId}`);
      totalClosed += closed;
    }
  }

  return totalClosed;
}

/**
 * RAW + DUMB BIOMETRIC SYNC
 * 
 * Pipeline:
 * fetchLogsFromDevice() → normalizeToUTC() → save biometric_logs → processLogsSequentially()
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

    // Auto-close stale sessions before syncing
    const closed = await autoClosePastSessions(companyId, companyTimezone);
    if (closed > 0) {
      console.log(`[AUTO-CLOSE] Closed ${closed} stale session(s) before syncing device ${deviceName}`);
    }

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
    // Get previous logs for punch type inference (last known per employee)
    const previousLogs = await BiometricLogModel.find({ companyId, deviceId: normalizedDeviceId })
      .sort({ punchTimeUTC: -1 })
      .limit(1000)
      .lean();

    type NormalizedLog = {
      biometricId: string;
      punchTimeUTC: Date;
      employeeId: number;
      workDate: string;
      explicitPunchType: "IN" | "OUT" | null;
    };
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

    // Step 4: Infer punch types using open sessions + previous logs (per employee)
    const previousPunchByEmployee = new Map<number, "IN" | "OUT">();
    for (const prev of previousLogs as any[]) {
      const prevBiometricId = prev?.biometricId ? String(prev.biometricId).trim() : "";
      const prevEmployeeId = prevBiometricId ? employeeLookup.get(prevBiometricId) : undefined;
      if (!prevEmployeeId) continue;
      if (previousPunchByEmployee.has(prevEmployeeId)) continue;
      previousPunchByEmployee.set(prevEmployeeId, prev?.punchType === "OUT" ? "OUT" : "IN");
    }

    const uniqueEmployeeIds = Array.from(new Set(normalizedLogs.map(log => log.employeeId)));
    const openSessions = await AttendanceSessionModel.find({
      companyId,
      status: "OPEN",
      employeeId: { $in: uniqueEmployeeIds }
    }).lean();
    const openSessionEmployees = new Set<number>(openSessions.map((s: any) => s.employeeId));

    normalizedLogs.sort((a, b) => a.punchTimeUTC.getTime() - b.punchTimeUTC.getTime());
    const typedLogs = normalizedLogs.map((log) => {
      let punchType: "IN" | "OUT";
      let punchTypeSource: "device" | "inferred";

      if (log.explicitPunchType) {
        punchType = log.explicitPunchType;
        punchTypeSource = "device";
      } else if (openSessionEmployees.has(log.employeeId)) {
        punchType = "OUT";
        punchTypeSource = "inferred";
        openSessionEmployees.delete(log.employeeId);
      } else if (previousPunchByEmployee.get(log.employeeId) === "IN") {
        punchType = "OUT";
        punchTypeSource = "inferred";
      } else {
        punchType = "IN";
        punchTypeSource = "inferred";
        openSessionEmployees.add(log.employeeId);
      }

      previousPunchByEmployee.set(log.employeeId, punchType);
      return { ...log, punchType, punchTypeSource };
    });

    // Step 5: Save raw biometric logs
    const savedLogs = await saveBiometricLogs(companyId, normalizedDeviceId, typedLogs);
    console.log(`[BIOMETRIC RAW] Saved ${savedLogs} raw logs`);

    // Step 6: Process logs sequentially
    const processResult = await processLogsSequentially(companyId, normalizedDeviceId, typedLogs);
    created = processResult.daysCreated;
    
    const syncDurationMs = Date.now() - syncStartTime;
    console.log(`[BIOMETRIC SYNC] Completed for device ${deviceName}: ${created} created, ${skipped} skipped, ${logsReceived} logs received (${syncDurationMs}ms)`);
    console.log(`[ACTIVE SESSION COUNT] Opened: ${processResult.sessionsOpened}, Closed: ${processResult.sessionsClosed}`);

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
