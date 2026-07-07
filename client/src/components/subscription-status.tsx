import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { CreditCard, Sparkles } from "lucide-react";

// Figma asset URLs (may fail; fall back to lucide icons)
const imgIcon = "https://www.figma.com/api/mcp/asset/f5c31ffe-a7a6-4ddb-9cc5-5ff9fb568e61";
const imgIcon1 = "https://www.figma.com/api/mcp/asset/7d6a0da6-6f6d-452e-b67c-bc84e69be3c4";

interface SubscriptionData {
  id: number;
  planType: string;
  status: string;
  startDate: string;
  expiryDate: string;
  monthlyPrice: string;
  isActive: boolean;
  daysRemaining: number;
}

interface SubscriptionPlan {
  id: string;
  name: string;
  slug: string;
  monthlyPrice: number | string;
  userLimit: number;
  features: string[];
}

const formatMonthlyPrice = (price: number | string | null | undefined) => {
  const numericPrice = Number(price);
  return Number.isFinite(numericPrice) ? numericPrice.toFixed(2) : null;
};

export function SubscriptionStatus() {
  const { toast } = useToast();
  const [iconErrors, setIconErrors] = useState<Record<string, boolean>>({});

  const { data: subscription, isLoading } = useQuery<SubscriptionData>({
    queryKey: ["/api/subscription/status"],
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      try {
        const res = await fetch("/api/subscription/status", {
          credentials: "include",
        });
        if (res.status === 404) {
          return null;
        }
        if (!res.ok) {
          throw new Error(`Failed to fetch subscription: ${res.statusText}`);
        }
        return await res.json();
      } catch (err) {
        console.warn("Subscription status fetch failed:", err);
        return null;
      }
    },
  });

  const { data: tier1Plan } = useQuery<SubscriptionPlan>({
    queryKey: ["/api/subscription-plans/slug/tier-1"],
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      try {
        const res = await fetch("/api/subscription-plans/slug/tier-1", {
          credentials: "include",
        });
        if (!res.ok) {
          throw new Error(`Failed to fetch tier 1 plan: ${res.statusText}`);
        }
        return await res.json();
      } catch (err) {
        console.warn("Tier 1 plan fetch failed:", err);
        return null;
      }
    },
  });

  const upgradeMutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/subscription/upgrade"),
    onSuccess: () => {
      toast({
        title: "Upgrade Successful!",
        description: "You now have access to the paid plan for 30 days.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/subscription/status"] });
    },
    onError: (error: any) => {
      toast({
        title: "Upgrade Failed",
        description: error.message || "Failed to upgrade subscription",
        variant: "destructive",
      });
    },
  });

  if (isLoading) {
    return (
      <div className="subscription-status-root relative flex h-full flex-col items-center justify-center gap-4 py-6">
        <div className="h-11 w-full max-w-xs bg-[rgba(8,13,31,0.6)] rounded-lg animate-pulse" />
        <div className="h-40 w-full bg-[rgba(8,13,31,0.4)] rounded-lg animate-pulse" />
      </div>
    );
  }

  const defaultSubscription: SubscriptionData = {
    id: 0,
    planType: "trial",
    status: "active",
    startDate: new Date().toISOString(),
    expiryDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(),
    monthlyPrice: "8",
    isActive: true,
    daysRemaining: 3,
  };

  const subscriptionData = subscription || defaultSubscription;
  const isPaid = subscriptionData.planType === "paid";
  const isExpired = subscriptionData.status === "expired" || !subscriptionData.isActive;
  const tier1MonthlyPrice = formatMonthlyPrice(tier1Plan?.monthlyPrice);

  let daysRemaining: number;
  if (subscriptionData.daysRemaining !== undefined && subscriptionData.daysRemaining !== null) {
    daysRemaining = subscriptionData.daysRemaining;
  } else if (subscriptionData.expiryDate) {
    const now = new Date();
    const expiryDate = new Date(subscriptionData.expiryDate);
    const diffTime = expiryDate.getTime() - now.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    daysRemaining = diffDays > 0 ? diffDays : 0;
  } else {
    daysRemaining = 3;
  }

  daysRemaining = Math.max(0, daysRemaining);

  return (
    <div
      className="subscription-status-root relative flex h-full flex-col gap-4 pb-6 pt-6 sm:gap-[15px]"
      style={{ fontFamily: "'Aeonik'" }}
    >
      {/* Header — was fixed w-[340px]; fluid on mobile */}
      <div className="subscription-status-header relative flex items-start gap-3">
        <div className="relative h-10 w-10 shrink-0 rounded-[10px] bg-gradient-to-b from-[rgba(178,76,255,0.2)] to-[rgba(255,63,191,0.2)] shadow-[0px_10px_15px_-3px_rgba(178,76,255,0.5),0px_4px_6px_-4px_rgba(178,76,255,0.5)]">
          <div className="absolute left-[2px] top-[2px] flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#050814]">
            <div className="relative h-5 w-5">
              {!iconErrors["subscription-main"] ? (
                <div className="absolute inset-[-75.84%]">
                  <img
                    alt="Subscription"
                    className="block h-full w-full max-w-none"
                    src={imgIcon}
                    onError={() => setIconErrors((prev) => ({ ...prev, "subscription-main": true }))}
                  />
                </div>
              ) : (
                <CreditCard className="h-5 w-5 text-[#d08cff]" />
              )}
            </div>
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-base font-medium leading-6 text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
              Subscription Status
            </p>
            <p className="text-sm leading-5 text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>
              {isPaid ? "Monthly Plan" : "Free Trial"}
            </p>
          </div>
          {!isExpired && daysRemaining > 0 && (
            <div className="relative inline-flex h-[31px] shrink-0 items-center">
              <div className="absolute inset-0 rounded-full bg-[rgba(178,76,255,0.3)] blur-md" />
              <div className="relative flex h-full items-center justify-center rounded-full bg-[rgba(8,13,31,0.8)] px-3 shadow-lg">
                <p
                  className="whitespace-nowrap text-[10px] font-medium leading-4 text-[#d08cff]"
                  style={{ fontFamily: "'Aeonik'" }}
                >
                  {daysRemaining} {daysRemaining === 1 ? "day" : "days"} remaining
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {!isPaid && !isExpired && (
        <div className="subscription-status-features relative overflow-hidden rounded-[10px] border border-[rgba(38,52,83,0.3)] bg-[rgba(8,13,31,0.4)] p-4">
          <p className="mb-3 text-sm leading-5 text-[#f9faff]" style={{ fontFamily: "'Aeonik'" }}>
            Upgrade to unlock full features
          </p>
          <ul className="flex flex-col gap-2">
            {[
              { color: "#d08cff", text: "Unlimited employee management" },
              { color: "#ff7bd4", text: "Advanced attendance tracking" },
              { color: "#76b4ff", text: "Comprehensive payroll reports" },
              { color: "#d08cff", text: "Priority support" },
            ].map((feature) => (
              <li key={feature.text} className="flex items-start gap-3.5">
                <span
                  className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full shadow-[0px_0px_6px_0px_rgba(178,76,255,0.6)]"
                  style={{ backgroundColor: feature.color }}
                />
                <span className="text-sm leading-5 text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>
                  {feature.text}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!isPaid && (
        <button
          onClick={() => upgradeMutation.mutate()}
          disabled={upgradeMutation.isPending}
          className="subscription-status-upgrade relative h-[46px] w-full overflow-hidden rounded-[14px] bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] transition-opacity hover:opacity-80 disabled:opacity-50"
        >
          <div
            className="pointer-events-none absolute inset-0 rounded-[14px]"
            style={{
              padding: "1px",
              background:
                "linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)",
              WebkitMask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
              WebkitMaskComposite: "xor",
              mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
              maskComposite: "exclude",
            }}
          />
          <div className="relative z-10 flex h-full items-center justify-center gap-2 px-3">
            {!iconErrors["subscription-upgrade"] ? (
              <img
                alt=""
                className="h-5 w-5 shrink-0"
                src={imgIcon1}
                onError={() => setIconErrors((prev) => ({ ...prev, "subscription-upgrade": true }))}
              />
            ) : (
              <Sparkles className="h-5 w-5 shrink-0 text-[#f9faff]" />
            )}
            <p
              className="text-center text-xs font-medium leading-6 text-[#f9faff] sm:whitespace-nowrap"
              style={{ fontFamily: "'Aeonik'" }}
            >
              {upgradeMutation.isPending
                ? "Processing..."
                : tier1MonthlyPrice
                  ? `Upgrade to Paid Plan - $${tier1MonthlyPrice}/month`
                  : "Upgrade to Paid Plan"}
            </p>
          </div>
        </button>
      )}

      {isExpired && (
        <div className="subscription-status-expired rounded-lg border border-[rgba(239,68,68,0.3)] bg-[rgba(239,68,68,0.1)] px-4 py-4">
          <p className="text-sm font-medium text-[#ef4444]" style={{ fontFamily: "'Aeonik'" }}>
            Your {isPaid ? "subscription" : "trial"} has expired
          </p>
          <p className="mt-1 text-sm text-[#c3c8d9]" style={{ fontFamily: "'Aeonik'" }}>
            Subscribe to continue using StaffSynth and access all features.
          </p>
        </div>
      )}
    </div>
  );
}
