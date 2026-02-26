import mongoose from 'mongoose';

import {
  IAttendanceDay,
  processPunch,
  ProcessPunchOptions,
  ProcessPunchResult,
  computeAttendanceStatus,
  AttendanceDayModel,
} from '../models/attendance-engine';

import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

/* ======================================================
   TYPES
====================================================== */

export interface PunchProcessorResult {
  success: boolean;
  ignored: boolean;
  action: 'CLOCK_IN' | 'CLOCK_OUT' | 'IGNORED';
  state: string;
  workMinutes: number;
  errors: string[];
}

/* ======================================================
   HELPERS
====================================================== */

function getDayKey(date: Date, tz: string): string {
  return formatInTimeZone(date, tz, 'yyyy-MM-dd');
}

function getWorkDate(key: string, tz: string): Date {
  const [y, m, d] = key.split('-').map(Number);

  return fromZonedTime(
    new Date(y, m - 1, d, 0, 0, 0, 0),
    tz
  );
}

/* ======================================================
   MAIN PROCESSOR
====================================================== */

export async function processEmployeePunch(
  employeeId: number,
  companyId: string,
  punchTimestamp: Date,
  deviceId: string | null,
  options: ProcessPunchOptions,
  currentDay: IAttendanceDay | null = null,
  policyThresholds?: { presentMinMinutes?: number; halfdayMinMinutes?: number }
): Promise<{
  result: PunchProcessorResult;
  attendance: IAttendanceDay;
}> {
  const errors: string[] = [];

  const machine = processPunch(
    employeeId,
    punchTimestamp,
    deviceId,
    currentDay,
    options
  );

  const tz = options.employeeTimezone || 'UTC';

  const dayKey = getDayKey(punchTimestamp, tz);

  const workDate = getWorkDate(dayKey, tz);

  const attendance: IAttendanceDay = {
    companyId,
    employeeId,
    workDate,

    state: machine.state,

    clockIn: machine.clockIn ?? currentDay?.clockIn ?? null,

    clockOut: machine.clockOut ?? currentDay?.clockOut ?? null,

    workMinutes:
      machine.workMinutes ??
      currentDay?.workMinutes ??
      0,

    // When employee just clocked IN (no clock-out yet), workMinutes is 0.
    // We mark them 'present' (actively working) instead of computing from 0 min
    // which would incorrectly return 'absent'. Status is recomputed on clock-out.
    status: machine.state === 'IN'
      ? 'present'
      : computeAttendanceStatus(
          machine.workMinutes ?? 0,
          policyThresholds
        ),

    source: 'biometric',

    deviceId: deviceId ?? null,

    flags: {
      ...(currentDay?.flags || {}),
      ...(machine.flags || {}),
    },

    lastPunchAt: punchTimestamp,

    isLocked: currentDay?.isLocked || false,

    createdAt:
      currentDay?.createdAt || new Date(),

    updatedAt: new Date(),
  };

  if (!machine.success && machine.ignoredReason) {
    errors.push(machine.ignoredReason);
  }

  const result: PunchProcessorResult = {
    success: machine.success,
    ignored: machine.ignored,
    state: machine.state,
    workMinutes: attendance.workMinutes,
    errors,

    action: machine.ignored
      ? 'IGNORED'
      : machine.state === 'OUT'
      ? 'CLOCK_OUT'
      : 'CLOCK_IN',
  };

  return { result, attendance };
}

/* ======================================================
   REBUILD (SCRIPT SUPPORT)
====================================================== */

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
    const rawLogs = await mongoose
      .connection
      .collection('raw_attendance_logs')
      .find({
        companyId,
        punchTimeUTC: { $gte: startDate, $lte: endDate },
        ...(employeeId ? { employeeId } : {}),
      })
      .sort({ punchTimeUTC: 1 })
      .toArray();

    const byEmployee = new Map<number, any[]>();

    // Group logs by employee
    for (const log of rawLogs) {
      const empId = Number(log.employeeId);
      if (!Number.isFinite(empId)) continue;

      if (!byEmployee.has(empId)) {
        byEmployee.set(empId, []);
      }

      byEmployee.get(empId)!.push(log);
    }

    // Process per employee
    for (const [empId, logs] of byEmployee.entries()) {
      let currentDay: IAttendanceDay | null = null;

      for (const log of logs) {
        try {
          const punchTime = new Date(log.punchTimeUTC);

          const dateKey = formatInTimeZone(
            punchTime,
            'UTC',
            'yyyy-MM-dd'
          );

          const workDate = new Date(`${dateKey}T00:00:00.000Z`);

          const options = await getShiftWindowFn(empId, workDate);

          if (!options) {
            stats.errors.push(
              `No shift window for employee ${empId} on ${dateKey}`
            );
            continue;
          }

          if (!dryRun) {
            const { attendance, result } =
              await processEmployeePunch(
                empId,
                companyId,
                punchTime,
                log.deviceId || null,
                options,
                currentDay
              );

            await AttendanceDayModel.updateOne(
              {
                companyId,
                employeeId: empId,
                workDate: attendance.workDate,
              },
              { $set: attendance },
              { upsert: true }
            );

            currentDay = attendance;

            if (result.success) {
              stats.punchesProcessed++;
            } else {
              stats.punchesIgnored++;
            }
          } else {
            stats.punchesProcessed++;
          }
        } catch (err: any) {
          stats.punchesIgnored++;

          stats.errors.push(
            `Emp ${empId} @ ${log.punchTimeUTC}: ${err?.message || err}`
          );
        }
      }

      stats.daysProcessed++;
    }

    return stats;
  } catch (error: any) {
    stats.errors.push(
      `Rebuild failed: ${error?.message || error}`
    );
    return stats;
  }
}


/* ======================================================
   EXPORT
====================================================== */

export const attendancePunchProcessor = {
  processEmployeePunch,
  rebuildAttendanceFromLogs,
};
