import { storage, RawAttendanceLogModel } from "../storage";
import { processEmployeePunch } from "./attendance-punch-processor";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

import {
  IAttendanceDay,
  ProcessPunchOptions,
} from "../models/attendance-engine";

import { shiftWindowService } from "./shift-window-service";

import {
  upsertAttendanceDay,
  deleteAttendanceDays,
} from "./attendance-writer";

import {
  resetRawLogsForReplay,
  updateRawLog,
  upsertRawLogAndReturn,
} from "./raw-log-writer";

import { getAttendanceView } from "../repositories/attendance-view";

import { withTransaction } from "../lib/with-transaction";

import {
  acquireEmployeeLock,
  releaseEmployeeLock,
} from "./employee-lock";

import { unifiedEventsService } from "./unified-events-service";
import {
  recordAttendanceActivity,
  type ActivityLogSource,
} from "./attendance-activity-log.service";

/* ======================================================
   MODULE-LEVEL COMPANY SETTINGS CACHE (5-minute TTL)
   Eliminates redundant DB lookups during batch rebuild
====================================================== */

const _companySettingsCache = new Map<string, { value: any; expiresAt: number }>();

async function getCachedCompanySettings(companyId: string) {
  const cached = _companySettingsCache.get(companyId);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const value = await storage.getCompanySettings(companyId);
  _companySettingsCache.set(companyId, { value, expiresAt: Date.now() + 5 * 60 * 1000 });
  return value;
}

/* ======================================================
   TYPES
====================================================== */

export type PunchSource = "push" | "pull";

export interface IngestPunchInput {
  companyId: string;
  deviceId: string;
  deviceUserId: string;
  punchTimeUTC: Date;
  source: PunchSource;
  rawPayload?: any;
  activitySource?: ActivityLogSource;
}

export interface IngestPunchResult {
  success: boolean;
  rawLogId?: string;
  employeeId?: number;
  action?: "CLOCK_IN" | "CLOCK_OUT" | "IGNORED";
  rejectionReason?: string;
  error?: string;
}

export interface BatchIngestResult {
  total: number;
  successful: number;
  failed: number;
  duplicates: number;
  results: IngestPunchResult[];
}

/* ======================================================
   MAIN INGEST
====================================================== */

