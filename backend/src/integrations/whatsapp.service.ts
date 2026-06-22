import { WhatsAppLogStatus } from "@prisma/client";
import { whatsappRepository } from "./whatsapp.repository";
import logger from "../common/logger";

/** Legacy storage adapter for ported WhatsApp service */
const storage = {
  getWhatsAppIntegration: (tenantId: string) =>
    whatsappRepository.getIntegration(tenantId),
  upsertWhatsAppIntegration: (
    data: Record<string, unknown>,
    tenantId: string,
  ) => whatsappRepository.upsertIntegration(tenantId, data as any),
  deleteWhatsAppIntegration: (tenantId: string) =>
    whatsappRepository.deleteIntegration(tenantId),
  createWhatsAppMessageLog: (log: {
    companyId: string;
    employeeId?: string | null;
    eventType: string;
    payload?: unknown;
    apiResponse?: unknown;
    metaMessageId?: string | null;
    status: string;
    error?: string | null;
    retries?: number;
  }) =>
    whatsappRepository.createMessageLog({
      tenantId: log.companyId,
      employeeId: log.employeeId != null ? String(log.employeeId) : null,
      eventType: log.eventType,
      payload: log.payload,
      apiResponse: log.apiResponse,
      metaMessageId: log.metaMessageId,
      status: log.status as WhatsAppLogStatus,
      error: log.error,
      retries: log.retries,
    }),
  updateWhatsAppMessageLog: (
    id: string,
    updates: Record<string, unknown>,
  ) => whatsappRepository.updateMessageLog(id, updates as any),
  findWhatsAppLogByMetaMessageId: (metaMessageId: string) =>
    whatsappRepository.findLogByMetaMessageId(metaMessageId),
  updateWhatsAppIntegrationWebhookEvent: (tenantId: string) =>
    whatsappRepository.updateIntegrationWebhookEvent(tenantId),
  getWhatsAppUsage: (tenantId: string, month: string) =>
    whatsappRepository.getUsage(tenantId, month),
  incrementWhatsAppUsage: (tenantId: string, count: number) =>
    whatsappRepository.incrementUsage(tenantId, count),
  createIntegrationAuditLog: (data: {
    companyId: string;
    action: string;
    performedBy?: string | null;
    details?: unknown;
    ipAddress?: string | null;
  }) =>
    whatsappRepository.createAuditLog({
      tenantId: data.companyId,
      action: data.action,
      performedBy: data.performedBy,
      details: data.details,
      ipAddress: data.ipAddress,
    }),
};

export type WhatsAppEventType = "clock_in" | "clock_out" | "missed" | "manual_edit" | string;

export interface WhatsAppSendInput {
  tenantId: string;
  companyId?: string;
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
  if (eventType === "manual_edit" && config.notifyManualOverride === false) return false;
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
  await whatsappRepository.createMessageLog({
    tenantId: params.companyId,
    eventType: params.eventType,
    payload: sanitizePayload(params.payload),
    apiResponse: params.apiResponse ?? null,
    status: params.status as WhatsAppLogStatus,
    retries: params.retries ?? 0,
  });
}

async function sendToMeta(
  config: any,
  payload: any,
  accessToken: string
): Promise<{ ok: boolean; status: number; data?: any; error?: string }> {
  const url = `https://graph.facebook.com/v24.0/${config.phoneNumber}/messages`;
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
    // Detect expired/invalid token errors specifically
    const metaErrorCode = data?.error?.code;
    const metaErrorSubcode = data?.error?.error_subcode;
    const metaErrorMsg = data?.error?.message || res.statusText;
    
    if (res.status === 401 || metaErrorCode === 190 || metaErrorSubcode === 463) {
      return {
        ok: false,
        status: res.status,
        data,
        error: `Access token expired or invalid. Update it in Settings → Integrations. (Meta: ${metaErrorMsg})`,
      };
    }
    return { ok: false, status: res.status, data, error: metaErrorMsg };
  }
  return { ok: true, status: res.status, data };
}

