/**
 * SSE event bus for attendance updates (replaces Mongo change streams).
 */

import { Response } from "express";

export type AttendanceEventPayload = {
  type:
    | "attendance.created"
    | "attendance.updated"
    | "attendance.deleted"
    | "device.sync.completed"
    | "EMPLOYEE_SYNC_UPDATED";
  tenantId: string;
  employeeId?: string;
  workDate?: string;
  action?: "CLOCK_IN" | "CLOCK_OUT";
  timestamp?: string;
};

type Client = { tenantId: string; res: Response };

class AttendanceEventsService {
  private clients: Client[] = [];

  subscribe(tenantId: string, res: Response) {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const client: Client = { tenantId, res };
    this.clients.push(client);

    res.write(`data: ${JSON.stringify({ type: "connected", tenantId })}\n\n`);

    const ping = setInterval(() => {
      try {
        res.write(`: ping\n\n`);
      } catch {
        clearInterval(ping);
      }
    }, 30_000);

    res.on("close", () => {
      clearInterval(ping);
      this.clients = this.clients.filter((c) => c !== client);
    });
  }

  emit(payload: AttendanceEventPayload) {
    const data = JSON.stringify({
      ...payload,
      timestamp: payload.timestamp ?? new Date().toISOString(),
    });
    for (const client of this.clients) {
      if (client.tenantId !== payload.tenantId) continue;
      try {
        client.res.write(`data: ${data}\n\n`);
      } catch {
        // client disconnected
      }
    }
  }
}

export const attendanceEvents = new AttendanceEventsService();
