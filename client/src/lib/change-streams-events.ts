import { QueryClient } from "@tanstack/react-query";
import { invalidateAttendanceQueries } from "./attendance-sync";

let eventSource: EventSource | null = null;
let reconnectTimeout: number | null = null;
let isConnecting = false;
let reconnectAttempts = 0;

const MAX_RECONNECT_DELAY = 30000;
const MAX_RECONNECT_ATTEMPTS = 10;

export function startChangeStreamEventSource(queryClient: QueryClient): void {
  if (isConnecting || eventSource) return;

  isConnecting = true;
  reconnectAttempts = 0;

  const connect = (): void => {
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }

    try {
      eventSource = new EventSource("/api/attendance/events");

      eventSource.onopen = () => {
        console.log("ChangeStreams connected");
        isConnecting = false;
        reconnectAttempts = 0;
      };

      eventSource.onmessage = (event: MessageEvent) => {
        let data: any;
        try {
          data = JSON.parse(event.data);
        } catch {
          return;
        }

        if (data.type === "connected") {
          console.log("ChangeStreams ready");
          return;
        }

        if (
          data.type === "attendance.created" ||
          data.type === "attendance.updated" ||
          data.type === "attendance.deleted"
        ) {
          invalidateAttendanceQueries(queryClient, { refetch: true });
        }

        if (data.type === "EMPLOYEE_SYNC_UPDATED") {
          queryClient.invalidateQueries({ queryKey: ["/api/device/employee-sync-status"] });
        }
      };

      eventSource.onerror = () => {
        if (eventSource) {
          eventSource.close();
          eventSource = null;
        }

        isConnecting = false;

        if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) return;

        const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), MAX_RECONNECT_DELAY);

        reconnectTimeout = window.setTimeout(() => {
          reconnectAttempts += 1;
          connect();
        }, delay);
      };
    } catch {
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
}
