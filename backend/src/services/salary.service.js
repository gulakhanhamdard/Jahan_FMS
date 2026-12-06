import prisma from "../prisma";
import { parseKabulDate } from "../utils/kabulDate";
import { toNumber } from "../utils/money";
import { PERIOD_MONTH_PATTERN } from "../constants/staff";

const staffSelection = { id: true, staffNo: true, name: true, designation: true };

const formatSalaryRate = (rate) => ({
  id: rate.id,
  staff: rate.staff,
  amount: toNumber(rate.amount),
  effectiveFrom: rate.effectiveFrom,
  createdAt: rate.createdAt,
});

export const getSalaryRates = async () => {
  const rates = await prisma.staffSalary.findMany({
    include: { staff: { select: staffSelection } },
    orderBy: [{ effectiveFrom: "desc" }, { id: "desc" }],
  });
  return rates.map(formatSalaryRate);
};

export const createSalaryRate = async (userId, { staffId, amount, effectiveFrom }) => {
  const staff = await prisma.staff.findFirst({
    where: { id: Number(staffId), deletedAt: null },
    select: { id: true },
  });
  if (!staff) {
    return { error: "STAFF_NOT_FOUND" };
  }

  const rate = await prisma.staffSalary.create({
    data: {
      staffId: staff.id,
      amount: Number(amount),
      effectiveFrom: new Date(`${effectiveFrom}T00:00:00.000Z`),
      userId,
    },
    include: { staff: { select: staffSelection } },
  });
  return formatSalaryRate(rate);
};

export const updateSalaryRate = async (id, { amount, effectiveFrom }) => {
  const existing = await prisma.staffSalary.findUnique({
    where: { id: Number(id) },
    select: { id: true },
  });
  if (!existing) {
    return null;
  }

  const rate = await prisma.staffSalary.update({
    where: { id: existing.id },
    data: {
      amount: amount !== undefined ? Number(amount) : undefined,
      effectiveFrom: effectiveFrom
        ? new Date(`${effectiveFrom}T00:00:00.000Z`)
        : undefined,
    },
    include: { staff: { select: staffSelection } },
  });
  return formatSalaryRate(rate);
};

export const deleteSalaryRate = async (id) => {
  const existing = await prisma.staffSalary.findUnique({
    where: { id: Number(id) },
    select: { id: true },
  });
  if (!existing) {
    return null;
  }
  await prisma.staffSalary.delete({ where: { id: existing.id } });
  return true;
};

export const getPayrollSummary = async (periodMonth) => {
  if (typeof periodMonth !== "string" || !PERIOD_MONTH_PATTERN.test(periodMonth)) {
    return { error: "INVALID_INPUT" };
  }

  const periodStart = new Date(`${periodMonth}-01T00:00:00.000Z`);
  const [staffList, payments] = await Promise.all([
    prisma.staff.findMany({
      where: { deletedAt: null },
      include: {
        salaryRates: {
          where: { effectiveFrom: { lte: periodStart } },
          orderBy: [{ effectiveFrom: "desc" }, { id: "desc" }],
          take: 1,
        },
      },
      orderBy: { name: "asc" },
    }),
    prisma.salaryPayment.findMany({
      where: { periodMonth },
      select: { id: true, staffId: true, amount: true, paidOn: true },
    }),
  ]);

  const paidByStaffId = new Map(payments.map((payment) => [payment.staffId, payment]));
  const staff = staffList.map((staff) => {
    const rate = staff.salaryRates[0] ?? null;
    const dueAmount = rate ? Number(rate.amount) : 0;
    const payment = paidByStaffId.get(staff.id) ?? null;
    const paid = Boolean(payment);
    const amount = payment ? Number(payment.amount) : dueAmount;

    return {
      staffId: staff.id,
      staffNo: staff.staffNo,
      name: staff.name,
      designation: staff.designation,
      email: staff.email,
      rateAmount: dueAmount,
      effectiveFrom: rate?.effectiveFrom ?? null,
      paymentId: payment?.id ?? null,
      amount,
      paidOn: payment?.paidOn ?? null,
      status: paid ? "PAID" : rate ? "DUE" : "UNRATED",
    };
  });

  const dueRows = staff.filter((row) => row.status === "DUE");
  const paidRows = staff.filter((row) => row.status === "PAID");
  const totalDue = dueRows.reduce((sum, row) => sum + row.rateAmount, 0);
  const totalPaid = paidRows.reduce((sum, row) => sum + row.amount, 0);
  const outstanding = Math.max(0, totalDue - totalPaid);
  const totals = {
    due: dueRows.length,
    paid: paidRows.length,
    outstanding,
    totalDue,
    totalPaid,
  };

  return {
    periodMonth,
    activeStaff: staffList.length,
    withRate: staff.filter((row) => row.rateAmount > 0).length,
    ...totals,
    totals,
    staff,
  };
};

