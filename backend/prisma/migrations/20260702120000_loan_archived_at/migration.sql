-- AlterTable
ALTER TABLE "Loan" ADD COLUMN "archivedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Loan_tenantId_archivedAt_idx" ON "Loan"("tenantId", "archivedAt");
