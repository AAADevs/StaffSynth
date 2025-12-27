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
    const isOnLeave = await storage.isEmployeeOnLeave(employeeId, workDate);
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
   * Recompute and upsert AttendanceDay for a specific (companyId, employeeId, workDate)
   * This is idempotent - can be called multiple times safely
   */
  async recomputeAttendanceDay(
    companyId: string,
    employeeId: number,
    workDate: Date
  ): Promise<AttendanceDaySummary> {
    // Normalize workDate to start of day
    const normalizedDate = new Date(workDate);
    normalizedDate.setHours(0, 0, 0, 0);
    
    // Get attendance record for this (companyId, employeeId, workDate)
    // Note: Due to unique index, only one record can exist per workDate
    const record = await storage.findAttendanceByWorkDate(employeeId, companyId, normalizedDate);
    
    // Compute summary from the record (if it exists)
    const earliestClockIn = record?.clockIn ? new Date(record.clockIn) : null;
    const latestClockOut = record?.clockOut ? new Date(record.clockOut) : null;
    
    // Calculate total worked minutes
    let totalWorkedMinutes = 0;
    if (record?.clockIn && record?.clockOut) {
      totalWorkedMinutes = Math.round((new Date(record.clockOut).getTime() - new Date(record.clockIn).getTime()) / (1000 * 60));
    }
    
    const allRecords = record ? [record] : [];
    
    // Compute status
    const status = await this.computeStatus(companyId, employeeId, normalizedDate, allRecords);
    
    // Get source priority
    const sourcePriority = this.getSourcePriority(allRecords);
    
    // Upsert AttendanceDay
    const attendanceDay = await storage.upsertAttendanceDay({
      companyId,
      employeeId,
      workDate: normalizedDate,
      status,
      firstClockIn: earliestClockIn,
      lastClockOut: latestClockOut,
      totalWorkedMinutes,
      sourcePriority,
      recordCount: allRecords.length,
    });
    
    return attendanceDay;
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

