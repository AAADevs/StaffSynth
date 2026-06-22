import { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { AuthRequest } from "../../src/middlewares/auth.middleware";
import { whatsappRepository } from "../../src/integrations/whatsapp.repository";
import {
  testWhatsAppConnection,
  processWebhookEvent,
  verifyWebhookSignature,
} from "../../src/integrations/whatsapp.service";
import { getUsageStats } from "../../src/integrations/whatsapp-usage.service";

function maskValue(value: string | null | undefined): string | null {
  if (!value) return null;
  const raw = String(value);
  if (raw.length <= 4) return "*".repeat(raw.length);
  return `${raw.slice(0, 2)}***${raw.slice(-2)}`;
}

function maskGroupJid(value: string | null | undefined): string | null {
  if (!value) return null;
  const raw = String(value);
  const [prefix, suffix] = raw.split("@");
  if (!suffix) return maskValue(raw);
  return `${maskValue(prefix)}@${suffix}`;
}

const whatsappIntegrationInputSchema = z.object({
  enabled: z.boolean().optional(),
  provider: z.string().optional(),
  phoneNumber: z.string().trim().min(3).optional(),
  businessAccountId: z.string().trim().optional(),
  groupJid: z.string().trim().min(3).optional(),
  notifyClockIn: z.boolean().optional(),
  notifyClockOut: z.boolean().optional(),
  notifyMissed: z.boolean().optional(),
  notifyManualOverride: z.boolean().optional(),
  templateApproved: z.boolean().optional(),
  templateStatus: z.enum(["pending", "approved", "rejected"]).optional(),
  rateLimitPerMinute: z.number().int().min(1).max(100).optional(),
  accessToken: z.string().trim().min(10).optional(),
});

function mapConfigResponse(config: Awaited<
  ReturnType<typeof whatsappRepository.getIntegration>
>) {
  return {
    enabled: config?.enabled ?? false,
    provider: config?.provider ?? "meta",
    phoneNumberMasked: maskValue(config?.phoneNumber || null),
    businessAccountIdMasked: maskValue(config?.businessAccountId || null),
    groupJidMasked: maskGroupJid(config?.groupJid || null),
    notifyClockIn: config?.notifyClockIn ?? true,
    notifyClockOut: config?.notifyClockOut ?? true,
    notifyMissed: config?.notifyMissed ?? true,
    notifyManualOverride: config?.notifyManualOverride ?? true,
    templateApproved: config?.templateApproved ?? false,
    templateStatus: config?.templateStatus ?? "pending",
    rateLimitPerMinute: config?.rateLimitPerMinute ?? 30,
    accessTokenConfigured: Boolean(config?.accessToken),
    lastWebhookEvent: config?.lastWebhookEvent ?? null,
  };
}

export class WhatsAppController {
  async getConfig(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const config = await whatsappRepository.getIntegration(req.tenantId!);
      res.json(mapConfigResponse(config));
    } catch (error) {
      next(error);
    }
  }

  async upsertConfig(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const parsed = whatsappIntegrationInputSchema.parse(req.body || {});
      const updated = await whatsappRepository.upsertIntegration(req.tenantId!, parsed);
      res.json(mapConfigResponse(updated));
    } catch (error) {
      next(error);
    }
  }

  async deleteConfig(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await whatsappRepository.deleteIntegration(req.tenantId!);
      res.json({ success: true, deleted: result.deleted });
    } catch (error) {
      next(error);
    }
  }

  async testConnection(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const result = await testWhatsAppConnection(req.tenantId!, req.body || {});
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  async getLogs(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const page = parseInt(String(req.query.page || "1"), 10);
      const limit = parseInt(String(req.query.limit || "20"), 10);
      const status = req.query.status as string | undefined;
      const eventType = req.query.eventType as string | undefined;
      res.json(
        await whatsappRepository.listMessageLogs(req.tenantId!, {
          page,
          limit,
          status,
          eventType,
        }),
      );
    } catch (error) {
      next(error);
    }
  }

  async getStats(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(await whatsappRepository.getMessageStats(req.tenantId!));
    } catch (error) {
      next(error);
    }
  }

  async getUsage(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json(await getUsageStats(req.tenantId!));
    } catch (error) {
      next(error);
    }
  }

  async getTokenStatus(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const config = await whatsappRepository.getIntegration(req.tenantId!);
      res.json({
        tokenRotationEnabled: config?.tokenRotationEnabled ?? false,
        tokenExpiresAt: config?.tokenExpiresAt ?? null,
        lastRotatedAt: config?.lastRotatedAt ?? null,
        hasAccessToken: Boolean(config?.accessToken),
      });
    } catch (error) {
      next(error);
    }
  }

  async rotateToken(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      res.json({
        success: false,
        message: "Manual token rotation requires Meta OAuth — update token in settings",
      });
    } catch (error) {
      next(error);
    }
  }

  async getAuditLogs(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const limit = parseInt(String(req.query.limit || "50"), 10);
      res.json(await whatsappRepository.listAuditLogs(req.tenantId!, limit));
    } catch (error) {
      next(error);
    }
  }

  async getHealth(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const tenantId = req.tenantId!;
      const [config, stats, usageStats] = await Promise.all([
        whatsappRepository.getIntegration(tenantId),
        whatsappRepository.getMessageStats(tenantId),
        getUsageStats(tenantId),
      ]);
      res.json({
        status: config?.enabled ? "configured" : "not_configured",
        integration: mapConfigResponse(config),
        delivery: stats,
        usage: usageStats,
      });
    } catch (error) {
      next(error);
    }
  }

  verifyWebhook(req: Request, res: Response) {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];
    const verifyToken =
      process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || "staffsynth_verify";

    if (mode === "subscribe" && token === verifyToken) {
      return res.status(200).send(challenge);
    }
    return res.status(403).send("Forbidden");
  }

  async handleWebhook(req: Request, res: Response, next: NextFunction) {
    try {
      const signature = String(req.headers["x-hub-signature-256"] || "");
      const appSecret = process.env.WHATSAPP_APP_SECRET || "";
      const rawBody =
        typeof req.body === "string"
          ? req.body
          : Buffer.isBuffer(req.body)
            ? req.body.toString("utf8")
            : JSON.stringify(req.body);

      if (appSecret && !verifyWebhookSignature(rawBody, signature, appSecret)) {
        return res.status(401).json({ error: "Invalid signature" });
      }

      const body =
        typeof req.body === "object" && !Buffer.isBuffer(req.body)
          ? req.body
          : JSON.parse(rawBody);

      const phoneNumberId =
        body?.entry?.[0]?.changes?.[0]?.value?.metadata?.phone_number_id;
      let tenantId: string | undefined;

      if (phoneNumberId) {
        const integration =
          await whatsappRepository.findIntegrationByPhoneNumber(phoneNumberId);
        tenantId = integration?.tenantId;
      }

      if (tenantId) {
        await processWebhookEvent(tenantId, body);
      }

      res.sendStatus(200);
    } catch (error) {
      next(error);
    }
  }
}
