-- ESS MVP: published announcements and employee-scoped tasks.
CREATE TABLE IF NOT EXISTS "Announcement" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "audience" TEXT NOT NULL DEFAULT 'all',
  "isPublished" BOOLEAN NOT NULL DEFAULT true,
  "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3),
  "createdBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Announcement_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Announcement_tenantId_fkey'
  ) THEN
    ALTER TABLE "Announcement"
      ADD CONSTRAINT "Announcement_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "Announcement_tenantId_isPublished_publishedAt_idx"
  ON "Announcement"("tenantId", "isPublished", "publishedAt");

CREATE INDEX IF NOT EXISTS "Announcement_tenantId_expiresAt_idx"
  ON "Announcement"("tenantId", "expiresAt");

CREATE TABLE IF NOT EXISTS "Task" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "assignedEmployeeId" TEXT NOT NULL,
  "createdByUserId" TEXT,
  "title" TEXT NOT NULL,
  "description" TEXT,
  "priority" TEXT NOT NULL DEFAULT 'normal',
  "status" TEXT NOT NULL DEFAULT 'todo',
  "dueDate" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Task_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Task_tenantId_fkey'
  ) THEN
    ALTER TABLE "Task"
      ADD CONSTRAINT "Task_tenantId_fkey"
      FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'Task_assignedEmployeeId_fkey'
  ) THEN
    ALTER TABLE "Task"
      ADD CONSTRAINT "Task_assignedEmployeeId_fkey"
      FOREIGN KEY ("assignedEmployeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "Task_tenantId_assignedEmployeeId_status_idx"
  ON "Task"("tenantId", "assignedEmployeeId", "status");

CREATE INDEX IF NOT EXISTS "Task_tenantId_dueDate_idx"
  ON "Task"("tenantId", "dueDate");
