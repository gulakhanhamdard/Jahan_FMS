import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  startServer,
  postJson,
  getJson,
  uniqueEmail,
  between,
  cleanupTestUsers,
  createTestUser,
} from "./helpers.js";
import { kabulDateKey } from "../src/utils/kabulDate";
import prisma from "../src/prisma";

let server;
let baseUrl;
let adminToken;
let teacherToken;
let financeToken;
let adminId;
let teacherId;
let classA;
let classB;
let activeOne;
let activeTwo;
let inactiveOne;
let otherClassStudent;
let studentToken;

const SHEET_DATE = "2025-06-10";
const SAVE_DATE = "2025-06-11";
const REPORT_DATE = "2025-06-12";
const REPORT_DATE_TWO = "2025-06-13";
const SYNC_DATE = "2025-07-01";

const authHeaders = (token) => ({
  "Content-Type": "application/json",
  Authorization: `Bearer ${token}`,
});

const deleteJson = async (path, token = adminToken) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { status: response.status, data };
};

const createStudent = async (name, classId, status = "ACTIVE") => {
  const { data, status: code } = await postJson(
    baseUrl,
    "/students",
    {
      admissionNo: `ADM-${between(100000, 999999)}`,
      name,
      classId,
      status,
    },
    adminToken,
  );
  assert.equal(code, 201);
  return data;
};

const sheetEntries = (one, two) => [
  { studentId: one.id, status: "PRESENT", note: "" },
  { studentId: two.id, status: "PRESENT", note: "" },
];

before(async () => {
  ({ server, baseUrl } = await startServer());

  const admin = await createTestUser({
    name: "Attendance Admin",
    email: uniqueEmail("attendance-admin"),
    password: "password123",
  });
  adminId = admin.data.id;
  await prisma.user.update({ where: { id: adminId }, data: { role: "ADMIN" } });

  const teacher = await createTestUser({
    name: "Attendance Teacher",
    email: uniqueEmail("attendance-teacher"),
    password: "password123",
  });
  teacherId = teacher.data.id;
  await prisma.user.update({ where: { id: teacherId }, data: { role: "TEACHER" } });

  const finance = await createTestUser({
    name: "Attendance Finance",
    email: uniqueEmail("attendance-finance"),
    password: "password123",
  });
  await prisma.user.update({ where: { id: finance.data.id }, data: { role: "FINANCE" } });

  const otherTeacher = await createTestUser({
    name: "Other Teacher",
    email: uniqueEmail("attendance-other-teacher"),
    password: "password123",
  });
  await prisma.user.update({ where: { id: otherTeacher.data.id }, data: { role: "TEACHER" } });

  for (const [email, password, setter] of [
    [admin.data.email, "password123", (value) => { adminToken = value; }],
    [teacher.data.email, "password123", (value) => { teacherToken = value; }],
    [finance.data.email, "password123", (value) => { financeToken = value; }],
  ]) {
    const login = await postJson(baseUrl, "/users/login", { email, password });
    assert.equal(login.status, 200);
    setter(login.data.token);
  }

  classA = await prisma.class.create({
    data: {
      name: "Attendance Grade A",
      section: "A",
      userId: adminId,
      teacherId,
    },
  });
  classB = await prisma.class.create({
    data: {
      name: "Attendance Grade B",
      section: "B",
      userId: adminId,
      teacherId: otherTeacher.data.id,
    },
  });

  activeOne = await createStudent("Amina Attendance", classA.id);
  activeTwo = await createStudent("Bilal Attendance", classA.id);
  inactiveOne = await createStudent("Zahra Inactive", classA.id, "INACTIVE");
  otherClassStudent = await createStudent("Class B Student", classB.id);
});

after(async () => {
  await cleanupTestUsers();
  await new Promise((resolve) => server.close(resolve));
});

test("GET /attendance/sheet returns active students as PRESENT for a new day", async () => {
  const { status, data } = await getJson(
    baseUrl,
    `/attendance/sheet?classId=${classA.id}&date=${SHEET_DATE}`,
    adminToken,
  );

  assert.equal(status, 200);
  assert.equal(data.class.id, classA.id);
  assert.equal(data.date, SHEET_DATE);
  assert.equal(data.period, "DAY");
  assert.equal(data.session, null);
  assert.deepEqual(
    data.students.map((student) => student.id).sort((a, b) => a - b),
    [activeOne.id, activeTwo.id].sort((a, b) => a - b),
  );
  assert.ok(data.students.every((student) => student.status === "PRESENT"));
  assert.equal(data.summary.present, 2);
  assert.equal(data.summary.total, 2);
  assert.equal(data.summary.percentage, 100);
});

