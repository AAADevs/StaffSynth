/**
 * Auto-Absent Detection Service
 * Detects when employees should be marked as absent due to late arrival
 * 
 * Rules:
 * - If employee arrives ≥ 4 hours late: attendance status = ABSENT, workHours = 0
 * - Exception: Exempt employees are never auto-absent
 * - Does NOT modify biometric logs
 */

import { storage } from '../storage';
import { shiftPolicyService } from './shift-policy';
import type { Employee, Shift, AttendanceRecord } from '@shared/schema';

export interface AutoAbsentDetectionResult {
  shouldMarkAbsent: boolean; // Whether to mark as absent
  reason: string; // Reason for absent status
  hoursLate: number; // Hours late (if applicable)
}

class AutoAbsentDetectionService {
  /**
   * Detect if employee should be marked as absent due to late arrival
   * @param clockIn Clock-in timestamp
   * @param employee Employee record
   * @param shift Shift record (optional)
   * @param companyId Company ID
   * @returns Detection result
   */
  async detectAutoAbsent(
    clockIn: Date,
    employee: Employee | null,
    shift: Shift | null,
    companyId: string
  ): Promise<AutoAbsentDetectionResult> {
    // Exempt employees are never auto-absent
    if (shiftPolicyService.isExemptEmployee(employee)) {
      return {
        shouldMarkAbsent: false,
        reason: 'Employee is exempt from auto-absent detection',
        hoursLate: 0,
      };
    }

    // Get shift policy rules to determine fixed start time
    const rules = await shiftPolicyService.getShiftPolicyRules(
      employee,
      shift,
      companyId,
      clockIn
    );

    // If no fixed start time, cannot determine lateness
    if (!rules.fixedStartTime) {
      return {
        shouldMarkAbsent: false,
        reason: 'No fixed shift start time available',
        hoursLate: 0,
      };
    }

    // Calculate hours late
    const diffMs = clockIn.getTime() - rules.fixedStartTime.getTime();
    const hoursLate = diffMs / (1000 * 60 * 60);

    // If employee arrives ≥ 4 hours late, mark as absent
    if (hoursLate >= 4) {
      return {
        shouldMarkAbsent: true,
        reason: `Employee arrived ${hoursLate.toFixed(2)} hours late (≥4 hours threshold)`,
        hoursLate: Math.round(hoursLate * 100) / 100, // Round to 2 decimal places
      };
    }

    return {
      shouldMarkAbsent: false,
      reason: `Employee arrived ${hoursLate.toFixed(2)} hours late (below 4 hours threshold)`,
      hoursLate: Math.round(hoursLate * 100) / 100,
    };
  }

  /**
   * Check if an existing attendance record should be marked as absent
   * @param record Attendance record
   * @param employee Employee record
   * @param shift Shift record (optional)
   * @param companyId Company ID
   * @returns Detection result
   */
  async checkExistingRecord(
    record: AttendanceRecord,
    employee: Employee | null,
    shift: Shift | null,
    companyId: string
  ): Promise<AutoAbsentDetectionResult> {
    // Only check records that are not already marked as absent or paid_leave
    if ((record as any).attendanceStatus === 'absent' || (record as any).attendanceStatus === 'paid_leave') {
      return {
        shouldMarkAbsent: false,
        reason: 'Record already has final status',
        hoursLate: 0,
      };
    }

    // Use clock-in time for detection
    const clockIn = new Date(record.clockIn);
    return this.detectAutoAbsent(clockIn, employee, shift, companyId);
  }
}

export const autoAbsentDetectionService = new AutoAbsentDetectionService();