async function alertAdmin(tenantId: string, message: string) {
  try {
    logger.warn(`[WhatsApp] Admin alert (${tenantId}): ${message}`);
  } catch (err) {
    console.error("[WhatsApp] Failed to alert admin", err);
  }
}

export async function sendWhatsAppMessage(input: WhatsAppSendInput): Promise<WhatsAppSendResult> {
  const tenantId = String(input.tenantId || input.companyId || "").trim();
  const companyId = tenantId;
  if (!tenantId) {
    return { status: "failed", retries: 0, error: "tenantId is required" };
  }

  // Phase 4 - Billing Check (Enterprise Hardening)
  try {
    const { checkBillingAccess, recordMessageSent } = await import("./whatsapp-usage.service");
    const billingCheck = await checkBillingAccess(tenantId);
    
    if (!billingCheck.canSend) {
      await logWhatsAppMessage({
        companyId,
        eventType: input.eventType,
        payload: { ...input.payload, reason: billingCheck.reason },
        status: "skipped",
        retries: 0,
      });
      return { status: "skipped", retries: 0, error: billingCheck.reason };
    }
  } catch (billingError) {
    // Log but don't block - graceful degradation
    console.warn("[WhatsApp] Billing check failed, proceeding:", billingError);
  }

  // Phase 3 - Rate Limiting Check (Enterprise Hardening)
  try {
    const { getRateLimiter } = await import("./whatsapp-rate-limiter");
    const rateLimiter = getRateLimiter();
    const allowed = await rateLimiter.allow(companyId);
    
    if (!allowed) {
      await logWhatsAppMessage({
        companyId,
        eventType: input.eventType,
        payload: { ...input.payload, reason: "rate_limited" },
        status: "queued",
        retries: 0,
      });
      return { status: "queued", retries: 0, error: "Rate limit exceeded" };
    }
  } catch (rateLimitError) {
    // Log but don't block - graceful degradation
    console.warn("[WhatsApp] Rate limit check failed, proceeding:", rateLimitError);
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
    const missingFields = [];
    if (!accessToken) missingFields.push("access token");
    if (!phoneNumberId) missingFields.push("phone number ID");
    if (!groupJid) missingFields.push("group JID / recipient");
    
    await logWhatsAppMessage({
      companyId,
      eventType: input.eventType,
      payload: { ...input.payload, reason: "missing_config" },
      status: "failed",
      retries: 0,
      apiResponse: {
        error: `Missing: ${missingFields.join(", ")}`,
      },
    });
    return { status: "failed", retries: 0, error: `Missing WhatsApp configuration (${missingFields.join(", ")})` };
  }

  // Check if token is known to be expired before attempting to send
  if (config?.tokenExpiresAt) {
    const expiresAt = new Date(config.tokenExpiresAt);
    if (expiresAt.getTime() < Date.now()) {
      await logWhatsAppMessage({
        companyId,
        eventType: input.eventType,
        payload: { ...input.payload, reason: "token_expired" },
        status: "failed",
        retries: 0,
        apiResponse: {
          error: "Access token expired. Update it in Settings → Integrations.",
        },
      });
      return { status: "failed", retries: 0, error: "Access token expired. Update it in Settings → Integrations." };
    }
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
      // Extract meta message ID from response
      const metaMessageId = response.data?.messages?.[0]?.id || null;
      await storage.createWhatsAppMessageLog({
        companyId,
        employeeId: input.payload?.employeeId ?? null,
        eventType: input.eventType,
        payload: sanitizePayload(metaPayloadForLog),
        apiResponse: response.data,
        metaMessageId,
        status: "success",
        error: null,
        retries: attempt - 1,
      });
      
      // Phase 4 - Record usage after successful send (Enterprise Hardening)
      try {
        const { recordMessageSent } = await import("./whatsapp-usage.service");
        await recordMessageSent(companyId, 1);
      } catch (usageError) {
        console.warn("[WhatsApp] Usage recording failed:", usageError);
      }
      
      return { status: "sent", retries: attempt - 1, response: response.data };
    }

    lastError = response.error || "Unknown error";
    const backoffMs = 500 * Math.pow(2, attempt);
    await new Promise((resolve) => setTimeout(resolve, backoffMs));
  }

  await storage.createWhatsAppMessageLog({
    companyId,
    employeeId: input.payload?.employeeId ?? null,
    eventType: input.eventType,
    payload: sanitizePayload({ ...metaPayloadForLog, error: lastError }),
    apiResponse: { error: lastError },
    metaMessageId: null,
    status: "queued",
    error: lastError,
    retries: DEFAULT_MAX_RETRIES,
  });

  await alertAdmin(companyId, `WhatsApp delivery queued for retry. Reason: ${lastError}`);

  return { status: "queued", retries: DEFAULT_MAX_RETRIES, error: lastError };
}

