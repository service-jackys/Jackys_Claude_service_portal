# Build Status

**Updated:** 2026-12-21
**Repository:** `https://github.com/service-jackys/Jackys_Claude_service_portal`
**Branch:** `main`
**Latest committed baseline:** Modification #418 (see `modification.md`)

Phase0 through Phase5 are complete, committed, and pushed to `origin/main`. Phase5
(service-operations parity) landed incrementally through the day-to-day changes tracked in
`modification.md` rather than as one declared milestone — see that file for the change-by-change
detail; this page only summarizes phase-level status.

**For anything more recent than a phase-level summary, `modification.md` is the current,
authoritative record — it's updated after every change. This file and `DEVELOPMENT_PLAN.md` are
only refreshed at phase boundaries.**

## Since September 2026 (summary, 21 Dec 2026)

This page is still phase-level. The change-by-change record is `modification.md` (mods #23 to #418) and the Admin > Changelog page. Main areas added after the September baseline:

- **Revenue Service Dashboard and billing engine:** portal-owned billing rules (the master workbook is no longer relied on), Compare with Excel with a "Why:" line for the daily trip cap, clubbed jobs (one invoice, several salesmen: split of the delivery fee and transport, Reports > Clubbed jobs, "Clubbed job" in Delivery + Installation New job), shared compact style tokens.
- **Fridge and freezer pricing:** Admin-set large-fridge cut-off (live 500 L), fridge capacity from the Stock Master, freezers follow the fridge capacity rule (preview before Apply), Rate card in three tabs. All Rate card prices are VAT-inclusive.
- **Service type per model:** service type (SDA, MDA Standard, MDA Built-in, Gas charging, AC) mandatory on every job, model master built from user entries, review on the portal-wide notification bell, Re-apply charges preview. Jobs with an issued tax invoice are never changed (credit notes are not built).
- **Job workflow:** step layouts for long forms (Admin > Form layouts), job card and quotation link (Out Warranty only), walk-in multi-unit job card, appointment messages with the Out Warranty note, and Delivered jobs opening as read-only steps.
- **TAT engine:** working-day turnaround (Sundays and UAE holidays skipped), WIP-only clock, On hold board, date and remark when leaving a pending status, migrated jobs excluded (Admin > Masters > TAT).
- **Tasks and ROI:** linked tasks (grouped in the List view), click-to-sort headings, weekly ROI email left pane and column widths.
- **Leave planner (Records):** yearly annual leave for service center staff, Service staff master, limit per team role, own-leave permission.
- **Petty cash (Records):** monthly vouchers (1 or 2 a month), receipts and TRN, cash received confirmation with difference handling, order Receiver, Dept. Head, Accounts verifies, Management approves, Accounts releases; bell notifications for every step; printed voucher in the portal print style.
- **Latest migration:** 132 (`132_petty_cash_accounts_verify.sql`).

Not built or still open: credit notes for issued tax invoices, REPAIR-MATERIAL plug rows and Stock Master entry, "Mark delivered" in Scan a unit box, Service Budget 2027 live-data job, go-live cleanup (remove Compare with Excel and other workbook screens), production authentication and cutover.

## Overall status

**Foundation, PostgreSQL persistence, complaint workflow, scheduling/technician operations, the
staff and public web UI, and service-operations parity (job cards, inspections, quotations,
attachments, print views, warranty approvals, dashboard) are all implemented and in day-to-day
use locally. Local PostgreSQL verification has passed with Docker Desktop and PostgreSQL 16.**

## Capability status

| Area                             | Status      | Notes                                                               |
| -------------------------------- | ----------- | ------------------------------------------------------------------- |
| Repository and GitHub remote     | Complete    | `main` pushed to `service-jackys/Jackys_Claude_service_portal`      |
| Express TypeScript API shell     | Complete    | API root, health, errors, security headers                          |
| Local development authentication | Complete    | DB-backed as of Modification #20; dev-only, not Supabase production |
| OpenAPI and Swagger              | Complete    | Explicit local flag; disabled in production                         |
| PostgreSQL client                | Complete    | Uses `DATABASE_URL`                                                 |
| Migration runner                 | Complete    | Advisory lock, ordered files, SHA-256 checksums, rollback           |
| Initial PostgreSQL schema        | Implemented | Migration `001_initial_schema.sql`                                  |
| PostgreSQL integration tests     | Implemented | Requires reachable PostgreSQL; skips when unavailable               |
| Docker Compose configuration     | Present     | PostgreSQL 16 service on port 5432                                  |
| Local PostgreSQL execution       | Complete    | Docker PostgreSQL 16 healthy; migrations and integration tests pass |
| Supabase Auth                    | Not started | Reserved for staging/production                                     |
| Complaint API                    | Complete    | Public submission, inbox/detail, notes, status, history, audit      |
| Customer/branch master API       | Complete    | Protected CRUD, filtering, pagination, and audit events             |
| Technician API                   | Complete    | Protected CRUD, availability replacement, locking, and audit        |
| Appointment API                  | Complete    | Transactional linkage, assignment, status, history, audit, and ICS  |
| Draft scheduling                 | Complete    | Idempotent drafts and atomic promotion with retry-safe results      |
| Phase5 job-card backend          | Complete    | Lifecycle, history, finalization locks, audit, queue API, contracts |
| Phase5 job-card web workspace    | Complete    | Protected queue/detail UI, including create-from-quotation          |
| Quotations, inspections          | Complete    | Records + staff UI                                                  |
| Job-card attachments             | Complete    | Private storage, size/MIME validation, audit events                 |
| Out-of-warranty approval flow    | Complete    | Customer-facing approval link (`apps/web/src/approve.html`)         |
| Operational dashboard            | Complete    | Interactive summary across complaints/appointments/job cards/etc.   |
| Production web UI                | Complete    | Phase4 web journeys + Phase5 workspace both complete                |
| Phase6 commercial/pricing        | Not started | AMC, VAS, rate cards, workbook upload — none of this exists yet     |
| Historical import/reconciliation | Not started | Must use authorized exports outside Git                             |
| Supabase production auth         | Not started | Still local dev auth by design; see Phase 8                         |
| Production deployment/cutover    | Not started | Apps Script remains production                                      |

## Verification matrix

| Check                          | Previous result                          | Current action                              |
| ------------------------------ | ---------------------------------------- | ------------------------------------------- |
| `npm run typecheck`            | Passed                                   | Passed after the Phase5 queue endpoint      |
| `npm run build`                | Pending                                  | Run after the Phase5 frontend work          |
| `npm run format:check`         | Pending                                  | New Phase5 files need formatting review     |
| API/OpenAPI tests              | Pending                                  | Contract/OpenAPI checks were added; rerun   |
| Docker availability            | Passed: Docker 29.8.0 and Compose v5.5.1 | Recheck after a workstation restart         |
| PostgreSQL container           | Passed: healthy and running              | Run `docker compose ps`                     |
| Migration first run            | Passed: no pending migrations            | Migration `002` is already applied          |
| Migration second run           | Passed: no-op                            | Expect `No migrations to apply.`            |
| PostgreSQL integration test    | Passed                                   | Scheduling scenario runs against PostgreSQL |
| `npm audit --audit-level=high` | Not verified: network-dependent          | Re-run on an approved network               |

## Required evidence for Phase 1 completion

- Docker Desktop running.
- `docker compose ps` shows PostgreSQL healthy/running.
- `pg_isready` reports accepting connections.
- First migration run applies `001`.
- Second migration run is a no-op.
- `npm test` reports the PostgreSQL integration test passing, not skipped.
- Typecheck, format check, and build pass.

## Phase 0-4 parity fixes — 2026-09-28 (pushed)

Added the B2B/school workflow fields and customer-type taxonomy confirmed missing in
`docs/PARITY_REVIEW_2026-09-28.md` (migration `004_b2b_parity_fields.sql`, contracts, db layer,
appointment/complaint services, and the web UI). Verified in this pass: `npm run typecheck`,
`npm run build`, and `npm run format:check` all pass. **Still needs verification on your machine**:
`npm run db:migrate` against a real database, `npm test` (unit + integration), and `npm run test:e2e` —
the environment this change was made from has no Docker Desktop and a different OS/architecture than
this project's installed native dependencies (`esbuild`), so the test runner itself can't execute there.
Run those on your own machine (per `to_do.md`) before treating this change as fully verified.

While first running the migration on real local data, its remap step tripped over a still-active old
constraint (an ordering bug: the remap `UPDATE`s ran before the old `customer_type` CHECK constraint was
dropped). Fixed in the same migration file: constraints are now dropped first, then data is remapped
(case/whitespace-tolerant, with a safe fallback), then the new constraint is added.

Committed and pushed to `https://github.com/service-jackys/Jackys_Claude_service_portal` on 2026-09-28.

## Current blockers

1. Existing PostgreSQL migration checksum mismatch for `001_initial_schema.sql` (if still present
   in your environment) blocks integration execution; do not bypass validation or delete the
   database volume.
2. `npm audit --audit-level=high` still requires npm registry/network access.
3. Phase 6 (commercial/pricing), historical import/reconciliation, Supabase production
   authentication, and cutover remain unstarted — see Phases 6-9 in `DEVELOPMENT_PLAN.md`.

## Do not do during troubleshooting

- Do not delete the Docker volume.
- Do not modify the migration checksum manually except in the test's controlled checksum test.
- Do not use live customer data.
- Do not commit `.env` or credentials.
- Do not change the production Apps Script deployment.
