import bcrypt from "bcrypt";
import prisma from "../prisma";
import { fromCents, sumCents, toCents, toNumber } from "../utils/money";
import { ROLES } from "../constants/roles";
import { sharesInstituteData, studentScope } from "../utils/scope";
import { installmentsFor } from "./fee.service";
import { formatBatchRef, formatShiftRef } from "./class.service";
import { paginatedResult } from "../utils/pagination";
import { kabulDateKey } from "../utils/kabulDate";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// Date-only columns keep the calendar day at UTC midnight. An undefined return
// means "not provided", while null means "provided but invalid/empty".
const parseDateOnly = (value) => {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
    ? date
    : null;
};

const resolveBatch = async (client, value) => {
  if (value === undefined || value === null || value === "") return { value: null };
  const batch = await client.batch.findUnique({
    where: { id: Number(value) },
    select: { id: true, archivedAt: true },
  });
  if (!batch) return { error: "BATCH_NOT_FOUND" };
  if (batch.archivedAt) return { error: "BATCH_ARCHIVED" };
  return { value: batch.id };
};

const formatStudent = (student) => ({
  id: student.id,
  admissionNo: student.admissionNo,
  name: student.name,
  guardianName: student.guardianName,
  phone: student.phone,
  email: student.email,
  address: student.address,
  status: student.status,
  batchId: student.batchId ?? null,
  batch: formatBatchRef(student.batch),
  admissionDate: student.admissionDate ?? null,
  classId: student.classId,
  class: student.class
    ? {
        id: student.class.id,
        name: student.class.name,
        section: student.class.section,
        batchId: student.class.batchId ?? null,
        batch: formatBatchRef(student.class.batch),
        shiftId: student.class.shiftId ?? null,
        shift: formatShiftRef(student.class.shift),
        teacherId: student.class.teacherId ?? null,
        teacher: student.class.teacher
          ? {
              id: student.class.teacher.id,
              name: student.class.teacher.name,
              email: student.class.teacher.email,
            }
          : null,
      }
    : null,
  account: student.account
    ? { id: student.account.id, email: student.account.email }
    : null,
  createdAt: student.createdAt,
  updatedAt: student.updatedAt,
});

const studentClassInclude = {
  select: {
    id: true,
    name: true,
    section: true,
    batchId: true,
    batch: true,
    shiftId: true,
    shift: true,
    teacherId: true,
    teacher: { select: { id: true, name: true, email: true } },
  },
};

const studentInclude = {
  class: studentClassInclude,
  batch: true,
  account: { select: { id: true, email: true } },
};

const formatInstallment = (installment, discountAmount = 0) => ({
  id: installment.id,
  amount: toNumber(installment.amount),
  paidAmount: toNumber(installment.paidAmount),
  dueDate: installment.dueDate,
  paidAt: installment.paidAt,
  status: installment.status,
  receipt: installment.receipt
    ? {
        id: installment.receipt.id,
        number: installment.receipt.number,
        amount: toNumber(installment.receipt.amount),
        paidAt: installment.receipt.paidAt,
        discountAmount,
      }
    : null,
});

const formatFeePlan = (plan) => {
  const paidCents = sumCents(plan.installments.map((item) => item.paidAmount));
  const totalCents = toCents(plan.totalAmount);
  const discountCents = toCents(plan.discountAmount);
  const balanceCents = totalCents - paidCents;
  const planStatus = balanceCents <= 0 ? "PAID" : paidCents > 0 ? "PARTIAL" : "PENDING";

  return {
    id: plan.id,
    feeType: {
      id: plan.feeType.id,
      name: plan.feeType.name,
      amount: toNumber(plan.feeType.amount),
      period: plan.feeType.period,
    },
    batchId: plan.batchId ?? null,
    batch: formatBatchRef(plan.batch),
    shiftId: plan.shiftId ?? null,
    shift: formatShiftRef(plan.shift),
    totalAmount: fromCents(totalCents),
    grossAmount: fromCents(totalCents + discountCents),
    discountType: plan.discountType,
    discountValue: toNumber(plan.discountValue),
    discountAmount: fromCents(discountCents),
    installmentCount: plan.installmentCount,
    paidAmount: fromCents(paidCents),
    balance: fromCents(balanceCents),
    status: planStatus,
    installments: plan.installments.map((installment) =>
      formatInstallment(installment, fromCents(discountCents)),
    ),
  };
};

