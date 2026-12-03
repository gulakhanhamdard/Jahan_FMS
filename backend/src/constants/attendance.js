export const ATTENDANCE_STATUSES = Object.freeze([
  "PRESENT",
  "ABSENT",
  "LATE",
  "EXCUSED",
]);

export const ATTENDANCE_STATUS_VALUES = new Set(ATTENDANCE_STATUSES);
export const ATTENDED_STATUSES = new Set(["PRESENT", "LATE"]);
export const DEFAULT_ATTENDANCE_PERIOD = "DAY";
export const ATTENDANCE_PERIOD_PATTERN = /^[A-Z0-9_-]{1,20}$/;
export const ATTENDANCE_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
