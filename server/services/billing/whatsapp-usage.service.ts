/**
 * WhatsApp Usage Tracking & Billing Enforcement Service
 * Phase 2 - Enterprise Hardening
 * 
 * Responsibilities:
 * - Track monthly WhatsApp message usage per company
 * - Check subscription plan limits before sending messages
 * - Block sends when plan doesn't include WhatsApp or limit exceeded
 * - Notify admin when limits are approaching or exceeded
 */

import { storage } from "../../storage";
import { SubscriptionPlanModel } from "../../modules/subscription-plans/models";
import { CompanyModel } from "../../modules/companies/models";
import { SubscriptionModel } from "../../modules/subscriptions/models";

export interface BillingCheckResult {
  canSend: boolean;
  reason?: string;
  currentUsage: number;
  monthlyLimit: number;
  usagePercent: number;
}

export interface UsageStats {
  companyId: string;
  month: string;
  messagesSent: number;
  conversationsUsed: number;
  monthlyLimit: number;
  usagePercent: number;
  daysUntilReset: number;
  whatsappEnabled: boolean;
}

/**
 * Get the current month string in YYYY-MM format
 */
function getCurrentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Calculate days until the next month reset
 */
function getDaysUntilReset(): number {
  const now = new Date();
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const diffTime = nextMonth.getTime() - now.getTime();
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
}

/**
 * Get the subscription plan for a company
 */
async function getCompanySubscriptionPlan(companyId: string): Promise<{
  whatsappEnabled: boolean;
  whatsappMonthlyLimit: number;
} | null> {
  try {
    // Get company to find subscription
    const company = await CompanyModel.findOne({ id: companyId }).lean();
    if (!company) {
      return null;
    }

    // Get the subscription for this company
    const subscription = await SubscriptionModel.findOne({ companyId }).lean() as { planId?: number } | null;
    if (!subscription || !subscription.planId) {
      // Default to free tier if no subscription
      return {
        whatsappEnabled: false,
        whatsappMonthlyLimit: 0,
      };
    }

    // Get the plan details
    const plan = await SubscriptionPlanModel.findOne({ id: subscription.planId }).lean();
    if (!plan) {
      return {
        whatsappEnabled: false,
        whatsappMonthlyLimit: 0,
      };
    }

    return {
      whatsappEnabled: (plan as any).whatsappEnabled ?? false,
      whatsappMonthlyLimit: (plan as any).whatsappMonthlyLimit ?? 1000,
    };
  } catch (error) {
    console.error("[WhatsAppUsage] Error getting subscription plan:", error);
    return null;
  }
}

/**
 * Check if a company can send a WhatsApp message based on their plan and usage
 */
export async function checkBillingAccess(companyId: string): Promise<BillingCheckResult> {
  const month = getCurrentMonth();
  
  // Get current usage
  const usage = await storage.getWhatsAppUsage(companyId, month);
  const currentUsage = usage?.messagesSent ?? 0;
  
  // Get subscription plan
  const plan = await getCompanySubscriptionPlan(companyId);
  
  // If no plan found, allow with warning (graceful degradation)
  if (!plan) {
    return {
      canSend: true, // Allow sending but log warning
      reason: "subscription_unknown",
      currentUsage,
      monthlyLimit: -1,
      usagePercent: 0,
    };
  }

  // Check if WhatsApp is enabled for this plan
  if (!plan.whatsappEnabled) {
    return {
      canSend: false,
      reason: "whatsapp_not_in_plan",
      currentUsage,
      monthlyLimit: 0,
      usagePercent: 100,
    };
  }

  // Check usage against limit (-1 means unlimited)
  const monthlyLimit = plan.whatsappMonthlyLimit;
  if (monthlyLimit === -1) {
    return {
      canSend: true,
      currentUsage,
      monthlyLimit: -1,
      usagePercent: 0,
    };
  }

  const usagePercent = monthlyLimit > 0 ? Math.round((currentUsage / monthlyLimit) * 100) : 0;
  
  if (currentUsage >= monthlyLimit) {
    return {
      canSend: false,
      reason: "monthly_limit_exceeded",
      currentUsage,
      monthlyLimit,
      usagePercent,
    };
  }

  return {
    canSend: true,
    currentUsage,
    monthlyLimit,
    usagePercent,
  };
}

/**
 * Record a message send and increment usage counter
 */
