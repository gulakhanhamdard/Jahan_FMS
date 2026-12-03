import {
  getAttendanceSheet,
  saveAttendanceSheet,
  getAttendanceHistory,
  getClassAttendanceSummary,
  getStudentAttendanceReport,
  getStudentAttendance,
  getMyAttendance,
} from "../services/attendance.service";
import { businessErrorToResponse } from "../utils/errors";

const serverError = (res, error) => {
  console.error(error);
  res.status(500).json({ message: "Something went wrong on the server" });
};

const sendError = (res, code) => {
  const mapped = businessErrorToResponse(code);
  res.status(mapped.status).json({ message: mapped.message });
};

export const getAttendanceSheetController = async (req, res) => {
  try {
    const result = await getAttendanceSheet(req.user.id, req.user.role, req.query);
    if (result?.error) return sendError(res, result.error);
    if (!result) return res.status(404).json({ message: "Class not found" });
    res.status(200).json(result);
  } catch (error) {
    serverError(res, error);
  }
};

export const saveAttendanceSheetController = async (req, res) => {
  try {
    const result = await saveAttendanceSheet(req.user.id, req.user.role, req.body);
    if (result?.error) return sendError(res, result.error);
    res.status(200).json(result);
  } catch (error) {
    serverError(res, error);
  }
};

export const getAttendanceHistoryController = async (req, res) => {
  try {
    const result = await getAttendanceHistory(req.user.id, req.user.role, req.query);
    res.status(200).json(result);
  } catch (error) {
    serverError(res, error);
  }
};

export const getClassAttendanceSummaryController = async (req, res) => {
  try {
    const result = await getClassAttendanceSummary(req.user.id, req.user.role, req.query);
    res.status(200).json(result);
  } catch (error) {
    serverError(res, error);
  }
};

export const getStudentAttendanceReportController = async (req, res) => {
  try {
    const result = await getStudentAttendanceReport(req.user.id, req.user.role, req.query);
    if (!result) return res.status(404).json({ message: "Class not found" });
    res.status(200).json(result);
  } catch (error) {
    serverError(res, error);
  }
};

export const getStudentAttendanceController = async (req, res) => {
  try {
    const result = await getStudentAttendance(
      req.user.id,
      req.user.role,
      req.params.studentId,
      req.query,
    );
    if (!result) return res.status(404).json({ message: "Student not found" });
    res.status(200).json(result);
  } catch (error) {
    serverError(res, error);
  }
};

export const getMyAttendanceController = async (req, res) => {
  try {
    const result = await getMyAttendance(req.user.id, req.query);
    if (!result) {
      return res.status(404).json({ message: "No student profile linked to this account" });
    }
    res.status(200).json(result);
  } catch (error) {
    serverError(res, error);
  }
};