export const getAllStudents = async (userId, role, filters = {}, pagination = null) => {
  const { status, classId, batchId } = filters;

  const where = { ...studentScope(role, userId) };

  if (status) {
    where.status = status;
  }

  if (classId && !Number.isNaN(Number(classId))) {
    where.classId = Number(classId);
  }

  if (batchId && !Number.isNaN(Number(batchId))) {
    where.batchId = Number(batchId);
  }

  const [students, total] = await Promise.all([
    prisma.student.findMany({
      where,
      include: studentInclude,
      orderBy: [{ batch: { name: "asc" } }, { name: "asc" }],
      ...(pagination ? { take: pagination.take, skip: pagination.skip } : {}),
    }),
    pagination ? prisma.student.count({ where }) : Promise.resolve(0),
  ]);

  const items = students.map(formatStudent);
  return pagination ? paginatedResult(items, total, pagination) : items;
};

export const hasAdmissionNumber = async (_userId, admissionNo) => {
  const student = await prisma.student.findFirst({
    where: { admissionNo },
    select: { id: true },
  });

  return Boolean(student);
};

export const getStudentById = async (userId, id, role) => {
  const isTeacher = role === ROLES.TEACHER;

  const student = await prisma.student.findFirst({
    where: { ...studentScope(role, userId), id: Number(id) },
    include: {
      class: studentClassInclude,
      batch: true,
      account: isTeacher
        ? false
        : { select: { id: true, email: true } },
      feePlans: isTeacher
        ? false
        : {
            include: {
              feeType: true,
              batch: true,
              shift: true,
              installments: {
                include: { receipt: true },
                orderBy: { dueDate: "asc" },
              },
            },
            orderBy: { createdAt: "asc" },
          },
      refunds: isTeacher ? false : true,
    },
  });

  if (!student) {
    return null;
  }

  const refundedCents = student.refunds
    ? sumCents(student.refunds.map((refund) => refund.amount))
    : 0;

  if (isTeacher) {
    return formatStudent(student);
  }

  return {
    ...formatStudent(student),
    feePlans: student.feePlans.map(formatFeePlan),
    refunds: student.refunds.map((refund) => ({
      id: refund.id,
      amount: toNumber(refund.amount),
      reason: refund.reason,
      refundedOn: refund.refundedOn,
      createdAt: refund.createdAt,
    })),
    totalRefunded: fromCents(refundedCents),
  };
};

