import { storage } from "../../storage";

export type WhatsAppEventType = "clock_in" | "clock_out" | "missed" | "manual_edit" | string;

export interface WhatsAppSendInput {
  companyId: string;
  eventType: WhatsAppEventType;
  text: string;
  payload?: any;
  template?: {
    name: string;
    language?: { code: string };
    components?: any[];
  };
}

export interface WhatsAppSendResult {
  status: "sent" | "queued" | "skipped" | "failed";
  retries: number;
  response?: any;
  error?: string;
}

const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_QUEUE_RETRY_LIMIT = 5;

function shouldNotify(eventType: string, config: any): boolean {
  if (!config?.enabled) return false;
  if (eventType === "clock_in" && config.notifyClockIn === false) return false;
  if (eventType === "clock_out" && config.notifyClockOut === false) return false;
  if (eventType === "missed" && config.notifyMissed === false) return false;
  return true;
}

function buildMetaPayload(input: WhatsAppSendInput, config: any) {
  if (input.template && config?.templateApproved) {
    return {
      messaging_product: "whatsapp",
      to: config.groupJid,
      type: "template",
      template: {
        name: input.template.name,
        language: input.template.language ?? { code: "en_US" },
        components: input.template.components ?? [],
      },
    };
  }

  return {
    messaging_product: "whatsapp",
    to: config.groupJid,
    type: "text",
    text: { body: input.text },
  };
}

function maskSecret(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = String(value);
  if (trimmed.length <= 4) return "*".repeat(trimmed.length);
  return `${trimmed.slice(0, 2)}***${trimmed.slice(-2)}`;
}

function sanitizePayload(payload: any): any {
  if (!payload) return payload;
  const clone = { ...payload };
  if (clone.accessToken) {
    clone.accessToken = maskSecret(clone.accessToken);
  }
  return clone;
}

