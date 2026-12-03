import prisma from "../prisma";
import { classScope, studentScope } from "../utils/scope";
import { kabulDateKey } from "../utils/kabulDate";
import {
  ATTENDANCE_STATUS_VALUES,
  DEFAULT_ATTENDANCE_PERIOD,
} from "../constants/attendance";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const todayKey = () => kabulDateKey(new Date());

const parseDate = (value) => {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
    ? date
    : null;
};

const dateKey = (value) => new Date(value).toISOString().slice(0, 10);

const startOfMonth = (key) => `${key.slice(0, 7)}-01`;

const dateRange = (from, to) => {
  const range = {};
  if (from) range.gte = parseDate(from);
  if (to) {
    const next = parseDate(to);
    if (next) {
      next.setUTCDate(next.getUTCDate() + 1);
      range.lt = next;
    }
  }
  return Object.keys(range).length ? range : undefined;
};

const periodFor = (value) =>
  typeof value === "string" && value.trim()
    ? value.trim().toUpperCase().slice(0, 20)
    : DEFAULT_ATTENDANCE_PERIOD;

const countsFor = (statuses) => {
  const counts = { present: 0, absent: 0, late: 0, excused: 0, total: 0 };
  for (const status of statuses) {
    if (status === "PRESENT") counts.present += 1;
    else if (status === "ABSENT") counts.absent += 1;
    else if (status === "LATE") counts.late += 1;
    else if (status === "EXCUSED") counts.excused += 1;
    else continue;
    counts.total += 1;
  }
  return counts;
};

const withPercentage = (counts) => {
  const attended = counts.present + counts.late;
  return {
    ...counts,
    attended,
    percentage: counts.total ? Math.round((attended / counts.total) * 1000) / 10 : 0,
  };
};

const formatClass = (classRecord) => ({
  id: classRecord.id,
  name: classRecord.name,
  section: classRecord.section,
});

const formatMarkedBy = (user) =>
  user ? { id: user.id, name: user.name } : null;

const formatSession = (session) => ({
  id: session.id,
  classId: session.classId,
  date: dateKey(session.attendanceDate),
  period: session.period,
  notes: session.notes,
  markedBy: formatMarkedBy(session.markedBy),
  createdAt: session.createdAt,
  updatedAt: session.updatedAt,
  summary: withPercentage(countsFor((session.entries ?? []).map((entry) => entry.status))),
});

const findClass = async (userId, role, classId) =>
  prisma.class.findFirst({
    where: { ...classScope(role, userId), id: Number(classId) },
    select: { id: true, name: true, section: true },
  });

const fetchSession = async (classId, attendanceDate, period) =>
  prisma.attendanceSession.findUnique({
    where: {
      classId_attendanceDate_period: {
        classId: Number(classId),
        attendanceDate,
        period,
      },
    },
    include: {
      markedBy: { select: { id: true, name: true } },
      entries: {
        include: {
          student: {
            select: {
              id: true,
              admissionNo: true,
              name: true,
              status: true,
            },
          },
        },
      },
    },
  });

const sheetResponse = (
  classRecord,
  session,
  fallbackStudents = [],
  requestedDate = null,
  requestedPeriod = DEFAULT_ATTENDANCE_PERIOD,
) => {
  const rows = (session
    ? session.entries.map((entry) => ({
        id: entry.student.id,
        admissionNo: entry.student.admissionNo,
        name: entry.student.name,
        studentStatus: entry.student.status,
        status: entry.status,
        note: entry.note ?? "",
      }))
    : fallbackStudents.map((student) => ({
        id: student.id,
        admissionNo: student.admissionNo,
        name: student.name,
        studentStatus: student.status,
        status: "PRESENT",
        note: "",
      }))
  ).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));

  return {
    class: formatClass(classRecord),
    date: session ? dateKey(session.attendanceDate) : requestedDate,
    period: session?.period ?? requestedPeriod,
    notes: session?.notes ?? "",
    session: session ? formatSession(session) : null,
    students: rows,
    summary: withPercentage(countsFor(rows.map((row) => row.status))),
  };
};

export const getAttendanceSheet = async (userId, role, { classId, date, period }) => {
  const classRecord = await findClass(userId, role, classId);
  if (!classRecord) return null;

  const attendanceDate = parseDate(date);
  if (!attendanceDate) return { error: "ATTENDANCE_INVALID_DATE" };

  const normalizedPeriod = periodFor(period);
  const session = await fetchSession(classRecord.id, attendanceDate, normalizedPeriod);
  const students = session
    ? []
    : await prisma.student.findMany({
        where: { classId: classRecord.id, status: "ACTIVE" },
        select: { id: true, admissionNo: true, name: true, status: true },
      });

  return sheetResponse(
    classRecord,
    session,
    students,
    dateKey(attendanceDate),
    normalizedPeriod,
  );
};

