/**
 * WhatsApp Alert Service
 * Phase 4 & 5 - Enterprise Hardening
 * 
 * Responsibilities:
 * - Detect and alert on consecutive webhook failures
 * - Alert on no webhook received in 24 hours
 * - Alert on token expiring within 3 days
 * - Alert on monthly limit at 80% and 100%
 * - Alert on webhook signature mismatch
 * - Multi-channel notifications: in-app, email, optional Slack
 */

import { storage } from "../../storage";
import { emailService } from "../email-service";

export interface AlertTrigger {
  type: AlertType;
  companyId: string;
  details?: any;
}

export type AlertType =
  | "consecutive_failures"
  | "no_webhook_24h"
  | "token_expiring"
  | "token_expired"
  | "usage_80_percent"
  | "usage_100_percent"
  | "webhook_signature_mismatch"
  | "rate_limit_exceeded"
  | "send_failure";

interface AlertConfig {
  consecutiveFailureThreshold: number;
  webhookSilenceHours: number;
  tokenExpiryWarningDays: number;
}

const DEFAULT_CONFIG: AlertConfig = {
  consecutiveFailureThreshold: 3,
  webhookSilenceHours: 24,
  tokenExpiryWarningDays: 3,
};

// In-memory deduplication cache to prevent alert spam
const alertDedupeCache: Map<string, number> = new Map();
const DEDUPE_WINDOW_MS = 60 * 60 * 1000; // 1 hour deduplication window

/**
 * Generate a deduplication key for alerts
 */
function getDedupeKey(companyId: string, alertType: AlertType): string {
  return `${companyId}:${alertType}`;
}

/**
 * Check if an alert should be sent (deduplication)
 */
function shouldSendAlert(companyId: string, alertType: AlertType): boolean {
  const key = getDedupeKey(companyId, alertType);
  const lastSent = alertDedupeCache.get(key);
  
  if (lastSent && Date.now() - lastSent < DEDUPE_WINDOW_MS) {
    return false;
  }
  
  alertDedupeCache.set(key, Date.now());
  return true;
}

/**
 * Send in-app notification
 */
async function sendInAppAlert(
  companyId: string,
  title: string,
  message: string,
  priority: "normal" | "high" = "normal"
): Promise<void> {
  try {
    const { notificationService } = await import("../notifications/notification.service");
    await notificationService.createNotification({
      companyId,
      userId: null, // Company-wide notification
      type: "WHATSAPP_ALERT",
      title,
      message,
      priority,
    });
  } catch (error) {
    console.error("[WhatsAppAlert] Failed to send in-app notification:", error);
  }
}

/**
 * Send email alert to company admins
 */
async function sendEmailAlert(
  companyId: string,
  subject: string,
  body: string
): Promise<void> {
  try {
    // Get company admin users
    const admins = await storage.getUsersByCompanyId(companyId);
    const adminEmails = admins
      .filter((u: any) => u.role?.toLowerCase().includes("admin"))
      .map((u: any) => u.email)
      .filter(Boolean);

    if (adminEmails.length === 0) {
      console.warn(`[WhatsAppAlert] No admin emails found for company ${companyId}`);
      return;
    }

    for (const email of adminEmails) {
      await emailService.sendEmail({
        to: email,
        subject: `[StaffSynth] ${subject}`,
        text: body,
        html: `<div style="font-family: Arial, sans-serif; padding: 20px;">
          <h2 style="color: #dc2626;">${subject}</h2>
          <p>${body.replace(/\n/g, "<br>")}</p>
          <hr>
          <p style="color: #6b7280; font-size: 12px;">
            This is an automated alert from StaffSynth WhatsApp Integration.
          </p>
        </div>`,
      });
    }
  } catch (error) {
    console.error("[WhatsAppAlert] Failed to send email alert:", error);
  }
}

/**
 * Send Slack webhook notification (optional)
 */
