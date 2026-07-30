import { useState } from "react";
import { Link } from "wouter";
import {
  Check,
  CreditCard,
  Calendar,
  Users,
  ArrowUp,
  ArrowDown,
  Lock,
  AlertTriangle,
  Receipt,
  Sparkles,
} from "lucide-react";
import { AnimatedBorder } from "@/components/ui/animated-border";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import {
  SUBSCRIPTION_PLANS,
  PLAN_HIERARCHY,
  MOCK_SUBSCRIPTION,
  MOCK_INVOICES,
  formatPlanPrice,
  getPlanBySlug,
  type PlanSlug,
} from "@/lib/subscription-plans";

const aeonik = { fontFamily: "'Aeonik', sans-serif" } as const;

function StatusBadge({ status }: { status: string }) {
  const isActive = status === "active";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wide",
        isActive
          ? "bg-[rgba(34,197,94,0.15)] text-[#4ade80] border border-[rgba(34,197,94,0.3)]"
          : "bg-[rgba(239,68,68,0.15)] text-[#f87171] border border-[rgba(239,68,68,0.3)]",
      )}
      style={aeonik}
    >
      {status}
    </span>
  );
}

export function SubscriptionBilling() {
  const { toast } = useToast();
  const { user } = useAuth();
  const normalizedRole = user?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const isSuperAdmin =
    normalizedRole === "super_admin" || /super.*admin/i.test(user?.role || "");

  const [currentPlanSlug, setCurrentPlanSlug] = useState<PlanSlug>("free-trial");
  const [billingInterval, setBillingInterval] = useState<"monthly" | "yearly">("monthly");
  const [isProcessing, setIsProcessing] = useState(false);

  const currentPlan = getPlanBySlug(currentPlanSlug) ?? SUBSCRIPTION_PLANS[0];
  const currentHierarchy = PLAN_HIERARCHY[currentPlanSlug];
  const usagePercent = Math.min(
    100,
    Math.round((MOCK_SUBSCRIPTION.usersUsed / MOCK_SUBSCRIPTION.usersLimit) * 100),
  );

  const handlePlanSelect = (slug: PlanSlug) => {
    if (!isSuperAdmin) return;
    if (slug === currentPlanSlug) {
      toast({ title: "Current plan", description: "This is already your active plan." });
      return;
    }

    setIsProcessing(true);
    window.setTimeout(() => {
      setCurrentPlanSlug(slug);
      setIsProcessing(false);
      const plan = getPlanBySlug(slug);
      toast({
        title: "Plan updated",
        description: `You're now on the ${plan?.name ?? slug} plan. Payment integration coming soon.`,
      });
    }, 600);
  };

  const getPlanAction = (slug: PlanSlug) => {
    if (slug === currentPlanSlug) {
      return { label: "Current Plan", disabled: true, variant: "current" as const };
    }
    const hierarchy = PLAN_HIERARCHY[slug];
    if (hierarchy > currentHierarchy) {
      return { label: "Upgrade", disabled: false, variant: "upgrade" as const };
    }
    if (hierarchy < currentHierarchy) {
      return { label: "Downgrade", disabled: false, variant: "downgrade" as const };
    }
    return { label: "Select Plan", disabled: false, variant: "select" as const };
  };

  return (
    <div className="space-y-6" style={aeonik}>
      {/* Overview */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="relative rounded-[14px] border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.6)] p-6 lg:col-span-2">
          <div className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-[rgba(178,76,255,0.12)] blur-[60px]" />
          <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] bg-gradient-to-b from-[rgba(178,76,255,0.25)] to-[rgba(47,140,255,0.25)]">
                <CreditCard className="h-6 w-6 text-[#d08cff]" />
              </div>
              <div>
                <p className="text-xs uppercase tracking-[0.6px] text-[rgba(118,180,255,0.7)]">
                  Current plan
                </p>
                <h3 className="mt-1 text-xl font-semibold text-[#f9faff]">{currentPlan.name}</h3>
                <p className="mt-1 text-sm text-[#c3c8d9]">{currentPlan.description}</p>
              </div>
            </div>
            <div className="flex flex-col items-start gap-2 sm:items-end">
              <StatusBadge status={MOCK_SUBSCRIPTION.status} />
              {currentPlanSlug === "free-trial" && MOCK_SUBSCRIPTION.daysRemaining > 0 && (
                <span className="rounded-full bg-[rgba(178,76,255,0.15)] px-3 py-1 text-[11px] font-medium text-[#d08cff]">
                  {MOCK_SUBSCRIPTION.daysRemaining} days left in trial
                </span>
              )}
            </div>
          </div>

          <div className="relative mt-6 grid grid-cols-1 gap-4 border-t border-[rgba(38,52,83,0.4)] pt-6 sm:grid-cols-3">
            <div>
              <p className="text-xs text-[#8a90a3]">Monthly cost</p>
              <p className="mt-1 text-lg font-semibold text-[#f9faff]">
                {formatPlanPrice(currentPlan.monthlyPrice, billingInterval)}
                <span className="ml-1 text-sm font-normal text-[#c3c8d9]">
                  /{billingInterval === "yearly" ? "year" : "month"}
                </span>
              </p>
            </div>
            <div>
              <p className="text-xs text-[#8a90a3]">Renewal date</p>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-[#f9faff]">
                <Calendar className="h-4 w-4 text-[#76b4ff]" />
                {MOCK_SUBSCRIPTION.renewalDate.toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#8a90a3]">User seats</p>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-[#f9faff]">
                <Users className="h-4 w-4 text-[#b24cff]" />
                {currentPlan.userLimit} included
              </p>
            </div>
          </div>
        </div>

        <div className="relative rounded-[14px] border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.6)] p-6">
          <p className="text-xs uppercase tracking-[0.6px] text-[rgba(118,180,255,0.7)]">
            Seat usage
          </p>
          <p className="mt-2 text-3xl font-bold text-[#f9faff]">
            {MOCK_SUBSCRIPTION.usersUsed}
            <span className="text-lg font-normal text-[#8a90a3]">
              {" "}
              / {currentPlan.userLimit}
            </span>
          </p>
          <Progress value={usagePercent} className="mt-4 h-2 bg-[rgba(8,13,31,0.6)]" />
          <p className="mt-2 text-xs text-[#c3c8d9]">
            {usagePercent}% of your plan seats are in use
          </p>
          {usagePercent >= 80 && (
            <p className="mt-3 text-xs text-[#f59e0b]">
              You're approaching your seat limit. Consider upgrading.
            </p>
          )}
        </div>
      </div>

      {!isSuperAdmin && (
        <Alert className="border-[rgba(255,184,76,0.3)] bg-[rgba(255,184,76,0.08)]">
          <Lock className="h-4 w-4 text-[#f59e0b]" />
          <AlertDescription className="text-sm text-[#f9faff]">
            Plan changes are managed by your Super Admin. Contact them to upgrade or change billing.
          </AlertDescription>
        </Alert>
      )}

      {/* Billing interval toggle */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-medium text-[#f9faff]">Choose your plan</h3>
          <p className="mt-1 text-sm text-[#c3c8d9]">
            Compare plans and pick what fits your team. Payment checkout coming soon.
          </p>
        </div>
        <div className="inline-flex rounded-[10px] border border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.5)] p-1">
          {(["monthly", "yearly"] as const).map((interval) => (
            <button
              key={interval}
              type="button"
              onClick={() => setBillingInterval(interval)}
              className={cn(
                "rounded-[8px] px-4 py-2 text-xs font-medium capitalize transition-colors",
                billingInterval === interval
                  ? "bg-[rgba(178,76,255,0.25)] text-[#f9faff]"
                  : "text-[#c3c8d9] hover:text-[#f9faff]",
              )}
            >
              {interval}
              {interval === "yearly" && (
                <span className="ml-1.5 text-[10px] text-[#4ade80]">Save 17%</span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Plan cards */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
        {SUBSCRIPTION_PLANS.map((plan) => {
          const isCurrent = plan.slug === currentPlanSlug;
          const action = getPlanAction(plan.slug);
          const PlanIcon = plan.icon;
          const priceLabel =
            plan.monthlyPrice === 0
              ? billingInterval === "yearly"
                ? "$0"
                : "$0"
              : formatPlanPrice(plan.monthlyPrice, billingInterval);

          return (
            <AnimatedBorder
              key={plan.slug}
              borderRadius="16px"
              duration={4 + PLAN_HIERARCHY[plan.slug]}
              lightColor="rgba(195, 196, 197, 0.8)"
            >
              <div
                className={cn(
                  "relative flex h-full flex-col rounded-[16px] border p-5",
                  plan.popular
                    ? "border-[rgba(255,184,76,0.35)] bg-[rgba(255,184,76,0.06)]"
                    : isCurrent
                      ? "border-[rgba(178,76,255,0.35)] bg-[rgba(178,76,255,0.06)]"
                      : "border-[rgba(255,255,255,0.08)] bg-[rgba(8,13,31,0.35)]",
                )}
              >
                {plan.popular && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-gradient-to-r from-[rgba(208,135,0,0.35)] to-[rgba(253,199,0,0.35)] px-3 py-1">
                    <p className="text-[10px] font-medium text-white">Most Popular</p>
                  </div>
                )}
                {isCurrent && (
                  <div className="absolute right-3 top-3 rounded-full border border-[rgba(178,76,255,0.4)] bg-[rgba(178,76,255,0.15)] px-2 py-0.5">
                    <p className="text-[10px] font-medium text-[#d08cff]">Current</p>
                  </div>
                )}

                <div className="relative mb-4 flex h-12 w-12 items-center justify-center rounded-full">
                  <PlanIcon className={cn("relative z-10 h-6 w-6", plan.iconColor)} />
                  <div
                    className={cn(
                      "absolute inset-0 rounded-full blur-[20px]",
                      plan.iconGlow,
                    )}
                  />
                </div>

                <h4 className="text-lg font-bold text-[#f9faff]">{plan.name}</h4>
                <p className="mt-2 min-h-[40px] text-xs leading-relaxed text-[#c3c8d9]">
                  {plan.description}
                </p>

                <div className="mt-4 flex items-baseline gap-1">
                  <span className="text-2xl font-bold text-[#f9faff]">{priceLabel}</span>
                  <span className="text-sm text-[#c3c8d9]">
                    {plan.monthlyPrice === 0
                      ? "/15 days"
                      : `/${billingInterval === "yearly" ? "year" : "month"}`}
                  </span>
                </div>

                <ul className="mt-5 flex flex-1 flex-col gap-2.5">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#4ade80]" />
                      <span className="text-xs text-[#c3c8d9]">{feature}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-5">
                  <PurpleLiquidButton
                    className="w-full"
                    height={40}
                    borderRadius={10}
                    disabled={!isSuperAdmin || action.disabled || isProcessing}
                    icon={
                      action.variant === "upgrade"
                        ? ArrowUp
                        : action.variant === "downgrade"
                          ? ArrowDown
                          : undefined
                    }
                    iconSize={16}
                    onClick={() => handlePlanSelect(plan.slug)}
                  >
                    {isProcessing ? "Processing..." : action.label}
                  </PurpleLiquidButton>
                </div>
              </div>
            </AnimatedBorder>
          );
        })}
      </div>

      <Alert className="border-[rgba(38,52,83,0.5)] bg-[rgba(8,13,31,0.3)]">
        <AlertTriangle className="h-4 w-4 text-[#c3c8d9]" />
        <AlertDescription className="text-xs text-[#c3c8d9]">
          Plan changes are preview-only until payment is connected. Downgrades apply at the end of
          the current billing cycle.
        </AlertDescription>
      </Alert>

      {/* Payment method + invoices */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-[14px] border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.6)] p-6">
          <div className="mb-4 flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-[#b24cff]" />
            <h3 className="text-sm font-medium text-[#f9faff]">Payment method</h3>
          </div>
          <div className="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-[rgba(38,52,83,0.6)] bg-[rgba(8,13,31,0.35)] px-4 py-10 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[rgba(178,76,255,0.12)]">
              <Sparkles className="h-5 w-5 text-[#d08cff]" />
            </div>
            <p className="text-sm font-medium text-[#f9faff]">No payment method on file</p>
            <p className="mt-1 max-w-xs text-xs text-[#8a90a3]">
              Stripe checkout will be available here. Add a card when you're ready to subscribe.
            </p>
            <PurpleLiquidButton
              className="mt-5"
              height={36}
              borderRadius={10}
              disabled={!isSuperAdmin}
              onClick={() =>
                toast({
                  title: "Coming soon",
                  description: "Payment method setup will be available in a future update.",
                })
              }
            >
              Add payment method
            </PurpleLiquidButton>
          </div>
        </div>

        <div className="rounded-[14px] border border-[rgba(38,52,83,0.5)] bg-[rgba(14,22,42,0.6)] p-6">
          <div className="mb-4 flex items-center gap-2">
            <Receipt className="h-5 w-5 text-[#76b4ff]" />
            <h3 className="text-sm font-medium text-[#f9faff]">Billing history</h3>
          </div>
          {MOCK_INVOICES.length === 0 ? (
            <p className="text-sm text-[#8a90a3]">No invoices yet.</p>
          ) : (
            <div className="overflow-hidden rounded-[10px] border border-[rgba(38,52,83,0.4)]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[rgba(8,13,31,0.5)] text-[#8a90a3]">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Date</th>
                    <th className="px-3 py-2.5 font-medium">Description</th>
                    <th className="px-3 py-2.5 font-medium">Amount</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {MOCK_INVOICES.map((invoice) => (
                    <tr
                      key={invoice.id}
                      className="border-t border-[rgba(38,52,83,0.35)] text-[#c3c8d9]"
                    >
                      <td className="px-3 py-3 whitespace-nowrap">
                        {new Date(invoice.date).toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </td>
                      <td className="px-3 py-3">{invoice.description}</td>
                      <td className="px-3 py-3 whitespace-nowrap">${invoice.amount.toFixed(2)}</td>
                      <td className="px-3 py-3">
                        <span className="rounded-full bg-[rgba(34,197,94,0.12)] px-2 py-0.5 text-[10px] font-medium uppercase text-[#4ade80]">
                          {invoice.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 text-[11px] text-[#8a90a3]">
            Sample invoice data for layout preview. Real billing history will sync once payments are
            enabled.
          </p>
        </div>
      </div>

      <p className="text-center text-xs text-[#8a90a3]">
        Need a custom enterprise plan?{" "}
        <Link href="/settings?tab=company" className="text-[#76b4ff] hover:underline">
          Contact support
        </Link>{" "}
        for volume pricing.
      </p>
    </div>
  );
}
