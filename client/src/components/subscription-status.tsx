import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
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

  const { data: subscription, isLoading, error } = useQuery<SubscriptionData>({
    queryKey: ["/api/subscription/status"],
    retry: false,
    refetchOnWindowFocus: false,
    // Return null instead of throwing on 404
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
        // Return null for any error, so we can show default content
        console.warn("Subscription status fetch failed:", err);
        return null;
      }
    },
  });

  // Fetch Tier 1 plan pricing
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

  // Show loading state only while actually loading
  if (isLoading) {
    return (
      <div className="relative h-full flex flex-col gap-[15px] items-center justify-center">
        <div className="h-11 w-48 bg-[rgba(8,13,31,0.6)] rounded-lg animate-pulse" />
        <div className="h-40 bg-[rgba(8,13,31,0.4)] rounded-lg animate-pulse" />
      </div>
    );
  }

  // Default values when no subscription exists or API returns error/404
  const defaultSubscription: SubscriptionData = {
    id: 0,
    planType: "trial",
    status: "active",
    startDate: new Date().toISOString(),
    expiryDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(), // 3 days from now
    monthlyPrice: "8",
    isActive: true,
    daysRemaining: 3,
  };

  const subscriptionData = subscription || defaultSubscription;
  const isPaid = subscriptionData.planType === "paid";
  const isExpired = subscriptionData.status === "expired" || !subscriptionData.isActive;
  const tier1MonthlyPrice = formatMonthlyPrice(tier1Plan?.monthlyPrice);
  
  // Calculate days remaining accurately from expiry date
  // Use backend value if available, otherwise calculate from expiry date
  let daysRemaining: number;
  if (subscriptionData.daysRemaining !== undefined && subscriptionData.daysRemaining !== null) {
    // Use the backend-calculated value (most accurate)
    daysRemaining = subscriptionData.daysRemaining;
  } else if (subscriptionData.expiryDate) {
    // Calculate client-side if backend value not provided
    const now = new Date();
    const expiryDate = new Date(subscriptionData.expiryDate);
    const diffTime = expiryDate.getTime() - now.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    daysRemaining = diffDays > 0 ? diffDays : 0;
  } else {
    // Fallback to default only if no data available
    daysRemaining = 3;
  }
  
  // Ensure daysRemaining is never negative
  daysRemaining = Math.max(0, daysRemaining);

  return (
    <div className="relative h-full flex flex-col gap-[15px] items-center pt-6" style={{ fontFamily: "'Aeonik'" }}>
      {/* Header */}
      <div className="relative h-[44px] w-[340px]">
        <div className="absolute left-[52px] top-0 flex items-center justify-between w-[287px]">
          <div className="flex flex-col items-start justify-center">
            <p className="text-base font-medium text-[#f9faff] leading-[24px]" style={{ fontFamily: "'Aeonik'" }}>
              Subscription Status
            </p>
            <p className="text-sm text-[#c3c8d9] leading-[20px]" style={{ fontFamily: "'Aeonik'" }}>
              {isPaid ? "Monthly Plan" : "Free Trial"}
            </p>
          </div>
          {!isExpired && daysRemaining > 0 && (
            <div className="relative h-[31px] inline-flex items-center">
              <div className="absolute bg-[rgba(178,76,255,0.3)] blur-md h-[31px] left-[0.5px] rounded-full top-0 right-0" />
              <div className="absolute bg-[rgba(8,13,31,0.8)] h-[31px] left-[0.5px] rounded-full shadow-[0px_20px_25px_-5px_rgba(0,0,0,0.1),0px_8px_10px_-6px_rgba(0,0,0,0.1)] top-0 right-0" />
              <div className="relative flex items-center justify-center px-3 h-full">
                <p className="text-[10px] font-medium text-[#d08cff] leading-[16px] whitespace-nowrap" style={{ fontFamily: "'Aeonik'" }}>
                  {daysRemaining} {daysRemaining === 1 ? "day" : "days"} remaining
                </p>
              </div>
            </div>
          )}
        </div>
        {/* Icon */}
        <div className="absolute bg-gradient-to-b from-[rgba(178,76,255,0.2)] to-[rgba(255,63,191,0.2)] rounded-[10px] shadow-[0px_10px_15px_-3px_rgba(178,76,255,0.5),0px_4px_6px_-4px_rgba(178,76,255,0.5)] w-10 h-10 left-0 top-[2px]">
          <div className="absolute bg-[#050814] flex items-center justify-center left-[2px] rounded-[10px] w-9 h-9 top-[2px]">
            <div className="relative w-5 h-5">
              {!iconErrors["subscription-main"] ? (
                <div className="absolute inset-[-75.84%]">
                  <img
                    alt="Subscription"
                    className="block max-w-none w-full h-full"
                    src={imgIcon}
                    onError={() => setIconErrors((prev) => ({ ...prev, "subscription-main": true }))}
                  />
                </div>
              ) : (
                <CreditCard className="w-5 h-5 text-[#d08cff]" />
              )}
            </div>
          </div>
          <div className="absolute bg-gradient-to-b blur-md from-[#b24cff] left-0 opacity-40 rounded-[10px] w-10 h-10 to-[#ff3fbf] top-0" />
        </div>
      </div>

      {/* Features List */}
      {!isPaid && !isExpired && (
        <div className="relative h-[168px] rounded-[10px] w-[340px] overflow-hidden">
          <div className="absolute bg-[rgba(8,13,31,0.4)] h-[168px] left-0 top-0 w-[340px]" />
          <div className="absolute border border-[rgba(38,52,83,0.3)] border-solid h-[168px] left-0 rounded-[10px] top-0 w-[340px]" />
          <div className="absolute flex flex-col gap-3 h-[136px] items-start left-4 top-4 w-[224px]">
            <div className="h-5 relative w-full">
              <p className="absolute text-sm text-[#f9faff] leading-[20px] left-0 top-[-1px]" style={{ fontFamily: "'Aeonik'" }}>
                Upgrade to unlock full features
              </p>
            </div>
            <div className="flex flex-col gap-2 h-[104px] items-start relative w-full">
              <div className="h-5 relative w-full">
                <div className="absolute bg-[#d08cff] left-0 rounded-full shadow-[0px_0px_6px_0px_rgba(178,76,255,0.6)] w-1.5 h-1.5 top-[7px]" />
                <p className="absolute text-sm text-[#c3c8d9] leading-[20px] left-[14px] top-[-1px] whitespace-nowrap" style={{ fontFamily: "'Aeonik'" }}>
                  Unlimited employee management
                </p>
              </div>
              <div className="h-5 relative w-full">
                <div className="absolute bg-[#ff7bd4] left-0 rounded-full shadow-[0px_0px_6px_0px_rgba(255,63,191,0.6)] w-1.5 h-1.5 top-[7px]" />
                <p className="absolute text-sm text-[#c3c8d9] leading-[20px] left-[14px] top-[-1px]" style={{ fontFamily: "'Aeonik'" }}>
                  Advanced attendance tracking
                </p>
              </div>
              <div className="h-5 relative w-full">
                <div className="absolute bg-[#76b4ff] left-0 rounded-full shadow-[0px_0px_6px_0px_rgba(47,140,255,0.6)] w-1.5 h-1.5 top-[7px]" />
                <p className="absolute text-sm text-[#c3c8d9] leading-[20px] left-[14px] top-[-1px]" style={{ fontFamily: "'Aeonik'" }}>
                  Comprehensive payroll reports
                </p>
              </div>
              <div className="h-5 relative w-full">
                <div className="absolute bg-[#d08cff] left-0 rounded-full shadow-[0px_0px_6px_0px_rgba(178,76,255,0.6)] w-1.5 h-1.5 top-[7px]" />
                <p className="absolute text-sm text-[#c3c8d9] leading-[20px] left-[14px] top-[-1px]" style={{ fontFamily: "'Aeonik'" }}>
                  Priority support
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Upgrade Button */}
      {!isPaid && (
        <button
          onClick={() => upgradeMutation.mutate()}
          disabled={upgradeMutation.isPending}
          className="relative overflow-hidden rounded-[14px] w-[340px] h-[46px] hover:opacity-80 transition-opacity disabled:opacity-50 bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)]"
        >
          {/* -45 degree static light sweep on border only */}
          <div
            className="absolute inset-0 rounded-[14px]"
            style={{
              padding: '1px',
              background: 'linear-gradient(-45deg, rgba(255,255,255,0.4) 0%, rgba(255,255,255,0.15) 25%, rgba(255,255,255,0.05) 50%, rgba(255,255,255,0.15) 75%, rgba(255,255,255,0.4) 100%)',
              WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              WebkitMaskComposite: 'xor',
              mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              maskComposite: 'exclude',
              pointerEvents: 'none'
            }}
          />
          <div className="absolute flex gap-2 h-6 items-center justify-center left-1/2 rounded-[14px] top-1/2 -translate-x-1/2 -translate-y-1/2 z-10">
            <div className="relative w-5 h-5">
              {!iconErrors["subscription-upgrade"] ? (
                <div className="absolute inset-[-75.84%_-71.68%]">
                  <img
                    alt="Upgrade"
                    className="block max-w-none w-full h-full"
                    src={imgIcon1}
                    onError={() => setIconErrors((prev) => ({ ...prev, "subscription-upgrade": true }))}
                  />
                </div>
              ) : (
                <Sparkles className="w-5 h-5 text-[#f9faff]" />
              )}
            </div>
            <p className="text-xs font-medium text-[#f9faff] text-center leading-[24px] whitespace-nowrap" style={{ fontFamily: "'Aeonik'" }}>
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
        <div className="bg-[rgba(239,68,68,0.1)] border border-[rgba(239,68,68,0.3)] rounded-lg w-[340px] px-4 py-4">
          <p className="text-sm font-medium text-[#ef4444]" style={{ fontFamily: "'Aeonik'" }}>
            Your {isPaid ? "subscription" : "trial"} has expired
          </p>
          <p className="text-sm text-[#c3c8d9] mt-1" style={{ fontFamily: "'Aeonik'" }}>
            Subscribe to continue using StaffSynth and access all features.
          </p>
        </div>
      )}
    </div>
  );
}