async function sendSlackAlert(
  title: string,
  message: string,
  isError: boolean = true
): Promise<void> {
  const slackWebhookUrl = process.env.SLACK_WEBHOOK_URL;
  if (!slackWebhookUrl) {
    return;
  }

  try {
    await fetch(slackWebhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: `${isError ? "🚨" : "⚠️"} *${title}*\n${message}`,
        blocks: [
          {
            type: "header",
            text: {
              type: "plain_text",
              text: `${isError ? "🚨" : "⚠️"} ${title}`,
            },
          },
          {
            type: "section",
            text: {
              type: "mrkdwn",
              text: message,
            },
          },
          {
            type: "context",
            elements: [
              {
                type: "mrkdwn",
                text: `*Time:* ${new Date().toISOString()} | *Source:* StaffSynth WhatsApp Integration`,
              },
            ],
          },
        ],
      }),
    });
  } catch (error) {
    console.error("[WhatsAppAlert] Failed to send Slack alert:", error);
  }
}

/**
 * Trigger an alert
 */
export async function triggerAlert(trigger: AlertTrigger): Promise<void> {
  const { type, companyId, details } = trigger;

  // Check deduplication
  if (!shouldSendAlert(companyId, type)) {
    console.log(`[WhatsAppAlert] Alert deduplicated: ${type} for company ${companyId}`);
    return;
  }

  // Log the alert
  await storage.createIntegrationAuditLog({
    companyId,
    action: `alert_${type}`,
    performedBy: "system",
    details,
  });

  let title: string;
  let message: string;
  let isHighPriority = false;

  switch (type) {
    case "consecutive_failures":
      title = "WhatsApp Webhook Failures Detected";
      message = `${details?.count || 3} consecutive webhook failures detected. Please check your WhatsApp integration settings.`;
      isHighPriority = true;
      break;

    case "no_webhook_24h":
      title = "WhatsApp Webhook Inactive";
      message = "No webhook events received in the last 24 hours. This may indicate a configuration issue with Meta.";
      isHighPriority = true;
      break;

    case "token_expiring":
      title = "WhatsApp Token Expiring Soon";
      message = `Your WhatsApp access token will expire in ${details?.daysLeft || 3} days. Please rotate your token to avoid service interruption.`;
      break;

    case "token_expired":
      title = "WhatsApp Token Expired";
      message = "Your WhatsApp access token has expired. WhatsApp notifications are currently disabled.";
      isHighPriority = true;
      break;

    case "usage_80_percent":
      title = "WhatsApp Usage at 80%";
      message = `Your company has used 80% of the monthly WhatsApp message quota (${details?.current}/${details?.limit}).`;
      break;

    case "usage_100_percent":
      title = "WhatsApp Monthly Limit Reached";
      message = `Your company has reached the monthly WhatsApp message limit (${details?.limit}). Messages will be blocked until next month.`;
      isHighPriority = true;
      break;

    case "webhook_signature_mismatch":
      title = "WhatsApp Webhook Security Alert";
      message = "A webhook request with an invalid signature was received. This may indicate a security issue.";
      isHighPriority = true;
      break;

    case "rate_limit_exceeded":
      title = "WhatsApp Rate Limit Exceeded";
      message = "Message sending rate limit exceeded. Some messages have been queued for later delivery.";
      break;

    case "send_failure":
      title = "WhatsApp Message Delivery Failed";
      message = `Failed to deliver message after multiple retries. Error: ${details?.error || "Unknown error"}`;
      break;

    default:
      title = "WhatsApp Integration Alert";
      message = `An alert was triggered: ${type}`;
  }

  // Send alerts through all channels
  await Promise.all([
    sendInAppAlert(companyId, title, message, isHighPriority ? "high" : "normal"),
    sendEmailAlert(companyId, title, message),
    sendSlackAlert(title, `*Company:* ${companyId}\n${message}`, isHighPriority),
  ]);
}

/**
 * Check for webhook silence (no webhook in 24 hours)
 */