export async function processQueuedWhatsAppMessages(limit: number = 50): Promise<number> {
  const queued = await whatsappRepository.getQueuedMessages(limit);

  let processed = 0;
  for (const entry of queued) {
    const retries = Number(entry.retries || 0);
    if (retries >= DEFAULT_QUEUE_RETRY_LIMIT) {
      await storage.updateWhatsAppMessageLog(entry.id, {
        status: "failed",
        apiResponse: { error: "Retry limit exceeded" },
        retries,
      });
      await alertAdmin(entry.tenantId, `WhatsApp retry limit exceeded for log ${entry.id}.`);
      continue;
    }

    const payloadObj =
      entry.payload && typeof entry.payload === "object" && !Array.isArray(entry.payload)
        ? (entry.payload as Record<string, unknown>)
        : {};
    const text = String(payloadObj.text || payloadObj.message || "");
    const eventType = entry.eventType || "unknown";
    const config = await storage.getWhatsAppIntegration(entry.tenantId);
    const accessToken = config?.accessToken || process.env.WHATSAPP_ACCESS_TOKEN || "";
    const phoneNumberId = config?.phoneNumber || process.env.WHATSAPP_PHONE_NUMBER_ID || "";
    const groupJid = config?.groupJid || "";

    if (!accessToken || !phoneNumberId || !groupJid) {
      await storage.updateWhatsAppMessageLog(entry.id, {
        status: "failed",
        retries: retries + 1,
        apiResponse: { error: "Missing WhatsApp configuration for retry" },
      });
      await alertAdmin(entry.tenantId, `WhatsApp retry failed: missing configuration (log ${entry.id}).`);
      continue;
    }

    const payloadToSend = buildMetaPayload(
      {
        tenantId: entry.tenantId,
        companyId: entry.tenantId,
        eventType,
        text,
        payload: payloadObj,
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
      await alertAdmin(entry.tenantId, `WhatsApp retry failed for log ${entry.id}: ${response.error || "Unknown error"}.`);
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

// ============================================================================
// TEST CONNECTION
// ============================================================================

export interface TestConnectionResult {
  success: boolean;
  message: string;
  details?: {
    phoneNumberId?: string;
    businessAccountId?: string;
    accessTokenValid?: boolean;
    groupJidValid?: boolean;
  };
  error?: string;
}

export async function testWhatsAppConnection(
  companyId: string,
  overrideConfig?: {
    accessToken?: string;
    phoneNumber?: string;
    businessAccountId?: string;
    groupJid?: string;
  }
): Promise<TestConnectionResult> {
  try {
    const config = await storage.getWhatsAppIntegration(companyId);
    
    const accessToken = overrideConfig?.accessToken || config?.accessToken || "";
    const phoneNumberId = overrideConfig?.phoneNumber || config?.phoneNumber || "";
    const groupJid = overrideConfig?.groupJid || config?.groupJid || "";
    const businessAccountId = overrideConfig?.businessAccountId || config?.businessAccountId || "";

    // Check required fields
    if (!accessToken) {
      return {
        success: false,
        message: "Access token is required",
        error: "MISSING_ACCESS_TOKEN",
      };
    }
    if (!phoneNumberId) {
      return {
        success: false,
        message: "Phone Number ID is required",
        error: "MISSING_PHONE_NUMBER_ID",
      };
    }
    if (!groupJid) {
      return {
        success: false,
        message: "Group JID / Recipient number is required",
        error: "MISSING_GROUP_JID",
      };
    }

    // Test the access token by fetching phone number details
    const phoneInfoUrl = `https://graph.facebook.com/v24.0/${phoneNumberId}`;
    const phoneInfoRes = await fetch(phoneInfoUrl, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (!phoneInfoRes.ok) {
      const errorData = (await phoneInfoRes.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      return {
        success: false,
        message: "Invalid access token or phone number ID",
        error: errorData?.error?.message || `HTTP ${phoneInfoRes.status}`,
        details: {
          accessTokenValid: false,
        },
      };
    }

    // Send a test message using the hello_world template
    // (Meta test numbers require approved templates, not arbitrary text)
    const testPayload = {
      messaging_product: "whatsapp",
      to: groupJid,
      type: "template",
      template: {
        name: "hello_world",
        language: { code: "en_US" },
      },
    };

    const sendUrl = `https://graph.facebook.com/v24.0/${phoneNumberId}/messages`;
    const sendRes = await fetch(sendUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(testPayload),
    });

    const sendData = (await sendRes.json().catch(() => ({}))) as {
      error?: { message?: string };
    };

    if (!sendRes.ok) {
      return {
        success: false,
        message: "Failed to send test message",
        error: sendData?.error?.message || `HTTP ${sendRes.status}`,
        details: {
          phoneNumberId,
          businessAccountId: businessAccountId || undefined,
          accessTokenValid: true,
          groupJidValid: false,
        },
      };
    }

    return {
      success: true,
      message: "Connection successful! Test message sent.",
      details: {
        phoneNumberId,
        businessAccountId: businessAccountId || undefined,
        accessTokenValid: true,
        groupJidValid: true,
      },
    };
  } catch (err: any) {
    return {
      success: false,
      message: "Connection test failed",
      error: err?.message || "Unknown error",
    };
  }
}

// ============================================================================
// WEBHOOK VERIFICATION
// ============================================================================

import crypto, { timingSafeEqual } from "crypto";

/**
 * Verify webhook signature using timing-safe comparison (Phase 7 - Security Hardening)
 * Prevents timing attacks by using constant-time comparison
 */
export function verifyWebhookSignature(
  payload: string,
  signature: string,
  appSecret: string
): boolean {
  if (!signature || !appSecret) {
    return false;
  }
  try {
    const expectedSignature = `sha256=${crypto
      .createHmac("sha256", appSecret)
      .update(payload)
      .digest("hex")}`;
    
    // Ensure both strings are same length for timing-safe comparison
    if (signature.length !== expectedSignature.length) {
      return false;
    }
    
    // Use timing-safe comparison to prevent timing attacks
    const signatureBuffer = Buffer.from(signature, "utf8");
    const expectedBuffer = Buffer.from(expectedSignature, "utf8");
    
    return timingSafeEqual(signatureBuffer, expectedBuffer);
  } catch {
    return false;
  }
}

/**
 * Validate webhook request IP against Meta's known IP ranges
 * Phase 7 - Security Hardening
 */
export function validateWebhookIP(
  clientIP: string,
  allowedIps?: string[] | null
): boolean {
  // If no allowlist configured, allow all (graceful degradation)
  if (!allowedIps || allowedIps.length === 0) {
    return true;
  }

  // Normalize IP address
  const normalizedIP = clientIP.replace(/^::ffff:/, "");

  // Check exact match
  if (allowedIps.includes(normalizedIP)) {
    return true;
  }

  // Check CIDR ranges (basic implementation)
  for (const allowed of allowedIps) {
    if (allowed.includes("/")) {
      // CIDR notation - basic check
      const [network] = allowed.split("/");
      if (normalizedIP.startsWith(network.replace(/\.\d+$/, ""))) {
        return true;
      }
    }
  }

  return false;
}

// Meta's official IP ranges for WhatsApp webhooks (as of 2024)
// These should be periodically updated from Meta's documentation
export const META_WEBHOOK_IP_RANGES = [
  "157.240.0.0/17",
  "185.60.216.0/22",
  "185.89.218.0/23",
  "66.220.144.0/20",
  "69.63.176.0/20",
  "69.171.224.0/19",
  "74.119.76.0/22",
  "173.252.64.0/18",
  "204.15.20.0/22",
];

// ============================================================================
// WEBHOOK EVENT PROCESSING
// ============================================================================

export interface WebhookEventResult {
  processed: boolean;
  updates: number;
  errors: string[];
}

export async function processWebhookEvent(
  companyId: string,
  webhookBody: any
): Promise<WebhookEventResult> {
  const result: WebhookEventResult = {
    processed: false,
    updates: 0,
    errors: [],
  };

  try {
    // Update last webhook event timestamp
    await storage.updateWhatsAppIntegrationWebhookEvent(companyId);

    // Process statuses from the webhook
    const entry = webhookBody?.entry?.[0];
    const changes = entry?.changes || [];

    for (const change of changes) {
      const value = change?.value;
      if (!value) continue;

      // Process message status updates
      const statuses = value?.statuses || [];
      for (const status of statuses) {
        const metaMessageId = status?.id;
        const deliveryStatus = status?.status; // sent, delivered, read, failed
        const timestamp = status?.timestamp;
        const errorInfo = status?.errors?.[0];

        if (!metaMessageId) continue;

        // Find the log entry by meta message ID
        const logEntry = await storage.findWhatsAppLogByMetaMessageId(metaMessageId);
        if (!logEntry) {
          // Try to find by looking at apiResponse.messages[0].id
          continue;
        }

        // Update the log entry with delivery status
        const updateData: any = {
          apiResponse: {
            ...(typeof logEntry.apiResponse === "object" && logEntry.apiResponse
              ? (logEntry.apiResponse as Record<string, unknown>)
              : {}),
            deliveryStatus,
            deliveredAt: timestamp ? new Date(Number(timestamp) * 1000) : new Date(),
          },
        };

        if (deliveryStatus === "failed" && errorInfo) {
          updateData.status = "failed";
          updateData.error = errorInfo.message || "Delivery failed";
        }

        await storage.updateWhatsAppMessageLog(logEntry.id, updateData);
        result.updates++;
      }
    }

    result.processed = true;
  } catch (err: any) {
    result.errors.push(err?.message || "Unknown error processing webhook");
  }

  return result;
}

// ============================================================================
// ENHANCED LOG CREATION WITH META MESSAGE ID
// ============================================================================

export async function logWhatsAppMessageEnhanced(params: {
  companyId: string;
  employeeId?: number | null;
  eventType: string;
  payload?: any;
  apiResponse?: any;
  metaMessageId?: string | null;
  status: "success" | "failed" | "queued" | "skipped";
  error?: string | null;
  retries?: number;
}): Promise<void> {
  await storage.createWhatsAppMessageLog({
    companyId: params.companyId,
    employeeId: params.employeeId != null ? String(params.employeeId) : null,
    eventType: params.eventType,
    payload: sanitizePayload(params.payload),
    apiResponse: params.apiResponse ?? null,
    metaMessageId: params.metaMessageId ?? null,
    status: params.status,
    error: params.error ?? null,
    retries: params.retries ?? 0,
  });
}