export async function ingestPunch(
  input: IngestPunchInput
): Promise<IngestPunchResult> {

  const punchResult = await withTransaction(async (session): Promise<IngestPunchResult> => {

    const rawLog = await upsertRawLogAndReturn(
      {
        companyId: input.companyId,
        deviceId: input.deviceId,
        deviceUserId: input.deviceUserId,
        punchTimeUTC: input.punchTimeUTC,
      },
      {
        ...input,
        isProcessed: false,
        isValid: true,
        receivedAt: new Date(),
      },
      session
    );

    if (rawLog.isProcessed) {
      return {
        success: false,
        rawLogId: rawLog._id.toString(),
        employeeId: rawLog.employeeId ?? undefined,
        rejectionReason: "DUPLICATE",
      };
    }

    const employee =
      await storage.findEmployeeByDeviceIdentifierForCompany(
        input.companyId,
        input.deviceUserId
      );

    if (!employee) {

      await updateRawLog(
        { _id: rawLog._id },
        { isProcessed: true, isValid: false, rejectedReason: "NO_EMPLOYEE_MAPPING" },
        session
      );

      return {
        success: false,
        rawLogId: rawLog._id.toString(),
        rejectionReason: "NO_EMPLOYEE_MAPPING",
      };
    }

    let lockId: string;
    try {
      lockId = await acquireEmployeeLock(
        input.companyId,
        employee.id,
        60000,
        10000
      );
    } catch (lockErr: any) {
      // Lock acquisition failed — skip this punch instead of crashing the batch
      await updateRawLog(
        { _id: rawLog._id },
        { isProcessed: true, isValid: false, rejectedReason: "LOCK_TIMEOUT" },
        session
      );
      return {
        success: false,
        rawLogId: rawLog._id.toString(),
        employeeId: employee.id,
        rejectionReason: "LOCK_TIMEOUT",
      };
    }

    try {

      const company =
        await getCachedCompanySettings(input.companyId);

      const tz = company?.timezone || "UTC";

      /* Normalize shift */

      let shift: any = null;

      if (employee.shiftId) {

        const s = await storage.getShift(employee.shiftId);

        if (s) {
          shift = {
            id: s.id,
            createdAt: s.createdAt,
            name: s.name,
            description: s.description ?? null,
            startTime: s.startTime,
            endTime: s.endTime,
            crossesMidnight: (s as any).crossesMidnight ?? false,
            daysOfWeek: s.daysOfWeek,
            clockInLateMargin: s.clockInLateMargin ?? null,
            clockOutEarlyMargin: s.clockOutEarlyMargin ?? null,
          };
        }
      }

      /* Resolve shift window */

      const sw = await shiftWindowService.getShiftWindow(
        input.punchTimeUTC,
        shift,
        input.companyId,
        employee.id,
        company  // pass pre-fetched settings to avoid redundant DB lookup
      );

      let shiftWindow: ProcessPunchOptions["shiftWindow"];

      // getShiftWindow always returns a ShiftWindow (never null/undefined).
      // When no shift is assigned, grace comes from the default (15 min) not
      // from shift.clockInLateMargin (which would be null → 0).
      const DEFAULT_GRACE_MINUTES = 15;

      shiftWindow = {
        startUTC: sw.shiftStartDatetime,
        endUTC: sw.shiftEndDatetime,
        graceInMinutes: shift ? (shift.clockInLateMargin ?? 0) : DEFAULT_GRACE_MINUTES,
        graceOutMinutes: shift ? (shift.clockOutEarlyMargin ?? 0) : DEFAULT_GRACE_MINUTES,
      };
      const systemTz = process.env.TZ || "UTC"; 

      const currentDay = await getAttendanceView({
        op: "findOne",
        filters: {
          companyId: input.companyId,
          employeeId: employee.id,
          workDate: sw.workDate,
        },
      }) as IAttendanceDay | null;

      const clockInWindowStart = new Date(
        shiftWindow.startUTC.getTime() - shiftWindow.graceInMinutes * 60000
      );

      // Verbose per-punch logging disabled to avoid terminal flooding.
      // Enable via DEBUG_PUNCH=1 env var if needed for troubleshooting.
      if (process.env.DEBUG_PUNCH) {
        console.log('[INGEST_PUNCH] Processing punch:', {
          employeeId: employee.id,
          punchTimeUTC: input.punchTimeUTC.toISOString(),
          punchTimePKT: new Date(input.punchTimeUTC.getTime()).toLocaleString('en-US', { timeZone: tz }),
          shiftWindowStart: shiftWindow.startUTC.toISOString(),
          shiftWindowEnd: shiftWindow.endUTC.toISOString(),
          clockInWindowStart: clockInWindowStart.toISOString(),
          graceInMinutes: shiftWindow.graceInMinutes,
          currentDayState: currentDay?.state || 'NONE (no record)',
          currentDayLastPunch: currentDay?.lastPunchAt?.toISOString() || null,
          tz,
        });
      }

      const { attendance, result } =
        await processEmployeePunch(
          employee.id,
          input.companyId,
          input.punchTimeUTC,
          input.deviceId,
          {
            shiftWindow,
            source: "biometric",
            employeeTimezone: tz,
            workDate: sw.workDate,
          },
          currentDay,
          {
            presentMinMinutes: company?.minHoursForPresent != null ? Math.round(company.minHoursForPresent * 60) : undefined,
            halfdayMinMinutes: company?.minHoursForHalfDay != null ? Math.round(company.minHoursForHalfDay * 60) : undefined,
          }
        );

      if (process.env.DEBUG_PUNCH) {
        console.log('[INGEST_PUNCH] processPunch result:', {
          employeeId: employee.id,
          action: result.action,
          ignored: result.ignored,
          state: result.state,
          workMinutes: result.workMinutes,
          errors: result.errors,
        });
      }

      // Only write to attendance_days if the punch was actually processed.
      // Ignored punches (Too early, Duplicate, Closed, etc.) must NOT create
      // phantom absent records — the attendance record is only meaningful if
      // the state machine accepted the punch.
      if (!result.ignored) {
        await upsertAttendanceDay(attendance, session);
      }

      await updateRawLog(
        { _id: rawLog._id },
        {
          isProcessed: true,
          isValid: !result.ignored,
          employeeId: employee.id,
          ...(result.ignored ? { rejectedReason: result.errors[0] || 'IGNORED' } : {}),
        },
        session
      );

      return {
        success: !result.ignored,
        rawLogId: rawLog._id.toString(),
        employeeId: employee.id,
        action: result.action,
        ...(result.ignored ? { rejectionReason: result.errors[0] || 'IGNORED' } : {}),
      };

    } finally {

      await releaseEmployeeLock(
        input.companyId,
        employee.id,
        lockId
      ).catch(() => null);

    }
  });

  // Emit real-time SSE event AFTER the transaction commits so clients
  // only get notified once the data is durably written to attendance_days.
  if (process.env.DEBUG_PUNCH) {
    console.log('[INGEST_PUNCH] Result:', {
      success: punchResult.success,
      action: punchResult.action,
      rejectionReason: (punchResult as any).rejectionReason,
      employeeId: punchResult.employeeId,
      companyId: input.companyId,
    });
  }
  if (
    punchResult.success &&
    (punchResult.action === 'CLOCK_IN' || punchResult.action === 'CLOCK_OUT')
  ) {
    unifiedEventsService.emit('attendance.updated', {
      type: 'attendance.updated',
      companyId: input.companyId,
      employeeId: punchResult.employeeId,
      action: punchResult.action,
      timestamp: new Date().toISOString(),
    });

    if (punchResult.employeeId) {
      await recordAttendanceActivity({
        companyId: input.companyId,
        employeeId: punchResult.employeeId,
        deviceId: input.deviceId,
        timestamp: input.punchTimeUTC,
        action: punchResult.action,
        source: input.activitySource ?? (input.source === 'pull' ? 'device_sync' : 'push'),
      }).catch(() => undefined);
    }
  }

  return punchResult;
}

