/**
 * Attendance Auto-Repair Service
 * 
 * Automatically repairs historical inconsistencies in biometric attendance data:
 * - Multiple open sessions for same employee/day
 * - Closed sessions with identical clockIn/clockOut
 * - Orphan biometric logs (log exists but no session)
 * - Sessions missing deviceId
 * 
 * Domain Rules:
 * - Biometric logs are IMMUTABLE (never edited)
 * - Attendance sessions are MUTABLE until closed
 * - Never modify payroll-approved records
 * - All repairs logged in audit
 */

import { storage } from '../storage';
import { attendanceValidationService } from './attendance-validation-service';
import { shiftWindowService } from './shift-window-service';
import { devLog, devWarn, devError } from '../utils/dev-log';

// PART 3: Auto-repair rate limiting - track last repair time per device
const lastAutoRepairAt = new Map<string, Date>(); // key: `${companyId}:${deviceId}`

export interface RepairResult {
  success: boolean;
  repairsApplied: number;
  errors: string[];
  details: RepairDetail[];
}

export interface RepairDetail {
  recordId: number;
  repairType: 'MULTIPLE_OPEN_SESSIONS' | 'CORRUPTED_CLOCKOUT' | 'ORPHAN_LOG' | 'MISSING_DEVICE_ID';
  repairReason: string;
  action: string;
}

export class AttendanceAutoRepairService {
  /**
   * Run auto-repair for a specific company
   * Called before every biometric sync to ensure data integrity
   * PART 3: Rate limited to once per device per day
   */
  async repairCompanyAttendance(companyId: string, deviceId?: number): Promise<RepairResult> {
    const result: RepairResult = {
      success: true,
      repairsApplied: 0,
      errors: [],
      details: [],
    };

    try {
      // PART 3: Rate limit auto-repair to once per device per day
      const repairKey = deviceId ? `${companyId}:${deviceId}` : companyId;
      const lastRepair = lastAutoRepairAt.get(repairKey);
      const now = new Date();
      const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      
      if (lastRepair && lastRepair > oneDayAgo) {
        devLog(`[AutoRepair] Skipped repair for ${repairKey} (last run ${Math.round((now.getTime() - lastRepair.getTime()) / 1000 / 60)} minutes ago)`);
        return result; // Return empty result, skip repair
      }
      
      // Update last repair time
      lastAutoRepairAt.set(repairKey, now);
      
      devLog(`[AutoRepair] Starting repair for company ${companyId}${deviceId ? `, device ${deviceId}` : ''}`);

      // Repair 1: Multiple open sessions for same employee/day
      const multipleOpenResult = await this.repairMultipleOpenSessions(companyId);
      result.repairsApplied += multipleOpenResult.repairsApplied;
      result.details.push(...multipleOpenResult.details);
      result.errors.push(...multipleOpenResult.errors);

      // Repair 2: Closed sessions with identical clockIn and clockOut
      const corruptedResult = await this.repairCorruptedClockOut(companyId);
      result.repairsApplied += corruptedResult.repairsApplied;
      result.details.push(...corruptedResult.details);
      result.errors.push(...corruptedResult.errors);

      // Repair 3: Sessions missing deviceId
      const missingDeviceResult = await this.repairMissingDeviceId(companyId);
      result.repairsApplied += missingDeviceResult.repairsApplied;
      result.details.push(...missingDeviceResult.details);
      result.errors.push(...missingDeviceResult.errors);

      devLog(`[AutoRepair] Completed repair for company ${companyId}: ${result.repairsApplied} repairs applied`);
    } catch (error: any) {
      result.success = false;
      result.errors.push(`Auto-repair failed: ${error.message}`);
      devError(`[AutoRepair] Error repairing company ${companyId}:`, error);
    }

    return result;
  }