test("POST /attendance/sessions saves then updates one sheet per class and day", async () => {
  const saved = await postJson(
    baseUrl,
    "/attendance/sessions",
    {
      classId: classA.id,
      date: SAVE_DATE,
      entries: [
        { studentId: activeOne.id, status: "ABSENT", note: "" },
        { studentId: activeTwo.id, status: "LATE", note: "Bus was late" },
      ],
    },
    adminToken,
  );

  assert.equal(saved.status, 200);
  assert.equal(saved.data.date, SAVE_DATE);
  assert.equal(saved.data.session.summary.absent, 1);
  assert.equal(saved.data.session.summary.late, 1);
  assert.equal(saved.data.summary.percentage, 50);

  const updated = await postJson(
    baseUrl,
    "/attendance/sessions",
    {
      classId: classA.id,
      date: SAVE_DATE,
      notes: "Corrected after review",
      entries: [
        { studentId: activeOne.id, status: "PRESENT", note: "" },
        { studentId: activeTwo.id, status: "EXCUSED", note: "Medical appointment" },
      ],
    },
    adminToken,
  );

  assert.equal(updated.status, 200);
  assert.equal(updated.data.session.id, saved.data.session.id);
  assert.equal(updated.data.session.notes, "Corrected after review");
  assert.equal(updated.data.summary.present, 1);
  assert.equal(updated.data.summary.excused, 1);
  assert.equal(updated.data.summary.attended, 1);
  assert.equal(updated.data.summary.percentage, 50);

  const sessionCount = await prisma.attendanceSession.count({
    where: {
      classId: classA.id,
      attendanceDate: new Date(`${SAVE_DATE}T00:00:00.000Z`),
      period: "DAY",
    },
  });
  assert.equal(sessionCount, 1);

  const sheet = await getJson(
    baseUrl,
    `/attendance/sheet?classId=${classA.id}&date=${SAVE_DATE}`,
    adminToken,
  );
  assert.equal(sheet.status, 200);
  assert.equal(sheet.data.notes, "Corrected after review");
  assert.equal(sheet.data.students.find((row) => row.id === activeTwo.id).status, "EXCUSED");
  assert.equal(
    sheet.data.students.find((row) => row.id === activeTwo.id).note,
    "Medical appointment",
  );
});

test("attendance rejects future dates, bad rows and students from another class", async () => {
  const tomorrow = kabulDateKey(new Date(Date.now() + 24 * 60 * 60 * 1000));
  const future = await postJson(
    baseUrl,
    "/attendance/sessions",
    { classId: classA.id, date: tomorrow, entries: sheetEntries(activeOne, activeTwo) },
    adminToken,
  );
  assert.equal(future.status, 400);
  assert.match(future.data.message, /future/i);

  const empty = await postJson(
    baseUrl,
    "/attendance/sessions",
    { classId: classA.id, date: SHEET_DATE, entries: [] },
    adminToken,
  );
  assert.equal(empty.status, 400);

  const badStatus = await postJson(
    baseUrl,
    "/attendance/sessions",
    {
      classId: classA.id,
      date: SHEET_DATE,
      entries: [{ studentId: activeOne.id, status: "SLEEPING" }],
    },
    adminToken,
  );
  assert.equal(badStatus.status, 400);

  const wrongClass = await postJson(
    baseUrl,
    "/attendance/sessions",
    {
      classId: classA.id,
      date: SHEET_DATE,
      entries: [
        { studentId: activeOne.id, status: "PRESENT" },
        { studentId: otherClassStudent.id, status: "PRESENT" },
      ],
    },
    adminToken,
  );
  assert.equal(wrongClass.status, 400);

  const badDate = await postJson(
    baseUrl,
    "/attendance/sessions",
    { classId: classA.id, date: "2025-02-30", entries: sheetEntries(activeOne, activeTwo) },
    adminToken,
  );
  assert.equal(badDate.status, 400);

  const duplicate = await postJson(
    baseUrl,
    "/attendance/sessions",
    {
      classId: classA.id,
      date: SHEET_DATE,
      entries: [
        { studentId: activeOne.id, status: "PRESENT" },
        { studentId: activeOne.id, status: "ABSENT" },
      ],
    },
    adminToken,
  );
  assert.equal(duplicate.status, 400);
});

