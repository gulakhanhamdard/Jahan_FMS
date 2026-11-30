import prisma from "../prisma";

const MUTATING_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

export const auditSensitiveChange = (req, res, next) => {
  if (!MUTATING_METHODS.has(req.method) || req.path === "/users/login") {
    return next();
  }

  res.once("finish", () => {
    if (res.statusCode < 200 || res.statusCode >= 300 || !req.user?.id || res.locals.syncReplay) {
      return;
    }

    // Auditing must never break the request that already succeeded.
    prisma.auditLog
      .create({
        data: {
          actorId: req.user.id,
          method: req.method,
          path: req.originalUrl.split("?")[0],
          status: res.statusCode,
          ip: req.ip ?? null,
          userAgent: req.get("user-agent")?.slice(0, 300) ?? null,
          replay: Boolean(res.locals.syncReplay),
        },
      })
      .catch((error) => {
        console.error("Failed to write audit record", error);
      });
  });

  return next();
};
