import { storage } from '../storage';
import { attendanceValidationService } from './attendance-validation-service';

export interface AutoCloseResult {
  checked: number;
  closed: number;
  errors: string[];
}

/**
 * Service to automatically close attendance sessions that exceed maximum duration
 */
class AutoCloseService {
  /**
   * Check and close sessions that exceed maximum shift duration
   * @param companyId Optional company ID to limit check to specific company
   */
  async checkAndCloseExceededSessions(companyId?: string): Promise<AutoCloseResult> {
    const result: AutoCloseResult = {
      checked: 0,
      closed: 0,
      errors: [],
    };

    try {
      // Get all open sessions (clockOut is null)
      const allRecords = await storage.getAllAttendanceRecords(companyId);
      const openSessions = allRecords.filter((rec: any) => !rec.clockOut);

      result.checked = openSessions.length;

      for (const session of openSessions) {
        try {
          // CRITICAL: Never auto-close manual entries - they have highest priority
          const { isManualEntry } = await import('../constants/attendance-constants');
          if (isManualEntry(session as any)) {
            console.log(`[AutoClose] Skipping manual entry ${session.id} - manual entries cannot be auto-closed`);
            continue; // Skip manual entries - they must be closed manually
          }
          
          const employee = await storage.getEmployee(session.employeeId);
          if (!employee) {
            result.errors.push(`Session ${session.id}: Employee not found`);
            continue;
          }

          const sessionCompanyId = employee.companyId || companyId || '';
          if (!sessionCompanyId) {
            result.errors.push(`Session ${session.id}: Company ID not found`);
            continue;
          }

          // Get max duration from company settings
          const companySettings = await storage.getCompanySettings(sessionCompanyId);
          let maxDurationHours = companySettings?.maxShiftDurationHours || 16;

          // Check if employee has a shift with custom max duration
          if (employee.shiftId) {
            const shift = await storage.getShift(employee.shiftId);
            if (shift && (shift as any).maxDurationHours) {
              maxDurationHours = (shift as any).maxDurationHours;
            }
          }

          // Calculate hours since clock-in
          const clockInDate = new Date(session.clockIn);
          const now = new Date();
          const hoursSinceClockIn = (now.getTime() - clockInDate.getTime()) / (1000 * 60 * 60);

          // If exceeds max duration, auto-close
          if (hoursSinceClockIn > maxDurationHours) {
            // TODO: Attendance mutation temporarily disabled for stabilization
            // Set clockOut = clockIn + maxDuration
            const maxDurationMs = maxDurationHours * 60 * 60 * 1000;
            const autoClockOut = new Date(clockInDate.getTime() + maxDurationMs);

            // Calculate hours worked for status determination
            const hoursWorked = maxDurationHours;

            // Determine attendance status based on hours worked
            let attendanceStatus = 'present';
            if (hoursWorked >= 4.5 && hoursWorked <= 5.5) {
              attendanceStatus = 'half_day';
            }

            // Update notes
            const existingNotes = session.notes || '';
            const autoCloseNote = `Auto-closed: Shift exceeded maximum duration of ${maxDurationHours} hours (system-adjusted)`;
            const updatedNotes = existingNotes
              ? `${existingNotes}\n${autoCloseNote}`
              : autoCloseNote;

            // TODO: Attendance mutation temporarily disabled for stabilization
            // DISABLED: Update the record - ensure source is set to system
            const { AttendanceSource } = await import('../constants/attendance-constants');
            // TENANT-SAFE: Extract companyId from session
            const sessionCompanyId = (session as any).companyId;
            if (!sessionCompanyId) {
              throw new Error(`Session ${session.id} missing companyId (tenant safety violation)`);
            }
            
            // TODO: Attendance mutation temporarily disabled for stabilization
            // DISABLED: Would have updated attendance record
            // const updated = await storage.updateAttendanceRecord(session.id, {
            //   clockOut: autoClockOut,
            //   attendanceStatus: attendanceStatus,
            //   notes: updatedNotes,
            //   source: AttendanceSource.SYSTEM, // Mark as system-generated
            // } as any, {
            //   allowManualOverride: false, // Never allow system to override manual
            //   companyId: sessionCompanyId, // TENANT-SAFE: Always provide companyId
            // });

            // TODO: Attendance mutation temporarily disabled for stabilization
            // DISABLED: Transition to AUTO_CLOSED state
            // const { attendanceStateMachineService, AttendanceState, TransitionReason } = await import('./attendance-state-machine-service');
            // await attendanceStateMachineService.transitionState(
            //   session.id,
            //   AttendanceState.AUTO_CLOSED,
            //   TransitionReason.AUTO_CLOSE,
            //   { id: "system", role: "system" },
            //   { maxDurationHours, actualDuration: hoursWorked },
            //   sessionCompanyId // TENANT-SAFE: Always provide companyId
            // );

            // TODO: Attendance mutation temporarily disabled for stabilization
            // DISABLED: Emit event for real-time sync
            // const { attendanceEventsService } = await import('./attendance-events-service');
            // attendanceEventsService.emitUpdated(session.id, sessionCompanyId);

            // Log what would have been done
            console.log(
              `[AutoClose] [STABILIZATION] Would have closed session ${session.id} for employee ${employee.id} (exceeded ${maxDurationHours}h, worked ${hoursWorked.toFixed(2)}h), but attendance mutations are disabled`
            );
            console.log(
              `[AutoClose] [STABILIZATION] Would have set clockOut=${autoClockOut.toISOString()}, attendanceStatus=${attendanceStatus}, notes="${updatedNotes}"`
            );
            // Note: result.closed is intentionally not incremented as we're no longer closing sessions
          }
        } catch (error: any) {
          const errorMsg = `Session ${session.id}: ${error?.message || String(error)}`;
          result.errors.push(errorMsg);
          console.error(`[AutoClose] Error processing session ${session.id}:`, error);
        }
      }
    } catch (error: any) {
      result.errors.push(`Failed to check sessions: ${error?.message || String(error)}`);
      console.error('[AutoClose] Fatal error:', error);
    }

    return result;
  }
}

export const autoCloseService = new AutoCloseService();