test("attendance permissions scope teachers and block finance users", async () => {
  const teacherOwn = await getJson(
    baseUrl,
    `/attendance/sheet?classId=${classA.id}&date=${SHEET_DATE}`,
    teacherToken,
  );
  assert.equal(teacherOwn.status, 200);

  const teacherOther = await getJson(
    baseUrl,
    `/attendance/sheet?classId=${classB.id}&date=${REPORT_DATE}`,
    teacherToken,
  );
  assert.equal(teacherOther.status, 404);

  const financeSheet = await getJson(
    baseUrl,
    `/attendance/sheet?classId=${classA.id}&date=${SHEET_DATE}`,
    financeToken,
  );
  assert.equal(financeSheet.status, 403);

  const teacherSave = await postJson(
    baseUrl,
    "/attendance/sessions",
    { classId: classA.id, date: REPORT_DATE, entries: sheetEntries(activeOne, activeTwo) },
    teacherToken,
  );
  assert.equal(teacherSave.status, 200);
  assert.equal(teacherSave.data.session.markedBy.id, teacherId);

  const teacherSaveOther = await postJson(
    baseUrl,
    "/attendance/sessions",
    { classId: classB.id, date: REPORT_DATE, entries: [{ studentId: otherClassStudent.id, status: "PRESENT" }] },
    teacherToken,
  );
  assert.equal(teacherSaveOther.status, 404);

  const adminOther = await getJson(
    baseUrl,
    `/attendance/sheet?classId=${classB.id}&date=${REPORT_DATE}`,
    adminToken,
  );
  assert.equal(adminOther.status, 200);
});

test("attendance history and reports summarize class and student percentages", async () => {
  const extra = await postJson(
    baseUrl,
    "/attendance/sessions",
    {
      classId: classA.id,
      date: REPORT_DATE_TWO,
      entries: [
        { studentId: activeOne.id, status: "LATE", note: "" },
        { studentId: activeTwo.id, status: "ABSENT", note: "" },
      ],
    },
    adminToken,
  );
  assert.equal(extra.status, 200);

  const range = `from=2025-06-01&to=2025-06-30`;
  const history = await getJson(
    baseUrl,
    `/attendance/history?classId=${classA.id}&${range}`,
    adminToken,
  );
  assert.equal(history.status, 200);
  assert.deepEqual(
    history.data.map((session) => session.date),
    [REPORT_DATE_TWO, REPORT_DATE, SAVE_DATE],
  );
  assert.equal(history.data[0].class.id, classA.id);

  const classReport = await getJson(
    baseUrl,
    `/attendance/reports/classes?${range}`,
    adminToken,
  );
  assert.equal(classReport.status, 200);
  const classRow = classReport.data.classes.find((row) => row.id === classA.id);
  assert.ok(classRow);
  assert.equal(classRow.sessionCount, 3);
  assert.equal(classRow.present, 3);
  assert.equal(classRow.late, 1);
  assert.equal(classRow.absent, 1);
  assert.equal(classRow.excused, 1);
  assert.equal(classRow.total, 6);
  assert.equal(classRow.attended, 4);
  assert.equal(classRow.percentage, 66.7);

  const studentReport = await getJson(
    baseUrl,
    `/attendance/reports/students?classId=${classA.id}&${range}`,
    adminToken,
  );
  assert.equal(studentReport.status, 200);
  assert.equal(studentReport.data.sessionCount, 3);
  assert.equal(studentReport.data.totals.percentage, 66.7);

  const amina = studentReport.data.students.find((row) => row.id === activeOne.id);
  assert.equal(amina.present, 2);
  assert.equal(amina.late, 1);
  assert.equal(amina.total, 3);
  assert.equal(amina.percentage, 100);

  const bilal = studentReport.data.students.find((row) => row.id === activeTwo.id);
  assert.equal(bilal.present, 1);
  assert.equal(bilal.absent, 1);
  assert.equal(bilal.excused, 1);
  assert.equal(bilal.percentage, 33.3);

  const zahra = studentReport.data.students.find((row) => row.id === inactiveOne.id);
  assert.equal(zahra.total, 0);
  assert.equal(zahra.percentage, 0);
});