async function logWhatsAppMessage(params: {
  companyId: string;
  eventType: string;
  payload?: any;
  apiResponse?: any;
  status: "success" | "failed" | "queued" | "skipped";
  retries?: number;
}) {
  await storage.createWhatsAppMessageLog({
    companyId: params.companyId,
    eventType: params.eventType,
    payload: sanitizePayload(params.payload),
    apiResponse: params.apiResponse ?? null,
    status: params.status,
    retries: params.retries ?? 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

async function sendToMeta(
  config: any,
  payload: any,
  accessToken: string
): Promise<{ ok: boolean; status: number; data?: any; error?: string }> {
  const url = `https://graph.facebook.com/v19.0/${config.phoneNumber}/messages`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });

  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (_err) {
    data = { raw: text };
  }

  if (!res.ok) {
    return { ok: false, status: res.status, data, error: data?.error?.message || res.statusText };
  }
  return { ok: true, status: res.status, data };
}

async function alertAdmin(companyId: string, message: string) {
  try {
    const { notificationService } = await import("../notifications/notification.service");
    await notificationService.createNotification({
      companyId,
      userId: null,
      type: "WHATSAPP_FAILURE",
      title: "WhatsApp Delivery Failure",
      message,
      priority: "high",
    });
  } catch (err) {
    console.error("[WhatsApp] Failed to alert admin", err);
  }
}

export async function sendWhatsAppMessage(input: WhatsAppSendInput): Promise<WhatsAppSendResult> {
  const companyId = String(input.companyId || "").trim();
  if (!companyId) {
    return { status: "failed", retries: 0, error: "companyId is required" };
  }

  const config = await storage.getWhatsAppIntegration(companyId);
  const accessToken = config?.accessToken || process.env.WHATSAPP_ACCESS_TOKEN || "";
  const phoneNumberId = config?.phoneNumber || process.env.WHATSAPP_PHONE_NUMBER_ID || "";
  const groupJid = config?.groupJid || "";
  const baseConfig = config || {};

  const readyConfig = {
    ...baseConfig,
    phoneNumber: phoneNumberId,
    groupJid,
  };

  if (!shouldNotify(input.eventType, readyConfig)) {
    await logWhatsAppMessage({
      companyId,
      eventType: input.eventType,
      payload: { ...input.payload, reason: "disabled" },
      status: "skipped",
      retries: 0,
    });
    return { status: "skipped", retries: 0 };
  }

  if (!accessToken || !phoneNumberId || !groupJid) {
    await logWhatsAppMessage({
      companyId,
      eventType: input.eventType,
      payload: { ...input.payload, reason: "missing_config" },
      status: "failed",
      retries: 0,
      apiResponse: {
        error: "Missing access token, phone number id, or group JID",
      },
    });
    return { status: "failed", retries: 0, error: "Missing WhatsApp configuration" };
  }

  const payload = buildMetaPayload(input, readyConfig);
  const metaPayloadForLog = {
    ...input.payload,
    text: input.text,
    to: groupJid,
    phoneNumberId,
    messageType: payload.type,
  };

  let attempt = 0;
  let lastError = "";
  while (attempt < DEFAULT_MAX_RETRIES) {
    attempt++;
    const response = await sendToMeta(readyConfig, payload, accessToken);
    if (response.ok) {
      await logWhatsAppMessage({
        companyId,
        eventType: input.eventType,
        payload: metaPayloadForLog,
        apiResponse: response.data,
        status: "success",
        retries: attempt - 1,
      });
      return { status: "sent", retries: attempt - 1, response: response.data };
    }

    lastError = response.error || "Unknown error";
    const backoffMs = 500 * Math.pow(2, attempt);
    await new Promise((resolve) => setTimeout(resolve, backoffMs));
  }

  await logWhatsAppMessage({
    companyId,
    eventType: input.eventType,
    payload: { ...metaPayloadForLog, error: lastError },
    apiResponse: { error: lastError },
    status: "queued",
    retries: DEFAULT_MAX_RETRIES,
  });

  await alertAdmin(companyId, `WhatsApp delivery queued for retry. Reason: ${lastError}`);

  return { status: "queued", retries: DEFAULT_MAX_RETRIES, error: lastError };
}

export async function processQueuedWhatsAppMessages(limit: number = 50): Promise<number> {
  const mongoose = await import("mongoose");
  const WhatsAppMessageLogModel = mongoose.model("WhatsAppMessageLog");

  const queued = (await WhatsAppMessageLogModel.find({ status: "queued" })
    .sort({ createdAt: 1 })
    .limit(limit)
    .lean()) as any[];

  let processed = 0;
  for (const entry of queued) {
    const retries = Number(entry.retries || 0);
    if (retries >= DEFAULT_QUEUE_RETRY_LIMIT) {
      await storage.updateWhatsAppMessageLog(entry.id, {
        status: "failed",
        apiResponse: { error: "Retry limit exceeded" },
        retries,
      });
      await alertAdmin(entry.companyId, `WhatsApp retry limit exceeded for log ${entry.id}.`);
      continue;
    }

    const payload = entry.payload || {};
    const text = payload.text || payload.message || "";
    const eventType = entry.eventType || "unknown";
    const config = await storage.getWhatsAppIntegration(entry.companyId);
    const accessToken = config?.accessToken || process.env.WHATSAPP_ACCESS_TOKEN || "";
    const phoneNumberId = config?.phoneNumber || process.env.WHATSAPP_PHONE_NUMBER_ID || "";
    const groupJid = config?.groupJid || "";

    if (!accessToken || !phoneNumberId || !groupJid) {
      await storage.updateWhatsAppMessageLog(entry.id, {
        status: "failed",
        retries: retries + 1,
        apiResponse: { error: "Missing WhatsApp configuration for retry" },
      });
      await alertAdmin(entry.companyId, `WhatsApp retry failed: missing configuration (log ${entry.id}).`);
      continue;
    }

    const payloadToSend = buildMetaPayload(
      {
        companyId: entry.companyId,
        eventType,
        text,
        payload,
      },
      { ...(config || {}), phoneNumber: phoneNumberId, groupJid }
    );

    const response = await sendToMeta(
      { ...(config || {}), phoneNumber: phoneNumberId, groupJid },
      payloadToSend,
      accessToken
    );

    if (response.ok) {
      await storage.updateWhatsAppMessageLog(entry.id, {
        status: "success",
        retries: retries + 1,
        apiResponse: response.data,
      });
    } else {
      await storage.updateWhatsAppMessageLog(entry.id, {
        status: "queued",
        retries: retries + 1,
        apiResponse: { error: response.error || "Retry failed", data: response.data },
      });
      await alertAdmin(entry.companyId, `WhatsApp retry failed for log ${entry.id}: ${response.error || "Unknown error"}.`);
    }

    processed++;
  }

  return processed;
}

export function startWhatsAppQueueScheduler(intervalMs: number = 60 * 1000): void {
  setInterval(() => {
    processQueuedWhatsAppMessages().catch((err) => {
      console.error("[WhatsApp] Queue processing error", err);
    });
  }, intervalMs);
}

export function formatClockInMessage(params: {
  name: string;
  time: string;
  date: string;
  department?: string | null;
}): string {
  return [
    "🟢 Clock In",
    "",
    `Employee: ${params.name}`,
    `Time: ${params.time}`,
    `Date: ${params.date}`,
    `Department: ${params.department || "N/A"}`,
  ].join("\n");
}

export function formatClockOutMessage(params: {
  name: string;
  hours: string;
}): string {
  return [
    "🔴 Clock Out",
    "",
    `Employee: ${params.name}`,
    `Hours: ${params.hours}`,
  ].join("\n");
}

export function formatMissedPunchMessage(params: {
  name: string;
  shiftEnd: string;
}): string {
  return [
    "⚠️ Missed Punch",
    "",
    `Employee: ${params.name}`,
    `Shift End: ${params.shiftEnd}`,
    "Action Required",
  ].join("\n");
}

export function formatManualEditMessage(params: {
  name: string;
  date: string;
  reason?: string;
}): string {
  return [
    "📝 Manual Attendance Edit",
    "",
    `Employee: ${params.name}`,
    `Date: ${params.date}`,
    params.reason ? `Reason: ${params.reason}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}
