import prisma from "../prisma";
import { fromCents, sumCents, toCents } from "../utils/money";
import { INSTALLMENT_STATUSES } from "../constants/fee";
import { buildKabulDateRange, kabulDateKey } from "../utils/kabulDate";

const monthKey = (date) => kabulDateKey(date).slice(0, 7);

export const getReportSummary = async (userId, { from, to } = {}) => {
  const dateWhere = buildKabulDateRange(from, to);

  const [receipts, refunds, salaryPayments, expenses] = await Promise.all([
    prisma.receipt.findMany({
      where: { paidAt: dateWhere },
      select: { amount: true, paidAt: true },
    }),
    prisma.refund.findMany({
      where: { refundedOn: dateWhere },
      select: { amount: true, refundedOn: true },
    }),
    prisma.salaryPayment.findMany({
      where: { paidOn: dateWhere },
      select: { amount: true, paidOn: true },
    }),
    prisma.expense.findMany({
      where: { paidOn: dateWhere },
      select: { amount: true, paidOn: true },
    }),
  ]);

  const incomeCents = sumCents(receipts.map((row) => row.amount));
  const refundCents = sumCents(refunds.map((row) => row.amount));
  const salaryCents = sumCents(salaryPayments.map((row) => row.amount));
  const expenseCents = sumCents(expenses.map((row) => row.amount));
  const totalExpenseCents = refundCents + salaryCents + expenseCents;

  const byMonth = new Map();
  const addRow = (month, income, expense) => {
    const entry = byMonth.get(month) ?? { month, income: 0, expense: 0 };
    entry.income += income;
    entry.expense += expense;
    byMonth.set(month, entry);
  };

  for (const receipt of receipts) {
    addRow(monthKey(receipt.paidAt), toCents(receipt.amount), 0);
  }
  for (const refund of refunds) {
    addRow(monthKey(refund.refundedOn), 0, toCents(refund.amount));
  }
  for (const payment of salaryPayments) {
    addRow(monthKey(payment.paidOn), 0, toCents(payment.amount));
  }
  for (const expense of expenses) {
    addRow(monthKey(expense.paidOn), 0, toCents(expense.amount));
  }

  const totalIncome = fromCents(incomeCents);
  const totalRefunds = fromCents(refundCents);
  const totalSalaries = fromCents(salaryCents);
  const totalExpenses = fromCents(expenseCents);
  const totalExpense = fromCents(totalExpenseCents);

  return {
    period: {
      from: from ?? null,
      to: to ?? null,
    },
    totals: {
      totalIncome,
      totalRefunds,
      totalSalaries,
      totalExpenses,
      totalExpense,
      net: fromCents(incomeCents - totalExpenseCents),
      feeCount: receipts.length,
    },
    byMonth: [...byMonth.values()]
      .map((entry) => ({
        month: entry.month,
        income: fromCents(entry.income),
        expense: fromCents(entry.expense),
      }))
      .sort((a, b) => (a.month < b.month ? -1 : 1)),
  };
};

export const getInstituteReport = async (userId, { from, to } = {}) => {
  const paidWhere = {};
  const refundedWhere = {};
  const salaryWhere = {};
  const expenseWhere = {};

  if (from || to) {
    const range = buildKabulDateRange(from, to);
    paidWhere.paidAt = range;
    refundedWhere.refundedOn = range;
    salaryWhere.paidOn = range;
    expenseWhere.paidOn = range;
  }

  const [feeAgg, feeCount, refundAgg, refundCount, salaryAgg, salaryCount, expenseAgg, expenseCount, openInstallments] =
    await Promise.all([
      prisma.receipt.aggregate({
        where: paidWhere,
        _sum: { amount: true },
      }),
      prisma.receipt.count({ where: paidWhere }),
      prisma.refund.aggregate({
        where: refundedWhere,
        _sum: { amount: true },
      }),
      prisma.refund.count({ where: refundedWhere }),
      prisma.salaryPayment.aggregate({
        where: salaryWhere,
        _sum: { amount: true },
      }),
      prisma.salaryPayment.count({ where: salaryWhere }),
      prisma.expense.aggregate({
        where: expenseWhere,
        _sum: { amount: true },
      }),
      prisma.expense.count({ where: expenseWhere }),
      prisma.feeInstallment.findMany({
        where: {
          status: {
            in: [INSTALLMENT_STATUSES[0], INSTALLMENT_STATUSES[1]],
          },
        },
        select: {
          amount: true,
          paidAmount: true,
          studentFee: {
            select: {
              student: {
                select: { id: true, name: true, admissionNo: true },
              },
            },
          },
        },
      }),
    ]);

  let outstandingDuesCents = 0;
  const studentsWithDues = new Set();
  for (const installment of openInstallments) {
    const remainingCents = toCents(installment.amount) - toCents(installment.paidAmount);
    if (remainingCents > 0) {
      outstandingDuesCents += remainingCents;
      studentsWithDues.add(installment.studentFee.student.id);
    }
  }

  const feeCollectedCents = toCents(feeAgg._sum.amount);
  const refundedCents = toCents(refundAgg._sum.amount);
  const salariesPaidCents = toCents(salaryAgg._sum.amount);
  const expensesCents = toCents(expenseAgg._sum.amount);

  return {
    period: {
      from: from ?? null,
      to: to ?? null,
    },
    totals: {
      feeCollected: fromCents(feeCollectedCents),
      feeCount: feeCount,
      refunded: fromCents(refundedCents),
      refundCount: refundCount,
      netCollected: fromCents(feeCollectedCents - refundedCents),
      salariesPaid: fromCents(salariesPaidCents),
      salaryCount: salaryCount,
      expenses: fromCents(expensesCents),
      expenseCount: expenseCount,
      outstandingDues: fromCents(outstandingDuesCents),
      studentsWithDues: studentsWithDues.size,
      netResult: fromCents(
        feeCollectedCents - refundedCents - salariesPaidCents - expensesCents,
      ),
    },
  };
};
