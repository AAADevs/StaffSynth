import { WhatsAppLogStatus, Prisma } from "@prisma/client";
import { prisma } from "../services/prisma.service";

export const whatsappRepository = {
  async getIntegration(tenantId: string) {
    return prisma.whatsAppIntegration.findUnique({ where: { tenantId } });
  },

  async findIntegrationByPhoneNumber(phoneNumber: string) {
    return prisma.whatsAppIntegration.findFirst({
      where: { phoneNumber },
    });
  },

  async upsertIntegration(
    tenantId: string,
    data: Omit<Prisma.WhatsAppIntegrationUncheckedCreateInput, "tenantId">,
  ) {
    return prisma.whatsAppIntegration.upsert({
      where: { tenantId },
      create: { tenantId, ...data },
      update: data,
    });
  },

  async deleteIntegration(tenantId: string) {
    const result = await prisma.whatsAppIntegration.deleteMany({
      where: { tenantId },
    });
    return { deleted: result.count };
  },

  async createMessageLog(data: {
    tenantId: string;
    employeeId?: string | null;
    eventType: string;
    payload?: unknown;
    apiResponse?: unknown;
    metaMessageId?: string | null;
    status: WhatsAppLogStatus;
    error?: string | null;
    retries?: number;
  }) {
    return prisma.whatsAppMessageLog.create({
      data: {
        tenantId: data.tenantId,
        employeeId: data.employeeId ?? null,
        eventType: data.eventType,
        payload: data.payload as Prisma.InputJsonValue,
        apiResponse: data.apiResponse as Prisma.InputJsonValue,
        metaMessageId: data.metaMessageId ?? null,
        status: data.status,
        error: data.error ?? null,
        retries: data.retries ?? 0,
      },
    });
  },

  async updateMessageLog(
    id: string,
    updates: {
      status?: WhatsAppLogStatus;
      apiResponse?: unknown;
      error?: string | null;
      retries?: number;
      metaMessageId?: string | null;
    },
  ) {
    return prisma.whatsAppMessageLog.update({
      where: { id },
      data: {
        ...(updates.status !== undefined && { status: updates.status }),
        ...(updates.apiResponse !== undefined && {
          apiResponse: updates.apiResponse as Prisma.InputJsonValue,
        }),
        ...(updates.error !== undefined && { error: updates.error }),
        ...(updates.retries !== undefined && { retries: updates.retries }),
        ...(updates.metaMessageId !== undefined && {
          metaMessageId: updates.metaMessageId,
        }),
      },
    });
  },

  async listMessageLogs(
    tenantId: string,
    opts: {
      page?: number;
      limit?: number;
      status?: string;
      eventType?: string;
    },
  ) {
    const page = opts.page ?? 1;
    const limit = Math.min(opts.limit ?? 20, 100);
    const skip = (page - 1) * limit;

    const where: Prisma.WhatsAppMessageLogWhereInput = { tenantId };
    if (opts.status) {
      where.status = opts.status as WhatsAppLogStatus;
    }
    if (opts.eventType) where.eventType = opts.eventType;

    const [logs, total] = await Promise.all([
      prisma.whatsAppMessageLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.whatsAppMessageLog.count({ where }),
    ]);

    return { logs, total, page, limit, totalPages: Math.ceil(total / limit) };
  },

  async getMessageStats(tenantId: string) {
    const [success, failed, queued, skipped] = await Promise.all([
      prisma.whatsAppMessageLog.count({
        where: { tenantId, status: "success" },
      }),
      prisma.whatsAppMessageLog.count({
        where: { tenantId, status: "failed" },
      }),
      prisma.whatsAppMessageLog.count({
        where: { tenantId, status: "queued" },
      }),
      prisma.whatsAppMessageLog.count({
        where: { tenantId, status: "skipped" },
      }),
    ]);
    return { success, failed, queued, skipped, total: success + failed + queued + skipped };
  },

  async findLogByMetaMessageId(metaMessageId: string) {
    return prisma.whatsAppMessageLog.findFirst({ where: { metaMessageId } });
  },

  async updateIntegrationWebhookEvent(tenantId: string) {
    await prisma.whatsAppIntegration.updateMany({
      where: { tenantId },
      data: { lastWebhookEvent: new Date() },
    });
  },

  async getUsage(tenantId: string, month: string) {
    return prisma.whatsAppUsage.findUnique({
      where: { tenantId_month: { tenantId, month } },
    });
  },

  async incrementUsage(tenantId: string, count = 1) {
    const month = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`;
    return prisma.whatsAppUsage.upsert({
      where: { tenantId_month: { tenantId, month } },
      create: { tenantId, month, messagesSent: count },
      update: { messagesSent: { increment: count } },
    });
  },

  async createAuditLog(data: {
    tenantId: string;
    action: string;
    performedBy?: string | null;
    details?: unknown;
    ipAddress?: string | null;
  }) {
    return prisma.integrationAuditLog.create({
      data: {
        tenantId: data.tenantId,
        action: data.action,
        performedBy: data.performedBy ?? null,
        details: data.details as Prisma.InputJsonValue,
        ipAddress: data.ipAddress ?? null,
      },
    });
  },

  async listAuditLogs(tenantId: string, limit = 50) {
    return prisma.integrationAuditLog.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
  },

  async getQueuedMessages(limit = 50) {
    return prisma.whatsAppMessageLog.findMany({
      where: { status: "queued" },
      orderBy: { createdAt: "asc" },
      take: limit,
    });
  },
};
