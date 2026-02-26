/**
 * AttendanceDay Service
 * Computes and maintains cached AttendanceDay summaries from attendance records
 * 
 * CRITICAL INVARIANT: Only ONE logical attendance day may exist per (companyId, employeeId, workDate)
 * 
 * Rules:
 * 1. Attendance records (clock-in/out) are events
 * 2. AttendanceDay is a derived, cached summary
 * 3. Stats, dashboards, reports must read from AttendanceDay only
 * 4. Attendance logs page may show raw records, but NOT compute status
 */

import { storage } from '../storage';
import type { AttendanceRecord } from '@shared/schema';
import { upsertAttendanceDay, persistComputedAttendance } from "./attendance-writer";
import mongoose from "mongoose";
import { getDateKey } from "../utils/date-key";
import { getAttendanceView } from "../repositories/attendance-view";
import { fromZonedTime, formatInTimeZone } from 'date-fns-tz';

export interface AttendanceDaySummary {
  companyId: string;
  employeeId: number;
  workDate: Date;
  status: 'present' | 'absent' | 'half_day' | 'paid_leave' | 'holiday';
  firstClockIn: Date | null;
  lastClockOut: Date | null;
  totalWorkedMinutes: number;
  sourcePriority: 'biometric' | 'manual' | 'system';
  recordCount: number;
}

class AttendanceDayService {
  /**
   * Compute source priority (biometric > manual > system)
   */
  private getSourcePriority(records: AttendanceRecord[]): 'biometric' | 'manual' | 'system' {
    if (records.some(r => r.source === 'biometric')) return 'biometric';
    if (records.some(r => r.source === 'manual')) return 'manual';
    return 'system';
  }
  
  /**
   * Compute attendance status from records
   * Rules:
   * - If employee is on leave: paid_leave
   * - If company holiday: holiday
   * - If has clock-in/out: present or half_day (based on hours)
   * - Otherwise: absent (or null when 24h rule is enabled, to delegate to absence engine)
   */
  private async computeStatus(
    companyId: string,
    employeeId: number,
    workDate: Date,
    records: AttendanceRecord[],
    policyThresholds?: { minHoursForPresent?: number; minHoursForHalfDay?: number }
  ): Promise<'present' | 'absent' | 'half_day' | 'paid_leave' | 'holiday' | null> {
    // Check if employee is on leave
    const isOnLeave = await storage.isEmployeeOnLeave(employeeId, companyId, workDate);
    if (isOnLeave) {
      return 'paid_leave';
    }

    // Check if company holiday
    const isHoliday = await storage.isCompanyHoliday(companyId, workDate);
    if (isHoliday) {
      return 'holiday';
    }

    // If no records:
    //   - When 24h rule is ON: return null (absent creation is delegated to absence engine)
    //   - When 24h rule is OFF: return 'absent' (legacy behavior)
    if (records.length === 0) {
      if (process.env.USE_24H_ABSENT_RULE === 'true') {
        return null;
      }
      return 'absent';
    }

    // Calculate total worked minutes
    let totalMinutes = 0;
    for (const record of records) {
      if (record.clockIn && record.clockOut) {
        const minutes = Math.round((new Date(record.clockOut).getTime() - new Date(record.clockIn).getTime()) / (1000 * 60));
        totalMinutes += minutes;
      }
    }

    // Determine status based on company-configured thresholds (or sensible defaults)
    const hoursWorked = totalMinutes / 60;
    const presentThreshold = policyThresholds?.minHoursForPresent ?? 6.0;
    const halfDayThreshold = policyThresholds?.minHoursForHalfDay ?? 4.0;

    if (hoursWorked >= presentThreshold) {
      return 'present';
    }

    if (hoursWorked >= halfDayThreshold) {
      return 'half_day';
    }

    return 'absent';
  }
  