export const saveAttendanceSheet = async (userId, role, data) => {
  const classRecord = await findClass(userId, role, data.classId);
  if (!classRecord) return { error: "ATTENDANCE_CLASS_NOT_FOUND" };

  const attendanceDate = parseDate(data.date);
  if (!attendanceDate) return { error: "ATTENDANCE_INVALID_DATE" };

  const attendanceKey = dateKey(attendanceDate);
  if (attendanceKey > todayKey()) return { error: "ATTENDANCE_FUTURE_DATE" };
  if (!Array.isArray(data.entries) || data.entries.length === 0) {
    return { error: "ATTENDANCE_EMPTY_SHEET" };
  }

  const period = periodFor(data.period);
  const [existing, classStudents] = await Promise.all([
    prisma.attendanceSession.findUnique({
      where: {
        classId_attendanceDate_period: {
          classId: classRecord.id,
          attendanceDate,
          period,
        },
      },
      select: { id: true, notes: true, entries: { select: { studentId: true } } },
    }),
    prisma.student.findMany({
      where: { classId: classRecord.id },
      select: { id: true, status: true },
    }),
  ]);

  const allowedStudentIds = new Set(
    (!existing
      ? classStudents.filter((student) => student.status === "ACTIVE")
      : classStudents
    ).map((student) => student.id),
  );
  for (const entry of existing?.entries ?? []) allowedStudentIds.add(entry.studentId);

  const seen = new Set();
  for (const entry of data.entries) {
    const studentId = Number(entry.studentId);
    if (seen.has(studentId) || !allowedStudentIds.has(studentId)) {
      return { error: "ATTENDANCE_STUDENT_NOT_IN_CLASS" };
    }
    if (!ATTENDANCE_STATUS_VALUES.has(entry.status)) {
      return { error: "ATTENDANCE_INVALID_STATUS" };
    }
    seen.add(studentId);
  }

  const session = await prisma.attendanceSession.upsert({
    where: {
      classId_attendanceDate_period: {
        classId: classRecord.id,
        attendanceDate,
        period,
      },
    },
    create: {
      classId: classRecord.id,
      attendanceDate,
      period,
      notes: data.notes ?? null,
      markedById: userId,
    },
    update: {
      markedById: userId,
      ...(data.notes !== undefined ? { notes: data.notes } : {}),
    },
  });

  for (const entry of data.entries) {
    await prisma.attendanceEntry.upsert({
      where: {
        sessionId_studentId: {
          sessionId: session.id,
          studentId: Number(entry.studentId),
        },
      },
      create: {
        sessionId: session.id,
        studentId: Number(entry.studentId),
        status: entry.status,
        note: entry.note?.trim() || null,
        updatedById: userId,
      },
      update: {
        status: entry.status,
        note: entry.note?.trim() || null,
        updatedById: userId,
      },
    });
  }

  const saved = await fetchSession(classRecord.id, attendanceDate, period);
  return sheetResponse(classRecord, saved, [], attendanceKey);
};

export const getAttendanceHistory = async (userId, role, { classId, from, to } = {}) => {
  const where = {
    class: classScope(role, userId),
    ...(classId ? { classId: Number(classId) } : {}),
    ...(dateRange(from, to) ? { attendanceDate: dateRange(from, to) } : {}),
  };

  const sessions = await prisma.attendanceSession.findMany({
    where,
    include: {
      class: { select: { id: true, name: true, section: true } },
      markedBy: { select: { id: true, name: true } },
      entries: { select: { status: true } },
    },
    orderBy: [{ attendanceDate: "desc" }, { period: "asc" }],
    take: 500,
  });

  return sessions.map((session) => ({
    ...formatSession(session),
    class: formatClass(session.class),
  }));
};

const reportPeriod = ({ from, to }) => {
  const today = todayKey();
  const start = from || startOfMonth(today);
  const end = to || today;
  return { from: start, to: end, range: dateRange(start, end) };
};

export const getClassAttendanceSummary = async (userId, role, { from, to } = {}) => {
  const period = reportPeriod({ from, to });
  const [classes, sessions] = await Promise.all([
    prisma.class.findMany({
      where: classScope(role, userId),
      select: { id: true, name: true, section: true },
      orderBy: { name: "asc" },
    }),
    prisma.attendanceSession.findMany({
      where: {
        class: classScope(role, userId),
        ...(period.range ? { attendanceDate: period.range } : {}),
      },
      select: {
        classId: true,
        entries: { select: { status: true } },
      },
    }),
  ]);

  const byClass = new Map(
    classes.map((classRecord) => [
      classRecord.id,
      {
        class: formatClass(classRecord),
        sessionCount: 0,
        statuses: [],
      },
    ]),
  );

  for (const session of sessions) {
    const row = byClass.get(session.classId);
    if (!row) continue;
    row.sessionCount += 1;
    row.statuses.push(...session.entries.map((entry) => entry.status));
  }

  return {
    period: { from: period.from, to: period.to },
    classes: [...byClass.values()].map((row) => ({
      ...row.class,
      sessionCount: row.sessionCount,
      ...withPercentage(countsFor(row.statuses)),
    })),
  };
};