export const createStudent = async (userId, studentData) => {
  return prisma.$transaction(async (tx) => {
    let feeType = null;

    if (studentData.feeTypeId !== undefined && studentData.feeTypeId !== null && studentData.feeTypeId !== "") {
      feeType = await tx.feeType.findFirst({
        where: { id: Number(studentData.feeTypeId) },
        select: { id: true, amount: true },
      });

      if (!feeType) {
        return { error: "FEETYPE_NOT_FOUND" };
      }
    }

    let classRecord = null;
    if (studentData.classId !== undefined && studentData.classId !== null && studentData.classId !== "") {
      classRecord = await tx.class.findUnique({
        where: { id: Number(studentData.classId) },
        select: { id: true, batchId: true, shiftId: true },
      });
      if (!classRecord) {
        return { error: "CLASS_NOT_FOUND" };
      }
    }

    // A student's batch is the intake they were admitted in. When no batch is
    // given, inherit it from the class. An explicit batch must agree with the
    // class so revenue is never split across two intakes.
    let batchId = classRecord?.batchId ?? null;
    if (studentData.clearBatch) {
      batchId = null;
    } else if (
      studentData.batchId !== undefined &&
      studentData.batchId !== null &&
      studentData.batchId !== ""
    ) {
      const resolved = await resolveBatch(tx, studentData.batchId);
      if (resolved.error) {
        return { error: resolved.error };
      }
      batchId = resolved.value;
    }

    if (
      classRecord?.batchId &&
      batchId !== null &&
      batchId !== classRecord.batchId
    ) {
      return { error: "STUDENT_CLASS_BATCH_MISMATCH" };
    }

    let admissionDate = parseDateOnly(studentData.admissionDate);
    if (admissionDate === undefined) {
      admissionDate = parseDateOnly(kabulDateKey(new Date()));
    }
    if (studentData.admissionDate !== undefined && admissionDate === null) {
      return { error: "INVALID_INPUT" };
    }

    const student = await tx.student.create({
      data: {
        admissionNo: studentData.admissionNo.trim(),
        name: studentData.name.trim(),
        guardianName: studentData.guardianName ?? null,
        phone: studentData.phone ?? null,
        email: studentData.email ?? null,
        address: studentData.address ?? null,
        status: studentData.status ?? "ACTIVE",
        batchId,
        admissionDate,
        classId: classRecord?.id ?? null,
        userId,
      },
      include: studentInclude,
    });

    let feePlan = null;

    if (feeType) {
      const hasAmount =
        studentData.feeAmount !== undefined &&
        studentData.feeAmount !== null &&
        studentData.feeAmount !== "";
      const total = hasAmount ? Number(studentData.feeAmount) : Number(feeType.amount);
      const count = Math.max(1, Number(studentData.installmentCount) || 1);
      const schedule = installmentsFor(total, count);

      // Snapshot the intake and time band onto the plan so an old plan keeps
      // reporting against the batch it was sold in.
      feePlan = await tx.studentFee.create({
        data: {
          studentId: student.id,
          feeTypeId: feeType.id,
          batchId,
          shiftId: classRecord?.shiftId ?? null,
          totalAmount: total,
          installmentCount: count,
          userId,
          installments: {
            create: schedule.map((entry) => ({
              amount: entry.amount,
              dueDate: entry.dueDate,
              userId,
            })),
          },
        },
        include: {
          feeType: true,
          batch: true,
          shift: true,
          installments: { include: { receipt: true }, orderBy: { dueDate: "asc" } },
        },
      });
    }

    return {
      ...formatStudent(student),
      feePlan: feePlan ? formatFeePlan(feePlan) : null,
    };
  });
};

