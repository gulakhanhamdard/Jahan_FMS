import express from "express";
import { authenticateUser } from "../middleware/auth.middleware";
import { authorizeRoleOrPermission } from "../middleware/role.middleware";
import { ROLES } from "../constants/roles";
import { PERMISSIONS } from "../constants/permissions";
import {
  validateBatch,
  validateBatchUpdate,
  validateShift,
  validateShiftUpdate,
} from "../middleware/academic.validation";
import {
  getBatchesController,
  getBatchController,
  createBatchController,
  updateBatchController,
  deleteBatchController,
  getShiftsController,
  getShiftController,
  createShiftController,
  updateShiftController,
  deleteShiftController,
} from "../controllers/academic.controller";

const router = express.Router();

router.use(authenticateUser);

// Academic configuration is institute reference data. Teachers and staff can
// read it when setting up classes, but only administrators and finance users
// can change it.
const canRead = authorizeRoleOrPermission(
  PERMISSIONS.ACADEMIC,
  ROLES.ADMIN,
  ROLES.FINANCE,
  ROLES.TEACHER,
);
const canManage = authorizeRoleOrPermission(
  PERMISSIONS.ACADEMIC,
  ROLES.ADMIN,
  ROLES.FINANCE,
);

router.get("/batches", canRead, getBatchesController);
router.post("/batches", canManage, validateBatch, createBatchController);
router.get("/batches/:id", canRead, getBatchController);
router.patch("/batches/:id", canManage, validateBatchUpdate, updateBatchController);
router.delete("/batches/:id", canManage, deleteBatchController);

router.get("/shifts", canRead, getShiftsController);
router.post("/shifts", canManage, validateShift, createShiftController);
router.get("/shifts/:id", canRead, getShiftController);
router.patch("/shifts/:id", canManage, validateShiftUpdate, updateShiftController);
router.delete("/shifts/:id", canManage, deleteShiftController);

export default router;
