/**
 * Attendance Absence Engine — Single Authority for System-Generated Absents
 *
 * This module is the ONLY place in the codebase that may create system-generated
 * absent records.  It enforces exactly three rules:
 *
 *   Rule 1 — 24-Hour No-Punch Rule (Primary System Absent)
 *     An employee is marked absent only if 24 hours have passed since their last
 *     valid clock-out AND no new clock-in has occurred within that window.
 *     The absent day is the calendar day immediately following the last clock-out.
 *
 *   Rule 2 — Manual Override Priority (Absolute Authority)
 *     If a record for the target date already exists with source='manual' or
 *     isLocked=true, the system never touches it.
 *
 *   Rule 3 — Approved Paid Leave & Holiday Protection
 *     If the employee has approved paid leave or the date is a company holiday,
 *     the system never marks absent.
 *
 * @module services/attendance-absence-engine
 */

import {
  AttendanceDayModel,
  IAttendanceDay,
} from '../models/attendance-engine';
import { storage } from '../storage';
import { persistComputedAttendance } from './attendance-writer';
import { withTransaction } from '../lib/with-transaction';
import { getDateKey, type DateKey } from '../utils/date-key';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { addDays } from 'date-fns';
import { notificationService } from './notifications/notification.service';

// ============================================================================
// TYPES
// ============================================================================

export interface AbsenceEvaluationResult {
  employeeId: number;
  action: 'MARKED_ABSENT' | 'SKIPPED_MANUAL' | 'SKIPPED_LEAVE' | 'SKIPPED_HOLIDAY'
    | 'SKIPPED_TOO_EARLY' | 'SKIPPED_ALREADY_EXISTS' | 'SKIPPED_HAS_CLOCKIN'
    | 'SKIPPED_NO_HISTORY' | 'ERROR';
  absentDate?: string;
  reason?: string;
}

export interface CompanyAbsenceResult {
  companyId: string;
  evaluatedAt: Date;
  totalEmployees: number;
  markedAbsent: number;
  skipped: number;
  errors: string[];
  details: AbsenceEvaluationResult[];
}

// ============================================================================
// FEATURE FLAG
// ============================================================================

/** Check if the 24h absence rule is enabled (vs legacy shift-cutoff cron) */
export function is24hAbsentRuleEnabled(): boolean {
  return process.env.USE_24H_ABSENT_RULE === 'true';
}

// ============================================================================
// CORE DECISION FUNCTION
// ============================================================================

/**
 * Evaluate whether a single employee should be marked absent.
 *
 * Decision chain (short-circuits on first match):
 *   1. Manual/locked record for target date  → skip
 *   2. Approved leave for target date         → skip
 *   3. Company holiday for target date        → skip
 *   4. Find last clock-out
 *   5. Check 24h threshold                    → skip if < 24h
 *   6. Determine absent date (next calendar day after last clockOut, in company TZ)
 *   7. Record already exists for that date    → skip (idempotent)
 *   8. clockIn exists for that date           → skip (employee showed up)
 *   9. Create absent record
 *
 * @param employeeId  - ID of the employee to evaluate
 * @param companyId   - Tenant company ID
 * @param now         - Current timestamp (UTC) — allows deterministic testing
 * @param timezone    - Company IANA timezone (e.g. 'Asia/Karachi')
 * @param dryRun      - When true, log decisions but do not persist anything
 */
