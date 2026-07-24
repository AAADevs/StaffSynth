-- Employee offboarding: keep soft-delete separate; HR only disables via offboard
ALTER TABLE "Employee"
  ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "offboardedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "offboardedBy" TEXT;

CREATE INDEX IF NOT EXISTS "Employee_tenantId_isActive_status_idx"
  ON "Employee"("tenantId", "isActive", "status");

CREATE TABLE IF NOT EXISTS "EmployeeOffboarding" (
  "id" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "reasonForLeaving" TEXT NOT NULL,
  "resignationDate" TIMESTAMP(3),
  "lastWorkingDay" TIMESTAMP(3) NOT NULL,
  "noticePeriod" TEXT,
  "effectiveTerminationDate" TIMESTAMP(3),
  "exitType" TEXT,
  "rehireEligible" BOOLEAN NOT NULL DEFAULT false,
  "hrRemarks" TEXT,
  "reportingManagerClearance" TEXT NOT NULL DEFAULT 'Pending',
  "hrClearance" TEXT NOT NULL DEFAULT 'Pending',
  "itClearance" TEXT NOT NULL DEFAULT 'Pending',
  "financeClearance" TEXT NOT NULL DEFAULT 'Pending',
  "administrationClearance" TEXT NOT NULL DEFAULT 'Pending',
  "lastSalary" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "pendingSalary" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "leaveEncashment" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "bonus" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "overtime" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "deductions" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "loanRecovery" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "finalSettlementAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "paymentMethod" TEXT,
  "settlementDate" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "completedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EmployeeOffboarding_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "EmployeeOffboarding_employeeId_key"
  ON "EmployeeOffboarding"("employeeId");

CREATE INDEX IF NOT EXISTS "EmployeeOffboarding_tenantId_idx"
  ON "EmployeeOffboarding"("tenantId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'EmployeeOffboarding_employeeId_fkey'
  ) THEN
    ALTER TABLE "EmployeeOffboarding"
      ADD CONSTRAINT "EmployeeOffboarding_employeeId_fkey"
      FOREIGN KEY ("employeeId") REFERENCES "Employee"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Evolve schema when an earlier version of this table already exists
ALTER TABLE "EmployeeOffboarding"
  ADD COLUMN IF NOT EXISTS "noticePeriod" TEXT,
  ADD COLUMN IF NOT EXISTS "effectiveTerminationDate" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "exitType" TEXT,
  ADD COLUMN IF NOT EXISTS "lastSalary" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "pendingSalary" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "leaveEncashment" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "bonus" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "overtime" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "deductions" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "loanRecovery" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "finalSettlementAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "paymentMethod" TEXT,
  ADD COLUMN IF NOT EXISTS "settlementDate" TIMESTAMP(3);

ALTER TABLE "EmployeeOffboarding"
  DROP COLUMN IF EXISTS "noticeStartDate",
  DROP COLUMN IF EXISTS "noticeEndDate",
  DROP COLUMN IF EXISTS "exitInterviewConducted",
  DROP COLUMN IF EXISTS "exitInterviewRemarks",
  DROP COLUMN IF EXISTS "additionalNotes";