export async function recordMessageSent(companyId: string, count: number = 1): Promise<void> {
  await storage.incrementWhatsAppUsage(companyId, count);
  
  // Check if we need to alert about usage thresholds
  const month = getCurrentMonth();
  const usage = await storage.getWhatsAppUsage(companyId, month);
  const plan = await getCompanySubscriptionPlan(companyId);
  
  if (usage && plan && plan.whatsappMonthlyLimit > 0) {
    const usagePercent = Math.round((usage.messagesSent / plan.whatsappMonthlyLimit) * 100);
    
    // Alert at 80% and 100% thresholds
    if (usagePercent === 80 || usagePercent === 100) {
      await alertUsageThreshold(companyId, usagePercent, usage.messagesSent, plan.whatsappMonthlyLimit);
    }
  }
}

/**
 * Alert admin when usage threshold is reached
 */
async function alertUsageThreshold(
  companyId: string,
  percent: number,
  current: number,
  limit: number
): Promise<void> {
  try {
    const { notificationService } = await import("../notifications/notification.service");
    
    const title = percent >= 100 
      ? "WhatsApp Monthly Limit Reached"
      : `WhatsApp Usage at ${percent}%`;
    
    const message = percent >= 100
      ? `Your company has reached the monthly WhatsApp message limit (${current}/${limit}). Messages will be blocked until next month.`
      : `Your company has used ${percent}% of the monthly WhatsApp message quota (${current}/${limit}).`;

    await notificationService.createNotification({
      companyId,
      userId: null,
      type: "WHATSAPP_USAGE_ALERT",
      title,
      message,
      priority: percent >= 100 ? "high" : "normal",
    });

    // Log audit event
    await storage.createIntegrationAuditLog({
      companyId,
      action: "usage_threshold_alert",
      performedBy: "system",
      details: { percent, current, limit },
    });
  } catch (error) {
    console.error("[WhatsAppUsage] Error sending usage alert:", error);
  }
}

/**
 * Get usage statistics for a company
 */
export async function getUsageStats(companyId: string): Promise<UsageStats> {
  const month = getCurrentMonth();
  const usage = await storage.getWhatsAppUsage(companyId, month);
  const plan = await getCompanySubscriptionPlan(companyId);
  
  const messagesSent = usage?.messagesSent ?? 0;
  const conversationsUsed = usage?.conversationsUsed ?? 0;
  const monthlyLimit = plan?.whatsappMonthlyLimit ?? 0;
  const whatsappEnabled = plan?.whatsappEnabled ?? false;
  
  const usagePercent = monthlyLimit > 0 ? Math.round((messagesSent / monthlyLimit) * 100) : 0;

  return {
    companyId,
    month,
    messagesSent,
    conversationsUsed,
    monthlyLimit,
    usagePercent,
    daysUntilReset: getDaysUntilReset(),
    whatsappEnabled,
  };
}

/**
 * Reset monthly usage for all companies (called by scheduler at start of each month)
 */
export async function resetMonthlyUsage(): Promise<{ companiesReset: number }> {
  const previousMonth = new Date();
  previousMonth.setMonth(previousMonth.getMonth() - 1);
  const month = `${previousMonth.getFullYear()}-${String(previousMonth.getMonth() + 1).padStart(2, '0')}`;
  
  // Note: In production, this would iterate through all companies
  // For now, we just return the count as usage is per-company and auto-creates
  console.log(`[WhatsAppUsage] Monthly usage reset triggered for month: ${month}`);
  
  return { companiesReset: 0 };
}

/**
 * Billing gate middleware - wraps message sending with billing check
 */
export async function withBillingGate<T>(
  companyId: string,
  sendFn: () => Promise<T>
): Promise<{ success: boolean; result?: T; blocked?: boolean; reason?: string }> {
  const billingCheck = await checkBillingAccess(companyId);
  
  if (!billingCheck.canSend) {
    // Log the blocked attempt
    await storage.createIntegrationAuditLog({
      companyId,
      action: "message_blocked_billing",
      performedBy: "system",
      details: {
        reason: billingCheck.reason,
        currentUsage: billingCheck.currentUsage,
        monthlyLimit: billingCheck.monthlyLimit,
      },
    });

    return {
      success: false,
      blocked: true,
      reason: billingCheck.reason,
    };
  }

  // Execute the send function
  const result = await sendFn();
  
  // Record the usage
  await recordMessageSent(companyId, 1);

  return {
    success: true,
    result,
  };
}

export const whatsappUsageService = {
  checkBillingAccess,
  recordMessageSent,
  getUsageStats,
  resetMonthlyUsage,
  withBillingGate,
};
