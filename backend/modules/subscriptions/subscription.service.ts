import { PaymentProvider, SubscriptionStatus } from "@prisma/client";
import { prisma } from "../../src/services/prisma.service";
import { subscriptionPlanService } from "../subscription-plans/subscription-plan.service";
import { BillingFactory } from "../../src/services/billing/billing.factory";
import type { CheckoutResult } from "../../src/services/billing/payment-provider.interface";

export interface CreateSubscriptionInput {
  tenantId: string;
  planId: string;
  status?: SubscriptionStatus;
  startDate?: Date;
  currentPeriodEnd?: Date | null;
  provider?: PaymentProvider | null;
  providerSubscriptionId?: string | null;
  providerCustomerId?: string | null;
  providerPriceId?: string | null;
}

const ACCESS_STATUSES: SubscriptionStatus[] = [
  SubscriptionStatus.TRIALING,
  SubscriptionStatus.ACTIVE,
  SubscriptionStatus.PAST_DUE,
];

export const TRIAL_DAYS = 14;

export class SubscriptionService {
  async create(data: CreateSubscriptionInput) {
    return prisma.subscription.create({
      data: {
        tenantId: data.tenantId,
        planId: data.planId,
        status: data.status ?? SubscriptionStatus.TRIALING,
        startDate: data.startDate ?? new Date(),
        currentPeriodEnd: data.currentPeriodEnd ?? null,
        provider: data.provider ?? null,
        providerSubscriptionId: data.providerSubscriptionId ?? null,
        providerCustomerId: data.providerCustomerId ?? null,
        providerPriceId: data.providerPriceId ?? null,
      },
      include: { plan: true },
    });
  }

  async createTrialForTenant(tenantId: string) {
    const existing = await this.findByTenantId(tenantId);
    if (existing) return existing;

    let defaultPlan = await subscriptionPlanService.findDefault();
    if (!defaultPlan) {
      await subscriptionPlanService.initializeDefaultPlans();
      defaultPlan = await subscriptionPlanService.findDefault();
    }
    if (!defaultPlan) {
      throw new Error("Failed to initialize subscription plans");
    }

    const now = new Date();
    const currentPeriodEnd = new Date(now);
    currentPeriodEnd.setDate(currentPeriodEnd.getDate() + TRIAL_DAYS);

    return this.create({
      tenantId,
      planId: defaultPlan.id,
      status: SubscriptionStatus.TRIALING,
      startDate: now,
      currentPeriodEnd,
    });
  }

  async findById(id: string) {
    return prisma.subscription.findUnique({
      where: { id },
      include: { plan: true },
    });
  }

  async findByTenantId(tenantId: string) {
    return prisma.subscription.findUnique({
      where: { tenantId },
      include: { plan: true },
    });
  }

  async findAllByTenantId(tenantId: string) {
    const subscription = await this.findByTenantId(tenantId);
    return subscription ? [subscription] : [];
  }

  async update(
    id: string,
    data: {
      planId?: string;
      status?: SubscriptionStatus;
      currentPeriodEnd?: Date | null;
      cancelledAt?: Date | null;
      cancelledReason?: string | null;
      provider?: PaymentProvider | null;
      providerSubscriptionId?: string | null;
      providerCustomerId?: string | null;
      providerPriceId?: string | null;
    },
  ) {
    const subscription = await prisma.subscription.findUnique({ where: { id } });
    if (!subscription) return null;

    const updateData = { ...data };
    if (data.planId && data.planId !== subscription.planId) {
      const plan = await subscriptionPlanService.findById(data.planId);
      if (plan && !["free-trial", "tier-1"].includes(plan.slug)) {
        throw new Error("Only free-trial and tier-1 plans are supported");
      }
      if (plan && Number(plan.monthlyPrice) > 0) {
        const newPeriodEnd = new Date();
        newPeriodEnd.setDate(newPeriodEnd.getDate() + 30);
        updateData.currentPeriodEnd = newPeriodEnd;
        updateData.status = SubscriptionStatus.ACTIVE;
      } else if (plan && Number(plan.monthlyPrice) === 0) {
        updateData.status = SubscriptionStatus.TRIALING;
      }
    }

    return prisma.subscription.update({
      where: { id },
      data: updateData,
      include: { plan: true },
    });
  }

