import { storage } from "../storage";
import type { AttendanceRecord } from "@shared/schema";

/**
 * Attendance State Machine States
 * Industry-standard states for attendance tracking
 */
export enum AttendanceState {
  NO_RECORD = "NO_RECORD",
  PRESENT = "PRESENT",
  ABSENT = "ABSENT",
  INCOMPLETE = "INCOMPLETE",
  AUTO_CLOSED = "AUTO_CLOSED",
  ADJUSTED = "ADJUSTED",
  LEAVE = "LEAVE",
  HOLIDAY_DAYOFF = "HOLIDAY_DAYOFF",
}

/**
 * Transition reasons for audit logging
 */
export enum TransitionReason {
  CLOCK_IN = "clock_in",
  CLOCK_OUT = "clock_out",
  AUTO_ABSENT = "auto_absent",
  MANUAL_EDIT = "manual_edit",
  AUTO_CLOSE = "auto_close",
  LEAVE_APPROVED = "leave_approved",
  POLICY_SKIP = "policy_skip",
  SYSTEM_INIT = "system_init",
}

/**
 * State transition validation result
 */
export interface TransitionValidation {
  allowed: boolean;
  warning?: string;
}

/**
 * State transition record
 */
export interface StateTransition {
  id: number;
  attendanceRecordId: number;
  fromState: AttendanceState | null;
  toState: AttendanceState;
  transitionReason: TransitionReason;
  triggeredBy: string;
  triggeredByRole?: string;
  recordSnapshotBefore: any;
  recordSnapshotAfter: any;
  metadata?: any;
  createdAt: Date;
}

/**
 * Valid state transitions map
 * Key: from state, Value: array of valid to states
 */
const VALID_TRANSITIONS: Record<AttendanceState, AttendanceState[]> = {
  [AttendanceState.NO_RECORD]: [
    AttendanceState.PRESENT,
    AttendanceState.INCOMPLETE,
    AttendanceState.ABSENT,
    AttendanceState.LEAVE,
    AttendanceState.HOLIDAY_DAYOFF,
  ],
  [AttendanceState.INCOMPLETE]: [
    AttendanceState.PRESENT,
    AttendanceState.AUTO_CLOSED,
    AttendanceState.ADJUSTED,
  ],
  [AttendanceState.PRESENT]: [
    AttendanceState.ADJUSTED,
  ],
  [AttendanceState.ABSENT]: [
    AttendanceState.ADJUSTED,
    AttendanceState.LEAVE,
  ],
  [AttendanceState.AUTO_CLOSED]: [
    AttendanceState.ADJUSTED,
  ],
  [AttendanceState.ADJUSTED]: [
    // Adjusted can transition to any state (admin override)
    AttendanceState.PRESENT,
    AttendanceState.ABSENT,
    AttendanceState.INCOMPLETE,
    AttendanceState.AUTO_CLOSED,
    AttendanceState.LEAVE,
    AttendanceState.HOLIDAY_DAYOFF,
  ],
  [AttendanceState.LEAVE]: [
    AttendanceState.ADJUSTED,
  ],
  [AttendanceState.HOLIDAY_DAYOFF]: [
    AttendanceState.ADJUSTED,
  ],
};

/**
 * Attendance State Machine Service
 * Manages state transitions and audit logging
 */
export class AttendanceStateMachineService {
  /**
   * Determine the appropriate state for a record based on its data
   */
  async determineState(record: Partial<AttendanceRecord>): Promise<AttendanceState> {
    // Check if record has adjustment metadata
    if (record.notes && (
      record.notes.includes("Adjusted") ||
      record.notes.includes("Manual edit") ||
      record.notes.includes("System-adjusted")
    )) {
      // Check if it's auto-closed
      if (record.notes.includes("Auto-closed") || record.notes.includes("max duration")) {
        return AttendanceState.AUTO_CLOSED;
      }
      // Otherwise it's adjusted
      return AttendanceState.ADJUSTED;
    }

    // Check for leave (this should be checked via leave service, but we can infer from attendanceStatus)
    if ((record as any).attendanceStatus === "paid_leave") {
      return AttendanceState.LEAVE;
    }

    // Check for holiday/day-off (should be checked via policy, but we can infer)
    // This is typically determined before record creation, so if we're here, it's likely not a day-off

    // Check clock-in and clock-out
    // NOTE: 'absent' status is no longer persisted (absence is derived at query-time)
    // This check is kept for backward compatibility with existing data only
    if (record.clockIn && record.clockOut) {
      // Has both clock-in and clock-out
      return AttendanceState.PRESENT;
    } else if (record.clockIn && !record.clockOut) {
      // Has clock-in but no clock-out
      return AttendanceState.INCOMPLETE;
    } else if (!record.clockIn) {
      // No clock-in - should be NO_RECORD (absence is derived, not persisted)
      // Legacy check for backward compatibility only
      if ((record as any).attendanceStatus === "absent") {
        return AttendanceState.ABSENT; // Legacy state - should not occur in new records
      }
      return AttendanceState.NO_RECORD;
    }

    // Default fallback
    return AttendanceState.NO_RECORD;
  }

