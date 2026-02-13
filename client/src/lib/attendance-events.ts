import { QueryClient } from "@tanstack/react-query";
import { invalidateAttendanceQueries } from "./attendance-sync";

let eventSource: EventSource | null = null;
let reconnectTimeout: NodeJS.Timeout | null = null;
let isConnecting = false;

const RECONNECT_DELAY = 3000; // 3 seconds
const MAX_RECONNECT_DELAY = 30000; // 30 seconds
let currentReconnectDelay = RECONNECT_DELAY;

/**
 * Start listening for real-time attendance updates via Server-Sent Events
 */
export function startAttendanceEventSource(queryClient: QueryClient): void {
  // Don't start if already connecting or connected
  if (isConnecting || eventSource) {
    return;
  }

  isConnecting = true;

  try {
    // Create EventSource connection
    eventSource = new EventSource("/api/attendance/events");

    eventSource.onopen = () => {
      console.log("[AttendanceEvents] Connected to event stream");
      isConnecting = false;
      currentReconnectDelay = RECONNECT_DELAY; // Reset delay on successful connection
    };

    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        console.log("[AttendanceEvents] Received event:", data);

        // Invalidate queries when attendance records change
        if (data.type === "attendance.created" || 
            data.type === "attendance.updated" || 
            data.type === "attendance.deleted") {
          invalidateAttendanceQueries(queryClient, { refetch: true }).catch((error) => {
            console.error("[AttendanceEvents] Error invalidating queries:", error);
          });
        }

        if (data.type === "EMPLOYEE_SYNC_UPDATED") {
          queryClient.invalidateQueries({ queryKey: ["/api/device/employee-sync-status"] });
        }
      } catch (error) {
        console.error("[AttendanceEvents] Error parsing event data:", error);
      }
    };

    eventSource.onerror = (error) => {
      console.error("[AttendanceEvents] EventSource error:", error);
      isConnecting = false;

      // Close and attempt to reconnect
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }

      // Exponential backoff for reconnection
      reconnectTimeout = setTimeout(() => {
        currentReconnectDelay = Math.min(
          currentReconnectDelay * 2,
          MAX_RECONNECT_DELAY
        );
        startAttendanceEventSource(queryClient);
      }, currentReconnectDelay);
    };
  } catch (error) {
    console.error("[AttendanceEvents] Failed to create EventSource:", error);
    isConnecting = false;
  }
}

/**
 * Stop listening for attendance updates
 */
export function stopAttendanceEventSource(): void {
  if (reconnectTimeout) {
    clearTimeout(reconnectTimeout);
    reconnectTimeout = null;
  }

  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }

  isConnecting = false;
  currentReconnectDelay = RECONNECT_DELAY;
}