export const getStudentAttendanceReport = async (
  userId,
  role,
  { classId, from, to } = {},
) => {
  const classRecord = await findClass(userId, role, classId);
  if (!classRecord) return null;

  const period = reportPeriod({ from, to });
  const [students, sessions] = await Promise.all([
    prisma.student.findMany({
      where: { classId: classRecord.id },
      select: { id: true, admissionNo: true, name: true, status: true },
      orderBy: { name: "asc" },
    }),
    prisma.attendanceSession.findMany({
      where: {
        classId: classRecord.id,
        ...(period.range ? { attendanceDate: period.range } : {}),
      },
      select: {
        entries: {
          select: {
            status: true,
            student: {
              select: { id: true, admissionNo: true, name: true, status: true },
            },
          },
        },
      },
    }),
  ]);

  const rows = new Map(
    students.map((student) => [
      student.id,
      {
        id: student.id,
        admissionNo: student.admissionNo,
        name: student.name,
        studentStatus: student.status,
        statuses: [],
      },
    ]),
  );

  for (const session of sessions) {
    for (const entry of session.entries) {
      const row = rows.get(entry.student.id) ?? {
        id: entry.student.id,
        admissionNo: entry.student.admissionNo,
        name: entry.student.name,
        studentStatus: entry.student.status,
        statuses: [],
      };
      row.statuses.push(entry.status);
      rows.set(entry.student.id, row);
    }
  }

  const resultRows = [...rows.values()]
    .map((row) => ({
      id: row.id,
      admissionNo: row.admissionNo,
      name: row.name,
      studentStatus: row.studentStatus,
      ...withPercentage(countsFor(row.statuses)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const totals = withPercentage(
    resultRows.reduce(
      (sum, row) => ({
        present: sum.present + row.present,
        absent: sum.absent + row.absent,
        late: sum.late + row.late,
        excused: sum.excused + row.excused,
        total: sum.total + row.total,
      }),
      { present: 0, absent: 0, late: 0, excused: 0, total: 0 },
    ),
  );

  return {
    period: { from: period.from, to: period.to },
    class: formatClass(classRecord),
    sessionCount: sessions.length,
    students: resultRows,
    totals,
  };
};

const studentHistory = async (student, { from, to } = {}) => {
  const period = reportPeriod({ from, to });
  const entries = await prisma.attendanceEntry.findMany({
    where: {
      studentId: student.id,
      session: {
        ...(period.range ? { attendanceDate: period.range } : {}),
      },
    },
    select: {
      status: true,
      note: true,
      session: {
        select: {
          id: true,
          attendanceDate: true,
          period: true,
          notes: true,
          class: { select: { id: true, name: true, section: true } },
        },
      },
    },
  });

  entries.sort((a, b) => {
    const left = dateKey(a.session.attendanceDate);
    const right = dateKey(b.session.attendanceDate);
    return left === right ? b.session.id - a.session.id : right.localeCompare(left);
  });

  return {
    student: {
      id: student.id,
      admissionNo: student.admissionNo,
      name: student.name,
      status: student.status,
      class: student.class ? formatClass(student.class) : null,
    },
    period: { from: period.from, to: period.to },
    summary: withPercentage(countsFor(entries.map((entry) => entry.status))),
    sessions: entries.map((entry) => ({
      id: entry.session.id,
      class: formatClass(entry.session.class),
      date: dateKey(entry.session.attendanceDate),
      period: entry.session.period,
      status: entry.status,
      note: entry.note ?? "",
      sheetNotes: entry.session.notes ?? "",
    })),
  };
};

export const getStudentAttendance = async (userId, role, studentId, range = {}) => {
  const student = await prisma.student.findFirst({
    where: { ...studentScope(role, userId), id: Number(studentId) },
    select: {
      id: true,
      admissionNo: true,
      name: true,
      status: true,
      class: { select: { id: true, name: true, section: true } },
    },
  });
  if (!student) return null;
  return studentHistory(student, range);
};

export const getMyAttendance = async (userId, range = {}) => {
  const student = await prisma.student.findFirst({
    where: { accountId: userId },
    select: {
      id: true,
      admissionNo: true,
      name: true,
      status: true,
      class: { select: { id: true, name: true, section: true } },
    },
  });
  if (!student) return null;
  return studentHistory(student, range);
};
