import prisma from "../prisma";
import { fromCents, sumCents, toCents } from "../utils/money";
import { INSTALLMENT_STATUSES } from "../constants/fee";
import { ATTENDED_STATUSES } from "../constants/attendance";
import { buildKabulDateRange, kabulDateKey } from "../utils/kabulDate";

const monthKey = (date) => kabulDateKey(date).slice(0, 7);

const rate = (part, whole) => (whole > 0 ? Number(((part / whole) * 100).toFixed(1)) : 0);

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

// Batch MIS compares intakes. Collections are traced from receipts to the fee
// plan (and therefore the intake) they paid, and refunds follow their
// allocations back to the same plan. Only expenses tagged to a batch count as
// direct costs; salaries and untagged expenses stay institute overhead.
export const getBatchReport = async (userId, { from, to } = {}) => {
  const hasRange = Boolean(from || to);
  const paidRange = hasRange ? buildKabulDateRange(from, to) : undefined;
  const expenseRange = hasRange ? buildKabulDateRange(from, to) : undefined;
  const createdRange = hasRange ? buildKabulDateRange(from, to) : undefined;
  const attendanceRange = hasRange ? buildKabulDateRange(from, to) : undefined;

  const [batches, studentCounts, classCounts, feeTotals, expenseTotals, receipts, refunds, attendanceSessions] =
    await Promise.all([
      prisma.batch.findMany({
        select: {
          id: true,
          name: true,
          code: true,
          startDate: true,
          endDate: true,
          archivedAt: true,
        },
        orderBy: { name: "asc" },
      }),
      prisma.student.groupBy({
        by: ["batchId"],
        where: { batchId: { not: null } },
        _count: { _all: true },
      }),
      prisma.class.groupBy({
        by: ["batchId"],
        where: { batchId: { not: null } },
        _count: { _all: true },
      }),
      prisma.studentFee.groupBy({
        by: ["batchId"],
        where: {
          batchId: { not: null },
          ...(createdRange ? { createdAt: createdRange } : {}),
        },
        _sum: { totalAmount: true },
      }),
      prisma.expense.groupBy({
        by: ["batchId"],
        where: {
          batchId: { not: null },
          ...(expenseRange ? { paidOn: expenseRange } : {}),
        },
        _sum: { amount: true },
      }),
      prisma.receipt.findMany({
        where: paidRange ? { paidAt: paidRange } : {},
        select: {
          amount: true,
          installments: {
            select: {
              amount: true,
              studentFee: { select: { batchId: true } },
            },
          },
        },
      }),
      prisma.refund.findMany({
        where: hasRange ? { refundedOn: buildKabulDateRange(from, to) } : {},
        select: {
          amount: true,
          student: { select: { batchId: true } },
          allocations: {
            select: {
              amount: true,
              installment: {
                select: { studentFee: { select: { batchId: true } } },
              },
            },
          },
        },
      }),
      prisma.attendanceSession.findMany({
        where: {
          class: { batchId: { not: null } },
          ...(attendanceRange ? { attendanceDate: attendanceRange } : {}),
        },
        select: {
          classId: true,
          entries: { select: { status: true } },
        },
      }),
    ]);

  const classBatch = new Map(
    (
      await prisma.class.findMany({
        where: { batchId: { not: null } },
        select: { id: true, batchId: true },
      })
    ).map((row) => [row.id, row.batchId]),
  );

  const collectedByBatch = new Map();
  const refundedByBatch = new Map();
  const addCents = (map, batchId, cents) => {
    if (batchId === null || batchId === undefined) return;
    map.set(batchId, (map.get(batchId) ?? 0) + cents);
  };

  for (const receipt of receipts) {
    const amountCents = toCents(receipt.amount);
    const weights = new Map();
    let totalWeight = 0;

    for (const installment of receipt.installments) {
      const batchId = installment.studentFee?.batchId ?? null;
      if (batchId === null) continue;
      const weight = toCents(installment.amount);
      if (weight <= 0) continue;
      weights.set(batchId, (weights.get(batchId) ?? 0) + weight);
      totalWeight += weight;
    }

    if (totalWeight === 0) continue;

    for (const [batchId, weight] of weights) {
      addCents(collectedByBatch, batchId, Math.round((amountCents * weight) / totalWeight));
    }
  }

  for (const refund of refunds) {
    const amountCents = toCents(refund.amount);
    let allocatedCents = 0;

    for (const allocation of refund.allocations) {
      const batchId = allocation.installment?.studentFee?.batchId ?? null;
      if (batchId === null) continue;
      const cents = toCents(allocation.amount);
      addCents(refundedByBatch, batchId, cents);
      allocatedCents += cents;
    }

    // Refunds recorded before allocations existed (or with a rounding gap)
    // fall back to the student's current intake.
    if (allocatedCents < amountCents) {
      addCents(
        refundedByBatch,
        refund.student?.batchId ?? null,
        amountCents - allocatedCents,
      );
    }
  }

  const attendanceByBatch = new Map();
  for (const session of attendanceSessions) {
    const batchId = classBatch.get(session.classId);
    if (batchId === null || batchId === undefined) continue;

    const entry = attendanceByBatch.get(batchId) ?? {
      sessions: 0,
      entries: 0,
      present: 0,
    };
    entry.sessions += 1;
    entry.entries += session.entries.length;
    entry.present += session.entries.filter((item) => ATTENDED_STATUSES.has(item.status)).length;
    attendanceByBatch.set(batchId, entry);
  }

  const studentCountByBatch = new Map(studentCounts.map((row) => [row.batchId, row._count._all]));
  const classCountByBatch = new Map(classCounts.map((row) => [row.batchId, row._count._all]));
  const billedByBatch = new Map(
    feeTotals.map((row) => [row.batchId, toCents(row._sum.totalAmount)]),
  );
  const expenseByBatch = new Map(
    expenseTotals.map((row) => [row.batchId, toCents(row._sum.amount)]),
  );

  const rows = batches.map((batch) => {
    const billedCents = billedByBatch.get(batch.id) ?? 0;
    const collectedCents = collectedByBatch.get(batch.id) ?? 0;
    const refundedCents = refundedByBatch.get(batch.id) ?? 0;
    const directCostCents = expenseByBatch.get(batch.id) ?? 0;
    const netCollectedCents = collectedCents - refundedCents;
    const attendance = attendanceByBatch.get(batch.id) ?? { sessions: 0, entries: 0, present: 0 };
    const studentCount = studentCountByBatch.get(batch.id) ?? 0;

    return {
      id: batch.id,
      name: batch.name,
      code: batch.code ?? null,
      startDate: batch.startDate,
      endDate: batch.endDate,
      archived: Boolean(batch.archivedAt),
      students: studentCount,
      classes: classCountByBatch.get(batch.id) ?? 0,
      billed: fromCents(billedCents),
      collected: fromCents(collectedCents),
      refunded: fromCents(refundedCents),
      netCollected: fromCents(netCollectedCents),
      directCosts: fromCents(directCostCents),
      contributionProfit: fromCents(netCollectedCents - directCostCents),
      collectionRate: rate(netCollectedCents, billedCents),
      revenuePerStudent: fromCents(studentCount > 0 ? Math.round(netCollectedCents / studentCount) : 0),
      attendanceSessions: attendance.sessions,
      attendanceEntries: attendance.entries,
      presentEntries: attendance.present,
      attendanceRate: rate(attendance.present, attendance.entries),
    };
  });

  const totals = rows.reduce(
    (acc, row) => ({
      students: acc.students + row.students,
      classes: acc.classes + row.classes,
      billedCents: acc.billedCents + toCents(row.billed),
      collectedCents: acc.collectedCents + toCents(row.collected),
      refundedCents: acc.refundedCents + toCents(row.refunded),
      directCostCents: acc.directCostCents + toCents(row.directCosts),
      attendanceSessions: acc.attendanceSessions + row.attendanceSessions,
      attendanceEntries: acc.attendanceEntries + row.attendanceEntries,
      presentEntries: acc.presentEntries + row.presentEntries,
    }),
    {
      students: 0,
      classes: 0,
      billedCents: 0,
      collectedCents: 0,
      refundedCents: 0,
      directCostCents: 0,
      attendanceSessions: 0,
      attendanceEntries: 0,
      presentEntries: 0,
    },
  );

  const totalNetCents = totals.collectedCents - totals.refundedCents;
  const withShare = rows.map((row) => ({
    ...row,
    shareOfNetCollected: rate(toCents(row.netCollected), totalNetCents),
  }));

  return {
    period: {
      from: from ?? null,
      to: to ?? null,
    },
    totals: {
      students: totals.students,
      classes: totals.classes,
      billed: fromCents(totals.billedCents),
      collected: fromCents(totals.collectedCents),
      refunded: fromCents(totals.refundedCents),
      netCollected: fromCents(totalNetCents),
      directCosts: fromCents(totals.directCostCents),
      contributionProfit: fromCents(totalNetCents - totals.directCostCents),
      collectionRate: rate(totalNetCents, totals.billedCents),
      revenuePerStudent: fromCents(
        totals.students > 0 ? Math.round(totalNetCents / totals.students) : 0,
      ),
      attendanceSessions: totals.attendanceSessions,
      attendanceEntries: totals.attendanceEntries,
      presentEntries: totals.presentEntries,
      attendanceRate: rate(totals.presentEntries, totals.attendanceEntries),
    },
    batches: withShare,
  };
};