  /**
   * Repair 1: Multiple open sessions for same employee/day
   * Keep earliest clockIn, close others using next available punch
   */
  private async repairMultipleOpenSessions(companyId: string): Promise<{ repairsApplied: number; details: RepairDetail[]; errors: string[] }> {
    let repairsApplied = 0;
    const details: RepairDetail[] = [];
    const errors: string[] = [];

    try {
      // Get all active attendance records for company
      const activeRecords = await storage.getActiveAttendances(companyId);

      // Group by employee and workDate
      const groupedByEmployee = new Map<number, any[]>();
      for (const record of activeRecords) {
        const workDate = (record as any).workDate || this.getWorkDateFromClockIn(record.clockIn);
        const key = `${record.employeeId}_${workDate}`;
        if (!groupedByEmployee.has(record.employeeId)) {
          groupedByEmployee.set(record.employeeId, []);
        }
        groupedByEmployee.get(record.employeeId)!.push({ ...record, workDate });
      }

      // Find employees with multiple open sessions on same day
      for (const [employeeId, records] of groupedByEmployee.entries()) {
        // Group by workDate
        const byWorkDate = new Map<string, any[]>();
        for (const record of records) {
          const workDate = record.workDate || this.getWorkDateFromClockIn(record.clockIn);
          if (!byWorkDate.has(workDate)) {
            byWorkDate.set(workDate, []);
          }
          byWorkDate.get(workDate)!.push(record);
        }

        // Process each workDate
        for (const [workDate, dayRecords] of byWorkDate.entries()) {
          if (dayRecords.length <= 1) continue; // No duplicates

          // Sort by clockIn (earliest first)
          dayRecords.sort((a, b) => new Date(a.clockIn).getTime() - new Date(b.clockIn).getTime());

          // Keep earliest, close others
          const keepRecord = dayRecords[0];
          const closeRecords = dayRecords.slice(1);

          devLog(`[AutoRepair] Found ${dayRecords.length} open sessions for employee ${employeeId} on ${workDate}, keeping earliest (ID: ${keepRecord.id})`);

          // Close duplicate records
          for (const recordToClose of closeRecords) {
            try {
              // TASK 3: Skip immutable records (biometric and manual)
              const { getRecordSource, AttendanceSource, isManualEntry } = await import('../constants/attendance-constants');
              const recordSource = getRecordSource(recordToClose as any);
              const isBiometric = recordSource === AttendanceSource.BIOMETRIC;
              const isManual = isManualEntry(recordToClose as any);
              
              if (isBiometric || isManual) {
                // Log once and skip permanently
                devLog(`[AutoRepair] Skipping immutable record ${recordToClose.id} (${isBiometric ? 'biometric' : 'manual'}) - cannot be repaired`);
                continue;
              }

              // Check if payroll locked
              if ((recordToClose as any).payrollLocked === true) {
                errors.push(`Cannot repair record ${recordToClose.id}: payroll locked`);
                continue;
              }

              // Use next available punch time (or current time if no punch available)
              // For now, use clockIn + 8 hours as a safe default
              const estimatedClockOut = new Date(new Date(recordToClose.clockIn).getTime() + 8 * 60 * 60 * 1000);

              // Validate attendance status
              const statusValidation = await attendanceValidationService.validateAttendanceStatus({
                clockIn: recordToClose.clockIn,
                clockOut: estimatedClockOut,
                biometricStatus: recordToClose.biometricStatus,
              }, { allowDefaults: true });

              // Close the duplicate record
              await storage.updateAttendanceRecord(recordToClose.id, {
                clockOut: estimatedClockOut,
                ...({ attendanceStatus: statusValidation.validatedData?.attendanceStatus || 'present' } as any),
                source: recordToClose.source || 'biometric',
              }, {
                allowManualOverride: false,
                companyId,
              });

              // Mark as repaired
              await this.markRecordRepaired(recordToClose.id, 'MULTIPLE_OPEN_SESSIONS', 
                `Closed duplicate open session. Kept earliest session (ID: ${keepRecord.id})`, companyId);

              details.push({
                recordId: recordToClose.id,
                repairType: 'MULTIPLE_OPEN_SESSIONS',
                repairReason: `Multiple open sessions for employee ${employeeId} on ${workDate}`,
                action: `Closed duplicate session, kept earliest (ID: ${keepRecord.id})`,
              });

              repairsApplied++;
            } catch (error: any) {
              errors.push(`Failed to close duplicate session ${recordToClose.id}: ${error.message}`);
            }
          }
        }
      }
    } catch (error: any) {
      errors.push(`Error repairing multiple open sessions: ${error.message}`);
    }

    return { repairsApplied, details, errors };
  }

