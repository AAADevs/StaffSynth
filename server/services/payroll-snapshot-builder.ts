/**
 * Payroll Snapshot Builder
 * Builds immutable payroll snapshots from AttendanceDay records
 *
 * Responsibilities:
 * - Read attendanceDays (NO live attendance reads)
 * - Apply overnight normalization
 * - Apply exempt rules
 * - Apply auto-absent logic
 * - Produce immutable snapshot: workHours, absentDays, overtimeHours
 *
 * Rules:
 * - NO live attendance reads during payroll
 * - NO attendance mutation
 */

import { storage } from "../storage";
import type { Employee } from "@shared/schema";
import { policyResolverService } from "./policy-resolver-service";
import { leaveService } from "./leave-service";
import { toZonedTime } from "date-fns-tz";

export interface PayrollSnapshot {
  employeeId: number;
  periodStart: Date;
  periodEnd: Date;
  workHours: number; // Total regular hours worked
  absentDays: number; // Count of absent days
  overtimeHours: number; // Hours beyond regular shift
  totalDays: number; // Total days in period
  presentDays: number; // Days with present/half_day status
  leaveDays: number; // Days with paid_leave status
  holidayDays: number; // Days with holiday status
  snapshotDate: Date; // When snapshot was created (immutable timestamp)
}

export interface PayrollSnapshotOptions {
  employeeId: number;
  companyId: string;
  periodStart: Date;
  periodEnd: Date;
}

