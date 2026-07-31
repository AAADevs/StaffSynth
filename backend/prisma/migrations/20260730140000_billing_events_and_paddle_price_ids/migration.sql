-- Add Paddle price mapping on plans + idempotent billing event log

ALTER TABLE "SubscriptionPlan"
  ADD COLUMN IF NOT EXISTS "paddlePriceIdMonthly" TEXT,
  ADD COLUMN IF NOT EXISTS "paddlePriceIdYearly" TEXT;

CREATE INDEX IF NOT EXISTS "SubscriptionPlan_paddlePriceIdMonthly_idx"
  ON "SubscriptionPlan"("paddlePriceIdMonthly");
CREATE INDEX IF NOT EXISTS "SubscriptionPlan_paddlePriceIdYearly_idx"
  ON "SubscriptionPlan"("paddlePriceIdYearly");

CREATE TABLE IF NOT EXISTS "BillingEvent" (
  "id" TEXT NOT NULL,
  "provider" "PaymentProvider" NOT NULL,
  "providerEventId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "tenantId" TEXT,
  "payload" JSONB,
  "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BillingEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "BillingEvent_providerEventId_key"
  ON "BillingEvent"("providerEventId");
CREATE INDEX IF NOT EXISTS "BillingEvent_provider_processedAt_idx"
  ON "BillingEvent"("provider", "processedAt");