  async cancel(id: string, reason?: string) {
    const subscription = await this.findById(id);
    if (!subscription) return null;
    return this.cancelSubscriptionRecord(subscription, reason);
  }

  async cancelForTenant(tenantId: string, reason?: string) {
    const subscription = await this.findByTenantId(tenantId);
    if (!subscription) return null;
    return this.cancelSubscriptionRecord(subscription, reason);
  }

  private async cancelSubscriptionRecord(
    subscription: NonNullable<Awaited<ReturnType<SubscriptionService["findById"]>>>,
    reason?: string,
  ) {
    if (
      subscription.status === SubscriptionStatus.CANCELED ||
      subscription.status === SubscriptionStatus.EXPIRED
    ) {
      throw new Error("Subscription is already canceled");
    }
    if (subscription.cancelledAt) {
      throw new Error("Cancellation is already scheduled for this subscription");
    }

    const hasProviderSub = Boolean(
      subscription.provider && subscription.providerSubscriptionId,
    );

    if (hasProviderSub) {
      const provider = BillingFactory.getProvider(subscription.provider!);
      await provider.cancelSubscription(subscription.providerSubscriptionId!);

      return prisma.subscription.update({
        where: { id: subscription.id },
        data: {
          cancelledAt: new Date(),
          cancelledReason: reason ?? null,
        },
        include: { plan: true },
      });
    }

    return prisma.subscription.update({
      where: { id: subscription.id },
      data: {
        status: SubscriptionStatus.CANCELED,
        cancelledAt: new Date(),
        cancelledReason: reason ?? null,
        currentPeriodEnd: new Date(),
      },
      include: { plan: true },
    });
  }

  async getPaymentMethodForTenant(tenantId: string) {
    const subscription = await this.findByTenantId(tenantId);
    if (!subscription?.provider || !subscription.providerCustomerId) {
      return null;
    }
    try {
      const provider = BillingFactory.getProvider(subscription.provider);
      if (!provider.getCustomerPaymentMethod) return null;
      return provider.getCustomerPaymentMethod(subscription.providerCustomerId);
    } catch {
      return null;
    }
  }

  async checkSubscriptionStatus(tenantId: string) {
    const subscription = await this.findByTenantId(tenantId);

    if (!subscription) {
      return {
        isActive: false,
        subscription: null,
        plan: null,
        userLimit: 0,
      };
    }

    const periodOk =
      !subscription.currentPeriodEnd ||
      subscription.currentPeriodEnd > new Date();

    const isActive =
      ACCESS_STATUSES.includes(subscription.status) && periodOk;

    return {
      isActive,
      subscription,
      plan: subscription.plan,
      userLimit: subscription.plan?.userLimit ?? 0,
    };
  }

  async canAddUser(tenantId: string, currentUserCount: number) {
    const status = await this.checkSubscriptionStatus(tenantId);
    if (!status.isActive) return false;
    if (status.userLimit === -1) return true;
    return currentUserCount < status.userLimit;
  }

  /** Build checkout payload for the active payment provider (Paddle Overlay, etc.). */
  async createCheckout(input: {
    tenantId: string;
    email: string;
    planSlug: string;
    interval?: "monthly" | "yearly";
    providerCustomerId?: string;
  }): Promise<CheckoutResult> {
    if (!["free-trial", "tier-1"].includes(input.planSlug)) {
      throw new Error("Only free-trial and tier-1 plans support checkout");
    }

    const plan = await subscriptionPlanService.findBySlug(input.planSlug);
    if (!plan || !plan.isActive) {
      throw new Error("Subscription plan not found");
    }

    const interval = input.interval ?? "monthly";
    const priceId = (
      interval === "yearly" ? plan.paddlePriceIdYearly : plan.paddlePriceIdMonthly
    )?.trim();

    if (!priceId) {
      throw new Error(
        `No Paddle price configured for plan "${plan.slug}" (${interval})`,
      );
    }

    const provider = BillingFactory.getProvider();
    return provider.createCheckout({
      tenantId: input.tenantId,
      email: input.email,
      priceId,
      providerCustomerId: input.providerCustomerId,
    });
  }

