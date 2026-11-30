# Backend setup and security

## Required configuration

Set these variables in the backend environment. Keep real values in an ignored
`.env` file locally or in the hosting provider's secret manager; never commit
secrets.

- `DATABASE_URL`: PostgreSQL connection string.
- `JWT_SECRET`: random secret of at least 32 bytes. Generate one with
  `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
- `CORS_ORIGINS`: comma-separated, exact browser origins allowed to call the
  API, for example `http://localhost:5173` for local Vite development. Set the
  real HTTPS frontend origin in production. Do not include paths or wildcards.
- `TRUST_PROXY_HOPS`: number of trusted reverse-proxy hops; keep `0` unless the
  deployment is behind a proxy, and set it to the verified proxy-hop count when
  hosted.
- `PORT`: optional HTTP port; defaults to `5000`.
- `NODE_ENV=production`: enables HTTPS-only cookies and omits the compatibility
  token from login responses.
- `COOKIE_SAMESITE`: optional override for the session cookie (`Lax` by
  default). Use `None` only when the frontend is on a different HTTPS site and
  cookies are `Secure`.
- `COOKIE_SECURE`: set to `false` only for local HTTP testing. Production
  defaults to secure cookies.
- `REQUIRE_PRIVILEGED_MFA`: production requires `ADMIN` and `FINANCE` accounts
  to enroll in TOTP before accessing financial routes. Set to `false` only for
  a controlled migration window; set to `true` to force it in non-production.

The API uses Helmet security headers, exact-origin CORS, 12-character minimum
passwords, admin-only account management, and a login limit of 10 failed
attempts per 15 minutes. The counter is stored in PostgreSQL, so it still works
across multiple API instances. Successful authenticated changes write a
metadata-only `AuditLog` row; keep that table inside the protected backup and
retention policy.

## Sessions and multi-factor authentication

- Signing in sets `jahan_session`, an `HttpOnly`, `SameSite=Lax` cookie. The
  browser never stores a bearer token. Non-production login responses include
  a token only for API clients and the automated test suite.
- When an enrolled account signs in, the API returns a five-minute challenge
  token. No session is issued until a current TOTP code or unused recovery code
  is submitted to `POST /users/mfa/verify`.
- Setup is self-service under **Settings → Two-factor authentication**. The
  API returns an `otpauth://` URI, eight single-use recovery codes, and
  invalidates all existing sessions on enrollment or disablement.
- With `REQUIRE_PRIVILEGED_MFA` enabled, `ADMIN` and `FINANCE` accounts receive
  a restricted enrollment cookie and are routed to `/mfa-setup`. That cookie
  can only read `/users/me`, call the MFA endpoints and log out; financial and
  account-management routes return `403` until enrollment completes.

## Database migration

After setting `DATABASE_URL`, apply the migrations and regenerate the Prisma
client before starting the updated API:

```powershell
npx prisma migrate deploy
npx prisma generate
```

Recent migrations add:

- `20261130120000_financial_integrity`: `RefundAllocation`, `AuditLog`,
  `LoginAttempt`, cent-safe refund constraints, global admission uniqueness and
  financial-history guards.
- `20261130130000_device_binding`: a unique `OfflineDevice.deviceId` so a sync
  identifier cannot be reused across accounts. Ambiguous legacy duplicates are
  removed when the migration runs.
- `20261130140000_mfa`: `mfaEnabled`, `mfaSecret` and hashed recovery codes on
  `User`.

Existing fee plans keep a `NONE` discount by default. A fee-plan discount can
be a percentage or fixed amount and is applied once to the whole plan before
installments are generated. Plan discounts cannot be changed after payments
have been recorded.

The offline sync migration adds `SyncMutation`, which stores operation results
for safe retries and the revisions used to detect stale offline edits. Keep
this table with the other application tables when backing up or restoring.

## Money, reporting and pagination

- Money is calculated in integer cents. Receipts, refunds, salary payments,
  expenses, dashboards and reports no longer accumulate binary floating-point
  error.
- Refunds use explicit allocation rows. Editing or deleting a refund reverses
  the exact instalment postings instead of guessing a new total.
- Admission numbers are globally unique. Students with receipts, refunds or
  paid instalments cannot be deleted; deactivate or correct records instead.
- List endpoints accept `?page=1&pageSize=50` for bounded responses. Without
  those parameters, the original array response shape is preserved.

## Account and offline controls

- Deactivate departing accounts from **Users**. Institute records keep their
  original owner IDs, and the database prevents deleting an account that still
  owns records. An administrator can reactivate the account when needed.
- Password changes, administrator resets, MFA enrollment/disablement and
  account deactivation revoke old sessions. A disconnected browser learns about
  revocation when it reconnects or its locally authorized window expires.
- In **Settings → Offline access**, administrators can approve individual
  registered browsers, disable downloads, and set a retention window of one to
  seven days. Existing installations start with all signed-in devices enabled.
  A sync device header is a claim: the server binds it to the signed-in account
  and checks the current policy on every write.
- Cached records and queued change bodies are encrypted in the browser with
  AES-GCM. The non-extractable key lives in that browser profile; v1 plaintext
  snapshots are discarded on upgrade. Pending changes remain on the device so
  the same user can upload them after signing in online.
- Offline writes detect conflicts against the actual records changed and any
  financial dependencies checked by the operation. Changes captured before the
  upgrade retain the older, conservative module check.

## Verify releases and restores

GitHub Actions runs the backend integration suite against an isolated PostgreSQL
database, checks frontend lint, tests and build, verifies the running release,
and restores a sample backup into a separate database. For local integration
tests, use a migrated database with a separate `test` component in its name,
such as `jahan_test`. Tests reject other database names and remove their own
fixtures.

Set `JAHAN_RELEASE_SHA` to the full Git commit SHA for both the frontend build
and the API process. Apply database migrations before starting the new API.
After deployment, check the actual frontend and API URLs:

```text
node scripts/verify-release.mjs FRONTEND_URL API_URL FULL_COMMIT_SHA
```

The API URL may include a proxy prefix such as `/api`. The check reads the
frontend release manifest and confirms the API can read the migrated database.

For a recovery drill, use an approved backup and restore it to a newly created,
isolated database. Use a PostgreSQL client compatible with the source server
and a preconfigured service name or credentials from the hosting provider:

```text
pg_dump --dbname=service=jahan_source --format=custom --file=jahan.dump
pg_restore --dbname=service=jahan_restore_test --exit-on-error --no-owner --no-privileges jahan.dump
```

Compare key totals and record counts with the backup snapshot, start a staging
API against the restored database, and record the backup age and time to
restore. Keep backup files outside source control and restrict access to them.
For a real recovery, rotate `JWT_SECRET` before reopening the restored API so
sessions issued after the backup cannot come back into use. Reconcile financial
entries and pending offline work against the recovery point.

## Production checklist

- Use paid hosting suitable for real student and financial data, with managed
  PostgreSQL, TLS, automated backups, and a tested restore procedure.
- Rotate the development admin password and any credentials used during setup;
  use unique accounts and least-privilege permissions.
- Keep `REQUIRE_PRIVILEGED_MFA` enabled. Store recovery-code handover in a
  sealed procedure and have a second administrator available for lockouts.
- Store secrets only in the provider's secret manager. Configure exact CORS
  origins, trusted proxy hops, secure cookies and log retention/alerts.
- Apply migrations deliberately and verify backups before deploying changes.
