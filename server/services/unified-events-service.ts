import { EventEmitter } from "events";
import { changeStreamListenerService } from "./change-stream-listener-service";

/**
 * Unified event service that combines:
 * - MongoDB Change Streams (automatic)
 * - Manual events (explicit emits)
 * 
 * Provides a single interface for all real-time events
 */
class UnifiedEventsService extends EventEmitter {
  private isInitialized = false;

  /**
   * Initialize change stream listeners
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) {
      return;
    }

    try {
      // Forward change stream events to this emitter
      changeStreamListenerService.on("change", (event) => {
        this.emit("change", event);
      });

      // Map collection-specific events to domain events
      // Attendance Records
      changeStreamListenerService.on("attendancerecords.insert", (event) => {
        this.emit("attendance.created", {
          type: "attendance.created",
          recordId: event.documentKey._id,
          companyId: event.companyId,
          collection: event.collection,
          timestamp: new Date().toISOString(),
        });
      });

      changeStreamListenerService.on("attendancerecords.update", (event) => {
        this.emit("attendance.updated", {
          type: "attendance.updated",
          recordId: event.documentKey._id,
          companyId: event.companyId,
          collection: event.collection,
          timestamp: new Date().toISOString(),
        });
      });

      changeStreamListenerService.on("attendancerecords.delete", (event) => {
        this.emit("attendance.deleted", {
          type: "attendance.deleted",
          recordId: event.documentKey._id,
          companyId: event.companyId,
          collection: event.collection,
          timestamp: new Date().toISOString(),
        });
      });

      // Attendance Days — written directly by biometric punch pipeline
      // (collection "attendance_days" is separate from "attendancerecords")
      changeStreamListenerService.on("attendance_days.insert", (event) => {
        this.emit("attendance.created", {
          type: "attendance.created",
          recordId: event.documentKey._id,
          companyId: event.companyId,
          collection: event.collection,
          timestamp: new Date().toISOString(),
        });
      });

      changeStreamListenerService.on("attendance_days.update", (event) => {
        this.emit("attendance.updated", {
          type: "attendance.updated",
          recordId: event.documentKey._id,
          companyId: event.companyId,
          collection: event.collection,
          timestamp: new Date().toISOString(),
        });
      });

      // Biometric Devices
      changeStreamListenerService.on("biometricdevices.update", (event) => {
        // Check if status-related fields changed
        const updatedFields = event.updateDescription?.updatedFields || {};
        if (updatedFields.isOnline !== undefined || 
            updatedFields.connectionStatus || 
            updatedFields.lastSeenAt) {
          this.emit("device.status.changed", {
            type: "device.status.changed",
            deviceId: event.documentKey._id,
            companyId: event.companyId,
            collection: event.collection,
            timestamp: new Date().toISOString(),
          });
        }
      });

      changeStreamListenerService.on("biometricdevices.insert", (event) => {
        this.emit("device.created", {
          type: "device.created",
          deviceId: event.documentKey._id,
          companyId: event.companyId,
          collection: event.collection,
          timestamp: new Date().toISOString(),
        });
      });

      changeStreamListenerService.on("biometricdevices.delete", (event) => {
        this.emit("device.deleted", {
          type: "device.deleted",
          deviceId: event.documentKey._id,
          companyId: event.companyId,
          collection: event.collection,
          timestamp: new Date().toISOString(),
        });
      });

      // Device Sync Logs
      changeStreamListenerService.on("devicesynclogs.insert", (event) => {
        this.emit("device.sync.completed", {
          type: "device.sync.completed",
          syncLogId: event.documentKey._id,
          companyId: event.companyId,
          collection: event.collection,
          timestamp: new Date().toISOString(),
        });
      });

      changeStreamListenerService.on("devicesynclogs.update", (event) => {
        // Emit if status changed to completed or failed
        const updatedFields = event.updateDescription?.updatedFields || {};
        if (updatedFields.status) {
          this.emit("device.sync.status.changed", {
            type: "device.sync.status.changed",
            syncLogId: event.documentKey._id,
            status: updatedFields.status,
            companyId: event.companyId,
            collection: event.collection,
            timestamp: new Date().toISOString(),
          });
        }
      });

      // Start listening to collections
      await changeStreamListenerService.startListening({
        collection: "attendancerecords",
        pipeline: [], // Can add filters here if needed
      });

      await changeStreamListenerService.startListening({
        collection: "attendance_days",
        pipeline: [], // Biometric punch pipeline writes here directly
      });

      await changeStreamListenerService.startListening({
        collection: "biometricdevices",
        pipeline: [], // Can filter by isActive: true if needed
      });

      await changeStreamListenerService.startListening({
        collection: "devicesynclogs",
        pipeline: [], // Can filter by recent syncs if needed
      });

      this.isInitialized = true;
      console.log("[UnifiedEvents] Change streams initialized");
    } catch (error: any) {
      console.error("[UnifiedEvents] Failed to initialize change streams:", error);
      console.error("[UnifiedEvents] Falling back to manual event emission only");
      // Fall back to manual events only
      this.isInitialized = false;
    }
  }

  /**
   * Manual event emission (backward compatibility)
   * Use when Change Streams can't capture the event (e.g., computed fields)
   */
  emitManual(eventType: string, data: any): void {
    this.emit(eventType, {
      ...data,
      source: "manual",
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Check if change streams are available
   */
  isChangeStreamsAvailable(): boolean {
    return this.isInitialized;
  }

  /**
   * Graceful shutdown
   */
  shutdown(): void {
    changeStreamListenerService.shutdown();
    this.removeAllListeners();
    this.isInitialized = false;
  }
}

export const unifiedEventsService = new UnifiedEventsService();

