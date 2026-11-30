import {
  getAllUsers,
  getTeachers,
  createUserService,
  getUserById,
  loginUserService,
  updateUserRole,
  updateUserPermissions,
  setAccountActive,
  updateCurrentUserService,
  updateUserService,
  verifyCurrentPassword,
} from "../services/user.service";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import { getOfflineAccess } from "../services/offline.service";
import {
  beginMfaEnrollment,
  consumeMfaCode,
  disableMfa,
  enableMfa,
} from "../services/mfa.service";
import prisma from "../prisma";
import { isPrivilegedRole, requiresPrivilegedMfa } from "../utils/mfa";
import { SESSION_COOKIE } from "../middleware/auth.middleware";

import { DEFAULT_ROLE, ROLES } from "../constants/roles";
import { Prisma } from "../../generated/prisma/client";
import { paginationFor } from "../utils/pagination";

export const getUsers = async (req, res) => {
  try {
    const users = await getAllUsers(paginationFor(req.query));
    res.status(200).json(users);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Something went wrong on the server" });
  }
};

export const getTeachersController = async (req, res) => {
  try {
    const teachers = await getTeachers();
    res.status(200).json(teachers);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Something went wrong on the server" });
  }
};

export const createUser = async (req, res) => {
  const { name, email, password } = req.body;

  try {
    const user = await createUserService({
      name,
      email,
      password,
    });

    res.status(201).json(user);
  } catch (error) {
    console.error(error);
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return res.status(409).json({
        message: "Email already exists",
      });
    }

    res.status(500).json({
      message: "Something went wrong on the server",
    });
  }
};

export const createManagedUser = async (req, res) => {
  const { name, email, password, role } = req.body;

  if (role !== undefined && !Object.values(ROLES).includes(role)) {
    return res
      .status(400)
      .json({ message: "Role must be one of: ADMIN, FINANCE, TEACHER, STUDENT" });
  }

  try {
    const user = await createUserService({
      name: String(name).trim(),
      email: String(email).trim(),
      password,
      role: role ?? DEFAULT_ROLE,
    });

    res.status(201).json(user);
  } catch (error) {
    console.error(error);
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return res.status(409).json({
        message: "Email already exists",
      });
    }

    res.status(500).json({
      message: "Something went wrong on the server",
    });
  }
};

const cookieOptions = {
  httpOnly: true,
  sameSite: () => process.env.COOKIE_SAMESITE ?? "Lax",
  secure: () =>
    process.env.COOKIE_SECURE === "true" ||
    (process.env.COOKIE_SECURE !== "false" && process.env.NODE_ENV === "production"),
  path: "/",
};

const issueSession = (res, user, sessionVersion) => {
  const token = jwt.sign(
    { id: user.id, role: user.role, sessionVersion },
    process.env.JWT_SECRET,
    { expiresIn: "1h", jwtid: randomUUID() },
  );
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: cookieOptions.httpOnly,
    sameSite: cookieOptions.sameSite(),
    secure: cookieOptions.secure(),
    path: cookieOptions.path,
    maxAge: 60 * 60 * 1000,
  });

  // The browser uses the HttpOnly cookie. The body token is kept only for
  // non-production API clients and the existing automated test suite.
  return {
    message: "Login successful",
    user,
    ...(process.env.NODE_ENV === "production" ? {} : { token }),
  };
};

export const loginUser = async (req, res) => {
  const { email, password } = req.body;

  try {
    const account = await loginUserService(email, password);

    if (!account) {
      return res.status(401).json({
        message: "Invalid email or password",
      });
    }
    const { user, sessionVersion } = account;

    if (requiresPrivilegedMfa() && isPrivilegedRole(user.role) && !user.mfaEnabled) {
      // A restricted cookie lets the account complete enrollment, but it cannot
      // reach fee, payroll or account-management routes until a code is set.
      const token = jwt.sign(
        { id: user.id, sessionVersion, purpose: "mfa-enrollment" },
        process.env.JWT_SECRET,
        { expiresIn: "1h", jwtid: randomUUID() },
      );
      res.cookie(SESSION_COOKIE, token, {
        httpOnly: cookieOptions.httpOnly,
        sameSite: cookieOptions.sameSite(),
        secure: cookieOptions.secure(),
        path: cookieOptions.path,
        maxAge: 60 * 60 * 1000,
      });
      return res.status(200).json({
        message: "Two-factor authentication setup is required",
        mfaEnrollmentRequired: true,
        user: { id: user.id, name: user.name, email: user.email, role: user.role },
      });
    }

    if (account.mfaEnabled) {
      const mfaToken = jwt.sign(
        { id: user.id, sessionVersion, purpose: "mfa" },
        process.env.JWT_SECRET,
        { expiresIn: "5m", jwtid: randomUUID() },
      );
      return res.status(200).json({
        message: "Verification code required",
        mfaRequired: true,
        mfaToken,
        user: { id: user.id, name: user.name, email: user.email },
      });
    }

    return res.status(200).json(issueSession(res, user, sessionVersion));
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Something went wrong on the server",
    });
  }
};

