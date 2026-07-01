ALTER TABLE "Employee"
ADD COLUMN IF NOT EXISTS "reportingManagerId" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "Employee_tenantId_id_key"
ON "Employee"("tenantId", "id");

CREATE INDEX IF NOT EXISTS "Employee_tenantId_reportingManagerId_idx"
ON "Employee"("tenantId", "reportingManagerId");

ALTER TABLE "Employee"
ADD CONSTRAINT "Employee_tenantId_reportingManagerId_fkey"
FOREIGN KEY ("tenantId", "reportingManagerId")
REFERENCES "Employee"("tenantId", "id")
ON DELETE NO ACTION
ON UPDATE CASCADE;
