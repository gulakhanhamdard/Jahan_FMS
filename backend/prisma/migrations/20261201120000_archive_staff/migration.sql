-- Archive staff instead of deleting their salary and payroll history.
ALTER TABLE "Staff" ADD COLUMN "deletedAt" TIMESTAMP(3);

CREATE INDEX "Staff_deletedAt_idx" ON "Staff"("deletedAt");
