CREATE TYPE "PaymentProvider" AS ENUM ('PADDLE', 'STRIPE', 'LEMON_SQUEEZY');

CREATE TYPE "SubscriptionStatus_new" AS ENUM ('TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELED', 'EXPIRED');

DELETE FROM "Subscription" AS older
USING "Subscription" AS newer
WHERE older."tenantId" = newer."tenantId"
  AND older."createdAt" < newer."createdAt";

ALTER TABLE "Subscription" ADD COLUMN "status_mig" TEXT;

UPDATE "Subscription" AS s
SET "status_mig" = CASE
  WHEN s."status"::text = 'active' AND p."slug" = 'free-trial' THEN 'TRIALING'
  WHEN s."status"::text = 'active' THEN 'ACTIVE'
  WHEN s."status"::text = 'expired' THEN 'EXPIRED'
  WHEN s."status"::text = 'cancelled' THEN 'CANCELED'
  WHEN s."status"::text = 'suspended' THEN 'PAST_DUE'
  ELSE 'TRIALING'
END
FROM "SubscriptionPlan" AS p
WHERE p."id" = s."planId";

UPDATE "Subscription"
SET "status_mig" = 'TRIALING'
WHERE "status_mig" IS NULL;

-- Billing columns
ALTER TABLE "Subscription"
  ADD COLUMN "provider" "PaymentProvider",
  ADD COLUMN "providerSubscriptionId" TEXT,
  ADD COLUMN "providerCustomerId" TEXT,
  ADD COLUMN "providerPriceId" TEXT,
  ADD COLUMN "currentPeriodEnd" TIMESTAMP(3);

UPDATE "Subscription"
SET "currentPeriodEnd" = "expiryDate"
WHERE "currentPeriodEnd" IS NULL;

-- Swap status enum
ALTER TABLE "Subscription" ALTER COLUMN "status" DROP DEFAULT;

ALTER TABLE "Subscription"
  ALTER COLUMN "status" TYPE "SubscriptionStatus_new"
  USING ("status_mig"::"SubscriptionStatus_new");

ALTER TABLE "Subscription" DROP COLUMN "status_mig";

DROP TYPE "SubscriptionStatus";
ALTER TYPE "SubscriptionStatus_new" RENAME TO "SubscriptionStatus";

ALTER TABLE "Subscription"
  ALTER COLUMN "status" SET DEFAULT 'TRIALING'::"SubscriptionStatus";

-- Drop legacy expiryDate + old indexes
DROP INDEX IF EXISTS "Subscription_expiryDate_idx";
DROP INDEX IF EXISTS "Subscription_tenantId_idx";

ALTER TABLE "Subscription" DROP COLUMN "expiryDate";

CREATE UNIQUE INDEX "Subscription_tenantId_key" ON "Subscription"("tenantId");
CREATE UNIQUE INDEX "Subscription_providerSubscriptionId_key"
  ON "Subscription"("providerSubscriptionId");
CREATE INDEX "Subscription_currentPeriodEnd_idx" ON "Subscription"("currentPeriodEnd");