export const updateStudent = async (userId, role, id, studentData) => {
  const existing = await prisma.student.findFirst({
    where: { ...studentScope(role, userId), id: Number(id) },
    select: { id: true, classId: true, batchId: true },
  });

  if (!existing) {
    return null;
  }

  const targetClassId = studentData.clearClass
    ? null
    : studentData.classId !== undefined
      ? Number(studentData.classId)
      : existing.classId;

  let classRecord = null;
  if (targetClassId) {
    classRecord = await prisma.class.findUnique({
      where: { id: targetClassId },
      select: { id: true, batchId: true, shiftId: true },
    });
    if (!classRecord) {
      return { error: "CLASS_NOT_FOUND" };
    }
  }

  let batchId = existing.batchId;
  let batchProvided = false;

  if (studentData.clearBatch) {
    batchId = null;
    batchProvided = true;
  } else if (
    studentData.batchId !== undefined &&
    studentData.batchId !== null &&
    studentData.batchId !== ""
  ) {
    const resolved = await resolveBatch(prisma, studentData.batchId);
    if (resolved.error) {
      return { error: resolved.error };
    }
    batchId = resolved.value;
    batchProvided = true;
  } else if (classRecord?.batchId && existing.batchId === null) {
    // New class belongs to an intake and the student had none yet: adopt it.
    batchId = classRecord.batchId;
    batchProvided = true;
  }

  if (
    classRecord?.batchId &&
    batchId !== null &&
    batchId !== classRecord.batchId
  ) {
    return { error: "STUDENT_CLASS_BATCH_MISMATCH" };
  }

  let admissionDate;
  if (studentData.admissionDate !== undefined) {
    admissionDate = parseDateOnly(studentData.admissionDate);
    if (admissionDate === null) {
      return { error: "INVALID_INPUT" };
    }
  }

  const student = await prisma.student.update({
    where: { id: Number(id) },
    data: {
      admissionNo: studentData.admissionNo ? String(studentData.admissionNo).trim() : undefined,
      name: studentData.name ? String(studentData.name).trim() : undefined,
      guardianName: studentData.guardianName,
      phone: studentData.phone,
      email: studentData.email,
      address: studentData.address,
      status: studentData.status,
      admissionDate,
      batchId: batchProvided ? batchId : undefined,
      classId: studentData.clearClass
        ? null
        : studentData.classId !== undefined
          ? Number(studentData.classId)
          : undefined,
    },
    include: studentInclude,
  });

  return formatStudent(student);
};

export const deleteStudent = async (userId, role, id) => {
  const existing = await prisma.student.findFirst({
    where: { ...studentScope(role, userId), id: Number(id) },
    select: { id: true, userId: true },
  });

  if (!existing) {
    return null;
  }

  if (!sharesInstituteData(role) && existing.userId !== userId) {
    return { error: "STUDENT_DELETE_FORBIDDEN" };
  }

  // Deleting a student with receipts would leave income in the ledger with no
  // owner and would make refunds impossible to trace.
  const [receiptCount, refundCount, paidInstallmentCount, attendanceCount] = await Promise.all([
    prisma.receipt.count({
      where: { installments: { some: { studentFee: { studentId: existing.id } } } },
    }),
    prisma.refund.count({ where: { studentId: existing.id } }),
    prisma.feeInstallment.count({
      where: { studentFee: { studentId: existing.id }, paidAmount: { gt: 0 } },
    }),
    prisma.attendanceEntry.count({ where: { studentId: existing.id } }),
  ]);

  if (receiptCount > 0 || refundCount > 0 || paidInstallmentCount > 0) {
    return { error: "STUDENT_HAS_FINANCIAL_HISTORY" };
  }

  if (attendanceCount > 0) {
    return { error: "STUDENT_HAS_ATTENDANCE" };
  }

  await prisma.student.delete({ where: { id: Number(id) } });

  return true;
};

export const getTotalPaidForStudent = async (userId, studentId) => {
  const installments = await prisma.feeInstallment.findMany({
    where: {
      studentFee: { studentId: Number(studentId) },
      status: { not: "PENDING" },
    },
    select: { paidAmount: true },
  });

  return fromCents(sumCents(installments.map((installment) => installment.paidAmount)));
};

export const linkStudentAccount = async (userId, role, studentId, accountData) => {
  const student = await prisma.student.findFirst({
    where: { ...studentScope(role, userId), id: Number(studentId) },
    select: { id: true, name: true, accountId: true, userId: true },
  });

  if (!student) {
    return { error: "STUDENT_NOT_FOUND" };
  }

  if (!sharesInstituteData(role) && student.userId !== userId) {
    return { error: "STUDENT_ACCOUNT_FORBIDDEN" };
  }

  if (student.accountId) {
    return { error: "STUDENT_ALREADY_LINKED" };
  }

  const hashedPassword = await bcrypt.hash(accountData.password, 10);

  const account = await prisma.user.create({
    data: {
      name: String(accountData.name || student.name).trim(),
      email: String(accountData.email).trim(),
      password: hashedPassword,
      role: ROLES.STUDENT,
    },
    select: { id: true, name: true, email: true, role: true },
  });

  const updatedStudent = await prisma.student.update({
    where: { id: student.id },
    data: { accountId: account.id },
    include: { account: { select: { id: true, email: true } } },
  });

  return {
    user: account,
    student: {
      id: updatedStudent.id,
      admissionNo: updatedStudent.admissionNo,
      name: updatedStudent.name,
      account: updatedStudent.account,
    },
  };
};

