/**
 * Attendance Punch Processor - Enterprise-Grade Deterministic Engine
 * 
 * Single responsibility: Process each biometric punch through the state machine.
 * This is the ONLY service that writes to attendance_days.
 * 
 * PRINCIPLES:
 * - No toggling (state machine enforces valid transitions only)
 * - No guessing (all decisions logged with reasoning)
 * - Shift-based windows with grace periods
 * - 2-minute debounce to filter duplicates
 * - All flags tracked (LATE, EARLY_EXIT, DUPLICATE, OT, etc.)
 * - Immutable audit trail in biometric_logs
 * 
 * @module services/attendance-punch-processor
 */

import mongoose from 'mongoose';
import {
  AttendanceDayModel,
  IAttendanceDay,
  processPunch,
  ProcessPunchOptions,
  ProcessPunchResult,
  computeAttendanceStatus,
  ATTENDANCE_CONSTANTS,
} from '../models/attendance-engine';
import { storage } from '../storage';
import { getDateKey } from '../utils/date-key';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

function getEmployeeDisplayName(employee: unknown, employeeId: number): string {
  const fallback = `Employee ${employeeId}`;
  if (typeof employee !== "object" || employee === null) return fallback;

  const record = employee as Record<string, unknown>;
  const fullName = typeof record.fullName === "string" ? record.fullName.trim() : "";
  if (fullName) return fullName;

  const displayName = typeof record.displayName === "string" ? record.displayName.trim() : "";
  if (displayName) return displayName;

  const firstName = typeof record.firstName === "string" ? record.firstName.trim() : "";
  const lastName = typeof record.lastName === "string" ? record.lastName.trim() : "";
  const combined = `${firstName} ${lastName}`.trim();
  if (combined) return combined;
  if (firstName) return firstName;

  return fallback;
}

/**
 * Comprehensive result of punch processing
 */
export interface PunchProcessorResult {
  success: boolean;
  employeeId: number;
  punchTimestamp: Date;
  punchType: 'IN' | 'OUT';
  previousState: string;
  newState: string;
  clockIn: Date | null;
  clockOut: Date | null;
  workMinutes: number;
  status: 'present' | 'absent' | 'halfday' | 'paid_leave';
  flags: Record<string, boolean>;
  ignored: boolean;
  reason: string;
  log: string; // Human-readable decision log
  // Action and state for unified ingestion pipeline
  action: 'CLOCK_IN' | 'CLOCK_OUT' | 'IGNORED';
  state: string;
}

export function getSessionDayKey(sessionStartUTC: Date, tz: string): string {
  return formatInTimeZone(sessionStartUTC, tz, 'yyyy-MM-dd');
}

function workDateFromDayKey(dayKey: string, tz: string): Date {
  const [year, month, day] = dayKey.split('-').map((v) => parseInt(v, 10));
  const localStart = new Date(year, month - 1, day, 0, 0, 0, 0);
  return fromZonedTime(localStart, tz);
}

/**
 * Process a single punch and update attendance state
 * 
 * Called per punch from biometric_logs after normalization.
 * Updates attendance_days with state transitions and flags.
 * Logs every decision for audit trail.
 * 
 * @param employeeId       Employee numeric ID
 * @param companyId        Company ID for multi-tenant isolation
 * @param punchTimestamp   UTC timestamp of punch event
 * @param deviceId         Source device or null if manual
 * @param options          Shift window, timezone, source, manual override flag
 * @returns                Processing result with decision log
 */
