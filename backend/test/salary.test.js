import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  startServer,
  postJson,
  getJson,
  patchJson,
  uniqueEmail,
  between,
  cleanupTestUsers,
  createTestUser,
} from "./helpers.js";
import prisma from "../src/prisma";

let server;
let baseUrl;
let token;
let userId;

const post = (path, body) => postJson(baseUrl, path, body, token);
const get = (path) => getJson(baseUrl, path, token);
const patch = (path, body) => patchJson(baseUrl, path, body, token);

const deleteJson = async (path) => {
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

before(async () => {
  ({ server, baseUrl } = await startServer());

  const registration = await createTestUser({
    name: "Salary Admin",
    email: uniqueEmail("salary-user"),
    password: "password123",
  });
  userId = registration.data.id;

  await prisma.user.update({
    where: { id: userId },
    data: { role: "FINANCE" },
  });

  const login = await postJson(baseUrl, "/users/login", {
    email: registration.data.email,
    password: "password123",
  });
  token = login.data.token;
});

after(async () => {
  await prisma.salaryPayment.deleteMany({ where: { userId } });
  await cleanupTestUsers();
  await new Promise((resolve) => server.close(resolve));
});

test("POST /staff creates a staff member without salary data", async () => {
  const { status, data } = await post("/staff", {
    staffNo: `ST-${between(1000, 9999)}`,
    name: "Teacher One",
    designation: "TEACHER",
  });

  assert.equal(status, 201);
  assert.equal(data.designation, "TEACHER");
  assert.equal(Object.hasOwn(data, "salary"), false);

  await prisma.staff.delete({ where: { id: data.id } });
});

test("staff salary values must be managed through salary rates", async () => {
  const { status, data } = await post("/staff", {
    staffNo: `ST-${between(1000, 9999)}`,
    name: "Staff With Salary",
    salary: 30000,
  });

  assert.equal(status, 400);
  assert.match(data.message, /Salaries section/);

  const staff = await post("/staff", {
    staffNo: `ST-${between(1000, 9999)}`,
    name: "Staff Update",
  });
  const update = await patch(`/staff/${staff.data.id}`, { salary: 31000 });
  assert.equal(update.status, 400);
  await prisma.staff.delete({ where: { id: staff.data.id } });
});

test("duplicate staff numbers are rejected", async () => {
  const staffNo = `ST-${between(1000, 9999)}`;
  await post("/staff", { staffNo, name: "First" });
  const { status } = await post("/staff", { staffNo, name: "Second" });

  assert.equal(status, 409);
});

test("POST /salary-payments pays a staff member and prevents double payment", async () => {
  const staff = await post("/staff", { staffNo: `ST-${between(1000, 9999)}`, name: "Paid Teacher" });

  const { status, data } = await post("/salary-payments", {
    staffId: staff.data.id,
    periodMonth: "2026-09",
    amount: 40000,
  });

  assert.equal(status, 201);
  assert.equal(data.amount, 40000);
  assert.equal(data.transaction, undefined);

  const all = await get("/salary-payments");
  assert.ok(all.data.some((p) => p.staff && p.staff.id === staff.data.id));

  const duplicate = await post("/salary-payments", {
    staffId: staff.data.id,
    periodMonth: "2026-09",
    amount: 40000,
  });
  assert.equal(duplicate.status, 409);

  await prisma.salaryPayment.deleteMany({ where: { staffId: staff.data.id } });
  await prisma.staff.delete({ where: { id: staff.data.id } });
});

test("salary payment uses the rate effective for its month", async () => {
  const staff = await post("/staff", { staffNo: `ST-${between(1000, 9999)}`, name: "Default Teacher" });
  await post("/salaries/rates", {
    staffId: staff.data.id,
    amount: 30000,
    effectiveFrom: "2025-01-01",
  });
  const secondRate = await post("/salaries/rates", {
    staffId: staff.data.id,
    amount: 50000,
    effectiveFrom: "2026-06-01",
  });

  const priorMonth = await post("/salaries/payments", {
    staffId: staff.data.id,
    periodMonth: "2026-05",
  });
  assert.equal(priorMonth.status, 201);
  assert.equal(priorMonth.data.amount, 30000);

  const { status, data } = await post("/salaries/payments", {
    staffId: staff.data.id,
    periodMonth: "2026-07",
  });
  assert.equal(status, 201);
  assert.equal(data.amount, 50000);

  await patch(`/salaries/rates/${secondRate.data.id}`, { amount: 60000 });
  const unchanged = await get("/salaries/payments");
  assert.equal(
    unchanged.data.find((payment) => payment.id === data.id).amount,
    50000,
  );

  await prisma.salaryPayment.deleteMany({ where: { staffId: staff.data.id } });
  await prisma.staff.delete({ where: { id: staff.data.id } });
});

test("salary rate history supports create, duplicate validation, update and delete", async () => {
  const staff = await post("/staff", {
    staffNo: `ST-${between(1000, 9999)}`,
    name: "Rate History Teacher",
  });
  const rate = await post("/salaries/rates", {
    staffId: staff.data.id,
    amount: 30000,
    effectiveFrom: "2025-01-01",
  });
  assert.equal(rate.status, 201);

  const history = await get("/salaries/rates");
  assert.ok(history.data.some((item) => item.id === rate.data.id));

  const duplicate = await post("/salaries/rates", {
    staffId: staff.data.id,
    amount: 35000,
    effectiveFrom: "2025-01-01",
  });
  assert.equal(duplicate.status, 409);

  const updated = await patch(`/salaries/rates/${rate.data.id}`, {
    amount: 32000,
    effectiveFrom: "2025-02-01",
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.amount, 32000);
  assert.equal(String(updated.data.effectiveFrom).slice(0, 10), "2025-02-01");

  const removed = await deleteJson(`/salaries/rates/${rate.data.id}`);
  assert.equal(removed.status, 204);
  await prisma.staff.delete({ where: { id: staff.data.id } });
});

test("salary payment without an effective rate requires an explicit amount", async () => {
  const staff = await post("/staff", { staffNo: `ST-${between(1000, 9999)}`, name: "Unrated Teacher" });
  const response = await post("/salaries/payments", {
    staffId: staff.data.id,
    periodMonth: "2025-01",
  });

  assert.equal(response.status, 400);
  assert.match(response.data.message, /No salary rate/);

  const explicit = await post("/salaries/payments", {
    staffId: staff.data.id,
    periodMonth: "2025-01",
    amount: 25000,
  });
  assert.equal(explicit.status, 201);
  assert.equal(explicit.data.amount, 25000);

  await prisma.salaryPayment.deleteMany({ where: { staffId: staff.data.id } });
  await prisma.staff.delete({ where: { id: staff.data.id } });
});

test("staff safe delete archives the record and preserves payroll history", async () => {
  const teacherEmail = uniqueEmail("archived-teacher");
  const staff = await post("/staff", {
    staffNo: `ST-${between(1000, 9999)}`,
    name: "Archived Teacher",
    email: teacherEmail,
  });

  const payment = await post("/salary-payments", {
    staffId: staff.data.id,
    periodMonth: "2026-11",
    amount: 20000,
  });
  assert.equal(payment.status, 201);

  const { status } = await deleteJson(`/staff/${staff.data.id}`);
  assert.equal(status, 204);

  const archived = await prisma.staff.findUnique({ where: { id: staff.data.id } });
  assert.ok(archived.deletedAt);

  const loginAccount = await prisma.user.findUnique({ where: { email: teacherEmail } });
  assert.ok(loginAccount.deactivatedAt);

  const allStaff = await get("/staff");
  assert.ok(!allStaff.data.some((person) => person.id === staff.data.id));

  const payments = await get("/salary-payments");
  assert.ok(payments.data.some((item) => item.id === payment.data.id));

  const newRate = await post("/salaries/rates", {
    staffId: staff.data.id,
    amount: 20000,
    effectiveFrom: "2026-11-01",
  });
  assert.equal(newRate.status, 404);

  const newPayment = await post("/salaries/payments", {
    staffId: staff.data.id,
    periodMonth: "2026-12",
    amount: 20000,
  });
  assert.equal(newPayment.status, 404);

  await prisma.salaryPayment.deleteMany({ where: { staffId: staff.data.id } });
  await prisma.staff.delete({ where: { id: staff.data.id } });
});

test("payroll summary reports due and paid salaries for a month", async () => {
  const staff = await post("/staff", { staffNo: `ST-${between(1000, 9999)}`, name: "Payroll Summary Teacher" });
  await post("/salaries/rates", { staffId: staff.data.id, amount: 45000, effectiveFrom: "2026-01-01" });
  const payment = await post("/salaries/payments", { staffId: staff.data.id, periodMonth: "2026-06", amount: 45000 });
  assert.equal(payment.status, 201);

  const summary = await get("/salaries/payroll?periodMonth=2026-06");
  assert.equal(summary.status, 200);
  assert.equal(summary.data.periodMonth, "2026-06");
  assert.equal(summary.data.totals.paid, 1);
  assert.equal(summary.data.totals.due, 0);
  assert.equal(summary.data.totals.outstanding, 0);

  const unpaidSummary = await get("/salaries/payroll?periodMonth=2026-07");
  assert.equal(unpaidSummary.status, 200);
  assert.equal(unpaidSummary.data.totals.due, 1);
  assert.equal(unpaidSummary.data.totals.paid, 0);
  assert.equal(unpaidSummary.data.totals.totalDue, 45000);

  await prisma.salaryPayment.deleteMany({ where: { staffId: staff.data.id } });
  await prisma.staff.delete({ where: { id: staff.data.id } });
});

test("payroll run generates unpaid staff salary payments for a month", async () => {
  const staff = await post("/staff", { staffNo: `ST-${between(1000, 9999)}`, name: "Payroll Run Teacher" });
  await post("/salaries/rates", { staffId: staff.data.id, amount: 55000, effectiveFrom: "2026-01-01" });

  const run = await post("/salaries/payroll/generate", { periodMonth: "2026-08" });
  assert.equal(run.status, 201);
  assert.equal(run.data.periodMonth, "2026-08");
  assert.equal(run.data.generated.length, 1);
  assert.equal(run.data.generated[0].staff.id, staff.data.id);
  assert.equal(run.data.generated[0].amount, 55000);

  const secondRun = await post("/salaries/payroll/generate", { periodMonth: "2026-08" });
  assert.equal(secondRun.status, 201);
  assert.equal(secondRun.data.generated.length, 0);

  await prisma.salaryPayment.deleteMany({ where: { staffId: staff.data.id } });
  await prisma.staff.delete({ where: { id: staff.data.id } });
});

test("payroll generation rejects invalid periods", async () => {
  const response = await post("/salaries/payroll/generate", { periodMonth: "2026-13" });
  assert.equal(response.status, 400);
  assert.match(response.data.message, /YYYY-MM/);
});