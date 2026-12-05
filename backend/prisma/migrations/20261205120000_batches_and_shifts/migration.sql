-- Academic structure: intakes (batches) and time bands (shifts). Both are
-- institute-wide reference tables. Existing rows are moved into a conditional
-- legacy intake so historical fees stay attached to the intake that produced
-- them. Expenses stay unattributed because they are institute overhead until a
-- user explicitly tags them to a batch.
BEGIN;

CREATE TABLE "Batch" (
  "id" SERIAL NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT,
  "startDate" DATE,
  "endDate" DATE,
  "archivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Batch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Shift" (
  "id" SERIAL NOT NULL,
  "name" TEXT NOT NULL,
  "startTime" TEXT,
  "endTime" TEXT,
  "archivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Shift_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Batch_name_key" ON "Batch"("name");
CREATE INDEX "Batch_archivedAt_idx" ON "Batch"("archivedAt");
CREATE UNIQUE INDEX "Shift_name_key" ON "Shift"("name");
CREATE INDEX "Shift_archivedAt_idx" ON "Shift"("archivedAt");

-- Seed the common shifts. Administrators can rename or archive them later.
INSERT INTO "Shift" ("name", "startTime", "endTime", "updatedAt") VALUES
  ('Morning', '07:00', '11:00', CURRENT_TIMESTAMP),
  ('Afternoon', '12:00', '16:00', CURRENT_TIMESTAMP),
  ('Evening', '17:00', '21:00', CURRENT_TIMESTAMP)
ON CONFLICT ("name") DO NOTHING;

ALTER TABLE "Class"
  ADD COLUMN "batchId" INTEGER,
  ADD COLUMN "shiftId" INTEGER;
ALTER TABLE "Student"
  ADD COLUMN "batchId" INTEGER,
  ADD COLUMN "admissionDate" DATE;
ALTER TABLE "StudentFee"
  ADD COLUMN "batchId" INTEGER,
  ADD COLUMN "shiftId" INTEGER;
ALTER TABLE "Expense" ADD COLUMN "batchId" INTEGER;

-- Only create the legacy intake when there is historical data to attach.
INSERT INTO "Batch" ("name", "code", "updatedAt")
SELECT 'Legacy intake', 'LEGACY', CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "Class")
   OR EXISTS (SELECT 1 FROM "Student")
   OR EXISTS (SELECT 1 FROM "StudentFee")
ON CONFLICT ("name") DO NOTHING;

UPDATE "Class"
SET "batchId" = (SELECT "id" FROM "Batch" WHERE "name" = 'Legacy intake')
WHERE "batchId" IS NULL;

UPDATE "Student"
SET "batchId" = (SELECT "id" FROM "Batch" WHERE "name" = 'Legacy intake')
WHERE "batchId" IS NULL;

UPDATE "StudentFee"
SET "batchId" = (SELECT "id" FROM "Batch" WHERE "name" = 'Legacy intake')
WHERE "batchId" IS NULL;

-- Admission date drives intake reporting; existing records use the date the
-- student row was created.
UPDATE "Student"
SET "admissionDate" = "createdAt"::date
WHERE "admissionDate" IS NULL;

-- A plan is unique per student, fee type and intake. Nullable batch rows are
-- still guarded by the service so legacy/offline writes cannot duplicate.
DROP INDEX "StudentFee_studentId_feeTypeId_key";
CREATE UNIQUE INDEX "StudentFee_studentId_feeTypeId_batchId_key"
  ON "StudentFee"("studentId", "feeTypeId", "batchId");

CREATE UNIQUE INDEX "Class_batchId_shiftId_name_section_key"
  ON "Class"("batchId", "shiftId", "name", "section");

CREATE INDEX "Class_batchId_idx" ON "Class"("batchId");
CREATE INDEX "Class_shiftId_idx" ON "Class"("shiftId");
CREATE INDEX "Student_batchId_idx" ON "Student"("batchId");
CREATE INDEX "StudentFee_batchId_idx" ON "StudentFee"("batchId");
CREATE INDEX "StudentFee_shiftId_idx" ON "StudentFee"("shiftId");
CREATE INDEX "Expense_batchId_idx" ON "Expense"("batchId");

ALTER TABLE "Class" ADD CONSTRAINT "Class_batchId_fkey"
  FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Class" ADD CONSTRAINT "Class_shiftId_fkey"
  FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Student" ADD CONSTRAINT "Student_batchId_fkey"
  FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "StudentFee" ADD CONSTRAINT "StudentFee_batchId_fkey"
  FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "StudentFee" ADD CONSTRAINT "StudentFee_shiftId_fkey"
  FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_batchId_fkey"
  FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
