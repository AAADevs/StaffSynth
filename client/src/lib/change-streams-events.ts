import { QueryClient } from "@tanstack/react-query";
import { invalidateAttendanceQueries } from "./attendance-sync";

let eventSource: EventSource | null = null;
let reconnectTimeout: NodeJS.Timeout | null = null;
let isConnecting = false;
let reconnectAttempts = 0;

const RECONNECT_DELAY = 3000; // 3 seconds
const MAX_RECONNECT_DELAY = 30000; // 30 seconds
const MAX_RECONNECT_ATTEMPTS = 10;

/**
 * Start listening for real-time updates via Server-Sent Events
 * Supports both Change Streams (automatic) and manual events
 */
export function startChangeStreamEventSource(queryClient: QueryClient): void {
  // Don't start if already connecting or connected
  if (isConnecting || eventSource) {
    return;
  }

  isConnecting = true;
  reconnectAttempts = 0;

  const connect = () => {
    try {
      // Close existing connection if any
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }

      // Create EventSource connection
      eventSource = new EventSource("/api/attendance/events");

      eventSource.onopen = () => {
        console.log("[ChangeStreams] Connected to event stream");
        isConnecting = false;
        reconnectAttempts = 0;
      };

      eventSource.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          
          // Handle connection confirmation
          if (data.type === "connected") {
            console.log(`[ChangeStreams] Connected (Change Streams: ${data.changeStreamsAvailable ? "enabled" : "disabled"})`);
            return;
          }

          console.log("[ChangeStreams] Received event:", data.type);

          // Handle attendance events
          if (data.type === "attendance.created" || 
              data.type === "attendance.updated" || 
              data.type === "attendance.deleted") {
            invalidateAttendanceQueries(queryClient, { refetch: true }).catch((error) => {
              console.error("[ChangeStreams] Error invalidating queries:", error);
            });
          }

          // Handle device status changes
          if (data.type === "device.status.changed") {
            queryClient.invalidateQueries({ queryKey: ["/api/biometric-devices"] });
          }

          // Handle sync completion
          if (data.type === "device.sync.completed" || data.type === "device.sync.status.changed") {
            queryClient.invalidateQueries({ queryKey: ["/api/biometric-devices"] });
            if (data.deviceId) {
              queryClient.invalidateQueries({ queryKey: ["/api/biometric-devices", data.deviceId, "sync-logs"] });
            }
          }
        } catch (error) {
          console.error("[ChangeStreams] Error parsing event data:", error);
        }
      };

      eventSource.onerror = (error) => {
        console.error("[ChangeStreams] EventSource error:", error);
        isConnecting = false;
        
        // Close and schedule reconnect
        if (eventSource) {
          eventSource.close();
          eventSource = null;
        }

        // Exponential backoff for reconnection
        if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
          reconnectAttempts++;
          const delay = Math.min(
            RECONNECT_DELAY * Math.pow(2, reconnectAttempts - 1),
            MAX_RECONNECT_DELAY
          );
          
          console.log(`[ChangeStreams] Reconnecting in ${delay}ms (attempt ${reconnectAttempts})`);
          
          reconnectTimeout = setTimeout(() => {
            connect();
          }, delay);
        } else {
          console.error("[ChangeStreams] Max reconnect attempts reached, giving up");
        }
      };
    } catch (error) {
      console.error("[ChangeStreams] Error creating EventSource:", error);
      isConnecting = false;
    }
  };

  connect();
}

/**
 * Stop listening to events
 */
export function stopChangeStreamEventSource(): void {
  if (reconnectTimeout) {
    clearTimeout(reconnectTimeout);
    reconnectTimeout = null;
  }

  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }

  isConnecting = false;
  reconnectAttempts = 0;
  console.log("[ChangeStreams] Event source stopped");
}

