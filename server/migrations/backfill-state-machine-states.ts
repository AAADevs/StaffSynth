/**
 * Migration script to backfill stateMachineState for existing attendance records
 * 
 * Run this script once after deploying the state machine feature to migrate existing records.
 * 
 * Usage (from server directory):
 *   npx ts-node migrations/backfill-state-machine-states.ts
 */

import { mongoose } from "../db";
import { storage } from "../storage";
import { attendanceStateMachineService, AttendanceState, TransitionReason } from "../services/attendance-state-machine-service";

async function backfillStateMachineStates() {
  console.log("[Migration] Starting state machine state backfill...");

  try {
    // Get all attendance records
    const allRecords = await storage.getAllAttendanceRecords();
    console.log(`[Migration] Found ${allRecords.length} attendance records to process`);

    let processed = 0;
    let errors = 0;

    for (const record of allRecords) {
      try {
        // Skip if already has state
        if ((record as any).stateMachineState && (record as any).stateMachineState !== "NO_RECORD") {
          console.log(`[Migration] Record ${record.id} already has state: ${(record as any).stateMachineState}, skipping`);
          continue;
        }

        // Determine appropriate state based on record data
        const state = await attendanceStateMachineService.determineState(record);

        // Update record with state
        await storage.updateAttendanceRecord(record.id, {
          stateMachineState: state as any,
        } as any);

        // Create initial audit entry for migrated record
        await attendanceStateMachineService.transitionState(
          record.id,
          state,
          TransitionReason.SYSTEM_INIT,
          { id: "system", role: "system" },
          { migration: true, originalStatus: (record as any).attendanceStatus }
        );

        processed++;
        if (processed % 100 === 0) {
          console.log(`[Migration] Processed ${processed} records...`);
        }
      } catch (error: any) {
        console.error(`[Migration] Error processing record ${record.id}:`, error.message);
        errors++;
      }
    }

    console.log(`[Migration] Completed! Processed: ${processed}, Errors: ${errors}`);
  } catch (error: any) {
    console.error("[Migration] Fatal error:", error);
    throw error;
  }
}

// Run migration if called directly
if (require.main === module) {
  backfillStateMachineStates()
    .then(() => {
      console.log("[Migration] Migration completed successfully");
      process.exit(0);
    })
    .catch((error) => {
      console.error("[Migration] Migration failed:", error);
      process.exit(1);
    });
}

export { backfillStateMachineStates };

