import { QueryClient } from "@tanstack/react-query";
import { invalidateAttendanceQueries } from "./attendance-sync";

let eventSource: EventSource | null = null;
let reconnectTimeout: number | null = null;
let isConnecting = false;
let reconnectAttempts = 0;

const MAX_RECONNECT_DELAY = 30000;
const MAX_RECONNECT_ATTEMPTS = 10;

export function startChangeStreamEventSource(queryClient: QueryClient): void {
  if (isConnecting || eventSource) {
    return;
  }

  isConnecting = true;
  reconnectAttempts = 0;

  const connect = (): void => {
    try {
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }

      eventSource = new EventSource("/api/attendance/events");

      eventSource.onopen = (): void => {
        console.log("[ChangeStreams] Connected to event stream");
        isConnecting = false;
        reconnectAttempts = 0;
      };

      eventSource.onmessage = (event: MessageEvent): void => {
        let data: any;

        try {
          data = JSON.parse(event.data);
        } catch (error) {
          console.error("[ChangeStreams] Failed to parse event data", error);
          return;
        }

        if (data.type === "connected") {
          const status = data.changeStreamsAvailable ? "enabled" : "disabled";
          console.log(
            "[ChangeStreams] Connected (Change Streams: " + status + ")"
          );
          return;
        }

        console.log("[ChangeStreams] Received event: " + data.type);

        if (
          data.type === "attendance.created" ||
          data.type === "attendance.updated" ||
          data.type === "attendance.deleted"
        ) {
          invalidateAttendanceQueries(queryClient, { refetch: true }).catch(
            (error: unknown) => {
              console.error(
                "[ChangeStreams] Error invalidating attendance queries",
                error
              );
            }
          );
        }

        if (data.type === "device.status.changed") {
          queryClient.invalidateQueries({
            queryKey: ["/api/biometric-devices"],
          });
        }

        if (
          data.type === "device.sync.completed" ||
          data.type === "device.sync.status.changed"
        ) {
          queryClient.invalidateQueries({
            queryKey: ["/api/biometric-devices"],
          });

          if (data.deviceId) {
            queryClient.invalidateQueries({
              queryKey: [
                "/api/biometric-devices",
                data.deviceId,
                "sync-logs",
              ],
            });
          }
        }
      };

      eventSource.onerror = (): void => {
        console.error("[ChangeStreams] EventSource error");
        isConnecting = false;

        if (eventSource) {
          eventSource.close();
          eventSource = null;
        }

        if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
          console.error(
            "[ChangeStreams] Max reconnect attempts reached, giving up"
          );
          return;
        }

        const delay = Math.min(
          1000 * Math.pow(2, reconnectAttempts),
          MAX_RECONNECT_DELAY
        );

        console.log(
          "[ChangeStreams] Reconnecting in " +
            delay +
            "ms (attempt " +
            reconnectAttempts +
            ")"
        );

        reconnectTimeout = window.setTimeout(() => {
          reconnectAttempts += 1;
          connect();
        }, delay);
      };
    } catch (error: unknown) {
      console.error("[ChangeStreams] Failed to create EventSource", error);
      isConnecting = false;
    }
  };

  connect();
}

export function stopChangeStreamEventSource(): void {
  if (reconnectTimeout !== null) {
    window.clearTimeout(reconnectTimeout);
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
