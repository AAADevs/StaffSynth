import { prisma } from "../../src/services/prisma.service";
import { Decimal } from "@prisma/client/runtime/library";

export interface CreateSubscriptionPlanInput {
  name: string;
  slug: string;
  description?: string;
  userLimit: number;
  adminLimit?: number;
  monthlyPrice?: number;
  features?: string[];
  isActive?: boolean;
  isDefault?: boolean;
  whatsappEnabled?: boolean;
  whatsappMonthlyLimit?: number;
  paddlePriceIdMonthly?: string | null;
  paddlePriceIdYearly?: string | null;
  paddleSeatPriceIdMonthly?: string | null;
  paddleSeatPriceIdYearly?: string | null;
}

export class SubscriptionPlanService {
  async create(data: CreateSubscriptionPlanInput) {
    return prisma.subscriptionPlan.create({
      data: {
        name: data.name,
        slug: data.slug,
        description: data.description,
        userLimit: data.userLimit,
        adminLimit: data.adminLimit ?? 1,
        monthlyPrice: new Decimal(data.monthlyPrice ?? 0),
        features: data.features ?? [],
        isActive: data.isActive ?? true,
        isDefault: data.isDefault ?? false,
        whatsappEnabled: data.whatsappEnabled ?? false,
        whatsappMonthlyLimit: data.whatsappMonthlyLimit ?? 1000,
        paddlePriceIdMonthly: data.paddlePriceIdMonthly ?? null,
        paddlePriceIdYearly: data.paddlePriceIdYearly ?? null,
        paddleSeatPriceIdMonthly: data.paddleSeatPriceIdMonthly ?? null,
        paddleSeatPriceIdYearly: data.paddleSeatPriceIdYearly ?? null,
      },
    });
  }

  async findById(id: string) {
    return prisma.subscriptionPlan.findUnique({ where: { id } });
  }

  async findBySlug(slug: string) {
    return prisma.subscriptionPlan.findUnique({ where: { slug } });
  }

  async findByPaddlePriceId(priceId: string) {
    return prisma.subscriptionPlan.findFirst({
      where: {
        OR: [
          { paddlePriceIdMonthly: priceId },
          { paddlePriceIdYearly: priceId },
          { paddleSeatPriceIdMonthly: priceId },
          { paddleSeatPriceIdYearly: priceId },
        ],
      },
    });
  }

  async findAll(activeOnly = false) {
    return prisma.subscriptionPlan.findMany({
      where: activeOnly ? { isActive: true } : undefined,
      orderBy: { monthlyPrice: "asc" },
    });
  }

  async findDefault() {
    return prisma.subscriptionPlan.findFirst({
      where: { isDefault: true, isActive: true },
    });
  }

  async update(id: string, data: Partial<CreateSubscriptionPlanInput>) {
    const existing = await prisma.subscriptionPlan.findUnique({ where: { id } });
    if (!existing) return null;

    return prisma.subscriptionPlan.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.slug !== undefined && { slug: data.slug }),
        ...(data.description !== undefined && { description: data.description }),
        ...(data.userLimit !== undefined && { userLimit: data.userLimit }),
        ...(data.adminLimit !== undefined && { adminLimit: data.adminLimit }),
        ...(data.monthlyPrice !== undefined && {
          monthlyPrice: new Decimal(data.monthlyPrice),
        }),
        ...(data.features !== undefined && { features: data.features }),
        ...(data.isActive !== undefined && { isActive: data.isActive }),
        ...(data.isDefault !== undefined && { isDefault: data.isDefault }),
        ...(data.whatsappEnabled !== undefined && {
          whatsappEnabled: data.whatsappEnabled,
        }),
        ...(data.whatsappMonthlyLimit !== undefined && {
          whatsappMonthlyLimit: data.whatsappMonthlyLimit,
        }),
        ...(data.paddlePriceIdMonthly !== undefined && {
          paddlePriceIdMonthly: data.paddlePriceIdMonthly,
        }),
        ...(data.paddlePriceIdYearly !== undefined && {
          paddlePriceIdYearly: data.paddlePriceIdYearly,
        }),
        ...(data.paddleSeatPriceIdMonthly !== undefined && {
          paddleSeatPriceIdMonthly: data.paddleSeatPriceIdMonthly,
        }),
        ...(data.paddleSeatPriceIdYearly !== undefined && {
          paddleSeatPriceIdYearly: data.paddleSeatPriceIdYearly,
        }),
      },
    });
  }

  async delete(id: string) {
    const result = await prisma.subscriptionPlan.deleteMany({ where: { id } });
    return result.count > 0;
  }

  async initializeDefaultPlans() {
    const plans: CreateSubscriptionPlanInput[] = [
      {
        name: "Free Trial",
        slug: "free-trial",
        description: "Perfect for trying out StaffSynth",
        userLimit: 1,
        adminLimit: 1,
        monthlyPrice: 0,
        features: [
          "Basic attendance tracking",
          "Employee management",
          "14-day trial",
        ],
        isActive: true,
        isDefault: true,
      },
      {
        name: "Tier 1",
        slug: "tier-1",
        description: "Monthly plan for small teams",
        userLimit: 10,
        monthlyPrice: 9.99,
        features: ["Up to 10 users", "All basic features", "Email support"],
        isActive: true,
      },
    ];

    for (const planData of plans) {
      const existing = await this.findBySlug(planData.slug);
      if (!existing) {
        await this.create(planData);
      }
    }

    // Retire legacy plans (tier-2 / tier-3 / enterprise)
    await prisma.subscriptionPlan.updateMany({
      where: { slug: { in: ["tier-2", "tier-3", "enterprise"] } },
      data: { isActive: false },
    });
  }
}

export const subscriptionPlanService = new SubscriptionPlanService();
