import prisma from "../prisma";
import { fromCents, sumCents, toCents, toNumber } from "../utils/money";
import { paginatedResult } from "../utils/pagination";
import { kabulMonthStart, parseKabulDate } from "../utils/kabulDate";
import { formatBatchRef, formatShiftRef } from "./class.service";
import { randomUUID } from "node:crypto";

const formatFeeType = (feeType) => ({
  id: feeType.id,
  name: feeType.name,
  amount: toNumber(feeType.amount),
  period: feeType.period,
  createdAt: feeType.createdAt,
  updatedAt: feeType.updatedAt,
});

const formatInstallment = (installment) => ({
  id: installment.id,
  amount: toNumber(installment.amount),
  paidAmount: toNumber(installment.paidAmount),
  dueDate: installment.dueDate,
  paidAt: installment.paidAt,
  status: installment.status,
});

const getDiscountCents = (totalCents, discountType, discountValue) => {
  if (discountType === "PERCENTAGE") {
    return Math.round((totalCents * Number(discountValue)) / 100);
  }
  if (discountType === "FIXED") {
    return toCents(discountValue);
  }
  return 0;
};

export const installmentsFor = (totalAmount, installmentCount) => {
  const count = Math.max(1, Number(installmentCount) || 1);
  const totalCents = toCents(totalAmount);

  if (count === 1) {
    return [{ amount: fromCents(totalCents), dueDate: new Date() }];
  }

  const baseCents = Math.floor(totalCents / count);
  const lastCents = totalCents - baseCents * (count - 1);

  const amounts = Array.from({ length: count }, (_, index) =>
    fromCents(index === count - 1 ? lastCents : baseCents),
  );

  const now = new Date();
  return amounts.map((amount, index) => {
    const dueDate = kabulMonthStart(now, index);
    return { amount, dueDate };
  });
};

export const getAllFeeTypes = async (userId) => {
  const feeTypes = await prisma.feeType.findMany({
    where: {},
    orderBy: { name: "asc" },
  });

  return feeTypes.map(formatFeeType);
};

export const getFeeTypeById = async (userId, id) => {
  const feeType = await prisma.feeType.findFirst({
    where: { id: Number(id) },
  });

  return feeType ? formatFeeType(feeType) : null;
};

export const createFeeType = async (userId, feeTypeData) => {
  const feeType = await prisma.feeType.create({
    data: {
      name: feeTypeData.name.trim(),
      amount: feeTypeData.amount ?? 0,
      period: feeTypeData.period ?? "MONTHLY",
      userId,
    },
  });

  return formatFeeType(feeType);
};

export const updateFeeType = async (userId, id, feeTypeData) => {
  const existing = await prisma.feeType.findFirst({
    where: { id: Number(id) },
    select: { id: true },
  });

  if (!existing) {
    return null;
  }

  const feeType = await prisma.feeType.update({
    where: { id: Number(id) },
    data: {
      name: feeTypeData.name ? String(feeTypeData.name).trim() : undefined,
      amount: feeTypeData.amount !== undefined ? Number(feeTypeData.amount) : undefined,
      period: feeTypeData.period,
    },
  });

  return formatFeeType(feeType);
};

export const deleteFeeType = async (userId, id) => {
  const existing = await prisma.feeType.findFirst({
    where: { id: Number(id) },
    select: { id: true },
  });

  if (!existing) {
    return null;
  }

  const planCount = await prisma.studentFee.count({
    where: { feeTypeId: Number(id) },
  });

  if (planCount > 0) {
    return { error: "FEETYPE_HAS_PLANS" };
  }

  await prisma.feeType.delete({ where: { id: Number(id) } });

  return true;
};

