-- Scope payroll periods to a department (independent draft → approve → lock per dept).
ALTER TABLE "PayrollPeriod" ADD COLUMN IF NOT EXISTS "departmentId" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'PayrollPeriod_departmentId_fkey'
  ) THEN
    ALTER TABLE "PayrollPeriod"
      ADD CONSTRAINT "PayrollPeriod_departmentId_fkey"
      FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DROP INDEX IF EXISTS "PayrollPeriod_tenantId_periodStart_periodEnd_key";

CREATE UNIQUE INDEX IF NOT EXISTS "PayrollPeriod_tenantId_departmentId_periodStart_periodEnd_key"
  ON "PayrollPeriod"("tenantId", "departmentId", "periodStart", "periodEnd");

CREATE INDEX IF NOT EXISTS "PayrollPeriod_tenantId_departmentId_idx"
  ON "PayrollPeriod"("tenantId", "departmentId");
