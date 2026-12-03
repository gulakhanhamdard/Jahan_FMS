import {
  ATTENDANCE_DATE_PATTERN,
  ATTENDANCE_PERIOD_PATTERN,
  ATTENDANCE_STATUS_VALUES,
} from "../constants/attendance";

const positiveInteger = (value) =>
  Number.isInteger(Number(value)) && Number(value) > 0;

const validDate = (value) => {
  if (typeof value !== "string" || !ATTENDANCE_DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const validateRange = (req, res) => {
  const { from, to } = req.query;
  if (from !== undefined && !validDate(from)) {
    res.status(400).json({ message: "from must be a valid YYYY-MM-DD date" });
    return false;
  }
  if (to !== undefined && !validDate(to)) {
    res.status(400).json({ message: "to must be a valid YYYY-MM-DD date" });
    return false;
  }
  if (from && to && from > to) {
    res.status(400).json({ message: "from cannot be after to" });
    return false;
  }
  return true;
};

export const validateAttendanceSheetQuery = (req, res, next) => {
  if (!positiveInteger(req.query.classId)) {
    return res.status(400).json({ message: "classId is required" });
  }
  if (!validDate(req.query.date)) {
    return res.status(400).json({ message: "date must be a valid YYYY-MM-DD date" });
  }
  if (
    req.query.period !== undefined &&
    (typeof req.query.period !== "string" ||
      !ATTENDANCE_PERIOD_PATTERN.test(req.query.period.trim().toUpperCase()))
  ) {
    return res.status(400).json({ message: "period must be 1-20 letters, numbers, dashes or underscores" });
  }
  next();
};

export const validateAttendanceSave = (req, res, next) => {
  const { classId, date, period, notes, entries } = req.body;

  if (!positiveInteger(classId)) {
    return res.status(400).json({ message: "classId is required" });
  }
  if (!validDate(date)) {
    return res.status(400).json({ message: "date must be a valid YYYY-MM-DD date" });
  }
  if (
    period !== undefined &&
    (typeof period !== "string" ||
      !ATTENDANCE_PERIOD_PATTERN.test(period.trim().toUpperCase()))
  ) {
    return res.status(400).json({ message: "period must be 1-20 letters, numbers, dashes or underscores" });
  }
  if (notes !== undefined && notes !== null && (typeof notes !== "string" || notes.length > 1000)) {
    return res.status(400).json({ message: "notes must be text up to 1000 characters" });
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ message: "Add at least one student to the attendance sheet" });
  }
  if (entries.length > 500) {
    return res.status(400).json({ message: "An attendance sheet can contain at most 500 students" });
  }

  const seen = new Set();
  for (const entry of entries) {
    if (!entry || !positiveInteger(entry.studentId)) {
      return res.status(400).json({ message: "Each attendance entry needs a studentId" });
    }
    if (seen.has(Number(entry.studentId))) {
      return res.status(400).json({ message: "Each student can appear only once on a sheet" });
    }
    seen.add(Number(entry.studentId));

    if (!ATTENDANCE_STATUS_VALUES.has(entry.status)) {
      return res.status(400).json({
        message: "Attendance status must be PRESENT, ABSENT, LATE or EXCUSED",
      });
    }
    if (
      entry.note !== undefined &&
      entry.note !== null &&
      (typeof entry.note !== "string" || entry.note.length > 300)
    ) {
      return res.status(400).json({ message: "Attendance notes must be text up to 300 characters" });
    }
  }

  next();
};

export const validateAttendanceRange = (req, res, next) => {
  if (!validateRange(req, res)) return;
  next();
};

export const validateAttendanceClassReport = (req, res, next) => {
  if (!validateRange(req, res)) return;
  if (!positiveInteger(req.query.classId)) {
    return res.status(400).json({ message: "classId is required" });
  }
  next();
};

export const validateAttendanceStudent = (req, res, next) => {
  if (!positiveInteger(req.params.studentId)) {
    return res.status(400).json({ message: "studentId must be a positive number" });
  }
  if (!validateRange(req, res)) return;
  next();
};