export const getAllFeePlans = async (_userId, filters = {}, pagination = null) => {
  const { batchId, studentId } = filters;
  const where = {};

  if (batchId && !Number.isNaN(Number(batchId))) {
    where.batchId = Number(batchId);
  }

  if (studentId && !Number.isNaN(Number(studentId))) {
    where.studentId = Number(studentId);
  }

  const [plans, total] = await Promise.all([
    prisma.studentFee.findMany({
      where,
      include: {
        student: { select: { id: true, admissionNo: true, name: true } },
        feeType: { select: { id: true, name: true } },
        batch: true,
        shift: true,
        installments: { select: { paidAmount: true, status: true } },
      },
      orderBy: { createdAt: "desc" },
      ...(pagination ? { take: pagination.take, skip: pagination.skip } : {}),
    }),
    pagination ? prisma.studentFee.count({ where }) : Promise.resolve(0),
  ]);

  const items = plans.map((plan) => {
    const paidCents = sumCents(plan.installments.map((item) => item.paidAmount));
    const totalCents = toCents(plan.totalAmount);
    const balanceCents = totalCents - paidCents;
    const discountCents = toCents(plan.discountAmount);

    return {
      id: plan.id,
      student: plan.student,
      feeType: plan.feeType,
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
      status: balanceCents <= 0 ? "PAID" : paidCents > 0 ? "PARTIAL" : "PENDING",
      createdAt: plan.createdAt,
    };
  });

  return pagination ? paginatedResult(items, total, pagination) : items;
};

const planInclude = {
  student: { select: { id: true, admissionNo: true, name: true } },
  feeType: {
    select: { id: true, name: true, amount: true, period: true },
  },
  batch: true,
  shift: true,
  installments: { orderBy: { dueDate: "asc" } },
};

const formatPlan = (plan) => {
  const paidCents = sumCents(plan.installments.map((item) => item.paidAmount));
  const totalCents = toCents(plan.totalAmount);
  const balanceCents = totalCents - paidCents;
  const discountCents = toCents(plan.discountAmount);

  return {
    id: plan.id,
    student: plan.student,
    feeType: plan.feeType,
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
    status: balanceCents <= 0 ? "PAID" : paidCents > 0 ? "PARTIAL" : "PENDING",
    installments: plan.installments.map(formatInstallment),
    createdAt: plan.createdAt,
  };
};

export const getFeePlanById = async (userId, id) => {
  const plan = await prisma.studentFee.findFirst({
    where: { id: Number(id) },
    include: planInclude,
  });

  if (!plan) {
    return null;
  }

  return formatPlan(plan);
};

