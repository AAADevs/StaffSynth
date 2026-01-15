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

import { storage } from '../storage';
import { shiftPolicyService } from './shift-policy';
import type { Employee, Shift } from '@shared/schema';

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
  async buildSnapshot(options: PayrollSnapshotOptions): Promise<PayrollSnapshot> {
    const { employeeId, companyId, periodStart, periodEnd } = options;
    
    // Read attendanceDays for the period (NO live attendance reads)
    const attendanceDays = await storage.getAttendanceDays(
      companyId,
      employeeId,
      periodStart,
      periodEnd
    );
    
    // Get employee and shift for policy rules
    const employee = (await storage.getEmployee(employeeId, companyId)) ?? null;
    const shiftRaw = employee?.shiftId ? await storage.getShift(employee.shiftId) : null;
    const shift = shiftRaw
      ? {
          ...shiftRaw,
          description: shiftRaw.description ?? null,
        }
      : null;
    
    // Check if employee is exempt
    const isExempt = shiftPolicyService.isExemptEmployee(employee as any);
    
    // Calculate regular shift hours per day
    const regularShiftHours = shift
      ? this.calculateShiftHours({
          ...shift,
          clockInLateMargin: (shift as any).clockInLateMargin ?? null,
          clockOutEarlyMargin: (shift as any).clockOutEarlyMargin ?? null,
        } as any)
      : 8; // Default 8 hours
    
    // Initialize counters
    let totalWorkHours = 0;
    let totalOvertimeHours = 0;
    let absentDays = 0;
    let presentDays = 0;
    let leaveDays = 0;
    let holidayDays = 0;
    
    // Process each attendance day
    for (const day of attendanceDays as any[]) {
      const status = String((day as any).status || "").toLowerCase();
      // Count days by status
      if (status === 'absent') {
        absentDays++;
        // Auto-absent logic: workHours = 0 for absent days
        // No hours counted
        continue;
      } else if (status === 'paid_leave' || status === 'leave') {
        leaveDays++;
        // Leave days: no work hours, but counted as leave
        continue;
      } else if (status === 'holiday') {
        holidayDays++;
        // Holiday days: no work hours
        continue;
      } else if (status === 'present' || status === 'half_day' || status === 'halfday') {
        presentDays++;
      }
      
      // Calculate hours from totalWorkedMinutes
      const totalMinutes = (day as any).totalWorkedMinutes ?? (day as any).workMinutes ?? 0;
      const workedHours = totalMinutes / 60;
      
      // Apply overnight normalization
      // If firstClockIn and lastClockOut exist, check for overnight shift
      let normalizedHours = workedHours;
      const firstClockIn = (day as any).firstClockIn ?? (day as any).clockIn;
      const lastClockOut = (day as any).lastClockOut ?? (day as any).clockOut;
      if (firstClockIn && lastClockOut) {
        const overnightDetection = await shiftPolicyService.detectOvernightShift(
          new Date(firstClockIn),
          new Date(lastClockOut),
          companyId
        );
        
        // Use detected duration for overnight shifts
        if (overnightDetection.isOvernight) {
          normalizedHours = overnightDetection.durationHours;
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
          totalOvertimeHours += (normalizedHours - regularShiftHours);
        } else {
          // All hours are regular (within shift limit)
          totalWorkHours += normalizedHours;
        }
      }
    }
    
    // Calculate total days in period
    const totalDays = Math.ceil((periodEnd.getTime() - periodStart.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    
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
   * Calculate expected hours per day from shift
   * Handles overnight shifts (e.g., 22:00 to 06:00 = 8 hours)
   */
  private calculateShiftHours(shift: Shift): number {
    // Parse shift times (format: "HH:MM:SS" or "HH:MM")
    const [startHour, startMin] = shift.startTime.split(":").map(Number);
    const [endHour, endMin] = shift.endTime.split(":").map(Number);

    const startMinutes = startHour * 60 + startMin;
    let endMinutes = endHour * 60 + endMin;

    // Handle overnight shifts: if end time is before start time, add 24 hours
    if (endMinutes <= startMinutes) {
      endMinutes += 24 * 60; // Add 24 hours in minutes
    }

    const diffMinutes = endMinutes - startMinutes;
    const hours = diffMinutes / 60;

    return hours;
  }

  /**
   * Build snapshots for multiple employees
   * @param options Array of snapshot options
   * @returns Array of payroll snapshots
   */
  async buildSnapshots(options: PayrollSnapshotOptions[]): Promise<PayrollSnapshot[]> {
    const snapshots = await Promise.all(
      options.map(opt => this.buildSnapshot(opt))
    );
    return snapshots;
  }
}

export const payrollSnapshotBuilder = new PayrollSnapshotBuilder();

