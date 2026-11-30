import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanupTestUsers,
  createTestUser,
  getJson,
  postJson,
  startServer,
  uniqueEmail,
} from "./helpers.js";
import { generateTotp } from "../src/utils/mfa";
import { loginRateLimit } from "../src/routes/user.router";

let server;
let baseUrl;
let token;
let mfaToken;
let secret;
let recoveryCodes;
const credentials = {
  email: uniqueEmail("mfa-user"),
  password: "Mfa-Password-123!",
};

const signIn = () => postJson(baseUrl, "/users/login", credentials);

before(async () => {
  ({ server, baseUrl } = await startServer());
  loginRateLimit.resetKey("127.0.0.1");
  await createTestUser({ ...credentials, name: "MFA User", role: "FINANCE" });
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await cleanupTestUsers();
});

test("MFA enrollment requires a live code and invalidates the pre-enrollment session", async () => {
  const login = await signIn();
  assert.equal(login.status, 200);
  token = login.data.token;

  const setup = await postJson(baseUrl, "/users/mfa/setup", {}, token);
  assert.equal(setup.status, 200);
  assert.match(setup.data.otpauth, /^otpauth:\/\/totp\//);
  secret = setup.data.secret;

  const badEnable = await postJson(baseUrl, "/users/mfa/enable", { code: "000000" }, token);
  assert.equal(badEnable.status, 400);

  const enabled = await postJson(
    baseUrl,
    "/users/mfa/enable",
    { code: generateTotp(secret) },
    token,
  );
  assert.equal(enabled.status, 200);
  assert.equal(enabled.data.recoveryCodes.length, 8);
  recoveryCodes = enabled.data.recoveryCodes;

  const stale = await getJson(baseUrl, "/users/me", token);
  assert.equal(stale.status, 401);
});

test("login issues a short-lived challenge until the code is verified", async () => {
  const challenged = await signIn();
  assert.equal(challenged.status, 200);
  assert.equal(challenged.data.mfaRequired, true);
  assert.equal(challenged.data.token, undefined);
  mfaToken = challenged.data.mfaToken;

  const wrong = await postJson(baseUrl, "/users/mfa/verify", {
    mfaToken,
    code: "000000",
  });
  assert.equal(wrong.status, 401);

  const verified = await postJson(baseUrl, "/users/mfa/verify", {
    mfaToken,
    code: generateTotp(secret),
  });
  assert.equal(verified.status, 200);
  token = verified.data.token;

  const profile = await getJson(baseUrl, "/users/me", token);
  assert.equal(profile.status, 200);
  assert.equal(profile.data.user.mfaEnabled, true);
});

test("recovery codes work once and cannot be reused", async () => {
  const first = await signIn();
  const second = await signIn();
  const recovery = recoveryCodes[0];

  const used = await postJson(baseUrl, "/users/mfa/verify", {
    mfaToken: first.data.mfaToken,
    code: recovery,
  });
  assert.equal(used.status, 200);

  const replay = await postJson(baseUrl, "/users/mfa/verify", {
    mfaToken: second.data.mfaToken,
    code: recovery,
  });
  assert.equal(replay.status, 401);
});
