import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;
const DIGITS = 6;
const WINDOW = 1;

export const isPrivilegedRole = (role) => role === "ADMIN" || role === "FINANCE";

// Enabled by default in production; explicitly opt out with
// REQUIRE_PRIVILEGED_MFA=false only for a controlled migration window.
export const requiresPrivilegedMfa = () =>
  process.env.REQUIRE_PRIVILEGED_MFA === "true" ||
  (process.env.REQUIRE_PRIVILEGED_MFA !== "false" &&
    process.env.NODE_ENV === "production");

const base32Encode = (buffer) => {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += ALPHABET[(value << (5 - bits)) & 31];
  return output;
};

const base32Decode = (text) => {
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const character of text.toUpperCase().replace(/=+$/, "")) {
    const index = ALPHABET.indexOf(character);
    if (index < 0) throw new Error("Invalid authenticator secret");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
};

export const generateMfaSecret = () => base32Encode(randomBytes(20));

export const otpauthUri = (email, secret) =>
  `otpauth://totp/Jahan%20FMS:${encodeURIComponent(email)}?secret=${secret}` +
  `&issuer=Jahan%20FMS&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;

const totpFor = (secret, counter) => {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", base32Decode(secret)).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const value =
    ((digest[offset] & 0x7f) << 24) |
    (digest[offset + 1] << 16) |
    (digest[offset + 2] << 8) |
    digest[offset + 3];
  return String(value % 10 ** DIGITS).padStart(DIGITS, "0");
};

export const generateTotp = (secret, offset = 0) =>
  totpFor(secret, Math.floor(Date.now() / 1000 / STEP_SECONDS) + offset);

export const verifyTotp = (secret, code) => {
  if (typeof code !== "string" || !/^\d{6}$/.test(code) || !secret) return false;
  const counter = Math.floor(Date.now() / 1000 / STEP_SECONDS);
  for (let delta = -WINDOW; delta <= WINDOW; delta += 1) {
    const expected = Buffer.from(totpFor(secret, counter + delta));
    const actual = Buffer.from(code);
    if (expected.length === actual.length && timingSafeEqual(expected, actual)) {
      return true;
    }
  }
  return false;
};

export const generateRecoveryCodes = (count = 8) => {
  const codes = Array.from(
    { length: count },
    () => randomBytes(6).toString("hex").toUpperCase(),
  );
  return {
    codes,
    hashes: codes.map((code) =>
      createHash("sha256").update(code).digest("hex"),
    ),
  };
};

export const hashRecoveryCode = (code) =>
  createHash("sha256").update(String(code).trim().toUpperCase()).digest("hex");
