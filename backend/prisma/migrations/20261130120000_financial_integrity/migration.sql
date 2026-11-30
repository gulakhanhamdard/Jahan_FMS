-- Admission numbers identify a student across the whole institute, not per
-- staff account. Existing duplicates must be resolved by an administrator
-- before this migration can be applied.
CREATE UNIQUE INDEX "Student_admissionNo_key" ON "Student"("admissionNo");

-- A refund is posted to the exact instalments that received the payment, so
-- editing or deleting the refund can reverse the same amounts.
CREATE TABLE "RefundAllocation" (
    "id" SERIAL NOT NULL,
    "refundId" INTEGER NOT NULL,
    "installmentId" INTEGER NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "userId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RefundAllocation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RefundAllocation_refundId_installmentId_key" ON "RefundAllocation"("refundId", "installmentId");
CREATE INDEX "RefundAllocation_installmentId_idx" ON "RefundAllocation"("installmentId");
CREATE INDEX "RefundAllocation_userId_idx" ON "RefundAllocation"("userId");

ALTER TABLE "RefundAllocation" ADD CONSTRAINT "RefundAllocation_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "Refund"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RefundAllocation" ADD CONSTRAINT "RefundAllocation_installmentId_fkey" FOREIGN KEY ("installmentId") REFERENCES "FeeInstallment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RefundAllocation" ADD CONSTRAINT "RefundAllocation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Durable audit log and a shared login throttle.
CREATE TABLE "AuditLog" (
    "id" BIGSERIAL NOT NULL,
    "actorId" INTEGER,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "status" INTEGER NOT NULL,
    "ip" TEXT,
    "userAgent" TEXT,
    "replay" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AuditLog_actorId_createdAt_idx" ON "AuditLog"("actorId", "createdAt");
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

CREATE TABLE "LoginAttempt" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LoginAttempt_pkey" PRIMARY KEY ("key")
);

-- Free-form strings were accepted by the application but never enforced by
-- the database. Add constraints so a bad import cannot corrupt reports.
DO $$ BEGIN
    ALTER TABLE "User" ADD CONSTRAINT "User_role_check" CHECK ("role" IN ('ADMIN', 'FINANCE', 'TEACHER', 'STUDENT'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "Student" ADD CONSTRAINT "Student_status_check" CHECK ("status" IN ('ACTIVE', 'INACTIVE'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "FeeType" ADD CONSTRAINT "FeeType_period_check" CHECK ("period" IN ('MONTHLY', 'SESSION', 'ONE_TIME'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "StudentFee" ADD CONSTRAINT "StudentFee_discountType_check" CHECK ("discountType" IN ('NONE', 'FIXED', 'PERCENTAGE'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "FeeInstallment" ADD CONSTRAINT "FeeInstallment_status_check" CHECK ("status" IN ('PENDING', 'PARTIAL', 'PAID'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER TABLE "Staff" ADD CONSTRAINT "Staff_designation_check" CHECK ("designation" IN ('TEACHER', 'ADMIN', 'SUPPORT'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
