import prisma from "../prisma";
import { parseKabulDate } from "../utils/kabulDate";
import { fromCents, sumCents, toCents, toNumber } from "../utils/money";

const formatReceiptRef = (receipt) =>
  receipt
    ? {
        id: receipt.id,
        number: receipt.number,
        amount: toNumber(receipt.amount),
        paidAt: receipt.paidAt,
      }
    : null;

const formatRefund = (refund) => ({
  id: refund.id,
  student: refund.student,
  receipt: formatReceiptRef(refund.receipt),
  amount: toNumber(refund.amount),
  reason: refund.reason,
  refundedOn: refund.refundedOn,
  createdAt: refund.createdAt,
});

const refundInclude = {
  student: { select: { id: true, admissionNo: true, name: true } },
  receipt: { select: { id: true, number: true, amount: true, paidAt: true } },
};

const installmentStatusForCents = (amountCents, paidCents) => {
  if (paidCents >= amountCents) return "PAID";
  if (paidCents > 0) return "PARTIAL";
  return "PENDING";
};

// Confirms a receipt belongs to the student being refunded. Receipts reach a
// student through their installments, so any of the linked installments must
// point at that student.
const receiptBelongsToStudent = async (tx, receiptId, studentId) => {
  const receipt = await tx.receipt.findFirst({
    where: { id: Number(receiptId) },
    include: {
      installments: {
        include: { studentFee: { select: { studentId: true } } },
      },
    },
  });

  if (!receipt) {
    return { error: "RECEIPT_NOT_FOUND" };
  }

  const belongs = receipt.installments.some(
    (installment) => installment.studentFee.studentId === studentId,
  );

  if (!belongs) {
    return { error: "RECEIPT_STUDENT_MISMATCH" };
  }

  return { receipt };
};

const installmentCandidates = async (tx, { studentId, receiptId, excludeRefundId }) =>
  tx.feeInstallment.findMany({
    where: {
      studentFee: { studentId },
      ...(receiptId ? { receiptId } : {}),
    },
    select: {
      id: true,
      amount: true,
      paidAmount: true,
      allocations: {
        where: excludeRefundId ? { refundId: { not: excludeRefundId } } : {},
        select: { amount: true },
      },
    },
    orderBy: [{ paidAt: "asc" }, { id: "asc" }],
  });

const availableCents = (row) =>
  Math.max(0, toCents(row.paidAmount) - sumCents(row.allocations.map((item) => item.amount)));

const refundableCents = async (tx, options) => {
  const rows = await installmentCandidates(tx, options);
  return rows.reduce((total, row) => total + availableCents(row), 0);
};

// Reverses a refund by putting its exact allocations back on the instalments.
const voidRefundAllocations = async (tx, refundId) => {
  const allocations = await tx.refundAllocation.findMany({
    where: { refundId },
    include: { installment: { select: { id: true, amount: true, paidAmount: true } } },
  });

  for (const allocation of allocations) {
    const nextPaidCents =
      toCents(allocation.installment.paidAmount) + toCents(allocation.amount);
    await tx.feeInstallment.update({
      where: { id: allocation.installmentId },
      data: {
        paidAmount: fromCents(nextPaidCents),
        status: installmentStatusForCents(
          toCents(allocation.installment.amount),
          nextPaidCents,
        ),
      },
    });
  }

  await tx.refundAllocation.deleteMany({ where: { refundId } });
};

// Posts a refund to the oldest paid instalments first, or only to the
// instalments tied to the selected receipt when one was supplied.
const postRefundAllocations = async (
  tx,
  { refundId, studentId, receiptId, amountCents, userId },
) => {
  const rows = await installmentCandidates(tx, {
    studentId,
    receiptId,
    excludeRefundId: refundId,
  });

  let remaining = amountCents;

  for (const row of rows) {
    if (remaining <= 0) break;
    const applied = Math.min(remaining, availableCents(row));
    if (applied <= 0) continue;

    const nextPaidCents = toCents(row.paidAmount) - applied;
    await tx.refundAllocation.create({
      data: {
        refundId,
        installmentId: row.id,
        amount: fromCents(applied),
        userId,
      },
    });
    await tx.feeInstallment.update({
      where: { id: row.id },
      data: {
        paidAmount: fromCents(nextPaidCents),
        status: installmentStatusForCents(toCents(row.amount), nextPaidCents),
      },
    });
    remaining -= applied;
  }

  if (remaining > 0) {
    throw new Error("REFUND_EXCEEDS_PAID");
  }
};

