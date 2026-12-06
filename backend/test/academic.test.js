import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  startServer,
  postJson,
  patchJson,
  getJson,
  uniqueEmail,
  between,
  cleanupTestUsers,
  createTestUser,
} from "./helpers.js";
import prisma from "../src/prisma";

let server;
let baseUrl;
let token;
let teacherToken;
let userId;
let teacherId;

let batchA;
let batchB;
let shiftA;
let shiftB;
let classA;
let studentA;
let feeType;
let planA;
let planB;

const stamp = `${Date.now()}-${between(1000, 9999)}`;

const post = (path, body, auth = token) => postJson(baseUrl, path, body, auth);
const patch = (path, body, auth = token) => patchJson(baseUrl, path, body, auth);
const get = (path, auth = token) => getJson(baseUrl, path, auth);

const del = async (path, auth = token) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${auth}` },
  });
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { status: response.status, data };
};

before(async () => {
  ({ server, baseUrl } = await startServer());

  const registration = await createTestUser({
    name: "Academic Admin",
    email: uniqueEmail("academic-user"),
    password: "password123",
  });
  userId = registration.data.id;
  await prisma.user.update({ where: { id: userId }, data: { role: "ADMIN" } });
  const login = await postJson(baseUrl, "/users/login", {
    email: registration.data.email,
    password: "password123",
  });
  token = login.data.token;

  const teacher = await createTestUser({
    name: "Academic Teacher",
    email: uniqueEmail("academic-teacher"),
    password: "password123",
  });
  teacherId = teacher.data.id;
  await prisma.user.update({ where: { id: teacherId }, data: { role: "TEACHER" } });
  const teacherLogin = await postJson(baseUrl, "/users/login", {
    email: teacher.data.email,
    password: "password123",
  });
  teacherToken = teacherLogin.data.token;

  batchA = (
    await post("/academic/batches", {
      name: `TEST-Winter-${stamp}`,
      code: "W",
      startDate: "2026-01-01",
      endDate: "2026-04-30",
    })
  ).data;
  batchB = (
    await post("/academic/batches", {
      name: `TEST-Spring-${stamp}`,
      code: "S",
      startDate: "2026-05-01",
      endDate: "2026-08-31",
    })
  ).data;
  shiftA = (await post("/academic/shifts", { name: `TEST-Morning-${stamp}`, startTime: "08:00", endTime: "12:00" })).data;
  shiftB = (await post("/academic/shifts", { name: `TEST-Evening-${stamp}`, startTime: "16:00", endTime: "20:00" })).data;
});

after(async () => {
  await cleanupTestUsers();
  await new Promise((resolve) => server.close(resolve));
});

test("POST /academic/batches creates an intake that can be read and deleted", async () => {
  const created = await post("/academic/batches", {
    name: `TEST-Temp-${stamp}`,
    code: "TMP",
    startDate: "2026-09-01",
    endDate: "2026-12-20",
  });

  assert.equal(created.status, 201);
  assert.equal(created.data.name, `TEST-Temp-${stamp}`);
  assert.equal(created.data.code, "TMP");
  assert.equal(created.data.archived, false);

  const list = await get("/academic/batches");
  assert.equal(list.status, 200);
  assert.ok(list.data.some((row) => row.id === created.data.id));

  const detail = await get(`/academic/batches/${created.data.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.data.id, created.data.id);

  const removed = await del(`/academic/batches/${created.data.id}`);
  assert.equal(removed.status, 204);
});

test("POST /academic/batches rejects duplicate names and invalid dates", async () => {
  const duplicate = await post("/academic/batches", { name: batchA.name });
  assert.equal(duplicate.status, 409);

  const badDate = await post("/academic/batches", {
    name: `TEST-BadDate-${stamp}`,
    startDate: "2026-05-10",
    endDate: "2026-05-01",
  });
  assert.equal(badDate.status, 400);
});

