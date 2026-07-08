import { prisma } from "../services/prisma.service";
import { notificationEvents } from "./notification-events.service";

export interface CreateNotificationInput {
  tenantId: string;
  userId?: string | null;
  type: string;
  title: string;
  message: string;
  meta?: any;
  priority?: "low" | "normal" | "high";
  dedupeHash?: string | null;
}

function mapNotification(notification: any) {
  return {
    ...notification,
    _id: notification.id,
  };
}

/** Broadcast notifications (userId null) are system-level — super admin only. */
export function buildNotificationWhere(
  tenantId: string,
  userId: string | undefined,
  includeSystemBroadcasts: boolean,
) {
  if (!userId) {
    return {
      tenantId,
      ...(includeSystemBroadcasts ? { userId: null } : { id: "__none__" }),
    };
  }

  if (includeSystemBroadcasts) {
    return {
      tenantId,
      OR: [{ userId }, { userId: null }],
    };
  }

  return {
    tenantId,
    userId,
  };
}

export async function createNotification(input: CreateNotificationInput) {
  const tenantId = input.tenantId.trim();
  const type = input.type.trim();
  const title = input.title.trim();
  const message = input.message.trim();

  if (!tenantId || !type || !title || !message) {
    throw new Error("tenantId, type, title, and message are required");
  }

  const dedupeHash = input.dedupeHash?.trim() || null;
  if (dedupeHash) {
    const existing = await prisma.notification.findFirst({
      where: { tenantId, dedupeHash },
    });
    if (existing) return existing;
  }

  const doc = await prisma.notification.create({
    data: {
      tenantId,
      userId: input.userId ?? null,
      type,
      title,
      message,
      meta: input.meta ?? undefined,
      priority: input.priority ?? "normal",
      dedupeHash,
    },
  });

  notificationEvents.emit({
    type: "notification.created",
    tenantId,
    userId: input.userId ?? null,
    notification: doc,
  });

  return doc;
}

export async function listNotifications(
  tenantId: string,
  userId: string | undefined,
  page = 1,
  limit = 50,
  includeSystemBroadcasts = false,
) {
  const skip = (Math.max(1, page) - 1) * limit;
  const where = buildNotificationWhere(tenantId, userId, includeSystemBroadcasts);

  const [items, total] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.notification.count({ where }),
  ]);

  const mappedItems = items.map(mapNotification);

  return {
    notifications: mappedItems,
    items: mappedItems,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

export async function unreadNotificationCount(
  tenantId: string,
  userId: string | undefined,
  includeSystemBroadcasts = false,
) {
  const count = await prisma.notification.count({
    where: {
      ...buildNotificationWhere(tenantId, userId, includeSystemBroadcasts),
      readAt: null,
    },
  });
  return { count };
}

export async function markNotificationsRead(
  tenantId: string,
  userId: string | undefined,
  ids: string[],
  includeSystemBroadcasts = false,
) {
  const result = await prisma.notification.updateMany({
    where: {
      ...buildNotificationWhere(tenantId, userId, includeSystemBroadcasts),
      id: { in: ids },
      readAt: null,
    },
    data: { readAt: new Date() },
  });
  return { modified: result.count };
}

export async function markAllNotificationsRead(
  tenantId: string,
  userId: string | undefined,
  includeSystemBroadcasts = false,
) {
  const result = await prisma.notification.updateMany({
    where: {
      ...buildNotificationWhere(tenantId, userId, includeSystemBroadcasts),
      readAt: null,
    },
    data: { readAt: new Date() },
  });
  return { modified: result.count };
}

export async function clearNotifications(
  tenantId: string,
  userId: string | undefined,
  ids: string[],
  includeSystemBroadcasts = false,
) {
  if (ids.length === 0) return { deleted: 0 };

  const result = await prisma.notification.deleteMany({
    where: {
      ...buildNotificationWhere(tenantId, userId, includeSystemBroadcasts),
      id: { in: ids },
    },
  });

  return { deleted: result.count };
}

export async function clearAllNotifications(
  tenantId: string,
  userId: string | undefined,
  includeSystemBroadcasts = false,
) {
  const result = await prisma.notification.deleteMany({
    where: buildNotificationWhere(tenantId, userId, includeSystemBroadcasts),
  });

  return { deleted: result.count };
}
