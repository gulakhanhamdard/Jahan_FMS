import { describe, expect, it } from "vitest";
import {
  attendanceDraftFor,
  attendanceIsDirty,
  attendanceRowsFor,
  attendanceSheetPath,
  attendanceStatusBadge,
  attendanceStatusLabel,
  classLabel,
  formatAttendancePercentage,
  periodLabel,
  summarizeAttendance,
} from "../utils/attendance";

const sheet = {
  class: { id: 4, name: "Grade 5", section: "A" },
  date: "2026-12-03",
  period: "DAY",
  notes: "School event",
  students: [
    { id: 1, name: "Amina", status: "PRESENT", note: "" },
    { id: 2, name: "Bilal", status: "ABSENT", note: "Sick" },
    { id: 3, name: "Zahra", status: "LATE", note: "" },
  ],
};

describe("attendance helpers", () => {
  it("summarizes present and late as attended", () => {
    expect(summarizeAttendance(sheet.students)).toEqual({
      present: 1,
      absent: 1,
      late: 1,
      excused: 0,
      total: 3,
      attended: 2,
      percentage: 66.7,
    });
  });

  it("formats percentages without trailing zeroes", () => {
    expect(formatAttendancePercentage(100)).toBe("100%");
    expect(formatAttendancePercentage(66.7)).toBe("66.7%");
    expect(formatAttendancePercentage(null)).toBe("0%");
  });

  it("creates an editable draft and detects changes", () => {
    const draft = attendanceDraftFor(sheet);
    expect(draft[2]).toEqual({ status: "ABSENT", note: "Sick" });
    expect(attendanceIsDirty(sheet, draft, "School event")).toBe(false);

    const changed = {
      ...draft,
      2: { status: "EXCUSED", note: "Medical" },
    };
    expect(attendanceIsDirty(sheet, changed, "School event")).toBe(true);
    expect(attendanceIsDirty(sheet, draft, "Different note")).toBe(true);
    expect(attendanceRowsFor(sheet, changed).find((row) => row.id === 2)).toMatchObject({
      status: "EXCUSED",
      note: "Medical",
    });
  });

  it("builds the cached sheet path used for offline revisions", () => {
    expect(attendanceSheetPath({ classId: 4, date: "2026-12-03" })).toBe(
      "/attendance/sheet?classId=4&date=2026-12-03&period=DAY",
    );
  });

  it("labels classes, periods and statuses", () => {
    expect(classLabel(sheet.class)).toBe("Grade 5 · Section A");
    expect(classLabel(null)).toBe("—");
    expect(periodLabel("DAY")).toBe("Full day");
    expect(periodLabel("MORNING_SESSION")).toBe("Morning Session");
    expect(attendanceStatusLabel("LATE")).toBe("Late");
    expect(attendanceStatusBadge("PRESENT")).toContain("badge-success");
  });
});
