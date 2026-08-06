import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  CreditCard,
  Calendar,
  Users,
  ArrowUpRight,
  Lock,
  Receipt,
  Zap,
  MoreHorizontal,
} from "lucide-react";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Progress } from "@/components/ui/progress";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest } from "@/lib/queryClient";
import { openPaddleCheckout, type PaddleCheckoutPayload } from "@/lib/paddle-checkout";
import { cn } from "@/lib/utils";
import {
  SUBSCRIPTION_PLANS,
  PLAN_HIERARCHY,
  MOCK_SUBSCRIPTION,
  MOCK_INVOICES,
  EXTRA_USER_PRICE,
  formatPlanPrice,
  getPlanBySlug,
  mergePlansWithApi,
  starterTotalMonthlyPrice,
  starterTotalUsers,
  type ApiSubscriptionPlan,
  type PlanSlug,
} from "@/lib/subscription-plans";
import { Input } from "@/components/ui/input";

const aeonik = { fontFamily: "'Aeonik', sans-serif" } as const;

type PaymentMethodInfo = {
  brand?: string;
  last4?: string;
  expMonth?: number;
  expYear?: number;
  cardholderName?: string | null;
};

type SubscriptionStatusResponse = {
  id?: string;
  status?: string;
  isActive?: boolean;
  daysRemaining?: number;
  cancelledAt?: string | null;
  cancelAtPeriodEnd?: boolean;
  autoRenew?: boolean;
  currentPeriodEnd?: string | null;
  plan?: { slug?: string; name?: string; userLimit?: number };
  userLimit?: number;
  extraUsers?: number;
  pendingExtraUsers?: number | null;
  paymentMethod?: PaymentMethodInfo | null;
  needsCardSetup?: boolean;
  /** True when Paddle subscription id exists — seat changes prorate in place. */
  hasBilledSubscription?: boolean;
  providerSubscriptionId?: string | null;
};

type UpdateSeatsResponse = {
  requiresCheckout?: boolean;
  checkout?: PaddleCheckoutPayload;
  message?: string;
  scheduled?: boolean;
};

type ChangePlanResponse = {
  requiresCheckout?: boolean;
  checkout?: PaddleCheckoutPayload;
  message?: string;
  plan?: { name?: string; slug?: string };
  subscription?: { status?: string; plan?: { slug?: string; name?: string } };
};

function StatusBadge({ status }: { status: string }) {
  const normalized = status.toLowerCase();
  const isActive =
    normalized === "active" ||
    normalized === "trialing" ||
    normalized === "past_due";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium capitalize",
        isActive
          ? "bg-emerald-500/10 text-emerald-400 ring-1 ring-emerald-500/25"
          : "bg-rose-500/10 text-rose-400 ring-1 ring-rose-500/25",
      )}
      style={aeonik}
    >
      <span
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          isActive ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]" : "bg-rose-400",
        )}
      />
      {status.replace(/_/g, " ").toLowerCase()}
    </span>
  );
}

function normalizeCardBrand(brand?: string) {
  const value = (brand || "card").toLowerCase().replace(/[\s_-]+/g, "");
  if (value.includes("visa")) return "visa";
  if (value.includes("master")) return "mastercard";
  if (value.includes("amex") || value.includes("americanexpress")) return "amex";
  if (value.includes("discover")) return "discover";
  if (value.includes("diners")) return "diners";
  if (value.includes("jcb")) return "jcb";
  if (value.includes("union")) return "unionpay";
  if (value.includes("maestro")) return "maestro";
  return "card";
}

const CARD_BRAND_UI: Record<
  string,
  {
    label: string;
    shell: string;
    glowA: string;
    glowB: string;
    textMuted: string;
  }