export const unlinkStudentAccount = async (userId, role, studentId) => {
  const student = await prisma.student.findFirst({
    where: { ...studentScope(role, userId), id: Number(studentId) },
    select: { id: true, accountId: true, userId: true },
  });

  if (!student) {
    return { error: "STUDENT_NOT_FOUND" };
  }

  if (!sharesInstituteData(role) && student.userId !== userId) {
    return { error: "STUDENT_ACCOUNT_FORBIDDEN" };
  }

  if (!student.accountId) {
    return { error: "STUDENT_NOT_LINKED" };
  }

  await prisma.student.update({
    where: { id: student.id },
    data: { accountId: null },
  });

  return { id: student.id, unlinked: true };
};

export const getStudentPortal = async (userId) => {
  const student = await prisma.student.findFirst({
    where: { accountId: userId },
    include: {
      batch: true,
      class: {
        include: {
          batch: true,
          shift: true,
          teacher: { select: { id: true, name: true, email: true } },
          schedules: { orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }] },
          materials: { orderBy: { createdAt: "desc" } },
        },
      },
      feePlans: {
        include: {
          feeType: true,
          batch: true,
          shift: true,
          installments: {
            include: { receipt: true },
            orderBy: { dueDate: "asc" },
          },
        },
        orderBy: { createdAt: "asc" },
      },
      refunds: true,
    },
  });

  if (!student) {
    return null;
  }

  const formattedPlans = student.feePlans.map(formatFeePlan);
  const paid = formattedPlans.reduce((sum, plan) => sum + plan.paidAmount, 0);
  const refunded = student.refunds.reduce((sum, refund) => sum + toNumber(refund.amount), 0);

  return {
    student: {
      id: student.id,
      admissionNo: student.admissionNo,
      name: student.name,
      guardianName: student.guardianName,
      phone: student.phone,
      email: student.email,
      address: student.address,
      batchId: student.batchId ?? null,
      batch: formatBatchRef(student.batch),
      admissionDate: student.admissionDate ?? null,
    },
    class: student.class
      ? {
          id: student.class.id,
          name: student.class.name,
          section: student.class.section,
          batchId: student.class.batchId ?? null,
          batch: formatBatchRef(student.class.batch),
          shiftId: student.class.shiftId ?? null,
          shift: formatShiftRef(student.class.shift),
          teacher: student.class.teacher
            ? {
                id: student.class.teacher.id,
                name: student.class.teacher.name,
                email: student.class.teacher.email,
              }
            : null,
          schedules: student.class.schedules.map((schedule) => ({
            id: schedule.id,
            dayOfWeek: schedule.dayOfWeek,
            startTime: schedule.startTime,
            endTime: schedule.endTime,
            room: schedule.room,
          })),
          materials: student.class.materials.map((material) => ({
            id: material.id,
            title: material.title,
            description: material.description,
            link: material.link,
            createdAt: material.createdAt,
          })),
        }
      : null,
    feePlans: formattedPlans,
    refunds: student.refunds.map((refund) => ({
      id: refund.id,
      amount: toNumber(refund.amount),
      reason: refund.reason,
      refundedOn: refund.refundedOn,
    })),
    totals: {
      totalPaid: paid,
      totalRefunded: refunded,
      outstandingDues: formattedPlans.reduce((sum, plan) => sum + plan.balance, 0),
    },
  };
};