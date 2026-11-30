# Jahan FMS frontend

React + Vite client for institute administration: classes, students, fee plans,
receipts, refunds, staff salaries, expenses, reports, role-based access and
offline capture.

## Local development

```powershell
npm ci
npm run dev
```

The dev server proxies `/api` to `http://localhost:5000`. Set `VITE_API_URL`
only when the API is served from a different origin; the production backend must
list that exact origin in `CORS_ORIGINS`.

```powershell
npm run lint
npm test
npm run build
```

`npm test` runs Vitest in jsdom. It covers cookie-session requests, the legacy
token migration, the MFA challenge and enrollment UI states, encrypted IndexedDB
storage, and the v1 plaintext-snapshot upgrade path.

## Sessions and account security

The session is an `HttpOnly` cookie set by the API. The browser stores only a
plain user id so offline snapshots have a stable owner; it never stores a bearer
token. Legacy tokens found during upgrade are discarded after their user id is
migrated.

Enable two-factor authentication under **Settings → Two-factor authentication**.
The code can come from any TOTP authenticator app; recovery codes are shown once
and each works a single time. In production, `ADMIN` and `FINANCE` accounts are
sent to `/mfa-setup` until enrollment is complete.

## Offline access

Sign in online on the browser and device you plan to use offline. The production
build downloads the app and the main lists your account can access. Open any
record details or reports you need while online to download them too. Offline
reports show the last downloaded results for the same filters.

You can submit student, class, staff, fee, refund, salary, expense and institute
profile changes offline. The **Saved changes** panel shows what is stored in
this browser. New records get their database IDs and official receipts or
vouchers after sync, so changes that depend on those records can follow once
they sync. User accounts, access settings and passwords require a connection.

Keep the app open or reopen it on the same browser to sync. If your session has
expired, sign in again with the same account. The server checks each submission
for permissions, validity and changes from other devices. When a change needs
review, open its saved details, check the latest records and re-enter the change.
Use **Refresh records** after sync to load the updated details on the current
page.

Downloaded institute records and pending change bodies are encrypted with
AES-GCM. The non-extractable key is kept in this browser profile, and plaintext
snapshots from the earlier offline format are discarded on upgrade. Use a
trusted managed browser profile and avoid clearing site data while changes are
pending. Signing out clears downloaded records for the signed-out account and
keeps its pending submissions available after signing in again.

Administrators can limit downloads to approved browsers and choose a retention
window in **Settings → Offline access**. Sync device identifiers are bound to the
signed-in account on the server; a browser cannot inherit another account's
approved device. Changes to the policy are picked up when a browser reconnects.
Revoking download access clears downloaded records and preserves pending
submissions for the same account to sync online.

## Deployment

Host the production build over HTTPS. Serve `service-worker.js` and generated
assets from the frontend origin, and configure navigation routes to serve
`index.html`. Route pages are lazy-loaded; the initial bundle only includes the
shell and navigation.

Deploy the backend migration and updated API before publishing the frontend
build. The backend must run with `NODE_ENV=production`, secure cookies and an
exact `CORS_ORIGINS` entry for this frontend.