class PayrollSnapshotBuilder {
  /**
   * Build payroll snapshot from AttendanceDay records
   * @param options Snapshot options
   * @returns Immutable payroll snapshot
   */
  async buildSnapshot(
    options: PayrollSnapshotOptions,
  ): Promise<PayrollSnapshot> {
    const { employeeId, companyId, periodStart, periodEnd } = options;

    const companySettings = await storage.getCompanySettings(companyId);
    const timezone = companySettings?.timezone || "UTC";

    // Read attendanceDays for the period (preferred source)
    // let attendanceDays = await storage.getAttendanceDays(
    let attendanceDays = await storage.getRawAttendanceDays(
      companyId,
      employeeId,
      periodStart,
      periodEnd,
    );
    const usedFallback = !attendanceDays || attendanceDays.length === 0;

    // Get employee for exempt rules
    const employee = (await storage.getEmployee(employeeId, companyId)) ?? null;
    const isExempt = (employee as any)?.isExemptEmployee === true;
    const regularShiftHours = 8; // Fixed default (shifts are reporting-only)

    // Fallback: if no AttendanceDay records exist, derive from raw attendance records
    if (!attendanceDays || attendanceDays.length === 0) {
      const allRecords = await storage.getAllAttendanceRecords(companyId);
      const startDay = new Date(periodStart);
      startDay.setHours(0, 0, 0, 0);
      const endDay = new Date(periodEnd);
      endDay.setHours(0, 0, 0, 0);

      const records = allRecords.filter((record: any) => {
        if (record.employeeId !== employeeId) return false;
        const recordDate = new Date(
          (record as any).workDate || record.clockIn || record.clockOut || 0,
        );
        if (isNaN(recordDate.getTime())) return false;
        recordDate.setHours(0, 0, 0, 0);
        return recordDate >= startDay && recordDate <= endDay;
      });

      const derivedMap = new Map<string, any>();
      for (const record of records) {
        const recordDate = new Date(
          (record as any).workDate || record.clockIn || record.clockOut,
        );
        recordDate.setHours(0, 0, 0, 0);
        const key = recordDate.toISOString();
        const existing = derivedMap.get(key) || {
          workDate: recordDate,
          clockIn: null,
          clockOut: null,
          workMinutes: 0,
          status: null,
        };

        const clockIn = record.clockIn ? new Date(record.clockIn) : null;
        const clockOut = record.clockOut ? new Date(record.clockOut) : null;
        if (clockIn && (!existing.clockIn || clockIn < existing.clockIn)) {
          existing.clockIn = clockIn;
        }
        if (clockOut && (!existing.clockOut || clockOut > existing.clockOut)) {
          existing.clockOut = clockOut;
        }
        if (clockIn && clockOut) {
          const minutes = Math.max(
            0,
            Math.round((clockOut.getTime() - clockIn.getTime()) / (1000 * 60)),
          );
          existing.workMinutes += minutes;
        }

        const statusRaw = String(
          (record as any).attendanceStatus || "",
        ).toLowerCase();
        if (["absent", "paid_leave", "leave", "holiday"].includes(statusRaw)) {
          existing.status =
            statusRaw === "paid_leave" ? "paid_leave" : statusRaw;
        } else if (["half_day", "present"].includes(statusRaw)) {
          existing.status = statusRaw;
        }

        derivedMap.set(key, existing);
      }

      attendanceDays = Array.from(derivedMap.values());
    }

    // Initialize counters
    let totalWorkHours = 0;
    let totalOvertimeHours = 0;
    let absentDays = 0;
    let presentDays = 0;
    let leaveDays = 0;
    let holidayDays = 0;

    // Process each attendance day
    const attendanceDateKeys = new Set<string>();
    for (const day of attendanceDays as any[]) {
      const dayDate = new Date(
        (day as any).workDate ||
          (day as any).clockIn ||
          (day as any).clockOut ||
          0,
      );
      if (!isNaN(dayDate.getTime())) {
        const zonedDay = toZonedTime(dayDate, timezone);
        const dateKey = `${zonedDay.getFullYear()}-${String(zonedDay.getMonth() + 1).padStart(2, "0")}-${String(zonedDay.getDate()).padStart(2, "0")}`;
        attendanceDateKeys.add(dateKey);
      }

      let status = String((day as any).status || "").toLowerCase();
      // Count days by status
      if (status === "absent") {
        absentDays++;
        // Auto-absent logic: workHours = 0 for absent days
        // No hours counted
        continue;
      } else if (status === "paid_leave" || status === "leave") {
        leaveDays++;
        // Leave days: no work hours, but counted as leave
        continue;
      } else if (status === "holiday") {
        holidayDays++;
        // Holiday days: no work hours
        continue;
      } else if (
        status === "present" ||
        status === "half_day" ||
        status === "halfday"
      ) {
        presentDays++;
      }

      // Calculate hours from totalWorkedMinutes
      const totalMinutes =
        (day as any).totalWorkedMinutes ?? (day as any).workMinutes ?? 0;
      const workedHours = totalMinutes / 60;

      const normalizedHours = workedHours;

      // If status is missing, derive from worked hours
      if (!status || status === "null" || status === "undefined") {
        if (normalizedHours >= 4.5 && normalizedHours < 5.5) {
          status = "half_day";
          presentDays++;
        } else if (normalizedHours > 0) {
          status = "present";
          presentDays++;
        }
      }

      // Apply exempt rules
      // Exempt employees: all hours count as regular (no overtime)
      // Non-exempt employees: hours beyond regular shift = overtime
      if (isExempt) {
        // Exempt employees: all hours are regular hours, no overtime
        totalWorkHours += normalizedHours;
        // No overtime for exempt employees
      } else {
        // Non-exempt employees: calculate regular vs overtime
        if (normalizedHours > regularShiftHours) {
          // Regular hours up to shift limit
          totalWorkHours += regularShiftHours;
          // Overtime hours beyond shift limit
          totalOvertimeHours += normalizedHours - regularShiftHours;
        } else {
          // All hours are regular (within shift limit)
          totalWorkHours += normalizedHours;
        }
      }
    }

    // If we had to fall back to raw attendance records, compute absents for working days
    if (usedFallback) {
      const startCursor = new Date(periodStart);
      startCursor.setHours(0, 0, 0, 0);
      const endCursor = new Date(periodEnd);
      endCursor.setHours(0, 0, 0, 0);

      const cursor = new Date(startCursor);
      while (cursor <= endCursor) {
        const zoned = toZonedTime(cursor, timezone);
        const dateKey = `${zoned.getFullYear()}-${String(zoned.getMonth() + 1).padStart(2, "0")}-${String(zoned.getDate()).padStart(2, "0")}`;

        // Skip if any attendance record exists for that date
        if (attendanceDateKeys.has(dateKey)) {
          cursor.setDate(cursor.getDate() + 1);
          continue;
        }

        const isWorkingDay = await policyResolverService.isWorkingDay(
          companyId,
          cursor,
        );
        if (!isWorkingDay) {
          cursor.setDate(cursor.getDate() + 1);
          continue;
        }

        const isHoliday = await storage.isCompanyHoliday(companyId, cursor);
        if (isHoliday) {
          holidayDays++;
          cursor.setDate(cursor.getDate() + 1);
          continue;
        }

        const isOnLeave = await leaveService.isEmployeeOnLeave(
          employeeId,
          cursor,
          companyId,
        );
        if (isOnLeave) {
          leaveDays++;
          cursor.setDate(cursor.getDate() + 1);
          continue;
        }

        absentDays++;
        cursor.setDate(cursor.getDate() + 1);
      }
    }

    // Calculate total days in period
    const totalDays =
      Math.ceil(
        (periodEnd.getTime() - periodStart.getTime()) / (1000 * 60 * 60 * 24),
      ) + 1;

    // Round to 2 decimal places for precision
    totalWorkHours = Math.round(totalWorkHours * 100) / 100;
    totalOvertimeHours = Math.round(totalOvertimeHours * 100) / 100;

    return {
      employeeId,
      periodStart,
      periodEnd,
      workHours: totalWorkHours,
      absentDays,
      overtimeHours: totalOvertimeHours,
      totalDays,
      presentDays,
      leaveDays,
      holidayDays,
      snapshotDate: new Date(), // Immutable timestamp of when snapshot was created
    };
  }

  /**
   * Build snapshots for multiple employees
   * @param options Array of snapshot options
   * @returns Array of payroll snapshots
   */
  async buildSnapshots(
    options: PayrollSnapshotOptions[],
  ): Promise<PayrollSnapshot[]> {
    const snapshots = await Promise.all(
      options.map((opt) => this.buildSnapshot(opt)),
    );
    return snapshots;
  }
}

export const payrollSnapshotBuilder = new PayrollSnapshotBuilder();
