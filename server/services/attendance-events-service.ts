import { EventEmitter } from "events";

/**
 * Service for emitting attendance-related events
 * Used for real-time synchronization via Server-Sent Events
 */
class AttendanceEventsService extends EventEmitter {
  /**
   * Emit an attendance record created event
   */
  emitCreated(recordId: number, companyId: string): void {
    this.emit("attendance.created", {
      type: "attendance.created",
      recordId,
      companyId,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Emit an attendance record updated event
   */
  emitUpdated(recordId: number, companyId: string): void {
    this.emit("attendance.updated", {
      type: "attendance.updated",
      recordId,
      companyId,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Emit an attendance record deleted event
   */
  emitDeleted(recordId: number, companyId: string): void {
    this.emit("attendance.deleted", {
      type: "attendance.deleted",
      recordId,
      companyId,
      timestamp: new Date().toISOString(),
    });
  }
}

export const attendanceEventsService = new AttendanceEventsService();

