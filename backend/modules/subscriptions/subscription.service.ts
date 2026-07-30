import { PaymentProvider, SubscriptionStatus } from "@prisma/client";
import { prisma } from "../../src/services/prisma.service";
import { subscriptionPlanService } from "../subscription-plans/subscription-plan.service";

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
    currentPeriodEnd.setDate(currentPeriodEnd.getDate() + 15);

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
    return this.update(id, {
      status: SubscriptionStatus.CANCELED,
      cancelledAt: new Date(),
      cancelledReason: reason ?? null,
    });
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
}

export const subscriptionService = new SubscriptionService();
