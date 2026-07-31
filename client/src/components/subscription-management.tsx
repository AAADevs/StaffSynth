import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { CreditCard, CheckCircle2, ArrowUp, Lock, AlertTriangle } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { openPaddleCheckout, type PaddleCheckoutPayload } from "@/lib/paddle-checkout";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useAuth } from "@/hooks/useAuth";

interface SubscriptionPlan {
  id: string;
  name: string;
  slug: string;
  description?: string;
  monthlyPrice: number | string;
  userLimit: number;
  features: string[];
  isActive: boolean;
}

const getMonthlyPrice = (price: number | string | null | undefined) => {
  const numericPrice = Number(price);
  return Number.isFinite(numericPrice) ? numericPrice : 0;
};

const formatMonthlyPrice = (price: number | string | null | undefined) => {
  return getMonthlyPrice(price).toFixed(2);
};

interface SubscriptionData {
  id: string;
  planId?: string;
  planType?: string;
  status: string;
  isActive: boolean;
  plan?: SubscriptionPlan;
  daysRemaining?: number;
}

// Plan hierarchy mapping (by price)
const PLAN_HIERARCHY: Record<string, number> = {
  "free-trial": 0,
  "tier-1": 1,
};

// Plan display names mapping
const PLAN_DISPLAY_NAMES: Record<string, string> = {
  "free-trial": "Free Trial",
  "tier-1": "Starter",
};

