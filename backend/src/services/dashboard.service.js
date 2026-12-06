import prisma from "../prisma";
import { fromCents, sumCents, toCents } from "../utils/money";
import { INSTALLMENT_STATUSES } from "../constants/fee";
import { ROLES } from "../constants/roles";
import { classScope, studentScope } from "../utils/scope";
import { kabulDateKey, kabulMonthStart } from "../utils/kabulDate";

const monthWindow = () => {
  const now = new Date();
  return {
    startOfMonth: kabulMonthStart(now),
    endOfMonth: kabulMonthStart(now, 1),
  };
};

const computeOpenDues = async (scope) => {
  const studentWhere = scope.userId
    ? { studentFee: { student: { userId: scope.userId } } }
    : {};

  const openInstallments = await prisma.feeInstallment.findMany({
    where: {
      ...studentWhere,
      status: { in: [INSTALLMENT_STATUSES[0], INSTALLMENT_STATUSES[1]] },
    },
    select: {
      amount: true,
      paidAmount: true,
      studentFee: {
        select: {
          student: { select: { id: true } },
        },
      },
    },
  });

  let outstandingDuesCents = 0;
  const studentsWithDues = new Set();
  for (const installment of openInstallments) {
    const remainingCents = toCents(installment.amount) - toCents(installment.paidAmount);
    if (remainingCents > 0) {
      outstandingDuesCents += remainingCents;
      const studentId = installment.studentFee?.student?.id;
      if (studentId) studentsWithDues.add(studentId);
    }
  }

  return {
    outstandingDues: fromCents(outstandingDuesCents),
    studentsWithDues: studentsWithDues.size,
  };
};

// Compact batch comparison for the dashboard. Lifetime net collections come
// straight from paid instalments (refunds already reduce paidAmount), and only
// batch-tagged expenses count as direct costs.
const computeBatchSnapshot = async () => {
  const [batches, paidInstallments, expenseTotals] = await Promise.all([
    prisma.batch.findMany({
      where: { archivedAt: null },
      select: { id: true, name: true, code: true },
      orderBy: { name: "asc" },
    }),
    prisma.feeInstallment.findMany({
      where: { studentFee: { batchId: { not: null } } },
      select: {
        paidAmount: true,
        studentFee: { select: { batchId: true } },
      },
    }),
    prisma.expense.groupBy({
      by: ["batchId"],
      where: { batchId: { not: null } },
      _sum: { amount: true },
    }),
  ]);

  const collectedByBatch = new Map();
  for (const installment of paidInstallments) {
    const batchId = installment.studentFee.batchId;
    collectedByBatch.set(
      batchId,
      (collectedByBatch.get(batchId) ?? 0) + toCents(installment.paidAmount),
    );
  }

  const expenseByBatch = new Map(
    expenseTotals.map((row) => [row.batchId, toCents(row._sum.amount)]),
  );

  const rows = batches
    .map((batch) => {
      const netCents = collectedByBatch.get(batch.id) ?? 0;
      const costCents = expenseByBatch.get(batch.id) ?? 0;
      return {
        id: batch.id,
        name: batch.name,
        code: batch.code ?? null,
        netCollected: fromCents(netCents),
        directCosts: fromCents(costCents),
        contributionProfit: fromCents(netCents - costCents),
        _netCents: netCents,
      };
    })
    .filter((row) => row._netCents !== 0 || toCents(row.directCosts) !== 0)
    .sort((a, b) => b._netCents - a._netCents)
    .map(({ _netCents, ...row }) => row);

  return rows;
};

// Attendance is counted per student, not per session, so marking both a daily
// and an evening sheet never makes a student look like two people. A student
// who is present in any period that day is PRESENT; otherwise late, excused and
// absent are resolved in that order.
const computeTodayAttendance = async ({
  classWhere = {},
  studentWhere = {},
  classCount,
  studentCount,
} = {}) => {
  const date = kabulDateKey(new Date());
  const sessions = await prisma.attendanceSession.findMany({
    where: {
      attendanceDate: new Date(`${date}T00:00:00.000Z`),
      ...(Object.keys(classWhere).length ? { class: classWhere } : {}),
    },
    select: {
      classId: true,
      entries: { select: { studentId: true, status: true } },
    },
  });

  const statusesByStudent = new Map();
  const markedClasses = new Set();
  for (const session of sessions) {
    markedClasses.add(session.classId);
    for (const entry of session.entries) {
      if (!statusesByStudent.has(entry.studentId)) {
        statusesByStudent.set(entry.studentId, new Set());
      }
      statusesByStudent.get(entry.studentId).add(entry.status);
    }
  }

  const counts = { present: 0, late: 0, absent: 0, excused: 0 };
  for (const statuses of statusesByStudent.values()) {
    if (statuses.has("PRESENT")) counts.present += 1;
    else if (statuses.has("LATE")) counts.late += 1;
    else if (statuses.has("EXCUSED")) counts.excused += 1;
    else if (statuses.has("ABSENT")) counts.absent += 1;
  }

  const marked = statusesByStudent.size;
  const attended = counts.present + counts.late;
  const [resolvedClassCount, resolvedStudentCount] = await Promise.all([
    classCount ?? prisma.class.count({ where: classWhere }),
    studentCount ??
      prisma.student.count({
        where: { status: "ACTIVE", ...studentWhere },
      }),
  ]);

  return {
    date,
    present: counts.present,
    late: counts.late,
    absent: counts.absent,
    excused: counts.excused,
    marked,
    attendanceRate: marked ? Math.round((attended / marked) * 1000) / 10 : 0,
    classesMarked: markedClasses.size,
    classCount: resolvedClassCount,
    studentCount: resolvedStudentCount,
  };
};