> = {
  visa: {
    label: "Visa",
    shell: "border-[#1a4fff]/35 bg-gradient-to-br from-[#1a3a8f] via-[#14306f] to-[#0b1a3d]",
    glowA: "bg-[#4d7cff]/40",
    glowB: "bg-[#9ec1ff]/25",
    textMuted: "text-white/55",
  },
  mastercard: {
    label: "Mastercard",
    shell: "border-[#ff5f00]/30 bg-gradient-to-br from-[#2a1610] via-[#1c1218] to-[#0f1018]",
    glowA: "bg-[#eb001b]/35",
    glowB: "bg-[#f79e1b]/30",
    textMuted: "text-white/55",
  },
  amex: {
    label: "American Express",
    shell: "border-[#00a3e0]/35 bg-gradient-to-br from-[#0077a8] via-[#006691] to-[#04384f]",
    glowA: "bg-[#5ad0ff]/35",
    glowB: "bg-[#9ee7ff]/20",
    textMuted: "text-white/60",
  },
  discover: {
    label: "Discover",
    shell: "border-[#ff6000]/30 bg-gradient-to-br from-[#4a1d0d] via-[#2a1410] to-[#121018]",
    glowA: "bg-[#ff6000]/35",
    glowB: "bg-[#ffb347]/20",
    textMuted: "text-white/55",
  },
  diners: {
    label: "Diners Club",
    shell: "border-[#0079be]/30 bg-gradient-to-br from-[#0d2a45] via-[#10253a] to-[#0b1524]",
    glowA: "bg-[#0079be]/35",
    glowB: "bg-[#66b6e8]/20",
    textMuted: "text-white/55",
  },
  jcb: {
    label: "JCB",
    shell: "border-[#0e4c96]/30 bg-gradient-to-br from-[#0b2f6b] via-[#1a1f5c] to-[#12122a]",
    glowA: "bg-[#0e4c96]/40",
    glowB: "bg-[#e1143b]/25",
    textMuted: "text-white/55",
  },
  unionpay: {
    label: "UnionPay",
    shell: "border-[#e21836]/30 bg-gradient-to-br from-[#1d2f6f] via-[#18204a] to-[#101528]",
    glowA: "bg-[#e21836]/30",
    glowB: "bg-[#00447c]/35",
    textMuted: "text-white/55",
  },
  maestro: {
    label: "Maestro",
    shell: "border-[#0099df]/30 bg-gradient-to-br from-[#0d1f3c] via-[#161428] to-[#120f1c]",
    glowA: "bg-[#0099df]/35",
    glowB: "bg-[#ed1c24]/30",
    textMuted: "text-white/55",
  },
  card: {
    label: "Card",
    shell: "border-white/10 bg-gradient-to-br from-[#1a1430] via-[#121a33] to-[#0a1020]",
    glowA: "bg-[#b24cff]/25",
    glowB: "bg-[#76b4ff]/20",
    textMuted: "text-white/45",
  },
};

function CardBrandLogo({ brand }: { brand: string }) {
  if (brand === "visa") {
    return (
      <svg viewBox="0 0 64 22" className="h-6 w-14" aria-hidden>
        <text
          x="0"
          y="17"
          fill="white"
          fontFamily="Arial, Helvetica, sans-serif"
          fontStyle="italic"
          fontWeight="800"
          fontSize="20"
          letterSpacing="-0.5"
        >
          VISA
        </text>
      </svg>
    );
  }

  if (brand === "mastercard") {
    return (
      <svg viewBox="0 0 48 30" className="h-7 w-11" aria-hidden>
        <circle cx="18" cy="15" r="10" fill="#EB001B" />
        <circle cx="30" cy="15" r="10" fill="#F79E1B" />
        <path
          d="M24 7.2a10 10 0 0 1 0 15.6 10 10 0 0 1 0-15.6z"
          fill="#FF5F00"
        />
      </svg>
    );
  }

  if (brand === "amex") {
    return (
      <svg viewBox="0 0 64 22" className="h-5 w-16" aria-hidden>
        <rect width="64" height="22" rx="3" fill="#FFFFFF" />
        <text
          x="32"
          y="15"
          textAnchor="middle"
          fill="#0077A8"
          fontFamily="Arial, Helvetica, sans-serif"
          fontWeight="800"
          fontSize="9"
          letterSpacing="0.5"
        >
          AMEX
        </text>
      </svg>
    );
  }

  if (brand === "discover") {
    return (
      <svg viewBox="0 0 78 22" className="h-5 w-[4.5rem]" aria-hidden>
        <text
          x="0"
          y="16"
          fill="white"
          fontFamily="Arial, Helvetica, sans-serif"
          fontWeight="700"
          fontSize="13"
        >
          Discover
        </text>
        <circle cx="72" cy="11" r="5" fill="#F47216" />
      </svg>
    );
  }

  if (brand === "diners") {
    return (
      <svg viewBox="0 0 48 30" className="h-7 w-11" aria-hidden>
        <circle cx="24" cy="15" r="13" fill="none" stroke="white" strokeWidth="2" />
        <circle cx="20" cy="15" r="7" fill="none" stroke="white" strokeWidth="1.6" />
        <circle cx="28" cy="15" r="7" fill="none" stroke="white" strokeWidth="1.6" />
      </svg>
    );
  }

  if (brand === "jcb") {
    return (
      <div className="flex overflow-hidden rounded-md text-[10px] font-bold leading-none text-white">
        <span className="bg-[#0E4C96] px-1.5 py-1">J</span>
        <span className="bg-[#E1143B] px-1.5 py-1">C</span>
        <span className="bg-[#009F4D] px-1.5 py-1">B</span>
      </div>
    );
  }

  if (brand === "unionpay") {
    return (
      <div className="flex items-center gap-0.5 overflow-hidden rounded-md text-[9px] font-bold text-white">
        <span className="bg-[#E21836] px-1.5 py-1">Union</span>
        <span className="bg-[#00447C] px-1.5 py-1">Pay</span>
      </div>
    );
  }

  if (brand === "maestro") {
    return (
      <svg viewBox="0 0 48 30" className="h-7 w-11" aria-hidden>
        <circle cx="18" cy="15" r="10" fill="#EB001B" />
        <circle cx="30" cy="15" r="10" fill="#0099DF" />
        <path
          d="M24 7.2a10 10 0 0 1 0 15.6 10 10 0 0 1 0-15.6z"
          fill="#6C6BBD"
        />
      </svg>
    );
  }

  return <CreditCard className="h-5 w-5 text-white" />;
}

