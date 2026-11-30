import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanupTestUsers,
  createTestUser,
  getJson,
  patchJson,
  postJson,
  startServer,
  uniqueEmail,
} from "./helpers.js";
import prisma from "../src/prisma";
import { fromCents, sumCents, toCents } from "../src/utils/money";

let server;
let baseUrl;
let actor;
let token;

const post = (path, body, auth = token) => postJson(baseUrl, path, body, auth);
const get = (path, auth = token) => getJson(baseUrl, path, auth);
const patch = (path, body, auth = token) => patchJson(baseUrl, path, body, auth);

const deleteJson = async (path, auth = token) => {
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

const financeUser = async (prefix) => {
  const credentials = { email: uniqueEmail(prefix), password: "Integrity-123!" };
  const created = await createTestUser({ ...credentials, name: prefix, role: "FINANCE" });
  const login = await postJson(baseUrl, "/users/login", credentials);
  assert.equal(login.status, 200);
  return { id: created.data.id, token: login.data.token };
};

const paidStudent = async (admissionNo) => {
  const feeType = await post("/fees/types", {
    name: `Integrity-${Date.now()}`,
    amount: 2000,
    period: "ONE_TIME",
  });
  const student = await post("/students", { admissionNo, name: "Integrity Student" });
  const plan = await post("/fees/plans", {
    studentId: student.data.id,
    feeTypeId: feeType.data.id,
    totalAmount: 2000,
  });
  const detail = await get(`/fees/plans/${plan.data.id}`);
  const payment = await post("/fees/payments", {
    installmentId: detail.data.installments[0].id,
    amount: 2000,
  });
  return {
    feeType: feeType.data,
    student: student.data,
    plan: plan.data,
    installment: detail.data.installments[0],
    receipt: payment.data.receipt,
  };
};

before(async () => {
  ({ server, baseUrl } = await startServer());
  actor = await financeUser("integrity");
  token = actor.token;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await cleanupTestUsers();
});

test("money helpers round in integer cents, not binary floats", () => {
  assert.equal(toCents("0.1") + toCents("0.2"), 30);
  assert.equal(fromCents(30), 0.3);
  assert.equal(sumCents(["0.1", 0.2, "10.005"]), 1031);
});

test("refunds post to instalments, re-allocate on edit, and reverse on delete", async () => {
  const { feeType, student, plan, installment } = await paidStudent(
    `INT-${Date.now()}`,
  );

  const created = await post("/refunds", {
    studentId: student.id,
    amount: 500,
    reason: "Fee correction",
  });
  assert.equal(created.status, 201);

  let stored = await prisma.feeInstallment.findUnique({ where: { id: installment.id } });
  assert.equal(toCents(stored.paidAmount), 150000);
  assert.equal(stored.status, "PARTIAL");
  assert.equal(
    await prisma.refundAllocation.count({ where: { refundId: created.data.id } }),
    1,
  );

  const updated = await patch(`/refunds/${created.data.id}`, { amount: 300 });
  assert.equal(updated.status, 200);
  stored = await prisma.feeInstallment.findUnique({ where: { id: installment.id } });
  assert.equal(toCents(stored.paidAmount), 170000);

  assert.equal((await deleteJson(`/refunds/${created.data.id}`)).status, 204);
  stored = await prisma.feeInstallment.findUnique({ where: { id: installment.id } });
  assert.equal(toCents(stored.paidAmount), 200000);
  assert.equal(stored.status, "PAID");
  assert.equal(await prisma.refundAllocation.count(), 0);

  await cleanupPaidStudent({ feeType, student, plan });
});

test("admission numbers are unique across different staff accounts", async () => {
  const other = await financeUser("integrity-other");
  const admissionNo = `GLOBAL-${Date.now()}`;
  const { student, plan, feeType } = await paidStudent(admissionNo);

  const duplicate = await post("/students", { admissionNo, name: "Duplicate" }, other.token);
  assert.equal(duplicate.status, 409);

  const availability = await get(
    `/students/admission-number-availability?admissionNo=${encodeURIComponent(admissionNo)}`,
    other.token,
  );
  assert.equal(availability.data.exists, true);

  await cleanupPaidStudent({ feeType, student, plan });
});

test("students with receipts cannot be deleted", async () => {
  const { feeType, student, plan } = await paidStudent(`GUARD-${Date.now()}`);

  const blocked = await deleteJson(`/students/${student.id}`);
  assert.equal(blocked.status, 409);

  await cleanupPaidStudent({ feeType, student, plan });
});

test("successful mutations write a durable audit record", async () => {
  const created = await post("/expenses", { description: "Audited", amount: 10 });
  assert.equal(created.status, 201);

  let record = null;
  for (let attempt = 0; attempt < 20 && !record; attempt += 1) {
    record = await prisma.auditLog.findFirst({
      where: { actorId: actor.id, method: "POST", path: "/expenses" },
      orderBy: { createdAt: "desc" },
    });
    if (!record) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(record);
  assert.equal(record.status, 201);
  assert.equal(record.replay, false);

  await prisma.auditLog.deleteMany({ where: { actorId: actor.id } });
});

test("list endpoints can return bounded pages without changing the default shape", async () => {
  for (let index = 0; index < 3; index += 1) {
    await post("/expenses", { description: `Paged ${index}`, amount: 10 });
  }

  const plain = await get("/expenses");
  assert.ok(Array.isArray(plain.data));

  const page = await get("/expenses?page=1&pageSize=2");
  assert.equal(page.status, 200);
  assert.equal(page.data.items.length, 2);
  assert.equal(page.data.page, 1);
  assert.equal(page.data.pageSize, 2);
  assert.ok(page.data.total >= 3);
});

const cleanupPaidStudent = async ({ feeType, student, plan }) => {
  await prisma.refund.deleteMany({ where: { studentId: student.id } });
  await prisma.receipt.deleteMany({
    where: { installments: { some: { studentFee: { studentId: student.id } } } },
  });
  await prisma.studentFee.delete({ where: { id: plan.id } });
  await prisma.student.delete({ where: { id: student.id } });
  await prisma.feeType.delete({ where: { id: feeType.id } });
};