export async function processEmployeePunch(
  employeeId: number,
  companyId: string,
  punchTimestamp: Date,
  deviceId: string | null,
  options: ProcessPunchOptions,
  currentDay: IAttendanceDay | null = null
): Promise<{ result: PunchProcessorResult; attendance: IAttendanceDay }> {
  const logs: string[] = [];

  logs.push(
    `[PUNCH] Employee=${employeeId} Timestamp=${punchTimestamp.toISOString()} ` +
    `Source=${options.source} DeviceId=${deviceId || 'manual'}`
  );

  // Pure computation: run state machine with provided currentDay (may be null)
  const machineResult: ProcessPunchResult = processPunch(
    employeeId,
    punchTimestamp,
    deviceId,
    currentDay,
    options
  );

  const employeeTimezone = options.employeeTimezone || 'UTC';
  const dateKey = getSessionDayKey(punchTimestamp, employeeTimezone);
  const canonicalWorkDateUtc = workDateFromDayKey(dateKey, employeeTimezone);

  const computedAttendance: IAttendanceDay = {
    companyId,
    employeeId,
    workDate: canonicalWorkDateUtc,
    dateKey,
    state: machineResult.state,
    clockIn: machineResult.clockIn || currentDay?.clockIn || null,
    clockOut: machineResult.clockOut || currentDay?.clockOut || null,
    workMinutes: machineResult.workMinutes ?? currentDay?.workMinutes ?? 0,
    status: currentDay?.status || computeAttendanceStatus(machineResult.workMinutes ?? 0),
    flags: { ...(currentDay?.flags || {}), ...(machineResult.flags || {}) },
    lastPunchAt: punchTimestamp,
    isLocked: currentDay?.isLocked || false,
    createdAt: currentDay?.createdAt || new Date(),
    updatedAt: new Date(),
  } as unknown as IAttendanceDay;

  const prevState = currentDay?.state || 'NONE';
  logs.push(`[STATE] Current=${prevState} Flags=${JSON.stringify(currentDay?.flags || {})}`);

  const result: PunchProcessorResult = {
    success: machineResult.success,
    employeeId,
    punchTimestamp,
    punchType: (machineResult.state === 'IN' || machineResult.state === 'OUT') ? machineResult.state : 'IN',
    previousState: prevState,
    newState: machineResult.state,
    clockIn: computedAttendance.clockIn,
    clockOut: computedAttendance.clockOut,
    workMinutes: computedAttendance.workMinutes,
    status: computedAttendance.status as any,
    flags: machineResult.flags as Record<string, boolean>,
    ignored: machineResult.ignored,
    reason: machineResult.ignoredReason || 'Successfully processed',
    log: logs.join(' | '),
    action: machineResult.ignored ? 'IGNORED' : machineResult.state === 'IN' ? 'CLOCK_IN' : 'CLOCK_OUT',
    state: machineResult.state,
  };

  return { result, attendance: computedAttendance };
}

/**
 * Rebuild attendance for a date range from biometric_logs only
 * 
 * This is the repair path: fetch all biometric_logs for a date range,
 * process each punch through the state machine in chronological order,
 * and rebuild attendance_days from scratch.
 * 
 * Used by repair-attendance.ts to reset corrupted state.
 * 
 * @param companyId         Company ID
 * @param employeeId        Employee ID (or undefined for all employees)
 * @param startDate         Start of date range (UTC)
 * @param endDate           End of date range (UTC)
 * @param getShiftWindowFn  Callback to resolve shift window for a date
 * @param dryRun            If true, don't write to database
 */
