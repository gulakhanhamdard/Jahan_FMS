import express from "express";
import { authenticateUser } from "../middleware/auth.middleware";
import { authorizeRoleOrPermission } from "../middleware/role.middleware";
import { ROLES } from "../constants/roles";
import { PERMISSIONS } from "../constants/permissions";
import { syncMutation } from "../middleware/sync.middleware";
import {
  validateAttendanceClassReport,
  validateAttendanceRange,
  validateAttendanceSave,
  validateAttendanceSheetQuery,
  validateAttendanceStudent,
} from "../middleware/attendance.validation";
import {
  getAttendanceSheetController,
  saveAttendanceSheetController,
  getAttendanceHistoryController,
  getClassAttendanceSummaryController,
  getStudentAttendanceReportController,
  getStudentAttendanceController,
  getMyAttendanceController,
} from "../controllers/attendance.controller";

const router = express.Router();

router.use(authenticateUser);

// Students read only their own attendance. The service resolves the record by
// account id, so this endpoint can never expose another student's history.
router.get("/me", validateAttendanceRange, getMyAttendanceController);

router.use(
  authorizeRoleOrPermission(PERMISSIONS.ATTENDANCE, ROLES.ADMIN, ROLES.TEACHER),
);

router.get("/sheet", validateAttendanceSheetQuery, getAttendanceSheetController);
router.post("/sessions", validateAttendanceSave, syncMutation(saveAttendanceSheetController));
router.get("/history", validateAttendanceRange, getAttendanceHistoryController);
router.get("/reports/classes", validateAttendanceRange, getClassAttendanceSummaryController);
router.get(
  "/reports/students",
  validateAttendanceClassReport,
  getStudentAttendanceReportController,
);
router.get(
  "/students/:studentId",
  validateAttendanceStudent,
  getStudentAttendanceController,
);

export default router;