const validateRefundAmount = async (
  tx,
  { studentId, receiptId, excludeRefundId, amountCents },
) => {
  if (!Number.isFinite(amountCents) || amountCents <= 0) {
    return { error: "INVALID_REFUND_AMOUNT" };
  }

  if (receiptId) {
    const check = await receiptBelongsToStudent(tx, receiptId, studentId);
    if (check.error) return check;

    const receiptRefunds = await tx.refund.aggregate({
      where: {
        receiptId: check.receipt.id,
        ...(excludeRefundId ? { id: { not: excludeRefundId } } : {}),
      },
      _sum: { amount: true },
    });

    const receiptRemainingCents =
      toCents(check.receipt.amount) - toCents(receiptRefunds._sum.amount);
    if (amountCents > receiptRemainingCents) {
      return { error: "REFUND_EXCEEDS_RECEIPT" };
    }
  }

  const available = await refundableCents(tx, {
    studentId,
    receiptId: receiptId ?? null,
    excludeRefundId: excludeRefundId ?? null,
  });

  if (amountCents > available) {
    return { error: "REFUND_EXCEEDS_PAID" };
  }

  return { receiptId: receiptId ? Number(receiptId) : null };
};

export const getRefunds = async (_userId, filters = {}) => {
  const { studentId, page, pageSize } = filters;

  const where = {};
  if (studentId && !Number.isNaN(Number(studentId))) {
    where.studentId = Number(studentId);
  }

  const limit = Number(pageSize);
  const offsetPage = Number(page);
  const paginated = Number.isInteger(limit) && limit > 0 &&
    Number.isInteger(offsetPage) && offsetPage > 0;

  const refunds = await prisma.refund.findMany({
    where,
    include: refundInclude,
    orderBy: { refundedOn: "desc" },
    ...(paginated ? { take: limit, skip: (offsetPage - 1) * limit } : {}),
  });

  return refunds.map(formatRefund);
};

export const createRefund = async (
  userId,
  { studentId, receiptId, amount, reason, refundedOn },
) => {
  return prisma.$transaction(async (tx) => {
    const student = await tx.student.findFirst({
      where: { id: Number(studentId) },
      select: { id: true, name: true, admissionNo: true },
    });

    if (!student) {
      return { error: "STUDENT_NOT_FOUND" };
    }

    await tx.$executeRaw`SELECT pg_advisory_xact_lock(601026, ${student.id}::integer)`;

    const amountCents = toCents(amount);
    const validation = await validateRefundAmount(tx, {
      studentId: student.id,
      receiptId,
      excludeRefundId: null,
      amountCents,
    });
    if (validation.error) return validation;

    const refundedOnDate = refundedOn ? parseKabulDate(refundedOn) : new Date();

    const refund = await tx.refund.create({
      data: {
        studentId: student.id,
        receiptId: validation.receiptId,
        amount: fromCents(amountCents),
        reason: reason ?? null,
        refundedOn: refundedOnDate,
        userId,
      },
      include: refundInclude,
    });

    await postRefundAllocations(tx, {
      refundId: refund.id,
      studentId: student.id,
      receiptId: validation.receiptId,
      amountCents,
      userId,
    });

    return formatRefund(refund);
  });
};

export const updateRefund = async (
  userId,
  id,
  { receiptId, amount, reason, refundedOn },
) => {
  return prisma.$transaction(async (tx) => {
    const refund = await tx.refund.findFirst({
      where: { id: Number(id) },
      select: { id: true, studentId: true, receiptId: true, amount: true },
    });

    if (!refund) {
      return null;
    }

    await tx.$executeRaw`SELECT pg_advisory_xact_lock(601026, ${refund.studentId}::integer)`;

    const amountCents = amount !== undefined ? toCents(amount) : toCents(refund.amount);
    const nextReceiptId =
      receiptId === undefined
        ? refund.receiptId
        : receiptId === null || receiptId === ""
          ? null
          : Number(receiptId);

    const validation = await validateRefundAmount(tx, {
      studentId: refund.studentId,
      receiptId: nextReceiptId,
      excludeRefundId: refund.id,
      amountCents,
    });
    if (validation.error) return validation;

    await voidRefundAllocations(tx, refund.id);

    const updated = await tx.refund.update({
      where: { id: refund.id },
      data: {
        receiptId: validation.receiptId,
        amount: fromCents(amountCents),
        reason: reason !== undefined ? reason || null : undefined,
        refundedOn: refundedOn ? parseKabulDate(refundedOn) : undefined,
      },
      include: refundInclude,
    });

    await postRefundAllocations(tx, {
      refundId: refund.id,
      studentId: refund.studentId,
      receiptId: validation.receiptId,
      amountCents,
      userId,
    });

    return formatRefund(updated);
  });
};

export const deleteRefund = async (_userId, id) => {
  return prisma.$transaction(async (tx) => {
    const refund = await tx.refund.findFirst({
      where: { id: Number(id) },
      select: { id: true, studentId: true },
    });

    if (!refund) {
      return null;
    }

    await tx.$executeRaw`SELECT pg_advisory_xact_lock(601026, ${refund.studentId}::integer)`;
    await voidRefundAllocations(tx, refund.id);
    await tx.refund.delete({ where: { id: refund.id } });

    return true;
  });
};