  /**
   * Upgrade to a paid plan using the card already on the Paddle subscription.
   * Falls back to checkout (with saved-method auth when possible) if update isn't possible.
   */
  async changePlan(input: {
    tenantId: string;
    email: string;
    planSlug: string;
    interval?: "monthly" | "yearly";
  }): Promise<{
    requiresCheckout: boolean;
    checkout?: CheckoutResult;
    message: string;
    plan: Awaited<ReturnType<typeof subscriptionPlanService.findBySlug>>;
    subscription?: Awaited<ReturnType<SubscriptionService["findByTenantId"]>>;
  }> {
    if (!["tier-1"].includes(input.planSlug)) {
      throw new Error("Only tier-1 (Starter) plan changes are supported");
    }

    const plan = await subscriptionPlanService.findBySlug(input.planSlug);
    if (!plan || !plan.isActive) {
      throw new Error("Subscription plan not found");
    }

    const interval = input.interval ?? "monthly";
    const priceId = (
      interval === "yearly" ? plan.paddlePriceIdYearly : plan.paddlePriceIdMonthly
    )?.trim();

    if (!priceId) {
      throw new Error(
        `No Paddle price configured for plan "${plan.slug}" (${interval})`,
      );
    }

    const existing = await this.findByTenantId(input.tenantId);
    if (!existing) {
      throw new Error("No subscription found");
    }

    if (existing.plan?.slug === input.planSlug) {
      return {
        requiresCheckout: false,
        message: `Already on the ${plan.name} plan`,
        plan,
        subscription: existing,
      };
    }

    const canUpdateInPlace =
      Boolean(existing.providerSubscriptionId) &&
      existing.status !== SubscriptionStatus.CANCELED &&
      existing.status !== SubscriptionStatus.EXPIRED;

    if (canUpdateInPlace && existing.providerSubscriptionId) {
      const provider = BillingFactory.getProvider(
        existing.provider ?? undefined,
      );

      if (provider.updateSubscriptionPrice) {
        try {
          const updated = await provider.updateSubscriptionPrice({
            providerSubscriptionId: existing.providerSubscriptionId,
            priceId,
            prorationBillingMode: "full_immediately",
            clearScheduledChange: true,
          });

          const periodEnd =
            updated.currentPeriodEnd ??
            (() => {
              const d = new Date();
              d.setDate(d.getDate() + 30);
              return d;
            })();

          const subscription = await prisma.subscription.update({
            where: { id: existing.id },
            data: {
              planId: plan.id,
              status: SubscriptionStatus.ACTIVE,
              provider: provider.name,
              providerSubscriptionId: updated.providerSubscriptionId,
              providerCustomerId:
                updated.providerCustomerId ?? existing.providerCustomerId,
              providerPriceId: updated.providerPriceId ?? priceId,
              currentPeriodEnd: periodEnd,
              autoRenew: true,
              cancelledAt: null,
              cancelledReason: null,
            },
            include: { plan: true },
          });

          return {
            requiresCheckout: false,
            message: `Upgraded to ${plan.name}. Charged using your card on file.`,
            plan,
            subscription,
          };
        } catch (error) {
          console.warn(
            "[billing] In-place plan upgrade failed; falling back to checkout:",
            error instanceof Error ? error.message : error,
          );
          // Fall through to checkout (e.g. canceled on Paddle, payment failed)
        }
      }
    }

    const checkout = await this.createCheckout({
      tenantId: input.tenantId,
      email: input.email,
      planSlug: input.planSlug,
      interval,
      providerCustomerId: existing.providerCustomerId ?? undefined,
    });

    return {
      requiresCheckout: true,
      checkout,
      message: existing.providerCustomerId
        ? `Complete checkout to switch to ${plan.name}. Your saved card should be available.`
        : `Complete checkout to switch to ${plan.name}`,
      plan,
    };
  }

