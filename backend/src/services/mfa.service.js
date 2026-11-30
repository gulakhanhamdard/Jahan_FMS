import prisma from "../prisma";
import {
  generateMfaSecret,
  isPrivilegedRole,
  generateRecoveryCodes,
  hashRecoveryCode,
  otpauthUri,
  verifyTotp,
} from "../utils/mfa";

const mfaFields = {
  id: true,
  email: true,
  name: true,
  role: true,
  mfaEnabled: true,
  mfaSecret: true,
  mfaRecoveryHashes: true,
};

export const beginMfaEnrollment = async (userId) => {
  const user = await prisma.user.findUnique({
    where: { id: Number(userId) },
    select: mfaFields,
  });
  if (!user) return null;

  const secret = generateMfaSecret();
  await prisma.user.update({
    where: { id: user.id },
    data: { mfaSecret: secret, mfaEnabled: false, mfaRecoveryHashes: [] },
  });

  return {
    secret,
    otpauth: otpauthUri(user.email, secret),
    required: isPrivilegedRole(user.role),
  };
};

export const enableMfa = async (userId, code) => {
  const user = await prisma.user.findUnique({
    where: { id: Number(userId) },
    select: mfaFields,
  });
  if (!user?.mfaSecret) return null;
  if (!verifyTotp(user.mfaSecret, code)) return { error: "INVALID_MFA_CODE" };

  const recovery = generateRecoveryCodes();
  await prisma.user.update({
    where: { id: user.id },
    data: {
      mfaEnabled: true,
      mfaRecoveryHashes: recovery.hashes,
      // Enrolling invalidates every session that was opened without the code.
      sessionVersion: { increment: 1 },
    },
  });

  return { enabled: true, recoveryCodes: recovery.codes };
};

export const disableMfa = async (userId, code) => {
  const user = await prisma.user.findUnique({
    where: { id: Number(userId) },
    select: mfaFields,
  });
  if (!user) return null;

  const validTotp = verifyTotp(user.mfaSecret, code);
  const codeHash = hashRecoveryCode(code ?? "");
  const remaining = user.mfaRecoveryHashes ?? [];
  const nextHashes = remaining.filter((hash) => hash !== codeHash);
  const validRecovery = nextHashes.length !== remaining.length;

  if (!validTotp && !validRecovery) return { error: "INVALID_MFA_CODE" };

  await prisma.user.update({
    where: { id: user.id },
    data: {
      mfaEnabled: false,
      mfaSecret: null,
      mfaRecoveryHashes: [],
      sessionVersion: { increment: 1 },
    },
  });
  return { enabled: false };
};

// Accepts either a current TOTP or an unused one-time recovery code.
export const consumeMfaCode = async (user, code) => {
  if (verifyTotp(user.mfaSecret, code)) return true;

  const codeHash = hashRecoveryCode(code ?? "");
  const hashes = user.mfaRecoveryHashes ?? [];
  const remaining = hashes.filter((hash) => hash !== codeHash);
  if (remaining.length === hashes.length) return false;

  await prisma.user.update({
    where: { id: user.id },
    data: { mfaRecoveryHashes: remaining },
  });
  return true;
};
