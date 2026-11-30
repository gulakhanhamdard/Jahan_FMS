import jwt from "jsonwebtoken";
import prisma from "../prisma";
import { syncReadRevision } from "./sync.middleware";

export const SESSION_COOKIE = "jahan_session";

const cookiesFrom = (header = "") =>
  Object.fromEntries(
    header
      .split(";")
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((entry) => {
        const separator = entry.indexOf("=");
        return [
          entry.slice(0, separator),
          decodeURIComponent(entry.slice(separator + 1)),
        ];
      }),
  );

const tokenFromRequest = (req) => {
  const authHeader = req.headers.authorization;
  if (authHeader) {
    const [scheme, token] = authHeader.split(" ");
    if (scheme !== "Bearer" || !token) return null;
    return token;
  }
  return cookiesFrom(req.headers.cookie)[SESSION_COOKIE] ?? null;
};

export const authenticateUser = async (req, res, next) => {
  const token = tokenFromRequest(req);

  if (!token) {
    return res.status(401).json({
      message: "Authorization header is missing",
    });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
    if (!Number.isInteger(decoded.id) || !Number.isInteger(decoded.sessionVersion)) {
      throw new Error("Invalid session claims");
    }
    if (decoded.purpose && decoded.purpose !== "mfa-enrollment") {
      throw new Error("This token cannot authorize API requests");
    }
  } catch {
    return res.status(401).json({ message: "Invalid or expired token" });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: Number(decoded.id) },
      select: { id: true, role: true, permissions: true, deactivatedAt: true, sessionVersion: true },
    });

    if (!user || user.deactivatedAt || user.sessionVersion !== decoded.sessionVersion) {
      return res.status(401).json({ message: "Invalid or expired token" });
    }

    if (decoded.purpose === "mfa-enrollment") {
      const path = req.originalUrl.split("?")[0];
      const allowed = ["/users/me", "/users/mfa/setup", "/users/mfa/enable", "/users/logout"];
      if (!allowed.includes(path)) {
        return res.status(403).json({ message: "Set up two-factor authentication to continue." });
      }
      req.mfaEnrollment = true;
    }

    req.user = user;
    await syncReadRevision(req, res);
    return next();
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: "Something went wrong on the server" });
  }
};
