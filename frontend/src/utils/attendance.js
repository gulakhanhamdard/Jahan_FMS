import { toDateInput } from "./format";

export const ATTENDANCE_STATUSES = ["PRESENT", "ABSENT", "LATE", "EXCUSED"];

export const ATTENDANCE_STATUS_LABELS = {
  PRESENT: "Present",
  ABSENT: "Absent",
  LATE: "Late",
  EXCUSED: "Excused",
};

export const ATTENDANCE_STATUS_BADGES = {
  PRESENT: "badge badge-success",
  ABSENT: "badge badge-danger",
  LATE: "badge badge-warning",
  EXCUSED: "badge badge-teal",
};

export const ATTENDANCE_STATUS_BUTTONS = {
  PRESENT: {
    active: "border-emerald-600 bg-emerald-600 text-white",
    idle: "border-[color:var(--border)] text-[color:var(--text-muted)] hover:border-emerald-400 hover:bg-emerald-50",
  },
  ABSENT: {
    active: "border-red-600 bg-red-600 text-white",
    idle: "border-[color:var(--border)] text-[color:var(--text-muted)] hover:border-red-400 hover:bg-red-50",
  },
  LATE: {
    active: "border-amber-500 bg-amber-500 text-white",
    idle: "border-[color:var(--border)] text-[color:var(--text-muted)] hover:border-amber-400 hover:bg-amber-50",
  },
  EXCUSED: {
    active: "border-teal-600 bg-teal-600 text-white",
    idle: "border-[color:var(--border)] text-[color:var(--text-muted)] hover:border-teal-400 hover:bg-teal-50",
  },
};

export const attendanceSheetPath = ({ classId, date, period = "DAY" }) => {
  const query = new URLSearchParams({
    classId: String(classId),
    date,
    period,
  });
  return `/attendance/sheet?${query.toString()}`;
};

export const classLabel = (classRecord) => {
  if (!classRecord) return "—";
  return `${classRecord.name}${classRecord.section ? ` · Section ${classRecord.section}` : ""}`;
};

export const periodLabel = (period) => {
  if (!period) return "Full day";
  if (period === "DAY") return "Full day";
  return period
    .toLowerCase()
    .split(/[-_]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
};

export const summarizeAttendance = (rows = []) => {
  const summary = { present: 0, absent: 0, late: 0, excused: 0, total: 0 };
  for (const row of rows) {
    if (row?.status === "PRESENT") summary.present += 1;
    else if (row?.status === "ABSENT") summary.absent += 1;
    else if (row?.status === "LATE") summary.late += 1;
    else if (row?.status === "EXCUSED") summary.excused += 1;
    else continue;
    summary.total += 1;
  }
  const attended = summary.present + summary.late;
  return {
    ...summary,
    attended,
    percentage: summary.total ? Math.round((attended / summary.total) * 1000) / 10 : 0,
  };
};

export const formatAttendancePercentage = (value) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return "0%";
  return `${Number.isInteger(number) ? number : number.toFixed(1)}%`;
};

export const attendanceMonthToDate = (now = new Date()) => {
  const to = toDateInput(now);
  return { from: `${to.slice(0, 8)}01`, to };
};

export const attendanceStatusLabel = (status) =>
  ATTENDANCE_STATUS_LABELS[status] ?? status ?? "—";

export const attendanceStatusBadge = (status) =>
  ATTENDANCE_STATUS_BADGES[status] ?? "badge badge-neutral";

export const attendanceDraftFor = (sheet) =>
  Object.fromEntries(
    (sheet?.students ?? []).map((student) => [
      student.id,
      {
        status: student.status ?? "PRESENT",
        note: student.note ?? "",
      },
    ]),
  );

export const attendanceRowsFor = (sheet, draft) =>
  (sheet?.students ?? []).map((student) => ({
    ...student,
    ...(draft?.[student.id] ?? {}),
  }));

export const attendanceIsDirty = (sheet, draft, notes) => {
  if (!sheet) return false;
  if ((notes ?? "") !== (sheet.notes ?? "")) return true;
  return sheet.students.some((student) => {
    const current = draft?.[student.id];
    return (
      (current?.status ?? "PRESENT") !== student.status ||
      (current?.note ?? "") !== (student.note ?? "")
    );
  });
};
