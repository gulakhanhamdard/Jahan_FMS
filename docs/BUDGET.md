# Jahan FMS budget estimate

All figures are in USD. They assume a single paid institute, one PostgreSQL
database, one web frontend, and role-based access for Admin, Finance, Teacher
and Student accounts.

## Defensible range

| Scope | Low | Recommended | High |
| --- | ---: | ---: | ---: |
| Finish production rollout from the current hardened codebase | $5,000 | $9,000 | $16,000 |
| Full production-ready system if rebuilt from scratch | $35,000 | $55,000 | $96,000 |
| Annual hosting, backups and routine maintenance | $9,000 | $15,000 | $29,000 |

The recommended rollout figure is roughly **50–70 hours at $110–$160/hour**.
It covers deployment configuration, final review of migrations, production MFA
enrollment for existing privileged accounts, operator training, a backup
restore drill, and a short warranty period. It does not rebuild features that
are already implemented.

## Full-build breakdown

| Phase | Hours | Cost at $100–$160/hour |
| --- | ---: | ---: |
| Discovery, data model and acceptance criteria | 20–40 | $2,000–$6,400 |
| UI/UX and design system | 30–60 | $3,000–$9,600 |
| Backend, Prisma schema, permissions and APIs | 100–160 | $10,000–$25,600 |
| Frontend pages and dashboards | 90–140 | $9,000–$22,400 |
| Offline/PWA capture and conflict resolution | 30–60 | $3,000–$9,600 |
| Security, MFA, audit, money correctness and rate limiting | 30–50 | $3,000–$8,000 |
| Automated tests, CI and release verification | 30–50 | $3,000–$8,000 |
| Deployment, migration, training and documentation | 20–40 | $2,000–$6,400 |
| **Total** | **350–600** | **$35,000–$96,000** |

A 450-hour engagement at a blended $120/hour gives a practical planning figure
of **about $54,000** for a complete, production-ready build.

## What is already covered

The current codebase already includes the expensive correctness and security
work that is often skipped:

- integer-cent money math across fees, receipts, refunds, salaries, expenses,
  reports and dashboards;
- an explicit refund allocation ledger so edits and deletions reverse exact
  instalment postings;
- globally unique admission numbers and deletion guards for students and staff
  with financial history;
- durable audit records, a shared PostgreSQL login throttle and precise error
  messages;
- `HttpOnly` cookie sessions, TOTP enrollment, five-minute login challenges,
  one-time recovery codes, and forced enrollment for privileged roles in
  production;
- AES-GCM encrypted offline records and queued writes, device-to-account
  binding, replay-safe sync and stale-change conflict detection;
- opt-in pagination that preserves the original response shape;
- 122 backend integration tests, 9 frontend tests, and CI checks for lint,
  tests, build, release smoke test and backup restore.

That hardening is roughly **70–110 hours** of specialist work on its own. It is
the reason the remaining rollout estimate is much lower than a fresh build.

## Annual operating cost

| Item | Monthly | Annual |
| --- | ---: | ---: |
| Managed PostgreSQL (2–10 GB, daily backups) | $40–$150 | $480–$1,800 |
| Web/app hosting with TLS and CDN | $20–$150 | $240–$1,800 |
| Logging, monitoring and alerting | $20–$100 | $240–$1,200 |
| Routine maintenance, 6–12 h/month at $100–$160 | $600–$1,920 | $7,200–$23,040 |
| **Total** | **$680–$2,320** | **$8,160–$27,840** |

Use the upper end if the institute needs a dedicated database instance, offsite
backup storage, or faster support response.

## Assumptions

- 50–500 students, 5–25 staff, and up to three browsers per user.
- One institute and one currency. Kabul-local date boundaries are used for
  finance reports.
- Staff use their own accounts; shared credentials are prohibited.
- Deployment is HTTPS with exact-origin CORS, secure cookies and a supported
  PostgreSQL backup schedule.
- Existing data is entered through the UI or imported from a clean spreadsheet.
- No payment gateway, SMS gateway, accounting integration, native mobile app or
  multi-branch hierarchy is included.

## Common add-ons

| Add-on | Estimate |
| --- | ---: |
| SMS/email notifications and password reset delivery | $500–$2,000 setup + $50–$300/month |
| Payment gateway integration and reconciliation | $2,000–$6,000 |
| Legacy paper/Excel data import and clean-up | $1,000–$5,000 |
| Multi-branch or multi-currency support | $5,000–$15,000 |
| Independent security review or penetration test | $2,000–$8,000 |

## Suggested payment milestones

1. **Discovery and sign-off — 15%.** Confirm roles, fee rules, report formats
   and acceptance criteria.
2. **Core delivery — 35%.** Backend, frontend and role-based access working in
   staging.
3. **Security and verification — 25%.** MFA, offline controls, audit, tests and
   CI green; restore drill recorded.
4. **Go-live and training — 15%.** Production migration, admin accounts, MFA
   enrollment and staff training.
5. **Warranty holdback — 10%.** Released after 30 days of stable production
   operation.

## Why this is not a $1,000 job

The system stores fee collections, refunds and salary records. A floating-point
rounding bug, a replayed offline write, a reused device id, or an unaudited
deletion can create real financial loss and disputes. The estimate includes the
controls needed to detect and reverse those mistakes, plus a way to restore a
verified backup. A cheaper build can be a prototype, but it should not be sold
as a system of record for a paying institute.
