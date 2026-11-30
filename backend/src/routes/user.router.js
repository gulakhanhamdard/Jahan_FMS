import express from "express";
import rateLimit from "express-rate-limit";
import {
  validateUser,
  validateLogin,
  validateProfileUpdate,
  validateManagedUserUpdate,
  validateUserPermissions,
} from "../middleware/user.validation";
import {
  authorizeRole,
  authorizeRoleOrPermission,
} from "../middleware/role.middleware";
import { validateRole } from "../middleware/role.validation";
import {
  getUsers,
  getTeachersController,
  createUser,
  createManagedUser,
  loginUser,
  logoutUser,
  getCurrentUser,
  updateCurrentUser,
  updateManagedUser,
  setUserRole,
  setUserPermissions,
  changeAccountStatus,
  verifyLoginMfa,
  setupMfa,
  enableMfaController,
  disableMfaController,
} from "../controllers/user.controller";

import { authenticateUser } from "../middleware/auth.middleware";
import { ROLES } from "../constants/roles";
import { PERMISSIONS } from "../constants/permissions";
import { PostgresLoginRateLimitStore } from "../utils/loginRateLimitStore";

const router = express.Router();
const loginWindowMs = 15 * 60 * 1000;

export const loginRateLimit = rateLimit({
  windowMs: loginWindowMs,
  store: new PostgresLoginRateLimitStore(loginWindowMs),
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "Too many login attempts. Please try again later." },
});

router.get("/", authenticateUser, authorizeRole(ROLES.ADMIN), getUsers);
router.get(
  "/teachers",
  authenticateUser,
  authorizeRoleOrPermission(PERMISSIONS.CLASSES, ROLES.ADMIN, ROLES.FINANCE),
  getTeachersController,
);
router.post(
  "/",
  authenticateUser,
  authorizeRole(ROLES.ADMIN),
  validateUser,
  createUser,
);
router.post(
  "/manage",
  authenticateUser,
  authorizeRole(ROLES.ADMIN),
  validateUser,
  createManagedUser,
);
router.post("/login", loginRateLimit, validateLogin, loginUser);
router.post("/mfa/verify", loginRateLimit, verifyLoginMfa);
router.post("/mfa/setup", authenticateUser, setupMfa);
router.post("/mfa/enable", authenticateUser, enableMfaController);
router.post("/mfa/disable", authenticateUser, disableMfaController);
router.post("/logout", logoutUser);
router.get("/me", authenticateUser, getCurrentUser);
router.patch(
  "/me",
  authenticateUser,
  validateProfileUpdate,
  updateCurrentUser,
);
router.patch(
  "/:id/role",
  authenticateUser,
  authorizeRole(ROLES.ADMIN),
  validateRole,
  setUserRole,
);
router.patch(
  "/:id/permissions",
  authenticateUser,
  authorizeRole(ROLES.ADMIN),
  validateUserPermissions,
  setUserPermissions,
);
router.patch(
  "/:id",
  authenticateUser,
  authorizeRole(ROLES.ADMIN),
  validateManagedUserUpdate,
  updateManagedUser,
);
router.patch("/:id/status", authenticateUser, authorizeRole(ROLES.ADMIN), changeAccountStatus);
router.delete("/:id", authenticateUser, authorizeRole(ROLES.ADMIN), changeAccountStatus);

export default router;
