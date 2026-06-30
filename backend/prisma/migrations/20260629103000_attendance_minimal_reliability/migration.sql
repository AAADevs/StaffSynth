-- Minimal attendance reliability improvements.

CREATE TABLE IF NOT EXISTS "AttendancePolicy" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "gracePeriodMinutes" INTEGER NOT NULL DEFAULT 0,
  "lateThresholdMinutes" INTEGER NOT NULL DEFAULT 0,
  "earlyOutThresholdMinutes" INTEGER NOT NULL DEFAULT 0,
  "halfDayThresholdMinutes" INTEGER NOT NULL DEFAULT 240,
  "presentThresholdMinutes" INTEGER NOT NULL DEFAULT 360,
  "otThresholdMinutes" INTEGER NOT NULL DEFAULT 480,
  "defaultBreakMinutes" INTEGER NOT NULL DEFAULT 0,
  "maxShiftMinutes" INTEGER NOT NULL DEFAULT 960,
  "requireOtApproval" BOOLEAN NOT NULL DEFAULT false,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AttendancePolicy_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "AttendancePolicy_tenantId_name_key"
  ON "AttendancePolicy"("tenantId", "name");
CREATE INDEX IF NOT EXISTS "AttendancePolicy_tenantId_isDefault_idx"
  ON "AttendancePolicy"("tenantId", "isDefault");
CREATE INDEX IF NOT EXISTS "AttendancePolicy_tenantId_isActive_idx"
  ON "AttendancePolicy"("tenantId", "isActive");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'AttendancePolicy_tenantId_fkey'
  ) THEN
    ALTER TABLE "AttendancePolicy"
      ADD CONSTRAINT "AttendancePolicy_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "Department" ADD COLUMN IF NOT EXISTS "policyId" TEXT;
CREATE INDEX IF NOT EXISTS "Department_tenantId_policyId_idx"
  ON "Department"("tenantId", "policyId");
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Department_policyId_fkey'
  ) THEN
    ALTER TABLE "Department"
      ADD CONSTRAINT "Department_policyId_fkey"
      FOREIGN KEY ("policyId") REFERENCES "AttendancePolicy"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "policyId" TEXT;
CREATE INDEX IF NOT EXISTS "Employee_tenantId_policyId_idx"
  ON "Employee"("tenantId", "policyId");
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Employee_policyId_fkey'
  ) THEN
    ALTER TABLE "Employee"
      ADD CONSTRAINT "Employee_policyId_fkey"
      FOREIGN KEY ("policyId") REFERENCES "AttendancePolicy"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "Attendance" ADD COLUMN IF NOT EXISTS "policyId" TEXT;
ALTER TABLE "Attendance" ADD COLUMN IF NOT EXISTS "breakMinutes" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Attendance" ADD COLUMN IF NOT EXISTS "lateMinutes" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Attendance" ADD COLUMN IF NOT EXISTS "earlyOutMinutes" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Attendance" ADD COLUMN IF NOT EXISTS "overtimeMinutes" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Attendance" ADD COLUMN IF NOT EXISTS "approvedOvertimeMinutes" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Attendance" ADD COLUMN IF NOT EXISTS "totalWorkedMinutes" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Attendance" ADD COLUMN IF NOT EXISTS "payableMinutes" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Attendance" ADD COLUMN IF NOT EXISTS "statusReason" TEXT;
ALTER TABLE "Attendance" ADD COLUMN IF NOT EXISTS "method" TEXT NOT NULL DEFAULT 'BIOMETRIC';
CREATE INDEX IF NOT EXISTS "Attendance_tenantId_policyId_idx"
  ON "Attendance"("tenantId", "policyId");
CREATE INDEX IF NOT EXISTS "Attendance_tenantId_method_idx"
  ON "Attendance"("tenantId", "method");
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Attendance_policyId_fkey'
  ) THEN
    ALTER TABLE "Attendance"
      ADD CONSTRAINT "Attendance_policyId_fkey"
      FOREIGN KEY ("policyId") REFERENCES "AttendancePolicy"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "AttendanceOverrideRequest"
  ADD COLUMN IF NOT EXISTS "requestType" TEXT NOT NULL DEFAULT 'TIME_CORRECTION';
CREATE INDEX IF NOT EXISTS "AttendanceOverrideRequest_tenantId_requestType_idx"
  ON "AttendanceOverrideRequest"("tenantId", "requestType");

INSERT INTO "AttendancePolicy" (
  "id",
  "tenantId",
  "name",
  "description",
  "gracePeriodMinutes",
  "halfDayThresholdMinutes",
  "presentThresholdMinutes",
  "otThresholdMinutes",
  "defaultBreakMinutes",
  "maxShiftMinutes",
  "isDefault"
)
SELECT
  'default-policy-' || ts."tenantId",
  ts."tenantId",
  'Default Attendance Policy',
  'Generated from tenant attendance settings',
  0,
  GREATEST(0, ROUND(COALESCE(ts."minHoursForHalfDay", 4) * 60))::int,
  GREATEST(0, ROUND(COALESCE(ts."minHoursForPresent", 6) * 60))::int,
  480,
  0,
  GREATEST(1, COALESCE(ts."maxShiftDurationHours", 16) * 60),
  true
FROM "TenantSetting" ts
WHERE NOT EXISTS (
  SELECT 1
  FROM "AttendancePolicy" ap
  WHERE ap."tenantId" = ts."tenantId"
    AND ap."isDefault" = true
);

UPDATE "Attendance" a
SET
  "totalWorkedMinutes" = GREATEST(0, ROUND(COALESCE(a."totalHours", 0) * 60))::int,
  "payableMinutes" = GREATEST(0, ROUND(COALESCE(a."totalHours", 0) * 60))::int,
  "method" = CASE
    WHEN a."source" = 'manual' OR a."isManualEdit" = true THEN 'MANUAL'
    WHEN a."source" = 'system' THEN 'SYSTEM'
    ELSE 'BIOMETRIC'
  END,
  "policyId" = ap."id"
FROM "AttendancePolicy" ap
WHERE a."tenantId" = ap."tenantId"
  AND ap."isDefault" = true
  AND a."policyId" IS NULL;