  async confirmCheckout(input: {
    tenantId: string;
    planSlug: string;
    transactionId?: string;
    providerSubscriptionId?: string;
    startTrial?: boolean;
    autoRenew?: boolean;
  }) {
    if (!["free-trial", "tier-1"].includes(input.planSlug)) {
      throw new Error("Only free-trial and tier-1 plans can be confirmed");
    }

    const plan = await subscriptionPlanService.findBySlug(input.planSlug);
    if (!plan || !plan.isActive) {
      throw new Error("Subscription plan not found");
    }

    const provider = BillingFactory.getProvider();
    let providerSubscriptionId = input.providerSubscriptionId;
    let providerCustomerId: string | undefined;
    let providerPriceId =
      plan.paddlePriceIdMonthly?.trim() || plan.paddlePriceIdYearly?.trim() || undefined;
    const isTrialCheckout =
      input.planSlug === "free-trial" || Boolean(input.startTrial);
    let status: SubscriptionStatus = isTrialCheckout
      ? SubscriptionStatus.TRIALING
      : SubscriptionStatus.ACTIVE;
    let currentPeriodEnd = new Date();
    currentPeriodEnd.setDate(
      currentPeriodEnd.getDate() + (isTrialCheckout ? TRIAL_DAYS : 30),
    );
    const autoRenew = input.autoRenew !== false;

    if (input.transactionId && provider.resolveCheckoutTransaction) {
      try {
        const resolved = await provider.resolveCheckoutTransaction(
          input.transactionId,
        );
        if (resolved) {
          providerSubscriptionId =
            resolved.providerSubscriptionId ?? providerSubscriptionId;
          providerCustomerId = resolved.providerCustomerId;
          providerPriceId = resolved.providerPriceId ?? providerPriceId;
          if (resolved.currentPeriodEnd) {
            currentPeriodEnd = resolved.currentPeriodEnd;
          }
          if (resolved.status && !isTrialCheckout) {
            status = resolved.status;
          }
        }
      } catch {
        // Fall back to local activation if Paddle lookup fails
      }
    }

    if (isTrialCheckout) {
      status = SubscriptionStatus.TRIALING;
      currentPeriodEnd = new Date();
      currentPeriodEnd.setDate(currentPeriodEnd.getDate() + TRIAL_DAYS);
    }

    let cancelledAt: Date | null = null;
    let cancelledReason: string | null = null;

    if (!autoRenew && providerSubscriptionId) {
      try {
        await provider.cancelSubscription(providerSubscriptionId);
        cancelledAt = new Date();
        cancelledReason = "Auto-renewal disabled at trial start";
      } catch {
        cancelledAt = new Date();
        cancelledReason = "Auto-renewal disabled at trial start";
      }
    }

    return prisma.subscription.upsert({
      where: { tenantId: input.tenantId },
      update: {
        planId: plan.id,
        provider: provider.name,
        providerSubscriptionId: providerSubscriptionId ?? undefined,
        providerCustomerId: providerCustomerId ?? undefined,
        providerPriceId: providerPriceId ?? undefined,
        status,
        currentPeriodEnd,
        autoRenew,
        cancelledAt,
        cancelledReason,
      },
      create: {
        tenantId: input.tenantId,
        planId: plan.id,
        provider: provider.name,
        providerSubscriptionId: providerSubscriptionId ?? null,
        providerCustomerId: providerCustomerId ?? null,
        providerPriceId: providerPriceId ?? null,
        status,
        currentPeriodEnd,
        autoRenew,
        cancelledAt,
        cancelledReason,
      },
      include: { plan: true },
    });
  }