export async function evaluateAbsence(
  employeeId: number,
  companyId: string,
  now: Date,
  timezone: string,
  dryRun: boolean = false,
): Promise<AbsenceEvaluationResult> {
  const TAG = `[ABSENCE-ENGINE] emp=${employeeId} company=${companyId}`;

  try {
    // ---------------------------------------------------------------
    // Step 4:  Find the most recent clock-out for this employee
    // ---------------------------------------------------------------
    const lastDay = await AttendanceDayModel.findOne({
      companyId,
      employeeId,
      clockOut: { $ne: null },
      state: { $in: ['OUT', 'CLOSED'] },
    })
      .sort({ clockOut: -1 })
      .select('clockOut workDate')
      .lean();

    if (!lastDay || !lastDay.clockOut) {
      // No clock-out history at all — employee may be brand new.
      // We don't mark absent without a reference clock-out.
      return { employeeId, action: 'SKIPPED_NO_HISTORY', reason: 'No clock-out history found' };
    }

    const lastClockOut = new Date(lastDay.clockOut);

    // ---------------------------------------------------------------
    // Step 5: 24-hour threshold check
    // ---------------------------------------------------------------
    const elapsedMs = now.getTime() - lastClockOut.getTime();
    const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

    if (elapsedMs < TWENTY_FOUR_HOURS_MS) {
      return {
        employeeId,
        action: 'SKIPPED_TOO_EARLY',
        reason: `Only ${Math.round(elapsedMs / (60 * 1000))} min since last clock-out (need 24h)`,
      };
    }

    // ---------------------------------------------------------------
    // Step 6: Determine the absent date
    //    = calendar day immediately following the last clock-out,
    //      computed in the company timezone.
    //
    //    Example:  clockOut = Feb 23 17:00 PKT
    //              clockOut calendar day (PKT) = 2026-02-23
    //              absent date = 2026-02-24
    // ---------------------------------------------------------------
    const clockOutDateKey = getDateKey(lastClockOut, timezone);           // e.g. "2026-02-23"
    const [y, m, d] = clockOutDateKey.split('-').map(Number);
    const clockOutLocalMidnight = fromZonedTime(
      new Date(y, m - 1, d, 0, 0, 0, 0),
      timezone,
    );
    const absentDateUTC = fromZonedTime(
      addDays(new Date(y, m - 1, d, 0, 0, 0, 0), 1), // next calendar day
      timezone,
    );
    const absentDateKey = getDateKey(absentDateUTC, timezone);

    // ---------------------------------------------------------------
    // Step 1: Check for manual / locked record on the absent date
    // ---------------------------------------------------------------
    const existingRecord = await AttendanceDayModel.findOne({
      companyId,
      employeeId,
      workDate: absentDateUTC,
    })
      .select('status source isLocked clockIn')
      .lean();

    if (existingRecord) {
      // Rule 2 — manual override immunity
      if (existingRecord.isLocked || existingRecord.source === 'manual') {
        return {
          employeeId,
          action: 'SKIPPED_MANUAL',
          absentDate: absentDateKey,
          reason: `Manual/locked record exists (source=${existingRecord.source}, locked=${existingRecord.isLocked})`,
        };
      }

      // Step 8: clockIn exists → employee showed up
      if (existingRecord.clockIn) {
        return {
          employeeId,
          action: 'SKIPPED_HAS_CLOCKIN',
          absentDate: absentDateKey,
          reason: 'Employee has a clock-in for this date',
        };
      }

      // Step 7: record already exists (could be a system absent from a prior run)
      if (existingRecord.status === 'absent') {
        return {
          employeeId,
          action: 'SKIPPED_ALREADY_EXISTS',
          absentDate: absentDateKey,
          reason: 'Absent record already exists',
        };
      }
    }

    // ---------------------------------------------------------------
    // Step 2: Check approved paid leave
    // ---------------------------------------------------------------
    const isOnLeave = await storage.isEmployeeOnLeave(employeeId, companyId, absentDateUTC);
    if (isOnLeave) {
      return {
        employeeId,
        action: 'SKIPPED_LEAVE',
        absentDate: absentDateKey,
        reason: 'Employee is on approved leave',
      };
    }

    // ---------------------------------------------------------------
    // Step 3: Check company holiday
    // ---------------------------------------------------------------
    const isHoliday = await storage.isCompanyHoliday(companyId, absentDateUTC);
    if (isHoliday) {
      return {
        employeeId,
        action: 'SKIPPED_HOLIDAY',
        absentDate: absentDateKey,
        reason: 'Date is a company holiday',
      };
    }

    // ---------------------------------------------------------------
    // Step 9: Create absent record
    // ---------------------------------------------------------------
    if (!dryRun) {
      await withTransaction(async (session) => {
        await persistComputedAttendance(
          {
            companyId,
            employeeId,
            workDate: absentDateUTC,
            state: 'NONE',
            clockIn: null,
            clockOut: null,
            workMinutes: 0,
            status: 'absent',
            source: 'system',
            deviceId: null,
            flags: {},
            lastPunchAt: null,
            isLocked: false,
            createdAt: new Date(),
            updatedAt: new Date(),
          } as any,
          session,
        );
      });

      // Send WhatsApp missed-punch notification (best-effort)
      try {
        await sendAbsentNotification(companyId, employeeId, absentDateUTC, timezone);
      } catch (err) {
        console.error(`${TAG} WhatsApp notification failed:`, err);
      }
    }

    console.log(
      `${TAG} ${dryRun ? '(DRY RUN) ' : ''}MARKED ABSENT for ${absentDateKey}`,
    );

    return {
      employeeId,
      action: 'MARKED_ABSENT',
      absentDate: absentDateKey,
    };
  } catch (error: any) {
    // Handle duplicate key error gracefully (idempotent)
    if (error.code === 11000) {
      return {
        employeeId,
        action: 'SKIPPED_ALREADY_EXISTS',
        reason: 'Duplicate key — record already exists',
      };
    }

    console.error(`${TAG} Error:`, error);
    return {
      employeeId,
      action: 'ERROR',
      reason: error.message,
    };
  }
}

