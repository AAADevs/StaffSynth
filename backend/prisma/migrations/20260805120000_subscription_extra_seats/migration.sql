-- Seat addon price IDs on plans + per-subscription extra seat counts

ALTER TABLE "SubscriptionPlan"
  ADD COLUMN IF NOT EXISTS "paddleSeatPriceIdMonthly" TEXT,
  ADD COLUMN IF NOT EXISTS "paddleSeatPriceIdYearly" TEXT;

CREATE INDEX IF NOT EXISTS "SubscriptionPlan_paddleSeatPriceIdMonthly_idx"
  ON "SubscriptionPlan"("paddleSeatPriceIdMonthly");
CREATE INDEX IF NOT EXISTS "SubscriptionPlan_paddleSeatPriceIdYearly_idx"
  ON "SubscriptionPlan"("paddleSeatPriceIdYearly");

ALTER TABLE "Subscription"
  ADD COLUMN IF NOT EXISTS "extraUsers" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "pendingExtraUsers" INTEGER;
