-- Persist house/other allowances on payroll entries (included in MVP calc).
ALTER TABLE "Payroll"
  ADD COLUMN IF NOT EXISTS "houseAllowance" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "otherAllowances" DECIMAL(65,30) NOT NULL DEFAULT 0;
