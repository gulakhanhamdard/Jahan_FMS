import { createHash } from "node:crypto";
import prisma from "../prisma";

// Hashes the rate-limit key so client IPs are not stored in plaintext.
const storeKey = (key) => `login:${createHash("sha256").update(String(key)).digest("hex")}`;

export class PostgresLoginRateLimitStore {
  constructor(windowMs) {
    this.windowMs = windowMs;
    this.seconds = windowMs / 1000;
  }

  async increment(key) {
    const hashed = storeKey(key);

    const [row] = await prisma.$queryRaw`
      INSERT INTO "LoginAttempt" ("key", "count", "expiresAt")
      VALUES (${hashed}, 1, NOW() + make_interval(secs => ${this.seconds}))
      ON CONFLICT ("key") DO UPDATE
        SET "count" = CASE WHEN "LoginAttempt"."expiresAt" <= NOW() THEN 1
                           ELSE "LoginAttempt"."count" + 1 END,
            "expiresAt" = CASE WHEN "LoginAttempt"."expiresAt" <= NOW()
                               THEN NOW() + make_interval(secs => ${this.seconds})
                               ELSE "LoginAttempt"."expiresAt" END
      RETURNING "count", "expiresAt"
    `;

    return {
      totalHits: Number(row.count),
      resetTime: new Date(row.expiresAt),
    };
  }

  async decrement(key) {
    await prisma.$executeRaw`
      UPDATE "LoginAttempt"
      SET "count" = GREATEST("count" - 1, 0)
      WHERE "key" = ${storeKey(key)}
    `;
  }

  async resetKey(key) {
    await prisma.$executeRaw`
      DELETE FROM "LoginAttempt" WHERE "key" = ${storeKey(key)}
    `;
  }
}
