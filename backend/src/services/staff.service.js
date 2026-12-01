import bcrypt from "bcrypt";
import { randomBytes } from "node:crypto";
import prisma from "../prisma";
import { ROLES } from "../constants/roles";
import { paginatedResult } from "../utils/pagination";

// A staff member with the TEACHER designation should be pickable as a class
// teacher, which requires a matching login account. Create one when an email is
// given. The admin sets the password later from User management.
const ensureTeacherAccount = async ({ name, designation, email }) => {
  if (designation !== "TEACHER") {
    return null;
  }

  const normalizedEmail = email ? String(email).trim() : "";
  if (!normalizedEmail) {
    return null;
  }

  const existing = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true },
  });

  if (existing) {
    return existing.id;
  }

  const password = await bcrypt.hash(randomBytes(24).toString("hex"), 10);
  const user = await prisma.user.create({
    data: {
      name,
      email: normalizedEmail,
      role: ROLES.TEACHER,
      password,
    },
    select: { id: true },
  });

  return user.id;
};

const formatStaff = (staff) => ({
  id: staff.id,
  staffNo: staff.staffNo,
  name: staff.name,
  designation: staff.designation,
  phone: staff.phone,
  email: staff.email,
  createdAt: staff.createdAt,
  updatedAt: staff.updatedAt,
});

export const getAllStaff = async (_userId, pagination = null) => {
  const where = { deletedAt: null };
  const [staff, total] = await Promise.all([
    prisma.staff.findMany({
      where,
      orderBy: { name: "asc" },
      ...(pagination ? { take: pagination.take, skip: pagination.skip } : {}),
    }),
    pagination ? prisma.staff.count({ where }) : Promise.resolve(0),
  ]);

  const items = staff.map(formatStaff);
  return pagination ? paginatedResult(items, total, pagination) : items;
};

export const getStaffById = async (userId, id) => {
  const staff = await prisma.staff.findFirst({
    where: { id: Number(id), deletedAt: null },
  });

  return staff ? formatStaff(staff) : null;
};

export const createStaff = async (userId, staffData) => {
  const staff = await prisma.staff.create({
    data: {
      staffNo: String(staffData.staffNo).trim(),
      name: String(staffData.name).trim(),
      designation: staffData.designation ?? "TEACHER",
      phone: staffData.phone ?? null,
      email: staffData.email ?? null,
      userId,
    },
  });

  try {
    await ensureTeacherAccount(staff);
  } catch (error) {
    console.error("Could not create a login for this teacher:", error);
  }

  return formatStaff(staff);
};

export const updateStaff = async (userId, id, staffData) => {
  const existing = await prisma.staff.findFirst({
    where: { id: Number(id), deletedAt: null },
    select: { id: true },
  });

  if (!existing) {
    return null;
  }

  const staff = await prisma.staff.update({
    where: { id: Number(id) },
    data: {
      staffNo: staffData.staffNo ? String(staffData.staffNo).trim() : undefined,
      name: staffData.name ? String(staffData.name).trim() : undefined,
      designation: staffData.designation,
      phone: staffData.phone,
      email: staffData.email,
    },
  });

  try {
    await ensureTeacherAccount(staff);
  } catch (error) {
    console.error("Could not create a login for this teacher:", error);
  }

  return formatStaff(staff);
};

export const deleteStaff = async (_userId, id) => {
  const existing = await prisma.staff.findFirst({
    where: { id: Number(id), deletedAt: null },
    select: { id: true, email: true },
  });

  if (!existing) {
    return null;
  }

  const deletedAt = new Date();
  const email = existing.email?.trim();

  return prisma.$transaction(async (tx) => {
    // Archiving keeps salary rates, payments and payroll history intact while
    // removing the staff member from active lists and new payroll operations.
    await tx.staff.update({
      where: { id: existing.id },
      data: { deletedAt },
    });

    if (!email) {
      return true;
    }

    const account = await tx.user.findFirst({
      where: {
        email: { equals: email, mode: "insensitive" },
        role: ROLES.TEACHER,
      },
      select: { id: true },
    });

    if (!account) {
      return true;
    }

    // Do not lock out a teacher account that is still used by another active
    // staff record with the same email address.
    const otherActiveStaff = await tx.staff.count({
      where: {
        id: { not: existing.id },
        deletedAt: null,
        email: { equals: email, mode: "insensitive" },
      },
    });

    if (otherActiveStaff === 0) {
      await tx.user.update({
        where: { id: account.id },
        data: { deactivatedAt: deletedAt, sessionVersion: { increment: 1 } },
      });
      await tx.offlineDevice.updateMany({
        where: { userId: account.id },
        data: { trusted: false },
      });
    }

    return true;
  });
};