import { prisma } from "../services/prisma.service";
import { whatsappRepository } from "./whatsapp.repository";
import { subscriptionService } from "../../modules/subscriptions/subscription.service";

export interface BillingCheckResult {
  canSend: boolean;
  reason?: string;
  currentUsage: number;
  monthlyLimit: number;
  usagePercent: number;
}

export interface UsageStats {
  tenantId: string;
  month: string;
  messagesSent: number;
  conversationsUsed: number;
  monthlyLimit: number;
  usagePercent: number;
  daysUntilReset: number;
  whatsappEnabled: boolean;
}

function getCurrentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function getDaysUntilReset(): number {
  const now = new Date();
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return Math.ceil((nextMonth.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

async function getTenantSubscriptionPlan(tenantId: string) {
  const status = await subscriptionService.checkSubscriptionStatus(tenantId);
  if (!status.plan) {
    return { whatsappEnabled: false, whatsappMonthlyLimit: 0 };
  }
  return {
    whatsappEnabled: status.plan.whatsappEnabled ?? false,
    whatsappMonthlyLimit: status.plan.whatsappMonthlyLimit ?? 1000,
  };
}

export async function checkBillingAccess(
  tenantId: string,
): Promise<BillingCheckResult> {
  const month = getCurrentMonth();
  const usage = await whatsappRepository.getUsage(tenantId, month);
  const currentUsage = usage?.messagesSent ?? 0;
  const plan = await getTenantSubscriptionPlan(tenantId);

  if (!plan) {
    return {
      canSend: true,
      reason: "subscription_unknown",
      currentUsage,
      monthlyLimit: -1,
      usagePercent: 0,
    };
  }

  if (!plan.whatsappEnabled) {
    return {
      canSend: false,
      reason: "whatsapp_not_in_plan",
      currentUsage,
      monthlyLimit: 0,
      usagePercent: 100,
    };
  }

  const monthlyLimit = plan.whatsappMonthlyLimit;
  if (monthlyLimit === -1) {
    return { canSend: true, currentUsage, monthlyLimit: -1, usagePercent: 0 };
  }

  const usagePercent =
    monthlyLimit > 0 ? Math.round((currentUsage / monthlyLimit) * 100) : 0;

  if (currentUsage >= monthlyLimit) {
    return {
      canSend: false,
      reason: "monthly_limit_exceeded",
      currentUsage,
      monthlyLimit,
      usagePercent,
    };
  }

  return { canSend: true, currentUsage, monthlyLimit, usagePercent };
}

export async function recordMessageSent(
  tenantId: string,
  count = 1,
): Promise<void> {
  await whatsappRepository.incrementUsage(tenantId, count);
}

export async function getUsageStats(tenantId: string): Promise<UsageStats> {
  const month = getCurrentMonth();
  const usage = await whatsappRepository.getUsage(tenantId, month);
  const plan = await getTenantSubscriptionPlan(tenantId);

  const messagesSent = usage?.messagesSent ?? 0;
  const monthlyLimit = plan?.whatsappMonthlyLimit ?? 0;
  const usagePercent =
    monthlyLimit > 0 ? Math.round((messagesSent / monthlyLimit) * 100) : 0;

  return {
    tenantId,
    month,
    messagesSent,
    conversationsUsed: usage?.conversationsUsed ?? 0,
    monthlyLimit,
    usagePercent,
    daysUntilReset: getDaysUntilReset(),
    whatsappEnabled: plan?.whatsappEnabled ?? false,
  };
}
