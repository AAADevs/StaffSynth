import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { CreditCard, Sparkles } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { getPlanBySlug, type PlanSlug } from "@/lib/subscription-plans";

const aeonik = { fontFamily: "'Aeonik', sans-serif" } as const;

type SubscriptionStatusResponse = {
  status?: string;
  isActive?: boolean;
  daysRemaining?: number;
  currentPeriodEnd?: string | null;
  plan?: { slug?: string; name?: string };
};

export function SubscriptionStatus() {
  const { data: subscription, isLoading } = useQuery<SubscriptionStatusResponse | null>({
    queryKey: ["/api/subscription/status"],
    retry: false,
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/subscription/status");
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("Failed to fetch subscription status");
      return res.json();
    },
  });

  const planSlug = (subscription?.plan?.slug ?? "free-trial") as PlanSlug;
  const currentPlan = getPlanBySlug(planSlug);
  const status = (subscription?.status ?? "").toUpperCase();
  const isTrial = status === "TRIALING" || planSlug === "free-trial";
  const isActive = Boolean(subscription?.isActive);
  const isExpired = !isActive;
  const daysRemaining = subscription?.daysRemaining ?? 0;
  const planLabel = isTrial
    ? "Free Trial"
    : subscription?.plan?.name ?? currentPlan?.name ?? "Paid Plan";

  if (isLoading) {
    return (
      <div
        className="subscription-status-root relative flex h-full flex-col gap-4 pb-6 pt-6"
        style={aeonik}
      >
        <div className="h-24 animate-pulse rounded-[10px] bg-[rgba(8,13,31,0.5)]" />
      </div>
    );
  }

  return (
    <div
      className="subscription-status-root relative flex h-full flex-col gap-4 pb-6 pt-6 sm:gap-[15px]"
      style={aeonik}
    >
      <div className="subscription-status-header relative flex items-start gap-3">
        <div className="relative h-10 w-10 shrink-0 rounded-[10px] bg-gradient-to-b from-[rgba(178,76,255,0.2)] to-[rgba(255,63,191,0.2)] shadow-[0px_10px_15px_-3px_rgba(178,76,255,0.5),0px_4px_6px_-4px_rgba(178,76,255,0.5)]">
          <div className="absolute left-[2px] top-[2px] flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#050814]">
            <CreditCard className="h-5 w-5 text-[#d08cff]" />
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-base font-medium leading-6 text-[#f9faff]">Subscription Status</p>
            <p className="text-sm leading-5 text-[#c3c8d9]">{planLabel}</p>
          </div>
          {!isExpired && daysRemaining > 0 && (
            <div className="relative inline-flex h-[31px] shrink-0 items-center">
              <div className="absolute inset-0 rounded-full bg-[rgba(178,76,255,0.3)] blur-md" />
              <div className="relative flex h-full items-center justify-center rounded-full bg-[rgba(8,13,31,0.8)] px-3 shadow-lg">
                <p className="whitespace-nowrap text-[10px] font-medium leading-4 text-[#d08cff]">
                  {daysRemaining} {daysRemaining === 1 ? "day" : "days"} remaining
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {!isExpired && isTrial && (
        <div className="subscription-status-features relative overflow-hidden rounded-[10px] border border-[rgba(38,52,83,0.3)] bg-[rgba(8,13,31,0.4)] p-4">
          <p className="mb-3 text-sm leading-5 text-[#f9faff]">Upgrade to unlock full features</p>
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
                <span className="text-sm leading-5 text-[#c3c8d9]">{feature.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!isExpired && !isTrial && (
        <div className="rounded-[10px] border border-[rgba(34,197,94,0.25)] bg-[rgba(34,197,94,0.08)] px-4 py-3">
          <p className="text-sm font-medium text-[#4ade80]">Subscription active</p>
          <p className="mt-1 text-sm text-[#c3c8d9]">
            You&apos;re on {planLabel}. Manage billing anytime from Settings.
          </p>
        </div>
      )}

      {!isExpired && (
        <Link href="/settings?tab=billing">
          <button
            type="button"
            className="subscription-status-upgrade relative h-[46px] w-full overflow-hidden rounded-[14px] bg-transparent shadow-[inset_0_0_10px_rgba(255,255,255,0.1)] transition-opacity hover:opacity-80"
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
              <Sparkles className="h-5 w-5 shrink-0 text-[#f9faff]" />
              <p className="text-center text-xs font-medium leading-6 text-[#f9faff] sm:whitespace-nowrap">
                View plans & billing
              </p>
            </div>
          </button>
        </Link>
      )}

      {isExpired && (
        <div className="subscription-status-expired rounded-lg border border-[rgba(239,68,68,0.3)] bg-[rgba(239,68,68,0.1)] px-4 py-4">
          <p className="text-sm font-medium text-[#ef4444]">Your trial has expired</p>
          <p className="mt-1 text-sm text-[#c3c8d9]">
            Subscribe to continue using StaffSynth and access all features.
          </p>
          <Link href="/settings?tab=billing">
            <button
              type="button"
              className="mt-3 text-sm font-medium text-[#76b4ff] hover:underline"
            >
              Choose a plan →
            </button>
          </Link>
        </div>
      )}
    </div>
  );
}
