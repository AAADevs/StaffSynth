import { Sparkles, Users, TrendingUp, Zap, type LucideIcon } from "lucide-react";

export type PlanSlug = "free-trial" | "tier-1" | "tier-2" | "tier-3";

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
      "Priority onboarding support",
    ],
    icon: Sparkles,
    iconColor: "text-blue-400",
    iconGlow: "bg-[rgba(118,180,255,0.1)]",
  },
  {
    slug: "tier-1",
    name: "Starter",
    description: "Ideal for small teams getting started with workforce management.",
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
  },
  {
    slug: "tier-2",
    name: "Growth",
    description: "Scale operations with payroll automation and advanced reporting.",
    monthlyPrice: 17.99,
    userLimit: 25,
    adminLimit: 1,
    features: [
      "Up to 25 employees",
      "1 Admin",
      "Automated payroll",
      "Leave management",
      "Advanced reports",
    ],
    icon: TrendingUp,
    iconColor: "text-pink-400",
    iconGlow: "bg-[rgba(255,123,212,0.1)]",
    popular: true,
  },
  {
    slug: "tier-3",
    name: "Scale",
    description: "For larger teams that need biometric devices and priority support.",
    monthlyPrice: 31.99,
    userLimit: 50,
    adminLimit: 2,
    features: [
      "Up to 50 employees",
      "2 Admins",
      "Biometric device integration",
      "Org chart & departments",
      "Priority support",
    ],
    icon: Zap,
    iconColor: "text-amber-400",
    iconGlow: "bg-[rgba(255,184,76,0.1)]",
  },
];

export const PLAN_HIERARCHY: Record<PlanSlug, number> = {
  "free-trial": 0,
  "tier-1": 1,
  "tier-2": 2,
  "tier-3": 3,
};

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

export function getPlanBySlug(slug: PlanSlug) {
  return SUBSCRIPTION_PLANS.find((p) => p.slug === slug);
}
