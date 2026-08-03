import { Sparkles, Users, type LucideIcon } from "lucide-react";

export type PlanSlug = "free-trial" | "tier-1";

export interface SubscriptionPlanDefinition {
  slug: PlanSlug;
  name: string;
  description: string;
  monthlyPrice: number;
  userLimit: number;
  adminLimit: number;
  features: string[];
  icon: LucideIcon;
  iconColor: string;
  iconGlow: string;
  popular?: boolean;
}

/** Only these two plans are offered in the product. */
export const SUBSCRIPTION_PLANS: SubscriptionPlanDefinition[] = [
  {
    slug: "free-trial",
    name: "Free Trial",
    description: "Explore StaffSynth with full feature access for 15 days.",
    monthlyPrice: 0,
    userLimit: 1,
    adminLimit: 1,
    features: [
      "Full access to all features",
      "1 user included",
      "14-day free trial",
      "Priority onboarding support",
      "Card required — charged only after trial if auto-renew is on",
    ],
    icon: Sparkles,
    iconColor: "text-blue-400",
    iconGlow: "bg-[rgba(118,180,255,0.1)]",
  },
  {
    slug: "tier-1",
    name: "Starter",
    description: "Monthly plan after trial ideal for small teams.",
    monthlyPrice: 9.99,
    userLimit: 10,
    adminLimit: 1,
    features: [
      "Up to 10 employees",
      "1 Admin",
      "Time & attendance tracking",
      "Shift scheduling",
      "Basic reports",
    ],
    icon: Users,
    iconColor: "text-purple-400",
    iconGlow: "bg-[rgba(204,142,255,0.1)]",
    popular: true,
  },
];

export const PLAN_HIERARCHY: Record<PlanSlug, number> = {
  "free-trial": 0,
  "tier-1": 1,
};

export const ALLOWED_PLAN_SLUGS: PlanSlug[] = ["free-trial", "tier-1"];

/** Per-seat add-on price beyond the plan's included userLimit. */
export const EXTRA_USER_PRICE = 2.99;

export function parseMonthlyPrice(price: number | string | null | undefined): number {
  const numeric = Number(price);
  return Number.isFinite(numeric) ? numeric : 0;
}

/** Total monthly price = plan base + (extra seats × EXTRA_USER_PRICE). */
export function starterTotalMonthlyPrice(
  baseMonthlyPrice: number,
  extraUsers = 0,
  extraUserPrice = EXTRA_USER_PRICE,
) {
  const extras = Math.max(0, Math.floor(extraUsers));
  return parseMonthlyPrice(baseMonthlyPrice) + extras * extraUserPrice;
}

export function starterTotalUsers(includedUsers: number, extraUsers = 0) {
  const included = Math.max(0, Math.floor(includedUsers));
  return included + Math.max(0, Math.floor(extraUsers));
}

export type ApiSubscriptionPlan = {
  slug: string;
  name?: string;
  description?: string | null;
  monthlyPrice?: number | string | null;
  userLimit?: number;
  adminLimit?: number;
  features?: string[];
  isActive?: boolean;
};

/** Overlay API plan fields onto static UI definitions (price/limits stay dynamic). */
export function mergePlansWithApi(
  apiPlans: ApiSubscriptionPlan[] | undefined | null,
): SubscriptionPlanDefinition[] {
  return SUBSCRIPTION_PLANS.map((plan) => {
    const api = apiPlans?.find((p) => p.slug === plan.slug);
    if (!api) return plan;
    return {
      ...plan,
      name: api.name || plan.name,
      description: api.description || plan.description,
      monthlyPrice: parseMonthlyPrice(api.monthlyPrice ?? plan.monthlyPrice),
      userLimit:
        typeof api.userLimit === "number" ? api.userLimit : plan.userLimit,
      adminLimit:
        typeof api.adminLimit === "number" ? api.adminLimit : plan.adminLimit,
      features:
        Array.isArray(api.features) && api.features.length > 0
          ? api.features
          : plan.features,
    };
  });
}

export const MOCK_CURRENT_PLAN: PlanSlug = "free-trial";

export const MOCK_SUBSCRIPTION = {
  status: "TRIALING" as const,
  daysRemaining: 2,
  renewalDate: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
  startDate: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000),
  usersUsed: 1,
  usersLimit: 1,
};

export const MOCK_INVOICES = [
  {
    id: "inv_001",
    date: "2026-06-01",
    description: "Starter Plan — May 2026",
    amount: 9.99,
    status: "paid" as const,
  },
  {
    id: "inv_002",
    date: "2026-05-01",
    description: "Starter Plan — April 2026",
    amount: 9.99,
    status: "paid" as const,
  },
];

export function formatPlanPrice(price: number, interval: "monthly" | "yearly" = "monthly") {
  if (price === 0) return "$0";
  const displayPrice = interval === "yearly" ? price * 10 : price;
  return `$${displayPrice.toFixed(2)}`;
}

export function getPlanBySlug(slug: string) {
  return SUBSCRIPTION_PLANS.find((p) => p.slug === slug);
}

export function isAllowedPlanSlug(slug: string): slug is PlanSlug {
  return ALLOWED_PLAN_SLUGS.includes(slug as PlanSlug);
}
