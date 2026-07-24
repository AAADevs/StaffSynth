-- Hold/exclude employees from a payroll run (skip payment + bank export).
ALTER TABLE "Payroll"
  ADD COLUMN IF NOT EXISTS "onHold" BOOLEAN NOT NULL DEFAULT false;
