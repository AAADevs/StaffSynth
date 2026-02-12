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
import { toZonedTime } from 'date-fns-tz';
import {
  AttendanceDayEngineModel,
  IAttendanceDay,
  processPunch,
  ProcessPunchOptions,
  ProcessPunchResult,
  computeAttendanceStatus,
  ATTENDANCE_CONSTANTS,
} from '../models/attendance-engine';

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
  options: ProcessPunchOptions
): Promise<PunchProcessorResult> {
  const now = new Date();
  const logs: string[] = [];

  try {
    logs.push(
      `[PUNCH] Employee=${employeeId} Timestamp=${punchTimestamp.toISOString()} ` +
      `Source=${options.source} DeviceId=${deviceId || 'manual'}`
    );

    // ========== AUTO-CLOSE STUCK SESSIONS (>24h open) ==========
    // Before processing, check if there's a stuck session that needs auto-closing
    const STUCK_SESSION_HOURS = 24;
    const stuckSessionCutoff = new Date(punchTimestamp.getTime() - STUCK_SESSION_HOURS * 60 * 60 * 1000);
    
    // Find any open session (state = 'IN') for this employee that's older than 24 hours
    const stuckSession = await AttendanceDayEngineModel.findOne({
      companyId,
      employeeId,
      state: 'IN',
      clockIn: { $lt: stuckSessionCutoff },
      isLocked: { $ne: true }, // Don't auto-close manually locked sessions
    }).lean() as IAttendanceDay | null;
    
    if (stuckSession) {
      logs.push(`[STUCK] Found stuck session from ${stuckSession.clockIn?.toISOString()} - auto-closing`);
      
      // Auto-close the stuck session with 8 hours default work time
      const DEFAULT_AUTO_CLOSE_HOURS = 8;
      const autoClockOut = stuckSession.clockIn 
        ? new Date(stuckSession.clockIn.getTime() + DEFAULT_AUTO_CLOSE_HOURS * 60 * 60 * 1000)
        : punchTimestamp;
      
      const workMinutes = DEFAULT_AUTO_CLOSE_HOURS * 60;
      const autoStatus = computeAttendanceStatus(workMinutes);
      
      await AttendanceDayEngineModel.updateOne(
        { _id: (stuckSession as any)._id },
        {
          $set: {
            state: 'OUT',
            clockOut: autoClockOut,
            workMinutes,
            status: autoStatus,
            'flags.MISSING_OUT': true,
            'flags.AUTO_CLOSED_STUCK': true,
            updatedAt: new Date(),
          },
        }
      );
      
      logs.push(`[STUCK] Auto-closed stuck session: clockOut=${autoClockOut.toISOString()}, workMinutes=${workMinutes}`);
    }

    // ========== FETCH CURRENT STATE ==========
    const currentDay = await AttendanceDayEngineModel.findOne({
      companyId,
      employeeId,
      workDate: options.shiftWindow.startUTC, // workDate is shift start in UTC
    }).lean() as IAttendanceDay | null;

    const prevState = currentDay?.state || 'NONE';
    logs.push(`[STATE] Current=${prevState} Flags=${JSON.stringify(currentDay?.flags || {})}`);

    // ========== APPLY STATE MACHINE ==========
    const machineResult = processPunch(
      employeeId,
      punchTimestamp,
      deviceId,
      currentDay,
      options
    );

    logs.push(
      `[RESULT] Success=${machineResult.success} ` +
      `Transition=${prevState}→${machineResult.state} ` +
      `Ignored=${machineResult.ignored} ` +
      `Reason="${machineResult.ignoredReason || 'N/A'}"`
    );

    // ========== GUARD: Manual lock check ==========
    if (currentDay?.isLocked && !options.manualOverride) {
      logs.push(`[LOCK] Day is locked by manual override; punch ignored`);
      return {
        success: false,
        employeeId,
        punchTimestamp,
        punchType: machineResult.state === 'IN' ? 'IN' : 'OUT',
        previousState: prevState,
        newState: prevState,
        clockIn: machineResult.clockIn,
        clockOut: machineResult.clockOut,
        workMinutes: machineResult.workMinutes,
        status: currentDay.status,
        flags: machineResult.flags as Record<string, boolean>,
        ignored: true,
        reason: 'Day locked by manual override',
        log: logs.join(' | '),
        action: 'IGNORED',
        state: prevState,
      };
    }

    // ========== UPDATE OR CREATE ATTENDANCE RECORD ==========
    let attendanceDay: IAttendanceDay;

    if (!machineResult.success) {
      // Punch ignored; keep current state unchanged (except lastPunchAt for debounce tracking)
      if (currentDay) {
        attendanceDay = {
          ...currentDay,
          lastPunchAt: punchTimestamp, // Track for debounce even if ignored
        };
      } else {
        // Create stub record to track lastPunchAt
        attendanceDay = {
          companyId,
          employeeId,
          workDate: options.shiftWindow.startUTC,
          state: 'NONE',
          clockIn: null,
          clockOut: null,
          workMinutes: 0,
          status: 'absent',
          source: options.source === 'manual' ? 'manual' : 'biometric',
          deviceId,
          flags: machineResult.flags,
          lastPunchAt: punchTimestamp,
          isLocked: false,
          updatedAt: now,
          createdAt: now,
        };
      }
    } else {
      // Punch accepted; update state
      const newStatus = machineResult.workMinutes > 0
        ? computeAttendanceStatus(machineResult.workMinutes)
        : currentDay?.status || 'absent';

      attendanceDay = {
        companyId,
        employeeId,
        workDate: options.shiftWindow.startUTC,
        state: machineResult.state,
        clockIn: machineResult.clockIn,
        clockOut: machineResult.clockOut,
        workMinutes: machineResult.workMinutes,
        status: newStatus,
        source: options.source === 'manual' ? 'manual' : 'biometric',
        deviceId,
        flags: { ...(currentDay?.flags || {}), ...machineResult.flags },
        lastPunchAt: punchTimestamp,
        isLocked: currentDay?.isLocked || false,
        updatedAt: now,
        createdAt: currentDay?.createdAt || now,
      };

      logs.push(
        `[UPDATE] ClockIn=${attendanceDay.clockIn?.toISOString() || 'null'} ` +
        `ClockOut=${attendanceDay.clockOut?.toISOString() || 'null'} ` +
        `WorkMinutes=${attendanceDay.workMinutes} Status=${newStatus}`
      );
    }

    // ========== PERSIST TO DATABASE ==========
    const upsertResult = await AttendanceDayEngineModel.updateOne(
      { companyId, employeeId, workDate: options.shiftWindow.startUTC },
      { $set: attendanceDay },
      { upsert: true }
    );

    logs.push(
      `[PERSIST] Upserted=${upsertResult.upsertedId ? 'new' : 'existing'} ` +
      `Modified=${upsertResult.modifiedCount}`
    );

    // ========== NOTIFICATIONS (non-blocking) ==========
    (async () => {
      try {
        const now2 = new Date();
        const { notificationService } = await import('../services/notifications/notification.service');
        const { storage } = await import('../storage');
        const employee = await storage.getEmployee(employeeId, companyId).catch(() => null);
        const displayName = getEmployeeDisplayName(employee, employeeId);
        const companySettings = await storage.getCompanySettings(companyId).catch(() => null);
        const timezone = companySettings?.timezone || "UTC";
        const zoned = toZonedTime(punchTimestamp, timezone);
        const timeDisplay = zoned.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
        const dateDisplay = zoned.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "2-digit" });
        const departmentName = (employee as any)?.department?.name || "N/A";

        const timeIso = punchTimestamp.toISOString();
        const minuteBucket = Math.floor(Date.now() / (10 * 60 * 1000)); // 10-min buckets

        // Clock-in
        if (machineResult.success && machineResult.state === 'IN' && prevState !== 'IN') {
          const dedupe = `EMP_CLOCK_IN:${employeeId}:${minuteBucket}`;
          notificationService.createNotification({
            companyId,
            userId: null,
            type: 'EMP_CLOCK_IN',
            title: 'Employee Clocked In',
            message: `${displayName} clocked in at ${timeIso}`,
            meta: { employeeId, time: timeIso },
            priority: 'normal',
            dedupeHash: dedupe,
          }).catch((e: any) => console.error('[Notification] EMP_CLOCK_IN failed', e));

          const { formatClockInMessage } = await import('../services/integrations/whatsapp.service');
          const message = formatClockInMessage({
            name: displayName,
            time: timeDisplay,
            date: dateDisplay,
            department: departmentName,
          });
          notificationService.sendWhatsApp({
            companyId,
            eventType: "clock_in",
            text: message,
            payload: { employeeId, time: timeIso },
          }).catch((e: any) => console.error('[WhatsApp] clock_in failed', e));
        }

        // Clock-out
        if (machineResult.success && machineResult.state === 'OUT' && prevState !== 'OUT') {
          const dedupe = `EMP_CLOCK_OUT:${employeeId}:${minuteBucket}`;
          notificationService.createNotification({
            companyId,
            userId: null,
            type: 'EMP_CLOCK_OUT',
            title: 'Employee Clocked Out',
            message: `${displayName} clocked out at ${timeIso}`,
            meta: { employeeId, time: timeIso },
            priority: 'normal',
            dedupeHash: dedupe,
          }).catch((e: any) => console.error('[Notification] EMP_CLOCK_OUT failed', e));

          const { formatClockOutMessage } = await import('../services/integrations/whatsapp.service');
          const hours = attendanceDay.workMinutes
            ? (attendanceDay.workMinutes / 60).toFixed(2)
            : "0.00";
          const message = formatClockOutMessage({
            name: displayName,
            hours,
          });
          notificationService.sendWhatsApp({
            companyId,
            eventType: "clock_out",
            text: message,
            payload: { employeeId, time: timeIso, hours },
          }).catch((e: any) => console.error('[WhatsApp] clock_out failed', e));
        }

        // Late arrival
        if (machineResult.flags && (machineResult.flags as any).LATE) {
          const clockIn = machineResult.clockIn || punchTimestamp;
          const grace = options.shiftWindow?.graceInMinutes ?? 0;
          const minutesLate = options.shiftWindow && clockIn
            ? Math.max(0, Math.round((clockIn.getTime() - options.shiftWindow.startUTC.getTime()) / 60000) - grace)
            : undefined;
          const dedupe = `LATE_ARRIVAL:${employeeId}:${Math.floor(Date.now() / (10 * 60 * 1000))}`;
          notificationService.createNotification({
            companyId,
            userId: null,
            type: 'LATE_ARRIVAL',
            title: 'Late Arrival',
            message: `${displayName} arrived late (${minutesLate ?? 'N/A'} min)`,
            meta: { employeeId, minutesLate },
            priority: 'normal',
            dedupeHash: dedupe,
          }).catch((e: any) => console.error('[Notification] LATE_ARRIVAL failed', e));
        }

        // Early exit
        if (machineResult.flags && (machineResult.flags as any).EARLY_EXIT) {
          const dedupe = `EARLY_EXIT:${employeeId}:${minuteBucket}`;
          notificationService.createNotification({
            companyId,
            userId: null,
            type: 'EARLY_EXIT',
            title: 'Early Exit',
            message: `${displayName} left early`,
            meta: { employeeId },
            priority: 'normal',
            dedupeHash: dedupe,
          }).catch((e: any) => console.error('[Notification] EARLY_EXIT failed', e));
        }
      } catch (err: any) {
        console.error('[Notification] dispatch helper failed', err?.message || err);
      }
    })();

    // ========== RETURN RESULT ==========
    // Compute action for unified ingestion pipeline
    const action: 'CLOCK_IN' | 'CLOCK_OUT' | 'IGNORED' = 
      machineResult.ignored ? 'IGNORED' :
      machineResult.state === 'IN' ? 'CLOCK_IN' :
      machineResult.state === 'OUT' ? 'CLOCK_OUT' : 'IGNORED';
    
    return {
      success: machineResult.success,
      employeeId,
      punchTimestamp,
      punchType: (machineResult.state === 'IN' || machineResult.state === 'OUT') ? machineResult.state : 'IN',
      previousState: prevState,
      newState: machineResult.state,
      clockIn: attendanceDay.clockIn,
      clockOut: attendanceDay.clockOut,
      workMinutes: attendanceDay.workMinutes,
      status: attendanceDay.status,
      flags: machineResult.flags as Record<string, boolean>,
      ignored: machineResult.ignored,
      reason: machineResult.ignoredReason || 'Successfully processed',
      log: logs.join(' | '),
      action,
      state: machineResult.state,
    };
  } catch (error: any) {
    logs.push(`[ERROR] ${error?.message || String(error)}`);
    return {
      success: false,
      employeeId,
      punchTimestamp,
      punchType: 'IN',
      previousState: 'UNKNOWN',
      newState: 'UNKNOWN',
      clockIn: null,
      clockOut: null,
      workMinutes: 0,
      status: 'absent',
      flags: {},
      ignored: true,
      reason: `Exception: ${error?.message || String(error)}`,
      log: logs.join(' | '),
      action: 'IGNORED',
      state: 'UNKNOWN',
    };
  }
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
    // Fetch BiometricLog model (use existing or get from mongoose.models)
    let BiometricLogModel = (mongoose as any).modelNames().includes('BiometricLog')
      ? mongoose.model('BiometricLog')
      : mongoose.model('BiometricLog', new mongoose.Schema({}, { strict: false }), 'biometric_logs');
    
    const query: Record<string, any> = {
      companyId,
      punchTimeUTC: { $gte: startDate, $lte: endDate },
    };
    if (employeeId !== undefined) {
      query.employeeId = employeeId;
    }

    // Use cursor to avoid loading all data into memory for sorting
    const cursor = (BiometricLogModel as any).find(query).lean().cursor({ batchSize: 1000 });
    
    // Process in batches by employee
    const employeeBatches: Map<number, Array<{
      punchTimeUTC: Date;
      deviceId: string | null;
    }>> = new Map();

    let count = 0;
    for await (const doc of cursor) {
      const log = doc as any;
      const empId = log.employeeId;
      if (!employeeBatches.has(empId)) {
        employeeBatches.set(empId, []);
      }
      employeeBatches.get(empId)!.push({
        punchTimeUTC: new Date(log.punchTimeUTC),
        deviceId: log.deviceId || null,
      });
      count++;
    }

    console.log(`[REBUILD] Found ${count} biometric_logs in range`);

    // Process each employee's logs (sorted by punchTimeUTC in memory within each employee)
    for (const [empId, logs] of employeeBatches.entries()) {
      // Sort this employee's logs by time
      logs.sort((a, b) => a.punchTimeUTC.getTime() - b.punchTimeUTC.getTime());
      
      // Group by date
      const dates = new Map<string, typeof logs>();
      for (const log of logs) {
        const dateKey = log.punchTimeUTC.toISOString().slice(0, 10);
        if (!dates.has(dateKey)) dates.set(dateKey, []);
        dates.get(dateKey)!.push(log);
      }

      // Process each date
      for (const [dateKey, dayLogs] of dates.entries()) {
        const date = new Date(dateKey + 'T00:00:00Z');
        const opts = await getShiftWindowFn(empId, date);
        if (!opts) {
          stats.errors.push(`No shift found for employee ${empId} on ${dateKey}`);
          continue;
        }

        // Clear existing attendance for this day (if not dry-run)
        if (!dryRun) {
          await AttendanceDayEngineModel.deleteOne({ companyId, employeeId: empId, workDate: opts.shiftWindow.startUTC });
        }

        // Re-process all punches for this day in order
        for (const log of dayLogs) {
          if (!dryRun) {
            await processEmployeePunch(
              empId,
              companyId,
              log.punchTimeUTC,
              log.deviceId,
              opts
            );
            stats.punchesProcessed++;
          } else {
            stats.punchesProcessed++;
          }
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