function PaymentCardVisual({
  paymentMethod,
}: {
  paymentMethod?: PaymentMethodInfo | null;
}) {
  const brandKey = normalizeCardBrand(paymentMethod?.brand);
  const theme = CARD_BRAND_UI[brandKey] ?? CARD_BRAND_UI.card;
  const last4 = paymentMethod?.last4;
  const exp =
    paymentMethod?.expMonth && paymentMethod?.expYear
      ? `${String(paymentMethod.expMonth).padStart(2, "0")}/${String(
          paymentMethod.expYear,
        ).slice(-2)}`
      : null;

  if (!last4) {
    return (
      <div className="flex h-full w-full flex-col justify-between rounded-2xl border border-dashed border-white/10 bg-black/25 p-5 aspect-[1.586/1]">
        <div className="flex items-center gap-2 text-[#8a90a3]">
          <CreditCard className="h-4 w-4" />
          <span className="text-[10px] font-medium uppercase tracking-[0.6px]">
            Payment method
          </span>
        </div>
        <div>
          <p className="text-sm font-medium text-[#f9faff]">No card on file</p>
          <p className="mt-1 text-xs leading-relaxed text-[#8a90a3]">
            Card details appear here after Paddle checkout.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "relative flex h-full w-full flex-col justify-between overflow-hidden rounded-2xl border p-5 shadow-[0_16px_40px_rgba(0,0,0,0.35)] aspect-[1.586/1]",
        theme.shell,
      )}
    >
      <div
        className={cn(
          "pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full blur-3xl",
          theme.glowA,
        )}
      />
      <div
        className={cn(
          "pointer-events-none absolute -bottom-10 -left-6 h-24 w-24 rounded-full blur-3xl",
          theme.glowB,
        )}
      />

      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={cn("text-[10px] font-medium uppercase tracking-[0.7px]", theme.textMuted)}>
            Payment method
          </p>
          <p className="mt-0.5 text-sm font-semibold text-white">{theme.label}</p>
        </div>
        <div className="flex h-9 min-w-9 items-center justify-center rounded-lg bg-white/10 px-2 backdrop-blur-sm">
          <CardBrandLogo brand={brandKey} />
        </div>
      </div>

      <div className="relative">
        <p className="font-mono text-lg tracking-[0.2em] text-white sm:text-xl">
          •••• •••• •••• {last4}
        </p>
        <div className="mt-4 flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className={cn("text-[10px] uppercase tracking-[0.5px]", theme.textMuted)}>
              Cardholder
            </p>
            <p className="mt-0.5 truncate text-sm font-medium uppercase text-white/95">
              {paymentMethod?.cardholderName || "On file with Paddle"}
            </p>
          </div>
          {exp && (
            <div className="shrink-0 text-right">
              <p className={cn("text-[10px] uppercase tracking-[0.5px]", theme.textMuted)}>
                Expires
              </p>
              <p className="mt-0.5 text-sm font-medium text-white/95">{exp}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function SubscriptionBilling() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const normalizedRole = user?.role?.toLowerCase().replace(/[\s-]/g, "_");
  const isSuperAdmin =
    normalizedRole === "super_admin" || /super.*admin/i.test(user?.role || "");

  const [billingInterval, setBillingInterval] = useState<"monthly" | "yearly">("monthly");
  const [isProcessing, setIsProcessing] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [autoRenewDialogOpen, setAutoRenewDialogOpen] = useState(false);
  const [autoRenewDraft, setAutoRenewDraft] = useState(true);
  /** Extra seats beyond the 10 included in Starter ($2.99 each). */
  const [extraUsers, setExtraUsers] = useState(0);

  const { data: subscription } = useQuery<SubscriptionStatusResponse | null>({
    queryKey: ["/api/subscription/status"],
    retry: false,
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/subscription/status");
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("Failed to fetch subscription status");
      return res.json();
    },
  });

  useEffect(() => {
    if (typeof subscription?.extraUsers === "number") {
      setExtraUsers(Math.max(0, subscription.extraUsers));
    }
  }, [subscription?.extraUsers]);

  const { data: apiPlans } = useQuery<ApiSubscriptionPlan[]>({
    queryKey: ["/api/subscription-plans"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/subscription-plans?active=true");
      if (!res.ok) throw new Error("Failed to fetch subscription plans");
      return res.json();
    },
  });

  const displayPlans = mergePlansWithApi(apiPlans);

  const apiPlanSlug = subscription?.plan?.slug;
  const currentPlanSlug: PlanSlug =
    apiPlanSlug && apiPlanSlug in PLAN_HIERARCHY
      ? (apiPlanSlug as PlanSlug)
      : "free-trial";

  const currentPlan =
    displayPlans.find((p) => p.slug === currentPlanSlug) ??
    getPlanBySlug(currentPlanSlug) ??
    displayPlans[0] ??
    SUBSCRIPTION_PLANS[0];
  const currentHierarchy = PLAN_HIERARCHY[currentPlanSlug];
  const usersLimit =
    subscription?.userLimit ??
    subscription?.plan?.userLimit ??
    MOCK_SUBSCRIPTION.usersLimit;
  const usagePercent = Math.min(
    100,
    Math.round((MOCK_SUBSCRIPTION.usersUsed / Math.max(usersLimit, 1)) * 100),
  );
  const statusLabel = subscription?.status ?? MOCK_SUBSCRIPTION.status;
  const daysRemaining =
    subscription?.daysRemaining ?? MOCK_SUBSCRIPTION.daysRemaining;
  const cancelAtPeriodEnd = Boolean(subscription?.cancelAtPeriodEnd);
  const periodEndDate = subscription?.currentPeriodEnd
    ? new Date(subscription.currentPeriodEnd)
    : MOCK_SUBSCRIPTION.renewalDate;
  const canCancel =
    isSuperAdmin &&
    Boolean(subscription?.isActive) &&
    !cancelAtPeriodEnd &&
    !["canceled", "cancelled", "expired"].includes(
      (subscription?.status || "").toLowerCase(),
    );

  const cancelMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/subscription/cancel", {});
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(error.error || error.message || "Failed to cancel subscription");
      }
      return res.json();
    },
    onSuccess: (result: { message?: string }) => {
      queryClient.invalidateQueries({ queryKey: ["/api/subscription/status"] });
      toast({
        title: "Subscription canceled",
        description:
          result.message ||
          "Your subscription will end at the close of the current billing period.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Unable to cancel",
        description: error.message || "Something went wrong",
        variant: "destructive",
      });
    },
  });

  const autoRenewMutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      const res = await apiRequest("POST", "/api/subscription/auto-renew", {
        enabled,
      });
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(error.error || error.message || "Failed to update auto-renewal");
      }
      return res.json();
    },
    onSuccess: (result: { message?: string; autoRenew?: boolean }) => {
      queryClient.invalidateQueries({ queryKey: ["/api/subscription/status"] });
      toast({
        title: result.autoRenew ? "Auto-renewal on" : "Auto-renewal off",
        description: result.message,
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Unable to update auto-renewal",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const planChangeMutation = useMutation({
    mutationFn: async (planSlug: PlanSlug) => {
      const res = await apiRequest("POST", "/api/subscription/change-plan", {
        planSlug,
        interval: billingInterval,
        extraUsers,
      });
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(error.error || error.message || "Failed to change plan");
      }
      return (await res.json()) as ChangePlanResponse;
    },
  });

  const updateSeatsMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/subscription/update-seats", {
        extraUsers,
        interval: billingInterval,
      });
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(error.error || error.message || "Failed to update seats");
      }
      return res.json() as Promise<UpdateSeatsResponse>;
    },
  });

  const handlePlanSelect = async (slug: PlanSlug) => {
    if (!isSuperAdmin) return;

    if (slug === currentPlanSlug && slug === "tier-1") {
      const currentExtras = subscription?.extraUsers ?? 0;
      if (extraUsers === currentExtras) {
        toast({ title: "Current plan", description: "This is already your active plan." });
        return;
      }
      setIsProcessing(true);
      try {
        const result = await updateSeatsMutation.mutateAsync();

        if (result.requiresCheckout && result.checkout) {
          await openPaddleCheckout(result.checkout, async (completed) => {
            try {
              const confirmRes = await apiRequest(
                "POST",
                "/api/subscription/confirm-checkout",
                {
                  planSlug: "tier-1",
                  transactionId: completed.transactionId,
                  providerSubscriptionId: completed.providerSubscriptionId,
                  extraUsers,
                },
              );
              if (!confirmRes.ok) {
                const err = await confirmRes.json().catch(() => ({}));
                throw new Error(
                  err.error || err.message || "Failed to activate subscription",
                );
              }
              await queryClient.invalidateQueries({
                queryKey: ["/api/subscription/status"],
              });
              toast({
                title: "Payment successful",
                description:
                  "Starter and seats are active. Future seat adds only charge new seats.",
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
              result.message ||
              "Complete payment for Starter and extra seats.",
          });
          return;
        }

        await queryClient.invalidateQueries({ queryKey: ["/api/subscription/status"] });
        toast({
          title: result.scheduled ? "Seat change scheduled" : "Seats updated",
          description: result.message,
        });
      } catch (error: any) {
        toast({
          title: "Unable to update seats",
          description: error?.message || "Something went wrong",
          variant: "destructive",
        });
      } finally {
        setIsProcessing(false);
      }
      return;
    }

    if (slug === currentPlanSlug) {
      toast({ title: "Current plan", description: "This is already your active plan." });
      return;
    }
    if (slug === "free-trial") {
      toast({
        title: "Free trial unavailable",
        description: "Each company can use the free trial only once at signup.",
        variant: "destructive",
      });
      return;
    }

    setIsProcessing(true);
    try {
      const result = await planChangeMutation.mutateAsync(slug);

      if (result.requiresCheckout && result.checkout) {
        await openPaddleCheckout(result.checkout, async (completed) => {
          try {
            const confirmRes = await apiRequest(
              "POST",
              "/api/subscription/confirm-checkout",
              {
                planSlug: slug,
                transactionId: completed.transactionId,
                providerSubscriptionId: completed.providerSubscriptionId,
                extraUsers,
              },
            );
            if (!confirmRes.ok) {
              const err = await confirmRes.json().catch(() => ({}));
              throw new Error(
                err.error || err.message || "Failed to activate subscription",
              );
            }
            await queryClient.invalidateQueries({
              queryKey: ["/api/subscription/status"],
            });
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
            result.message ||
            "Complete payment in the Paddle window. Your plan will update when payment finishes.",
        });
        return;
      }

      toast({
        title: "Upgraded",
        description:
          result.message ||
          `You're now on the ${result.plan?.name ?? slug} plan. Your card on file was charged.`,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/subscription/status"] });
    } catch (error: any) {
      toast({
        title: "Unable to change plan",
        description: error?.message || "Something went wrong",
        variant: "destructive",
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const getPlanAction = (slug: PlanSlug) => {
    if (slug === currentPlanSlug && slug === "tier-1") {
      const currentExtras = subscription?.extraUsers ?? 0;
      if (extraUsers !== currentExtras) {
        return {
          label: "Update seats",
          disabled: false,
          variant: "upgrade" as const,
        };
      }
      return { label: "Current Plan", disabled: true, variant: "current" as const };
    }
    if (slug === currentPlanSlug) {
      return { label: "Current Plan", disabled: true, variant: "current" as const };
    }
    if (slug === "free-trial") {
      return {
        label: "Trial used once",
        disabled: true,
        variant: "select" as const,
      };
    }
    const hierarchy = PLAN_HIERARCHY[slug];
    if (hierarchy > currentHierarchy) {
      return { label: "Upgrade now", disabled: false, variant: "upgrade" as const };
    }
    return { label: "Unavailable", disabled: true, variant: "select" as const };
  };

  return (
    <div className="space-y-10" style={aeonik}>
      <section className="relative overflow-hidden rounded-[24px] border border-white/[0.06] bg-[#0b1224]/80] backdrop-blur-xl">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(178,76,255,0.18),transparent_50%),radial-gradient(ellipse_at_bottom_left,rgba(47,140,255,0.12),transparent_45%)]" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/20 to-transparent" />

        <div className="relative space-y-6 p-6 sm:p-8">
          <div className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <StatusBadge status={statusLabel} />
                {currentPlanSlug === "free-trial" && daysRemaining > 0 && (
                  <span className="rounded-full bg-[#b24cff]/15 px-3 py-1 text-[11px] font-medium text-[#d08cff] ring-1 ring-[#b24cff]/30">
                    {daysRemaining} days left
                  </span>
                )}
              </div>

              {isSuperAdmin &&
                subscription?.isActive &&
                !["canceled", "cancelled", "expired"].includes(
                  (subscription?.status || "").toLowerCase(),
                ) && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03] text-[#c3c8d9] transition-colors hover:bg-white/[0.06] hover:text-[#f9faff]"
                        aria-label="Subscription options"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      className="w-56 border-[rgba(38,52,83,0.6)] bg-[rgba(8,13,31,0.98)] text-[#f9faff]"
                    >
                      <DropdownMenuLabel className="text-[#8a90a3]">
                        Subscription
                      </DropdownMenuLabel>
                      <DropdownMenuItem
                        className="cursor-pointer"
                        onSelect={() => {
                          setAutoRenewDraft(
                            subscription?.autoRenew !== false && !cancelAtPeriodEnd,
                          );
                          setAutoRenewDialogOpen(true);
                        }}
                      >
                        Auto-renewal
                      </DropdownMenuItem>
                      <DropdownMenuSeparator className="bg-white/10" />
                      <DropdownMenuItem
                        className="cursor-pointer text-[#ff6b8a] focus:bg-[rgba(255,107,138,0.12)] focus:text-[#ff8aa3]"
                        disabled={cancelAtPeriodEnd || cancelMutation.isPending}
                        onSelect={() => {
                          if (!cancelAtPeriodEnd) setCancelDialogOpen(true);
                        }}
                      >
                        {cancelAtPeriodEnd
                          ? "Cancellation scheduled"
                          : "Cancel subscription"}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
            </div>

            <div>
              <p className="text-sm text-[#8a90a3]">You're on</p>
              <h2 className="mt-1 text-3xl font-semibold tracking-tight text-[#f9faff] sm:text-4xl">
                {currentPlan.name}
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#a8b0c4]">
                {currentPlan.description}
              </p>
              {cancelAtPeriodEnd && (
                  <p className="mt-3 text-sm text-amber-400">
                    Access continues through{" "}
                    {periodEndDate.toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                    . Your plan won't renew after that date.
                  </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_360px]">
            <div className="flex min-h-[140px] flex-col rounded-2xl border border-white/[0.06] bg-white/[0.03] p-4 xl:min-h-0">
              <div className="mb-3 flex h-8 w-8 items-center justify-center rounded-xl bg-[#b24cff]/15 text-[#d08cff]">
                <Zap className="h-4 w-4" />
              </div>
              <p className="text-[11px] uppercase tracking-[0.6px] text-[#7d8499]">
                {billingInterval === "yearly" ? "Yearly cost" : "Monthly cost"}
              </p>
              <p className="mt-auto pt-4 text-xl font-semibold text-[#f9faff]">
                {formatPlanPrice(
                  currentPlanSlug === "tier-1"
                    ? starterTotalMonthlyPrice(
                        currentPlan.monthlyPrice,
                        subscription?.extraUsers ?? 0,
                      )
                    : currentPlan.monthlyPrice,
                  billingInterval,
                )}
                <span className="ml-1 text-sm font-normal text-[#7d8499]">
                  /{billingInterval === "yearly" ? "yr" : "mo"}
                </span>
              </p>
              {typeof subscription?.pendingExtraUsers === "number" && (
                <p className="mt-2 text-xs text-amber-400">
                  Seats reduce to{" "}
                  {starterTotalUsers(
                    currentPlan.userLimit,
                    subscription.pendingExtraUsers,
                  )}{" "}
                  next billing period
                </p>
              )}
            </div>

            <div className="flex min-h-[140px] flex-col rounded-2xl border border-white/[0.06] bg-white/[0.03] p-4 xl:min-h-0">
              <div className="mb-3 flex h-8 w-8 items-center justify-center rounded-xl bg-[#76b4ff]/15 text-[#76b4ff]">
                <Calendar className="h-4 w-4" />
              </div>
              <p className="text-[11px] uppercase tracking-[0.6px] text-[#7d8499]">
                Renews on
              </p>
              <p className="mt-auto pt-4 text-xl font-semibold text-[#f9faff]">
                {periodEndDate.toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                })}
              </p>
            </div>

            <div className="flex min-h-[140px] flex-col rounded-2xl border border-white/[0.06] bg-white/[0.03] p-4 xl:min-h-0">
              <div className="mb-3 flex h-8 w-8 items-center justify-center rounded-xl bg-[#b24cff]/15 text-[#d08cff]">
                <Users className="h-4 w-4" />
              </div>
              <p className="text-[11px] uppercase tracking-[0.6px] text-[#7d8499]">
                Seat usage
              </p>
              <div className="mt-auto pt-4">
                <p className="text-xl font-semibold text-[#f9faff]">
                  {MOCK_SUBSCRIPTION.usersUsed}
                  <span className="text-sm font-normal text-[#7d8499]">
                    {" "}
                    / {usersLimit < 0 ? "∞" : usersLimit}
                  </span>
                </p>
                {usersLimit > 0 && (
                  <Progress
                    value={usagePercent}
                    className="mt-3 h-1.5 bg-[rgba(8,13,31,0.7)]"
                  />
                )}
              </div>
            </div>

            <div className="sm:col-span-2 xl:col-span-1">
              <PaymentCardVisual
                paymentMethod={subscription?.paymentMethod}
              />
            </div>
          </div>
        </div>
      </section>

      {!isSuperAdmin && (
        <Alert className="border-amber-500/30 bg-amber-500/10">
          <Lock className="h-4 w-4 text-amber-400" />
          <AlertDescription className="text-sm text-[#f9faff]">
            Plan changes are managed by your Super Admin. Contact them to upgrade or change billing.
          </AlertDescription>
        </Alert>
      )}

      <section className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 className="text-2xl font-semibold tracking-tight text-[#f9faff]">
              Choose your plan
            </h3>
            <p className="mt-1.5 text-sm text-[#8a90a3]">
              15-day trial once per company. Upgrade to Starter anytime — we charge your card on file.
            </p>
          </div>
          <div className="inline-flex rounded-[10px] border border-white/[0.08] bg-black/25 p-1">
            {(["monthly", "yearly"] as const).map((interval) => (
              <button
                key={interval}
                type="button"
                onClick={() => setBillingInterval(interval)}
                className={cn(
                  "rounded-[8px] px-4 py-2 text-xs font-medium capitalize transition-colors",
                  billingInterval === interval
                    ? "bg-[rgba(178,76,255,0.25)] text-[#f9faff]"
                    : "text-[#8a90a3] hover:text-[#f9faff]",
                )}
              >
                {interval}
                {interval === "yearly" && (
                  <span className="ml-1.5 text-[10px] text-emerald-400">Save 17%</span>
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-2">
          {displayPlans.map((plan) => {
            const isCurrent = plan.slug === currentPlanSlug;
            const action = getPlanAction(plan.slug);
            const PlanIcon = plan.icon;
            const isStarter = plan.slug === "tier-1";
            const displayMonthlyPrice = isStarter
              ? starterTotalMonthlyPrice(plan.monthlyPrice, extraUsers)
              : plan.monthlyPrice;
            const totalUsers = isStarter
              ? starterTotalUsers(plan.userLimit, extraUsers)
              : plan.userLimit;
            const priceLabel =
              displayMonthlyPrice === 0
                ? "$0"
                : formatPlanPrice(displayMonthlyPrice, billingInterval);

            return (
              <div
                key={plan.slug}
                className={cn(
                  "group relative flex h-full min-h-[460px] flex-col overflow-hidden rounded-[24px] border p-7 transition-all duration-300",
                  "hover:-translate-y-0.5 hover:shadow-[0_20px_60px_rgba(0,0,0,0.35)]",
                  plan.popular
                    ? "border-[#b24cff]/35 bg-gradient-to-b from-[#1a1230]/90 to-[#0b1224]/95 shadow-[0_0_0_1px_rgba(178,76,255,0.12)]"
                    : "border-white/[0.06] bg-[#0b1224]/70 backdrop-blur-xl hover:border-white/[0.12]",
                  isCurrent && "ring-1 ring-[#b24cff]/40",
                )}
              >
                <div className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-[#b24cff]/10 blur-3xl transition-opacity group-hover:opacity-100" />

                <div className="relative mb-6 flex h-7 shrink-0 items-center justify-between">
                  <div className="flex items-center gap-2">
                    {plan.popular && (
                      <span className="rounded-full bg-gradient-to-r from-[#b24cff] to-[#ff3fbf] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-white">
                        Popular
                      </span>
                    )}
                    {isCurrent && (
                      <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-emerald-400 ring-1 ring-emerald-500/25">
                        Active
                      </span>
                    )}
                  </div>
                </div>

                <div className="relative mb-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.04]">
                  <PlanIcon className={cn("h-5 w-5", plan.iconColor)} />
                </div>

                <h4 className="relative text-2xl font-semibold tracking-tight text-[#f9faff]">
                  {plan.name}
                </h4>
                <p className="relative mt-2 min-h-[2.75rem] text-sm leading-relaxed text-[#8a90a3]">
                  {plan.description}
                </p>

                <div className="relative mt-6 flex items-end gap-1.5">
                  <span className="text-4xl font-semibold tracking-tight text-[#f9faff]">
                    {priceLabel}
                  </span>
                  <span className="mb-1.5 text-sm text-[#7d8499]">
                    {plan.monthlyPrice === 0
                      ? "/ 15 days"
                      : billingInterval === "yearly"
                        ? "/ year"
                        : "/ month"}
                  </span>
                </div>
                {isStarter && extraUsers > 0 && (
                  <p className="relative mt-1.5 text-xs text-[#8a90a3]">
                    {formatPlanPrice(plan.monthlyPrice, billingInterval)} base
                    {" + "}
                    {extraUsers} × {formatPlanPrice(EXTRA_USER_PRICE, billingInterval)}
                  </p>
                )}

                {isStarter && (
                  <div className="relative mt-5 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3.5">
                    <label
                      htmlFor="starter-extra-users"
                      className="block text-[11px] uppercase tracking-[0.6px] text-[#7d8499]"
                    >
                      Additional users
                    </label>
                    <div className="mt-2 flex items-center gap-3">
                      <Input
                        id="starter-extra-users"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="0"
                        value={extraUsers === 0 ? "" : String(extraUsers)}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, "");
                          if (digits === "") {
                            setExtraUsers(0);
                            return;
                          }
                          const next = Number.parseInt(digits, 10);
                          if (Number.isNaN(next)) return;
                          setExtraUsers(Math.max(0, Math.min(next, 990)));
                        }}
                        className="h-10 w-24 border-white/[0.1] bg-[rgba(8,13,31,0.7)] text-center text-[#f9faff] placeholder:text-[#7d8499]/70 [appearance:textfield]"
                        aria-describedby="starter-extra-users-hint"
                      />
                      <p
                        id="starter-extra-users-hint"
                        className="min-w-0 flex-1 text-xs leading-relaxed text-[#8a90a3]"
                      >
                        {plan.userLimit} included. +
                        {formatPlanPrice(EXTRA_USER_PRICE)}/user beyond that.
                        {isCurrent && subscription?.hasBilledSubscription
                          ? " Already on Starter — only new seats are charged."
                          : isCurrent
                            ? " Checkout bills Starter + seats together once."
                            : ""}
                      </p>
                    </div>
                  </div>
                )}

                <div className="relative my-6 h-px bg-gradient-to-r from-transparent via-white/10 to-transparent" />

                <ul className="relative flex flex-1 flex-col gap-3.5">
                  {plan.features.map((feature) => {
                    const label =
                      isStarter && /^Up to \d+/.test(feature)
                        ? `Up to ${totalUsers} employees`
                        : feature;
                    return (
                      <li key={feature} className="flex items-start gap-3">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15">
                          <Check className="h-3 w-3 text-emerald-400" strokeWidth={2.5} />
                        </span>
                        <span className="text-sm text-[#c3c8d9]">{label}</span>
                      </li>
                    );
                  })}
                </ul>

                <div className="relative mt-auto pt-7">
                  <PurpleLiquidButton
                    className="w-full"
                    height={46}
                    borderRadius={14}
                    disabled={!isSuperAdmin || action.disabled || isProcessing}
                    icon={action.variant === "upgrade" ? ArrowUpRight : undefined}
                    iconSize={16}
                    onClick={() => handlePlanSelect(plan.slug)}
                  >
                    {isProcessing ? "Processing..." : action.label}
                  </PurpleLiquidButton>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-[24px] border border-white/[0.06] bg-[#0b1224]/70 p-6 backdrop-blur-xl sm:p-7">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#76b4ff]/15">
            <Receipt className="h-5 w-5 text-[#76b4ff]" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-[#f9faff]">Billing history</h3>
            <p className="text-xs text-[#7d8499]">Invoices & receipts</p>
          </div>
        </div>

        {MOCK_INVOICES.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/10 px-4 py-12 text-center text-sm text-[#8a90a3]">
            No invoices yet
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {MOCK_INVOICES.map((invoice) => (
              <div
                key={invoice.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.05] bg-white/[0.03] px-4 py-3.5 transition-colors hover:bg-white/[0.05]"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#f9faff]">
                    {invoice.description}
                  </p>
                  <p className="mt-0.5 text-xs text-[#7d8499]">
                    {new Date(invoice.date).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-semibold text-[#f9faff]">
                    ${invoice.amount.toFixed(2)}
                  </p>
                  <span className="mt-1 inline-flex rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium capitalize text-emerald-400">
                    {invoice.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <p className="text-center text-sm text-[#7d8499]">
        Need enterprise volume pricing?{" "}
        <Link
          href="/settings?tab=company"
          className="font-medium text-[#76b4ff] transition-colors hover:text-[#9cc8ff]"
        >
          Contact support
        </Link>
      </p>

      <Dialog open={autoRenewDialogOpen} onOpenChange={setAutoRenewDialogOpen}>
        <DialogContent className="border-[rgba(38,52,83,0.6)] bg-[rgba(8,13,31,0.98)] text-[#f9faff] sm:max-w-md">
          <DialogHeader>
            <DialogTitle style={aeonik}>Auto-renewal</DialogTitle>
            <DialogDescription className="text-[#a8b0c4]" style={aeonik}>
              Control whether StaffSynth renews your plan automatically when the
              current period ends.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-[#f9faff]">Renewal active</p>
                <p className="mt-1 text-xs text-[#8a90a3]">
                  {autoRenewDraft ? "On" : "Off"}
                </p>
              </div>
              <Switch
                checked={autoRenewDraft}
                onCheckedChange={setAutoRenewDraft}
                disabled={autoRenewMutation.isPending}
              />
            </div>

            <div className="mt-4 border-t border-white/[0.06] pt-4 text-sm leading-relaxed text-[#c3c8d9]">
              {autoRenewDraft ? (
                <ul className="space-y-2">
                  <li>Your saved card is charged when the period ends.</li>
                  <li>You stay on Starter without downtime.</li>
                  <li>You can turn this off anytime before renewal.</li>
                </ul>
              ) : (
                <ul className="space-y-2">
                  <li>No automatic charge at the end of this period.</li>
                  <li>Access continues until the current period finishes.</li>
                  <li>You can upgrade or renew manually later from Billing.</li>
                </ul>
              )}
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <button
              type="button"
              className="rounded-[10px] px-4 py-2 text-sm text-[#c3c8d9] hover:text-[#f9faff]"
              onClick={() => setAutoRenewDialogOpen(false)}
            >
              Close
            </button>
            <PurpleLiquidButton
              height={36}
              borderRadius={10}
              disabled={autoRenewMutation.isPending}
              onClick={() => {
                autoRenewMutation.mutate(autoRenewDraft, {
                  onSuccess: () => setAutoRenewDialogOpen(false),
                });
              }}
            >
              {autoRenewMutation.isPending ? "Saving..." : "Save"}
            </PurpleLiquidButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={cancelDialogOpen}
        onOpenChange={setCancelDialogOpen}
        title="Cancel subscription?"
        description={
          currentPlanSlug === "free-trial"
            ? "Your free trial access will end immediately. You can upgrade to Starter anytime."
            : `Your plan will remain active until ${periodEndDate.toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
                year: "numeric",
              })}. After that, renewals stop and access ends.`
        }
        confirmText={cancelMutation.isPending ? "Canceling..." : "Yes, cancel"}
        cancelText="Keep plan"
        onConfirm={() => {
          if (!cancelMutation.isPending) {
            cancelMutation.mutate();
          }
        }}
      />
    </div>
  );
}
