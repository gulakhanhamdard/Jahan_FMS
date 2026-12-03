-- Daily class attendance. A session is one class/date/period sheet; entries are
-- the student rows on that sheet.
CREATE TABLE "AttendanceSession" (
  "id" SERIAL NOT NULL,
  "classId" INTEGER NOT NULL,
  "attendanceDate" DATE NOT NULL,
  "period" TEXT NOT NULL DEFAULT 'DAY',
  "notes" TEXT,
  "markedById" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AttendanceSession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AttendanceEntry" (
  "id" SERIAL NOT NULL,
  "sessionId" INTEGER NOT NULL,
  "studentId" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PRESENT',
  "note" TEXT,
  "updatedById" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AttendanceEntry_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AttendanceEntry_status_check" CHECK ("status" IN ('PRESENT', 'ABSENT', 'LATE', 'EXCUSED'))
);

CREATE UNIQUE INDEX "AttendanceSession_classId_attendanceDate_period_key"
  ON "AttendanceSession"("classId", "attendanceDate", "period");
CREATE INDEX "AttendanceSession_classId_attendanceDate_idx"
  ON "AttendanceSession"("classId", "attendanceDate");
CREATE INDEX "AttendanceSession_attendanceDate_idx" ON "AttendanceSession"("attendanceDate");
CREATE INDEX "AttendanceSession_markedById_idx" ON "AttendanceSession"("markedById");

CREATE UNIQUE INDEX "AttendanceEntry_sessionId_studentId_key"
  ON "AttendanceEntry"("sessionId", "studentId");
CREATE INDEX "AttendanceEntry_studentId_idx" ON "AttendanceEntry"("studentId");
CREATE INDEX "AttendanceEntry_updatedById_idx" ON "AttendanceEntry"("updatedById");
CREATE INDEX "AttendanceEntry_status_idx" ON "AttendanceEntry"("status");

ALTER TABLE "AttendanceSession"
  ADD CONSTRAINT "AttendanceSession_classId_fkey"
  FOREIGN KEY ("classId") REFERENCES "Class"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceSession"
  ADD CONSTRAINT "AttendanceSession_markedById_fkey"
  FOREIGN KEY ("markedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceEntry"
  ADD CONSTRAINT "AttendanceEntry_sessionId_fkey"
  FOREIGN KEY ("sessionId") REFERENCES "AttendanceSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AttendanceEntry"
  ADD CONSTRAINT "AttendanceEntry_studentId_fkey"
  FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AttendanceEntry"
  ADD CONSTRAINT "AttendanceEntry_updatedById_fkey"
  FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Include attendance in offline conflict tracking.
CREATE TRIGGER sync_record_keys AFTER INSERT OR UPDATE OR DELETE ON "AttendanceSession"
  FOR EACH ROW EXECUTE FUNCTION collect_sync_record_keys();
CREATE TRIGGER sync_record_keys AFTER INSERT OR UPDATE OR DELETE ON "AttendanceEntry"
  FOR EACH ROW EXECUTE FUNCTION collect_sync_record_keys();