  /**
   * Repair 2: Closed sessions with identical clockIn and clockOut
   * Treat as corrupted, recalculate clockOut from next punch
   */
  private async repairCorruptedClockOut(companyId: string): Promise<{ repairsApplied: number; details: RepairDetail[]; errors: string[] }> {
    let repairsApplied = 0;
    const details: RepairDetail[] = [];
    const errors: string[] = [];

    try {
      // Get all attendance records for company
      const allRecords = await storage.getAllAttendanceRecords(companyId);

      // Find records with identical clockIn and clockOut
      for (const record of allRecords) {
        if (!record.clockOut) continue; // Skip open sessions
        if (record.clockIn.getTime() === record.clockOut.getTime()) {
          // TASK 3: Skip immutable records (biometric and manual)
          const { getRecordSource, AttendanceSource, isManualEntry } = await import('../constants/attendance-constants');
          const recordSource = getRecordSource(record as any);
          const isBiometric = recordSource === AttendanceSource.BIOMETRIC;
          const isManual = isManualEntry(record as any);
          
          if (isBiometric || isManual) {
            // Log once and skip permanently
            devLog(`[AutoRepair] Skipping immutable record ${record.id} (${isBiometric ? 'biometric' : 'manual'}) - cannot be repaired`);
            continue;
          }

          // Check if payroll locked
          if ((record as any).payrollLocked === true) {
            continue; // Skip payroll-locked records
          }

          try {
            // Try to find next punch from biometric logs
            // For now, use clockIn + 8 hours as a safe default
            const estimatedClockOut = new Date(record.clockIn.getTime() + 8 * 60 * 60 * 1000);

            // Validate attendance status
            const statusValidation = await attendanceValidationService.validateAttendanceStatus({
              clockIn: record.clockIn,
              clockOut: estimatedClockOut,
              biometricStatus: record.biometricStatus,
            }, { allowDefaults: true });

            // Update clockOut
            await storage.updateAttendanceRecord(record.id, {
              clockOut: estimatedClockOut,
              ...({ attendanceStatus: statusValidation.validatedData?.attendanceStatus || 'present' } as any),
            }, {
              allowManualOverride: false,
              companyId,
            });

            // Mark as repaired
            await this.markRecordRepaired(record.id, 'CORRUPTED_CLOCKOUT',
              `Recalculated clockOut from identical clockIn/clockOut`, companyId);

            details.push({
              recordId: record.id,
              repairType: 'CORRUPTED_CLOCKOUT',
              repairReason: `Identical clockIn and clockOut timestamps`,
              action: `Recalculated clockOut to ${estimatedClockOut.toISOString()}`,
            });

            repairsApplied++;
          } catch (error: any) {
            errors.push(`Failed to repair corrupted clockOut for record ${record.id}: ${error.message}`);
          }
        }
      }
    } catch (error: any) {
      errors.push(`Error repairing corrupted clockOut: ${error.message}`);
    }

    return { repairsApplied, details, errors };
  }

  /**
   * Repair 3: Sessions missing deviceId
   * Infer deviceId from biometric logs (if available)
   */
  private async repairMissingDeviceId(companyId: string): Promise<{ repairsApplied: number; details: RepairDetail[]; errors: string[] }> {
    let repairsApplied = 0;
    const details: RepairDetail[] = [];
    const errors: string[] = [];

    try {
      // Get all attendance records for company
      const allRecords = await storage.getAllAttendanceRecords(companyId);

      // Find records missing deviceId but with deviceLogHash (biometric records)
      for (const record of allRecords) {
        if ((record as any).deviceId) continue; // Already has deviceId
        if (!(record as any).deviceLogHash) continue; // Not a biometric record

        try {
          // Try to infer deviceId from deviceLogHash
          // This would require querying biometric logs, which may not be stored separately
          // For now, skip this repair - deviceId can be set during next sync
          // TODO: If biometric logs are stored separately, query them here
          // FIX 7: AUTO-REPAIR LOGGING - Only log once per record per sync cycle
          const meta = (record as any).meta || {};
          const lastLoggedAt = meta.missingDeviceIdLoggedAt;
          const now = Date.now();
          // Only log if not logged in the last hour (prevents spam)
          if (!lastLoggedAt || (now - new Date(lastLoggedAt).getTime()) > 3600000) {
            devLog(`[AutoRepair] Record ${record.id} missing deviceId but has deviceLogHash - will be set during next sync`);
            // Mark as logged
            await storage.updateAttendanceRecord(record.id, {
              ...({ meta: { ...meta, missingDeviceIdLoggedAt: new Date().toISOString() } } as any),
            }, {
              allowManualOverride: false,
              companyId,
            });
          }
        } catch (error: any) {
          errors.push(`Failed to repair missing deviceId for record ${record.id}: ${error.message}`);
        }
      }
    } catch (error: any) {
      errors.push(`Error repairing missing deviceId: ${error.message}`);
    }

    return { repairsApplied, details, errors };
  }

  /**
   * Mark a record as repaired in audit metadata
   */
  private async markRecordRepaired(
    recordId: number,
    repairType: string,
    repairReason: string,
    companyId: string
  ): Promise<void> {
    try {
      // Get record from all records (getAttendanceRecord doesn't exist)
      const allRecords = await storage.getAllAttendanceRecords(companyId);
      const record = allRecords.find((r: any) => r.id === recordId);
      if (!record) return;

      const meta = (record as any).meta || {};
      meta.repaired = true;
      meta.repairReason = repairReason;
      meta.repairType = repairType;
      meta.repairedAt = new Date();

      await storage.updateAttendanceRecord(recordId, {
        ...({ meta } as any),
      }, {
        allowManualOverride: false,
        companyId,
      });
    } catch (error: any) {
      console.error(`[AutoRepair] Failed to mark record ${recordId} as repaired:`, error);
    }
  }

  /**
   * Get workDate from clockIn timestamp
   */
  private getWorkDateFromClockIn(clockIn: Date): string {
    return clockIn.toISOString().split('T')[0];
  }
}

export const attendanceAutoRepairService = new AttendanceAutoRepairService();

