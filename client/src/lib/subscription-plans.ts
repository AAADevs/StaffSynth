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
