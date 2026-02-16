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
   * - Otherwise: absent
   */
  private async computeStatus(
    companyId: string,
    employeeId: number,
    workDate: Date,
    records: AttendanceRecord[]
  ): Promise<'present' | 'absent' | 'half_day' | 'paid_leave' | 'holiday'> {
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
    
    // If no records, absent
    if (records.length === 0) {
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
    
    // Determine status based on hours worked
    const hoursWorked = totalMinutes / 60;
    
    // Half day threshold: typically 4.5-5.5 hours, using 4.5 hours as threshold
    if (hoursWorked >= 4.5 && hoursWorked < 5.5) {
      return 'half_day';
    }
    
    // Full day: >= 5.5 hours
    if (hoursWorked >= 5.5) {
      return 'present';
    }
    
    // Less than 4.5 hours: still present (partial attendance)
    return 'present';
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
    const { toZonedTime } = await import('date-fns-tz');
    
    // Normalize workDate to start of day in company timezone, then convert to UTC
    const zonedDate = toZonedTime(workDate, timezone);
    const normalizedDate = new Date(Date.UTC(
      zonedDate.getFullYear(),
      zonedDate.getMonth(),
      zonedDate.getDate(),
      0, 0, 0, 0
    ));
    
    // Get ALL attendance records for this (companyId, employeeId, workDate)
    // Multiple records may exist (e.g., multiple clock-ins/outs, overrides)
    const allRecordsForDate = await storage.getAllAttendanceRecords(companyId);
    const records = allRecordsForDate.filter((r: any) => {
      if (r.employeeId !== employeeId) return false;
      const recordWorkDate = (r as any).workDate;
      if (!recordWorkDate) return false;
      const recordWorkDateObj = new Date(recordWorkDate);
      // Compare normalized dates
      return recordWorkDateObj.getTime() === normalizedDate.getTime();
    });
    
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
    const status = await this.computeStatus(
      companyId,
      employeeId,
      normalizedDate,
      records as unknown as AttendanceRecord[]
    );
    
    // Get source priority (biometric > manual > system)
    const sourcePriority = this.getSourcePriority(records as unknown as AttendanceRecord[]);
    
    // Persist computed attendance via writer (convert status to schema enum where needed)
    const dateKey = getDateKey(normalizedDate);

    // Map service status to schema status (schema uses 'halfday' instead of 'half_day'; map 'holiday' to 'paid_leave')
    const schemaStatus = status === 'half_day' ? 'halfday' : (status === 'holiday' ? 'paid_leave' : status);

    const attendanceToPersist = {
      companyId,
      employeeId,
      workDate: normalizedDate,
      dateKey,
      state: latestClockOut ? 'OUT' : (earliestClockIn ? 'IN' : 'NONE'),
      clockIn: earliestClockIn,
      clockOut: latestClockOut,
      workMinutes: totalWorkedMinutes,
      status: schemaStatus,
      source: sourcePriority,
      deviceId: null,
      flags: {},
      lastPunchAt: latestClockOut || earliestClockIn || null,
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
      firstClockIn: earliestClockIn,
      lastClockOut: latestClockOut,
      totalWorkedMinutes,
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
    const days: AttendanceDaySummary[] = [];
    const currentDate = new Date(startDate);
    
    while (currentDate <= endDate) {
      const day = await this.recomputeAttendanceDay(companyId, employeeId, new Date(currentDate));
      days.push(day);
      currentDate.setDate(currentDate.getDate() + 1);
    }
    
    return days;
  }
}

export const attendanceDayService = new AttendanceDayService();