export async function rebuildAttendanceFromLogs(
  companyId: string,
  employeeId: number | undefined,
  startDate: Date,
  endDate: Date,
  getShiftWindowFn: (empId: number, date: Date) => Promise<ProcessPunchOptions | null>,
  dryRun: boolean = false
): Promise<{
  daysProcessed: number;
  punchesProcessed: number;
  punchesIgnored: number;
  errors: string[];
}> {
  const stats = {
    daysProcessed: 0,
    punchesProcessed: 0,
    punchesIgnored: 0,
    errors: [] as string[],
  };

  try {
    const companySettings = await storage.getCompanySettings(companyId);
    const companyTimezone = companySettings?.timezone || 'UTC';

    const rawLogsCollection = mongoose.connection.collection('raw_attendance_logs');

    const query: Record<string, any> = {
      companyId,
      punchTimeUTC: { $gte: startDate, $lte: endDate },
    };
    if (employeeId !== undefined) {
      query.employeeId = employeeId;
    }

    // Use cursor to avoid loading all data into memory for sorting
    const cursor = rawLogsCollection
      .find(query, { projection: { employeeId: 1, punchTimeUTC: 1, deviceId: 1, deviceUserId: 1 } })
      .batchSize(1000);
    
    // Process in batches by employee
    const employeeBatches: Map<number, Array<{
      punchTimeUTC: Date;
      deviceId: string | null;
      deviceUserId: string | null;
    }>> = new Map();

    let count = 0;
    let skippedUnmapped = 0;
    for await (const doc of cursor) {
      const log = doc as any;
      const rawEmpId = log.employeeId;
      let empId: number | null = null;
      if (typeof rawEmpId === 'number' && !Number.isNaN(rawEmpId)) {
        empId = rawEmpId;
      } else if (typeof rawEmpId === 'string') {
        const parsed = Number.parseInt(rawEmpId, 10);
        if (!Number.isNaN(parsed)) {
          empId = parsed;
        }
      }

      if (empId === null) {
        skippedUnmapped++;
        continue;
      }
      if (!employeeBatches.has(empId)) {
        employeeBatches.set(empId, []);
      }
      employeeBatches.get(empId)!.push({
        punchTimeUTC: new Date(log.punchTimeUTC),
        deviceId: log.deviceId || null,
        deviceUserId: log.deviceUserId ? String(log.deviceUserId) : null,
      });
      count++;
    }

    console.log(`[REBUILD] Found ${count} raw_attendance_logs in range`);
    if (skippedUnmapped > 0) {
      console.warn(`[REBUILD] Skipped ${skippedUnmapped} raw_attendance_logs with no mapped employeeId`);
    }
    const { ingestPunchBatch } = await import('./unified-punch-ingestion');

    // Process each employee's logs (sorted by punchTimeUTC in memory within each employee)
    for (const [empId, logs] of employeeBatches.entries()) {
      // Sort this employee's logs by time
      logs.sort((a, b) => a.punchTimeUTC.getTime() - b.punchTimeUTC.getTime());
      
      // Group by date
      const dates = new Map<string, typeof logs>();
      for (const log of logs) {
        const dateKey = getSessionDayKey(log.punchTimeUTC, companyTimezone);
        if (!dates.has(dateKey)) dates.set(dateKey, []);
        dates.get(dateKey)!.push(log);
      }

      // Process each date
      for (const [dateKey, dayLogs] of dates.entries()) {
        const date = workDateFromDayKey(dateKey, companyTimezone);
        const opts = await getShiftWindowFn(empId, date);
        if (!opts) {
          stats.errors.push(`No shift found for employee ${empId} on ${dateKey}`);
          continue;
        }

        const canonicalInputs = dayLogs.map((log) => ({
          companyId,
          deviceId: log.deviceId || 'repair-rebuild',
          deviceUserId: log.deviceUserId || String(empId),
          punchTimeUTC: log.punchTimeUTC,
          source: 'pull' as const,
          rawPayload: {
            rebuildPath: 'rebuildAttendanceFromLogs',
            employeeId: empId,
          },
        }));

        if (!dryRun) {
          const batchResult = await ingestPunchBatch(canonicalInputs);
          stats.punchesProcessed += batchResult.successful;
          stats.punchesIgnored += batchResult.failed + batchResult.duplicates;

          const dayDoc = await AttendanceDayModel.findOne({
            companyId,
            employeeId: empId,
            workDate: date,
          }).lean();
          if (!dayDoc) {
            console.warn(
              `[ATTENDANCE_AGGREGATION_WARN] Session logs found but no AttendanceDay created companyId=${companyId} employeeId=${empId} dayKey=${dateKey} logCount=${dayLogs.length}`
            );
          }
        } else {
          stats.punchesProcessed += canonicalInputs.length;
        }

        stats.daysProcessed++;
      }
    }

    console.log(`[REBUILD] Complete: processed=${stats.punchesProcessed} ignored=${stats.punchesIgnored} errors=${stats.errors.length}`);
    return stats;
  } catch (error: any) {
    stats.errors.push(`Rebuild failed: ${error?.message || String(error)}`);
    return stats;
  }
}

export const attendancePunchProcessor = {
  processEmployeePunch,
  rebuildAttendanceFromLogs,
};
