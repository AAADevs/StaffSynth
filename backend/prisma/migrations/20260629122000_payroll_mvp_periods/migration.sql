-- Payroll MVP: period workflow, calculation breakdown, and paid status.
ALTER TYPE "PayrollStatus" ADD VALUE IF NOT EXISTS 'PAID';

CREATE TABLE IF NOT EXISTS "PayrollPeriod" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "month" INTEGER NOT NULL,
  "year" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "notes" TEXT,
  "approvedBy" TEXT,
  "approvedAt" TIMESTAMP(3),
  "lockedBy" TEXT,
  "lockedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PayrollPeriod_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'PayrollPeriod_tenantId_fkey'
  ) THEN
    ALTER TABLE "PayrollPeriod"
      ADD CONSTRAINT "PayrollPeriod_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "PayrollPeriod_tenantId_periodStart_periodEnd_key"
  ON "PayrollPeriod"("tenantId", "periodStart", "periodEnd");

CREATE INDEX IF NOT EXISTS "PayrollPeriod_tenantId_status_idx"
  ON "PayrollPeriod"("tenantId", "status");

ALTER TABLE "Payroll"
  ADD COLUMN IF NOT EXISTS "periodId" TEXT,
  ADD COLUMN IF NOT EXISTS "baseSalary" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "regularPay" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "overtimeHours" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "overtimeRate" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "overtimePay" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "medicalAllowance" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "transportationAllowance" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "absentDeduction" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "taxDeduction" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "loanDeduction" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "advanceDeduction" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "otherDeductions" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "totalDeductions" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "currency" TEXT NOT NULL DEFAULT 'PKR',
  ADD COLUMN IF NOT EXISTS "calculationType" TEXT NOT NULL DEFAULT 'MONTHLY',
  ADD COLUMN IF NOT EXISTS "snapshotData" JSONB,
  ADD COLUMN IF NOT EXISTS "notes" TEXT,
  ADD COLUMN IF NOT EXISTS "calculatedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "calculatedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "paidBy" TEXT,
  ADD COLUMN IF NOT EXISTS "paidAt" TIMESTAMP(3);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Payroll_periodId_fkey'
  ) THEN
    ALTER TABLE "Payroll"
      ADD CONSTRAINT "Payroll_periodId_fkey"
      FOREIGN KEY ("periodId") REFERENCES "PayrollPeriod"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "Payroll_employeeId_periodId_key"
  ON "Payroll"("employeeId", "periodId");

CREATE INDEX IF NOT EXISTS "Payroll_tenantId_periodId_idx"
  ON "Payroll"("tenantId", "periodId");