test("students can read only their own attendance", async () => {
  const accountEmail = uniqueEmail("attendance-student");
  const linked = await postJson(
    baseUrl,
    `/students/${activeOne.id}/account`,
    { name: "Amina Portal", email: accountEmail, password: "SecurePassword123" },
    adminToken,
  );
  assert.equal(linked.status, 201);

  const login = await postJson(baseUrl, "/users/login", {
    email: accountEmail,
    password: "SecurePassword123",
  });
  assert.equal(login.status, 200);
  studentToken = login.data.token;

  const me = await getJson(
    baseUrl,
    "/attendance/me?from=2025-06-01&to=2025-06-30",
    studentToken,
  );
  assert.equal(me.status, 200);
  assert.equal(me.data.student.id, activeOne.id);
  assert.equal(me.data.sessions.length, 3);
  assert.equal(me.data.summary.percentage, 100);
  assert.ok(me.data.sessions.every((session) => session.class.id === classA.id));

  const denied = await getJson(
    baseUrl,
    `/attendance/sheet?classId=${classA.id}&date=${SHEET_DATE}`,
    studentToken,
  );
  assert.equal(denied.status, 403);

  const anotherStudent = await getJson(
    baseUrl,
    `/attendance/students/${activeTwo.id}`,
    studentToken,
  );
  assert.equal(anotherStudent.status, 403);
});

test("attendance validation rejects malformed ranges and dates", async () => {
  const badDate = await getJson(
    baseUrl,
    `/attendance/sheet?classId=${classA.id}&date=2025-2-3`,
    adminToken,
  );
  assert.equal(badDate.status, 400);

  const reversed = await getJson(
    baseUrl,
    "/attendance/history?from=2025-06-30&to=2025-06-01",
    adminToken,
  );
  assert.equal(reversed.status, 400);

  const missingClass = await getJson(
    baseUrl,
    "/attendance/reports/students?from=2025-06-01&to=2025-06-30",
    adminToken,
  );
  assert.equal(missingClass.status, 400);

  const badPeriod = await getJson(
    baseUrl,
    `/attendance/sheet?classId=${classA.id}&date=${SHEET_DATE}&period=bad%20period`,
    adminToken,
  );
  assert.equal(badPeriod.status, 400);
});

test("attendance sheets keep the requested period", async () => {
  const date = "2025-07-02";
  const path = `/attendance/sheet?classId=${classA.id}&date=${date}&period=morning`;

  const draft = await getJson(baseUrl, path, adminToken);
  assert.equal(draft.status, 200);
  assert.equal(draft.data.period, "MORNING");
  assert.equal(draft.data.session, null);

  const saved = await postJson(
    baseUrl,
    "/attendance/sessions",
    {
      classId: classA.id,
      date,
      period: "morning",
      entries: sheetEntries(activeOne, activeTwo),
    },
    adminToken,
  );
  assert.equal(saved.status, 200);
  assert.equal(saved.data.period, "MORNING");
  assert.equal(saved.data.session.summary.present, 2);

  const reloaded = await getJson(baseUrl, path, adminToken);
  assert.equal(reloaded.status, 200);
  assert.equal(reloaded.data.session.period, "MORNING");
  assert.equal(reloaded.data.students.length, 2);
});

test("offline retries replay the saved attendance sheet without duplicating it", async () => {
  const key = randomUUID();
  const device = randomUUID();
  const body = {
    classId: classA.id,
    date: SYNC_DATE,
    entries: sheetEntries(activeOne, activeTwo),
  };
  const send = () =>
    fetch(`${baseUrl}/attendance/sessions`, {
      method: "POST",
      headers: {
        ...authHeaders(adminToken),
        "X-Sync-Operation": key,
        "X-Sync-Device": device,
      },
      body: JSON.stringify(body),
    });

  const [first, replay] = await Promise.all([send(), send()]);
  assert.equal(first.status, 200);
  assert.equal(replay.status, 200);
  assert.deepEqual(await first.json(), await replay.json());

  const count = await prisma.attendanceSession.count({
    where: {
      classId: classA.id,
      attendanceDate: new Date(`${SYNC_DATE}T00:00:00.000Z`),
      period: "DAY",
    },
  });
  assert.equal(count, 1);
});

test("attendance history blocks deleting students and classes", async () => {
  const studentDelete = await deleteJson(`/students/${activeOne.id}`);
  assert.equal(studentDelete.status, 409);
  assert.match(studentDelete.data.message, /attendance history/i);

  const classDelete = await deleteJson(`/classes/${classA.id}`);
  assert.equal(classDelete.status, 409);
  assert.match(classDelete.data.message, /attendance history/i);

  const stillThere = await prisma.class.findUnique({ where: { id: classA.id } });
  assert.ok(stillThere);
});