export const generatePayrollRun = async (userId, periodMonth) => {
  const summary = await getPayrollSummary(periodMonth);
  if (summary.error) {
    return summary;
  }

  const generated = [];
  for (const row of summary.staff) {
    if (row.status !== "DUE") {
      continue;
    }
    const payment = await createSalaryPayment(userId, {
      staffId: row.staffId,
      periodMonth,
      amount: row.rateAmount,
    });
    if (payment.error) {
      return payment;
    }
    generated.push(payment);
  }

  return { periodMonth, generated };
};

export const getSalaryPayments = async (filters = {}) => {
  const where = {};
  if (filters.staffId && !Number.isNaN(Number(filters.staffId))) {
    where.staffId = Number(filters.staffId);
  }

  const payments = await prisma.salaryPayment.findMany({
    where,
    include: { staff: { select: staffSelection } },
    orderBy: [{ paidOn: "desc" }, { id: "desc" }],
  });

  return payments.map((payment) => ({
    id: payment.id,
    staff: payment.staff,
    amount: toNumber(payment.amount),
    periodMonth: payment.periodMonth,
    paidOn: payment.paidOn,
    notes: payment.notes,
    createdAt: payment.createdAt,
  }));
};

export const createSalaryPayment = async (
  userId,
  { staffId, periodMonth, amount, paidOn, notes },
) =>
  prisma.$transaction(async (tx) => {
    const staff = await tx.staff.findFirst({
      where: { id: Number(staffId), deletedAt: null },
      select: { id: true, name: true, staffNo: true },
    });
    if (!staff) {
      return { error: "STAFF_NOT_FOUND" };
    }

    const existing = await tx.salaryPayment.findFirst({
      where: { staffId: staff.id, periodMonth },
      select: { id: true },
    });
    if (existing) {
      return { error: "ALREADY_PAID" };
    }

    let payAmount = amount === undefined ? undefined : Number(amount);
    if (payAmount === undefined) {
      const periodStart = new Date(`${periodMonth}-01T00:00:00.000Z`);
      const rate = await tx.staffSalary.findFirst({
        where: { staffId: staff.id, effectiveFrom: { lte: periodStart } },
        orderBy: [{ effectiveFrom: "desc" }, { id: "desc" }],
        select: { amount: true },
      });
      if (!rate) {
        return { error: "SALARY_RATE_NOT_FOUND" };
      }
      payAmount = Number(rate.amount);
    }

    const payment = await tx.salaryPayment.create({
      data: {
        staffId: staff.id,
        amount: payAmount,
        periodMonth,
        paidOn: paidOn ? parseKabulDate(paidOn) : new Date(),
        notes: notes ?? null,
        userId,
      },
      include: { staff: { select: staffSelection } },
    });

    return {
      id: payment.id,
      staff: payment.staff,
      amount: toNumber(payment.amount),
      periodMonth: payment.periodMonth,
      paidOn: payment.paidOn,
      notes: payment.notes,
    };
  });

export const updateSalaryPayment = async (id, { periodMonth, amount, paidOn }) =>
  prisma.$transaction(async (tx) => {
    const payment = await tx.salaryPayment.findUnique({
      where: { id: Number(id) },
      select: { id: true, staffId: true },
    });
    if (!payment) {
      return null;
    }

    if (periodMonth !== undefined) {
      const clash = await tx.salaryPayment.findFirst({
        where: { staffId: payment.staffId, periodMonth, id: { not: payment.id } },
        select: { id: true },
      });
      if (clash) {
        return { error: "ALREADY_PAID" };
      }
    }

    const updated = await tx.salaryPayment.update({
      where: { id: payment.id },
      data: {
        periodMonth,
        amount: amount !== undefined ? Number(amount) : undefined,
        paidOn: paidOn ? parseKabulDate(paidOn) : undefined,
      },
      include: { staff: { select: staffSelection } },
    });

    return {
      id: updated.id,
      staff: updated.staff,
      amount: toNumber(updated.amount),
      periodMonth: updated.periodMonth,
      paidOn: updated.paidOn,
      notes: updated.notes,
    };
  });

export const deleteSalaryPayment = async (id) => {
  const payment = await prisma.salaryPayment.findUnique({
    where: { id: Number(id) },
    select: { id: true },
  });
  if (!payment) {
    return null;
  }
  await prisma.salaryPayment.delete({ where: { id: payment.id } });
  return true;
};
