-- AlterTable
ALTER TABLE "Employee" ADD COLUMN "inactiveAt" TIMESTAMP(3);

-- Backfill inactive employees with their last update time
UPDATE "Employee"
SET "inactiveAt" = "updatedAt"
WHERE "status" IN ('inactive', 'terminated') AND "inactiveAt" IS NULL;
