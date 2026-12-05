import { STUDENT_STATUSES } from "../constants/student";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 12;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const isValidDateOnly = (value) => {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export const validateStudentAccount = (req, res, next) => {
  const { name, email, password } = req.body;

  if (!email || typeof email !== "string" || !EMAIL_PATTERN.test(email.trim())) {
    return res.status(400).json({ message: "A valid email is required" });
  }

  if (!password || typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return res.status(400).json({
      message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
    });
  }

  if (name !== undefined && name !== null && String(name).trim().length === 0) {
    return res.status(400).json({ message: "Name must be a non-empty string" });
  }

  next();
};

export const validateStudent = (req, res, next) => {
  const {
    admissionNo, name, status, classId, batchId, admissionDate,
    feeTypeId, feeAmount, installmentCount,
  } = req.body;

  if (!admissionNo || typeof admissionNo !== "string" || admissionNo.trim().length === 0) {
    return res.status(400).json({ message: "Admission number is required" });
  }

  if (!name || typeof name !== "string" || name.trim().length === 0) {
    return res.status(400).json({ message: "Name is required" });
  }

  if (status !== undefined && !STUDENT_STATUSES.includes(status)) {
    return res.status(400).json({
      message: `Status must be one of: ${STUDENT_STATUSES.join(", ")}`,
    });
  }

  if (classId !== undefined && classId !== null && Number.isNaN(Number(classId))) {
    return res.status(400).json({ message: "classId must be a number" });
  }

  if (batchId !== undefined && batchId !== null && batchId !== "" && Number.isNaN(Number(batchId))) {
    return res.status(400).json({ message: "batchId must be a number" });
  }

  if (admissionDate !== undefined && admissionDate !== null && admissionDate !== "" && !isValidDateOnly(admissionDate)) {
    return res.status(400).json({ message: "admissionDate must be a valid date" });
  }

  if (
    feeTypeId !== undefined &&
    feeTypeId !== null &&
    feeTypeId !== "" &&
    Number.isNaN(Number(feeTypeId))
  ) {
    return res.status(400).json({ message: "feeTypeId must be a number" });
  }

  if (
    feeAmount !== undefined &&
    feeAmount !== null &&
    feeAmount !== "" &&
    (Number.isNaN(Number(feeAmount)) || Number(feeAmount) < 0)
  ) {
    return res.status(400).json({ message: "feeAmount must be a positive number" });
  }

  if (
    installmentCount !== undefined &&
    installmentCount !== null &&
    installmentCount !== "" &&
    (Number.isNaN(Number(installmentCount)) || Number(installmentCount) < 1)
  ) {
    return res.status(400).json({ message: "installmentCount must be at least 1" });
  }

  next();
};

export const validateStudentUpdate = (req, res, next) => {
  const fields = [
    "admissionNo", "name", "guardianName", "phone", "email", "address",
    "status", "classId", "batchId", "admissionDate",
  ];
  const keys = Object.keys(req.body);

  if (keys.length === 0) {
    return res.status(400).json({ message: "Nothing to update" });
  }

  for (const key of keys) {
    if (!fields.includes(key)) {
      return res.status(400).json({ message: `Field "${key}" is not updatable` });
    }
    if (
      key !== "classId" &&
      key !== "batchId" &&
      key !== "admissionDate" &&
      (req.body[key] === null || req.body[key] === "")
    ) {
      req.body[key] = undefined;
    }
  }

  if (req.body.admissionNo !== undefined && String(req.body.admissionNo).trim().length === 0) {
    return res.status(400).json({ message: "Admission number must be a non-empty string" });
  }

  if (req.body.name !== undefined && String(req.body.name).trim().length === 0) {
    return res.status(400).json({ message: "Name must be a non-empty string" });
  }

  if (req.body.status !== undefined && !STUDENT_STATUSES.includes(req.body.status)) {
    return res.status(400).json({
      message: `Status must be one of: ${STUDENT_STATUSES.join(", ")}`,
    });
  }

  if ("classId" in req.body) {
    if (req.body.classId === null || req.body.classId === "") {
      req.body.clearClass = true;
    } else if (Number.isNaN(Number(req.body.classId))) {
      return res.status(400).json({ message: "classId must be a number" });
    }
  }

  if ("batchId" in req.body) {
    if (req.body.batchId === null || req.body.batchId === "") {
      req.body.clearBatch = true;
    } else if (Number.isNaN(Number(req.body.batchId))) {
      return res.status(400).json({ message: "batchId must be a number" });
    }
  }

  if (
    req.body.admissionDate !== undefined &&
    req.body.admissionDate !== null &&
    req.body.admissionDate !== "" &&
    !isValidDateOnly(req.body.admissionDate)
  ) {
    return res.status(400).json({ message: "admissionDate must be a valid date" });
  }

  next();
};