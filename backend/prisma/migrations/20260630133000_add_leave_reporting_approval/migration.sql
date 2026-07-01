ALTER TABLE "LeaveApplication"
ADD COLUMN IF NOT EXISTS "assignedApproverEmployeeId" TEXT,
ADD COLUMN IF NOT EXISTS "reviewedByUserId" TEXT,
ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "approvalComment" TEXT;

CREATE INDEX IF NOT EXISTS "LeaveApplication_tenantId_assignedApproverEmployeeId_idx"
ON "LeaveApplication"("tenantId", "assignedApproverEmployeeId");

CREATE INDEX IF NOT EXISTS "LeaveApplication_tenantId_status_idx"
ON "LeaveApplication"("tenantId", "status");

ALTER TABLE "LeaveApplication"
ADD CONSTRAINT "LeaveApplication_assignedApproverEmployeeId_fkey"
FOREIGN KEY ("assignedApproverEmployeeId")
REFERENCES "Employee"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "LeaveApplication"
ADD CONSTRAINT "LeaveApplication_reviewedByUserId_fkey"
FOREIGN KEY ("reviewedByUserId")
REFERENCES "User"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;
