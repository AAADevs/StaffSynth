import { SubscriptionStatus } from "@prisma/client";
import { prisma } from "../../src/services/prisma.service";
import { subscriptionPlanService } from "../subscription-plans/subscription-plan.service";

export interface CreateSubscriptionInput {
  tenantId: string;
  planId: string;
  status?: SubscriptionStatus;
  startDate: Date;
  expiryDate: Date;
}

export class SubscriptionService {
  async create(data: CreateSubscriptionInput) {
    return prisma.subscription.create({
      data: {
        tenantId: data.tenantId,
        planId: data.planId,
        status: data.status ?? SubscriptionStatus.active,
        startDate: data.startDate,
        expiryDate: data.expiryDate,
      },
      include: { plan: true },
    });
  }

  async createTrialForTenant(tenantId: string) {
    let defaultPlan = await subscriptionPlanService.findDefault();
    if (!defaultPlan) {
      await subscriptionPlanService.initializeDefaultPlans();
      defaultPlan = await subscriptionPlanService.findDefault();
    }
    if (!defaultPlan) {
      throw new Error("Failed to initialize subscription plans");
    }

    const now = new Date();
    const expiryDate = new Date(now);
    expiryDate.setDate(expiryDate.getDate() + 3);

    return this.create({
      tenantId,
      planId: defaultPlan.id,
      startDate: now,
      expiryDate,
    });
  }

  async findById(id: string) {
    return prisma.subscription.findUnique({
      where: { id },
      include: { plan: true },
    });
  }

  async findByTenantId(tenantId: string) {
    return prisma.subscription.findFirst({
      where: { tenantId, status: SubscriptionStatus.active },
      orderBy: { createdAt: "desc" },
      include: { plan: true },
    });
  }

  async findAllByTenantId(tenantId: string) {
    return prisma.subscription.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
      include: { plan: true },
    });
  }

  async update(
    id: string,
    data: {
      planId?: string;
      status?: SubscriptionStatus;
      expiryDate?: Date;
      cancelledAt?: Date;
      cancelledReason?: string;
    },
  ) {
    const subscription = await prisma.subscription.findUnique({ where: { id } });
    if (!subscription) return null;

    const updateData = { ...data };
    if (data.planId && data.planId !== subscription.planId) {
      const plan = await subscriptionPlanService.findById(data.planId);
      if (plan && Number(plan.monthlyPrice) > 0) {
        const newExpiry = new Date();
        newExpiry.setDate(newExpiry.getDate() + 30);
        updateData.expiryDate = newExpiry;
        updateData.status = SubscriptionStatus.active;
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
      status: SubscriptionStatus.cancelled,
      cancelledAt: new Date(),
      cancelledReason: reason,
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

    const isActive =
      subscription.status === SubscriptionStatus.active &&
      subscription.expiryDate > new Date();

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
