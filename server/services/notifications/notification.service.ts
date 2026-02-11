import NotificationModel, { INotificationDocument, NotificationPriority } from "./notification.model";
import { unifiedEventsService } from "../unified-events-service";

export interface CreateNotificationInput {
  companyId: string;
  userId?: string | null;
  type: string;
  title: string;
  message: string;
  meta?: any;
  priority?: NotificationPriority;
  dedupeHash?: string | null;
}

export interface NotificationListParams {
  companyId: string;
  userId: string | null | undefined;
  page?: number;
  limit?: number;
  unreadOnly?: boolean;
  type?: string;
}

export interface WhatsAppNotificationInput {
  companyId: string;
  eventType: string;
  text: string;
  payload?: any;
  template?: {
    name: string;
    language?: { code: string };
    components?: any[];
  };
}

function normalizePriority(priority?: NotificationPriority): NotificationPriority {
  if (priority === "low" || priority === "high" || priority === "normal") return priority;
  return "normal";
}

async function createNotification(input: CreateNotificationInput): Promise<INotificationDocument> {
  const companyId = String(input.companyId || "").trim();
  if (!companyId) {
    throw new Error("companyId is required");
  }

  const userId = input.userId ? String(input.userId) : null;
  const type = String(input.type || "").trim();
  const title = String(input.title || "").trim();
  const message = String(input.message || "").trim();

  if (!type || !title || !message) {
    throw new Error("type, title, and message are required");
  }

  const dedupeHash = input.dedupeHash ? String(input.dedupeHash) : null;
  if (dedupeHash) {
    const existing = await NotificationModel.findOne({ companyId, dedupeHash }).lean();
    if (existing) {
      return existing as unknown as INotificationDocument;
    }
  }

  const doc = await NotificationModel.create({
    companyId,
    userId,
    type,
    title,
    message,
    meta: input.meta ?? null,
    priority: normalizePriority(input.priority),
    dedupeHash,
    readAt: null,
  });

  unifiedEventsService.emitManual("notification.created", {
    type: "notification.created",
    companyId,
    userId,
    notification: doc,
  });

  return doc;
}

async function list(params: NotificationListParams): Promise<{
  items: INotificationDocument[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}> {
  const companyId = String(params.companyId || "").trim();
  if (!companyId) {
    throw new Error("companyId is required");
  }

  const page = Math.max(1, Number(params.page || 1));
  const limit = Math.max(1, Math.min(200, Number(params.limit || 50)));
  const skip = (page - 1) * limit;

  const query: any = { companyId };
  if (params.userId) {
    query.$or = [{ userId: String(params.userId) }, { userId: null }];
  } else {
    query.userId = null;
  }
  if (params.unreadOnly) {
    query.readAt = null;
  }
  if (params.type) {
    query.type = String(params.type);
  }

  const [items, total] = await Promise.all([
    NotificationModel.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    NotificationModel.countDocuments(query),
  ]);

  return {
    items: items as unknown as INotificationDocument[],
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

async function markRead(companyId: string, userId: string | null | undefined, ids: string[]): Promise<{
  matched: number;
  modified: number;
}> {
  const normalizedCompanyId = String(companyId || "").trim();
  if (!normalizedCompanyId) {
    throw new Error("companyId is required");
  }

  const idList = (ids || []).map((id) => String(id)).filter(Boolean);
  if (!idList.length) {
    return { matched: 0, modified: 0 };
  }

  const query: any = { companyId: normalizedCompanyId, _id: { $in: idList } };
  if (userId) {
    query.$or = [{ userId: String(userId) }, { userId: null }];
  } else {
    query.userId = null;
  }

  const result = await NotificationModel.updateMany(query, { $set: { readAt: new Date() } });
  const matched = (result as any).matchedCount ?? (result as any).n ?? 0;
  const modified = (result as any).modifiedCount ?? (result as any).nModified ?? 0;
  return { matched, modified };
}

async function markAllRead(companyId: string, userId: string | null | undefined): Promise<{
  matched: number;
  modified: number;
}> {
  const normalizedCompanyId = String(companyId || "").trim();
  if (!normalizedCompanyId) {
    throw new Error("companyId is required");
  }

  const query: any = { companyId: normalizedCompanyId, readAt: null };
  if (userId) {
    query.$or = [{ userId: String(userId) }, { userId: null }];
  } else {
    query.userId = null;
  }

  const result = await NotificationModel.updateMany(query, { $set: { readAt: new Date() } });
  const matched = (result as any).matchedCount ?? (result as any).n ?? 0;
  const modified = (result as any).modifiedCount ?? (result as any).nModified ?? 0;
  return { matched, modified };
}

async function unreadCount(companyId: string, userId: string | null | undefined): Promise<number> {
  const normalizedCompanyId = String(companyId || "").trim();
  if (!normalizedCompanyId) {
    throw new Error("companyId is required");
  }

  const query: any = { companyId: normalizedCompanyId, readAt: null };
  if (userId) {
    query.$or = [{ userId: String(userId) }, { userId: null }];
  } else {
    query.userId = null;
  }

  return NotificationModel.countDocuments(query);
}

async function clearByIds(
  companyId: string,
  userId: string | null | undefined,
  ids: string[]
): Promise<{ deleted: number }> {
  const normalizedCompanyId = String(companyId || "").trim();
  const normalizedUserId = userId ? String(userId).trim() : "";
  if (!normalizedCompanyId) {
    throw new Error("companyId is required");
  }
  if (!normalizedUserId) {
    throw new Error("userId is required");
  }

  const idList = (ids || []).map((id) => String(id)).filter(Boolean);
  if (!idList.length) {
    return { deleted: 0 };
  }

  const query = { companyId: normalizedCompanyId, userId: normalizedUserId, _id: { $in: idList } };
  const result = await NotificationModel.deleteMany(query);
  const deleted = typeof result.deletedCount === "number" ? result.deletedCount : 0;

  if (deleted > 0) {
    unifiedEventsService.emitManual("notification.deleted", {
      type: "notification.deleted",
      companyId: normalizedCompanyId,
      userId: normalizedUserId,
      ids: idList,
      deletedCount: deleted,
    });
  }

  return { deleted };
}

async function clearAll(companyId: string, userId: string | null | undefined): Promise<{ deleted: number }> {
  const normalizedCompanyId = String(companyId || "").trim();
  const normalizedUserId = userId ? String(userId).trim() : "";
  if (!normalizedCompanyId) {
    throw new Error("companyId is required");
  }
  if (!normalizedUserId) {
    throw new Error("userId is required");
  }

  const query = { companyId: normalizedCompanyId, userId: normalizedUserId };
  const result = await NotificationModel.deleteMany(query);
  const deleted = typeof result.deletedCount === "number" ? result.deletedCount : 0;

  unifiedEventsService.emitManual("notification.deleted", {
    type: "notification.deleted",
    companyId: normalizedCompanyId,
    userId: normalizedUserId,
    clearType: "all",
    deletedCount: deleted,
  });

  return { deleted };
}

export const notificationService = {
  createNotification,
  list,
  markRead,
  markAllRead,
  unreadCount,
  clearByIds,
  clearAll,
  sendWhatsApp: async (input: WhatsAppNotificationInput) => {
    const { sendWhatsAppMessage } = await import("../integrations/whatsapp.service");
    return sendWhatsAppMessage({
      companyId: input.companyId,
      eventType: input.eventType,
      text: input.text,
      payload: input.payload,
      template: input.template,
    });
  },
};

export default notificationService;
