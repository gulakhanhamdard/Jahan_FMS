# Jahan FMS

Institute management system for students, classes, fee collection, receipts,
refunds, staff salaries, expenses, reports and role-based access. The frontend
supports encrypted offline capture with server-verified sync.

- [Backend setup and security](backend/README.md)
- [Frontend setup and offline/MFA behavior](frontend/README.md)
- [Budget estimate and assumptions](docs/BUDGET.md)
- [CI verification workflow](.github/workflows/verify.yml)

## Quick verification

Use a migrated PostgreSQL database whose name contains `test` for integration
tests.

```powershell
# Backend (from ./backend)
$env:DATABASE_URL = ((Get-Content .env | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1) -replace '^DATABASE_URL=','') -replace '/fms_database','/fms_test'
npx prisma migrate deploy
npx prisma generate
npm test

# Frontend (from ./frontend)
npm ci
npm run lint
npm test
npm run build
```

Production needs `NODE_ENV=production`, HTTPS, exact `CORS_ORIGINS`, secure
cookies, managed PostgreSQL backups, and `REQUIRE_PRIVILEGED_MFA` enabled.