export const createFeePlan = async (
  userId,
  {
    studentId,
    feeTypeId,
    batchId,
    shiftId,
    totalAmount,
    installmentCount,
    discountType = "NONE",
    discountValue = 0,
  },
) => {
  return prisma.$transaction(async (tx) => {
    const student = await tx.student.findFirst({
      where: { id: Number(studentId) },
      select: {
        id: true,
        batchId: true,
        class: { select: { shiftId: true } },
      },
    });

    if (!student) {
      return { error: "STUDENT_NOT_FOUND" };
    }

    const feeType = await tx.feeType.findFirst({
      where: { id: Number(feeTypeId) },
      select: { id: true, amount: true },
    });

    if (!feeType) {
      return { error: "FEETYPE_NOT_FOUND" };
    }

    // The plan snapshots the intake and shift it was sold in. Defaults come
    // from the student and their class so money stays with the original batch
    // even if the student later moves class.
    let planBatchId = student.batchId ?? null;
    if (batchId !== undefined && batchId !== null && batchId !== "") {
      const batch = await tx.batch.findUnique({
        where: { id: Number(batchId) },
        select: { id: true, archivedAt: true },
      });
      if (!batch) return { error: "BATCH_NOT_FOUND" };
      if (batch.archivedAt) return { error: "BATCH_ARCHIVED" };
      planBatchId = batch.id;
    }

    let planShiftId = student.class?.shiftId ?? null;
    if (shiftId !== undefined && shiftId !== null && shiftId !== "") {
      const shift = await tx.shift.findUnique({
        where: { id: Number(shiftId) },
        select: { id: true, archivedAt: true },
      });
      if (!shift) return { error: "SHIFT_NOT_FOUND" };
      if (shift.archivedAt) return { error: "SHIFT_ARCHIVED" };
      planShiftId = shift.id;
    }

    const existing = await tx.studentFee.findFirst({
      where: { studentId: student.id, feeTypeId: feeType.id, batchId: planBatchId },
      select: { id: true },
    });

    if (existing) {
      return { error: "PLAN_EXISTS" };
    }

    const grossCents = toCents(totalAmount !== undefined ? totalAmount : feeType.amount);
    const discountCents = getDiscountCents(grossCents, discountType, discountValue);
    if (discountCents > grossCents) {
      return { error: "DISCOUNT_EXCEEDS_TOTAL" };
    }
    const planTotal = fromCents(grossCents - discountCents);
    const count = installmentCount !== undefined ? Number(installmentCount) : 1;
    const schedule = installmentsFor(planTotal, count);

    const plan = await tx.studentFee.create({
      data: {
        studentId: student.id,
        feeTypeId: feeType.id,
        batchId: planBatchId,
        shiftId: planShiftId,
        totalAmount: planTotal,
        discountType,
        discountValue: discountType === "NONE" ? 0 : Number(discountValue),
        discountAmount: fromCents(discountCents),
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
      include: planInclude,
    });

    return formatPlan(plan);
  });
};

export const updateFeePlan = async (
  userId,
  id,
  { feeTypeId, totalAmount, installmentCount, discountType, discountValue },
) => {
  return prisma.$transaction(async (tx) => {
    const plan = await tx.studentFee.findFirst({
      where: { id: Number(id) },
      select: {
        id: true,
        studentId: true,
        batchId: true,
        feeTypeId: true,
        totalAmount: true,
        installmentCount: true,
        discountType: true,
        discountValue: true,
        discountAmount: true,
      },
    });

    if (!plan) {
      return null;
    }

    const paidInstallments = await tx.feeInstallment.findFirst({
      where: { studentFeeId: plan.id, status: { not: "PENDING" } },
      select: { id: true },
    });

    if (paidInstallments) {
      return { error: "PLAN_UPDATE_HAS_PAYMENTS" };
    }

    let nextFeeTypeId = plan.feeTypeId;

    if (feeTypeId !== undefined) {
      const feeType = await tx.feeType.findFirst({
        where: { id: Number(feeTypeId) },
        select: { id: true },
      });

      if (!feeType) {
        return { error: "FEETYPE_NOT_FOUND" };
      }

      const duplicate = await tx.studentFee.findFirst({
        where: {
          studentId: plan.studentId,
          feeTypeId: feeType.id,
          batchId: plan.batchId,
          id: { not: plan.id },
        },
        select: { id: true },
      });

      if (duplicate) {
        return { error: "PLAN_EXISTS" };
      }

      nextFeeTypeId = feeType.id;
    }

    const nextGrossCents =
      totalAmount !== undefined
        ? toCents(totalAmount)
        : toCents(plan.totalAmount) + toCents(plan.discountAmount);
    const nextDiscountType = discountType ?? plan.discountType;
    const nextDiscountValue =
      nextDiscountType === "NONE"
        ? 0
        : Number(discountValue ?? plan.discountValue);
    const nextDiscountCents = getDiscountCents(
      nextGrossCents,
      nextDiscountType,
      nextDiscountValue,
    );
    if (nextDiscountCents > nextGrossCents) {
      return { error: "DISCOUNT_EXCEEDS_TOTAL" };
    }
    const nextTotal = fromCents(nextGrossCents - nextDiscountCents);
    const nextCount =
      installmentCount !== undefined
        ? Math.max(1, Number(installmentCount))
        : plan.installmentCount;

    await tx.feeInstallment.deleteMany({ where: { studentFeeId: plan.id } });

    const schedule = installmentsFor(nextTotal, nextCount);

    await tx.studentFee.update({
      where: { id: plan.id },
      data: {
        feeTypeId: nextFeeTypeId,
        totalAmount: nextTotal,
        discountType: nextDiscountType,
        discountValue: nextDiscountValue,
        discountAmount: fromCents(nextDiscountCents),
        installmentCount: nextCount,
      },
    });

    await tx.feeInstallment.createMany({
      data: schedule.map((entry) => ({
        studentFeeId: plan.id,
        amount: entry.amount,
        dueDate: entry.dueDate,
        userId,
      })),
    });

    const updated = await tx.studentFee.findUnique({
      where: { id: plan.id },
      include: planInclude,
    });

    return formatPlan(updated);
  });
};

export const deleteFeePlan = async (userId, id) => {
  return prisma.$transaction(async (tx) => {
    const plan = await tx.studentFee.findFirst({
      where: { id: Number(id) },
      select: { id: true },
    });

    if (!plan) {
      return null;
    }

    const paidInstallments = await tx.feeInstallment.findFirst({
      where: { studentFeeId: plan.id, status: { not: "PENDING" } },
      select: { id: true },
    });

    if (paidInstallments) {
      return { error: "PLAN_HAS_PAYMENTS" };
    }

    await tx.studentFee.delete({ where: { id: plan.id } });

    return true;
  });
};

export const collectFeePayment = async (
  userId,
  { installmentId, amount, date, notes },
) => {
  return prisma.$transaction(async (tx) => {
    const installment = await tx.feeInstallment.findFirst({
      where: { id: Number(installmentId) },
      include: {
        studentFee: {
          include: {
            student: { select: { id: true, name: true, admissionNo: true } },
            feeType: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!installment) {
      return { error: "INSTALLMENT_NOT_FOUND" };
    }

    const amountCents = toCents(installment.amount);
    const paidCents = toCents(installment.paidAmount);
    const remainingCents = amountCents - paidCents;
    if (remainingCents <= 0) {
      return { error: "INSTALLMENT_ALREADY_PAID" };
    }

    const payCents = toCents(amount);
    if (!Number.isFinite(payCents) || payCents <= 0) {
      return { error: "RECEIPT_INVALID_AMOUNT" };
    }
    if (payCents > remainingCents) {
      return { error: "AMOUNT_EXCEEDS_REMAINING" };
    }

    const paidOn = date ? parseKabulDate(date) : new Date();

    const receipt = await tx.receipt.create({
      data: {
        number: `RC-PENDING-${randomUUID()}`,
        amount: fromCents(payCents),
        paidAt: paidOn,
        notes: notes ?? null,
        userId,
      },
    });

    const receiptNumber = `RC-${String(receipt.id).padStart(6, "0")}`;
    const finalReceipt = await tx.receipt.update({
      where: { id: receipt.id },
      data: { number: receiptNumber },
    });

    const newPaidCents = paidCents + payCents;
    const newStatus = installmentStatusForCents(amountCents, newPaidCents);

    const updatedInstallment = await tx.feeInstallment.update({
      where: { id: installment.id },
      data: {
        paidAmount: fromCents(newPaidCents),
        status: newStatus,
        paidAt: paidOn,
        receiptId: receipt.id,
      },
    });

    return {
      installment: formatInstallment(updatedInstallment),
      receipt: {
        id: finalReceipt.id,
        number: finalReceipt.number,
        amount: toNumber(finalReceipt.amount),
        paidAt: finalReceipt.paidAt,
        notes: finalReceipt.notes,
        student: installment.studentFee.student,
        feeType: installment.studentFee.feeType,
        discountAmount: toNumber(installment.studentFee.discountAmount),
        discountType: installment.studentFee.discountType,
      },
    };
  });
};

const installmentStatusForCents = (amountCents, paidCents) => {
  if (paidCents >= amountCents) return "PAID";
  if (paidCents > 0) return "PARTIAL";
  return "PENDING";
};

const receiptInclude = {
  refunds: { select: { amount: true } },
  installments: {
    include: {
      studentFee: {
        include: {
          student: { select: { id: true, admissionNo: true, name: true } },
          feeType: { select: { id: true, name: true } },
        },
      },
    },
  },
};

const formatReceipt = (receipt) => {
  const amountCents = toCents(receipt.amount);
  const refundedCents = sumCents((receipt.refunds ?? []).map((refund) => refund.amount));

  let refundStatus = "NONE";
  if (refundedCents > 0 && refundedCents >= amountCents) {
    refundStatus = "REFUNDED";
  } else if (refundedCents > 0) {
    refundStatus = "PARTIAL";
  }

  return {
    id: receipt.id,
    number: receipt.number,
    amount: fromCents(amountCents),
    refundedAmount: fromCents(refundedCents),
    refundStatus,
    paidAt: receipt.paidAt,
    notes: receipt.notes,
    installmentId: receipt.installments[0]?.id ?? null,
    student: receipt.installments[0]?.studentFee.student ?? null,
    feeType: receipt.installments[0]?.studentFee.feeType ?? null,
    discountAmount: toNumber(
      receipt.installments[0]?.studentFee.discountAmount ?? 0,
    ),
    discountType: receipt.installments[0]?.studentFee.discountType ?? "NONE",
  };
};

export const getStudentInstallments = async (userId, studentId) => {
  const plans = await prisma.studentFee.findMany({
    where: { studentId: Number(studentId) },
    include: {
      feeType: { select: { id: true, name: true } },
      installments: { orderBy: { dueDate: "asc" } },
    },
    orderBy: { createdAt: "desc" },
  });

  return plans.map((plan) => ({
    planId: plan.id,
    feeType: plan.feeType,
    totalAmount: toNumber(plan.totalAmount),
    discountType: plan.discountType,
    discountValue: toNumber(plan.discountValue),
    discountAmount: toNumber(plan.discountAmount),
    installments: plan.installments.map((installment) => ({
      id: installment.id,
      amount: toNumber(installment.amount),
      paidAmount: toNumber(installment.paidAmount),
      remaining: fromCents(toCents(installment.amount) - toCents(installment.paidAmount)),
      dueDate: installment.dueDate,
      status: installment.status,
    })),
  }));
};

export const updateReceipt = async (
  userId,
  id,
  { amount, paidAt, notes, installmentId } = {},
) => {
  return prisma.$transaction(async (tx) => {
    const receipt = await tx.receipt.findFirst({
      where: { id: Number(id) },
      include: { installments: true, refunds: { select: { amount: true } } },
    });

    if (!receipt) {
      return null;
    }

    const current = receipt.installments[0] ?? null;
    const nextAmountCents =
      amount !== undefined ? toCents(amount) : toCents(receipt.amount);
    const receiptRefundCents = sumCents(receipt.refunds.map((refund) => refund.amount));

    if (!Number.isFinite(nextAmountCents) || nextAmountCents <= 0) {
      return { error: "RECEIPT_INVALID_AMOUNT" };
    }
    if (nextAmountCents < receiptRefundCents) {
      return { error: "RECEIPT_BELOW_REFUND" };
    }

    let target = current;
    if (installmentId !== undefined && Number(installmentId) !== current?.id) {
      target = await tx.feeInstallment.findFirst({
        where: { id: Number(installmentId) },
      });
      if (!target) {
        return { error: "INSTALLMENT_NOT_FOUND" };
      }
    }

    if (!target) {
      return { error: "RECEIPT_NOT_LINKED" };
    }

    const sameTarget = Boolean(current) && current.id === target.id;
    const alreadyCountedCents = sameTarget ? toCents(receipt.amount) : 0;
    const capacityCents =
      toCents(target.amount) - toCents(target.paidAmount) + alreadyCountedCents;

    if (nextAmountCents > capacityCents) {
      return { error: "AMOUNT_EXCEEDS_REMAINING" };
    }

    const paidOn = paidAt ? parseKabulDate(paidAt) : receipt.paidAt;

    if (current && !sameTarget) {
      const oldPaidCents = Math.max(
        0,
        toCents(current.paidAmount) - toCents(receipt.amount),
      );
      await tx.feeInstallment.update({
        where: { id: current.id },
        data: {
          paidAmount: fromCents(oldPaidCents),
          status: installmentStatusForCents(toCents(current.amount), oldPaidCents),
          paidAt: oldPaidCents > 0 ? current.paidAt : null,
          receiptId: null,
        },
      });
    }

    const targetPaidCents =
      (sameTarget
        ? toCents(target.paidAmount) - toCents(receipt.amount)
        : toCents(target.paidAmount)) + nextAmountCents;

    await tx.feeInstallment.update({
      where: { id: target.id },
      data: {
        paidAmount: fromCents(targetPaidCents),
        status: installmentStatusForCents(toCents(target.amount), targetPaidCents),
        paidAt: targetPaidCents > 0 ? paidOn : null,
        receiptId: receipt.id,
      },
    });

    const updated = await tx.receipt.update({
      where: { id: receipt.id },
      data: {
        amount: fromCents(nextAmountCents),
        paidAt: paidOn,
        notes: notes !== undefined ? notes || null : undefined,
      },
      include: receiptInclude,
    });

    return formatReceipt(updated);
  });
};

export const getReceipts = async (_userId, pagination = null) => {
  const [receipts, total] = await Promise.all([
    prisma.receipt.findMany({
      where: {},
      include: receiptInclude,
      orderBy: [{ paidAt: "desc" }, { id: "desc" }],
      ...(pagination ? { take: pagination.take, skip: pagination.skip } : {}),
    }),
    pagination ? prisma.receipt.count() : Promise.resolve(0),
  ]);

  const items = receipts.map(formatReceipt);
  return pagination ? paginatedResult(items, total, pagination) : items;
};