export async function checkWebhookSilence(companyId: string): Promise<boolean> {
  const integration = await storage.getWhatsAppIntegration(companyId);
  if (!integration?.enabled) {
    return false;
  }

  const lastWebhook = integration.lastWebhookEvent;
  if (!lastWebhook) {
    // No webhook ever received - check if integration is new (< 24h old)
    if (integration.createdAt) {
      const hoursSinceCreation = (Date.now() - new Date(integration.createdAt).getTime()) / (1000 * 60 * 60);
      if (hoursSinceCreation > DEFAULT_CONFIG.webhookSilenceHours) {
        await triggerAlert({
          type: "no_webhook_24h",
          companyId,
          details: { hoursSinceCreation },
        });
        return true;
      }
    }
    return false;
  }

  const hoursSinceLastWebhook = (Date.now() - new Date(lastWebhook).getTime()) / (1000 * 60 * 60);
  
  if (hoursSinceLastWebhook > DEFAULT_CONFIG.webhookSilenceHours) {
    await triggerAlert({
      type: "no_webhook_24h",
      companyId,
      details: { hoursSinceLastWebhook },
    });
    return true;
  }

  return false;
}

/**
 * Check for token expiry
 */
export async function checkTokenExpiry(companyId: string): Promise<boolean> {
  const integration = await storage.getWhatsAppIntegration(companyId);
  if (!integration?.enabled || !integration.tokenExpiresAt) {
    return false;
  }

  const expiresAt = new Date(integration.tokenExpiresAt);
  const now = new Date();
  const daysUntilExpiry = (expiresAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24);

  if (daysUntilExpiry <= 0) {
    await triggerAlert({
      type: "token_expired",
      companyId,
      details: { expiredAt: integration.tokenExpiresAt },
    });
    return true;
  }

  if (daysUntilExpiry <= DEFAULT_CONFIG.tokenExpiryWarningDays) {
    await triggerAlert({
      type: "token_expiring",
      companyId,
      details: { daysLeft: Math.ceil(daysUntilExpiry) },
    });
    return true;
  }

  return false;
}

/**
 * Check for consecutive webhook failures
 */
export async function checkConsecutiveFailures(companyId: string): Promise<boolean> {
  const failureCount = await storage.getConsecutiveWebhookFailures(companyId);
  
  if (failureCount >= DEFAULT_CONFIG.consecutiveFailureThreshold) {
    await triggerAlert({
      type: "consecutive_failures",
      companyId,
      details: { count: failureCount },
    });
    return true;
  }

  return false;
}

/**
 * Record a webhook failure and check for alerts
 */
export async function recordWebhookFailure(
  companyId: string,
  error: string,
  payload?: any
): Promise<void> {
  await storage.createWebhookFailure({
    companyId,
    error,
    payload,
    retryCount: 0,
    lastAttemptAt: new Date(),
    resolved: false,
  });

  // Check if we should alert
  await checkConsecutiveFailures(companyId);
}

/**
 * Record webhook success and resolve any pending failures
 */
export async function recordWebhookSuccess(companyId: string): Promise<void> {
  const failures = await storage.getUnresolvedWebhookFailures(companyId);
  
  for (const failure of failures) {
    await storage.resolveWebhookFailure(failure.id);
  }
}

/**
 * Cleanup old deduplication cache entries
 */
function cleanupDedupeCache(): void {
  const now = Date.now();
  for (const [key, timestamp] of alertDedupeCache.entries()) {
    if (now - timestamp > DEDUPE_WINDOW_MS) {
      alertDedupeCache.delete(key);
    }
  }
}

// Run cleanup every 30 minutes
setInterval(cleanupDedupeCache, 30 * 60 * 1000);

export const whatsappAlertService = {
  triggerAlert,
  checkWebhookSilence,
  checkTokenExpiry,
  checkConsecutiveFailures,
  recordWebhookFailure,
  recordWebhookSuccess,
};