const buildSummary = async (scope) => {
  const { startOfMonth, endOfMonth } = monthWindow();

  const [
    monthFee,
    monthRefund,
    monthSalary,
    monthExpense,
    totalFee,
    totalRefund,
    totalSalary,
    totalExpense,
    openDues,
    studentCount,
    classCount,
    feeTypeCount,
    recentReceipts,
  ] = await Promise.all([
    prisma.receipt.aggregate({
      where: { ...scope, paidAt: { gte: startOfMonth, lt: endOfMonth } },
      _sum: { amount: true },
    }),
    prisma.refund.aggregate({
      where: { ...scope, refundedOn: { gte: startOfMonth, lt: endOfMonth } },
      _sum: { amount: true },
    }),
    prisma.salaryPayment.aggregate({
      where: { ...scope, paidOn: { gte: startOfMonth, lt: endOfMonth } },
      _sum: { amount: true },
    }),
    prisma.expense.aggregate({
      where: { ...scope, paidOn: { gte: startOfMonth, lt: endOfMonth } },
      _sum: { amount: true },
    }),
    prisma.receipt.aggregate({ where: scope, _sum: { amount: true } }),
    prisma.refund.aggregate({ where: scope, _sum: { amount: true } }),
    prisma.salaryPayment.aggregate({ where: scope, _sum: { amount: true } }),
    prisma.expense.aggregate({ where: scope, _sum: { amount: true } }),
    computeOpenDues(scope),
    prisma.student.count({ where: scope }),
    prisma.class.count({ where: scope }),
    prisma.feeType.count({ where: scope }),
    prisma.receipt.findMany({
      where: scope,
      orderBy: { paidAt: "desc" },
      take: 5,
      include: {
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
      },
    }),
  ]);

  const monthlyFeeCents = toCents(monthFee._sum.amount);
  const monthlyRefundCents = toCents(monthRefund._sum.amount);
  const monthlySalaryCents = toCents(monthSalary._sum.amount);
  const monthlyExpenseCents = toCents(monthExpense._sum.amount);
  const totalFeeCents = toCents(totalFee._sum.amount);
  const totalRefundCents = toCents(totalRefund._sum.amount);
  const totalSalaryCents = toCents(totalSalary._sum.amount);
  const totalExpenseCents = toCents(totalExpense._sum.amount);
  const [batchSnapshot, todayAttendance] = await Promise.all([
    computeBatchSnapshot(),
    computeTodayAttendance({ classCount, studentCount }),
  ]);

  return {
    monthlyFeeCollected: fromCents(monthlyFeeCents),
    monthlyRefunds: fromCents(monthlyRefundCents),
    monthlySalaries: fromCents(monthlySalaryCents),
    monthlyExpenses: fromCents(monthlyExpenseCents),
    monthlyNet: fromCents(
      monthlyFeeCents - monthlyRefundCents - monthlySalaryCents - monthlyExpenseCents,
    ),
    feeCollected: fromCents(totalFeeCents),
    refunded: fromCents(totalRefundCents),
    salariesPaid: fromCents(totalSalaryCents),
    expenses: fromCents(totalExpenseCents),
    outstandingDues: openDues.outstandingDues,
    studentsWithDues: openDues.studentsWithDues,
    studentCount,
    classCount,
    feeTypeCount,
    batchSnapshot,
    todayAttendance,
    recentReceipts: recentReceipts.map((receipt) => {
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
        student: receipt.installments[0]?.studentFee.student ?? null,
        feeType: receipt.installments[0]?.studentFee.feeType ?? null,
      };
    }),
    period: {
      from: startOfMonth,
      to: endOfMonth,
    },
  };
};

export const getDashboardSummary = async () => {
  return buildSummary({});
};

export const getAdminDashboardSummary = async () => {
  const [summary, totalUsers] = await Promise.all([
    buildSummary({}),
    prisma.user.count(),
  ]);

  return {
    ...summary,
    totalUsers,
  };
};

export const getTeacherDashboard = async (userId) => {
  const scope = classScope(ROLES.TEACHER, userId);
  const [classCount, studentCount, materialCount, classes] = await Promise.all([
    prisma.class.count({ where: scope }),
    prisma.student.count({ where: studentScope(ROLES.TEACHER, userId) }),
    prisma.courseMaterial.count({ where: { class: scope } }),
    prisma.class.findMany({
      where: scope,
      include: {
        _count: { select: { students: true } },
        teacher: { select: { id: true, name: true, email: true } },
        materials: {
          select: { id: true, title: true, createdAt: true },
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: { name: "asc" },
    }),
  ]);

  const todayAttendance = await computeTodayAttendance({
    classWhere: scope,
    studentWhere: studentScope(ROLES.TEACHER, userId),
    classCount,
    studentCount,
  });

  return {
    classCount,
    studentCount,
    materialCount,
    todayAttendance,
    classes: classes.map((classRecord) => ({
      id: classRecord.id,
      name: classRecord.name,
      section: classRecord.section,
      teacher: classRecord.teacher
        ? {
            id: classRecord.teacher.id,
            name: classRecord.teacher.name,
            email: classRecord.teacher.email,
          }
        : null,
      studentCount: classRecord._count.students,
      materials: classRecord.materials.map((material) => ({
        id: material.id,
        title: material.title,
        createdAt: material.createdAt,
      })),
    })),
  };
};