  /**
   * Validate if a state transition is allowed
   * Returns validation result with optional warning
   */
  canTransition(
    from: AttendanceState | null,
    to: AttendanceState
  ): TransitionValidation {
    // If no from state (initial state), allow any transition
    if (from === null) {
      return { allowed: true };
    }

    // Check if transition is in valid transitions list
    const validToStates = VALID_TRANSITIONS[from] || [];
    const isAllowed = validToStates.includes(to);

    if (!isAllowed) {
      // Allow but warn (validate_warn approach)
      return {
        allowed: true,
        warning: `Invalid transition from ${from} to ${to}. This transition is not in the standard state machine flow.`,
      };
    }

    return { allowed: true };
  }

  /**
   * Execute a state transition with full audit logging
   * TENANT-SAFE: Requires companyId for tenant isolation
   */
  async transitionState(
    recordId: number,
    toState: AttendanceState,
    reason: TransitionReason,
    triggeredBy: { id: string; role?: string },
    metadata?: any,
    companyId?: string // TENANT-SAFE: Optional companyId for tenant isolation
  ): Promise<StateTransition> {
    // TENANT-SAFE: Get record with companyId filter if available
    // First, get the record to extract companyId if not provided
    let record: any;
    let recordCompanyId = companyId;
    
    if (recordCompanyId) {
      // TENANT-SAFE: Use companyId filter for efficient query
      const allRecords = await storage.getAllAttendanceRecords(recordCompanyId);
      record = (allRecords as any[]).find((r: any) => r.id === recordId);
    } else {
      // LEGACY: Fallback to global search (less efficient, for backward compatibility)
      // TODO: Remove this fallback once all callers provide companyId
      const allRecords = await storage.getAllAttendanceRecords();
      record = (allRecords as any[]).find((r: any) => r.id === recordId);
      recordCompanyId = record?.companyId;
    }
    
    if (!record) {
      throw new Error(`Attendance record ${recordId} not found${recordCompanyId ? ` for company ${recordCompanyId}` : ''}`);
    }
    
    // TENANT-SAFE: Use companyId from record if not provided
    if (!recordCompanyId) {
      recordCompanyId = record.companyId;
    }
    
    if (!recordCompanyId) {
      throw new Error(`Attendance record ${recordId} missing companyId (tenant safety violation)`);
    }

    const fromState = (record as any).stateMachineState as AttendanceState || null;

    // Validate transition
    const validation = this.canTransition(fromState, toState);
    if (validation.warning) {
      console.warn(`[StateMachine] ${validation.warning}`);
    }

    // Create snapshots
    const snapshotBefore = JSON.parse(JSON.stringify(record));

    // TENANT-SAFE: Update record state with companyId for tenant isolation
    await storage.updateAttendanceRecord(recordId, {
      stateMachineState: toState as any,
    } as any, {
      companyId: recordCompanyId, // TENANT-SAFE: Always provide companyId
    });

    // TENANT-SAFE: Get updated record using companyId filter
    const allRecordsAfter = await storage.getAllAttendanceRecords(recordCompanyId);
    const updatedRecord = (allRecordsAfter as any[]).find((r: any) => r.id === recordId);
    if (!updatedRecord) {
      throw new Error(`Attendance record ${recordId} not found after update for company ${recordCompanyId}`);
    }
    const snapshotAfter = JSON.parse(JSON.stringify(updatedRecord));

    // Log transition to audit table
    const transition = await this.logTransition({
      attendanceRecordId: recordId,
      fromState,
      toState,
      transitionReason: reason,
      triggeredBy: triggeredBy.id,
      triggeredByRole: triggeredBy.role,
      recordSnapshotBefore: snapshotBefore,
      recordSnapshotAfter: snapshotAfter,
      metadata: metadata || {},
    });

    return transition;
  }