export function SubscriptionManagement() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();

  // Check if user is super-admin
  const normalizedRole = user?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const isSuperAdmin = normalizedRole === "super_admin" || /super.*admin/i.test(user?.role || "");

  // Fetch all active subscription plans
  const { data: plans, isLoading: plansLoading } = useQuery<SubscriptionPlan[]>({
    queryKey: ["/api/subscription-plans"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/subscription-plans?active=true");
      if (!res.ok) throw new Error("Failed to fetch subscription plans");
      return await res.json();
    },
  });

  // Fetch current subscription status
  const { data: subscription, isLoading: subscriptionLoading } = useQuery<SubscriptionData>({
    queryKey: ["/api/subscription/status"],
    retry: false,
    queryFn: async () => {
      try {
        const res = await apiRequest("GET", "/api/subscription/status");
        if (res.status === 404) return null;
        if (!res.ok) throw new Error("Failed to fetch subscription status");
        return await res.json();
      } catch (err) {
        return null;
      }
    },
  });

  // Plan change mutation
  const planChangeMutation = useMutation({
    mutationFn: async (planSlug: string) => {
      const res = await apiRequest("POST", "/api/subscription/change-plan", {
        planSlug,
      });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to change subscription plan");
      }
      return (await res.json()) as {
        requiresCheckout?: boolean;
        checkout?: PaddleCheckoutPayload;
        message?: string;
      };
    },
    onSuccess: async (data, planSlug) => {
      if (data.requiresCheckout && data.checkout) {
        try {
          await openPaddleCheckout(data.checkout, async (completed) => {
            try {
              const confirmRes = await apiRequest(
                "POST",
                "/api/subscription/confirm-checkout",
                {
                  planSlug,
                  transactionId: completed.transactionId,
                  providerSubscriptionId: completed.providerSubscriptionId,
                },
              );
              if (!confirmRes.ok) {
                const err = await confirmRes.json().catch(() => ({}));
                throw new Error(
                  err.error || err.message || "Failed to activate subscription",
                );
              }
              queryClient.invalidateQueries({ queryKey: ["/api/subscription/status"] });
              queryClient.invalidateQueries({ queryKey: ["/api/subscription-plans"] });
              toast({
                title: "Payment successful",
                description: "Your subscription is now active.",
              });
            } catch (error: any) {
              toast({
                title: "Payment received",
                description:
                  error?.message ||
                  "Payment completed in Paddle, but activation failed. Refresh or contact support.",
                variant: "destructive",
              });
            }
          });
          toast({
            title: "Checkout opened",
            description:
              "Complete payment in the Paddle window. Your plan will update when payment finishes.",
          });
        } catch (error: any) {
          toast({
            title: "Checkout failed",
            description: error?.message || "Unable to open Paddle checkout",
            variant: "destructive",
          });
        }
        return;
      }

      toast({
        title: "Success",
        description: data.message || "Subscription plan updated successfully",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/subscription/status"] });
      queryClient.invalidateQueries({ queryKey: ["/api/subscription-plans"] });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to update subscription plan",
        variant: "destructive",
      });
    },
  });

  const isLoading = plansLoading || subscriptionLoading;
  
  // Determine current plan
  let currentPlanSlug = "free-trial";
  if (subscription?.plan?.slug) {
    currentPlanSlug = subscription.plan.slug;
  } else if (subscription?.planId) {
    const planById = plans?.find(p => p.id === subscription.planId);
    if (planById) {
      currentPlanSlug = planById.slug;
    }
  }
  
  const currentPlanHierarchy = PLAN_HIERARCHY[currentPlanSlug] ?? 0;

  const displayPlans = (plans || [])
    .filter(
      (plan) =>
        plan.isActive &&
        (plan.slug === "free-trial" || plan.slug === "tier-1"),
    )
    .sort((a, b) => getMonthlyPrice(a.monthlyPrice) - getMonthlyPrice(b.monthlyPrice));

  const handlePlanAction = (planSlug: string) => {
    if (planSlug === currentPlanSlug) {
      toast({
        title: "Info",
        description: "This is your current plan",
      });
      return;
    }
    if (planSlug === "free-trial") {
      toast({
        title: "Free trial unavailable",
        description: "Each company can use the free trial only once at signup.",
        variant: "destructive",
      });
      return;
    }

    planChangeMutation.mutate(planSlug);
  };

  const getPlanAction = (planSlug: string) => {
    if (planSlug === currentPlanSlug) {
      return { label: "Current Plan", disabled: true, variant: "current" as const };
    }
    if (planSlug === "free-trial") {
      return { label: "Trial used once", disabled: true, variant: "select" as const };
    }

    const planHierarchy = PLAN_HIERARCHY[planSlug] ?? 0;
    if (planHierarchy > currentPlanHierarchy) {
      return { label: "Upgrade", disabled: false, variant: "upgrade" as const };
    }
    return { label: "Unavailable", disabled: true, variant: "select" as const };
  };

  // Show read-only message for non-super-admin users
  if (!isSuperAdmin) {
    return (
      <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
        <div className="flex items-center gap-2 mb-2">
          <Lock className="w-5 h-5 text-[#b24cff]" />
          <h3 className="text-[14px] leading-[20px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            Subscription Management
          </h3>
        </div>
        <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
          Manage your company's subscription plan
        </p>
        <Alert className="bg-[rgba(255,184,76,0.1)] border-[rgba(255,184,76,0.3)]">
          <AlertTriangle className="h-4 w-4 text-[#f59e0b]" />
          <AlertDescription className="text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Subscription management is restricted to Super Admin users only. Please contact your Super Admin to change the subscription plan.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
        <div className="flex items-center gap-2 mb-2">
          <CreditCard className="w-5 h-5 text-[#b24cff]" />
          <h3 className="text-[14px] leading-[20px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
            Subscription Management
          </h3>
        </div>
        <div className="space-y-4 pt-4">
          <div className="h-32 bg-[rgba(8,13,31,0.4)] rounded-lg animate-pulse" />
          <div className="h-32 bg-[rgba(8,13,31,0.4)] rounded-lg animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="relative bg-[rgba(14,22,42,0.6)] rounded-[14px] border border-[rgba(38,52,83,0.5)] p-6">
      <div className="flex items-center gap-2 mb-2">
        <CreditCard className="w-5 h-5 text-[#b24cff]" />
        <h3 className="text-[14px] leading-[20px] text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif", fontWeight: 500 }}>
          Subscription Management
        </h3>
      </div>
      <p className="text-[12px] text-[#c3c8d9] mb-4" style={{ fontFamily: "'Aeonik', sans-serif" }}>
        Manage your company's subscription plan. Upgrade or downgrade as needed.
      </p>

      <div className="space-y-4 pt-4">
        {/* Current Plan Info */}
        {(subscription || currentPlanSlug !== "free-trial") && (
          <div className="bg-[rgba(178,76,255,0.1)] border border-[rgba(178,76,255,0.3)] rounded-lg p-4 mb-4">
            <div className="flex items-center gap-2 mb-2">
              <CheckCircle2 className="w-4 h-4 text-[#b24cff]" />
              <p className="text-sm font-medium text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Current Plan: {PLAN_DISPLAY_NAMES[currentPlanSlug] || subscription?.plan?.name || "Free Trial"}
              </p>
            </div>
            {subscription && (
              <p className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                Status: {subscription.isActive ? "Active" : "Inactive"} • {subscription.status}
                {subscription.daysRemaining !== undefined && subscription.daysRemaining > 0 && (
                  <span> • {subscription.daysRemaining} {subscription.daysRemaining === 1 ? "day" : "days"} remaining</span>
                )}
              </p>
            )}
          </div>
        )}

        {/* Plan Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {displayPlans.map((plan) => {
            const isCurrentPlan = plan.slug === currentPlanSlug;
            const action = getPlanAction(plan.slug);
            const displayName = PLAN_DISPLAY_NAMES[plan.slug] || plan.name;

            return (
              <div
                key={plan.id}
                className={`relative rounded-[14px] border p-4 transition-all ${
                  isCurrentPlan
                    ? "bg-[rgba(178,76,255,0.1)] border-[rgba(178,76,255,0.3)]"
                    : "bg-[rgba(8,13,31,0.4)] border-[rgba(38,52,83,0.5)]"
                }`}
              >
                {/* Current Plan Badge */}
                {isCurrentPlan && (
                  <div className="absolute top-2 right-2">
                    <div className="bg-[rgba(178,76,255,0.2)] border border-[rgba(178,76,255,0.4)] rounded-full px-2 py-1">
                      <p className="text-[10px] font-medium text-[#b24cff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        Current
                      </p>
                    </div>
                  </div>
                )}

                <div className="space-y-3">
                  {/* Plan Header */}
                  <div>
                    <h4 className="text-base font-semibold text-[#f9faff] mb-1" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      {displayName}
                    </h4>
                    {plan.description && (
                      <p className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                        {plan.description}
                      </p>
                    )}
                  </div>

                  {/* Price */}
                  <div className="flex items-baseline gap-2">
                    <p className="text-2xl font-bold text-[#f9faff]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      ${formatMonthlyPrice(plan.monthlyPrice)}
                    </p>
                    <p className="text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      /month
                    </p>
                  </div>

                  {/* Features */}
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                      Features:
                    </p>
                    <ul className="space-y-1.5">
                      {plan.features.slice(0, 3).map((feature, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <div className="w-1.5 h-1.5 rounded-full bg-[#b24cff] mt-1.5 flex-shrink-0" />
                          <p className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            {feature}
                          </p>
                        </li>
                      ))}
                      {plan.userLimit > 0 && (
                        <li className="flex items-start gap-2">
                          <div className="w-1.5 h-1.5 rounded-full bg-[#b24cff] mt-1.5 flex-shrink-0" />
                          <p className="text-xs text-[#c3c8d9]" style={{ fontFamily: "'Aeonik', sans-serif" }}>
                            Up to {plan.userLimit} users
                          </p>
                        </li>
                      )}
                    </ul>
                  </div>

                  {/* Action Button */}
                  <PurpleLiquidButton
                    className="w-full"
                    height={36}
                    borderRadius={10}
                    onClick={() => handlePlanAction(plan.slug)}
                    disabled={action.disabled || planChangeMutation.isPending}
                    icon={action.variant === "upgrade" ? ArrowUp : undefined}
                    iconSize={16}
                  >
                    {planChangeMutation.isPending ? "Processing..." : action.label}
                  </PurpleLiquidButton>
                </div>
              </div>
            );
          })}
        </div>

        {/* Info Message */}
        <Alert className="bg-[rgba(8,13,31,0.3)] border-[rgba(38,52,83,0.5)]">
          <AlertTriangle className="h-4 w-4 text-[#c3c8d9]" />
          <AlertDescription className="text-[#c3c8d9] text-xs" style={{ fontFamily: "'Aeonik', sans-serif" }}>
            Free trial is available once at signup. Paid upgrades open Paddle checkout and activate when payment completes.
          </AlertDescription>
        </Alert>
      </div>
    </div>
  );
}

