import { QueryClient } from "@tanstack/react-query";
import { invalidateAttendanceQueries } from "./attendance-sync";

let eventSource: EventSource | null = null;
let reconnectTimeout: NodeJS.Timeout | null = null;
let isConnecting = false;

const RECONNECT_DELAY = 3000;
const MAX_RECONNECT_DELAY = 30000;
let currentReconnectDelay = RECONNECT_DELAY;

/* ─── Debounced invalidation ────────────────────────────────────────────────
   SSE events can arrive in rapid bursts (batch rebuild, multiple devices).
   Instead of firing React-Query invalidations on every message, we collect
   the affected employee IDs for 500 ms and flush once.
   This prevents ERR_INSUFFICIENT_RESOURCES caused by dozens of concurrent
   refetches saturating the browser's HTTP connection pool (Chrome limit: 6).
──────────────────────────────────────────────────────────────────────────── */

const DEBOUNCE_MS = 500;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
const pendingEmployeeIds = new Set<number>();
let needsFullInvalidation = false;

function scheduleInvalidation(queryClient: QueryClient, employeeId?: number) {
  if (employeeId != null) {
    pendingEmployeeIds.add(employeeId);
  } else {
    needsFullInvalidation = true;
  }

  if (debounceTimer) clearTimeout(debounceTimer);

  debounceTimer = setTimeout(() => {
    debounceTimer = null;

    if (needsFullInvalidation || pendingEmployeeIds.size === 0) {
      // Full invalidation for non-employee-specific events or unknown origin
      invalidateAttendanceQueries(queryClient).catch(console.error);
    } else {
      // Targeted invalidation: only refresh queries relevant to the punching employees.
      // The predicate is evaluated against every active React Query cache entry.
      const ids = new Set(pendingEmployeeIds);
      queryClient.invalidateQueries({
        predicate: (query) => {
          const route = query.queryKey[0] as string;

          // Always refresh lightweight shared aggregates
          if (
            route === "/api/attendance/active" ||
            route === "/api/attendance/recent" ||
            route === "/api/attendance/summary" ||
            route === "/api/stats"
          ) {
            return true;
          }

          // Main attendance list:
          //   queryKey[1] === null  → company-wide list (dashboard overview, small)
          //   queryKey[1] === N     → per-employee list (may be limit=10000!)
          // Only refresh per-employee lists for the employees who actually punched.
          if (route === "/api/attendance") {
            const qEmpId = query.queryKey[1];
            return qEmpId === null || (typeof qEmpId === "number" && ids.has(qEmpId));
          }

          // Heatmap: only refresh for the specific employee
          if (route === "/api/attendance/heatmap") {
            return query.queryKey.some(
              (k) => typeof k === "number" && ids.has(k)
            );
          }

          return false;
        },
      });
    }

    pendingEmployeeIds.clear();
    needsFullInvalidation = false;
  }, DEBOUNCE_MS);
}

/* ─── Event source ──────────────────────────────────────────────────────── */

export function startAttendanceEventSource(queryClient: QueryClient): void {
  if (isConnecting || eventSource) return;

  isConnecting = true;

  try {
    eventSource = new EventSource("/api/attendance/events");

    eventSource.onopen = () => {
      console.log("[AttendanceEvents] Connected to event stream");
      isConnecting = false;
      currentReconnectDelay = RECONNECT_DELAY;
    };

    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);

        if (
          data.type === "attendance.created" ||
          data.type === "attendance.updated" ||
          data.type === "attendance.deleted"
        ) {
          // Schedule a debounced invalidation, scoped to the punching employee when known
          scheduleInvalidation(
            queryClient,
            data.employeeId != null ? Number(data.employeeId) : undefined
          );

          // Immediately dispatch DOM event for toast notifications — no delay needed
          if (data.action === "CLOCK_IN" || data.action === "CLOCK_OUT") {
            window.dispatchEvent(
              new CustomEvent("biometric-punch", { detail: data })
            );
          }
        }

        if (data.type === "EMPLOYEE_SYNC_UPDATED") {
          queryClient.invalidateQueries({
            queryKey: ["/api/device/employee-sync-status"],
          });
        }
      } catch (error) {
        console.error("[AttendanceEvents] Error parsing event data:", error);
      }
    };

    eventSource.onerror = (error) => {
      console.error("[AttendanceEvents] EventSource error:", error);
      isConnecting = false;

      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }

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

export function stopAttendanceEventSource(): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  pendingEmployeeIds.clear();
  needsFullInvalidation = false;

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