  /**
   * Finalize and upsert AttendanceDay for a specific (companyId, employeeId, workDate)
   * 
   * This is the ONLY function that creates/updates AttendanceDay records.
   * It is called ONLY during:
   * - Daily finalization job (11:59 PM company timezone)
   * - Admin-triggered manual finalization
   * 
   * CRITICAL: Do NOT call this during real-time attendance record creation/updates
   * 
   * Logic:
   * - If attendance record exists → Present / Half Day (based on hours worked)
   * - If approved leave exists → Leave
   * - Else → Absent
   * 
   * This is idempotent - can be called multiple times safely
   * Ensures exactly ONE AttendanceDay per employee per date (enforced by unique index)
   */
  async recomputeAttendanceDay(
    companyId: string,
    employeeId: number,
    workDate: Date
  ): Promise<AttendanceDaySummary> {
    // Normalize workDate to start of day in company timezone
    const companySettings = await storage.getCompanySettings(companyId);
    const timezone = companySettings?.timezone || 'UTC';

    // Compute company-timezone midnight expressed as UTC (matches ingestPunch workDate format).
    // Using formatInTimeZone + fromZonedTime avoids the toZonedTime trap where
    // Date.UTC(zonedDate.getFullYear(), ...) incorrectly produces plain UTC midnight.
    const dateStr = formatInTimeZone(workDate, timezone, 'yyyy-MM-dd');
    const normalizedDate = fromZonedTime(`${dateStr}T00:00:00`, timezone);
    
    // Get the attendance record for this specific (companyId, employeeId, workDate).
    // The unique index { companyId, employeeId, workDate } guarantees at most one record.
    // Uses an O(1) index lookup instead of loading all company records into memory.
    const existingRecord = await storage.findAttendanceByWorkDate(employeeId, companyId, normalizedDate);
    const records: AttendanceRecord[] = existingRecord ? [existingRecord as unknown as AttendanceRecord] : [];
    
    // Compute summary from all records
    let earliestClockIn: Date | null = null;
    let latestClockOut: Date | null = null;
    let totalWorkedMinutes = 0;
    
    for (const record of records) {
      if (record.clockIn) {
        const clockIn = new Date(record.clockIn);
        if (!earliestClockIn || clockIn < earliestClockIn) {
          earliestClockIn = clockIn;
        }
      }
      if (record.clockOut) {
        const clockOut = new Date(record.clockOut);
        if (!latestClockOut || clockOut > latestClockOut) {
          latestClockOut = clockOut;
        }
      }
      // Calculate worked minutes for this record
      if (record.clockIn && record.clockOut) {
        const minutes = Math.round((new Date(record.clockOut).getTime() - new Date(record.clockIn).getTime()) / (1000 * 60));
        totalWorkedMinutes += minutes;
      }
    }
    
    // Compute status using finalization logic:
    // - If attendance record exists → Present / Half Day
    // - If approved leave exists → Leave
    // - Else → Absent
    const policyThresholds = {
      minHoursForPresent: companySettings?.minHoursForPresent ?? 6.0,
      minHoursForHalfDay: companySettings?.minHoursForHalfDay ?? 4.0,
    };
    let status = await this.computeStatus(
      companyId,
      employeeId,
      normalizedDate,
      records,
      policyThresholds
    );
    
    // Get source priority (biometric > manual > system)
    let sourcePriority = this.getSourcePriority(records);

    // When no AttendanceRecord exists, biometric employees may have punch data written
    // directly to attendance_days by unified-punch-ingestion (which never creates
    // AttendanceRecord entries). Preserve that data instead of resetting to 'system'/null.
    let effectiveClockIn = earliestClockIn;
    let effectiveClockOut = latestClockOut;
    let effectiveWorkMinutes = totalWorkedMinutes;
    let effectiveDeviceId: string | null = null;

    if (records.length === 0) {
      const existingDay = await getAttendanceView({
        op: 'findOne',
        filters: { companyId, employeeId, workDate: normalizedDate },
      }) as any;

      if (existingDay) {
        // Preserve source if existing day was written by biometric/manual pipeline
        if (existingDay.source && existingDay.source !== 'system') {
          sourcePriority = existingDay.source as 'biometric' | 'manual' | 'system';
        }

        // Preserve punch timestamps and work minutes from existing biometric AttendanceDay
        if (existingDay.clockIn) {
          effectiveClockIn = new Date(existingDay.clockIn);
        }
        if (existingDay.clockOut) {
          effectiveClockOut = new Date(existingDay.clockOut);
        }
        if (typeof existingDay.workMinutes === 'number') {
          effectiveWorkMinutes = existingDay.workMinutes;
        }
        if (existingDay.deviceId) {
          effectiveDeviceId = String(existingDay.deviceId);
        }

        // Recompute status from existing biometric punch data.
        // computeStatus returned 'absent' or null because records=[], but the employee
        // DID clock in biometrically — fix the status based on actual workMinutes.
        if (existingDay.source === 'biometric' && existingDay.clockIn && (status === 'absent' || status === null)) {
          const hoursWorked = effectiveWorkMinutes / 60;
          if (hoursWorked >= (policyThresholds.minHoursForPresent ?? 6.0)) {
            status = 'present';
          } else if (hoursWorked >= (policyThresholds.minHoursForHalfDay ?? 4.0)) {
            status = 'half_day';
          }
        }
      }
    }

    // Persist computed attendance via writer (convert status to schema enum where needed)
    const dateKey = getDateKey(normalizedDate, timezone);

    // When 24h rule is enabled and computeStatus returned null (no records, not on leave/holiday),
    // skip persisting — absent creation is delegated to the attendance-absence-engine.
    if (status === null) {
      return {
        companyId,
        employeeId,
        workDate: normalizedDate,
        status: 'skipped' as any,
        firstClockIn: null,
        lastClockOut: null,
        totalWorkedMinutes: 0,
        sourcePriority: 'system' as const,
        recordCount: 0,
      };
    }

    // Map service status to schema status (schema uses 'halfday' instead of 'half_day'; map 'holiday' to 'paid_leave')
    const schemaStatus = status === 'half_day' ? 'halfday' : (status === 'holiday' ? 'paid_leave' : status);

    const attendanceToPersist = {
      companyId,
      employeeId,
      workDate: normalizedDate,
      dateKey,
      state: effectiveClockOut ? 'OUT' : (effectiveClockIn ? 'IN' : 'NONE'),
      clockIn: effectiveClockIn,
      clockOut: effectiveClockOut,
      workMinutes: effectiveWorkMinutes,
      status: schemaStatus,
      source: sourcePriority,
      deviceId: effectiveDeviceId,
      flags: {},
      lastPunchAt: effectiveClockOut || effectiveClockIn || null,
      isLocked: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as any;

    const session = await mongoose.startSession();
    session.startTransaction();
    try {
      await persistComputedAttendance(attendanceToPersist as any, session);
      await session.commitTransaction();
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }

    // Return the summary DTO (keep original service-level status like 'half_day' or 'holiday')
    const summary: AttendanceDaySummary = {
      companyId,
      employeeId,
      workDate: normalizedDate,
      status,
      firstClockIn: effectiveClockIn,
      lastClockOut: effectiveClockOut,
      totalWorkedMinutes: effectiveWorkMinutes,
      sourcePriority,
      recordCount: records.length,
    };

    return summary;
  }
  
  /**
   * Recompute AttendanceDay for a date range
   * Useful for bulk operations or data migration
   */
  async recomputeAttendanceDays(
    companyId: string,
    employeeId: number,
    startDate: Date,
    endDate: Date
  ): Promise<AttendanceDaySummary[]> {
    // Build date list first
    const dateList: Date[] = [];
    const current = new Date(startDate);
    while (current <= endDate) {
      dateList.push(new Date(current));
      current.setDate(current.getDate() + 1);
    }

    // Process 5 days concurrently to avoid DB saturation
    const days: AttendanceDaySummary[] = [];
    const BATCH_SIZE = 5;
    for (let i = 0; i < dateList.length; i += BATCH_SIZE) {
      const chunk = dateList.slice(i, i + BATCH_SIZE);
      const results = await Promise.all(
        chunk.map(date => this.recomputeAttendanceDay(companyId, employeeId, date))
      );
      days.push(...results);
    }

    return days;
  }
}

export const attendanceDayService = new AttendanceDayService();

