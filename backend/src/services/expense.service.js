import prisma from "../prisma";
import { toNumber } from "../utils/money";
import { buildKabulDateRange, parseKabulDate } from "../utils/kabulDate";
import { paginatedResult } from "../utils/pagination";
import { formatBatchRef } from "./class.service";

const expenseInclude = {
  batch: true,
};

const formatExpense = (expense) => ({
  id: expense.id,
  description: expense.description,
  amount: toNumber(expense.amount),
  paidOn: expense.paidOn,
  batchId: expense.batchId ?? null,
  batch: formatBatchRef(expense.batch),
  createdAt: expense.createdAt,
});

const resolveBatchId = async (value) => {
  if (value === undefined) return { provided: false };
  if (value === null || value === "") return { provided: true, value: null };
  const batch = await prisma.batch.findUnique({
    where: { id: Number(value) },
    select: { id: true, archivedAt: true },
  });
  if (!batch) return { error: "BATCH_NOT_FOUND" };
  if (batch.archivedAt) return { error: "BATCH_ARCHIVED" };
  return { provided: true, value: batch.id };
};

export const getExpenses = async (_userId, filters = {}, pagination = null) => {
  const { from, to, batchId } = filters;

  const where = {};

  if (from || to) {
    where.paidOn = buildKabulDateRange(from, to);
  }

  if (batchId && !Number.isNaN(Number(batchId))) {
    where.batchId = Number(batchId);
  }

  const [expenses, total] = await Promise.all([
    prisma.expense.findMany({
      where,
      include: expenseInclude,
      orderBy: { paidOn: "desc" },
      ...(pagination ? { take: pagination.take, skip: pagination.skip } : {}),
    }),
    pagination ? prisma.expense.count({ where }) : Promise.resolve(0),
  ]);

  const items = expenses.map(formatExpense);
  return pagination ? paginatedResult(items, total, pagination) : items;
};

export const getExpenseById = async (userId, id) => {
  const expense = await prisma.expense.findFirst({
    where: { id: Number(id) },
    include: expenseInclude,
  });

  return expense ? formatExpense(expense) : null;
};

export const createExpense = async (userId, expenseData) => {
  const batch = await resolveBatchId(expenseData.batchId);
  if (batch.error) {
    return { error: batch.error };
  }

  const expense = await prisma.expense.create({
    data: {
      description: String(expenseData.description).trim(),
      amount: Number(expenseData.amount),
      paidOn: expenseData.paidOn ? parseKabulDate(expenseData.paidOn) : new Date(),
      batchId: batch.provided ? batch.value : null,
      userId,
    },
    include: expenseInclude,
  });

  return formatExpense(expense);
};

export const updateExpense = async (userId, id, expenseData) => {
  const existing = await prisma.expense.findFirst({
    where: { id: Number(id) },
    select: { id: true },
  });

  if (!existing) {
    return null;
  }

  const batch = await resolveBatchId(expenseData.batchId);
  if (batch.error) {
    return { error: batch.error };
  }

  const expense = await prisma.expense.update({
    where: { id: Number(id) },
    data: {
      description:
        expenseData.description
          ? String(expenseData.description).trim()
          : undefined,
      amount: expenseData.amount !== undefined ? Number(expenseData.amount) : undefined,
      paidOn: expenseData.paidOn ? parseKabulDate(expenseData.paidOn) : undefined,
      batchId: batch.provided ? batch.value : undefined,
    },
    include: expenseInclude,
  });

  return formatExpense(expense);
};

export const deleteExpense = async (userId, id) => {
  const existing = await prisma.expense.findFirst({
    where: { id: Number(id) },
    select: { id: true },
  });

  if (!existing) {
    return null;
  }

  await prisma.expense.delete({ where: { id: Number(id) } });

  return true;
};