  /**
   * Log a state transition to the audit table
   */
  private async logTransition(data: {
    attendanceRecordId: number;
    fromState: AttendanceState | null;
    toState: AttendanceState;
    transitionReason: TransitionReason;
    triggeredBy: string;
    triggeredByRole?: string;
    recordSnapshotBefore: any;
    recordSnapshotAfter: any;
    metadata?: any;
  }): Promise<StateTransition> {
    // Create transition record in MongoDB
    // Define model dynamically if not already defined
    const { mongoose } = await import("../db");
    const AttendanceStateTransitionSchema = new mongoose.Schema({
      id: { type: Number, required: true, unique: true },
      attendanceRecordId: { type: Number, required: true },
      fromState: { type: String },
      toState: { type: String, required: true },
      transitionReason: { type: String, required: true },
      triggeredBy: { type: String, required: true },
      triggeredByRole: { type: String },
      recordSnapshotBefore: { type: mongoose.Schema.Types.Mixed },
      recordSnapshotAfter: { type: mongoose.Schema.Types.Mixed },
      metadata: { type: mongoose.Schema.Types.Mixed },
      createdAt: { type: Date, default: Date.now }
    });
    
    const AttendanceStateTransitionModel = mongoose.models.AttendanceStateTransition || 
      mongoose.model("AttendanceStateTransition", AttendanceStateTransitionSchema);
    
    // Get next ID
    const nextId = await storage.getNextId(AttendanceStateTransitionModel, "id");

    const transitionData = {
      id: nextId,
      ...data,
      createdAt: new Date(),
    };
    
    const transition = new AttendanceStateTransitionModel(transitionData);
    await transition.save();

    return transition.toObject() as StateTransition;
  }

  /**
   * Get state transition history for a record
   */
  async getStateHistory(recordId: number): Promise<StateTransition[]> {
    // Import mongoose and define schema inline
    const { mongoose } = await import("../db");
    const AttendanceStateTransitionSchema = new mongoose.Schema({
      id: { type: Number, required: true, unique: true },
      attendanceRecordId: { type: Number, required: true },
      fromState: { type: String },
      toState: { type: String, required: true },
      transitionReason: { type: String, required: true },
      triggeredBy: { type: String, required: true },
      triggeredByRole: { type: String },
      recordSnapshotBefore: { type: mongoose.Schema.Types.Mixed },
      recordSnapshotAfter: { type: mongoose.Schema.Types.Mixed },
      metadata: { type: mongoose.Schema.Types.Mixed },
      createdAt: { type: Date, default: Date.now }
    });
    
    const AttendanceStateTransitionModel = mongoose.models.AttendanceStateTransition || mongoose.model("AttendanceStateTransition", AttendanceStateTransitionSchema);
    
    const transitions = await AttendanceStateTransitionModel.find({
      attendanceRecordId: recordId,
    })
      .sort({ createdAt: -1 })
      .lean();

    return transitions.map((t: any) => ({
      id: t.id,
      attendanceRecordId: t.attendanceRecordId,
      fromState: t.fromState as AttendanceState,
      toState: t.toState as AttendanceState,
      transitionReason: t.transitionReason as TransitionReason,
      triggeredBy: t.triggeredBy,
      triggeredByRole: t.triggeredByRole,
      recordSnapshotBefore: t.recordSnapshotBefore,
      recordSnapshotAfter: t.recordSnapshotAfter,
      metadata: t.metadata,
      createdAt: t.createdAt,
    })) as StateTransition[];
  }

  /**
   * Initialize state for a new record
   * Called when creating a new attendance record
   * TENANT-SAFE: Extracts companyId from record for tenant isolation
   */
  async initializeState(
    record: AttendanceRecord,
    reason: TransitionReason,
    triggeredBy: { id: string; role?: string },
    metadata?: any
  ): Promise<StateTransition> {
    // TENANT-SAFE: Extract companyId from record
    const recordCompanyId = (record as any).companyId;
    if (!recordCompanyId) {
      throw new Error(`Attendance record ${(record as any).id} missing companyId (tenant safety violation)`);
    }
    
    // Determine initial state
    const initialState = await this.determineState(record);

    // STABILITY FIX: Skip update for biometric records to preserve immutability
    // Biometric records are write-once and should not be updated after creation
    const isBiometric = (record as any).source === "biometric";
    const hasClockIn = (record as any).clockIn != null;
    
    if (isBiometric && hasClockIn) {
      // DO NOT call updateAttendanceRecord for biometric records
      // Return transition log without updating the record
      return await this.logTransition({
        attendanceRecordId: record.id,
        fromState: null,
        toState: initialState,
        transitionReason: reason,
        triggeredBy: triggeredBy.id,
        triggeredByRole: triggeredBy.role,
        recordSnapshotBefore: null,
        recordSnapshotAfter: JSON.parse(JSON.stringify(record)),
        metadata: metadata || {},
      });
    }

    // TENANT-SAFE: Update record with initial state, including companyId for tenant isolation
    await storage.updateAttendanceRecord((record as any).id, {
      stateMachineState: initialState as any,
    } as any, {
      companyId: recordCompanyId, // TENANT-SAFE: Always provide companyId
    });

    // Log initial transition (from null to determined state)
    return await this.logTransition({
      attendanceRecordId: record.id,
      fromState: null,
      toState: initialState,
      transitionReason: reason,
      triggeredBy: triggeredBy.id,
      triggeredByRole: triggeredBy.role,
      recordSnapshotBefore: null,
      recordSnapshotAfter: JSON.parse(JSON.stringify(record)),
      metadata: metadata || {},
    });
  }
}

export const attendanceStateMachineService = new AttendanceStateMachineService();

