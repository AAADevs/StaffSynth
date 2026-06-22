import { Response } from "express";

type Client = { tenantId: string; userId?: string | null; res: Response };

class NotificationEventsService {
  private clients: Client[] = [];

  subscribe(tenantId: string, userId: string | undefined, res: Response) {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const client: Client = { tenantId, userId, res };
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

  emit(payload: {
    type: string;
    tenantId: string;
    userId?: string | null;
    notification?: unknown;
  }) {
    const data = JSON.stringify(payload);
    for (const client of this.clients) {
      if (client.tenantId !== payload.tenantId) continue;
      const targetUser = payload.userId ?? null;
      if (targetUser && client.userId && targetUser !== client.userId) continue;
      try {
        client.res.write(`data: ${data}\n\n`);
      } catch {
        // client disconnected
      }
    }
  }
}

export const notificationEvents = new NotificationEventsService();