export const verifyLoginMfa = async (req, res) => {
  const { mfaToken, code } = req.body ?? {};
  if (typeof mfaToken !== "string" || typeof code !== "string") {
    return res.status(400).json({ message: "Enter your verification code" });
  }

  try {
    const decoded = jwt.verify(mfaToken, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
    });
    if (
      decoded.purpose !== "mfa" ||
      !Number.isInteger(decoded.id) ||
      !Number.isInteger(decoded.sessionVersion)
    ) {
      return res.status(401).json({ message: "Verification expired. Sign in again." });
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        deactivatedAt: true,
        sessionVersion: true,
        mfaEnabled: true,
        mfaSecret: true,
        mfaRecoveryHashes: true,
      },
    });

    if (
      !user ||
      !user.mfaEnabled ||
      user.deactivatedAt ||
      user.sessionVersion !== decoded.sessionVersion
    ) {
      return res.status(401).json({ message: "Verification expired. Sign in again." });
    }

    if (!await consumeMfaCode(user, code)) {
      return res.status(401).json({ message: "Invalid verification code" });
    }

    const publicUser = await getUserById(user.id);
    if (!publicUser) return res.status(404).json({ message: "Account not found" });
    return res.status(200).json(issueSession(res, publicUser, user.sessionVersion));
  } catch {
    return res.status(401).json({ message: "Verification expired. Sign in again." });
  }
};

export const setupMfa = async (req, res) => {
  try {
    const enrollment = await beginMfaEnrollment(req.user.id);
    if (!enrollment) return res.status(404).json({ message: "Account not found" });
    return res.status(200).json(enrollment);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Something went wrong on the server" });
  }
};

export const enableMfaController = async (req, res) => {
  try {
    const result = await enableMfa(req.user.id, req.body?.code);
    if (!result) return res.status(404).json({ message: "Account not found" });
    if (result.error) return res.status(400).json({ message: "Invalid verification code" });
    res.clearCookie(SESSION_COOKIE, {
      httpOnly: true,
      sameSite: cookieOptions.sameSite(),
      secure: cookieOptions.secure(),
      path: cookieOptions.path,
    });
    return res.status(200).json(result);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Something went wrong on the server" });
  }
};

export const disableMfaController = async (req, res) => {
  try {
    const result = await disableMfa(req.user.id, req.body?.code);
    if (!result) return res.status(404).json({ message: "Account not found" });
    if (result.error) return res.status(400).json({ message: "Invalid verification code" });
    res.clearCookie(SESSION_COOKIE, {
      httpOnly: true,
      sameSite: cookieOptions.sameSite(),
      secure: cookieOptions.secure(),
      path: cookieOptions.path,
    });
    return res.status(200).json(result);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Something went wrong on the server" });
  }
};

export const logoutUser = async (_req, res) => {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    sameSite: process.env.COOKIE_SAMESITE ?? "Lax",
    secure:
      process.env.COOKIE_SECURE === "true" ||
      (process.env.COOKIE_SECURE !== "false" && process.env.NODE_ENV === "production"),
    path: "/",
  });
  return res.status(204).send();
};

export const getCurrentUser = async (req, res) => {
  try {
    const user = await getUserById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: "user not found" });
    }
    const offline = await getOfflineAccess(req.user.id, req.get("X-Offline-Device"));
    const requiredForPrivileged = requiresPrivilegedMfa();
    return res.status(200).json({
      user: {
        ...user,
        mfaSetupRequired: requiredForPrivileged && isPrivilegedRole(user.role) && !user.mfaEnabled,
      },
      offline,
      mfaPolicy: { requiredForPrivileged },
    });
  } catch (error) {
    console.error(error);
  }
  return res.status(500).json({
    message: "something went wrong on the server",
  });
};

export const updateCurrentUser = async (req, res) => {
  const { password, currentPassword } = req.body;

  if (password) {
    const isValid = await verifyCurrentPassword(req.user.id, currentPassword);
    if (!isValid) {
      return res.status(400).json({
        message: "Current password is incorrect",
      });
    }
  }

  try {
    const user = await updateCurrentUserService(req.user.id, req.body, req.user.sessionVersion);

    res.status(200).json(user);
  } catch (error) {
    if (error?.code === "P2025") {
      return res.status(401).json({ message: "Your session has ended. Sign in again." });
    }
    console.error(error);
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return res.status(409).json({
        message: "Email already exists",
      });
    }

    res.status(500).json({
      message: "Something went wrong on the server",
    });
  }
};

export const setUserRole = async (req, res) => {
  const { role } = req.body;

  try {
    const user = await updateUserRole(req.user, req.params.id, role);

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    if (user.error) return sendAccountError(res, user.error);
    res.status(200).json(user);
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: "Something went wrong on the server",
    });
  }
};

export const setUserPermissions = async (req, res) => {
  try {
    const user = await updateUserPermissions(req.params.id, req.body.permissions);

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    if (user.error === "ADMIN_PERMISSIONS_IMMUTABLE") {
      return res.status(400).json({
        message: "Administrator access is managed by the ADMIN role.",
      });
    }

    return res.status(200).json(user);
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      message: "Something went wrong on the server",
    });
  }
};

export const updateManagedUser = async (req, res) => {
  try {
    const user = await updateUserService(req.params.id, req.body);

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    res.status(200).json(user);
  } catch (error) {
    console.error(error);
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return res.status(409).json({
        message: "That email is already used by another user",
      });
    }
    res.status(500).json({
      message: "Something went wrong on the server",
    });
  }
};

const sendAccountError = (res, error) => {
  if (error === "ADMIN_SESSION_CHANGED") return res.status(401).json({ message: "Your administrator session has changed." });
  if (error === "LAST_ADMIN") return res.status(409).json({ message: "The institute needs at least one active administrator." });
  return res.status(400).json({ message: "You cannot deactivate your own account." });
};

export const changeAccountStatus = async (req, res) => {
  const legacyDelete = req.method === "DELETE";
  const active = legacyDelete ? false : req.body?.active;
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0 || typeof active !== "boolean") {
    return res.status(400).json({ message: "Enter a valid account and status." });
  }
  try {
    const result = await setAccountActive(req.user, id, active);

    if (result === null) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    if (result.error) return sendAccountError(res, result.error);
    if (legacyDelete) return res.status(204).send();
    return res.status(200).json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: "Something went wrong on the server",
    });
  }
};
