import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  cleanupTestUsers,
  createTestUser,
  patchJson,
  postJson,
  startServer,
  uniqueEmail,
} from "./helpers.js";
import prisma from "../src/prisma";

let server;
let baseUrl;
let admin;
let userA;
let userB;
let adminId;
let userAId;
const deviceA = randomUUID();
const deviceB = randomUUID();

const account = async (role, prefix) => {
  const credentials = { email: uniqueEmail(prefix), password: "Device-123!" };
  const created = await createTestUser({ ...credentials, name: prefix, role });
  const login = await postJson(baseUrl, "/users/login", credentials);
  assert.equal(login.status, 200);
  return { id: created.data.id, token: login.data.token };
};

const syncedExpense = (token, device) =>
  fetch(`${baseUrl}/expenses`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-Sync-Operation": randomUUID(),
      "X-Sync-Device": device,
    },
    body: JSON.stringify({ description: `Device ${device.slice(0, 8)}`, amount: 10 }),
  });

const setPolicy = (offlineMode) =>
  patchJson(baseUrl, "/settings/offline", { offlineMode, offlineMaxDays: 7 }, admin.token);

before(async () => {
  ({ server, baseUrl } = await startServer());
  admin = await account("ADMIN", "device-admin");
  userA = await account("FINANCE", "device-a");
  userB = await account("FINANCE", "device-b");
  adminId = admin.id;
  userAId = userA.id;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await prisma.instituteSettings.updateMany({ data: { offlineMode: "ALL_DEVICES", offlineMaxDays: 7 } });
  await cleanupTestUsers();
});

test("sync devices are bound to the signed-in account, not trusted from the header", async () => {
  assert.equal((await setPolicy("ALL_DEVICES")).status, 200);

  const first = await syncedExpense(userA.token, deviceA);
  assert.equal(first.status, 201);
  const bound = await prisma.offlineDevice.findUnique({
    where: { userId_deviceId: { userId: userAId, deviceId: deviceA } },
  });
  assert.ok(bound);
  assert.equal(bound.trusted, false);

  const stolen = await syncedExpense(userB.token, deviceA);
  assert.equal(stolen.status, 409);

  assert.equal((await setPolicy("TRUSTED_DEVICES")).status, 200);
  assert.equal((await syncedExpense(userA.token, deviceA)).status, 403);
  assert.equal((await syncedExpense(userB.token, deviceB)).status, 403);

  const approval = await patchJson(
    baseUrl,
    `/settings/offline/devices/${userAId}/${deviceA}`,
    { trusted: true },
    admin.token,
  );
  assert.equal(approval.status, 204);
  assert.equal((await syncedExpense(userA.token, deviceA)).status, 201);
  assert.equal((await syncedExpense(userB.token, deviceB)).status, 403);

  assert.ok(adminId > 0);
});