/* ======================================================
   BATCH
====================================================== */

export async function ingestPunchBatch(
  punches: IngestPunchInput[]
): Promise<BatchIngestResult> {

  // Group punches by employee (companyId:deviceUserId).
  // The input array is already sorted chronologically (callers sort by punchTimeUTC ASC).
  // CRITICAL: within each employee group, punches MUST be processed sequentially in
  // chronological order so the state machine transitions correctly (IN → OUT → IN → ...).
  // Running the same employee's punches concurrently would let a 6PM punch win the lock
  // before a 9AM punch and invert clock-in/clock-out times.
  // Across different employees, we process in parallel for speed.

  const employeeGroups = new Map<string, { index: number; punch: IngestPunchInput }[]>();
  punches.forEach((punch, index) => {
    const key = `${punch.companyId}:${punch.deviceUserId}`;
    if (!employeeGroups.has(key)) employeeGroups.set(key, []);
    employeeGroups.get(key)!.push({ index, punch });
  });

  // resultMap preserves original punch order for the returned results array
  const resultMap = new Map<number, IngestPunchResult>();

  await Promise.all(
    [...employeeGroups.values()].map(async (group) => {
      // Sequential within each employee's group to maintain chronological order
      for (const { index, punch } of group) {
        resultMap.set(index, await ingestPunch(punch));
      }
    })
  );

  let successful = 0;
  let failed = 0;
  let duplicates = 0;
  const results: IngestPunchResult[] = [];

  for (let i = 0; i < punches.length; i++) {
    const res = resultMap.get(i)!;
    results.push(res);
    if (res.success) successful++;
    else if (res.rejectionReason === "DUPLICATE") duplicates++;
    else failed++;
  }

  return {
    total: punches.length,
    successful,
    failed,
    duplicates,
    results,
  };
}

/* ======================================================
   STATS
====================================================== */

