const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const isValidDateOnly = (value) => {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const validateBatchFields = (body, { partial = false } = {}) => {
  const { name, code, startDate, endDate, archived } = body;

  if (name !== undefined) {
    if (typeof name !== "string" || name.trim().length === 0) {
      return "Name is required";
    }
  } else if (!partial) {
    return "Name is required";
  }

  if (code !== undefined && code !== null && typeof code !== "string") {
    return "code must be a string";
  }

  for (const [field, value] of [
    ["startDate", startDate],
    ["endDate", endDate],
  ]) {
    if (value !== undefined && value !== null && value !== "" && !isValidDateOnly(value)) {
      return `${field} must be a valid date`;
    }
  }

  if (startDate && endDate && isValidDateOnly(startDate) && isValidDateOnly(endDate) && startDate > endDate) {
    return "The end date must be on or after the start date";
  }

  if (archived !== undefined && typeof archived !== "boolean") {
    return "archived must be true or false";
  }

  return null;
};

const validateShiftFields = (body, { partial = false } = {}) => {
  const { name, startTime, endTime, archived } = body;

  if (name !== undefined) {
    if (typeof name !== "string" || name.trim().length === 0) {
      return "Name is required";
    }
  } else if (!partial) {
    return "Name is required";
  }

  for (const [field, value] of [
    ["startTime", startTime],
    ["endTime", endTime],
  ]) {
    if (value !== undefined && value !== null && value !== "" && !TIME_PATTERN.test(String(value))) {
      return `${field} must be in HH:mm (24h) format`;
    }
  }

  if (startTime && endTime && TIME_PATTERN.test(startTime) && TIME_PATTERN.test(endTime) && startTime >= endTime) {
    return "The end time must be after the start time";
  }

  if (archived !== undefined && typeof archived !== "boolean") {
    return "archived must be true or false";
  }

  return null;
};

export const validateBatch = (req, res, next) => {
  const error = validateBatchFields(req.body);
  if (error) return res.status(400).json({ message: error });
  next();
};

export const validateBatchUpdate = (req, res, next) => {
  const keys = Object.keys(req.body);
  if (keys.length === 0) {
    return res.status(400).json({ message: "Nothing to update" });
  }

  const allowed = ["name", "code", "startDate", "endDate", "archived"];
  for (const key of keys) {
    if (!allowed.includes(key)) {
      return res.status(400).json({ message: `Field "${key}" is not updatable` });
    }
  }

  const error = validateBatchFields(req.body, { partial: true });
  if (error) return res.status(400).json({ message: error });
  next();
};

export const validateShift = (req, res, next) => {
  const error = validateShiftFields(req.body);
  if (error) return res.status(400).json({ message: error });
  next();
};

export const validateShiftUpdate = (req, res, next) => {
  const keys = Object.keys(req.body);
  if (keys.length === 0) {
    return res.status(400).json({ message: "Nothing to update" });
  }

  const allowed = ["name", "startTime", "endTime", "archived"];
  for (const key of keys) {
    if (!allowed.includes(key)) {
      return res.status(400).json({ message: `Field "${key}" is not updatable` });
    }
  }

  const error = validateShiftFields(req.body, { partial: true });
  if (error) return res.status(400).json({ message: error });
  next();
};