// ============================================================================
// BATCH EVALUATION — PER COMPANY
// ============================================================================

/**
 * Evaluate absence for ALL active employees in a company.
 * Called by the 30-minute cron job.
 */
export async function evaluateAbsenceForCompany(
  companyId: string,
  now: Date,
  dryRun: boolean = false,
): Promise<CompanyAbsenceResult> {
  const result: CompanyAbsenceResult = {
    companyId,
    evaluatedAt: now,
    totalEmployees: 0,
    markedAbsent: 0,
    skipped: 0,
    errors: [],
    details: [],
  };

  try {
    const companySettings = await storage.getCompanySettings(companyId);
    const timezone = companySettings?.timezone || 'UTC';

    // Get all active employees for this company
    const employees = await storage.getEmployees(companyId);
    const activeEmployees = employees.filter(emp => emp.status === 'active');
    result.totalEmployees = activeEmployees.length;

    // Process sequentially to avoid overwhelming the DB
    for (const emp of activeEmployees) {
      const evalResult = await evaluateAbsence(
        emp.id,
        companyId,
        now,
        timezone,
        dryRun,
      );

      result.details.push(evalResult);

      if (evalResult.action === 'MARKED_ABSENT') {
        result.markedAbsent++;
      } else if (evalResult.action === 'ERROR') {
        result.errors.push(`Employee ${emp.id}: ${evalResult.reason}`);
      } else {
        result.skipped++;
      }
    }

    console.log(
      `[ABSENCE-ENGINE] Company ${companyId}: ` +
      `total=${result.totalEmployees} absent=${result.markedAbsent} ` +
      `skipped=${result.skipped} errors=${result.errors.length}` +
      (dryRun ? ' (DRY RUN)' : ''),
    );
  } catch (error: any) {
    console.error(`[ABSENCE-ENGINE] Fatal error for company ${companyId}:`, error);
    result.errors.push(error.message);
  }

  return result;
}

// ============================================================================
// WHATSAPP NOTIFICATION (ported from auto-absent-cron.ts)
// ============================================================================

async function sendAbsentNotification(
  companyId: string,
  employeeId: number,
  workDate: Date,
  timezone: string,
): Promise<void> {
  const employee = await storage.getEmployee(employeeId, companyId).catch(() => null);
  if (!employee) return;

  const displayName = `${employee.firstName || ''} ${employee.lastName || ''}`.trim()
    || `Employee ${employeeId}`;

  // Get shift end time for display
  const shifts = await storage.getShifts(companyId);
  const shiftMap = new Map(shifts.map(s => [s.id, s]));
  const shift = employee.shiftId ? shiftMap.get(employee.shiftId) : null;
  const endTime = shift?.endTime || '18:00';
  const [endHour, endMinute] = endTime.split(':').map(Number);

  const dateStr = formatInTimeZone(workDate, timezone, 'yyyy-MM-dd');
  const shiftEndUTC = fromZonedTime(
    `${dateStr}T${String(endHour).padStart(2, '0')}:${String(endMinute).padStart(2, '0')}:00`,
    timezone,
  );
  const shiftEndDisplay = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(shiftEndUTC);

  const { formatMissedPunchMessage } = await import('./integrations/whatsapp.service');
  const message = formatMissedPunchMessage({
    name: displayName,
    shiftEnd: shiftEndDisplay,
  });

  await notificationService.sendWhatsApp({
    companyId,
    eventType: 'missed',
    text: message,
    payload: {
      employeeId,
      workDate: getDateKey(workDate, timezone),
      shiftEnd: shiftEndDisplay,
    },
  });
}