  async setAutoRenew(tenantId: string, enabled: boolean) {
    const subscription = await this.findByTenantId(tenantId);
    if (!subscription) return null;

    if (enabled) {
      if (
        subscription.status === SubscriptionStatus.CANCELED ||
        subscription.status === SubscriptionStatus.EXPIRED
      ) {
        throw new Error("Cannot enable auto-renewal on a canceled subscription");
      }
      return prisma.subscription.update({
        where: { id: subscription.id },
        data: {
          autoRenew: true,
          cancelledAt: null,
          cancelledReason: null,
        },
        include: { plan: true },
      });
    }

    if (subscription.provider && subscription.providerSubscriptionId) {
      try {
        const provider = BillingFactory.getProvider(subscription.provider);
        await provider.cancelSubscription(subscription.providerSubscriptionId);
      } catch {
        // Local flag still updated; webhook may sync later
      }
    }

    return prisma.subscription.update({
      where: { id: subscription.id },
      data: {
        autoRenew: false,
        cancelledAt: subscription.cancelledAt ?? new Date(),
        cancelledReason:
          subscription.cancelledReason ?? "Auto-renewal turned off by user",
      },
      include: { plan: true },
    });
  }

  needsCardSetup(subscription: {
    status: SubscriptionStatus;
    providerCustomerId?: string | null;
    providerSubscriptionId?: string | null;
  } | null) {
    if (!subscription) return true;
    if (subscription.status === SubscriptionStatus.TRIALING) {
      // Card is collected once Paddle customer or subscription exists.
      return !(
        subscription.providerCustomerId || subscription.providerSubscriptionId
      );
    }
    return false;
  }

  async syncFromWebhook(
    providerName: PaymentProvider,
    rawBody: Buffer | string,
    headers: Record<string, string | string[] | undefined>,
  ) {
    const provider = BillingFactory.getProvider(providerName);
    const result = await provider.handleWebhook(rawBody, headers);

    if (!result) {
      return { ignored: true };
    }

    const existingEvent = await prisma.billingEvent.findUnique({
      where: { providerEventId: result.providerEventId },
    });
    if (existingEvent) {
      return { duplicate: true, providerEventId: result.providerEventId };
    }

    let tenantId = result.tenantId;
    if (!tenantId && result.providerSubscriptionId) {
      const byProviderSub = await prisma.subscription.findFirst({
        where: { providerSubscriptionId: result.providerSubscriptionId },
      });
      tenantId = byProviderSub?.tenantId;
    }

    if (!tenantId) {
      await prisma.billingEvent.create({
        data: {
          provider: providerName,
          providerEventId: result.providerEventId,
          eventType: result.eventType,
          payload: result.rawPayload as object | undefined,
        },
      });
      return { skipped: true, reason: "missing_tenantId" };
    }

    const plan =
      (result.providerPriceId
        ? await subscriptionPlanService.findByPaddlePriceId(result.providerPriceId)
        : null) ??
      (await this.findByTenantId(tenantId))?.plan ??
      (await subscriptionPlanService.findDefault());

    if (!plan) {
      throw new Error("Unable to resolve subscription plan for webhook");
    }

    const subscription = await prisma.subscription.upsert({
      where: { tenantId },
      update: {
        provider: providerName,
        providerSubscriptionId: result.providerSubscriptionId,
        providerCustomerId: result.providerCustomerId ?? undefined,
        providerPriceId: result.providerPriceId ?? undefined,
        planId: plan.id,
        status: result.status,
        currentPeriodEnd: result.currentPeriodEnd ?? undefined,
        ...(result.status === SubscriptionStatus.CANCELED
          ? { cancelledAt: new Date() }
          : {}),
      },
      create: {
        tenantId,
        planId: plan.id,
        provider: providerName,
        providerSubscriptionId: result.providerSubscriptionId,
        providerCustomerId: result.providerCustomerId ?? null,
        providerPriceId: result.providerPriceId ?? null,
        status: result.status,
        currentPeriodEnd: result.currentPeriodEnd ?? null,
      },
      include: { plan: true },
    });

    await prisma.billingEvent.create({
      data: {
        provider: providerName,
        providerEventId: result.providerEventId,
        eventType: result.eventType,
        tenantId,
        payload: result.rawPayload as object | undefined,
      },
    });

    return { subscription };
  }
}

export const subscriptionService = new SubscriptionService();
