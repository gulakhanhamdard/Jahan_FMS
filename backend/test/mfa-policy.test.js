import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanupTestUsers,
  createTestUser,
  startServer,
  uniqueEmail,
} from "./helpers.js";
import { generateTotp } from "../src/utils/mfa";

let server;
let baseUrl;
const finance = {
  email: uniqueEmail("mfa-policy-finance"),
  password: "Policy-Password-123!",
};
const teacher = {
  email: uniqueEmail("mfa-policy-teacher"),
  password: "Policy-Password-123!",
};
const previousFlag = process.env.REQUIRE_PRIVILEGED_MFA;

const request = async (path, { method = "GET", body, cookie } = {}) => {
  const headers = { "Content-Type": "application/json" };
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  return {
    status: response.status,
    data,
    cookie: response.headers.get("set-cookie")?.split(";")[0],
  };
};

before(async () => {
  process.env.REQUIRE_PRIVILEGED_MFA = "true";
  ({ server, baseUrl } = await startServer());
  await createTestUser({ ...finance, name: "Policy Finance", role: "FINANCE" });
  await createTestUser({ ...teacher, name: "Policy Teacher", role: "TEACHER" });
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await cleanupTestUsers();
  if (previousFlag === undefined) delete process.env.REQUIRE_PRIVILEGED_MFA;
  else process.env.REQUIRE_PRIVILEGED_MFA = previousFlag;
});

test("privileged accounts must enroll before reaching financial routes", async () => {
  const login = await request("/users/login", {
    method: "POST",
    body: finance,
  });
  assert.equal(login.status, 200);
  assert.equal(login.data.mfaEnrollmentRequired, true);
  assert.ok(login.cookie);

  const profile = await request("/users/me", { cookie: login.cookie });
  assert.equal(profile.status, 200);
  assert.equal(profile.data.user.mfaSetupRequired, true);

  const blocked = await request("/expenses", { cookie: login.cookie });
  assert.equal(blocked.status, 403);

  const setup = await request("/users/mfa/setup", {
    method: "POST",
    body: {},
    cookie: login.cookie,
  });
  assert.equal(setup.status, 200);
  const enabled = await request("/users/mfa/enable", {
    method: "POST",
    body: { code: generateTotp(setup.data.secret) },
    cookie: login.cookie,
  });
  assert.equal(enabled.status, 200);

  const stale = await request("/users/me", { cookie: login.cookie });
  assert.equal(stale.status, 401);

  const challenged = await request("/users/login", {
    method: "POST",
    body: finance,
  });
  assert.equal(challenged.data.mfaRequired, true);
  assert.equal(challenged.data.mfaEnrollmentRequired, undefined);
});

test("non-privileged roles are not forced into MFA enrollment", async () => {
  const login = await request("/users/login", {
    method: "POST",
    body: teacher,
  });
  assert.equal(login.status, 200);
  assert.equal(login.data.mfaEnrollmentRequired, undefined);
  assert.ok(login.token || login.cookie);
  assert.equal(login.data.user.role, "TEACHER");
});
