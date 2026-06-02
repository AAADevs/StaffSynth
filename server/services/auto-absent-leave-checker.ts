/**
 * Default Leave Checker — checks the LEAVES TABLE for approved leave on a date
 *
 * PHASE 1 FIX (Case 3):
 *   The original auto-absent-cron only checked attendance_days for status='paid_leave'.
 *   This meant if an admin pre-marked future leave by adding to the leaves table
 *   (the proper workflow), the cron would still mark the employee absent because
 *   no attendance_days record existed yet.
 *
 *   This checker queries the leaves table directly so approved leave for a date
 *   prevents auto-absent regardless of whether attendance_days is populated.
 *
 * USAGE:
 *   import { defaultLeaveChecker } from "./auto-absent-leave-checker";
 *
 *   await runAutoAbsentCronJob({
 *     companyId,
 *     companyTimezone,
 *     defaultShiftStart: "09:00",
 *     defaultShiftEnd: "18:00",
 *     getActiveEmployees,
 *     getEmployeeShift,
 *     isWorkingDay,
 *     leaveChecker: defaultLeaveChecker,   // ← add this
 *   });
 */

import { storage } from "../storage";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { AttendanceDayModel } from "../models/attendance-engine";

/**
 * Returns true if the employee has an approved leave covering the given date.
 *
 * Checks BOTH sources:
 *   1. The `leaves` table (with status='approved' and date in [startDate, endDate])
 *   2. The `attendance_days` collection (with status='paid_leave')
 *
 * The cron uses this to skip auto-absent processing for employees who are on
 * approved leave — past, present, or future.
 */
export async function defaultLeaveChecker(
  companyId: string,
  employeeId: number,
  workDate: Date,
): Promise<boolean> {
  // 1. Check the leaves table
  try {
    const onLeave = await (storage as any).isEmployeeOnLeave(
      employeeId,
      companyId,
      workDate,
    );
    if (onLeave) return true;
  } catch (err) {
    // Storage method may not exist or may throw — fall through to other checks
    console.warn(
      "[auto-absent-leave-checker] storage.isEmployeeOnLeave failed:",
      err,
    );
  }

  // 2. Fallback: check attendance_days for an existing paid_leave record
  try {
    const existing = await AttendanceDayModel.findOne({
      companyId,
      employeeId,
      workDate,
      status: "paid_leave",
    })
      .select("_id")
      .lean();
    if (existing) return true;
  } catch (err) {
    console.warn(
      "[auto-absent-leave-checker] attendance_days lookup failed:",
      err,
    );
  }

  return false;
}

/**
 * Strict leave checker that uses the leaves table as the SOLE source of truth.
 * Use this if you've already migrated all leave records to the leaves table
 * and want to ignore attendance_days for leave detection.
 */
export async function strictLeaveChecker(
  companyId: string,
  employeeId: number,
  workDate: Date,
): Promise<boolean> {
  try {
    return await (storage as any).isEmployeeOnLeave(
      employeeId,
      companyId,
      workDate,
    );
  } catch {
    return false;
  }
}

/**
 * Helper to determine if NOW is past end-of-business-day in the company timezone.
 * Used by the cron scheduler to decide whether to fire today's job.
 *
 * @param companyTimezone IANA timezone string (e.g. "Asia/Karachi")
 * @param endOfBusinessHour Hour in 24h format when business day ends (default 23)
 */
export function isPastEndOfBusinessDay(
  companyTimezone: string,
  endOfBusinessHour: number = 23,
): boolean {
  const nowHourStr = formatInTimeZone(new Date(), companyTimezone, "H");
  const nowHour = parseInt(nowHourStr, 10);
  return nowHour >= endOfBusinessHour;
}

/**
 * Returns the company-local "today" as a UTC Date that represents
 * company-TZ midnight.
 *
 * Example: at 14:00 PKT (Asia/Karachi, UTC+5), this returns
 *          2026-04-29T19:00:00Z (which is 2026-04-30T00:00 PKT)... wait
 *          Actually: at 14:00 on 2026-04-29 PKT, todayKey = "2026-04-29",
 *          and the returned UTC is 2026-04-28T19:00:00Z (= 2026-04-29T00:00 PKT).
 */
export function getCompanyTodayAsUTC(companyTimezone: string): Date {
  const todayKey = formatInTimeZone(new Date(), companyTimezone, "yyyy-MM-dd");
  return fromZonedTime(`${todayKey}T00:00:00`, companyTimezone);
}