test("PATCH /academic/batches updates, archives and restores an intake", async () => {
  const created = await post("/academic/batches", { name: `TEST-Archive-${stamp}` });

  const updated = await patch(`/academic/batches/${created.data.id}`, {
    name: `TEST-Archive-Renamed-${stamp}`,
    archived: true,
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.name, `TEST-Archive-Renamed-${stamp}`);
  assert.equal(updated.data.archived, true);

  const visible = await get("/academic/batches");
  assert.ok(!visible.data.some((row) => row.id === created.data.id));

  const all = await get("/academic/batches?includeArchived=true");
  assert.ok(all.data.some((row) => row.id === created.data.id));

  // Archived intakes cannot be attached to a new class.
  const archivedClass = await post("/classes", {
    name: `TEST-Archived-${stamp}`,
    teacherId,
    batchId: created.data.id,
  });
  assert.equal(archivedClass.status, 400);
  assert.match(archivedClass.data.message, /archived/i);

  const restored = await patch(`/academic/batches/${created.data.id}`, { archived: false });
  assert.equal(restored.status, 200);
  assert.equal(restored.data.archived, false);

  const removed = await del(`/academic/batches/${created.data.id}`);
  assert.equal(removed.status, 204);
});

test("shifts support create, validation, update and delete", async () => {
  const created = await post("/academic/shifts", {
    name: `TEST-Afternoon-${stamp}`,
    startTime: "12:00",
    endTime: "16:00",
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.startTime, "12:00");
  assert.equal(created.data.endTime, "16:00");

  const duplicate = await post("/academic/shifts", { name: created.data.name });
  assert.equal(duplicate.status, 409);

  const badTime = await post("/academic/shifts", {
    name: `TEST-BadTime-${stamp}`,
    startTime: "17:00",
    endTime: "09:00",
  });
  assert.equal(badTime.status, 400);

  const updated = await patch(`/academic/shifts/${created.data.id}`, {
    name: `TEST-Afternoon-Renamed-${stamp}`,
    startTime: "13:00",
    endTime: "17:00",
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.name, `TEST-Afternoon-Renamed-${stamp}`);
  assert.equal(updated.data.startTime, "13:00");

  const archived = await patch(`/academic/shifts/${created.data.id}`, { archived: true });
  assert.equal(archived.status, 200);
  assert.equal(archived.data.archived, true);

  const visible = await get("/academic/shifts");
  assert.ok(!visible.data.some((row) => row.id === created.data.id));

  const all = await get("/academic/shifts?includeArchived=true");
  assert.ok(all.data.some((row) => row.id === created.data.id));

  const restored = await patch(`/academic/shifts/${created.data.id}`, { archived: false });
  assert.equal(restored.status, 200);
  assert.equal(restored.data.archived, false);

  const removed = await del(`/academic/shifts/${created.data.id}`);
  assert.equal(removed.status, 204);
});

test("teachers can read academic setup but cannot change it", async () => {
  const read = await get("/academic/batches", teacherToken);
  assert.equal(read.status, 200);

  const write = await post("/academic/batches", { name: `TEST-Teacher-${stamp}` }, teacherToken);
  assert.equal(write.status, 403);

  const shiftWrite = await post("/academic/shifts", { name: `TEST-Teacher-${stamp}` }, teacherToken);
  assert.equal(shiftWrite.status, 403);
});

test("classes carry the batch and shift and reject duplicate structures", async () => {
  const created = await post("/classes", {
    name: `TEST-Class-${stamp}`,
    section: "A",
    teacherId,
    batchId: batchA.id,
    shiftId: shiftA.id,
  });

  assert.equal(created.status, 201);
  assert.equal(created.data.batchId, batchA.id);
  assert.equal(created.data.batch.name, batchA.name);
  assert.equal(created.data.shiftId, shiftA.id);
  assert.equal(created.data.shift.name, shiftA.name);
  classA = created.data;

  const duplicate = await post("/classes", {
    name: `TEST-Class-${stamp}`,
    section: "A",
    teacherId,
    batchId: batchA.id,
    shiftId: shiftA.id,
  });
  assert.equal(duplicate.status, 409);

  const otherShift = await post("/classes", {
    name: `TEST-Class-${stamp}`,
    section: "A",
    teacherId,
    batchId: batchA.id,
    shiftId: shiftB.id,
  });
  assert.equal(otherShift.status, 201);
  assert.equal(otherShift.data.shiftId, shiftB.id);
});

test("students inherit the class intake and mismatches are rejected", async () => {
  const admissionNo = `TEST-ADM-${stamp}`;
  const created = await post("/students", {
    admissionNo,
    name: "Batch Student",
    classId: classA.id,
  });

  assert.equal(created.status, 201);
  assert.equal(created.data.batchId, batchA.id);
  assert.equal(created.data.batch.name, batchA.name);
  assert.equal(created.data.class.shift.id, shiftA.id);
  assert.ok(created.data.admissionDate);
  studentA = created.data;

  const mismatch = await post("/students", {
    admissionNo: `TEST-ADM-MISMATCH-${stamp}`,
    name: "Wrong Batch Student",
    classId: classA.id,
    batchId: batchB.id,
  });
  assert.equal(mismatch.status, 400);
  assert.match(mismatch.data.message, /batch/i);
});

test("fee plans snapshot the batch and shift and scope duplicates by batch", async () => {
  feeType = (
    await post("/fees/types", {
      name: `TEST-Tuition-${stamp}`,
      amount: 1000,
      period: "SESSION",
    })
  ).data;

  const created = await post("/fees/plans", {
    studentId: studentA.id,
    feeTypeId: feeType.id,
    totalAmount: 1000,
    installmentCount: 1,
  });

  assert.equal(created.status, 201);
  assert.equal(created.data.batchId, batchA.id);
  assert.equal(created.data.batch.name, batchA.name);
  assert.equal(created.data.shiftId, shiftA.id);
  assert.equal(created.data.shift.name, shiftA.name);
  planA = created.data;

  const duplicate = await post("/fees/plans", {
    studentId: studentA.id,
    feeTypeId: feeType.id,
    totalAmount: 500,
    installmentCount: 1,
  });
  assert.equal(duplicate.status, 409);

  const otherBatch = await post("/fees/plans", {
    studentId: studentA.id,
    feeTypeId: feeType.id,
    batchId: batchB.id,
    totalAmount: 1000,
    installmentCount: 1,
  });
  assert.equal(otherBatch.status, 201);
  assert.equal(otherBatch.data.batchId, batchB.id);
  planB = otherBatch.data;

  const filtered = await get(`/fees/plans?batchId=${batchB.id}`);
  assert.equal(filtered.status, 200);
  assert.ok(filtered.data.some((row) => row.id === planB.id));
  assert.ok(!filtered.data.some((row) => row.id === planA.id));
});

test("a class structure is frozen once it has students", async () => {
  const { status, data } = await patch(`/classes/${classA.id}`, {
    batchId: batchB.id,
  });

  assert.equal(status, 409);
  assert.match(data.message, /batch or shift/i);
});

test("batch report attributes collections and direct costs to the intake", async () => {
  const installment = planA.installments[0];
  const payment = await post("/fees/payments", {
    installmentId: installment.id,
    amount: 600,
  });
  assert.equal(payment.status, 201);

  const expense = await post("/expenses", {
    description: `TEST-Batch cost ${stamp}`,
    amount: 150,
    batchId: batchA.id,
  });
  assert.equal(expense.status, 201);
  assert.equal(expense.data.batchId, batchA.id);

  const report = await get("/reports/batches");
  assert.equal(report.status, 200);

  const rowA = report.data.batches.find((row) => row.id === batchA.id);
  assert.ok(rowA);
  assert.equal(rowA.billed, 1000);
  assert.equal(rowA.collected, 600);
  assert.equal(rowA.refunded, 0);
  assert.equal(rowA.netCollected, 600);
  assert.equal(rowA.directCosts, 150);
  assert.equal(rowA.contributionProfit, 450);
  assert.ok(rowA.students >= 1);
  assert.ok(rowA.classes >= 1);
  assert.ok(rowA.attendanceRate === 0 || rowA.attendanceRate >= 0);

  const rowB = report.data.batches.find((row) => row.id === batchB.id);
  assert.ok(rowB);
  assert.equal(rowB.billed, 1000);
  assert.equal(rowB.collected, 0);
  assert.equal(rowB.directCosts, 0);
  assert.equal(rowB.contributionProfit, 0);

  const outsideRange = await get("/reports/batches?from=2020-01-01&to=2020-12-31");
  assert.equal(outsideRange.status, 200);
  const filteredA = outsideRange.data.batches.find((row) => row.id === batchA.id);
  assert.equal(filteredA.collected, 0);
  assert.equal(filteredA.directCosts, 0);
  assert.equal(filteredA.billed, 0);

  const dashboard = await get("/dashboard/admin/summary");
  assert.equal(dashboard.status, 200);
  const snapshotA = dashboard.data.batchSnapshot.find((row) => row.id === batchA.id);
  assert.ok(snapshotA);
  assert.equal(snapshotA.netCollected, 600);
  assert.equal(snapshotA.directCosts, 150);
  assert.equal(snapshotA.contributionProfit, 450);
});

test("in-use batches and shifts cannot be deleted", async () => {
  const batchDelete = await del(`/academic/batches/${batchA.id}`);
  assert.equal(batchDelete.status, 409);
  assert.match(batchDelete.data.message, /archive/i);

  const batchWithFee = await del(`/academic/batches/${batchB.id}`);
  assert.equal(batchWithFee.status, 409);

  const shiftDelete = await del(`/academic/shifts/${shiftA.id}`);
  assert.equal(shiftDelete.status, 409);

  const unusedShift = await post("/academic/shifts", { name: `TEST-Unused-${stamp}` });
  assert.equal(unusedShift.status, 201);
  const removed = await del(`/academic/shifts/${unusedShift.data.id}`);
  assert.equal(removed.status, 204);
});

test("student updates keep the batch aligned with the class", async () => {
  const mismatch = await patch(`/students/${studentA.id}`, { batchId: batchB.id });
  assert.equal(mismatch.status, 400);
  assert.match(mismatch.data.message, /batch/i);

  const moved = await patch(`/students/${studentA.id}`, { admissionDate: "2026-02-01" });
  assert.equal(moved.status, 200);
  assert.equal(moved.data.admissionDate.slice(0, 10), "2026-02-01");
});