export async function getRawLogStats(companyId: string) {

  const total =
    await RawAttendanceLogModel.countDocuments({ companyId });

  const processed =
    await RawAttendanceLogModel.countDocuments({
      companyId,
      isProcessed: true,
      isValid: true,
    });

  const pending =
    await RawAttendanceLogModel.countDocuments({
      companyId,
      isProcessed: false,
    });

  const rejected =
    await RawAttendanceLogModel.countDocuments({
      companyId,
      isValid: false,
    });

  return {
    total,
    processed,
    pending,
    rejected,
  };
}

/* ======================================================
   REPROCESS
====================================================== */

async function replay(query: any): Promise<BatchIngestResult> {

  const logs = await RawAttendanceLogModel.find(query)
    .sort({ punchTimeUTC: 1 })
    .lean();

  return ingestPunchBatch(
    logs.map((l: any) => ({
      companyId: l.companyId,
      deviceId: l.deviceId,
      deviceUserId: l.deviceUserId,
      punchTimeUTC: l.punchTimeUTC,
      source: l.source,
      rawPayload: l.rawPayload,
    }))
  );
}


export async function reprocessLastNDays(
  companyId: string,
  daysBack = 7,
  options?: { deviceId?: string }
): Promise<BatchIngestResult> {

  const since =
    new Date(Date.now() - daysBack * 86400000);

  const query: any = {
    companyId,
    punchTimeUTC: { $gte: since },
  };

  if (options?.deviceId) query.deviceId = options.deviceId;

  await withTransaction(async (session) => {
    await resetRawLogsForReplay(query, session);
  });

  return replay(query);
}


export async function reprocessRawLogs(
  companyId: string,
  options?: { deviceId?: string }
): Promise<BatchIngestResult> {

  const query: any = { companyId };

  if (options?.deviceId) query.deviceId = options.deviceId;

  await withTransaction(async (session) => {
    await resetRawLogsForReplay(query, session);
  });

  return replay(query);
}


export async function rebuildAttendanceFromRawLogs(
  companyId: string,
  options?: { deviceId?: string }
): Promise<BatchIngestResult> {

  const query: any = { companyId };

  if (options?.deviceId) query.deviceId = options.deviceId;

  await withTransaction(async (session) => {

    await deleteAttendanceDays(query, session);

    await resetRawLogsForReplay(query, session);
  });

  return replay(query);
}

/* ======================================================
   UNMAPPED
====================================================== */

export async function getUnmappedDeviceUsersFromRawLogs(
  companyId: string,
  options?: {
    startDate?: Date;
    endDate?: Date;
    limit?: number;
  }
) {

  const match: any = {
    companyId,
    // Catch both new logs (with rejectedReason set) and legacy logs (isValid:false before rejectedReason was stored)
    $or: [
      { rejectedReason: "NO_EMPLOYEE_MAPPING" },
      { isValid: false, employeeId: null },
    ],
  };

  if (options?.startDate || options?.endDate) {

    match.punchTimeUTC = {};

    if (options.startDate)
      match.punchTimeUTC.$gte = options.startDate;

    if (options.endDate)
      match.punchTimeUTC.$lte = options.endDate;
  }

  return RawAttendanceLogModel.aggregate([
    { $match: match },
    {
      $group: {
        _id: "$deviceUserId",
        occurrences: { $sum: 1 },
        firstSeen: { $min: "$punchTimeUTC" },
        lastSeen: { $max: "$punchTimeUTC" },
      },
    },
    { $limit: options?.limit ?? 100 },
  ]);
}


export async function reprocessNoEmployeeMappingRange(
  companyId: string,
  start: Date,
  end: Date,
  options?: { deviceId?: string }
): Promise<BatchIngestResult> {

  const query: any = {
    companyId,
    punchTimeUTC: { $gte: start, $lte: end },
  };

  if (options?.deviceId) query.deviceId = options.deviceId;

  await withTransaction(async (session) => {

    await deleteAttendanceDays(
      {
        companyId,
        workDate: { $gte: start, $lte: end },
      },
      session
    );

    await resetRawLogsForReplay(query, session);
  });

  return replay(query);
}
