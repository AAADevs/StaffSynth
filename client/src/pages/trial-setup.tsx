import { useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CreditCard, Shield, Sparkles } from "lucide-react";
import { PurpleLiquidButton } from "@/components/ui/purple-liquid-button";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { openPaddleCheckout } from "@/lib/paddle-checkout";
import { cn } from "@/lib/utils";
import { formatPlanPrice } from "@/lib/subscription-plans";

const aeonik = { fontFamily: "'Aeonik', sans-serif" } as const;

type StatusResponse = {
  needsCardSetup?: boolean;
  autoRenew?: boolean;
  status?: string;
  daysRemaining?: number;
  currentPeriodEnd?: string | null;
  paymentMethod?: { last4?: string } | null;
  plan?: { slug?: string; name?: string };
};

export default function TrialSetup() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const [autoRenew, setAutoRenew] = useState(true);
  const [isStarting, setIsStarting] = useState(false);

  const { data: subscription, isLoading } = useQuery<StatusResponse | null>({
    queryKey: ["/api/subscription/status"],
    retry: false,
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/subscription/status");
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("Failed to load subscription");
      return res.json();
    },
  });

  const cardReady =
    Boolean(subscription?.paymentMethod?.last4) ||
    subscription?.needsCardSetup === false;

  const startTrialMutation = useMutation({
    mutationFn: async () => {
      const checkoutRes = await apiRequest("POST", "/api/subscription/checkout", {
        planSlug: "free-trial",
        interval: "monthly",
      });
      if (!checkoutRes.ok) {
        const err = await checkoutRes.json().catch(() => ({}));
        throw new Error(err.error || err.message || "Failed to start checkout");
      }
      const checkout = await checkoutRes.json();

      await openPaddleCheckout(checkout, async (completed) => {
        const confirmRes = await apiRequest(
          "POST",
          "/api/subscription/confirm-checkout",
          {
            planSlug: "free-trial",
            transactionId: completed.transactionId,
            providerSubscriptionId: completed.providerSubscriptionId,
            startTrial: true,
            autoRenew,
          },
        );
        if (!confirmRes.ok) {
          const err = await confirmRes.json().catch(() => ({}));
          throw new Error(
            err.error || err.message || "Failed to activate trial",
          );
        }
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["/api/subscription/status"],
      });
      await queryClient.refetchQueries({
        queryKey: ["/api/subscription/status"],
      });
      toast({
        title: "Trial started",
        description: autoRenew
          ? "Your card is saved. You won't be charged during the 14-day trial. Auto-renew stays on after trial unless you turn it off."
          : "Your card is saved. Auto-renew is off — access ends when the trial finishes.",
      });
      setLocation("/");
    },
    onError: (error: Error) => {
      toast({
        title: "Unable to start trial",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleStart = async () => {
    setIsStarting(true);
    try {
      await startTrialMutation.mutateAsync();
    } finally {
      setIsStarting(false);
    }
  };

  if (isLoading) {
    return (
      <div
        className="flex min-h-screen items-center justify-center bg-[#070b18] text-[#a8b0c4]"
        style={aeonik}
      >
        Loading...
      </div>
    );
  }

  if (cardReady || subscription?.needsCardSetup === false) {
    return (
      <div
        className="flex min-h-screen items-center justify-center bg-[#070b18] px-4"
        style={aeonik}
      >
        <div className="w-full max-w-md rounded-3xl border border-white/[0.08] bg-[#0b1224] p-8 text-center">
          <p className="text-lg font-semibold text-[#f9faff]">You're all set</p>
          <p className="mt-2 text-sm text-[#8a90a3]">
            Your trial and payment method are already configured.
          </p>
          <PurpleLiquidButton
            className="mt-6 w-full"
            height={44}
            borderRadius={12}
            onClick={() => setLocation("/")}
          >
            Go to dashboard
          </PurpleLiquidButton>
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen bg-[#070b18] px-4 py-10 text-[#f9faff]"
      style={aeonik}
    >
      <div className="mx-auto grid w-full max-w-5xl gap-8 lg:grid-cols-[1.1fr_0.9fr]">
        <section className="rounded-3xl border border-white/[0.08] bg-[#0b1224]/90 p-8">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#b24cff]/15 px-3 py-1 text-xs font-medium text-[#d08cff] ring-1 ring-[#b24cff]/30">
            <Sparkles className="h-3.5 w-3.5" />
            14-day free trial
          </div>
          <h1 className="mt-5 text-3xl font-semibold tracking-tight sm:text-4xl">
            Add a card to start your trial
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#a8b0c4]">
            We collect your card now so StaffSynth can continue smoothly after
            the trial. You won't be charged for 14 days. After that, Starter (
            {formatPlanPrice(9.99)}/month) renews automatically unless you turn
            auto-renewal off.
          </p>

          <ul className="mt-8 space-y-3">
            {[
              "Full Starter access for 14 days",
              "Card saved securely with Paddle",
              "Auto-charge only if auto-renew stays on",
              "You can stop renewal anytime before day 14",
            ].map((item) => (
              <li key={item} className="flex items-start gap-3 text-sm text-[#c3c8d9]">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15">
                  <Check className="h-3 w-3 text-emerald-400" strokeWidth={2.5} />
                </span>
                {item}
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-3xl border border-white/[0.08] bg-[#0b1224] p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#b24cff]/15">
              <CreditCard className="h-5 w-5 text-[#d08cff]" />
            </div>
            <div>
              <h2 className="text-lg font-semibold">Payment & renewal</h2>
              <p className="text-xs text-[#7d8499]">Secure checkout powered by Paddle</p>
            </div>
          </div>

          <label
            className={cn(
              "mt-8 flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition-colors",
              autoRenew
                ? "border-[#b24cff]/40 bg-[#b24cff]/10"
                : "border-white/[0.08] bg-white/[0.03]",
            )}
          >
            <input
              type="checkbox"
              checked={autoRenew}
              onChange={(e) => setAutoRenew(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-white/20 bg-transparent"
            />
            <span>
              <span className="block text-sm font-medium text-[#f9faff]">
                Enable auto-renewal
              </span>
              <span className="mt-1 block text-xs leading-relaxed text-[#8a90a3]">
                {autoRenew
                  ? "After 14 days your card is charged for Starter and you stay on the paid plan."
                  : "Trial ends with no charge. Access stops when the 14 days finish."}
              </span>
            </span>
          </label>

          <div className="mt-5 flex items-start gap-2 rounded-xl border border-white/[0.06] bg-black/20 px-3 py-3 text-xs text-[#8a90a3]">
            <Shield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#76b4ff]" />
            You can also turn auto-renewal off later from Settings → Billing.
          </div>

          <PurpleLiquidButton
            className="mt-8 w-full"
            height={48}
            borderRadius={14}
            disabled={isStarting || startTrialMutation.isPending}
            onClick={handleStart}
          >
            {isStarting || startTrialMutation.isPending
              ? "Opening checkout..."
              : "Add card & start 14-day trial"}
          </PurpleLiquidButton>

          <button
            type="button"
            className="mt-4 w-full text-center text-xs text-[#8a90a3] underline-offset-2 hover:text-[#c3c8d9] hover:underline"
            onClick={() => setLocation("/settings?tab=billing")}
          >
            Continue to Settings instead
          </button>
        </section>
      </div>
    </div>
  );
}
