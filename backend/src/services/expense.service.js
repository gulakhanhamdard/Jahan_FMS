import prisma from "../prisma";
import { toNumber } from "../utils/money";
import { buildKabulDateRange, parseKabulDate } from "../utils/kabulDate";
import { paginatedResult } from "../utils/pagination";

const formatExpense = (expense) => ({
  id: expense.id,
  description: expense.description,
  amount: toNumber(expense.amount),
  paidOn: expense.paidOn,
  createdAt: expense.createdAt,
});

export const getExpenses = async (_userId, filters = {}, pagination = null) => {
  const { from, to } = filters;

  const where = from || to ? { paidOn: buildKabulDateRange(from, to) } : {};

  const [expenses, total] = await Promise.all([
    prisma.expense.findMany({
      where,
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
  });

  return expense ? formatExpense(expense) : null;
};

export const createExpense = async (userId, expenseData) => {
  const expense = await prisma.expense.create({
    data: {
      description: String(expenseData.description).trim(),
      amount: Number(expenseData.amount),
      paidOn: expenseData.paidOn ? parseKabulDate(expenseData.paidOn) : new Date(),
      userId,
    },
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

  const expense = await prisma.expense.update({
    where: { id: Number(id) },
    data: {
      description:
        expenseData.description
          ? String(expenseData.description).trim()
          : undefined,
      amount: expenseData.amount !== undefined ? Number(expenseData.amount) : undefined,
      paidOn: expenseData.paidOn ? parseKabulDate(expenseData.paidOn) : undefined,
    },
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