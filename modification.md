# Modification tracker (through Phase 5)

Tracks each discrete change made to the service portal going forward, one modification at a
time, up through Phase 5. See `modification_status.html` (open directly in a browser, no server
needed) for the same list as a quick-glance page — keep the two in sync when adding an entry.

Status values used below: **Code complete** (built, typechecked, needs your DB/test step),
**Verified** (you confirmed it works), **Blocked** (waiting on a decision or dependency).

---

## Modification #1 — B2B Branch / School master list on the public complaint form

- **Date:** 2026-09-29
- **Status:** Code complete — needs you to run the migration, import script, and re-test
- **Scope:** Customer complaint portal (`/complaints`)
- **Superseded in part by Modification #2 below** — point 2 in "What changed" (the public
  autocomplete) was removed for a business/privacy reason you raised yourself. Everything else in
  this entry (the master table, the dropdown/field-gating/contact-number changes) still stands as
  described.

### What changed

1. New `b2b_branches` master table, seeded from the sales invoice export you attached (last 365
   days: `Cust_Code`, `Customer`, `Salesman`, `Inv/Del No`) — 567 unique branches, deduplicated by
   `Cust_Code` using each branch's most recent invoice for its name/salesman/last sales order
   number.
   - Seed data: `packages/db/seed/b2b_branches.json`
   - Import script (re-runnable, upserts by `Cust_Code`): `scripts/import-b2b-branches.mjs`
2. ~~The public form's "B2B Branch / School" field is now an autocomplete against that master
   list...~~ **Reverted in Modification #2** — see below. The field is plain free text on the
   public form; matching against the master list moved to an authenticated staff tool instead.
3. Removed "B2B Sales Channel" from the **public form's** Customer type dropdown only. The value
   still exists everywhere else in the system (contracts, DB, other flows) — it just can't be
   self-selected by a customer submitting this form.
4. For a **B2C** customer: "B2B Branch / School", "Site contact person", and "Site contact
   number" are now greyed out (disabled) and cleared when that type is chosen — staff can fill
   them in later on the internal side if ever needed.
5. For a **B2B** customer: "Contact number" is no longer required (the site contact
   person/number already cover reaching someone on site). Still required for B2C.

### Database changes

Migration `010_b2b_branch_master_and_optional_contact.sql`:

- New `b2b_branches` table (`cust_code` unique, `branch_name`, `salesman`,
  `last_sales_order_number`, `last_invoice_date`).
- New `complaints.b2b_branch_cust_code` column (FK to `b2b_branches.cust_code`).
- `complaints.contact_number` and `appointments.contact_number` made nullable (existing CHECK
  constraints only run against non-null values, so they still apply once a number is provided).

### Needs you

1. `npm run db:migrate` (applies migration 010).
2. `node scripts/import-b2b-branches.mjs` (loads the 567 branches — safe to re-run any time the
   invoice export is refreshed; just regenerate `b2b_branches.json` and re-run).
3. `npm run test:e2e` (5 new tests added to `tests/e2e/complaints.spec.ts`) or just
   `npx playwright test tests/e2e/complaints.spec.ts` for a faster check.
4. Manually try `/complaints`: pick B2B and confirm Contact number isn't required and the branch
   field autocompletes against real data; pick B2C and confirm the three fields grey out and clear.

### Known follow-up

See Modification #2's "Known follow-up" below — carried forward, still not started.

---

## Modification #2 — Moved B2B Branch matching behind staff authentication (Option C)

- **Date:** 2026-09-29
- **Status:** Code complete — needs you to re-run the migration check (none new), re-test, and
  manually verify against real data
- **Scope:** Customer complaint portal (`/complaints`) and the internal staff portal's complaint
  detail view

### Why

You raised this yourself right after Modification #1 shipped: the public `/complaints` form's
autocomplete let anyone visiting the page browse the entire 567-branch B2B customer/branch
roster (names, and indirectly which schools/companies are Jacky's customers) with no sign-in
required. That's a real business exposure, not just a UX detail.

You picked **Option C**: keep the public form as plain free text, and give staff an authenticated
tool to match that free text to the master list after the complaint is registered.

### What changed

1. **Public form (`/complaints`)** — the "B2B Branch / School" field is plain free text again. No
   datalist, no `GET /api/public/b2b-branches` call, no `b2bBranchCustCode` in the submitted
   payload. The public `GET /api/public/b2b-branches` endpoint has been removed entirely. The
   tooltip now reads: "Type it if you know it, or leave blank — our service team will confirm it
   against our records."
2. **New staff-only endpoints** (both require sign-in and the `complaints.write` permission):
   - `GET /api/b2b-branches?query=...` — searches the master list by branch name (capped at 20
     results; with no query, returns the first 20 for browsing). Includes the salesman name,
     which is never sent to the public form.
   - `PATCH /api/complaints/{id}/b2b-branch` — links a complaint's typed branch text to a
     specific `Cust_Code` (overwrites the free text with the master list's canonical spelling) or
     unlinks it (`custCode: null`, which only clears the link and leaves the customer's typed
     text alone).
3. **New staff UI** — the complaint detail view (internal portal) now has a "B2B Branch / School
   match" card, visible only for B2B complaints and only to staff with `complaints.write`. It
   shows what the customer typed and whether it's matched yet, a search-as-you-type box against
   the master list, clickable results to link, and a "Clear match" button to unlink.

### Database changes

None new — this reuses the `b2b_branches` table and `complaints.b2b_branch_cust_code` column from
migration 010. If you haven't run that migration and the import script yet (Modification #1's
"Needs you" steps), do those first.

### Needs you

1. If you haven't already: `npm run db:migrate` and `node scripts/import-b2b-branches.mjs` (see
   Modification #1).
2. `npx playwright test tests/e2e/complaints.spec.ts tests/e2e/portal.spec.ts` — 3 new tests cover
   the staff-side search/link/unlink/B2C-hidden behavior; the public-form tests were updated to
   match the reverted free-text field.
3. Manually verify: on `/complaints`, submit a B2B complaint with a typed branch name and confirm
   no network request goes to any branch-listing endpoint. Then, signed in to the staff portal
   with a user who has `complaints.write`, open that complaint and confirm the new "B2B Branch /
   School match" card appears, search finds the branch, linking it updates the displayed text and
   shows "Clear match", and clearing it removes the link but keeps the typed text.

### Known follow-up (tracked, not started)

- Surfacing a linked branch's **Salesman** in the staff Appointment and Service Job Card views
  (carried over from Modification #1 — still not wired).
- `appointments.b2b_branch_cust_code` carry-forward from the complaint when an appointment is
  created isn't wired yet (only the complaint stores the link so far).

---

## Modification #3 — Toast-style notifications for every staff action

- **Date:** 2026-09-29
- **Status:** Code complete — needs your visual/manual check
- **Scope:** Internal staff portal (all workspaces — complaints, appointments, job cards,
  quotations, inspections, attachments, warranty approvals)

### Why

Every staff action (save notes, update status, schedule an appointment, etc.) reported success
or failure through a single banner near the top of the page — and along the way we found it was
hardcoded to the _error_ color even for success messages, so a successful save looked the same
as a failure. On longer pages, staff had to scroll back up to see it at all.

### What changed

- The same feedback element now renders as a floating, colored toast (top-right corner) instead
  of an inline banner — success is green with a check mark, errors are red with an exclamation
  mark, and it's visible immediately without scrolling.
- Success toasts auto-dismiss after 4 seconds; error toasts stay until replaced or the next
  action, since those usually need to be read and acted on.
- Fixed a related bug: appointment reschedule/technician-assignment/status-update **errors**
  were silently swallowed (the message text was set but the element was immediately hidden again)
  — they now display correctly, in red.
- No new elements, no new endpoints — this only changes how the existing `#workspaceMessage` /
  `#authMessage` feedback is presented, so it covers every action across the whole portal at once.

### Needs you

- `npx playwright test` (no test changes were needed for this one — same elements, same text).
- Manually glance through a few actions (save notes, update a status, schedule an appointment)
  and confirm the toast shows top-right, colored correctly, and success ones fade after a few
  seconds.

---

## Modification #4 — Schedule appointment: shows existing data, vertical-tab layout

- **Date:** 2026-09-29
- **Status:** Code complete — needs your manual check
- **Scope:** Internal staff portal, complaint detail view

### Why

Two issues you raised: (1) the Schedule appointment card sat at the bottom of a long, stacked
list of action cards inside the complaint detail, so staff had to scroll past Notes / B2B Branch
match / Update status to reach it; (2) its Sales order no. and B2B Branch / School fields always
showed blank with only a placeholder hint, even when the complaint already had that data.

### What changed

- The complaint's action cards (Notes, B2B Branch match, Update status, Schedule appointment) are
  now a vertical-tab layout — one card visible at a time, selected from a tab list on the left, so
  no more scrolling past cards you're not using.
- Opening a complaint that's **Ready for Scheduling** now lands directly on the Schedule
  appointment tab (since that's the action staff came there to take); otherwise it lands on
  Notes. Switching tabs to link/unlink a B2B branch or save notes no longer jumps you back to the
  default tab afterwards — it keeps you where you were.
- The Schedule appointment card's Sales order no., B2B Branch / School, Site contact
  person/number, and Customer number fields are now pre-filled from the complaint's current data
  (they were always blank before). B2B Branch / School also shows whether it's already matched to
  the master list (Cust_Code) or still needs matching, right there on the Schedule tab.

### Needs you

- `npx playwright test tests/e2e/portal.spec.ts` — one existing test updated (a tab click added
  before the status-update step) and two of the new B2B-linking tests from Modification #2
  updated the same way; no behavior changes to those tests otherwise.
- Manually open a Ready-for-Scheduling complaint that already has a Sales order no. / B2B Branch
  on file and confirm those fields show the existing data, and try switching between the four
  tabs.

### Known follow-up (tracked, not started)

- Item 1 from your last message (separate, non-mixed page views for Complaint inbox / Service
  requests / Appointments / Job cards, with an end-to-end workflow link back from job card →
  appointment → complaint) and item 4 (interactive, visually redesigned dashboard) are both large
  enough to be their own modifications — see modification #5 and #6 (not started yet).

---

## Modification #5 — End-to-end workflow links: Complaint ↔ Appointment ↔ Job card

- **Date:** 2026-09-29
- **Status:** Code complete — needs your manual check
- **Scope:** Internal staff portal — complaint detail, appointment detail, job card detail, job
  card list

### Why

Your item 1: Complaint inbox, Service requests, Appointments, and Job cards were already
separate, non-mixed page views (each is its own workspace panel) — but once a complaint was
scheduled and a job card created, there was no way to trace the chain. The job card list showed
the appointment reference as plain text (not clickable), and there was no way at all to jump from
an appointment back to the complaint it came from, or from a complaint forward to its appointment
or job card.

### What changed

- **Complaint detail** now shows a clickable trail under the status line — "Appointment
  APT-xxxxx" and, once a job card exists, "Job card JBC-xxxxx" — that jumps straight to that
  record's detail in its own workspace.
- **Appointment detail** now shows "Complaint CMP-xxxxx" (linking back) and "Job card JBC-xxxxx"
  (linking forward, once one exists). Also fixed: the detail grid's "Complaint" row was showing
  the complaint's raw internal ID instead of its reference — it now shows the actual reference.
- **Job card detail** now shows both "Complaint CMP-xxxxx" and "Appointment APT-xxxxx" links.
- **Job card list**: the Appointment column is now clickable and jumps to that appointment.
- Backend: appointment records now carry the originating complaint's reference (previously only
  the internal ID), and job card records now carry both the complaint's ID and reference —
  fetched via joins on read, with appointment/job-card summaries also returned alongside a
  complaint's own detail response.

### Needs you

- `npx playwright test tests/e2e/portal.spec.ts` — one new test added
  ("Workflow links across Complaint / Appointment / Job card") that clicks through the whole
  chain and back.
- Manually open a complaint that's been scheduled and has a job card, and click through
  Complaint → Appointment → Job card and back to confirm the links land on the right record.

### Known follow-up (tracked, not started)

- Item 4 from your message — an interactive, visually redesigned dashboard — is modification #6,
  not started yet.
- The Complaint inbox / Service requests list views don't yet show the linked appointment
  reference in the table row itself (only in the detail panel) — could be added as a follow-up if
  useful.

---

## Modification #6 — Interactive, visually redesigned dashboard

- **Date:** 2026-09-29
- **Status:** Code complete — needs your manual check
- **Scope:** Internal staff portal, Dashboard workspace

### Why

Your item 4: the dashboard was a flat grid of plain white number tiles — accurate, but static
and visually flat, with no way to act on what you saw.

### What changed

- Each section (Complaints, Appointments, Service job cards, Quotations & inspections, Warranty
  approvals) now has its own color accent and a small icon badge, and a "Last updated" timestamp
  at the top.
- Tiles now use that color as a left-edge accent, with a hover/focus lift so it's clear they're
  interactive.
- **Every status tile is now clickable** and jumps straight to that record type's workspace,
  pre-filtered to that status — e.g. clicking "Ready for Scheduling" under Complaints opens the
  Complaint inbox already filtered to that status. The Appointments "Today" tile jumps to the
  appointments list filtered to today's date. Keyboard-accessible (Enter/Space work, not just
  click).
- Each section with a status breakdown now also shows a small horizontal bar chart underneath the
  tiles, scaled to the largest count, for an at-a-glance read — built with plain CSS, no charting
  library added.
- No new API calls — everything uses the existing `/api/dashboard/summary` response; still
  renders whatever statuses that endpoint returns rather than a hardcoded list.

### Needs you

- `npx playwright test tests/e2e/phase5-records.spec.ts` — one new test added confirming a status
  tile click lands on the filtered list; the existing tile-rendering test needed no changes.
- Manually open the Dashboard and click a few different status tiles to confirm they land on the
  right filtered list, and glance at the colors/icons/bars.

### Known follow-up (tracked, not started)

- This closes out all four items from your last message. Nothing new queued — let me know what's
  next.

---

## Modification #7 — Fixes from your Playwright test run (56/59 → root-caused)

- **Date:** 2026-09-29
- **Status:** Two of three confirmed and fixed; one could not be reproduced (see below)
- **Scope:** Public complaint form gating, workflow-links test coverage

### Why

You ran the full suite (`npx playwright test` against your live dev server) and got 56 passed,
3 failed. I root-caused each failure by reproducing the exact click sequence from each failing
test in a headless DOM simulation (loading the real `app.js`/`complaints.js`/`index.html`/
`complaints.html` with the same mocked API responses the test uses), so these are confirmed causes,
not guesses.

### What changed

1. **`tests/e2e/complaints.spec.ts:67` (contactNumberRequiredMark stuck hidden) — fixed, real bug.**
   `apps/web/src/complaints.js`'s customer-type gating had a leftover line —
   `if (isB2c) $('#b2bBranchCustCode').value = '';` — referencing an element ID that only exists
   on the **staff** portal (`index.html`), not on the **public** complaint form
   (`complaints.html`). Switching a public-form customer from B2B back to B2C threw a `TypeError`
   partway through the gating function, which aborted it before it could reach the line that
   un-hides the "contact number required" mark. Removed the stray line — it never belonged on the
   public form, since B2B Branch matching to the master list is staff-only (modification #2).

2. **`tests/e2e/portal.spec.ts:2168` (Job card workflow-link chip timeout) — fixed, test bug, not
   an app bug.** My own new "Workflow links" test (modification #5) signs in with a fake mocked
   token, but its route mock didn't cover `GET /api/technicians`. The appointment detail page
   fetches that list in the background (for the reassignment dropdown), and since it wasn't
   mocked, the request fell through to your _real_ dev server, which correctly rejected the fake
   token with a 401 — and the app's normal 401 handling signed the test's staff session out mid-test,
   hiding the whole workspace (including the chip Playwright was about to click). Added the missing
   mock. I checked every other test that opens an appointment detail as an admin-style user and
   confirmed they already mock `/api/technicians` — this was isolated to the one new test.

3. **`tests/e2e/portal.spec.ts:1877` (`#unlinkB2bBranchButton` visible when it should be hidden) —
   fixed, real (and previously unreported) CSS bug.** You re-ran the suite and this one failed
   again, exactly the same way -- which ruled out my first guess (a flaky full-suite timing
   issue). The error log was the giveaway: Playwright's own DOM snapshot showed
   `<button hidden="" ... >` and _still_ reported it as visible. `.button` (in both
   `index.html` and `assets/landing/brand.css`) sets `display: inline-flex`, and CSS's cascade
   rule is that any normal author declaration beats the browser's built-in
   `[hidden] { display: none }` rule, _regardless of specificity_. So setting
   `element.hidden = true` on any button did nothing visually unless something else also hid it.
   This codebase already knew about that exact trap and had fixed it, selectively, for
   `.notice`, `.auth-panel`, `.dashboard-link`, `.detail-panel`, `.detail-actions` and
   `.workflow-links` (each has its own `[class][hidden] { display: none; }` override) -- `.button`
   was simply never added to that list. Added `.button[hidden] { display: none; }` in both
   stylesheets. This is a systemic fix: it was silently affecting _every_ button anywhere in the
   app that gets shown/hidden via `.hidden = true/false` (this one just happened to be the one a
   test caught), so this closes a real, previously-invisible visual bug, not just the test.

### Needs you

- `npx playwright test` — full re-run to confirm all 59 pass now.
- Worth a quick visual skim of a few screens where buttons get shown/hidden (e.g. Unlink/Clear
  match, Create job card, Download ICS) to confirm nothing looks different now that hiding
  actually hides them -- the fix should make things _disappear_ that may have been sitting there
  visibly doing nothing before.

### Addendum (2026-09-29, same day) — one more test failure after the CSS fix

Your next full re-run passed all the previously-failing tests (the CSS fix above was correct and
did fix `portal.spec.ts:1877`), but surfaced a _different_, pre-existing test:
`portal.spec.ts:425` ("lists, filters, and opens appointment details with history") failed with a
wrong `from` date. Not a new regression from anything in this session — `loadAppointments()`
always fires a second background request afterward (`loadCalendar()`, for the month-view grid)
against the same `/api/appointments` endpoint, using the padded start/end of the _current real
calendar month_ rather than the filter dates you typed. The test grabbed "whichever request
happened last" to check the filter, which only worked by coincidence when the calendar's computed
grid start happened to match the filter's start date — and stopped lining up as the real date
moved on. Fixed the test to find the request that actually carries the applied filter dates
instead of assuming it's the last one. Not an app bug; no app code changed for this one.

### Known follow-up (tracked, not started)

- None — this closes out the test-failure report. Let me know what's next.

## Modification #8 — Daily technician cap (no more appointment time), Salesmen / Sales Channel master data, fresh-test DB wipe

- **Date:** 2026-09-29
- **Status:** Partially complete — backend/DB/contracts/frontend for items 1, 3 (salesman only)
  and 4 done; two large pieces (item 2, item 3's branch/sales-order picker, and a technician
  management page) are explicitly **not started** — see "Known follow-up" below.
- **Scope:** DB schema, contracts, API, staff portal frontend

### Why

Your message asked for four things in one batch: (1) replace appointment scheduling with a
per-technician daily cap (admin-changeable, default 10) instead of a specific time, and remove
appointment time everywhere; (2) let staff create appointments directly from an email/request,
the same way the public complaint form works; (3) fix the Schedule appointment form so Sales
order no. / B2B Branch fields (and a new Salesman field) pick from real master-list data instead
of free text; (4) let job cards record a Salesman and a new super-admin-managed Sales Channel.
You confirmed: wipe all transactional data now, build a dedicated Salesmen master table, and
build a technician management page.

### What changed

**Item 1 — daily cap, no time (done, backend + frontend):**

- `technicians` gained `max_appointments_per_day` (default 10, admin-changeable via
  `PATCH /api/technicians/{id}`). `appointments.appointment_time` is dropped entirely — the
  column, its indexes, and every place that read or wrote it (contracts, DB queries, the ICS
  calendar-file generator, the Schedule appointment form, the reschedule form, the calendar grid,
  appointment/job-card detail views, and the whole test suite).
- Scheduling and rescheduling now check "has this technician already got
  `max_appointments_per_day` appointments on this date" instead of a time-window/exact-time
  conflict. Hitting the cap surfaces as a clear message wherever a 409 already shows up (the
  Schedule appointment card and the Reschedule card): _"Assignment limit for the day reached:
  <name> already has X of Y appointments on <date>."_
- The appointment calendar file download (`.ics`) now produces an all-day event instead of a
  timed one.
- **Not done:** an admin-facing technician management page (create/edit technicians, including
  the daily-cap field, from the UI). Today that field can only be set via the API directly
  (`PATCH /api/technicians/{id}` with `maxAppointmentsPerDay`) — there's no screen for it yet.

**Items 3 & 4 — Salesmen / Sales Channel master data (done, backend; partial, frontend):**

- New `salesmen` and `sales_channels` tables (`name`, `active`), each with its own
  read/write permission pair — write is admin-only for both, matching how Sales Channel was
  asked for ("super admin option"). `salesmen` is seeded from the salesman names already on file
  in the B2B branch master list, so the dropdown isn't empty on day one; `sales_channels` starts
  empty — you add entries yourself before end-to-end testing, as you said you would.
- New `GET/POST /api/salesmen` and `GET/POST /api/sales-channels` endpoints.
- The Schedule appointment form gained a **Salesman** dropdown (feeds `appointments.salesman`).
  Both job-card panels (create-from-appointment and edit) gained **Salesman** and **Sales
  channel** dropdowns (feed `service_job_cards.salesman` / `sales_channel`); creating a job card
  from a completed appointment now pre-fills Salesman from the appointment automatically.
- **Not done:** the Schedule form's Sales order no. / B2B Branch / School fields are still plain
  text — you asked for these to show and pick from the real table data too (the B2B branch part
  is very achievable, reusing the same master-list search already built for staff to match a
  complaint's branch — see modification #2). Ran out of scope for this pass.
- No admin screen to add/deactivate salesmen or sales channels either — same gap as technicians
  above; use the API directly for now (`POST /api/salesmen` / `POST /api/sales-channels`).

**Item 2 — staff-created appointments from an email/request — not started at all.** This needs
its own staff-facing intake form (like the public complaint form, but internal) that also links
to the branch/invoice master data and flows into job-card creation the way an appointment
scheduled from a complaint already does. Flagging it clearly rather than rushing a half version.

**Fresh-test DB wipe:** a one-time migration truncates every transactional table (complaints,
appointments, job cards, quotations, inspections, warranty approvals, customers, branches, audit
log, draft schedules, reference counters, legacy references, import batches) and leaves your
master data alone (profiles/roles/permissions, technicians, B2B branches, the new salesmen/sales
channels). This only runs once, the next time you run the migrator.

**Along the way, found and fixed two real bugs this change would otherwise have introduced:**
`packages/db/src/job-cards.ts` was still selecting `appointments.appointment_time` in its main
query (would have crashed every job-card list/detail fetch with a Postgres "column does not
exist" error the moment the migration ran), and the job-card create/update service was missing
the new `salesman`/`salesChannel` fields entirely (a TypeScript compile error I caught before it
shipped). Both fixed as part of this same change.

### Needs you

- **Run the migration** (`npm run db:migrate`) — this applies the schema changes _and_ the
  one-time data wipe, so make sure that's really what you want before running it.
- **Add your Sales Channel entries** before testing job-card creation with that dropdown (it
  starts empty on purpose).
- Restart `npm run dev` and re-run `npx playwright test` — I've updated every test file that
  referenced appointment time (`portal.spec.ts`, `phase4-scheduling.spec.ts`,
  `phase5-records.spec.ts`, `contracts.test.ts`, `tests/integration/*.test.ts`) to match, but I
  could not actually run the suite myself from this side (same `esbuild`/Windows-binary
  limitation as before), so this first real run is the actual check.
- A technician's daily cap and new salesmen/sales channels can only be managed via direct API
  calls until the admin screens below are built.

### Known follow-up (tracked, not started)

- Item 2: staff-facing "create appointment from email/request" intake page.
- A technician management page (create/edit, including the daily-cap field).
- An admin page (or reuse of one) to add/deactivate salesmen and sales channels from the UI.
- Schedule appointment form: turn Sales order no. / B2B Branch / School into real
  pickers against the master data (B2B branch part can reuse modification #2's search).

## Modification #9 — Technician management page, B2B branch / Sales order picker, LAN-access fix

- **Date:** 2026-09-29
- **Status:** Complete for the three items below. Closes out the "technician management page"
  and "Schedule form branch/sales-order picker" follow-ups from Modification #8.

### What changed

**Technician management page (new):**

- New nav item and workspace panel where an admin/management user can list, create, and edit
  technicians — name, region, phone, email, active flag, and the **daily appointment cap**
  (`maxAppointmentsPerDay`) that Modification #8 added to the schema but left API-only. This was
  the last piece needed to actually change a technician's cap without calling the API by hand.
- Same list/create/edit pattern as the other master-data workspaces already in the app: a table
  of existing technicians with an edit action, and a form underneath that switches between
  "create" and "edit" mode.

**Schedule appointment form — B2B Branch / School + Sales order no. picker (new):**

- The Schedule form's "Sales order no." and "B2B Branch / School" fields were still plain free
  text (flagged as a known gap in #8). They now sit behind a search box that queries the same
  staff B2B-branch master-list search already used on the complaint detail page's "B2B Branch
  match" tab (see Modification #2) — type a few letters of a school/branch name or cust code, pick
  a result, and it fills in the Branch/School name, the Sales order no. (from that branch's last
  known sales order number, when one is on file), and the Salesman dropdown, all from real master
  data instead of typed-in text.
- `packages/db/src/b2b-branches.ts`'s staff search now also returns `lastSalesOrderNumber` so the
  picker has something to prefill.
- Resetting the Schedule form (after submitting, or cancelling) now also clears this search box,
  its results list, and its status message, so a stale search doesn't linger into the next
  appointment you schedule.

**LAN/local-network access fix:**

- While testing over the LAN (`http://192.168.60.154:3100/...`), the portal logo, the public
  site, and `/complaints` all failed to load. Root cause: `helmet()`'s default security headers
  include a Content-Security-Policy with `upgrade-insecure-requests` and an HSTS header — both
  tell the browser to silently retry every request on the page over HTTPS. That's correct once
  this is deployed behind real TLS, but on a plain-HTTP dev/LAN server there's nothing listening
  on HTTPS, so the browser's silently-upgraded requests just fail with nothing served.
- Fixed by keeping the full `helmet()` policy in production, and relaxing just those two
  directives (`contentSecurityPolicy: false, hsts: false`) everywhere else, using the existing
  `isProduction()` check — no behavior change in production.

### Needs you

- Restart `npm run dev` to pick up the LAN-access fix and the new frontend code.
- After restarting, re-test over the LAN using **`http://`, not `https://`**, on port 3100 for
  all three entry points (`/`, `/portal/`, `/complaints`). If a browser still forces `https://`
  after that, it's likely a cached HSTS setting from before the fix — clear site data for that
  address or try a private window.
- Try the new Technician management page: add a technician, edit one's daily cap, confirm it's
  enforced the same way `maxAppointmentsPerDay` already was via the API.
- Try the new Schedule form branch picker: search for a known B2B branch/school, confirm it fills
  Branch/School, Sales order no. (where one exists), and Salesman correctly.

### Known follow-up (tracked, not started)

- Item 2: staff-facing "create appointment from email/request" intake page.
- An admin page (or reuse of one) to add/deactivate salesmen and sales channels from the UI —
  still API-only (`POST /api/salesmen` / `POST /api/sales-channels`).

## Modification #10 — Add teammate logins so your team can test

- **Date:** 2026-09-29
- **Status:** Complete.

### What changed

You asked: you only get one bootstrap token, so how do you create a second admin, or any other
account, so your team can actually test the portal? Bootstrap is (deliberately) a one-time-only
flow that creates exactly one administrator and then locks itself for the life of the running
server — it was never meant to be the way you add teammates.

- New admin-only endpoints: `POST /api/auth/users` (create another local-auth login — name,
  email, password, role) and `GET /api/auth/users` (list the ones created so far). Both require
  the `admin.users` permission, which only the `admin` role has — the same permission your
  bootstrapped account already carries.
- New **Team logins** page in the web UI's protected workspace (same place as Technicians),
  visible only to admins. Add a teammate's name, email, a password you choose, and a role
  (`user` / `sales` / `management` / `admin`); it appears in the list immediately. There's no
  invite email — you share the email/password with them directly.
- Every login created this way also gets a matching `profiles` row in Postgres with the chosen
  role, the same way bootstrap already did for the first admin — so their real permissions come
  from the same roles/permissions system every other account uses, not a shortcut.
- `packages/db/src/profiles.ts`'s `ensureLocalAdminProfile` is now a thin wrapper around a new,
  role-parameterized `ensureLocalProfile`, reused for every role instead of just `admin`.

### Needs you

- Restart `npm run dev` to pick this up.
- Same caveat as the rest of local auth: this list lives in the running server's memory, not the
  database. **Restarting the backend clears every teammate login** (their `profiles` row in
  Postgres stays, but the password does not) — if you restart, sign back in as admin and re-add
  them.
- Sign in as your existing admin account, open **Team logins**, and add one login per teammate
  who needs to test. Give each one a distinct password and the role that matches what you want
  them testing (e.g. `sales` to test scheduling, `admin` if they need full access).

### Known follow-up (tracked, not started)

- No way to edit, deactivate, or remove a teammate login from the UI or API yet — only add and
  list. If someone's role needs to change or an account needs to be revoked, that's still a gap.
- Item 2: staff-facing "create appointment from email/request" intake page.
- An admin page (or reuse of one) to add/deactivate salesmen and sales channels — still API-only.

## Modification #11 — Field hints as tooltips, not permanent text

- **Date:** 2026-09-29
- **Status:** Complete.

### What changed

You flagged that short field-level guidance (like "At least 12 characters. Share it with them
directly." under the Team logins password field) should be a hover/focus tooltip, not text that
sits permanently under the field — and that this should be the convention going forward, not a
one-off fix.

- Added a small reusable tooltip pattern: a "ⓘ" marker next to a field's label, using the native
  `title` attribute (shows on hover, and on focus for keyboard users, via `tabindex="0"` +
  `aria-label`). No new dependency — just a `.field-tip` CSS rule.
- Replaced the Team logins password field's visible hint paragraph with this tooltip.
- Noted as a standing UI convention so future field hints use this pattern instead of visible
  helper text by default.

### Needs you

- Restart `npm run dev` and confirm the Team logins password field shows the "ⓘ" tooltip on
  hover instead of the old text underneath it.

## Modification #12 — Staff-facing "New request" page (item 2)

- **Date:** 2026-09-29
- **Status:** Complete.

### What changed

This closes out item 2 from the original request: a staff-facing way to register a service
request when a customer calls or emails in, instead of the only option being the public request
form.

- New authenticated endpoint `POST /api/complaints` (gated on `complaints.write` -- management,
  sales, and admin already have it). Same validation and the same service function as the public
  `POST /api/public/complaints`, but not rate-limited, and it records which staff profile
  registered the request (`complaint.submitted` audit event now carries `actorProfileId` and a
  `source: 'staff'` vs `'public'` marker).
- New **New request** page in the staff portal (sidebar, same visibility rule as the rest of the
  complaint workflow: `complaints.write`). Same fields as the public form -- customer type, name,
  contact details, address/region, B2B branch/school and site contact fields, product details,
  and the issue description -- with the same conditional rule (contact number not required for a
  B2B corporate account).
- Unlike the public form, staff get a **B2B Branch / School lookup** against the real master list
  (the same search used on the Schedule form and the complaint detail page's B2B match tab) --
  type a few letters, pick a result, and it fills the branch name, customer number, and sales
  order no. together. The public form can only ever offer free text there (see modification.md
  #2), since it isn't authenticated.
- On success, the page shows the new complaint's reference with two actions: **Open in inbox**
  (jumps to the Complaint inbox pre-filtered to that reference) or **Register another**.
- A request registered this way flows through the rest of the app exactly like one submitted
  publicly -- it appears in the inbox, can be scheduled, notated, and turned into a job card the
  same way.

### Needs you

- Restart `npm run dev` and confirm **New request** appears for management/sales/admin logins.
- Register a test request, try the B2B branch lookup, and confirm it appears correctly in the
  Complaint inbox and can be scheduled through to a job card.

### Known follow-up (tracked, not started)

- An admin page (or reuse of one) to add/deactivate salesmen and sales channels -- still
  API-only.
- No edit/deactivate/remove for a teammate login yet -- add and list only (modification.md #10).

## Modification #13 — Edit and deactivate teammate logins

- **Date:** 2026-09-29
- **Status:** Complete.

### What changed

Modification #10 only let an admin add and list teammate logins. You flagged that not being able
to edit or turn one off was a real gap, so:

- New `PATCH /api/auth/users/{id}` (admin-only, `admin.users`), letting an admin change a
  teammate's role and/or turn their login on or off. You can't modify your own account through
  this endpoint (a 409 if you try) -- that's a guardrail against accidentally locking yourself
  out.
- Deactivating someone takes effect everywhere immediately: their bearer token stops working (the
  local-auth session layer now checks `active`, on top of the existing database profile check),
  and they can't log back in while deactivated.
- Their real Postgres `profiles` row is updated too (active flag and/or role), the same record
  every other permission check reads from -- not just an in-memory flag.
- The **Team logins** table now shows each teammate's current status (Active/Inactive), a role
  dropdown with a **Save role** button, and a **Deactivate**/**Reactivate** button per row. Your
  own row shows "(you)" instead of these controls.

### Needs you

- Restart `npm run dev`.
- Try changing a teammate's role and deactivating/reactivating a login; confirm a deactivated
  teammate can no longer sign in or use their existing session.

## Modification #14 — Salesmen & Sales channels admin page

- **Date:** 2026-09-29
- **Status:** Complete for what the backend already supports (add + list only).

### What changed

Closes the last "known follow-up" item carried since modification #8: there was no UI for
managing the Salesman and Sales Channel master lists that feed the Schedule form and job card
dropdowns -- only the API (`POST /api/salesmen` / `POST /api/sales-channels`).

- New **Salesmen & channels** page in the staff portal (admin-only, gated on `salesmen.write` --
  the same permission gate the backend already uses for writing either list). Two small
  sections, each with a table of existing entries and a one-field "Add" form.
- This only covered what the backend exposed at the time -- list and create. Edit/deactivate was
  added right after in modification #15.

### Needs you

- Restart `npm run dev` and try adding a salesman and a sales channel from the new page; confirm
  they show up in the Schedule form's Salesman dropdown and the job card's Sales channel dropdown.

### Known follow-up

- Edit/deactivate for a salesman or sales channel entry -- done in modification #15.

## Modification #15 — Edit/deactivate for salesmen & sales channels

- **Date:** 2026-09-29
- **Status:** Code complete — needs your test.

### What changed

Closes the follow-up gap from modification #14: the Salesmen & channels page could only add and
list entries. It can now edit and deactivate/reactivate them too, the same way Team logins
already works.

- **Backend:** `PATCH /api/salesmen/{id}` and `PATCH /api/sales-channels/{id}` -- update a name
  and/or toggle `active`, gated on the same `salesmen.write` / `sales_channels.write` permissions
  the create endpoints already use. A rename or deactivate is recorded in the audit log
  (`salesman.updated` / `sales_channel.updated`), same as every other change in this app.
- **Frontend:** each row in both the Salesmen and Sales channels tables now has an editable name
  field, a **Save** button, and a **Deactivate**/**Reactivate** button. A deactivated entry stays
  in the list (marked Inactive) rather than disappearing, so it can be brought back later; it also
  drops out of the Salesman/Sales channel dropdowns on the Schedule form and job cards while
  inactive, the same way an inactive technician already does.
- Updated the README's "Managing salesmen and sales channels" section to describe the new edit
  and deactivate controls instead of saying they don't exist yet.

### Needs you

- Restart `npm run dev`.
- On the **Salesmen & channels** page, try renaming a salesman or sales channel and clicking
  Save, then try Deactivate followed by Reactivate on each list.
- Confirm a deactivated salesman/sales channel drops out of the dropdown on the Schedule form and
  job card, and that reactivating it brings it back.

### Known follow-up

- None -- this closes the last open item from the original request list.

## Modification #16 — Fix "request body is invalid" on Technicians and Salesmen & channels tabs

- **Date:** 2026-09-29
- **Status:** Code complete — needs your test.

### What changed

Found while you were testing #15: opening the **Technicians** or **Salesmen & channels** tab
showed a "The request body is invalid." error with a Retry button.

- **Root cause:** those two tabs load their full list in a single request
  (`pageSize=200`, since neither has a pagination UI), but the server's validation only ever
  allowed `pageSize` up to 100 -- so every one of those requests was rejected before it reached
  the database.
- **Fix:** raised the allowed `pageSize` for the technicians and salesmen/sales-channels list
  endpoints to 500. Everywhere else (complaints, appointments, job cards, etc., which do have
  real pagination controls) is unchanged.

### Needs you

- Restart `npm run dev`.
- Open the **Technicians** tab and the **Salesmen & channels** tab and confirm both load their
  lists normally now, with no error banner.

## Modification #17 — Second sales channel (JDI), salesman/channel linking, and two bugs from testing

- **Date:** 2026-09-29
- **Status:** Code complete — needs your test and the two one-time commands below.

### What changed

- **Second sales channel loaded.** All existing salesmen and B2B branches (from the original
  CSIISI invoice data) are tagged `JER-C/INS`. A new batch of 45 B2B branches from the JDI
  invoice data you shared is ready to import as `JDI` (see "Loading the new JDI sales channel
  data" in the README — one migration + one import command, both one-time).
- **Salesmen updated for JDI:** DANISH ALAM and SAI RAVIKANTH are new (from the JDI invoice
  data), and VYSAKH is added manually (not in the invoice data, but sells for JDI). AFAQUE KHAN,
  JAMES T. PAUL, and SHIVA already existed from JER-C/INS and now move to JDI, since they sell
  under both channels but the data model links one channel per salesman.
- **Salesmen & channels page merged**, per your request — Sales channel is now a column on the
  Salesmen table (an editable dropdown + Save, same row as the name and Deactivate/Reactivate)
  instead of its own separate list. A small "Add a new sales channel name" box under the table
  still lets you add a brand-new channel name for that dropdown to offer.
- **Sales channel now flows to job cards automatically.** A job card's Sales channel field used
  to always be blank; it now defaults from whichever salesman is on the appointment (looked up
  against the Salesmen list), the same way Salesman already defaults. Still editable on the job
  card itself if it's wrong.
- **Fixed: "Customer number" was being filled with the wrong thing.** Picking a B2B branch on
  the New Request page was filling "Customer number" with the branch's internal account code
  (Cust_Code) — there's no actual mobile/phone number anywhere in the sales data, so that field
  is now left blank for staff to fill in by hand if they have it.
- **Fixed: New Request's B2C/B2B gating was incomplete.** Selecting B2C correctly greyed out
  "B2B Branch / School", "Site contact person", and "Site contact number", but left the "Look up
  B2B Branch / School" search box active. It's now included in the same gating.

### Needs you

- Run `npm run db:migrate`, then `node scripts/import-b2b-branches.mjs b2b_branches_jdi.json JDI`
  (see the README section for details) -- this only needs to be done once.
- Restart `npm run dev`.
- On **Salesmen & channels**, confirm AFAQUE KHAN, JAMES T. PAUL, and SHIVA show Sales channel =
  JDI, and that DANISH ALAM, SAI RAVIKANTH, and VYSAKH exist with Sales channel = JDI too. Try
  changing a salesman's channel and adding a brand-new channel name.
- On the New Request page, search the B2B branch lookup for a JDI branch (e.g. "AL BARSHA
  ELECTRONICS") to confirm it comes back; confirm Customer number stays blank after picking a
  branch; confirm selecting B2C now greys out the branch lookup box too.
- Complete an appointment and create its job card; confirm Sales channel is pre-filled from the
  appointment's salesman, and that you can still change it.

### Known follow-up

- None flagged.

## Modification #18 — Create a service job card directly from a Quotation

- **Date:** 2026-09-29
- **Status:** Code complete — needs your test and a one-time migration.

### What changed

You asked whether the live system's "quotations once created can be fetched and used to create a
service job card" logic exists here. It didn't -- only the appointment-based ("Scheduler") path did.
It's now built back in, matching the legacy behaviour:

- A saved Quotation can now be turned into a service job card. Open **Quotations**, open a
  quotation, and click **Create service job card**. This pulls in customer name, contact,
  address, technician, item description, and the complaint from the quotation into an editable
  job-card form -- nothing is created until you submit it, same as the existing appointment flow.
- A quotation doesn't capture Site contact person/number, Customer number, Brand, Salesman, or
  Sales channel, so those fields start blank on the pulled-up form -- fill them in by hand if you
  know them, or leave them blank. They're never disabled, matching how the old system treated
  them ("soft N/A").
- A quotation can only be used once. Once it has a job card, its detail page shows a link to that
  job card instead of the Create button, so you can't accidentally create a second one from the
  same quotation.
- Under the hood, a job card can now be linked to either a completed appointment or a quotation
  (never neither, never both) -- the existing appointment-based flow is completely unchanged.

### Needs you

- Run `npm run db:migrate` (adds migration 014) -- one-time, safe to re-run.
- Restart `npm run dev`.
- Open a saved Quotation and click **Create service job card**; confirm the pulled-in fields
  match the quotation, fill in the rest, and create it. Confirm it now shows up under **Job
  cards** and that the Quotation's detail page now shows a link to it instead of the Create
  button.
- Confirm the existing appointment-based "Create service job card" flow still works exactly as
  before.

### Known follow-up

- None flagged.

## Modification #19 — Complaint inbox: reference font size, Schedule-form Salesman default, and proper tooltips

- **Date:** 2026-09-29
- **Status:** Code complete — needs your test.

### What changed

- **Fixed: complaint reference wrapping in the Complaint inbox table.** A reference like
  `CMP-260929-002` was splitting onto two lines (e.g. "002" dropping to its own line) because the
  column was too narrow for it at the table's normal font size. The whole Complaint inbox table is
  now a size smaller, and the reference itself no longer wraps.
- **Schedule appointment now defaults the Salesman from the matched B2B Branch / School.** If a
  complaint's B2B Branch / School was already matched to the master list (e.g. GEMS Cambridge
  International Private School Sharjah, Cust_Code 167247), opening **Schedule appointment** now
  looks up that branch's salesman and pre-selects it in the Salesman dropdown automatically --
  same master data the B2B lookup box already uses, just applied without you having to search
  again. You can still change it by hand if it's wrong.
- **Real tooltips instead of always-visible text.** The Schedule appointment form's field hints
  (e.g. "Look up B2B Branch / School (picks the branch, sales order no. and salesman together)")
  used to sit as permanent text next to the label, taking up space. They're now the same hover/tap
  "i" tooltip already used on the New Request and Team account pages -- Salesman, Look up B2B
  Branch / School, Sales order no., B2B Branch / School, Site contact person, and Site contact
  number all got one.

### Needs you

- Restart `npm run dev`.
- Open the Complaint inbox and confirm references like `CMP-260929-002` now sit on one line.
- Open a "Ready for Scheduling" complaint that already has a matched B2B branch (e.g.
  CMP-260929-002 / GEMS Cambridge International Private School Sharjah) and click **Schedule
  appointment**; confirm the Salesman dropdown is already set to that branch's salesman, and that
  you can still change it.
- Hover (or tab to, then check) the "i" icons on the Schedule appointment form's fields and
  confirm the tooltip text shows and the layout looks clean, matching the New Request page.

### Known follow-up

- None flagged.

## Modification #20 — Team logins now persist across a backend restart

- **Date:** 2026-09-29
- **Status:** Code complete — needs your test and a one-time migration.

### What changed

You reported that every time you restart the server, teammate logins you created disappear, and
saving a role change doesn't stick either. Confirmed the cause: Team logins (email, password,
role, active/inactive) were stored only in the running server's memory — a plain list that resets
to empty every time `npm run dev` restarts. The permission side of this was already safe (it's
stored in the database and was never lost), but the login credential itself wasn't, so:

- Every teammate login you added had to be re-created after a restart.
- A role/active change you saved for a teammate was lost the same way — and if the server had
  restarted since you added them, saving it would even fail outright, since that teammate no
  longer existed anywhere to update.
- The one-time bootstrap admin setup could be run again after every restart (itself a symptom of
  the same bug), instead of only ever once.

**Fixed:** Team logins now live in a real database table (`local_auth_users`, migration 015) and
survive a restart. Only the signed-in _session_ itself stays temporary and ends on restart, which
is normal and expected — you just sign back in with the same email and password; you don't need
to recreate the account or its role.

### Needs you

- Run `npm run db:migrate` (adds migration 015) — one-time, safe to re-run.
- Restart `npm run dev`.
- Add a teammate login (or use one you already had before this fix — you'll need to add it once
  more since the old one only ever existed in memory), then restart the server again and confirm
  the teammate still shows up on **Team logins** and can still sign in.
- Change a teammate's role or active status, restart the server, and confirm the change is still
  there.

### Known follow-up

- None flagged.

## Modification #21 — Lock a Cancelled complaint's actions (Notes, Update status, B2B Branch match)

- **Date:** 2026-09-29
- **Status:** Code complete — needs your test.

### What changed

You flagged that a Cancelled complaint still let staff search and (re)link its B2B Branch /
School match from the master list. Confirmed, and also checked the other two edit actions on a
complaint's detail page:

- **Fixed** — a Cancelled complaint's detail page now hides all three edit actions (Notes,
  Update status, and B2B Branch match) entirely. It stays fully visible and read-only -- the
  detail grid and History timeline are unaffected -- staff just can't add a note, change the
  status, or link/unlink a B2B branch match any more once it's Cancelled.
- Cancelled already had no further status transitions defined, so Update status was already
  effectively a dead end -- it's now hidden outright instead of showing a disabled dropdown.
- Matches the same "lock everything once terminal" pattern service job cards and appointments
  already use.

### Needs you

- Restart `npm run dev`.
- Open a Cancelled complaint and confirm the Notes, Update status, and B2B Branch match tabs are
  gone (no way to edit), while the detail grid and History are still visible.
- Open a non-cancelled complaint and confirm all the usual actions still work as before.

### Known follow-up

- None flagged.

## Modification #22 — Fixed false "active appointment" conflicts (reference-numbering bug) + clearer bootstrap message

- **Date:** 2026-09-29
- **Status:** Code complete — verified working by you.

### What changed

You hit "The complaint already has an active appointment" while scheduling CMP-260929-003, even
though it had never been scheduled before. Traced it down to a real bug, not a scheduling
conflict:

- Appointment references are formatted `APT-YYYY-00001` — year only — but the counter that hands
  out the next number was keyed by the **exact appointment date**, not the year. Two appointments
  booked on different calendar dates in the same year each started counting from 1
  independently, so their formatted references collided (both became `APT-2026-00001`). The
  resulting database duplicate-key error was then mislabeled by the code as "already has an
  active appointment" — a misleading, unrelated explanation.
- **Fixed** — `packages/db/src/references.ts` now keys the appointment / job-card / quotation /
  inspection / warranty-approval counters by the 1st of January of the relevant year (matching
  what the reference format actually encodes). Complaint references were already fine (they
  encode the full date).
- Migration `016_fix_reference_counter_scope.sql` seeds the new year-keyed counters from whatever
  had already been issued, so numbering continues correctly instead of colliding.
- `apps/api/src/appointments/service.ts` — even if a reference collision were ever to recur, it's
  no longer mislabeled as "active appointment" conflict; it now reports the real problem instead.
- Also fixed the stale bootstrap error message ("Local bootstrap has already been consumed for
  this process") — it was leftover wording from the old in-memory bootstrap (Modification #20
  made it DB-backed and permanent, not per-process). It now says an administrator account already
  exists for this installation and to sign in with it instead.
- Also fixed a UI race: the Schedule-appointment form used a shared "current complaint" variable
  both to send the request and to decide which complaint's screen to update afterwards. If you
  navigated to a different complaint while an earlier request was still in flight, its
  success/error message could land on whatever complaint you were now viewing. The handler now
  only updates the screen if you're still looking at the complaint the request was actually for.

### Needs you

- Run `npm run db:migrate`, then restart `npm run dev`.
- Confirmed working: scheduling CMP-260929-003 now succeeds.

### Known follow-up

- None flagged.

## Modification #23 — Stop logging staff out on a browser refresh

- **Date:** 2026-09-30
- **Status:** Code complete — needs your test.

### What changed

You flagged that refreshing the browser (as admin or any user) always logged you out, forcing a
fresh sign-in every time.

- **Root cause** — the session token was only ever kept in a plain JavaScript variable in memory.
  A refresh reloads the page and re-runs the script from scratch, wiping that variable, so the
  app always started back at the sign-in screen even though the underlying server-side session
  (see below) was often still perfectly valid.
- **Fixed** — the token is now also kept in the browser's `sessionStorage` for that tab. On page
  load, the app checks for it and silently re-validates it against `/api/auth/me`; if it's still
  good, you land straight back in the workspace instead of the sign-in form. If it's no longer
  valid (expired, revoked, or the server restarted since), it falls through to the ordinary
  sign-in screen -- no error shown, since that's the expected outcome, not a failure.
- Deliberately `sessionStorage`, not `localStorage` -- it survives a refresh but still clears
  automatically when the tab/browser window is closed, matching what "session" should mean,
  rather than leaving a login token sitting around indefinitely.
- **On the auto-logout / timeout question** -- this already exists server-side and needed no
  change: every session already expires exactly 8 hours after signing in
  (`SESSION_TTL_MS` in `apps/api/src/auth/local-auth.ts`), regardless of activity. After that
  window, the next request naturally lands you back on the sign-in screen. Let me know if you'd
  rather this be shorter, longer, or based on idle time instead of a fixed 8 hours from login.

### Needs you

- Restart `npm run dev`, sign in, then refresh the browser and confirm you stay signed in instead
  of being sent back to the sign-in form.
- Sign out and confirm you land back on the sign-in form (and that refreshing afterward doesn't
  restore the old session).

### Known follow-up

- None flagged. (Separately, a _server_ restart still ends every active session immediately,
  since sessions themselves are still stored in memory, not the database -- only the login
  credentials were made persistent in Modification #20. Not something you've asked to change, but
  flagging it since it's the other way a "logout" can still happen.)

## Modification #24 — Professional full-page app shell for the staff workspace

- **Date:** 2026-09-30
- **Status:** Code complete — needs your visual review.

### What changed

You flagged that after signing in, the page still looked like the public marketing page (topbar
banner, big hero, "Public site"/"Customer complaints" links) with the actual workspace squeezed
into a narrow centered column below it, and that entry fields felt oversized while still
truncating their own content. Used the `ui-ux-pro-max` and `ui-styling` guidance for this
(enterprise/admin-panel layout conventions, the "Minimal Swiss" Inter typography pairing, and the
accessibility/touch-target checklist).

- **Signed-in view is now a real app shell, not a landing page.** Once you sign in, the topbar
  banner, hero, and public nav links ("Public site", "Customer complaints") disappear entirely --
  they're not "work" for a signed-in staff member -- and the workspace takes over the full page
  width, the way an internal admin console normally looks, instead of a narrow column with a
  hero above it.
- **Left navigation is now a proper full-height sidebar** (not a card floating in a page grid),
  and the work area to its right is much wider, with sensible padding instead of feeling cramped.
- **Typography standardized** -- the app already declared Inter as its intended font, but never
  actually loaded it, so every machine silently fell back to whatever system font it had
  installed. Inter is now loaded properly via Google Fonts, so it looks the same everywhere.
- **Entry fields tightened** -- inputs/selects had more padding than a typical professional admin
  tool while still not being wide enough (the Complaint inbox's search box was clipping its own
  placeholder text). Padding is slightly reduced across the board (still comfortably above the
  accessible minimum touch size) and the inbox's search/filter boxes are wider so typical text
  isn't cut off.
- Purely a CSS change plus two one-line additions in `app.js` (adding/removing an
  `is-authenticated` class on `<body>` on sign-in/out) -- no element IDs, JS logic, or the
  logged-out public pages (home, `/complaints`) were touched, so nothing else should look or
  behave differently.

### Needs you

- Restart `npm run dev`, sign in, and take a look. In particular:
  - Confirm the topbar/hero/public links are gone once signed in, and the workspace fills the
    page with the sidebar on the left.
  - Confirm the Complaint inbox's search box no longer clips its placeholder text.
  - Sign out and confirm the public home page still looks exactly as it did before (hero, topbar,
    etc. all still there for a logged-out visitor).
- This is a visual/subjective change more than most -- if anything about the new layout,
  spacing, or colors doesn't feel right, tell me specifically what to adjust rather than "make it
  more professional" so I can target the actual thing that's off.

### Known follow-up

- None flagged yet -- pending your review.

## Modification #25 — Refined CRM-pattern styling, color palettes, and dark mode

**Date:** 2026-09-30
**Status:** Confirmed working -- you reviewed and approved this on 2026-09-30. This is now the
design baseline: any new page, screen, or feature built from here on should match it (collapsible
icon sidebar, navy header/footer/sidebar tied to the palette tokens, palette + light/dark
switcher, the compact type scale) rather than the older look from before Modification #24.

### What changed

Follow-up to Modification #24, based on your feedback with the reference CRM screenshot: this
replaces the previous hand-picked navy/red look with a design-token system you can switch
yourself, closer to the pattern in the image you shared (dark grouped sidebar, compact type,
light/dark toggle, palette picker).

- **Smaller type across the whole app** — the base font size is reduced (~94% of before), and
  the workspace header/page titles are noticeably smaller and less oversized than in #24.
- **Sidebar rebuilt to match the reference pattern** — it's now a solid dark panel (instead of a
  plain list on a white card), split into labeled groups ("Overview", "Service desk", "Records",
  "Admin") the way the screenshot's sidebar groups "Overview / Commerce / Apps". Links are
  smaller, evenly padded, and properly aligned (fixing the "fonts too big, alignment not
  perfect" issue); the active page gets a slim colored bar on its left edge instead of a plain
  background tint. Sign out is pinned to the bottom of the panel.
- **Color palette switcher** — a small palette icon in the top bar (next to where the reference
  image has one) opens 5 preset color options: Navy Blue (the original), Emerald, Indigo, Teal,
  and Amber. Picking one recolors the accent consistently across the whole app in one shot (the
  pattern from sites like tweakcn.com's theme editor) — not just the sidebar: primary action
  buttons ("Sign in", "Save", "Create quotation", etc.), links, the selected-tab indicator on the
  login page, active dashboard tabs, and section headings all switch together, since they already
  shared the same underlying color variables. Status colors that carry a specific meaning (error
  text, the red "cancelled" marker, success green, warning amber) are left alone on purpose, the
  same way tweakcn keeps a "destructive" color separate from the picked theme color. Your choice
  is remembered (localStorage) and reapplied on your next visit, on that browser.
- **Light/dark theme toggle** — a sun/moon icon next to the palette picker switches the whole
  app between light and a proper dark theme (dark backgrounds, light text, adjusted borders and
  card colors) rather than just inverting colors. Also remembered per browser.
- Both controls only appear once you're signed in (they live in the top bar, which is hidden for
  anonymous visitors per #24) and apply instantly with no page reload.
- Under the hood: this works by re-pointing the same CSS variables (`--navy`, `--blue`, `--ink`,
  `--muted`, etc.) that the rest of the stylesheet already uses everywhere, via
  `[data-palette="…"]` / `[data-theme="dark"]` attributes on `<html>` — so it didn't require
  touching every individual component's CSS, and the record-type accent colors (appointments,
  job cards, quotations, warranty — Modification #6) are left as they were, since those identify
  a record type rather than the brand.
- A tiny inline script in `index.html`'s `<head>` applies your saved theme/palette before the
  page paints, so it never flashes the default look first.

### Needs you

- Restart `npm run dev`, sign in, and try the two new icons in the top bar (palette + sun/moon)
  in the sidebar area.
  - Pick a couple of the 5 palettes and confirm the sidebar/buttons/links all recolor together.
  - Toggle dark mode and check a few different pages (Complaint inbox, a detail view, a form)
    for anything that still looks like light mode underneath (a stray white background, etc.) —
    dark mode covers the main surfaces but this is a large app and something could be missed.
  - Refresh the page after choosing a palette/theme and confirm it's remembered.
- As with #24, this is a visual/subjective change — tell me specifically what to nudge (font
  size, a particular palette's shade, spacing) rather than "make it better" so I can target the
  actual thing.

### Follow-up fix (same day)

You reported two more things after trying it:

- **Sidebar only reached partway down the page** — it was sized to exactly one browser-window
  height and scrolled along with the page, so on a page taller than one window (or a shorter
  browser window) its dark background ran out before the page's footer, leaving a plain white
  gap. **Fixed** — the sidebar is now pinned to the browser window itself (top-to-bottom), so its
  color always fills the full height of your screen no matter how long the page is or how tall
  your window is; the page footer's text is shifted right so it no longer sits underneath it.
- **"Entire page should reflect the color selection, not just the sidebar"** (you pointed to
  tweakcn.com as the pattern to match) — added a soft tint of the chosen palette as the page's
  own background (behind the white content cards) and the top bar, in light mode, so picking a
  palette now recolors the whole page's look, not only the sidebar and buttons. (Dark mode keeps
  its own neutral dark background instead of a pastel tint, which would look washed-out there.)

### Second follow-up (same day)

Three more things you flagged, all fixed:

- **Sidebar's fixed positioning broke the workspace layout** — turning the sidebar into a
  viewport-pinned panel took it out of the grid's automatic layout, which made the content next
  to it get squeezed into the sidebar's own narrow column instead of the wide column meant for
  it. **Fixed** — the content area is now explicitly told which column it belongs in, regardless
  of what the sidebar is doing.
- **Header didn't line up with the sidebar, and the logo was indented compared to it** — the top
  bar was still using the old centered, width-capped layout from before the app-shell redesign,
  so the logo started well to the right of the sidebar's flush-left edge. **Fixed** — once
  signed in, the top bar now uses the same two-column split as the page below it (a
  sidebar-width zone on the left, holding the logo, and a content-width zone on the right, holding
  the palette/theme/account controls), so everything lines up top to bottom.
- **Moved the profile card and sign-out link out of the sidebar and into the top bar** — they now
  live behind a small avatar button on the right, matching where most admin dashboards put
  account controls (and the reference screenshot). Clicking it opens a small card with your name,
  email, role, and a sign-out button. The sidebar is now purely navigation.
- **Tried extending the accent tint into the workspace cards themselves** (not just the page's
  edges/gutters), per your ask — the white card holding the Complaint inbox table, for instance,
  now picks up a very light wash of the chosen palette too, so the whole visible working area
  reflects the color choice, not just the margins around it. This is a one-line, easily reversible
  change if it doesn't read well in practice -- say the word and I'll put the cards back to plain
  white.

### Third follow-up (same day)

- **Header and footer now match the sidebar's own navy fill**, not just a light tint of it, so
  the three read as one continuous colored frame around the page. Since all three share the same
  underlying color tokens, switching palettes recolors the header and footer right along with the
  sidebar. (They stay this color in both light and dark theme -- only the content area's own
  background changes with that toggle, same as before.)
- Gave the logo a small white plate of its own in the header, since the artwork was designed for
  a light bar and would have been hard to read directly on the new navy background.

### Fourth follow-up (same day) — collapsible sidebar

- **Sidebar can now collapse to icons only.** A small chevron button at the top of the sidebar
  toggles between the full sidebar (icon + label, current width) and a narrow icon-only strip;
  the workspace content area automatically widens to use the freed space, and back again, with a
  short animation. Your choice is remembered per browser.
- **Every navigation item now has its own icon** (Dashboard, Complaint inbox, Service requests,
  New request, Salesmen & channels, Service job cards, Quotations, Inspections, Warranty
  approvals, Technicians, Team logins, Appointments) — visible at all times, and the only thing
  shown once collapsed. Hovering a collapsed icon still shows its name as a tooltip.
- Built as a small reusable SVG icon set (one `<symbol>` per section, defined once near the top of
  the page) rather than one-off images, specifically so a future new section just needs one more
  `<symbol>` added there plus a reference to it on its nav button — no other part of this needs
  to change.
- On narrow/mobile screens the sidebar keeps behaving as before (a full stacked bar, no
  collapse toggle) — collapsing only makes sense once there's a fixed sidebar to shrink.

### Known follow-up

- Dark mode is applied broadly but not exhaustively verified against every screen in the app
  (there are dozens of forms/detail views) — flag any page where it looks off and I'll patch it.
- `appointments.b2b_branch_cust_code` carry-forward (tracked since Modification #2) — still
  unaddressed, unrelated to this change.

## Modification #26 — Phase 6: Commercial/pricing admin backend + Management admin pages

**Date:** 2026-09-30
**Status:** Built and verified (typecheck + build clean); needs your review before you rely on it
day-to-day.

### What changed

This starts Phase 6 (Commercial/pricing: AMC, VAS, rate cards, Thomson proposals, workbook
upload), scoped exactly as you asked: admin entry first, standalone (no Google Apps Script
dependency), and only the admin side for now — Thomson Proposal and Revenue Dashboard, and all
the user-facing quote calculators that would sit on top of this admin data, are intentionally not
built yet.

- **New "Management" section in the sidebar** with 5 admin pages: VAS Price Banding & Split,
  Rate Card Admin, D+I Admin Entry, AMC Admin Rate Section, and Thomson Pricing Admin — visible
  to anyone with the new `pricing_config.read` permission (admin and management roles).
- **A single generic pricing-config system backs all 5 pages** (7 domains total — VAS is 3
  domain cards: price bands, pricing parameters, and the sales/service GP split). Every domain
  works the same way:
  - **Loads from the Excel workbook by default** — the current master workbook
    (`Service_Budget_2027_AUG_13_TG_CAL_VAS_PROFIT_CENTERv4_thomson_pricing_change.xlsx`) was
    read directly and its values (VAS price bands and pricing params, the Sales/Service GP split
    assumptions, Rate Card activity rates, AMC plan percentages and visit tiers, D+I/Thomson
    region and appliance rates) became the built-in defaults, so there is no ongoing dependency
    on the spreadsheet once this is running.
  - **Admin can change any value and Save** — every field is editable inline; nothing is
    read-only except the 4 derived Thomson volume-tier rates (50+/150+/300+/500+), which are
    always calculated from the Base rate you enter, exactly the way the workbook derives them
    (matches its own formula, including the one exception: Built-in Hob rounds down at the 50+
    tier, everything else rounds up).
  - **Admin can always revert to the Excel default** with one click, per domain.
  - **Every Save and Revert is logged** (who, when, and the full values at that point), and the
    "History" button on each admin card lists past entries with a "Load this entry" action, so
    an admin can go back to any earlier saved version, not just the most recent one or the
    original default.
- **Backend**: a new `pricing_configs` table (current value per domain) plus reuse of the
  existing audit-log table for full version history — a new `pricing_config.read` /
  `pricing_config.write` permission pair, gated the same way as every other admin action in this
  app — and REST endpoints (`GET/PUT /api/pricing-config/{domain}`,
  `POST .../reset`, `GET .../history`, `POST .../restore`).
- **Frontend**: a small reusable rendering engine (scalar-field grids and editable add/remove-row
  tables) drives all 7 domain cards from one set of primitives, so each admin page is a
  description of its fields rather than a hand-built form; this keeps the 5 pages visually and
  behaviorally consistent and makes a future 6th pricing domain a small addition rather than a
  new page from scratch.
- One data correction was made along the way: the workbook's "Built-in Microwave Oven" appliance
  is new since the legacy reference file (12 appliances now, not 11) and Thomson Base rates in
  the current workbook are lower across the board than the old reference numbers — the new
  defaults reflect the current workbook, not the older file.

### Needs you

- **Run `npm run db:migrate` first** to pick up migration 017 (the new `pricing_configs` table) -- without it every page shows "Could not load current values for this section" since the table doesn't exist yet. Your `npm run dev` (tsx watch) already has the new API routes loaded, so no restart is needed -- just run the migration and refresh the browser.
- Sign in as an admin/management user, open each of the 5 new "Management" pages, and check the
  default values against the workbook for anything that looks off before relying on this for
  real quotes.
- Try Save, Revert to Excel default, and History → "Load this entry" on at least one page to
  confirm the change-tracking behaves the way you expect.
- Still pending, on purpose, per your original scope: Thomson Proposal, Revenue Dashboard, and
  the user-facing AMC/VAS/rate-card/Thomson quote calculators that will read from this admin data
  — say the word when you want those started.

## Modification #27 — Management admin pages: bug fixes + VAS split-wise layout

**Date:** 2026-09-30
**Status:** Built and verified (typecheck + build clean); needs your review.

### What changed

Three bugs you reported against the new Management pages (#26), plus the first pass of the
denser/tooltip/split-wise redesign, scoped to VAS Price Banding & Split as you asked, to be
extended to the other 4 pages only after you confirm this one looks right.

- **Fixed: pages loading with wrong values / blank cards.** Two independent causes, both
  fixed: (1) the browser was caching the pricing-config API responses and mis-handling the
  resulting "no change" (304) response as a failure; every pricing-config endpoint now sends
  `Cache-Control: no-store`. (2) the new rendering engine called an undefined `esc(...)` helper
  instead of the app's real `escapeHtml(...)` — fixed at all 10 call sites.
- **Fixed: Management panel stayed visible after switching to another sidebar section.**
  Leaving a Management page for Dashboard, Appointments, etc. now correctly hides it.
- **Fixed: entering a Management page from another section left that section's selection and
  "Refresh" button showing.** Coming from Appointments (or any other section) into a
  Management page had left the previous section's sidebar highlight and its header "Refresh"
  button still showing on top of the Management page. `activatePricingAdminMode()` now resets
  every other section's nav highlight and hides every other section's header "Refresh" button
  on entry.
- **VAS Price Banding & Split: denser layout, tooltips, side-by-side sub-sections.**
  - Smaller type and tighter spacing scoped to the Management pages only (nothing else in the
    app is affected).
  - Every field and table column that isn't self-explanatory now has a hover/focus tooltip
    (rounding, claim fees, deductibles, plan-split parameters, band boundaries).
  - "Split-wise" layout applied where VAS actually has more than one logical sub-section:
    Pricing Parameters is now two side-by-side boxed groups ("Rates & Minimum Fees" and "Claim &
    Deductible Rules"), and the Sales/Service GP Split card is now two side-by-side boxed groups
    ("Plan Economics Inputs" and "Plan-Level Split Parameters"). Value Bands stayed a single
    section — it's just the one table, so there was nothing to split.

### Needs you

- Refresh the Management → VAS Price Banding & Split page and check the new tighter/split-wise
  layout, and the two other bug fixes (switch between Appointments and Management, and between
  Management pages, a few times) look right on your screen sizes.
- Once VAS looks right, say so and the same tooltip + split-wise treatment will be applied to
  Rate Card Admin → D+I Admin Entry → AMC Admin Rate Section → Thomson Pricing Admin, in that
  order, one at a time.

## Modification #28 — Extend split-wise layout to all Management pages, drop "(AED)" from labels

**Date:** 2026-09-30
**Status:** Built and verified (typecheck + build clean); needs your review.

### What changed

- **Removed "(AED)" from every field/column label on all 5 Management pages** (VAS, Rate Card
  Admin, D+I Admin Entry, AMC Admin Rate Section, Thomson Pricing Admin) — the currency is now
  stated once, at the top of each page, instead of repeated on every field. Two labels that used
  "(AED, ...)" for an extra qualifier kept that qualifier and just dropped "AED" itself (e.g.
  "Cost per km (AED, round-trip)" → "Cost per km (round-trip)").
- **Added a small glowing "All Prices in AED" tip next to the page heading**, shown only while a
  Management page is open (it's hidden again the moment you switch to any other section).
- **Applied the same tooltip + "split-wise" side-by-side layout to the remaining 4 pages**,
  matching the treatment already confirmed on VAS Price Banding & Split:
  - **Rate Card Admin**: each rate section is already its own boxed card — those cards now lay
    out side by side instead of stacked, and the Activity/Rate columns have tooltips.
  - **D+I Admin Entry**: now 5 side-by-side boxed groups — "Common Master Inputs" (max units +
    all the crew/capacity/labor-minute fields), "Customer Groupings", "Regional Transport", and
    the D&I / Install rate cards — with tooltips on crew factors, load capacities, labor
    minutes, transport costs, batch/standard rates, and discount tiers. This is the layout you
    originally referenced with the old D+I screenshot.
  - **AMC Admin Rate Section**: the 17 flat fields are now two boxed groups ("Plan Percentages &
    Markups" and "Visit & Staffing Economics") side by side with the existing reactive-visit-tier
    and appliance-catalog cards, plus tooltips on risk uplift, overhead, profit markup, parts
    reserves, visit duration, and per-tier/appliance table columns.
  - **Thomson Pricing Admin**: the deployment-economics fields are now their own boxed card
    alongside Regions, Appliance Rates, and Additional Services, with tooltips on region
    distance/cost, the Base-rate-drives-everything relationship, and the Project Management Fee
    rate row.
  - Every one of these uses the same responsive `.pc-split-grid` CSS added for VAS — cards
    wrap to a single column automatically on narrow screens, nothing was hand-tuned per page.

### Needs you

- Refresh each of the 5 Management pages and confirm the "(AED)" removal, the "All Prices in
  AED" tip, and the new side-by-side layout look right — D+I Admin Entry in particular, since
  that's the one with the most sub-sections now.
- If anything reads awkwardly at your screen width, say which page/section and it can be
  adjusted (grid column widths are easy to retune per domain).

## Modification #29 — Remove VAS Sales/Service GP Split section; fix split-wise grid layout

**Date:** 2026-09-30
**Status:** Built and verified (typecheck + build clean); needs your review before you push.

### What changed

- **Removed the "VAS Sales / Service GP Split" section from VAS Price Banding & Split.** You
  were right to flag this — I traced it against the actual workbook and confirmed the problem:
  - The **"VAS Pricing"** sheet is fully self-contained (rates, min fees, deductibles, claim
    fees, and every value band all live in that one sheet, no other-sheet dependency) — this is
    exactly what `vas_price_bands` and `vas_pricing_params` cover, and it's all that remains on
    the VAS admin page now.
  - The **"VAS Sales-Service GP Split"** sheet is a separate, management-reference-only
    calculator: its `technicianVisitCost` input actually pulls from the `AMC-PMC-RM` sheet (a
    real cross-sheet dependency), and its real output — the suggested/applied Service vs Sales
    split, and the per-value-band AED split table — was never built into the admin page at all;
    only its editable input assumptions were, under a misleading "Plan-Level Split Parameters"
    heading. Since that whole sheet is reference-only and not part of VAS admin data entry, the
    section is removed rather than fixed.
  - Removed end-to-end: the `vas_profit_split` pricing-config domain, its Zod schema, its Excel
    default, its admin-page card, and its entry in the domain allow-list — plus a new migration
    (018) that drops any already-saved row for it and tightens the database CHECK constraint to
    match. VAS Price Banding & Split's page description was also corrected to say what it now
    actually admins (price banding and pricing parameters from the VAS Pricing sheet only).
- **Fixed the split-wise grid layout** on Rate Card Admin, D+I Admin Entry, AMC Admin Rate
  Section, and Thomson Pricing Admin — the previous `auto-fit` grid could pack 3+ narrow,
  uneven-height columns on a wide screen, which is what made it look congested:
  - The grid is now a fixed, responsive **2 cards per row** (1 column on narrow screens), and
    cards in the same row now stretch to match height, so nothing sits shorter/taller than its
    neighbor.
  - **D+I Admin Entry's "Common Master Inputs" card now spans the full row width** ("end to
    end") instead of being squeezed into a half-width column with 11+ fields wrapping
    awkwardly — the rest of its cards (Customer Groupings, Regional Transport, D&I Rates,
    Install Rates) fall into the 2-per-row grid below it.
  - Card padding was opened up slightly so the boxes read as less cramped.

### Needs you

- Refresh VAS Price Banding & Split and confirm the GP Split section is gone and the remaining
  two cards (price bands, pricing parameters) look right.
- Refresh Rate Card Admin, D+I Admin Entry, AMC Admin Rate Section, and Thomson Pricing Admin and
  check the new 2-per-row layout, especially D+I's full-width "Common Master Inputs" box.
- **Run `npm run db:migrate`** to apply migration 018 (drops the `vas_profit_split` domain from
  the database) before relying on the pricing-config admin pages again.

## Modification #30 — AMC Appliance Catalog: full-width card + wider Appliance column

**Date:** 2026-09-30
**Status:** Built and verified (typecheck + build clean); needs your review before you push.

### What changed

- **Appliance Catalog now gets its own full-width row** on AMC Admin Rate Section, the same
  treatment D+I's "Common Master Inputs" got — instead of being squeezed into a half-width
  column alongside the reactive-visit tiers card. It now renders first, with the tiers card
  following in whatever half-width slot is left.
- **The Appliance name column is now explicitly wider** (42% of the table width, vs. Qty 18% /
  Unit price 18% / Active 12%) so the appliance name is actually readable instead of being
  squeezed as narrow as the numeric columns beside it. This is a small new capability in the
  shared table renderer (`pcRenderTable`) — a column can now request `width` (used only where a
  renderer opts in; every other table on every other page is unaffected).

### Needs you

- Refresh AMC Admin Rate Section and confirm the Appliance Catalog table is now full-width and
  the appliance names are legible without needing to click into each field.

## Modification #31 — Thomson Pricing Admin: same full-width fix for Appliance Rates

**Date:** 2026-09-30
**Status:** Built and verified (typecheck + build clean); needs your review before you push.

### What changed

- Same fix as #30 (AMC Appliance Catalog), applied to Thomson Pricing Admin's **Appliance
  Rates** card: it now spans the full row instead of sharing a half-width column with
  Additional Services, and the Appliance name column is explicitly wider (38% of the table, vs.
  18% Base rate / 20% Avg install minutes / 12% Active) so appliance names are readable.
- **Additional Services** (Project Management Fee / Site Survey / Testing & Commissioning /
  Training) now also spans the full row, and its Note column is explicitly wider (44% of the
  table, vs. 20% Service / 18% Rate / 18% Technician hours) so the note text is actually
  readable instead of being cut off to a few characters.

### Needs you

- Refresh Thomson Pricing Admin and confirm Appliance Rates and Additional Services are both
  full-width and legible.

## Modification #32 — 4 stand-alone quote calculators (VAS, Rate Card, AMC, Thomson)

**Date:** 2026-09-30
**Status:** Built and verified (typecheck + build clean); needs your review before you push.

### What changed

Per your build order (quote calculators first, as stand-alone pricing tools, before Thomson
Proposal or the Revenue Dashboard), a new **Quote Calculators** section was added to the sidebar
with 4 pages. Every one of them reads the same admin-configured data as its matching Management
page (VAS Price Banding & Split, Rate Card Admin, AMC Admin Rate Section, Thomson Pricing Admin)
and computes a price live in the browser — **none of them save, create, or touch any record**.
Each formula was traced cell-by-cell against the master workbook before being written (the same
rigor that caught the vas_profit_split mistake in #29), not guessed:

- **VAS Quote Calculator** — enter an order value and pick a plan (1-Year EW / 2-Year EW / Damage
  Insurance / Premium); it looks up the matching price band, applies that band's midpoint to the
  plan's rate, rounds to the rounding step, and enforces the plan's minimum fee — exactly the
  workbook's `computeVasFee_` logic. Also shows the claim fee and deductible for the picked plan.
- **Rate Card Calculator** — pick a section and activity, enter a quantity, and add as many lines
  as needed; each line is quantity × rate, with a running grand total.
- **AMC Quote Calculator** — starts from AMC Admin's appliance catalog (only active appliances),
  editable per contract (quantity and unit value), and computes all 3 plans side by side (Basic
  RM / Standard PMC / Premium PMC): annual visits, labor cost, transport cost, parts reserve,
  direct cost, overhead, and the contract price excl. and incl. 5% VAT — matching the workbook's
  "Post-Warranty AMC / PMC Pricing Calculator" table exactly, including the reactive-visit tier
  lookup for Basic RM.
- **Thomson Quote Calculator** — add project lines (region + appliance + quantity + site
  visits + training sessions); each line's appliance rate is picked by the qty volume tier,
  install labor/cost is derived from avg install minutes and technician rate, testing/PM-fee/
  site-survey/training add-ons are priced from Thomson's Additional Services rates, and
  transport is derived from install days + visits + region round-trip cost. A "Customer transport
  share %" input controls how much of that transport cost is passed to the customer (workbook
  default: 0%, fully absorbed). Grand total row shows total price, total cost, margin and margin
  %, matching the workbook's "Project Pricing Calculator" section row-by-row.

No backend changes were needed — all 4 calculators reuse the existing read-only
`GET /api/pricing-config/:domain` endpoint (same permission, `pricing_config.read`) and compute
entirely client-side.

### Needs you

- Try all 4 calculators and sanity-check a few numbers against the workbook yourself.
- Say the word when you want Thomson Proposal or the Revenue Dashboard (live from the database,
  per your answer) started next.

## Modification #33 — VAS Pricing Master: rename, per-plan pricing table, missing fields

**Date:** 2026-09-30
**Status:** Built and verified (typecheck + build clean); needs your review before you push.

### What changed

- Renamed **VAS Price Banding & Split** to **VAS Pricing Master** in the Management sidebar
  and page heading — same page, same domains (`vas_price_bands` + `vas_pricing_params`), only
  the name changed.
- **VAS Plan Pricing Table**, replacing the old "Rates & Minimum Fees" / "Claim & Deductible
  Rules" field boxes (which were individual inputs, never an actual table — the gap you
  flagged). It's now one real table, one row per plan (1-Year EW / 2-Year EW / 1-Year DI /
  Premium), with columns Rate, Min fee, Deductible, Service fee, Claims allowed, and Coverage &
  terms.
- **3 fields were missing from the admin data entirely** — Service fee, Claims allowed, and
  Coverage & terms per plan — which the legacy VAS Pricing/VAS Sales pages showed but this
  portal never captured. Added all 12 (3 fields × 4 plans) as new admin-editable text fields,
  sourced verbatim from the workbook's "VAS Pricing" sheet PLAN DEFINITIONS table, e.g.:
  - 1-Year EW: "No service fee - parts & labour covered" / "Unlimited"
  - 1-Year DI: "AED 100 (items ≤ 1,499) / AED 200 (items ≥ 1,500) per claim" / "1 claim"
  - Premium: "No claim limit - priority service visits" / "-"
- Also added the workbook's **depreciation schedule** (Year 1/2/3, % of purchase price
  deducted on a total-loss settlement) as 3 new shared admin fields — needed for the upcoming
  VAS Sale certificate (next modification), grouped with the claim-fee rules below the table.

### Needs you

- Refresh VAS Pricing Master and confirm the plan table shows all 4 plans with the right
  numbers, and that the new Service fee / Claims allowed / Coverage & terms / Depreciation
  fields read correctly before you edit anything.
- Next up (per your list): the VAS Quote Calculator redesign (drop the matched-band line,
  show these same fields, add Quick Price for all 4 plans at once), then VAS Sale issuance +
  printable certificate.

## Modification #34 — VAS Quote Calculator: customer-facing redesign + Quick Price

**Date:** 2026-09-30
**Status:** Built and verified (typecheck + build clean); needs your review before you push.

### What changed

Redesigned the VAS Quote Calculator's result to match the legacy VAS Pricing / VAS Sales
pages' customer-facing card, using the new plan fields added in #33:

- Removed the internal "Matched band" detail row — this page is for front-line/customer use,
  not admin. The plan and value band still appear as a plain-language subtitle under the fee
  (e.g. "Premium Service (24hr SLA) — band 1,500 - 1,999.99"), same as the legacy page.
- The quote card now shows exactly the 5 fields you asked for: **Selling price, Deductible per
  claim, Service fee per claim, Claims allowed, Coverage & terms** — pulled from both what was
  "VAS Pricing" and "VAS Sales" in the old index.html (now unified into one VAS Pricing Master
  admin table).
- 1-Year Damage Insurance is the one plan whose Service fee is never the stored text — it's
  always computed live from the selling price against the claim-fee threshold (≤ AED 1,499 →
  AED 100/claim, ≥ AED 1,500 → AED 200/claim), exactly like the legacy calculator.
- Added **"Quick Price — All 4 Plans at Once"**: same selling price, one table showing every
  plan's fee, service fee and claims allowed side by side — ported from the legacy "QUICK PRICE
  — ALL 4 PLANS AT ONCE" feature.
- New styling for the quote card (dark header with the fee, plain rows below) to read like a
  customer quote rather than an admin form.

### Needs you

- Try a few selling prices across different bands and plans, and compare the numbers to the
  legacy VAS Pricing/VAS Sales pages.
- Next up: VAS Sale issuance + printable certificate (per plan), with the JDI logo in the print
  header.

## Modification #35 — Issue a VAS Sale: save + printable certificate (JDI logo)

**Date:** 2026-09-30
**Status:** Built and verified (typecheck + build clean); needs your review before you push. Adds a
new database table, so this one also needs a migration run.

### What changed

Added the "Issue a VAS Sale — Customer Certificate" section to the bottom of the VAS Quote
Calculator page, item (d)+(e) from your last message:

- **New `vas_sales` table** (`packages/db/migrations/019_vas_sales.sql`) — a normalized record of
  every VAS plan actually sold, matching the live system's `HEADERS_BY_TYPE['vas-sale']` field set
  (customer name, contact, address, invoice number, purchase date, item code/description, plan,
  selling price, plan fee, deductible, service fee, contract ref.), plus its own auto-generated
  reference (`VS-YYYY-NNNNN`, same allocator pattern as quotations/inspections). One field the
  legacy sheet didn't have — `plan_key` — was added so a reprinted certificate always finds the
  exact plan's legal text, instead of matching it by display label.
- **New `vas_sale.read` / `vas_sale.write` permissions**, granted to management + sales (same roles
  as quotations/inspections) — separate from `pricing_config.*`, since issuing a sale is a
  day-to-day sales action, not an admin one.
- **Save**: the section reuses whichever plan and selling price are currently selected in the
  calculator above, adds customer/appliance fields you fill in, and saves it via a new
  `POST /api/vas-sales` endpoint.
- **Print Certificate**: once saved, a certificate is generated with the exact legal text for that
  plan (Cover, Exclusions, Limit of Liability, Basis of Claim Settlement / depreciation table,
  Claims Process, Cancellations & Refund Schedule) — ported verbatim from the legacy
  index.html/code.gs terms for each of the 4 plans, so each VAS plan gets its own correct
  certificate wording, same as the legacy system.
- **Print header uses the JDI logo** (`assets/landing/jdi-logogt.png`), in the same print style/CSS
  shell already used for every other printed document (job card, quotation, inspection) — only this
  certificate's header swaps in the logo image; the other documents' headers are unchanged.

### Needs you

- Run the new migration (`019_vas_sales.sql`) before testing this — it adds the `vas_sales` table
  and the two new permission codes.
- Save a sale for each of the 4 plans and check the printed certificate against the legacy
  certificates you shared (terms text, depreciation %, refund schedule, logo).
- Confirm the "management" and "sales" roles are the right ones to issue VAS sales — same roles as
  quotations/inspections, but let me know if it should be different.

## Modification #36 — VAS Quote Calculator: workspace-hiding bug, Clear button, VAS Issued tab, dashboard tiles

**Date:** 2026-10-01
**Status:** Built and verified (typecheck + build clean). No new migration — reuses the `vas_sales`
table from #35.

### What changed

Fixed three issues you reported after testing #35's VAS sale save/print flow:

- **Workspace-hiding bug fixed** — switching from the VAS Quote Calculator to a Management admin
  page (Pricing Admin, Rate Card Admin, etc.) left the calculator showing underneath instead of
  being hidden. `activatePricingAdminMode()` was hiding every other admin page but never hid the
  Quote Calculator panels; it now does.
- **Clear button** added to the VAS Quote Calculator's price/plan inputs, resetting the selling
  price and plan back to their defaults.
- **New "VAS Issued" tab** inside the VAS Quote Calculator page itself (next to "Quote Calculator"),
  listing every saved VAS sale (reference, issued date, customer, plan, selling price, plan fee)
  with a **Print** button per row that reopens and reprints that exact certificate at any time.
- **Side-by-side tabs, no inner scrollbar** — "Quote Calculator" and "VAS Issued" now sit next to
  each other as a horizontal tab bar (they had been stacking vertically with a capped-height
  scrollable box, which is also why the Clear button looked missing — it was simply below the
  fold inside that inner scroll area). The intro note now sits above the tabs instead of buried
  inside the Quote Calculator panel.
- **Auto-clear on save** — once a VAS sale is saved, the customer/appliance form and the calculator
  inputs above it clear themselves automatically for the next sale. The certificate you just saved
  stays printable from the same page, and the "VAS Issued" tab refreshes itself if it's the one
  open.
- **Dashboard tile** — a new "VAS sales" group on the main Dashboard showing total VAS sales and
  this-month VAS sales, same shape as the existing Quotations & inspections tiles; clicking it jumps
  to the VAS Quote Calculator.

### Needs you

- Nothing new to migrate — this only adds UI and read queries against the `vas_sales` table #35
  already created.
- After you pull and restart the server, check: switching away from the VAS Quote Calculator now
  hides it properly; the Clear button resets the calculator; saving a VAS sale clears the form and
  shows it in the new "VAS Issued" tab with a working Print button; the Dashboard shows the new VAS
  sales tile.

## Modification #37 — VAS Quote Calculator: start empty, Clear should actually clear

**Date:** 2026-10-01
**Status:** Built and verified (typecheck + build clean). No migration.

### What changed

Fixed the selling-price field in the VAS Quote Calculator:

- **Starts empty** — the field used to load pre-filled with `1000`, which also meant a quote was
  shown immediately for that default value with nothing entered.
- **Clear now actually clears** — clicking Clear used to put `1000` back instead of emptying the
  field, so the quote card and Quick Price table underneath never actually disappeared.
- **Empty price = empty result** — leaving the field blank now clears the quote card and the Quick
  Price table instead of quietly quoting a 0 AED sale.
- **Save guard** — if you click "Save VAS sale" with the price field empty or at 0, it now stops
  and asks you to enter the selling price first, instead of saving a 0 AED sale record.

### Needs you

- Nothing to migrate — pull, restart, and confirm the price field is empty on load, Clear empties
  it (and the quote/Quick Price panels) instead of putting 1000 back, and trying to save with no
  price shows the new reminder message.

## Modification #38 — AMC: Issue a Contract

**Date:** 2026-10-01
**Status:** Built and verified (typecheck + build clean). Needs `npm run db:migrate` (new migration
`020_amc_contracts.sql`).

### What changed

Gave the AMC Quote Calculator the same save + printable certificate + "Issued" tab + dashboard tile
treatment VAS got in #33-#37.

**New backend (migration `020_amc_contracts.sql`):**

- New `amc_contracts` table: reference (`AC-YYYY-NNNNN`, same numbering style as VAS's `VS-YYYY-NNNNN`),
  the selected plan, contract/client/site details, a `jsonb` appliance schedule (AMC prices against a
  whole list of appliances, not a single item like VAS), and the full pricing breakdown
  (labor/transport/parts/direct/overhead/price excl. & incl. VAT).
- New `amc_contract.read` / `amc_contract.write` permissions, granted to `management` and `sales`.
- New reference-number allocator `allocateAmcContractReference` (mirrors `allocateVasSaleReference`).
- New `GET/POST /api/amc-contracts` and `GET /api/amc-contracts/{id}` endpoints, new
  `amc-contracts.ts`/`service.ts`/`routes.ts` (mirroring the VAS sales backend), wired into the route
  catalog and OpenAPI schema.
- Dashboard summary now also reports `amcContracts: { total, thisMonth }`.

**AMC Quote Calculator (frontend):**

- **Horizontal tabs** — "Quote Calculator" and "AMC Issued", side by side, using the same
  `.vc-tab-nav`/`.vc-tab-panels` layout introduced for VAS in #37 (no internal scrollbars).
- **Clear button** — resets every appliance's qty/price back to AMC Admin Rate Section's catalog
  defaults.
- **"Issue an AMC Contract — Customer Certificate"** — pick which of the 3 computed plans (Basic RM /
  Standard PMC / Premium PMC) the customer approved, fill in contract period / client / attention to /
  site / commencement date / contract ref., save it. Saving guards against an empty appliance list and
  reuses the exact numbers currently on screen for the selected plan.
- **Printable certificate** — ported verbatim from the legacy workbook's AMC contract certificate:
  contract details, approved plan & coverage text, full appliance schedule table, service inclusions /
  exclusions, payment terms, customer confirmation, fee box, and signature blocks.
- **"AMC Issued" tab** — lists every saved AMC contract with a working Print button that re-fetches
  that exact record and reprints its certificate.
- **Auto-clear on save** — saving a contract clears the appliance table and the contract form for the
  next customer, and refreshes "AMC Issued" if it's the tab currently open.
- **Dashboard tile** — a new "AMC contracts" group on the main Dashboard (total + this-month), same
  shape as the VAS sales tile; clicking it jumps to the AMC Quote Calculator.

Also fixed a stale static note on both the VAS and AMC Quote Calculator cards that still said "This
does not save or create any record" — left over from before #35/#38 added saving.

### Needs you

- Run `npm run db:migrate` to apply migration `020_amc_contracts.sql` before testing.
- After migrating and restarting the server, confirm: the AMC Quote Calculator shows the Quote
  Calculator / AMC Issued tabs side by side with no internal scrollbar; Clear resets the appliance
  table; picking a plan and saving an AMC contract works, shows up in "AMC Issued" with a working
  Print button, and the appliance table/form reset afterwards; the Dashboard shows the new "AMC
  contracts" tile.

## Modification #39 — AMC Quote Calculator: Excel-style manual entry, real Clear, print one plan at a time

**Date:** 2026-10-02
**Status:** Built and verified (typecheck + build clean). Needs `npm run db:migrate` (new migration
`021_amc_contracts_plans_jsonb.sql`).

### What changed

Reworked #38's AMC Quote Calculator to match the Excel workflow instead of the admin-catalog-prefill
approach it shipped with:

- **Appliances are user-entered only** — the appliance table no longer pre-loads from AMC Admin Rate
  Section's catalog. It starts empty; pick an appliance type from the dropdown and click
  **"+ Add appliance"** to add it to the schedule, starting at qty 0 / unit value 0. A **Remove**
  button on each row takes it back out.
- **Clear actually clears** — same bug as VAS's #37: Clear used to reload the appliances back to the
  admin catalog's numbers instead of emptying them. It now empties the appliance list completely, and
  the Plan pricing section goes back to its "add an appliance" placeholder — not a stale total.
- **Plan pricing is fully dynamic** — with no appliances (or a quantity of 0), the Plan pricing card
  shows nothing computed, same as VAS's empty-price behaviour from #37, instead of quietly pricing a
  0 AED contract.
- **Save now stores all 3 plans, not one chosen plan** — picking an "Approved plan" before saving is
  gone. Saving a contract now stores the appliance schedule plus the full computed numbers for Basic
  RM / Standard PMC / Premium PMC together, as one quote. Which plan to print is a separate decision,
  made afterwards.
- **Print one plan at a time, dynamically** — after saving, a **"Plan to print"** dropdown (showing
  each plan's price) + Print button appear; printing generates a certificate for only the selected
  plan, with that plan's coverage, visits and price — not all three. The same per-row plan picker is
  now in the **"AMC Issued"** tab too, so any saved contract can be reprinted for whichever plan the
  customer actually goes with, any time later (not just the plan chosen at save time, since none is
  any more).

### Needs you

- Run `npm run db:migrate` to apply migration `021_amc_contracts_plans_jsonb.sql` (drops the old
  single-plan columns on `amc_contracts` and adds a `plans` jsonb column holding all 3 plans).
- This changes the save payload shape — if you had already migrated `020_amc_contracts.sql` and saved
  any test AMC contracts under it, their old single-plan data is dropped by `021`; nothing production
  depends on it yet.
- After migrating and restarting the server, confirm: the appliance table starts empty on load; Clear
  truly empties it (not back to catalog defaults); adding/removing appliances updates Plan pricing
  live; saving a contract works without choosing a plan first; after saving, picking a different plan
  in "Plan to print" and clicking Print shows only that plan's certificate; and the "AMC Issued" tab's
  per-row plan dropdown + Print does the same for a previously saved contract.

## Modification #40 — AMC Quote Calculator: appliance row's own Total value wasn't live

**Date:** 2026-10-02
**Status:** Built and verified (typecheck + build clean). No migration.

### What changed

Fixed a bug from #39: typing a quantity or unit value into an added appliance row updated the Plan
pricing card below correctly, but the same row's own **"Total value (AED)"** column stayed frozen at
whatever it showed when the row was added (0.00), because that cell was only ever written once when
the table was built, never on keystroke. It now updates on every quantity/unit value change, same as
the rest of the page.

### Needs you

- No migration — pull, restart, and confirm typing a quantity and a unit value for an added appliance
  updates that row's own Total value column immediately, not just the Plan pricing card below it.

## Modification #41 — AMC print: mandatory General Terms and Conditions, and Service Scope for the selected plan only

**Date:** 2026-10-02
**Status:** Built and verified (typecheck + build clean). No migration (the existing `plans` jsonb
column already supports the new fields).

### What changed

The AMC Quote Calculator's printed certificate was missing two things from the Excel "Contract
Quotation" sheet:

- **"Service Scope — Inclusions & Exclusions" is now on every AMC print, for the selected plan
  only** — each plan (Basic RM / Standard PMC / Premium PMC) now carries its own Included / Not
  included wording, ported verbatim from the Excel sheet's section 4 scope table. The certificate
  shows this as a new section right before the appliance schedule, for whichever single plan was
  picked to print — not all 3 plans together like the legacy `index.html` sample. This text is saved
  per plan on the contract record (same as coverage/coverage detail already were), so a reprint later
  always shows exactly what applied when the contract was saved, even if the admin text changes.
- **"General Terms and Conditions" is now mandatory on every AMC print, regardless of plan** — a new
  section, ported verbatim from the Contract Quotation sheet's section 7 (service request process,
  response time, spare parts, client's responsibility, limitation of liability, contract validity,
  site access and safety, working hours, out-of-scope work, governing terms), is added after "Service
  exclusions" and before "Payment terms and validity" on every certificate. This text isn't
  plan-specific or contract-specific, so it isn't stored per-contract — it's the same boilerplate on
  every print, like the existing generic inclusions/exclusions paragraphs.

### Needs you

- No migration needed — `plans` is already a `jsonb` column from #39, so the new `included` /
  `notIncluded` fields need nothing beyond pulling the code and restarting.
- After pulling and restarting, confirm: printing any saved AMC contract's certificate (from either
  the Save screen or "AMC Issued") shows a "Service Scope — Inclusions & Exclusions" section with
  Included / Not included text for **only** the plan you picked to print, and a "General Terms and
  Conditions" section near the end that appears **on every plan's print**, not just one.

## Modification #42 — "Contract ref." field label was pushing its input box down

**Date:** 2026-10-02
**Status:** Built and verified (typecheck + build clean). No migration.

### What changed

On the VAS sale and AMC contract save forms, the "Contract ref." field's label read
**"Contract ref. (optional — auto-generated if blank)"** — long enough to wrap onto 2 lines inside
its grid cell. Since all fields in the same row of a `.field-grid` row share the same row height,
that 2-line label pushed only _that_ field's input box down, out of line with the other inputs next
to it in the same row.

Fixed by shortening the visible label back to **"Contract ref."** (so it never wraps) and moving the
"optional — auto-generated if blank" explanation into a hover tooltip (a native `title` attribute on
the label) instead. Applies to both the VAS sale form and the AMC contract form — same label, same
bug, same fix.

### Needs you

- No migration — pull and restart.
- Confirm the "Contract ref." input on both the VAS sale form and the AMC contract save form now
  lines up with the other inputs in its row, and hovering the label shows the "optional —
  auto-generated if blank" note as a tooltip.

## Modification #43 — Rate Card: Issue a Sale — printable quotation, "Rate Card Issued" tab, dashboard tile

**Date:** 2026-10-02
**Status:** Built and verified (typecheck + build clean). Needs `npm run db:migrate` (new migration
`022_rate_card_sales.sql`).

### What changed

Gave the Rate Card Calculator the same save + printable record + "Issued" tab + dashboard tile
treatment VAS (#35–37) and AMC (#38–42) already received — until now it was quote-only, with no way
to save a quote or print anything from it.

- **"Issue a Rate Card Sale — Printable Quotation"** — a new section below the quote lines. Fill in
  client / contact / site details and Save; this stores the exact quote lines on screen (section,
  activity, rate, qty) plus the total as one normalized `rate_card_sales` record, with its own
  reference number (`RC-YYYY-NNNNN`).
- **Printable quotation** — Print generates an A4 document (company header, quotation details, the
  full line-item table, the total value, and a signature block) from the saved record.
- **"Rate Card Issued" tab** — lists every saved Rate Card sale (reference, date, client, line count,
  total value) with a Print button that reprints that exact quotation later.
- **Clear button** — the quote-lines table didn't have one before; added so the next customer's quote
  starts empty, same as VAS/AMC.
- **Dashboard tile** — a new "Rate Card sales" group on the main Dashboard (total + this-month), same
  shape as the VAS/AMC tiles; clicking it jumps to the Rate Card Calculator.

### Needs you

- Run `npm run db:migrate` to apply migration `022_rate_card_sales.sql` before testing.
- After migrating and restarting the server, confirm: building a quote (add a few lines), filling in
  client details, and saving works; printing shows the right lines and total; "Rate Card Issued"
  lists the saved sale and reprints it; Clear empties the quote lines; and the Dashboard shows the new
  "Rate Card sales" tile.

## Modification #44 — Thomson: Issue a Sale — printable quotation, "Thomson Issued" tab, dashboard tile

**Date:** 2026-10-02
**Status:** Built and verified (typecheck + build clean). Needs `npm run db:migrate` (new migration
`023_thomson_sales.sql`).

### What changed

Gave the Thomson Calculator the same save + printable record + "Issued" tab + dashboard tile
treatment VAS (#35–37), AMC (#38–42) and Rate Card (#43) already received — until now it was
quote-only, with no way to save a project quote or print anything from it.

- **"Issue a Thomson Sale — Printable Quotation"** — a new section below the project line items. Fill
  in client / contact / site details and Save; this stores each line item's fully computed numbers
  (region, appliance, qty, site visits, training sessions, unit rate, appliance subtotal, add-on
  revenue, transport cost, total price, total cost, margin) — not just the raw inputs — plus the
  chosen "Customer transport share %" and the project totals, as one normalized `thomson_sales`
  record with its own reference number (`TH-YYYY-NNNNN`). Unlike Rate Card (where rate × qty is
  always reproducible later), a Thomson line's price depends on admin rates and team capacity that
  can change — so, matching the AMC `plans` precedent, each line item carries its own computed
  numbers, keeping a reprint months later accurate to what the customer was actually quoted.
- **Printable quotation** — Print generates an A4 document (company header, quotation details, the
  full line-item table, the total project price, and a signature block) from the saved record.
- **"Thomson Issued" tab** — lists every saved Thomson sale (reference, date, client, line count,
  total price, margin) with a Print button that reprints that exact quotation later.
- **Clear button** — the project line-items table didn't have one before; added so the next project's
  quote starts empty, same as VAS/AMC/Rate Card.
- **Dashboard tile** — a new "Thomson sales" group on the main Dashboard (total + this-month), same
  shape as the VAS/AMC/Rate Card tiles; clicking it jumps to the Thomson Calculator.

### Needs you

- Run `npm run db:migrate` to apply migration `023_thomson_sales.sql` before testing.
- After migrating and restarting the server, confirm: building a project quote (add a few lines),
  filling in client details, and saving works; printing shows the right lines, totals and margin;
  "Thomson Issued" lists the saved sale and reprints it; Clear empties the line items; and the
  Dashboard shows the new "Thomson sales" tile.

## Modification #45 — Thomson Quote Calculator: fixed overlapping table headers, added tier/base-rate shown per line

**Date:** 2026-10-02
**Status:** Built and verified (typecheck + build clean). No migration.

### What changed

- **Overlapping headers fixed.** The Thomson "Quote" table used `table-layout: fixed` with no
  column widths set, so all 11 columns were forced to an equal ~9% share regardless of content —
  long headers like "Appliance subtotal", "Add-on revenue" and "Transport cost" didn't wrap and
  spilled over their neighbors, making the header row unreadable. Gave each column an explicit
  width sized to what it actually needs, the same fix the VAS plan table and AMC appliances table
  already use.
- **Base rate + tier shown per line.** Each line's "Unit rate" cell now shows a small second line
  underneath: which quantity tier (`Base`, `50+`, `150+`, `300+`, `500+`) its rate was pulled from,
  and the un-discounted base rate it was discounted from — e.g. "Tier 150+ · base 74.00" — so the
  discount applied by that tier is visible directly in the calculator, matching the master workbook's
  tiered pricing. This is calculator-only (not shown on the printed customer quotation).

### Needs you

- No migration — pull and restart.
- Confirm on the Thomson Quote Calculator: the "Quote" table's header row reads cleanly with no
  overlapping text, and adding a line whose quantity crosses a tier threshold (e.g. 50, 150, 300, 500) shows the right tier and base rate under its unit rate.

## Modification #46 — Thomson Quote table: headers still overlapped after #45, allowed to wrap

**Date:** 2026-10-02
**Status:** Built and verified (typecheck + build clean). No migration.

### What changed

#45's fix (giving each column an explicit width) wasn't enough on its own — the global table style
still forced every header (`th { white-space: nowrap }`) onto a single line, so a long header like
"Appliance subtotal" still overflowed its column box and visually overlapped its neighbor whenever
the panel was narrower than the full un-wrapped header text needed.

Added a `.calc-quote-table` class (now on the Thomson Quote table) that lets its headers wrap onto
2 lines instead of overflowing sideways. Combined with #45's column widths, the header row now stays
within its own column at any panel width instead of spilling into the next one.

### Needs you

- No migration — pull and restart.
- Confirm the Thomson Quote Calculator's "Quote" table header row reads cleanly (wrapping onto 2
  lines where needed) with no overlapping text, including when the browser window/panel is narrower.

## Modification #47 — Thomson Quote Calculator: pulsing "Live" pill confirms dynamic updates

**Date:** 2026-10-02
**Status:** Built and verified (typecheck + build clean). No migration.

### What changed

Added a small "Live" pill on the right side of the "Quote" card heading in the Thomson Quote
Calculator. It pulses gently at rest (signaling the Quote table updates automatically), and flashes
more strongly for a moment every time the table actually re-renders — e.g. right after changing
"Customer transport share %", or adding/removing a line — so the dynamic update is visibly confirmed
rather than just assumed.

### Needs you

- No migration — pull and restart.
- Confirm on the Thomson Quote Calculator: the "Quote" card header shows a small pulsing "Live" pill
  on the right, and it flashes noticeably when you change the Transport share % or add/remove a line.

## Modification #48 — Thomson Calculator: "Additional Services" rates visible, admin can amend per quote

**Date:** 2026-10-02
**Status:** Built and verified (typecheck + build clean). No migration.

### What changed

The Thomson Quote Calculator now shows a new **"Additional Services"** card (Project Management Fee,
Site Survey, Testing & Commissioning, Training) with the exact rate / technician-hours / note values
currently set in Thomson Pricing Admin, so anyone using the calculator can see what's driving the
add-on revenue and cost in their quote.

- **Admin users** (`pricing_config.write` — matches who can already edit Thomson Pricing Admin) get
  editable Rate and Technician hours fields here. Changing one updates the Quote table immediately
  (the "Live" pill flashes, same as a Transport % change) — this is a **this-quote-only override**:
  it never writes back to the saved Thomson Pricing Admin defaults, so other quotes and future
  sessions are unaffected.
- A **"Reset to admin defaults"** button puts the values back to whatever Thomson Pricing Admin
  currently has, discarding the override.
- Everyone else (anyone with calculator access) sees the same rates as plain read-only values, so
  they know what's being used without being able to change it.
- Saving a Thomson sale captures whichever rates were in effect at Save time, same as every other
  computed number on the line — so a quote built with an amended rate reprints correctly later.

### Needs you

- No migration — pull and restart.
- Confirm as an admin: the "Additional Services" card shows editable Rate/Hours fields, changing one
  updates the Quote table's totals immediately, and "Reset to admin defaults" restores Thomson
  Pricing Admin's values.
- Confirm as a non-admin (management) user: the same card shows the rates as read-only text, with no
  Rate/Hours inputs and no Reset button.

## Modification #49 — Service Revenue Dashboard + Budget vs Actual (Excel-fed)

**Date:** 2026-10-05
**Status:** Built and verified (typecheck + build clean; workbook import and every dashboard query run against a real Postgres with your two master workbooks). Needs `npm install` and `npm run db:migrate` (024).

### What changed

Two new pages under **Management**, separate from the operational dashboard:

- **Service Revenue Dashboard** — Overview (revenue, jobs, units, average per job, top job type, monthly trend by year, revenue by job type / sales channel / salesperson / top customers) and Explorer (every job row, searchable, paged), with Year / Month / Job type / Channel filters.
- **Budget vs Actual** — monthly budget revenue and volume from the Service Budget workbook next to actual revenue and volume from the revenue data, variance and achievement %, year-to-date tiles, and the budget P&L (cost lines, OPEX, NOP, NP).

Until ERP gives us an API or table access, both are fed from your master workbooks. An admin uploads the **Service Dashboard master (.xlsm)** on the revenue page and the **Service Budget (.xlsx)** on the budget page. The server reads the "Revenue Source" sheet (the Excel-calculated Revenue is kept as-is — it is the canonical figure) and the budget "P&L -YTD" sheet. Each upload becomes a batch; the newest is active and older ones are kept as history. Management can view; only admin can upload (`revenue_dashboard.read` / `revenue_dashboard.write`).

### Under the hood

- Migration `024_revenue_dashboard.sql`: `revenue_import_batches`, `revenue_lines`, `budget_lines` + the two permissions.
- API: `POST /api/revenue-dashboard/import`, `GET /batches`, `/summary`, `/lines`, `/budget`.
- New dependency: `exceljs` (reads the workbooks on the server).
- Charts are plain SVG/CSS (no charting library; production CSP only allows same-origin scripts).

### Needs you

- `npm install`, `npm run db:migrate`, restart.
- As admin: upload the .xlsm on Service Revenue Dashboard and the .xlsx on Budget vs Actual; confirm the revenue total matches the workbook (AED 324,697 for the file you sent) and July–September volumes (444 / 573 / 299).
- As management: confirm you can view both pages but see no upload box.
- Data points worth a look in the source workbooks (shown as-is, not changed): about 58% of revenue has sales channel "REVIEW" (the remarks did not say HAA or INS), and the budget P&L's monthly OPEX (58,471) excludes Staff Travel and Staff Insurance while its own YTD column (723,734) includes them.

## Modification #50 — Service Revenue Dashboard: Reports tab, value labels, full drill-down

**Date:** 2026-10-05 · **Scope:** Management / Finance / Accounts · no new migration (uses 024) · `npm install`

**What changed**

- Service Revenue Dashboard now has Overview / Explorer / Reports tabs sharing one filter bar (Year, Month, Week, Job type, Sales channel, Cost status).
- Charts use the same Chart.js visuals as the legacy dashboard (self-hosted at `apps/web/src/vendor/chart.umd.js`, so the production CSP is unaffected). Monthly revenue trend shows the value (AED) on every stack; doughnut shows %; horizontal bars show AED at the bar end. Budget vs Actual has a labelled grouped chart.
- Reports: Drill-down (any dimension → any dimension → individual jobs with remarks), Monthly report (MoM %), Weekly report, Accounts Review (units pivot), Billing & cost, Customers (Pareto / concentration), Channel & sales, Exceptions (billing/channel/cost review, zero revenue, not approved, unmatched order, no customer, with AED at stake), Management summary (copyable text), Export to .xlsx (11 sheets).
- New API: GET /api/revenue-dashboard/group, /matrix, /exceptions, /export (revenue_dashboard.read).

**Needs you:** `npm install`, restart, `git push`. Open Service Revenue Dashboard → Reports and click through a drill-down to individual jobs.

## Modification #51 — Report export: full CSIDI-sheet columns on Jobs + "Revenue Logic" sheet

**Date:** 2026-10-05 · **Scope:** Management / Finance / Accounts · **migration 025** · re-upload the Service Dashboard workbook

**What changed**

- The Jobs sheet of the exported report now carries every column of the workbook's CSIDI sheet (Tranc, customer code, location, raw units, invoice status, derived type, calc qty, appliance category and its source, customer grouping, sites, trips, crew, discount tier/rate, base/net unit rate, transport, billing qty, proposed revenue, pricing status, review note and the eight "Before fix" columns), for CSIDI / CSIDO / CSIII jobs. Header colours separate the groups: navy = base job, teal = CSIDI sheet, brown = how the revenue is built, plum = what missing ERP data could change.
- New calculation columns per job: revenue basis, labour before discount, volume discount, AED 35 floor, labour after discount, transport, rebuilt revenue, workbook-minus-rebuilt (reconciles to 0.00 for all 849 CSIDI-sheet jobs in 2026), revenue per unit, change vs the 3 Oct fix.
- New "what if" columns: all units refrigerator/washer, all cooker, trips in Sharjah, not same customer/site, 3-person crew, CSIDO billed per unit; plus the assumptions behind each figure and Remarks flags (no activity wording, "only installation" wording, other products, models seen).
- New **Revenue Logic** sheet: current rules per job type, how the activity is classified, the rate masters in force (read from the workbook's Del+Install Pricing, Install Pricing and Calculation sheets), the AED value of every assumption (category, region, grouping/sites, crew, trips, CSIDO quantity basis, classification gaps, effect of the 3 Oct change), category-identification split, reconciliation, the Orion ERP fields still needed and the open management decisions.
- Upload now stores each CSIDI row against its revenue line (joined on Inv/Del No and job type; all 1,165 CSIDI/CSIDO/CSIII lines matched) and the rate masters on the batch.

**Needs you:** `npm run db:migrate` (025), restart, then **re-upload the .xlsm** on Service Revenue Dashboard (older uploads have no CSIDI columns; the Logic sheet shows built-in rates for them). Export a report and check the Jobs and Revenue Logic sheets.

## Modification #52 — Reports page: download service records as Excel

**Date:** 2026-10-05 · **Scope:** Sales / Management / Admin · migration 026 · no new package

**What changed**

- New **Reports** page under Records (the legacy portal's "Download service reports" tab): pick a record type, a date range (this month, last month, year to date, custom, all) and optional search text, preview the rows, then download a formatted Excel workbook.
- Record types: Quotations, Inspection Reports, AMC Contracts, Thomson Sales, VAS Sales, Rate Card Sales, Service Job Cards and Scheduler (appointments). Each type only appears if the user's role can already read that record type.
- Every download is written to the audit log (report, range, search, rows) so it shows on the Activity log.
- New API: GET /api/reports, GET /api/reports/{type}, GET /api/reports/{type}/export. Migration 026 gives sales and management the reports.read permission (admin already had it).

**Needs you:** `npm run db:migrate` (026), restart, open Reports, pull a report and open the downloaded file.

## Modification #53 — Activity log screen: who did what, with filters

**Date:** 2026-10-05 · **Scope:** Admin / Management · no new migration (uses 026) · restart

**What changed**

- New **Activity log** page under Admin (the legacy "Activity Log" tab): every audit event with the time (Dubai), the user, a readable action name and the details, filtered by date range (today, last 7 / 30 days, custom, all time), user, area and free-text search, 50 per page.
- The audit trail now also records sign-ins, sign-outs, failed sign-ins (with the email tried), team-login created / changed, and report downloads, so the log answers "who signed in and who changed what".
- New API: GET /api/audit-events and GET /api/audit-events/filters (audit.read, granted to management by migration 026; admin already had it).

**Needs you:** restart, sign in and out as a couple of users, then open Activity log as admin or management and filter by user and area.

## Modification #54 — Rate Card page (read-only) replaces the Rate Card Calculator

**Date:** 2026-10-05 · **Scope:** everyone signed in · no new migration (uses 026) · restart

**What changed**

- The **Rate Card Calculator** (quote building, "Rate Card Issued" list, sale certificate) is removed from the Quote Calculators group. The rate card is a price list, not a calculator.
- New **Rate Card** page under Records: Warranty Repairs, Non-Warranty Repairs (Customer Paying) and Inspections & Site Visits show their activity rates.
- **Delivery & Installations** and **Installations** show base rates per appliance (standard and batch), the quantity-discount tiers, transport per trip by region and the minimum unit rate, taken from D+I Admin Entry. An info tooltip and a note say these two depend on the D+I Admin Entry factors, so they are base rates rather than final quotes.
- Internal cost inputs (technician cost per hour, minutes per appliance, trip capacity) are never sent to the page.
- New API: GET /api/rate-card (rate_card.view, granted to user, sales, management and admin by migration 026).
- Old Rate Card sales stay in the database and can be downloaded from Reports (Rate Card Sales); the dashboard "Rate Card sales" tile now opens Reports.

**Needs you:** restart, open Records > Rate card. Change a rate in Rate Card Admin or D+I Admin Entry and check the page follows.

## Modification #55 — Role matrix editor, change password, forced change on first login

**Date:** 2026-10-05 · **Scope:** Admin (matrix, reset); every signed-in user (change password) · migration 027 · restart

**What changed**

- New **Roles & permissions** page under Admin: a grid of every permission against the User, Sales and Management roles. Tick or untick, then Save. The Administrator column is fixed (it always has everything). Each save is written to the Activity log (added / removed permissions) and applies the next time that person opens a screen.
- **Change password** in the account menu: current password, new password (12+ characters), repeat. Other devices signed in with the old password are signed out.
- **Forced change on first login:** a login an admin creates, or whose password an admin resets, must choose its own password before anything else works (the API refuses every other call until then; the dialog cannot be dismissed, only signed out of).
- **Reset password** button on Team logins: sets a temporary password and signs that person out everywhere.
- **Fix:** screens and menus now follow the permissions stored in the database (the role matrix) instead of a fixed list, so what a person sees matches what the server allows.
- New API: POST /api/auth/change-password, GET /api/role-matrix, PUT /api/role-matrix/{role}; PATCH /api/auth/users/{id} accepts a password.

**Needs you:** `npm run db:migrate` (027), restart. Add a test login, sign in as it, choose a new password; then untick a permission for Sales and check that screen disappears for that login.

## Modification #56 — Awaiting drafts screen

**Date:** 2026-10-05 · **Scope:** anyone who can view scheduling (scheduler.read); promote / cancel need scheduler.write · no migration · restart

**What changed**

- New **Awaiting drafts** page under Service desk, with a count badge in the menu: every draft schedule still waiting, oldest first, each showing its jobs (complaint, customer, region, technician, date and time, complaint status).
- **Promote** turns the draft's jobs into appointments; **Cancel draft** (asks you to click twice) discards it. A job whose complaint is no longer Ready for Scheduling is flagged and the server refuses to promote it, with the reason shown.
- New API: GET /api/schedules/awaiting (scheduler.read). Promote and cancel use the existing endpoints, which are already logged in the Activity log.

**Needs you:** restart, then create a draft (API) and check it appears, promotes and cancels.

## Modification #57 — Technician daily list, batch print and appointment sheets, monthly export with TAT

**Date:** 2026-10-06 · **Scope:** anyone with appointments.read (list, print); reports.read (export) · no migration · restart

**What changed**

- New **Daily schedule** page (Service desk): pick a day or range (Today / Tomorrow buttons), group by **Technician** or **Branch**, optionally include cancelled. Jobs without a technician are highlighted and counted.
- **Print list:** one page per day and technician (or branch) with customer, address, item, fault, warranty and a "Done" box. **Print appointment sheets:** one A4 sheet per appointment (details, fault, blank Work done / Parts used, technician and customer signatures), in the same order. Each row also has a single **Sheet** button.
- **Reports:** new **Pick a month** range for the monthly export. The Scheduler report gains Complaint No, Complaint Logged, **TAT (days)** and **Days Open**; Service Job Cards gain Finalised At and **TAT (days)**.
- TAT is counted in Dubai calendar days from when the complaint was logged (appointment booked, if none) to when the appointment was closed or the job card finalised. Cancelled appointments get no TAT; open ones show Days Open instead.
- New API: GET /api/appointments/daily-list (appointments.read, max 31 days).
- WhatsApp / mailto confirmations (item 6) are parked.

**Needs you:** restart, open Daily schedule for a day with appointments, print the list and the sheets, then export a month from Reports and check the TAT column. Please confirm TAT should start at complaint logged (not at booking).

## Modification #58 — Stock master and item-code lookup

**Date:** 2026-10-06 · **Scope:** upload and status need stock.write (admin only, can be granted in Roles & permissions); item search needs stock.read (all roles) · migration 028 · restart

**What changed**

- New **Stock master** page (Admin): pick the channel (JDI, JMS or TGE), choose the ERP "Current Stock Valuation" .xlsx, upload. Title rows above the header and the "Summary:" footer are ignored; the header row is found by looking for ItemCode.
- Two tables: `stock_positions` keeps the exact ERP columns, one row per location per item, and is replaced for that channel on every upload. `stock_items` is the unique list by ItemCode (ItemDesc, Grade, MainGroup, Group, SubGroup, Brand, TYPE) used for search.
- Newest upload wins when channels disagree about an item; the upload report lists every changed item, marks the ones last written by another channel, and shows file warnings. Items missing from a newer file are kept and counted as "not in the latest file".
- Item search (code or part of the description, MDA and SDA only) on: New request (Serial number or item code, fills Brand and Model), Warranty approvals (Item description) and the VAS sale form (Item code and Item description).
- Stock, WAC and Value are stored but not used anywhere yet.
- New API: POST /api/stock/upload (multipart: file, channel), GET /api/stock/status, GET /api/stock/items?q=. Uploads are written to the Activity log (stock.uploaded).

**Needs you:** `npm run db:migrate` (028), restart, hard-refresh. Upload the three ERP files, then type a code on New request.

## Modification #59 — Walk-in service job card and shared item picker

**Date:** 2026-10-06 · **Scope:** walk-in needs service_job_card.write; item search needs stock.read · migration 029 · restart

**What changed**

- New **Walk-in job card** page (Service desk): a short intake form for a customer who comes straight to the service centre, with no complaint, appointment or quotation. Required: customer name, contact, item (model, description or item code) and the complaint. Optional: serial number, purchase date, accessories received, condition notes, warranty details.
- Walk-in cards get their own number series, `WJC-YYYY-NNNNN`, and a printable intake receipt. The receipt terms are generic and need your wording review.
- A duplicate check on the contact number (last 9 digits) warns about open complaints, appointments and walk-in cards for the same customer.
- Turnaround time for walk-ins is counted from intake. For other cards it is still counted from the complaint logged, then the job card date.
- Job cards from complaints, appointments and quotations gain the same item fields (item code, main group, group, sub group, serial number, purchase date, accessories, condition notes) and show them on the detail view and print.
- **Item picker** on New request, Appointment scheduler, Warranty approvals, VAS sale and all job card forms: type a model, description or item code and pick a match; brand, sub group, group and description fill in and are highlighted "auto-filled". Choosing a brand first limits the model list to that brand. A group filter is available. Text not in the stock master is always allowed and flagged "not in stock master". Spare-part brands are listed last; non-product groups are hidden.
- Migration 029 also fixes a latent constraint: job cards created from a quotation were rejected because source_type only allowed Scheduler. It now allows Quotation and Walk-in.
- New API: POST /api/job-cards/walk-in, GET /api/job-cards/walk-in/contact-check, GET /api/stock/facets; GET /api/stock/items now takes brand and group.
- The public complaint form is unchanged because it is unauthenticated.

**Needs you:** `npm run db:migrate` (028, 029), restart, hard-refresh. Open Walk-in job card from the Service desk menu.

## Modification #60 — Completed appointments awaiting a job card

**Date:** 2026-10-06 · **Scope:** service_job_card.read for the list, service_job_card.write for Create · no migration · restart

**What changed**

- A completed appointment with no service job card used to show up nowhere: the complaint was closed, the appointment was completed, and the job card did not exist yet. These are now listed under **Service job cards → status filter → Awaiting job card**, oldest completion first, with the appointment, complaint reference, customer, item, technician and a **Create job card** button that opens the pre-filled job card form for that appointment.
- The **Dashboard** job card tiles have a new **Awaiting job card** tile with the count. Clicking it opens the same list.
- New API: GET /api/job-cards/awaiting (search, page, pageSize); the dashboard summary gains jobCards.awaitingCreation.

**Needs you:** restart and hard-refresh. No migration.

## Modification #61 — Revenue dashboard email draft, activity logging, complaint warranty classification

**Date:** 2026-10-06 · **Scope:** revenue_dashboard.read for the draft and the logging; complaints.write for the classification · no migration · restart

**What changed**

- **Email draft** button on Revenue dashboard → Reports, next to Management summary. It opens your own mail app with the management summary for the period on screen filled in as the body and the period in the subject. Nothing is sent. Mail apps cap long mailto links, so a long summary is shortened in the draft and the full text is copied to the clipboard to paste below.
- **Activity logging for the revenue dashboard.** The Activity log now records: Revenue dashboard viewed (per tab and per Reports view, at most once per 10 minutes each), Revenue report downloaded (with the filters used), Revenue summary email drafted, Revenue summary copied.
- **Warranty classification on complaints** (In Warranty / Out Warranty). The field and its link to appointments already existed in the database but nothing in the portal could set it. The complaint's Notes panel now has a Warranty classification select; it can be saved with or without notes, shows in the complaint details, and is carried into the appointment's job warranty when one is booked.
- New API: POST /api/revenue-dashboard/activity (query: action, view, period). POST /api/complaints/{id}/notes now accepts notes, warrantyClassification, or both.
- The public complaint form is unchanged: customers do not classify their own warranty.

**Needs you:** restart and hard-refresh. No migration.

## Modification #62 — Formatted (HTML) management email

**Date:** 2026-10-06 · **Scope:** revenue_dashboard.read · no migration · restart

**What changed**

- New **Formatted email** button on Revenue dashboard → Reports, next to Email draft. It builds a styled management email for the period on screen and shows a preview: navy header, headline movement versus the prior month, three KPI tiles (revenue, jobs, units), then plain tables under a coloured heading band for each: revenue by job type, by sales channel and by salesman, the last 6 months with the change against the month before, and items for finance review; then the sign-off and the basis note. No charts or bars.
- Mail links cannot carry formatting, so there are three ways to use it: **Copy formatted email** (paste into a new Outlook or Gmail message and the layout stays), **Download as email draft (.eml)** (opens in Outlook as an editable draft with the layout; add recipients and send), or **Download .html**.
- Built from tables and inline styles only so it renders the same in Outlook, Gmail and phones. A plain-text version is included inside the .eml for clients that need it.
- Nothing is sent from the portal. Using it is logged in the Activity log as "Revenue summary email drafted".

**Needs you:** restart and hard-refresh. No migration. Open the .eml in the Outlook you normally use and tell me if anything renders differently from the preview.

## Modification #63 — Filters apply as you type or pick

**Date:** 2026-10-06 · **Scope:** web only · no migration · hard-refresh

**What changed**

- The six list pages that had an **Apply filters** button now filter live: Complaints, Appointments, Service job cards, Quotations, Inspections and Warranty approvals. Drop-downs and dates apply the moment you change them; the search box applies 300 ms after you stop typing, or at once on Enter. The Apply filters buttons are removed. (Reports, Activity log, the revenue dashboard and the other newer pages already worked this way.)
- This also fixes "All statuses shows only Completed" on Service job cards: choosing All statuses changed the drop-down but the list stayed on the previous Completed result until Apply was clicked. It now reloads immediately.
- The two end-to-end tests that clicked Apply filters no longer do.

**Needs you:** hard-refresh. No restart or migration needed.

## Modification #64 — Budget versions, stream mapping and variance on closed months (Priority 5: #14, #16, #17, #18; #15 partly)

**Date:** 2026-10-06 · **Scope:** revenue_dashboard.read / write · **migration 030** · restart

**What changed**

- New **Budget Variance** page (Admin menu) with three tabs. **Variance**: budget vs actual revenue by stream and fiscal month (Jul-Jun), with quantity budget/actual, totals on closed months only (the running month is shown faded). **Budget versions**: original / revised / forecast per fiscal year; draft is editable, approved is locked (create a revised copy to change numbers), one active version per fiscal year, archive. **Stream mapping & settings**: which workbook job type or portal record feeds which stream, the stream list, fiscal start month, VAT rate, closed-months rule. All of it is data, so new job types, streams or a new budget version need no code change.
- Seeded from the finance meeting: streams Warranty Repairs (CSIJW), Non-Warranty (CSIJO), Del + Install (CSIDI), Delivery only (CSIDO, its own stream, per trip), Installation (CSIII), Inspections / Visits, Projects / Thomson (CSOSC, rate card, Thomson), Standard PMC / AMC, VAS; the original FY 2026-27 budget per stream; VAT 5%; PMC budget restated ex-VAT; revenue variance only.
- Actuals now come from the master workbook upload plus portal records that carry a price: VAS sales (plan fee), rate card sales, Thomson sales. Job types with no mapping are listed so nothing is silently dropped.
- Budget defects (#18): the stream budget no longer depends on the workbook's P&L sheet (defects 3, 4, 5 and the YTD-vs-full-year comparison in 2 are avoided because variance compares closed-month budget with closed-month actual). Hard-coded overrides and monthly phasing are now an editable phasing row per version. The workbook's OPEX excluding staff travel and insurance (defect 1) is outside revenue variance and is declared, not fixed.

**Not done yet (needs a decision or data)**

- Job cards carry no billed amount in the portal (CSIJW/CSIJO/CSIDI come from the Excel/ERP), so those streams still need the workbook upload until ERP data arrives.
- AMC contracts: the saved contract keeps the appliance schedule value and three plan prices but not which plan was sold, so AMC revenue cannot be counted yet. This is the pending #11 (quote-to-contract link and plan selector).
- Current-rate vs proposed-rate side by side (needs the Revenue_Rates table from Service_Dashboard_Master_ACC_NEW_CSIII.xlsm).
- Original phasing percentages are a placeholder (Jul 8% ... Jun 6% as in the workbook, middle months assumed); please confirm in the Budget versions tab.

**Needs you:** run `npm run db:migrate` (030), restart, hard-refresh.

## Modification #65 — Sidebar grouped: Finance and Pricing Masters

**Date:** 2026-10-06 · **Scope:** web only · no migration · hard-refresh

**What changed**

- The sidebar had grown too long. Eight entries are now two: **Finance** (Service Revenue Dashboard, Budget vs Actual, Budget Variance) and **Pricing Masters** (VAS Pricing Master, Rate Card Admin, D+I Admin Entry, AMC Admin Rates, Thomson Pricing Admin).
- Each page shows a tab strip at the top to switch between its group's pages; the sidebar entry stays highlighted while you are in the group, and reopens the last tab you used. The pages, permissions and data are unchanged (Finance needs revenue_dashboard.read, Pricing Masters needs pricing_config.read).

**Needs you:** hard-refresh. No restart or migration.

## Modification #66 — Walk-in job card matches the complaint / appointment fields; clearer error messages; fix for saving stream mapping

**Date:** 2026-10-06 · **Scope:** service_job_card.write, revenue_dashboard.write · **migration 031** · restart

**What changed**

- **Walk-in job card** now captures everything the New request form and appointment scheduling capture: customer type (B2C / B2B, required), email, region, B2B branch / school with the same master-list lookup (it also fills the sales order no. and salesman), site contact person and number, sales order no., salesman, sales channel and an optional technician. For B2B the contact number becomes optional when a branch / school is given, as in New request. These fields are also on the service job card edit form, the job card print and the walk-in intake receipt. Appointment-sourced cards show the appointment's own values for the new fields.
- **Bug fix:** saving Stream mapping & settings failed with "An unexpected error occurred" because the audit entry used a non-numeric target id. Fixed.
- **Errors:** an unexpected server error now shows its real reason in the message (first 300 characters), and an invalid request lists which fields are wrong, instead of the generic text.

**Needs you:** run `npm run db:migrate` (031) and restart.

## Modification #67 — Dashboard redesign and live Kanban board

**Date:** 2026-10-06 · **Scope:** dashboard.read · **migration 032** · restart · hard-refresh

**What changed**

- **Overview tab** restyled in the CRM style: a row of headline numbers (open cases, appointments today, awaiting job card, late cases, average TAT with on-time %), then two sections, **Service desk** (complaints, appointments, service job cards, warranty approvals) and **Sales & contracts** (quotations & inspections, VAS, AMC, Rate Card, Thomson). Each group is a card with compact tiles and bars. Every tile still opens its filtered list; the headline numbers are clickable too. Dark theme, keyboard focus and reduced-motion are supported. The status bars now actually fill (they were rendering empty before).
- **Kanban board tab** (live, refreshes every minute and on the Refresh button): columns Scheduled, In progress on site, Awaiting job card, Job card open, Job card in progress, Completed (last 14 days). Cards are appointments and job cards (walk-in, scheduler, quotation) with reference, customer, item, B2C/B2B and warranty chips, technician or visit date, and a TAT badge. Filters: search, technician, customer type, turnaround. Clicking a card opens that appointment or job card.
- **TAT** = Dubai calendar days from complaint logged (else walk-in intake / job card date) to now, or to completion. On track up to 3 days, at risk after that, late from 5 days. The thresholds are settings (revenue_settings keys tat_target_days, tat_late_days, seeded by migration 032); there is no screen to edit them yet.
- New API: GET /api/dashboard/board (dashboard.read).

**Not included:** drag-and-drop between columns (status changes still happen on the appointment / job card, so the board cannot drift from the records). Each column shows at most the 60 oldest cases.

**Needs you:** run `npm run db:migrate` (032), restart, hard-refresh. Please confirm the 3 / 5 day thresholds, and whether TAT should start at booking instead of complaint logged.

## Modification #68 — Appointments calendar redesign with status colours

**Date:** 2026-10-06 · **Scope:** appointments.read · web only · no migration · hard-refresh

**What changed**

- The calendar is compact: a month shows only the weeks it needs (5 rows instead of always 6), cells are shorter, and each appointment is a one-line chip with the customer name and the last digits of the reference. A day with more than 3 appointments shows "+N more", which opens that week.
- **Status colours** on the calendar chips and as a left accent on the list rows: Scheduled blue, In Progress amber, Completed green, Cancelled red (name struck through). A legend above the calendar shows the count of each status in view.
- Cleaner toolbar: previous / next arrows, Today, the month title, and a Month / Week toggle. Today is a filled circle on its date; days from neighbouring months are dimmed. Week view shows the reference and status on each chip.
- Drag-to-reschedule, the status filter and search work as before. The list below the calendar is titled "All appointments".
- Dark mode: page titles and customer names in tables were dark on dark; fixed.
- **All appointments table** restyled: smaller type, uppercase column headers, compact rows with hover, customer name with the contact number beneath, technician shown by name with initials (the list showed a raw technician id before), status as a coloured pill, and a row count next to the title. The appointment list API now also returns `technicianName`.

**Needs you:** hard-refresh only.

## Modification #69 — Guided complaint workflow (no more skipping scheduling)

**Date:** 2026-10-07 · **Scope:** complaints.write · API + web · no migration · restart + hard-refresh

**What changed**

- **Scheduled and Closed can no longer be set by hand.** The API rejects them (409). A complaint becomes Scheduled only when an appointment with a technician is booked, and Closed only when that appointment is completed.
- Pending Information can now go straight to Ready for Scheduling.
- The Update status list starts on "Select the next status…", with the forward step listed first, so one click no longer ping-pongs between Under Review and Pending Information. Each option has a hint.
- A **Next step** card on every complaint says what to do now and offers one-click buttons (Start review, Ready for Scheduling, Go to Schedule appointment, Open appointment). Tooltips were added to the workflow stepper, the action tabs and the status options.
- A Scheduled complaint with no appointment (left over from the old bug) shows a warning and a "Reopen scheduling" button.

**Needs you:** restart the server, hard-refresh.

## Modification #70 — One job status (with Delivered) and full-detail record views

**Date:** 2026-10-07 · **Scope:** service_job_card.write · API + web · migration 033 · restart + hard-refresh

**What changed**

- **One status per job card.** "Job final status" is now the only status, shown as "Job status". The separate "Update job-card status" form is gone. The internal Open / In Progress / Completed / Cancelled value (used by the dashboard and TAT) now follows it automatically.
- New statuses: **Delivered** (item handed to the customer) and **Cancelled**. Full list: WIP, Spare pending, BER, Rejected, Repair Completed, Delivered, Cancelled.
- A job can be marked Delivered only from Repair Completed, BER or Rejected. If no delivery date is set, today's date is filled in.
- **Delivered and Cancelled cards are locked**: only an administrator can edit them (the API enforces it). Old job cards that were Completed became Delivered, and Cancelled stayed Cancelled (migration 033).
- The history now lists job-status changes, the list shows and filters by job status, and a Next step card says what to do at each stage.
- **Detail views redesigned** as CRM-style cards for the complaint, appointment and job card: a summary strip, then Customer, Product, Warranty and sales, Service record, Spare parts and charges (parts table and totals), Origin (complaint and appointment trail) and Record. Every captured field shows, with "Not provided" when empty. The appointment shows the technician name.

**Needs you:** run `npm run db:migrate` (033), restart the server, hard-refresh.

## Modification #71 — Compact entry forms and job-card list

**Date:** 2026-10-07 · **Scope:** web only · no migration · hard-refresh

**What changed**

- **New request, Walk-in job card, Daily schedule and the job-card editor** now use smaller labels, inputs and buttons, tighter spacing, and card sections with a small blue-tab heading, so each page fits far more on screen.
- **Service job cards list** uses the same small table text and compact status pills as the Complaint inbox.
- **Fixed:** the New request form stayed on screen under Walk-in job card, Daily schedule and the admin pages after you had opened New request. It is now hidden when you move to another page.

**Needs you:** hard-refresh only.

## Modification #72 — Compact Quotations and Inspections

**Date:** 2026-10-07 · **Scope:** web only · no migration · hard-refresh

**What changed**

- Quotations and Inspections (lists and the new / edit forms) use the same compact look as the other entry pages: smaller labels, inputs, buttons and table text, tighter spacing, and card sections.

**Needs you:** hard-refresh only.

## Modification #73 — Tabs on Quotations and Inspections

**Date:** 2026-10-07 · **Scope:** web only · no migration · hard-refresh

**What changed**

- Quotations and Inspections now have two tabs on the same page: **Created quotations / inspections** (the searchable list, and the details of the one you open) and **New quotation / inspection** (the entry form). They no longer show stacked together.
- Saving or cancelling a new record returns to the Created tab. The New tab is hidden for users who cannot create records.

**Needs you:** hard-refresh only.

## Modification #74 — Warranty, billing, invoices and out-of-warranty tracking

**Date:** 2026-10-08 · **Scope:** API + web + migration 034

**What changed**

- **Warranty status at New request** (In / Out), changeable by staff.
- **Final warranty status on the job card.** If it differs from the registered status, billing follows the final status. A reason is required for the change.
- **Job type is derived:** CSIJW (in warranty, billed to the sales channel; Raneesh Jose + GEMS branch bills to JDI via an admin rule) and CSIJO (out of warranty; choose Customer or Sales channel).
- **Payment by, ERP invoice number and date, payment mode (cash / online / bank transfer) and a payment confirmation** are recorded on the job card. Amount is entered on the job card; the portal does not issue invoices.
- **Delivery gate:** a job with an amount cannot move to Delivered until payment is handled (customer payer needs invoice no. plus confirmed payment; channel-billed jobs deliver straight away). Cards already Delivered are not affected.
- **Invoices page** (Job invoices tab and Billing rules tab) with filters and a Record button.
- **Dashboard:** new "Out of warranty jobs" section (pending delivery stages).
- **Reports:** Job Invoices and Sales Channel Reconciliation.

**Needs you:** run `npm run db:migrate` (applies 034), restart the server, hard-refresh.

## Modification #75 — Billing page for the accounts department

**Date:** 2026-10-08 · **Scope:** API + web · no migration · restart + hard-refresh

**What changed**

- **New Management → Billing page**, laid out like an accounts system: a filter bar (period, job type, payment by, bill to, stage, search), a totals strip (jobs, service charge, parts, adjustment, billed, invoiced in ERP, not yet invoiced) and three tabs.
- **Billing ledger:** one line per billed job with job type, registered vs final warranty, bill-to party, customer / branch, sales order and salesman, item code, brand, model and serial, main / group / sub group, service, parts, adjustment, billed amount, ERP invoice no. and date, payment mode and reference, stage and job status. Page total and grand total rows. Accounts can record the ERP invoice number and payment on a line (Record).
- **Bill-to statement:** one line per channel (or customer when the customer pays) with warranty and non-warranty amounts, billed, invoiced, not yet invoiced and paid, for the ERP billing run. "Jobs" opens that party's ledger.
- **Cost allocation:** billed amount split by brand, main group and group with brand subtotals.
- **Download Excel:** one workbook with the ledger, bill-to statement and cost allocation sheets for the current filters. Each download is logged in the Activity log.
- Dark-mode colours for the status labels.

**Needs you:** restart the server, hard-refresh. Billing shows for anyone who can read service job cards.

## Modification #76 — AMC quote to sold contract with plan sold (#11), and job-card billing as a revenue source

**Date:** 2026-10-08 · **Scope:** API + web + **migration 035** · restart + hard-refresh

**What changed**

- **AMC Issued tab** now shows a status for every saved AMC record: **Quote** (default), **Sold** or **Lost**. Pick the plan the customer took, choose the sold date and press **Sold**: the plan's price (ex-VAT and incl. VAT) is copied onto the record and fixed. **Lost** (with an optional reason) and **Reopen** take it back out. New endpoint `PATCH /api/amc-contracts/{id}/status`; the list accepts `?status=`. Every change is in the Activity log.
- **AMC revenue now counts.** Only Sold contracts count, at the sold plan's ex-VAT price, in the contract's start month (commencement date), under the Standard PMC / AMC stream on Budget vs Actual / Budget Variance.
- **Job cards as a revenue source.** New settings checkbox on Budget Variance → Stream mapping & settings: "Count CSIJW / CSIJO from portal job-card billing". Off by default. When on, warranty (CSIJW) and non-warranty (CSIJO) revenue comes from job-card billed amounts (ex-VAT) on the invoice date, for jobs that are invoiced or delivered, and the workbook rows for those two job types are ignored so nothing is counted twice. The two job-card sources map to the Warranty and Non-Warranty streams like any other source.

**Note:** AMC records saved before this change are Quotes, because the plan sold was never recorded. Mark each one that was sold, with its plan and date, for it to count as revenue.

**Needs you:** run `npm run db:migrate` (035), restart, hard-refresh.

## Modification #77 — Google Sheet migration tooling and test-data cleaner (prepared, parked)

**Date:** 2026-10-08 · **Scope:** tooling only (no screens, no migration, nothing runs at start-up)

**What changed**

- `npm run import:sheets` reads an exported "Jackys Distribution" .xlsx and loads technicians, appointments, job cards, quotations, inspections and Thomson proposals. Default is a **dry run** that writes nothing and saves an issues report (`exports/import-report`). `--apply` needs `--confirm <database name>` and `--as <admin email>`, writes in one transaction, compares counts and money totals with the sheet and rolls back on any mismatch. `--verify` repeats the comparison later. Re-running skips what is already imported (legacy_references).
- Sheet problems are fixed in the importer and listed in the report: shifted JSON column, mixed date formats, phone numbers (leading 0, two numbers in a cell), text money, warranty wording, technician and brand spellings, junk invoice numbers, missing close times, job cards with a blank date (JC-017 to JC-020) are skipped, and a second job card on the same appointment is imported as an unlinked walk-in and flagged (or left out with `--duplicates skip`). After skipping, 119 job cards import, 5 of them flagged duplicates.
- Not migrated: complaints, B2B customers, users, role access, activity log, AMC, VAS, the pricing admin tabs. Drive links of job-card photos are added to the job card's condition notes.
- `npm run db:clear-test-data` shows (dry run) or removes (`--apply --confirm <database name>`) all transactional test entries and keeps logins, roles, B2B branches, salesmen, sales channels, pricing, billing rules, stock master and the budget/revenue workbook data. `--technicians` also clears the technician master.
- Runbook: `docs/migration/GOOGLE_SHEET_MIGRATION.md`.
- Checked on a scratch database loaded from your real export: 149 appointments, 119 job cards, 8 quotations, 4 inspections, 3 Thomson proposals imported with matching counts and totals; second run created nothing. 7 unit tests and 1 integration test added.

**Needs you:** nothing now. Run it only when end-to-end testing is done: dry run, review the issues CSV, clear test data, import, verify. Duplicates decision made: keep the 5 remaining duplicate-appointment cards as flagged walk-ins.

## Modification #78 — MDA bills the rate card charge; payment fields only for customer-paid jobs; channel by default in the ledger

**Date:** 2026-10-08 · **Scope:** API + web · no migration · restart + hard-refresh

**What changed**

- **MDA service charge.** When a job card's main group (product category) is MDA, the service charge is always the Rate Card's "MDA – Standard" amount, in warranty and out of warranty, whatever the billing rule, channel or payer, and it replaces any typed charge. It is read from the live rate card on every save, so a rate change applies to the next save. On the form the service charge fills in and locks as soon as the item is picked or the main group is MDA. Spare parts are added on top. Other groups keep the typed charge.
- **Payment fields.** Payment mode, payment reference and payment confirmed are greyed out unless the customer pays (Payment by = Customer, or Automatic on a B2C out-of-warranty job). Same on the Billing and Invoices record panels.
- **Ledger.** Anyone who is not the paying customer is billed through the channel, so jobs with no payer recorded now show as billed to the channel (stage Not invoiced / Invoiced to channel) instead of "Payer not chosen". The Payer = Sales channel filter includes them. A job with a service charge or spare parts is in the ledger automatically (billed amount = service charge + parts, or the amount chargeable).
- Tests: unit, integration (MDA in and out of warranty, ledger payer) and two end-to-end checks.

**Needs you:** restart and hard-refresh. No migration. Existing MDA job cards pick up the rate card charge the next time they are saved.

## Modification #79 — Clickable calendar days; WhatsApp and email messages from an appointment

**Date:** 2026-10-09 · **Scope:** API + web + migration 036 · run `npm run db:migrate`, restart, hard-refresh

**What changed**

- **Calendar day select.** Each calendar date is now a button. Click a date (or the empty space in its box) and the appointment list below shows only that day; the date is highlighted and a bar shows "Friday 9 October 2026: 2 appointments" with a **Show all dates** button. Clicking the selected date again also clears it. The selection is simply From = To in the date filters, so the filters, list and calendar always agree. The month grid keeps showing every appointment.
- **Message action.** Appointments that are Scheduled or In Progress get a **Message** button in the list (people with edit access only). It opens the appointment with a new **Send message** panel: customer "appointment booked", customer "appointment rescheduled", and technician "new job assigned". Each has a **WhatsApp** and an **Email** button, plus a text preview.
- **How it sends.** WhatsApp opens `wa.me` with the number and text filled in (UAE numbers are normalised to +971; the first number is used if a cell has two). Email opens a mailto draft. Staff press Send in their own WhatsApp or mail app, so the message goes from whichever number or mailbox is signed in there (use the service centre's). The portal cannot confirm delivery.
- A channel with no recipient (no customer email, technician with no phone or email, no technician assigned) is greyed out with the reason.
- Completed and Cancelled appointments show no message actions. Their earlier message history stays visible.
- **History.** Every prepared message is saved (who, when, channel, recipient, text) in the new `appointment_messages` table (migration 036), shown under "Messages prepared", and written to the Activity log as `appointment.message_prepared`.
- API: `GET /api/appointments/{id}/messages` (drafts + history), `POST /api/appointments/{id}/messages` (records it and returns the link).
- Tests: 7 unit, 1 integration, 4 end-to-end. `db:clear-test-data` also clears the new table.

**Not included:** automatic sending and delivery status. That needs the paid WhatsApp Business Cloud API (Meta verification, approved templates, public HTTPS); the message text and history built here carry over to it. A "cancelled" notice is not offered because cancelled appointments show no actions.

**Needs you:** run `npm.cmd run db:migrate` (036), restart, hard-refresh.

## Modification #80 — New request books an appointment directly, with a Complaint source

**Date:** 2026-10-09 · **Scope:** API + web + migration 037 · run `npm.cmd run db:migrate`, restart, hard-refresh

**What changed**

- **New request no longer creates a complaint.** The staff New request screen (for requests that arrive by email, WhatsApp, phone or through a salesman) now books an appointment straight away. There is no CMP- reference and it does not go through the Complaint inbox. The reference is the appointment number (APT-YYYY-NNNNN), and the job then follows the usual path: appointment, job card, billing.
- **Complaint source** (required): Email, WhatsApp, Phone or Salesman. Choosing Salesman shows a **Salesman** dropdown from the salesmen master list, and it is required. The source is stored on the appointment (`complaint_source`) and shown in the appointment details.
- **Appointment date** (required) and **Technician** (optional) are now on the form. The technician's daily cap still applies.
- **B2B check (advisory).** For a B2B request with source Salesman, if the chosen salesman is not the one the B2B branch master lists for that school, the form shows a warning as soon as both are chosen, and again after booking. It never blocks the booking, since billing runs from the service job card. B2C is never checked.
- B2B contact number stays optional, as on the complaint form.
- The public request form and the Complaint inbox are unchanged: customer self-service requests still create CMP- complaints and are scheduled from the inbox. Appointments created from a complaint have no source.
- The New request menu item and screen now need appointment edit access (was complaint edit access).
- Tests: 1 integration test (source saved, no complaint created, Salesman needs a salesman, warning on mismatch, none on match or B2C) and 2 end-to-end tests; the old end-to-end New request test was rewritten.

**Needs you:** run `npm.cmd run db:migrate` (037), restart, hard-refresh. The CMP-261009-001 test request you created stays in the Complaint inbox as it was.

## Modification #81 — Help text is a tooltip everywhere, not a line on the page

**Date:** 2026-10-09 · **Scope:** web only · no migration · hard-refresh

**What changed**

- Every static help or explanation line in the portal is now an (i) tooltip: hover or tab to the icon to read it. Field help sits beside the field label (for example Warranty status, Technician, Job status, Final warranty status, Payment by, Payment confirmed, Service charge on MDA jobs). Section help sits beside the section heading (the pricing admin tables, the calculators' Issued tabs, Transport, Additional Services, Upload ERP stock file, Refresh data). Page-level explanations are an "About this page" (i) at the top right of the page.
- This covers the New request form, Salesmen and channels, the pricing admin pages, the VAS / AMC / Thomson calculators, Rate card, Reports, Activity log, Daily schedule, Awaiting drafts, Roles and permissions, Revenue and Budget dashboards, Technicians, Team logins, Invoices, Billing rules, stock upload, the password dialogs, and the message panel on appointments.
- Left as normal text on purpose: loading messages, errors, empty states ("No ... yet"), permission messages, save confirmations, validation and live warnings, and counts. Those report what is happening now rather than explain a field.
- Standing rule from here on: new help text is added as a tooltip (`tipHtml()` in the script, or the `tooltip` markup in the page), never as an inline line.
- Test: an end-to-end check that the New request form has no inline help text and shows the tooltip on hover.

**Needs you:** hard-refresh only.

## Modification #82 — Service job card: locked Period from, warranty days pill, full-width card, sections after creation

**Date:** 2026-10-09 · **Scope:** web and API · no migration · restart and hard-refresh

**What changed**

- **Period from** is now set automatically to the time the job card is created and cannot be edited (the field is read-only and the server ignores any value sent for it). An (i) tooltip explains this. It applies to job cards from an appointment, from a quotation and walk-in job cards. Older cards with no value stay blank.
- **Purchase date** now shows a pill beside its label with the warranty days remaining (one year from the purchase date), for example "300 warranty days left", or "Warranty expired" in red. It updates as the date is typed.
- **Job card details** card on an open job card now uses the full width like the cards above it (it was shrinking to its content, about 408 px wide).
- **Create service job card** (from an appointment or a quotation) now shows only the details sections before the job card exists. Parts used, totals, job status, warranty and billing and everything below appear after the card is created, when the job is in WIP and moves on from there.
- Tests: 1 end-to-end test (Period from locked, pill values, create form hides the later sections, open job card still shows them) and an integration assertion that Period from is stamped on creation.

**Needs you:** restart the API and hard-refresh.

## Modification #83 — Job card page split into two tabs; sign-in lands on the dashboard

**Date:** 2026-10-09 · **Scope:** web only · no migration · hard-refresh

**What changed**

- **Service job card page now has two tabs.** "Job card" is the read-only view (the summary details, attachments and job-card history). "Edit job" is the editing form (guidance box and Job card details). The two no longer sit one under the other on the same page.
- A job opens on **Edit job** unless its status is **Delivered**, in which case it opens on **Job card** (read-only). Delivered jobs can still be edited by an admin through the Edit job tab. Users without edit access see only the Job card tab.
- **Sign-in always lands on the Dashboard** for anyone who has dashboard access (and at least one other workspace); it no longer opens the Complaint inbox. Users without dashboard access land as before.
- Tests: one new end-to-end check for the two tabs; existing end-to-end tests updated for the new landing page and tab layout.

**Needs you:** hard-refresh.

## Modification #84 — Segmented tabs across the portal

**Date:** 2026-10-09 · **Scope:** web only (styling) · no migration · hard-refresh

**What changed**

- Every tab bar in the portal now uses the same segmented look: the tabs sit in a light grey track and the active tab is a raised white chip with bold navy text. This covers the job card Job card / Edit job tabs, quotation and invoice tabs, billing tabs, dashboard Overview / Kanban tabs, Reports sub-tabs, the calculators' tabs, the vertical action tabs and the sign-in / first-time setup tabs. Dark theme has its own track and chip colours.
- Keyboard focus on a tab is a slim blue ring around the chip. The earlier amber focus box was replaced with a blue ring portal-wide.
- The active item in the left menu has a solid accent bar and a light highlight. The current workflow step and the selected calendar day use a plain solid marker. No glows anywhere.

**Needs you:** hard-refresh.

## Modification #85 — Edit job form split into section cards

**Date:** 2026-10-09 · **Scope:** web only · no migration · hard-refresh

**What changed**

- The **Edit job** tab is no longer one long form. It is split into titled section cards, the same way the read-only Job card tab is: **Customer**, **Product**, **Job details** (job card date, technician, salesman, sales channel, sales order no., legacy reference), **Service** (complaint, service rendered, period), **Parts and charges**, **Status and delivery**, and **Warranty and billing**.
- Fields only moved between cards; nothing was added or removed, and saving works as before. When a job card is first created, the last three cards stay hidden until the card exists (as in #82).

**Needs you:** hard-refresh.

## Modification #86 — Printing: customer copy, technician batch print, appointment print, logo

**Date:** 2026-10-09 · **Scope:** web and API (daily list fields) · no migration · restart and hard-refresh

**What changed**

- **Service job card print now asks which copy.** Print opens a small chooser: **Customer copy** (for the customer, B2C or B2B: no amounts at all. The parts list shows part number, description and quantity only; no prices, totals, service charge, amount chargeable, invoice number, job type, payer, salesman, sales channel or sales order number) and **Internal copy** (the full job card with prices, charges and billing, for the sales team and accounts).
- **Daily schedule batch printing.** New **Technician** filter (All technicians, one technician, or Unassigned). Every appointment has a tick box, and each technician/branch group has a tick-all box. **Print list** and **Print appointment sheets** print only the ticked appointments; when nothing is ticked they print everything currently shown. The button labels show the scope, for example "Print list (3 selected)". So for a day with several visits you can filter to one technician, tick two jobs and print, then filter to the next technician and do the same.
- **Print one appointment.** The appointment details page has a **Print** button. The "Sheet" button on the daily schedule still prints a single sheet too.
- **Appointment sheet carries every captured detail:** appointment date, technician, customer name and type, contact number, email, customer number, address, region, branch / school and site contact, brand / model, item code, sub group, warranty, sales order, salesman, complaint source, complaint reference, status and the fault reported, plus blank Work done and Parts used boxes and signature lines.
- **JDI logo on every printout.** The same logo as the portal header now sits at the top of every printed document (job card, quotation, inspection, intake receipt, certificates, daily list and appointment sheets).
- Tests: end-to-end checks that the customer copy has no amounts, that the technician filter and tick boxes control what prints, and that printouts carry the logo.

**Needs you:** restart the API and hard-refresh.

## Modification #87 — Scheduled-only daily list, technician check before printing, print from Appointments, reschedule notice only when rescheduled

**Date:** 2026-10-09 · **Scope:** web and API · no migration · restart and hard-refresh

**What changed**

- **Daily schedule shows only Scheduled appointments.** Completed, In Progress and Cancelled ones are no longer listed, and the "Include cancelled" option is gone.
- **Technician must be assigned before printing.** If any appointment about to be printed (list, sheets, a single Sheet, or the Print button on the appointment details page) has no technician, a pop-up "Technician not assigned" lists those appointments. Clicking one opens it so a technician can be assigned; the print is not done until every printed appointment has a technician.
- **Print from the Appointments page.** The Appointments page now has a **Technician** filter (it also filters the list and the calendar) and **Print list** / **Print sheets** buttons. They print the scheduled appointments between the From and To dates (today when empty) for the chosen technician (all technicians when none), using the same list and sheets as the Daily schedule, and the same technician check.
- **"Customer: appointment rescheduled" message** is offered in the Send message panel only after the appointment's date has actually been changed. Before that, only "appointment booked" and the technician message appear.

**Needs you:** restart the API and hard-refresh.

## Modification #88 — Compact filter boxes on Appointments

The filter bar on the Appointments page (search, status, From, To, technician, Print list, Print sheets) now uses the same compact entry boxes and buttons as New request and Job cards: shorter height, smaller text, fixed widths so the controls sit on one row.

**Needs you:** hard-refresh. No restart or migration.

## Modification #89 — Job card create loads salesman and other fields from the masters

When a service job card is created from a completed appointment, the form now loads from the masters instead of only copying the appointment:

- **Salesman** comes from the B2B branch master for the appointment's branch / school (it used to show "Select a salesman"). The sales channel follows the salesman master; customer number and last sales order no. come from the branch master when the appointment has none.
- **Item fields** (model / item code, brand, description, main group, group, sub group) are checked against the stock master.
- Every field loaded from a master is shaded green with a "from master" tag on the create panel, and an (i) tooltip in the panel heading explains it. The Salesman field has its own tooltip saying it can be changed if the job should be credited to a different salesman.
- The same master lookup is used when the card is saved, so a field left untouched keeps the master value.
- New: `findStockItemByCode` (stock master), `enrichDefaultsFromMasters` (job card service), and the prefill response now includes `masterFields`. Test: tests/integration/job-card-master-prefill.test.ts.

**Needs you:** restart the API and hard-refresh. No migration.

## Modification #90 — Dashboard "Awaiting job card" tile showed every status

Clicking "Awaiting job card" on the Dashboard opened the Service job cards page with the filter set correctly, but the list showed all job cards. Opening the page and the tile click each started a load; the slower all-status response arrived last and overwrote the filtered list. The job card list now ignores any load that has been superseded by a newer one. Regression test added in tests/e2e/phase5-records.spec.ts (it fails without the fix).

**Needs you:** hard-refresh. No restart or migration.

## Modification #91 — Dashboard Service job cards now show WIP and the other job statuses

The Service job cards block on the Dashboard counted job cards by the record status (Open / Completed / Cancelled), so WIP, Spare pending, BER, Rejected, Repair Completed and Delivered never appeared. It now counts by job status, the same value the Service job cards list filters on, shown in workflow order (WIP, Spare pending, BER, Rejected, Repair Completed, Delivered, Cancelled). Clicking a tile opens the list filtered to that status. Test: tests/integration/dashboard-job-status.test.ts.

**Needs you:** restart the API and hard-refresh. No migration.

## Modification #92 — Edit job: master fields highlighted and Product section auto-fills

- **Edit job now shows the green "from master" highlight.** Opening a saved job card asks the API which fields match the B2B branch, salesman and stock masters (`masterFields` on the job card detail response) and highlights them, as the create panel does.
- **Product section auto-fills.** The stock lookup used to need the exact item code, so a typed model such as "vg352cs" matched nothing and Main group, Group and Sub group stayed blank. It now tries the exact code, then a single unambiguous match on the typed model (narrowed by brand). On Edit, blank item fields are filled from the stock master (`masterFill`) and highlighted; nothing is saved until you press Save. The same lookup now runs when a job card is created, so new cards are saved with these values.
- Test: tests/integration/job-card-master-prefill.test.ts (detail fill) and an e2e check in tests/e2e/phase5-records.spec.ts.
- If a model matches more than one stock item, nothing is filled; pick the item with the Model no. search on the form.

**Needs you:** restart the API and hard-refresh. No migration.

## Modification #93 — Delivery date captured automatically when a job is Delivered

The delivery date is now recorded by the system whenever a job card becomes Delivered and no date was entered: when the job is saved as Delivered, when a card is created already Delivered, and when the card is closed through the status change. It uses the Dubai date (previously the update path used the UTC date). On the form, choosing Delivered shows today's date in Delivery date straight away, and an (i) tooltip explains it can still be changed to record a different delivery day. A date typed by hand is never overwritten.

Test: tests/integration/job-card-master-prefill.test.ts (Delivered save sets the Dubai date).

**Needs you:** restart the API and hard-refresh. No migration. Cards already Delivered with a blank date are not changed.

## Modification #94 — Quotations and Inspections: Add product rows, Project name look-up

- **Add product / Add part / Add faulty part showed nothing.** The click did add a row, but a style rule meant to hide the list table on the "New quotation" / "New inspection" tab also hid the Products, Parts and Faulty parts tables inside the form. The rule now targets only the list table.
- **Project name look-up.** On both forms the Project name box now suggests names from the B2B Branch / School master as you type (two letters or more). Only the name is filled in; any other project name can still be typed. An (i) tooltip explains this. The branch search is now open to quotation and inspection users as well as complaint users (new `requireAnyPermission` on the API).
- Test: tests/e2e/phase5-records.spec.ts ("Add product shows a visible row and Project name suggests B2B master names").

**Needs you:** restart the API (the branch search permission changed) and hard-refresh. No migration.

## Modification #95 — Quotation and Inspection product rows pick items from the stock master

In the Products table of both Quotations and Inspections, the Part no. and Description boxes of each row now suggest items from the stock master as you type (two letters or more). Picking an item (or typing a code or description that matches one) fills both boxes and shades them green as "from the stock master". Anything typed that is not in the master stays as a manual entry. The stock search is now open to quotation and inspection users as well as stock users (the API permission changed). Parts and Faulty parts rows are unchanged.

Test: tests/e2e/phase5-records.spec.ts (product row picks an item from the stock master).

**Needs you:** restart the API and hard-refresh. No migration. The stock master has no prices, so Unit price is still typed by hand.

## Modification #96 — Out-of-warranty approval request: pick a job or quotation

In **Warranty approvals → New approval request**, the Job card ID and Inspection ID boxes are replaced by two look-ups. **Job card** lists service job cards that are WIP or out of warranty (not Delivered or Cancelled); **Quotation** lists quotations. Typing narrows the list. Picking one fills Customer name, Contact number, Item description, Warranty status and Estimated cost, shaded green as pulled in, and all of them can still be edited. A job card and a quotation cannot both be chosen; picking one clears the other. Each has an (i) tooltip. For a quotation the estimated cost is the quotation grand total.

Behind the form: the approval request can now be linked to a quotation (new `quotationId`), and `GET /api/job-cards?forApproval=true` returns the WIP / out-of-warranty jobs. Existing requests linked to an inspection are unchanged.

Tests: tests/e2e/phase5-records.spec.ts (picking fills the form; neither-selected is rejected), tests/integration/warranty-approval-sources.test.ts.

**Needs you:** run `npm.cmd run db:migrate` (038 adds the quotation link), restart the API, hard-refresh.

## Modification #97 — Warranty approvals use the Quotations tab layout and compact boxes

Warranty approvals now has two tabs, **Approval requests** and **New approval request**, the same as Quotations and Inspections. The "New approval request" button above the list is gone; the tab replaces it, and Cancel or a successful save returns to the list. The form uses the same compact entry boxes and small labels as New request, Job cards and Quotations. Fields pulled from a job card or quotation show a green "pulled in" tag. The Job card label is shorter; the WIP / out-of-warranty detail is in its (i) tooltip.

**Needs you:** hard-refresh. No restart or migration.

## Modification #98 — Warranty status on Quotations and Inspections

Quotations and Inspections now have a **Warranty status** drop-down (In Warranty / Out Warranty), with an (i) tooltip, next to Technician. Quotations store it for the first time (migration 039); Inspections already stored it as free text and now use the same drop-down (any older value already saved is kept and shown). It appears on the printed quotation as well. In **Warranty approvals → New approval request**, picking a quotation now pulls its warranty status into the Warranty status box (as picking a job card already did); the server also fills it from the quotation if left blank.

Test: tests/e2e/phase5-records.spec.ts (quotation pick fills warranty status).

**Needs you:** run `npm.cmd run db:migrate` (039), restart the API, hard-refresh.

## Modification #99 — Fix: creating an approval request failed with a reference_counters error

Creating a warranty approval request failed with "new row for relation reference_counters violates check constraint reference_counters_namespace_check". The database never allowed the warranty approval reference counter (WA-YYYY-NNNNN), so the very first request could not be saved. Migration 040 adds it to the allowed list. The integration test now allocates an approval reference.

**Needs you:** run `npm.cmd run db:migrate` (038, 039 and 040 if not yet run). No restart needed beyond that.

## Modification #100 — Customer approval workflow (new job status "Customer approval pending")

**New job status.** "Customer approval pending" sits before WIP. It appears in the job status drop-down, the Service job cards filter, the dashboard job tiles (click to open the filtered list) and the job guide.

**Out-of-warranty approval request.** The Job card box now lists only jobs in Customer approval pending (no longer WIP). Picking a quotation works as before.

**Approval result shows everywhere.**

- Quotations: new Approval column in the list; the quotation detail shows the status, how it was given and a link to the approval request.
- Service job card: a new Customer approval section, plus links in the header to the approval request and the quotation. The approval request links back to its job card and quotation.

**Job cards made from a quotation** start in Customer approval pending (they start in WIP only if the quotation's approval request is already Approved). When the customer approves, through the link or recorded by staff, the job moves to WIP by itself and the history notes it. A declined request leaves the job where it is.

**Manual approvals.**

- On a pending approval request there is now "Record the customer's decision": Approved or Declined, how it was given (Phone, Email, WhatsApp, In person, Other), who gave it and notes. Customer-link decisions are recorded as "Customer link".
- Moving a job from Customer approval pending to WIP by hand opens a pop-up asking how the customer approved (required), a note, and an optional attachment. The attachment is saved to the job card first, then the job moves to WIP. The way it was approved is stored as an approved request, so the job and quotation show it. The API refuses the move without a method.

Tests: tests/integration/customer-approval-flow.test.ts, tests/integration/warranty-approval-sources.test.ts, tests/e2e/phase5-records.spec.ts (pop-up; quotation approval display), tests/contracts.test.ts.

**Needs you:** run `npm.cmd run db:migrate` (038 to 041 if not yet run), restart the API, hard-refresh. Existing jobs keep their status; only new quotation jobs start in Customer approval pending.

## Modification #101 — Tax invoices: Invoice [Warranty and billing], printable invoice, collapsible sidebar

**Invoice [Warranty and billing]** (Service desk, the old Invoices screen) is now the one place for invoice and payment entry.

- Any job with an amount other than internal billing needs a tax invoice before it can be delivered. The portal numbers its own invoices (SINV-YYYY-NNNNN); the ERP number can still be typed as an optional "ERP reference".
- Open a job with the Invoice button: set the optional **Customer TRN** (B2B or B2C, 15 digits), invoice date, ERP reference and remarks, then **Issue invoice**. After issue, record the payment mode, payment reference and "Payment received and confirmed" (jobs paid by the customer).
- Job amounts are VAT-inclusive at 5%; the invoice backs the VAT out (25.00 = 23.81 + 1.19). Lines are the service charge, each part, and a discount/adjustment line when the chargeable amount differs. The invoice is frozen when issued; a warning shows if the job amount changes afterwards.
- Delivery gate unchanged in spirit: a customer-paid job needs the invoice issued **and** payment confirmed. A walk-in's purchase-invoice number no longer counts as "invoiced".

**Service job card.** The invoice number, invoice date and payment fields are removed from the job card form. A read-only "Invoice and payment" status with an Open invoice button replaces them; the job card detail shows the tax invoice number, customer TRN and ERP reference.

**Print.** "Print invoice" gives a Tax Invoice laid out like the ERP sample: Jacky's Electronics LLC letterhead and the JDI logo, company TRN 100268906300003 always printed, customer TRN only when entered, line table with VAT, totals, amount in words, remarks, signature area, the "system generated invoice" line, payee and bank details and the terms and conditions as in the sample (cheque date and due date use the invoice date).

**Sidebar.** Groups (Overview, Service desk, Records, Admin, Management, Quote Calculators) open and close on click, remember their state per browser, and the group holding the current page opens by itself. Warranty approvals moved into Service desk. The icon-only sidebar still shows every item.

**Print terms (update).** The invoice terms now follow a comparable company's service receipt: bilingual English/Arabic table on page 2, clauses 1 to 7 (clause 8 left out). Clause 1 now says that if the customer does not proceed after the estimate, a handling charge of AED 60 inclusive of VAT applies (instead of 50% of the labour charges). The "system generated invoice" line and bank details are unchanged. Letterhead email is service@jackys.com and phone +971 4 336 1695.

**Look and feel.** The job list uses the same compact table as the Billing screen (smaller font, sticky Job card column, right-aligned amounts, no wrapping, small Invoice button). The sidebar entry is labelled "Invoices"; the page heading is "Invoice [Warranty and billing]".

**Also.** The Billing (accounts) screen is unchanged and can still record an ERP invoice number and payment for finance.

Tests: tests/unit/tax-invoice.test.ts, tests/integration/tax-invoice.test.ts, tests/integration/job-billing.test.ts, tests/e2e/billing.spec.ts (invoice flow and print, sidebar groups), tests/e2e/phase5-records.spec.ts.

**Needs you:** run `npm.cmd run db:migrate` (042, plus 038 to 041 if not yet run), restart the API, hard-refresh. Existing jobs already confirmed as paid stay deliverable; unpaid ones need an invoice issued.

## Modification #102 — Service Revenue Dashboard reads the new invoice-level master workbook

The master Excel was rebuilt on 15 Oct 2026 (Pricing Logic Guide, "invoice-level rules"): data from 1 Jul 2026, built from the ERP net-sale report, one row per invoice and category. The portal now understands it. Older workbooks (365-day, one CSIDI row per invoice) still upload and reconcile exactly as before.

**Rules the portal now follows (read from the workbook, version 3):**

- CSIDI = Qty × Net rate, plus one transport charge per invoice on its first CSIDI line, only when the invoice's total CSIDI quantity is above 1 and the invoice has no CSIDO line. Transport is AED 60 (Dubai) or AED 90 (Sharjah; city containing SHJ or SHARJAH).
- CSIII = Qty × Net rate from the Install Pricing master, no transport.
- CSIDO = one flat charge per invoice (Calculation!C9, now AED 100) on the first CSIDO line; later CSIDO lines of the invoice show 0.
- The portal uses the workbook's Revenue figure as the official revenue and rebuilds it only to explain differences.

**What was wrong before this change (tested on the real workbook):** an invoice with several rows overwrote itself when joining pricing, so 273 of 607 priced lines showed false "differs" results; the Revenue Logic sheet described the old rules; and about 670 lines were flagged as "no CSOSC order" because ERP-priced lines have none; a "Total" row on the Calculation sheet was read as a rate.

**Result on the real workbook:** 811 revenue lines, AED 103,687.40; all 607 priced lines matched to their ERP rows; 152 lines differ, each with a cause (see below).

**Changes**

- Parser: groups pricing rows by invoice and job type, matches lines in sheet order (checked on quantity and revenue), reads the new ERP columns (city, category, brand, models, items, channel, job type/status, reference), detects the new workbook by its Pricing Logic Guide sheet and the "ERP City / Region" column, ignores the Total row of the Calculation sheet.
- Pricing engine: new invoice-level rebuild with a "Why workbook differs" cause (CSIDO flat charge, CSIDI transport, Rate or quantity).
- Exceptions: "Order not Approved" and "No matching CSOSC order" skip ERP-priced lines (they have no CSOSC order); the zero-revenue description explains the extra CSIDO lines.
- Revenue Logic sheet of the Excel export is rewritten for the new rules with live figures and a reconciliation; the Jobs sheet gains the ERP columns and "Why workbook differs".
- Files: apps/api/src/revenue-dashboard/{parser,pricing-logic,logic-sheet,export,service}.ts, packages/db/src/revenue-dashboard.ts, tests/unit/revenue-workbook.test.ts (7 tests).

**Found in the Excel itself (your decision, not portal bugs)**

1. 148 delivery-only invoices dated 1 Jul to 10 Oct (locked history) are still at AED 60 (145) or AED 80 (3) instead of the flat AED 100. Restating them adds AED 5,860.
2. Invoices 16101305, 16101328, 16101385 and 16101408 have more than 1 CSIDI unit, no CSIDO and no transport. The rule gives AED 60 once each (AED 240 in total).
3. Data starts 1 Jul 2026, so Budget vs Actual has no January to June actuals.
4. Jobs and average per job count every line, including 76 zero-revenue extra CSIDO lines.
5. ERP job status values look truncated ("6Customer co", "JOB ORDER LO").
6. The Pricing Logic Guide still mentions the deleted Item Master sheet; the Calculation monthly block covers Jul to Dec only.

**Needs you:** pull the branch, run `npm.cmd install`, restart the API, hard-refresh, and upload the new .xlsm on Service Revenue Dashboard. No migration.

## Modification #103 — Service Revenue Dashboard: "Download this view" under Reports > Drill-down

**Why.** On Reports > Drill-down, once you drill (for example to Exception: Order not Approved), the only download was "Export report (.xlsx)" at the top, which is the full multi-sheet report for the whole selection. Finance and accounts needed a separate, professionally formatted file of just what is on screen.

**What changed.**

- Reports > Drill-down > **Where you are** has a new **Download this view (.xlsx)** button with an (i) tooltip. It downloads only the current filters and drill steps, the breakdown you chose (or the job list) and every job behind it. The top "Export report (.xlsx)" button is unchanged.
- The workbook has up to three sheets:
  - **Summary**: your drill path, revenue, jobs, quantity, average per job, share of all uploaded revenue, the filters in words, what the exception means, source workbook and prepared time (Dubai time), the basis note, and a mix by job type with totals.
  - **Breakdown** (only when you broke down by Month, Week, Customer and so on): jobs, quantity, revenue, share and average per job, with a total row. Months and weeks run oldest first.
  - **Jobs**: every job in the view with date, job type, invoice, order, customer, channel, salesperson, statuses, billing code, cost status, ERP city, category, brand and model (when the workbook has them), quantity, unit price, revenue and remarks. Columns that are empty for the view are left out.
- When an exception is selected, the Jobs sheet adds **Why it is flagged** for each job (for example "CSOSC order status is blank (not Approved)").
- Finance touches: navy headers, banded rows, frozen headers, filter arrows, a total row that recalculates when you filter (SUBTOTAL), A4 landscape with repeating header rows and "Page x of y" footer, so it prints cleanly.
- Each download is recorded in the activity log as "Revenue view (drill-down) downloaded".

**Files.** apps/api/src/revenue-dashboard/view-export.ts (new), service.ts, routes.ts, apps/api/src/api/route-catalog.ts (GET /api/revenue-dashboard/export-view), packages/contracts/src/index.ts (revenueViewExportQuerySchema), apps/web/src/app.js, apps/web/src/index.html, tests/unit/revenue-view-export.test.ts (4 tests).

**Checked.** Real workbook on Postgres 16: Order not Approved gives 63 jobs, AED 11,438.00 (Jul 54 jobs, Aug 7, Sep 2); Job type CSIDI by customer gives 297 jobs, AED 55,697.40; an empty view gives a clean "No jobs match this view" sheet. Rendered to PDF to check the layout.

**Needs you:** pull, restart the API, hard-refresh. No migration.

## Modification #104 — Exceptions: "Order not Approved" removed, "No matching CSOSC order" kept

**Why.** Both checks were the same lines. The workbook looks up each job's CSOSC order in the CSOSC export inside the workbook; when the order is not found, the LPO becomes "UNMATCHED CSOSC" and the status stays blank, and the portal read the blank status as "not Approved". On the 15 Oct 2026 workbook all 63 flagged jobs (AED 11,438) appeared under both.

**What changed.**

- Reports > Exceptions (and the Exception filter on Drill-down) now has **No matching CSOSC order** only. The "Order not Approved" check, its filter value (`notApproved`) and its API enum entry are removed.
- The meaning text of the remaining check now says what actually happens: the job's CSOSC order number is not in the workbook's CSOSC export, usually an older order before the first order in the export (53 of the 63), or a Direct job with no CSOSC order (10 of the 63).
- In "Download this view", the "Why it is flagged" column now reads, for example, "CSOSC order 16102474 is not in the workbook's CSOSC export (likely an older order)" or "No CSOSC order on this job (Direct)".

**Note.** An order that is found in the export but is still Pending is no longer flagged. None exist in the current workbook.

**Files.** packages/db/src/revenue-dashboard.ts, packages/contracts/src/index.ts, apps/api/src/api/route-catalog.ts, apps/api/src/revenue-dashboard/view-export.ts, tests/unit/revenue-view-export.test.ts.

**Needs you:** pull, restart the API, hard-refresh. No migration. An old bookmarked link that filters on "Order not Approved" will no longer work.

**Also fixed (from #103).** The no-database fallback list of Revenue Dashboard handlers in apps/api/src/api/route-catalog.ts was missing the new `exportView` entry, so the API could not start without a database (the OpenAPI and startup tests failed with "route.handlers is not iterable"). Added; the API now starts with or without a database.

## Modification #105 — Service Revenue Dashboard: new "Logic applied" tab

**Why.** Management asked why some jobs show AED 0 (extra delivery-only lines under one flat per-invoice charge) and wanted the revenue rules explained in plain language, like the Excel guide.

**What changed.**

- New tab **Logic applied** after Reports. It shows: a four-step "from ERP line to revenue" flow; one rule card per job type (CSIJW, CSIJO, CSIDI, CSIII, CSIDO) with live job, quantity, revenue and share figures; a "Why some jobs show AED 0" section with live counts, a by-month chart, a worked example taken from the data and a button that opens the zero-revenue jobs; the rate cards, discount tiers, transport and flat charge read from the uploaded workbook; and how the workbook compares with the rules (matched lines, differing lines, causes in plain words).
- New API `GET /api/revenue-dashboard/logic` (permission revenue_dashboard.read). The filter bar is hidden on this tab because it always describes the whole upload.
- The "Zero-revenue jobs" exception is unchanged. Hiding the explained lines from it is still possible if wanted.

- **Management emails.** The _Email draft_ / _Management summary_ text and the _Formatted email_ now explain the items for finance review: the Zero-revenue jobs line says how many of the zero-revenue jobs are extra delivery-only lines covered by the one flat per-invoice charge (live from the Logic applied data), the No matching CSOSC order line says what it means, and a short "How revenue is calculated" paragraph is added. Nothing else in the emails changed; they still use the filters in force.

**Files.** apps/api/src/revenue-dashboard/logic-summary.ts (new), service.ts, routes.ts, apps/api/src/api/route-catalog.ts, apps/web/src/app.js, apps/web/src/index.html, tests/unit/revenue-logic-summary.test.ts.

**Needs you:** pull, restart the API, hard-refresh. No migration.

## Modification #106 — Export report (.xlsx): Jobs sheet split for easier review

**Why.** The single Jobs sheet had up to about 90 columns, mostly blank for repairs, which made it hard for accounts to review.

**What changed (Reports > Export report (.xlsx)).**

- **Jobs** now holds repairs only (CSIJW, CSIJO), about 21 columns: job details, status, appliance and model read from the remarks, Qty, Unit price, Original job value, "Rule applied" in words, Revenue, Remarks.
- **Delivery & Install** (new) holds CSIDI, CSIDO and CSIII in colour-banded blocks: Job, ERP item details (parent category, subcategory, brand, model(s), item and billing codes), Before, After (category, pricing type, qty, base rate, discount, net rate, labour, transport), Final revenue, Check against the rules, Why / explanation (including invoice CSIDI qty, whether the invoice has a CSIDO line, first line of its type).
- **Source detail** (new): the raw CSIDI-sheet columns (TRN, ref doc, location, derived type and so on), found by invoice number.
- The old "what if the assumption is wrong" columns (cooker / Sharjah / 3-person crew) are no longer exported: the 15 Oct 2026 workbook takes category and city from the ERP, so they no longer apply.
- Both job sheets have a group band row, a frozen header, filters and a SUBTOTAL row that follows the filter. Their revenue adds up to the old Jobs total (checked: 204 + 607 = 811 lines on the 15 Oct 2026 workbook).
- **Revenue Logic** sheet redesigned for accounts: four short sections (rules by job type with live totals, why some jobs show AED 0, rates in force, check against the workbook), consistent borders, banding and spacing. The long input-source tables and the open-decision list were removed; the portal's Logic applied tab carries the full explanation.
- Empty columns are dropped, so the "Before" block only appears when the workbook carries "before fix" figures (the 15 Oct 2026 workbook does not).
- The workbook has no ERP parent category for repair jobs, so repairs show "Appliance (from remarks)" instead, labelled as read from the remarks.

**Files.** apps/api/src/revenue-dashboard/export.ts, tests/unit/revenue-export-sheets.test.ts.

**Needs you:** pull and restart the API. No migration, no web change.

## Modification #107 — Tasks (ROI): personal task manager and weekly ROI email

**Why.** Every employee sends management a weekly ROI (Results, Objectives, Issues / Innovation). It was built from a SharePoint WeeklyTasks tracker with Power Automate. The Management Summary now lives in the portal, so the ROI is built here too, from a proper task manager.

**What changed.**

- New tab **Tasks** under Records (permission `tasks.use`, granted to admin; give it to other roles in Roles & permissions). Each user sees and manages only their own tasks; an administrator can see and edit everyone's.
- Task fields: title, type (task / issue / innovation / request), status, priority, start date, end date, % complete, remarks (shown in the ROI) and private notes (never emailed). Setting 100% completes a task; lowering % on a completed task reopens it; progress on a not-started task starts it.
- Three views: **List** (grouped by status, inline complete / priority / %, quick add), **Board** (drag between status columns) and **Timeline** (Gantt-style, Days / Weeks zoom, today line). Search and type / status / priority filters; KPI strip (open, done this week, due this week, overdue, issues).
- **Send ROI** pill in the Tasks tab and in Service Revenue Dashboard > Reports. Both open the same composer: pick the week (ISO week, dated that Friday), edit To / Cc, opening and signature, and see a live preview. Result = tasks completed that week, Objectives = open tasks (shown "50% -> 100%"), Issues / Innovation = open issue, innovation and request items.
- For users with Service Revenue Dashboard access the ROI also carries the Management Summary as rich HTML, plus the weekly achievement against budget (monthly budget pro-rated by calendar days per ISO week).
- Delivery is a draft only: **Copy formatted email** (paste into Outlook), **Download Outlook draft (.eml)** (opens as an unsent message with To / Cc filled) or a text-only mailto. The portal never sends mail. Default recipients are pre-filled as in the last email (To: Manohar and James Paul; Cc: Naresh, HR desk, Santhosh Antony and Shameer Abdulla) and each user can save their own defaults.
- **Import** reads the old WeeklyTasks.xlsx (Result and Objective tables). Same-title tasks are skipped; completed rows are dated today by default so they appear in this week's ROI Result (pick an earlier date to place them in a past week). A completed task also has an editable **Completed on** date in its side panel, which decides the week whose ROI lists it.
- Each drafted ROI is logged per week (table `roi_reports`) and shows in the Activity log.

**Files.** packages/db/migrations/043_roi_tasks.sql, packages/db/src/roi-tasks.ts, packages/contracts/src/index.ts, apps/api/src/roi-tasks/ (service.ts, routes.ts), apps/api/src/api/route-catalog.ts, openapi.ts, apps/web/src/roi-core.js (new), tasks.js (new), index.html, app.js, tests/unit/roi-core.test.ts, tests/integration/roi-tasks.test.ts.

**Needs you:** pull, run `npm run db:migrate` (migration 043), restart the API and hard-refresh. Then grant **Tasks (ROI)** to the roles that should use it.

## Modification #108 — Tasks (ROI): Archive for completed tasks, calmer list styling

**Why.** Completed tasks kept appearing in later weekly ROIs, and the grouped list used heavy bold fonts.

**What changed.**

- **Archive.** The Completed group has an **Archive all** button (click twice to confirm) and each completed row has an archive icon. Archived tasks leave the list, Board, Timeline and KPIs and are never included in any weekly ROI. The **Archive** button in the toolbar opens the archive (with the completion date) and **Restore** brings a task back to Completed. Reopening a task (status or % below 100) also takes it out of the archive.
- New API `POST /api/roi/tasks/archive` (body `{ids}`), and `archived: true/false` on the task PATCH. Table `roi_tasks` gets `archived_at` (migration 044).
- **Styling.** Status groups have a coloured accent and tinted header, lighter font weights (600 headings, 500 task titles), consistent column widths across groups, and a hover-only archive icon on rows.

**Files.** packages/db/migrations/044_roi_task_archive.sql, packages/db/src/roi-tasks.ts, packages/contracts/src/index.ts, apps/api/src/roi-tasks/ (service.ts, routes.ts), apps/api/src/api/route-catalog.ts, apps/web/src/roi-core.js, tasks.js, index.html, tests/integration/roi-tasks.test.ts.

**Needs you:** pull, run `npm run db:migrate` (migration 044), restart the API and hard-refresh.

- **Email look (ROI).** The formatted email and .eml now use smaller type, light-tinted section headers with a thin accent edge (Result green, Objective blue, Issues amber, Management Summary blue), and light dotted table lines instead of heavy solid bands and borders.
- **Left-aligned email.** Outlook classic centred the whole ROI email because it sat in a centred wrapper cell. The wrapper is gone: the email is a fixed-width (720 px) left-aligned table and every cell carries an explicit left alignment, so the formatted copy and the .eml open left-aligned.
- **ROI Result = every completed task that is not archived.** Previously only tasks completed inside the chosen week appeared, so imported or older completed tasks left Result empty. Now each completed, un-archived task stays in the Result of every ROI (for the week it was finished and after) until you archive it. Send the ROI, then use **Archive all** on the Completed group so the next week starts clean. Tasks finished after the chosen week's end are not in that week's ROI. The "Completed on" date is now just a record.
- **Priority in the ROI.** The Result and Objective tables now carry a Priority column (coloured pill: Urgent, High, Medium, Low), Issues / Innovation rows carry one too, and the plain-text version states the priority.
- **Copy formatted email = .eml.** The copy button now copies the rendered email exactly as shown in the preview (the same as selecting it and pressing Ctrl+C), so pasting into Outlook gives the same look and structure as opening the downloaded .eml draft. Previously a rebuilt HTML payload was sent to the clipboard, which Outlook and the browser partly stripped.
- **ROI Management Summary layout.** "Revenue by job type" and "Weekly management summary" now sit side by side in one row, in a smaller size, instead of one below the other (a single table takes the full width if the other is absent).

## Modification #109 — Finance: tab-wise access for the Service Revenue Dashboard

**Why.** All Finance pages and every Service Revenue Dashboard tab shared one permission (`revenue_dashboard.read`), so access could not be limited tab by tab.

**What changed.** `revenue_dashboard.read` stays the master "may open Finance" switch. New permissions (migration 045, listed under _Revenue dashboard_ in Roles & permissions) choose what a role sees inside it:

- `tab_overview`, `tab_explorer`, `tab_reports`, `tab_logic` — the four Service Revenue Dashboard tabs; tabs a role lacks are not shown and the first allowed tab opens by default.
- `budget_actual` — Budget vs Actual page. `budget_variance` — Budget Variance page. Sidebar/Finance tabs hide pages a role lacks; the Finance entry hides when none are allowed.
- `export` — Excel downloads (Export report, Download this view).
- Existing `revenue_dashboard.write` still controls workbook upload/refresh and Budget Variance edits.
- Roles that already had `revenue_dashboard.read` (admin, management) are granted all new codes, so nobody loses access on upgrade.
- Server-enforced: Explorer rows (`/lines`) need tab_explorer, `/logic` needs tab_logic, `/budget` needs budget_actual, Budget Variance APIs need budget_variance, exports need export. Overview/Reports share summary, group, matrix and exceptions data, so those are hidden in the screen and remain readable by anyone holding `revenue_dashboard.read`.

**Files.** packages/db/migrations/045_revenue_dashboard_tab_permissions.sql, apps/api/src/revenue-dashboard/routes.ts, apps/api/src/budget-variance/routes.ts, apps/web/src/app.js.

**Needs you:** pull, `npm run db:migrate` (045), restart API, hard-refresh, then tick the tabs per role in Roles & permissions.

## Modification #110 — Logic applied: dynamic worked example, VAT-inclusive rates from the pricing master

**Why.** The worked example on Finance → Service Revenue Dashboard → Logic applied was one fixed invoice, and the rate tables came from the uploaded workbook. D+I standard rates became VAT-inclusive on 15 Oct 2026 (workbook "Pricing Logic Guide" session log).

**What changed.**

- **Dynamic worked example.** Filter by Year, Month, Week, Job type (CSIDI, CSIII, CSIDO, CSIJW, CSIJO) and a customer/invoice search, pick an invoice from the list and see every line with how it was priced. A pasted-number box loads one or several invoices (comma or space separated) and reports numbers not found. A note appears under a line when the current rules would give a different amount than the workbook. New APIs `GET /api/revenue-dashboard/logic/invoices` and `/logic/example` (permission `revenue_dashboard.tab_logic`).
- **Rate tables from the pricing master.** Volume discount, CSIDI rate card, CSIII rate card and transport now read Pricing Masters → D+I Admin Entry, not the workbook. The Job-type rates table shows only CSIJW, CSIDO, CSIJO and RWR / BER (CSIDI and CSIII are covered by the volume-discount tables). CSIJO is 125. All carry an "incl. VAT" note and tooltip.
- **VAT-inclusive D+I rates.** D+I standard (1-unit) rates default to 100 / 100 / 120 (were 95.20 / 95.20 / 123.80); batch and minimum rates unchanged. Migration 046 updates a saved D+I Admin Entry only if it still holds the old three standard rates.
- **Rate Card** banner now says "All prices in AED, including VAT"; D+I Admin Entry description says rates are entered including VAT.

- **Compact worked-example controls (#110 follow-up).** Filters are one small row (uppercase 11px labels, 32px fields, short month / week names), the invoice picker and the paste box share a second row, the intro is a single muted line and the result tables use tighter padding, so the section no longer spills over.

**Notes.** CSIJW, CSIDO and RWR / BER values still come from the workbook's Calculation sheet and CSIJO 125 is set in code, because D+I Admin Entry has no field for flat job-type rates. Revenue figures are still the workbook figures; the reconciliation block still re-prices with the workbook's stored rules.

**Files.** packages/db/migrations/046_dandi_vat_inclusive_rates.sql, packages/db/src/pricing-config-defaults.ts, packages/db/src/revenue-dashboard.ts, apps/api/src/revenue-dashboard/ (logic-summary.ts, service.ts, routes.ts), apps/api/src/api/route-catalog.ts, apps/web/src/app.js, index.html, tests/unit/revenue-logic-summary.test.ts.

**Needs you:** pull, `npm.cmd run db:migrate` (046), restart API, hard-refresh. Your role needs the Logic applied tab permission (already granted if you had Finance access).

## Modification #111 — Logic applied: invoice-level CSIDI rule and reviewer notes

**Why.** The refreshed workbook (Service_Dashboard_Master_ACC_NEW_CSIII, Pricing Logic Guide session log) prices a CSIDI line's tier and batch rate on the invoice's **total** CSIDI units, and adds the once-per-invoice transport on the first CSIDI line of invoices that are CSIDI-only and have more than one unit. The portal still tiered each category line on its own quantity, so invoices such as 16101385 showed a gap (e.g. "Rules give AED 160; the workbook shows AED 100").

**What changed.**

- **Pricing rule.** CSIDI tier discount and batch rate use the invoice's total CSIDI quantity across categories (a qty-1 line on a 5-unit invoice gets the batch rate). Transport (60 Dubai / 90 Sharjah) is charged once, on the first CSIDI line, when the invoice has more than one CSIDI unit and no CSIDO line. CSIII is still priced per line.
- **Worked example notes.** Each invoice now has a short list of plain-language notes: which rate and tier apply and why (based on the invoice total), where the transport sits or why there is none, CSIII per line, and the CSIDO flat charge once per invoice.
- **Difference notes** under a line now say the likely cause (older CSIDO flat charge, missing transport on the workbook row, or a locked row at an older rate).
- **Rule cards** (Logic applied tab and the logic sheet) describe the invoice-level CSIDI rule.

**Verified against the new workbook.** 16101385 = AED 421 (4 x 76 + 1 x 57 + 60 transport); 16101442 = AED 212; 16101328 = AED 174. Every CSIDI and CSIII line reconciles; the only differences are 148 locked CSIDO history lines (60 / 80 vs the flat 100), by design.

**Open points for Accounts.** CSIII lines are still priced on each line's own quantity in the workbook; the model / category labels of VG352CS and VC6631ESD on 16101385 look swapped against the ERP; the CSIDO flat charge is applied once per invoice (first CSIDO line).

**Files.** apps/api/src/revenue-dashboard/ (pricing-logic.ts, logic-summary.ts, logic-sheet.ts), apps/web/src/app.js, index.html, tests/unit/revenue-logic-summary.test.ts, tests/unit/revenue-workbook.test.ts.

**Needs you:** pull, restart API, hard-refresh and **re-upload the new workbook** so stored pricing refreshes (no migration).

## Modification #112 — Dashboard kanban: "My tasks" lane with days-pending TAT

**Why.** Tasks (ROI) lived only on the Tasks page. The Dashboard kanban board showed service cases but not the user's own open work, and there was no sense of how long a task had been waiting.

**What changed.**

- **My tasks lane** under the service board (Dashboard > Kanban board): two columns, **In progress** and **Not started**, for the signed-in user's open tasks (needs the Tasks permission). Longest-pending first.
- **TAT pill** on every card: "Nd pending" counted in Dubai calendar days from the task's start date (green up to 7 days, amber 8-14, red over 14), "Starts in Nd" for a future start, "No start date" when none is set. Header chips show open count, average pending, tasks over 14 days and on-hold count.
- **Update from the board.** Each card has a progress slider, a status selector and drag-and-drop between the two columns. Changes use the same rules as the Tasks page (100% completes the task and moves it to the ROI Result, first progress starts a task).
- **Open the task.** Clicking the title or Open takes you to the Tasks page with that task's editor open. "All tasks" opens the Tasks page. The board search box also filters the lane.
- **Imported tasks get a start date.** The import dialog has "Imported tasks started on", defaulting to 15 Oct 2026. Migration 047 gives the tasks already imported without a start date the same date (open tasks only; any date already set is kept).
- **Fix.** The Tasks page wired its click / change / drag handlers again on every visit, so after several visits Import or New task could fire more than once. Handlers are now attached once.

**Files.** packages/db/migrations/047_roi_import_start_date.sql, apps/web/src/tasks.js, app.js, index.html.

**Needs you:** pull, `npm.cmd run db:migrate` (047), hard-refresh. No API change.

## Modification #113 — Completing a task: auto end date, Remarks pop-up, side-panel position

**What changed.**

- **End date on completion.** When a task reaches 100% or is set to Completed (list, board, Dashboard kanban lane, or the editor), its end date is set to the day it was completed (Dubai) and never before the start date. An end date sent with the change, or already chosen in the editor, is kept. In the editor the End date field fills in as soon as Completed is chosen or the slider reaches 100%.
- **Remarks / next action pop-up.** Finishing a task from the list, board, kanban lane or a slider opens "Task completed" with the Remarks / next action box (the text shown in the ROI) pre-filled, so the line can be worded while it is fresh. Save remarks updates the task; Skip / Esc keeps what is there. The editor's own Save does not show it, because it already has the Remarks field.
- **Side panel position.** The Edit / New task panel was positioned against the tall card instead of the screen, so Delete / Cancel / Save sat far down the page. The card entrance animation kept a transform after it finished (`both`); it now uses `backwards`, so the panel is fixed to the window again and its buttons sit at the bottom of the visible panel.

**Files.** packages/db/src/roi-tasks.ts, apps/web/src/tasks.js, index.html, tests/integration/roi-tasks.test.ts.

**Needs you:** pull, restart API, hard-refresh. No migration.

## Modification #114 — Separate Invoices, Billing and Quote Calculators permissions; editable flat job-type rates

**Why.** Invoices and Billing opened with the job card permission, and the three quote calculators with the Pricing Masters permission, so a role could not be given one without the other. The flat job-type rates (CSIJW, CSIJO, CSIDO, RWR / BER) were taken from the uploaded workbook and CSIJO 125 was fixed in code.

**What changed.**

- **New permissions** (Roles & permissions): `invoices.read` (open Invoices, see invoices, the Open invoice link on a job card and the dashboard out-of-warranty tiles), `invoices.write` (issue an invoice, confirm payment, the Record button on Billing), `billing.read` (the Billing page, its ledger and Excel download) and `quote_calculators.use` (VAS, AMC and Thomson calculators). They appear as Invoices, Billing and Quote calculators in the matrix.
- **Nobody loses access.** Migration 048 gives each new permission to every role that holds the old one (`service_job_card.read` gives invoices.read and billing.read, `service_job_card.write` gives invoices.write, `pricing_config.read` gives quote_calculators.use). Narrow them afterwards in Roles & permissions.
- **Calculators read only their own data.** `quote_calculators.use` can read the VAS, AMC and Thomson rate data and nothing else; D+I costs, the rate card and every save, reset and restore still need Pricing Masters access. Pricing Masters access on its own no longer shows the calculators.
- **Billing rules list** is readable with either invoices.read or billing.read. Adding or editing a rule still needs the sales-channel permission.
- **Flat job-type rates in D+I Admin Entry.** New card "Flat job-type rates (AED, incl. VAT)": CSIJW 100, CSIJO 125, CSIDO 100 (once per invoice) and RWR / BER 60. Logic applied (rate table, worked example, rebuilt totals) and the Excel export's Logic sheet use these values instead of the workbook's, so CSIJO 125 is no longer in code. CSIDI and CSIII still use their rate cards. Revenue figures are still the workbook's, so a changed rate shows up as a difference note, as before. Entries saved earlier get the current rates (migration 049); older entries and clients without the block get the defaults.

**Files.** packages/db/migrations/048_invoices_billing_calculators_permissions.sql, 049_dandi_flat_rates.sql, packages/contracts/src/index.ts, packages/db/src/pricing-config-defaults.ts, apps/api/src/invoices/routes.ts, pricing-config/routes.ts and service.ts, revenue-dashboard/ (pricing-logic.ts, logic-summary.ts, service.ts, export.ts), api/route-catalog.ts, apps/web/src/app.js, tests/unit/flat-rates-and-gates.test.ts, tests/integration/permissions-flat-rates.test.ts, tests/e2e/permissions-flat-rates.spec.ts, tests/e2e/billing.spec.ts.

**Needs you:** pull, `npm.cmd run db:migrate` (048 and 049), restart API, hard-refresh. Then open Roles & permissions and decide who gets Invoices, Billing and Quote calculators separately. Check the CSIJO figure in D+I Admin Entry (125 now; the workbook says 119).

## Modification #115 — Revenue: delivery-only (CSIDO) line on a mixed invoice follows the 19 Oct workbook rule

**Why.** The master workbook of 19 Oct 2026 changed how CSIDO is priced. A CSIDO line on an invoice that also has a CSIDI line is now charged the regional transport rate (Dubai 60 / Sharjah 90, once per invoice) instead of the flat 100, because the visit is shared with the delivery + installation. A CSIDO-only invoice keeps the flat 100. The same workbook also reclassified invoice 16101451 (no longer excluded: CSIDI 76 + 57, CSIDO 60), fixed the JDI channel, set CSIII transport to 0 and restored 148 older CSIDO-only invoices to 100. The portal's check still expected 100 on every CSIDO invoice, so the 44 mixed invoices showed as "CSIDO flat charge" differences (AED 1,730).

**What changed.**

- The importer reads the rule from the Pricing Logic Guide ("CSIDO Revenue - Mixed") and records whether each invoice has a CSIDI line. Workbooks without that text keep the flat charge for every CSIDO invoice, so older uploads are unchanged.
- Logic applied, worked example, the Logic workbook export and the difference causes describe the mixed-invoice charge.
- Result on the 19 Oct workbook: 0 differences across all lines (CSIDI 56,902, CSIDO 18,370, CSIII 8,995, CSIJW 15,580, CSIJO 10,594); invoice 16101451 now has a worked example (AED 193).

**Files.** apps/api/src/revenue-dashboard/pricing-logic.ts, parser.ts, logic-summary.ts, logic-sheet.ts, apps/web/src/app.js, tests/unit/revenue-workbook.test.ts.

**Needs you:** pull, restart API, hard-refresh, then upload the 19 Oct workbook again. No migration.

## Modification #116 — Admin-only Changelog page listing every change made to the portal

**Date:** 2026-10-20

**Why.** The old Google Apps Script portal has a Changelog tab for administrators. The new portal had no equivalent, so there was no single place to see what changed, when, and what had to be done on release.

**What changed.**

- New **Changelog** item in the sidebar (Administration group), visible only to roles holding the administrator permission (`admin.users`, the same gate as Roles & permissions). It lists every modification newest first, grouped by month, with a search box, area filter chips, expand/collapse all, and for each entry the summary, what changed, the release steps, database migrations and files.
- New API: GET /api/changelog (administrator only), returning every entry. The data lives in apps/api/src/changelog/changelog-data.ts, generated from this file by `node scripts/build-changelog.mjs`. Re-run it after adding a modification; a unit test fails if the two drift apart.
- Entries without a written date show the nearest earlier date with an approximate mark; entries from #100 onward use their commit date.

**Files.** apps/api/src/changelog/, apps/api/src/api/route-catalog.ts, apps/web/src/app.js, apps/web/src/index.html, scripts/build-changelog.mjs, tests/unit/changelog.test.ts.

**Needs you:** pull, restart API, hard-refresh. No migration. Sign in as an administrator and open Changelog in the sidebar.

## Modification #117 — Sidebar groups open one at a time

**Date:** 2026-10-20

**Why.** Every sidebar group a user had opened stayed open, so the menu grew long and the user had to scroll to find the page they wanted.

**What changed.**

- The sidebar groups (Service desk, Records, Administration, Management, Quote calculators) now work as an accordion: opening a group, or moving to a page in another group, closes the others. Clicking an open group's header closes it.
- The open group is remembered per browser. On first use the Service desk group is open.

**Files.** apps/web/src/app.js.

**Needs you:** pull and hard-refresh. No migration, no API restart.

## Modification #118 — Logic applied: the Invoice box shows the invoice you pasted

**Date:** 2026-10-20

**Why.** On Service Revenue Dashboard, Logic applied, Worked example, pasting an invoice number and pressing Load showed that invoice's calculation, but the Invoice box above still showed the first invoice of the list, so the page looked as if it had loaded a different invoice.

**What changed.**

- After Load, the Invoice box selects the pasted invoice when it is in the list, or adds it at the top marked "pasted" when it is not. For several pasted numbers it shows "Pasted: ..." with the numbers.
- Changing a filter rebuilds the list and removes the pasted entry, as before.

**Files.** apps/web/src/app.js.

**Needs you:** pull and hard-refresh. No migration, no API restart.

## Modification #119 — Export report: paired-units label, quantity basis note, Live feed / Locked tag

**Date:** 2026-10-21

**Why.** The workbook now holds corrected, paired quantities and, from 18 Oct, rows that come live from Net Sale Current. The export still called the quantity "raw units" and did not say which rows were live.

**What changed.**

- Source detail: "Qty (raw units)" is now "Qty (paired units)" (a delivery line and its installation line count as one unit).
- Delivery & Install: a new "Data source" column (Explain group) shows "Live feed" or "Locked history" for each row, read from the workbook's Source.Name.
- Revenue Logic sheet: the CSIDI row now has a "Quantity basis" note and says that rows after 17 Oct come from the live feed.
- No revenue figure changes.

**Files.** apps/api/src/revenue-dashboard/{pricing-logic,parser,export,logic-sheet}.ts.

**Needs you:** pull and restart the API. No migration.

## Modification #120 — Logic text for repair jobs: one job per invoice, BER from remarks, channel order

**Date:** 2026-10-21

**Why.** The master workbook changed on 21 October: a CSIJW job is always quantity 1, a BER / RWR job is also recognised from the remarks (not repairable / beyond repair) whatever the job status, and the sales channel of repair jobs follows a fixed order. The portal text still described the old rules.

**What changed.**

- Logic applied (Rules by job type) and the Revenue Logic sheet: CSIJW is one job per invoice (quantity always 1); BER / RWR from the status or from the remarks.
- Revenue Logic sheet: a new note on the channel order for CSIJW / CSIJO (GEMS / WESTMINSTER / WINCHESTER, then HAA / JDI or INS / JERC in the remarks, then a Venus model).
- Worked example: a repair job billed flat because its remarks say not repairable now shows "Flat 60 per job (BER / RWR)".
- No revenue figure changes: the portal reads the amounts and channels from the workbook.

**Files.** apps/api/src/revenue-dashboard/{logic-sheet,logic-summary}.ts, apps/web/src/app.js.

**Needs you:** pull, restart the API and hard-refresh. No migration.

## Modification #121 — Reports: no order-status view, drill goes by salesperson

**Date:** 2026-10-21

**Why.** "Break down by → Order status" and the "By order status" table showed a large amount (AED 14,992 for October) under a blank CSOSC status. That column is an ERP field with no financial meaning, and it confused management. The drill table also moved on to Customer at its third step.

**What changed.**

- Reports: "Order status" is no longer in the Break down by list, and the "By order status" table on the Billing tab is removed (cost status stays).
- Reports drill: the automatic next step after Job type is now Salesperson instead of Customer. Customer is still in Break down by, and choosing it shows the customer view as before.
- No revenue figure changes. The job list still shows the order-status column for reference.

**Files.** apps/web/src/app.js.

**Needs you:** pull and hard-refresh. No migration, no API restart.

## Modification #122 — Overview: Top 10 salespeople

**Date:** 2026-10-21

**Why.** Management wanted to see which salespeople bring the most revenue, next to the Top 10 customers.

**What changed.**

- Service Revenue Dashboard, Overview: a new "Top 10 salespeople" chart (revenue in AED, highest first) under the sales channel and Top 10 customers charts. It follows the same year, month and week filters. The Top 10 customers chart is unchanged.

**Files.** apps/web/src/app.js.

**Needs you:** pull and hard-refresh. No migration, no API restart.

## Modification #123 — Worked example: tag original ERP jobs

**Date:** 2026-10-21

**Why.** Invoice 16100997 (CSIJO, qty 7) showed "7 x AED 119 per job" next to AED 2,241.75. That is an original job whose revenue is the actual ERP job value, so the text was wrong and 7 x 119 does not match the revenue.

**What changed.**

- Logic applied (worked example) and Export report (.xlsx): a CSIJO line that carries an Original Job Value and whose revenue is not qty x rate now reads "Actual ERP job value AED x (original job; not rate x quantity)". The Explain column in the export says the same.
- No revenue figure changes.

**Files.** apps/api/src/revenue-dashboard/{logic-summary,pricing-logic,export,service}.ts, tests/unit/revenue-logic-summary.test.ts.

**Needs you:** pull and restart the API. No migration.

## Modification #124 — README: Google Sheet cutover checklist

**Date:** 2026-10-21

**Why.** The Google Sheet import was rehearsed on a staging copy and passed every parity check. The steps for the real database needed to be written down in one place for cutover day.

**What changed.**

- README: a new section "Moving the Google Sheet data into the real database (cutover day)" with the cmd steps (freeze, download, backup, dry run, clear, import, verify, check, go live) and how to restore from the backup. The status line is updated.
- docs/migration/GOOGLE_SHEET_MIGRATION.md: updated to the current rules (phone placeholder, no attachment links, overrides file, no longer parked).
- No code changes.

**Files.** README.md, docs/migration/GOOGLE_SHEET_MIGRATION.md.

**Needs you:** pull. Nothing to run.

## Modification #125 — Job status and Final status are now two fields

**Date:** 2026-10-21

**Why.** Rejected, Delivered and Cancelled are how a job ends, not where it is. Mixing them with WIP, BER and Repair Completed meant a BER job vanished as "Delivered" and management could not report on BER or Rejected jobs.

**What changed.**

- Job status now tracks the stage only: Customer approval pending, WIP, Spare pending, BER, Repair Completed.
- New Final status: Delivered, Rejected or Cancelled. It stays blank while the job is open. Delivered needs the job status to be Repair Completed or BER, and a BER job stays BER after it is delivered.
- Closing a BER job, or any Rejected job, that still has spare parts or charges above the AED 60 handling charge asks for a reason (parts written off, returned to stock, diagnosis charge only, customer declined the quote, no charge, other). Removing parts from a BER or Rejected job is written to the audit log.
- Delivery date is filled with today when Delivered is chosen, and can be changed.
- Job card list: new Final status pill next to Status (blank when open). Filter and dashboard: Awaiting final status (Repair Completed or BER with no final status for more than 3 days), Delivered, Rejected, Cancelled, and BER (all). No notifications.
- Delivered and Cancelled lock the card (admin can still edit). Rejected is final but not locked.
- Existing cards are backfilled by migration 050. The Google Sheet importer sets both statuses, so a migrated BER job stays BER.
- Reports and exports show Job Status, Final Status and Final Status Reason.

**Files.** packages/db/migrations/050_job_final_status.sql, packages/contracts, packages/db/src/{job-cards,dashboard,invoices,billing-ledger,budget-variance}.ts, packages/db/src/legacy-import/*, apps/api/src/{job-cards,invoices,warranty-approvals,reports,api}, apps/web/src/{app.js,index.html}, tests.

**Needs you:** pull, run `npm run db:migrate` (migration 050), restart the API, hard-refresh. On staging, re-run the Google Sheet import steps (clear, import, verify) so the migrated jobs get both statuses.

## Modification #126 — Report: Job Status Wise

**Date:** 2026-10-22

**Why.** With job status and final status now separate, management needed one report that shows every job by where it is and how it ended (BER, Rejected, awaiting final status, delivered, cancelled).

**What changed.**

- Reports page: new report "Job Status Wise". One row per job card, sorted by job status then final status. Columns: Job Status, Final Status, Status Group (Open, Awaiting final status, Delivered, Rejected, Cancelled), reason, customer, brand, model, technician, spare part lines, parts cost, service charge, grand total, invoice, delivery date and days since last update.
- The search box also matches status words, so typing BER or Rejected narrows the report. The downloaded workbook has filter arrows on every column.

**Files.** apps/api/src/reports/definitions.ts.

**Needs you:** pull and restart the API. No migration.

## Modification #127 — BER, Rejected and Cancelled: Final status is Delivered only, with billing rules

**Date:** 2026-10-22

**Why.** Every job ends with the unit going back to the customer, including BER, Rejected and Cancelled ones. The charge for those endings also differed by customer type, and a B2C customer who refused a quote could not collect the unit because the system wanted an invoice.

**What changed.**

- Job status now has seven values: Customer approval pending, WIP, Spare pending, BER, Rejected, Cancelled, Repair Completed. Final status has one: Delivered. It can be chosen when the job status is Repair Completed, BER, Rejected or Cancelled.
- Choosing a final status on a BER, Rejected or Cancelled job opens a pop-up asking for the reason (parts written off, returned to stock, diagnosis charge only, customer declined the quote, no charge, duplicate job card, entered by mistake, customer cancelled the job, other).
- B2C: BER and Rejected jobs are not charged. The MDA service charge is replaced by 0 and the job can be delivered without an invoice.
- B2B (including sales-channel customers): when the final warranty status is Out Warranty, a BER or Rejected job is billed the rate card OOW inspection charge (AED 60) to the sales channel, replacing the MDA charge. It flows to Billing automatically. If the final warranty status is In Warranty nothing is billed. If no sales channel is set a pop-up asks for one before delivery.
- Cancelled jobs are never billed.
- B2C BER or Rejected job with spare parts: the CCE sends it for manager approval. Until it is approved the parts cannot be removed and the job cannot be delivered. After approval the CCE removes the parts and delivers. New permission "service_job_card.approve_closure" (admin and management). A "Closure approvals waiting" dashboard tile and filter show waiting jobs.
- Delivered locks the card (admin can still edit). Cancelled jobs are no longer locked until they are delivered.
- Reports: Job Status Wise now includes Rejected, Cancelled and Closure Approval.
- Migration 051 moves jobs that were closed as Rejected or Cancelled back into job status. The Google Sheet importer sets both statuses the same way.

**Files.** packages/db/migrations/051_job_status_outcomes.sql, packages/contracts, packages/db/src/{job-cards,dashboard,invoices,billing-ledger,budget-variance}.ts, packages/db/src/legacy-import/*, apps/api/src/{job-cards,invoices,reports,api}, apps/web/src/{app.js,index.html}, tests.

**Needs you:** pull, run `npm run db:migrate` (migration 051), restart the API, hard-refresh. Then re-run the sheet import on staging (clear, import, verify).

## Modification #128 — Salesman, Sales channel and B2B Branch / School linked on the job card

**Date:** 2026-10-22

**Why.** Delivering a business job needs a sales channel, but the Salesman and Sales channel were often blank and the CCE had to find them by hand. The masters already know them.

**What changed.**

- Choosing a Salesman on the job card fills the Sales channel from the salesman master.
- Choosing or correcting the B2B Branch / School (type-ahead from the master) loads the Salesman, Sales channel, Customer number and Sales order. A name that is not in the list shows a hint asking the CCE to pick the correct school.
- After the "Choose the sales channel" pop-up (or the matching save error), the page scrolls to the empty required fields (B2B Branch / School, Salesman, Sales channel) and shades them. The shading clears when the field is touched.
- Saving a business job card fills blank salesman, channel, customer number and sales order from a matching branch. Opening an existing job fills them on the form the same way.
- Migration 052 fills these fields once on all existing business job cards (blank fields only). The sheet importer runs the same fill after a load.

**Files.** packages/db/migrations/052_link_job_sales_to_branches.sql, packages/db/src/{job-cards,legacy-import/apply}.ts, apps/api/src/job-cards/service.ts, apps/web/src/{app.js,index.html}, tests/integration/final-status.test.ts.

**Needs you:** pull, run `npm.cmd run db:migrate` (expect "Applied migrations: 052", after 051 if not yet applied), restart the API, hard-refresh.

## Modification #129 — Customer type column in the service job card list

**Date:** 2026-10-22

**Why.** The CCE could not tell a B2C job from a business job without opening it.

**What changed.** The service job card list has a new "Customer type" column after Customer, shown as a small badge (B2C blue, B2B amber). The "Awaiting job card" list shows it too. Cells stay on one line and the customer column wraps, so nothing overlaps; the table scrolls sideways on narrow screens.

**Files.** apps/web/src/{app.js,index.html}, packages/db/src/job-cards.ts.

**Needs you:** pull, restart the API, hard-refresh. No migration.

## Modification #130 — Tasks board: compact, professional look

**Date:** 2026-10-23

**Why.** The Tasks board looked heavy: large bold titles, big chips and tall cards.

**What changed.** Board view only. Smaller semi-bold card titles (three lines at most), small square priority and type tags, a thin progress bar with a muted percentage, a compact status selector, and quiet column headers (small capitals with a count). Each column scrolls on its own, and an empty column shows a dashed "Drop a card here" box. Drag and drop and every action are unchanged.

**Files.** apps/web/src/index.html (styles only).

**Needs you:** pull and hard-refresh. No migration, no API restart.

## Modification #131 — Revenue dashboard upload: workbooks with Excel tables

**Date:** 2026-10-23

**Why.** Uploading Service_Dashboard_Master_ACC_OCT_21_Final.xlsm showed "The file could not be read as an Excel workbook". The file is a valid workbook; the Excel library stopped on one of its Power Query tables.

**What changed.** If the first read fails, the upload retries on a copy with the table definitions removed. Cell values are unchanged. The OCT 21 file now reads: 925 revenue lines.

**Files.** apps/api/src/revenue-dashboard/parser.ts, package.json (jszip listed as a direct dependency), package-lock.json.

**Needs you:** pull, run `npm.cmd install`, restart the API, then upload the file again.

## Modification #132 — Revenue drill-down: ERP parent brand replaces Order status

**Date:** 2026-10-23

**Why.** The job list under a revenue drill-down showed Order status, which the team does not use there. The brand of the item is more useful.

**What changed.** The job list table shows "ERP parent brand" (from the "ERP Parent Brand(s)" column of the master workbook) in place of Order status. Jobs that have no ERP match, such as warranty repairs, show an empty cell. Order status is still in the Excel exports.

**Files.** packages/db/src/revenue-dashboard.ts, apps/web/src/app.js.

**Needs you:** pull, restart the API, hard-refresh. No migration; the brand is read from data already stored with each upload, so no re-upload is needed.

## Modification #133 — "Why some jobs show AED 0": explanation moved into a tooltip

**Date:** 2026-10-23

**Why.** The card was mostly a long paragraph; the useful parts are the button and the by-month bars.

**What changed.** The explanation (delivery fee per invoice, 94 of 925 jobs, 53 invoices) is now an info icon beside the section title, shown on hover or focus. The card keeps "See the zero-revenue jobs" and "Zero-revenue jobs by month". If any job shows AED 0 for another reason, a one-line warning appears on the card so it is not hidden in the tooltip.

**Files.** apps/web/src/{app.js,index.html}.

**Needs you:** pull and hard-refresh. No migration or API restart. The old portal's Index.html is not changed by this; say if you want the same there.

## Modification #135 — Budget upload now refreshes Budget Variance

**Date:** 2026-10-26

**Why.** Budget vs Actual showed the budget just uploaded (AED 527,660) while Budget Variance still showed an older split (about AED 350,000), because it reads its own budget version that was entered earlier and never changed on upload.

**What changed.** Uploading the Service Budget workbook now also refreshes the active budget version for that fiscal year: the stream table "Proposed Revenue 2027" on the Service Price List sheet (Warranty, Non-Warranty, Del + Install, Inspections, Installation, Projects, Premium PMC → AMC) fills each stream's annual revenue and volume, and the monthly phasing comes from the REVENUE row of the P&L sheet. An approved version is never overwritten: a new draft "revised" version is created for you to activate. The VAT setting already on each stream is kept (Premium PMC stays VAT-inclusive). The upload message says which version was refreshed.

**Needs you:** pull, restart the API, hard-refresh, then upload the budget workbook once more. No migration.

## Modification #136 — Budget vs Actual: month-by-month table like the old portal

**Date:** 2026-10-26

**Why.** The "Budget vs actual by month" grid (months across the page) was hard for management to read. The old portal's "Monthly revenue budget and actual" is easier.

**What changed.** Under the bar chart, the grid is replaced by "Monthly revenue budget and actual": one row per month with Budget revenue, Actual revenue (from the uploaded master Excel), Variance as a coloured pill with "Above / Below budget", Variance %, Budget qty and Actual qty, and a Total row (full-year budget, actual to date, variance against budget to date). Months with no actual revenue yet show "Not yet reported" and are greyed, instead of -100%. Light and dark themes are covered.

**Files.** apps/web/src/{app.js,index.html} (display only).

**Needs you:** pull and hard-refresh. No migration or API restart.

## Modification #137 — Monthly revenue budget and actual: no overflow, compact columns

**Date:** 2026-10-26

**Why.** The month-by-month table was wider than its card, so Actual Qty was cut off and an inner scrollbar appeared.

**What changed.** The table now uses fixed proportional column widths (Period, Budget, Actual, Variance, Variance %, Budget qty, Actual qty) with tighter padding, so it always fits the card with no sideways scroll. The variance pill and its "Below budget" caption sit on one row and wrap only on narrow screens. The Total row caption now reads "Below budget (to date)". Same change made in the old portal (Index.html v60).

**Files.** apps/web/src/{app.js,index.html} (display only).

**Needs you:** pull and hard-refresh. No migration or API restart.

## Modification #138 — Tasks: ask for the owner in a pop-up when adding a task

**Date:** 2026-10-26

**Why.** The Owner field sat at the bottom of the New item panel, so admins often skipped it and the task landed on the first person in the list.

**What changed.** For admins, the Owner field is removed from the New item panel. Pressing Add (in the panel or the quick-add bar) opens a "Who is this task for?" pop-up with nothing pre-selected; the task is created only after an owner is chosen, and Cancel / Esc adds nothing. Editing an existing task still shows the Owner field. Non-admins are unchanged (tasks are always their own). Same change made in the old portal (Index.html v61).

**Files.** apps/web/src/tasks.js (display only).

**Needs you:** pull and hard-refresh. No migration or API restart.

## Modification #139 — Tasks: optional "Flow look" (dark glass theme)

**Date:** 2026-10-26

**Why.** Wanted the Tasks section to look like the "Flow Tasks" app (github.com/starboyy07/flow-tasks-): dark aurora background, frosted-glass cards, gradient accents.

**What changed.** A "Flow look" switch at the top right of Tasks turns on a dark aurora and frosted-glass theme across the KPI cards, List, Board, Timeline and the New/Edit panel, with indigo-to-teal gradient buttons, glass priority and type chips, and a round progress orb next to the title showing the percentage of tasks completed. The themed area fills the Tasks card edge to edge, so the card keeps exactly its normal size, padding and header height. It is off by default and remembered per browser, so nobody's view changes unless they switch it on. The rest of the portal is untouched. The Outfit font is added for the heading. Same change in the old portal (Index.html v62).

**Files.** apps/web/src/{tasks.js,index.html} (display only).

**Needs you:** pull and hard-refresh. No migration or API restart.

## Modification #140 — Chat (phase 1): direct messages, channels and record threads

**Date:** 2026-10-26

**Why.** The office team needs to talk inside the portal about specific jobs, appointments, complaints and tasks, and to each other, with the conversation kept next to the record. WhatsApp stays for the future; this is internal.

**What changed.** A new **Chat** item in the menu (with an unread badge) opens a two-pane screen: conversations on the left (search, filters All / Unread / Mentions / To reply / Records), the thread on the right. On a phone it is one pane at a time with a Back button.

- **Direct messages** between two people, private to them (administrators cannot read other people's DMs).
- **Channels** (group chats) for named teams, created by people with the new `chat.create_channel` permission (admin by default); the creator or a moderator adds people; anyone can leave or mute.
- **Record threads:** a **Discuss** button on the job card, appointment and complaint detail screens and in the Tasks edit panel opens a slide-over thread for that record. Anyone who can open the record can read and write; the thread is hidden again if someone loses access.
- **Messages:** replies with a quote, @mentions (only people who can see the conversation), links, day separators, and a **Needs reply** flag that stays highlighted until someone replies or presses Mark answered.
- **Unread:** counts per conversation and in the menu, a mention marker, and a To reply filter. New messages appear within about 5 seconds while a thread is open (polling).
- **Permissions:** `chat.use` (every role, so technicians on site can use it), `chat.create_channel` and `chat.moderate` (admin). Every message and channel change is written to the Activity log.

**Not in this phase:** attachments, email on mention, search inside messages, edit/delete, typing and online status, reactions. Schedule threads are supported by the API but have no Discuss button yet. The old portal is not changed.

**Files.** packages/db/migrations/053_chat.sql, packages/db/src/chat.ts, packages/contracts/src/index.ts, apps/api/src/chat/{service,routes}.ts, apps/api/src/api/{route-catalog,openapi}.ts, apps/web/src/{chat.js,app.js,index.html,tasks.js}, tests/integration/chat.test.ts.

**Needs you:** pull, restart the API (it applies migration 053), hard-refresh. Check Roles to see `chat.use` on every role.

## Modification #141 — Chat (phase 2a): edit, delete, reactions, pins and message search

**Date:** 2026-10-26

**Why.** Phase 1 let people send messages but not correct a typo, take one back, acknowledge quickly, keep important ones handy or find an old one.

**What changed.**

- **Edit** your own message (shows "edited"; the old text is kept in the Activity log).
- **Delete** your own message, or any message if you hold `chat.moderate` (admin). It is a soft delete: the thread shows "This message was deleted", the text is hidden from everyone, and the original is kept in the Activity log.
- **Reactions** (thumbs up, tick, eyes, heart, laugh, thanks); click a reaction to add or remove yours; hover shows who.
- **Pins**: Pin or Unpin a message; the pin icon in the thread header lists pinned messages and jumps to one.
- **Search inside messages**: the search box now also searches message text across your chats and the record threads you can open, and clicking a result opens the thread at that message.
- Open threads now pick up edits, deletes, reactions, pins and answered flags together with new messages in one request (a revision counter on every message).

**Files.** packages/db/migrations/054_chat_message_tools.sql, packages/db/src/chat.ts, packages/contracts/src/index.ts, apps/api/src/chat/{service,routes}.ts, apps/api/src/api/route-catalog.ts, apps/web/src/{chat.js,index.html}, tests/integration/chat.test.ts.

**Needs you:** pull, restart the API (applies migration 054), hard-refresh.

## Modification #142 — Chat (phase 2b): files and site photos

**Date:** 2026-10-26

**Why.** Technicians and the office need to share site photos, warranty approvals and PDFs inside the conversation about the job, not through a separate app.

**What changed.**

- A paperclip and a camera button in the message box. On a phone the camera button opens the camera directly; on a computer you can also paste a screenshot or drag files onto the thread.
- JPEG, PNG, WebP, HEIC and PDF up to 20 MB, up to 10 per message; big phone photos are shrunk in the browser first to save mobile data. A message can be just a photo.
- Photos show as thumbnails in the thread (click to open full size); PDFs show as a file chip.
- Files use the same private storage as job-card attachments. Links are signed and expire after 12 hours (a fresh link is issued every time the thread is opened). Deleting a message hides its files. Uploads are written to the Activity log.
- The conversation list shows "Attachment" for a photo-only message and "Message deleted" for a deleted one (previously the text of a deleted last message could still show there).

**Files.** packages/db/migrations/055_chat_attachments.sql, packages/db/src/chat.ts, packages/contracts/src/index.ts, apps/api/src/chat/{service,routes}.ts, apps/api/src/api/route-catalog.ts, apps/web/src/{chat.js,app.js,index.html}, tests/integration/chat.test.ts.

**Needs you:** pull, restart the API (applies migration 055), hard-refresh. In production make sure `ATTACHMENT_STORAGE_DIR` and `ATTACHMENT_URL_SECRET` are set (already needed for job-card photos).

## Modification #143 — Chat (phase 3): live delivery, online status, typing and read ticks

**Date:** 2026-10-26

**Why.** Polling every few seconds felt slow for a conversation, and people could not tell whether a colleague was around or had seen their message.

**What changed.**

- **Instant delivery.** The portal keeps a live connection (Server-Sent Events) once you sign in. New messages, edits, deletes, reactions and pins appear immediately in open threads, and the menu badge and conversation list update without waiting. If the live connection drops it reconnects by itself and the screens fall back to polling meanwhile.
- **Online status.** A green dot on a person's avatar (list, thread header, messages) when they have the portal open; "Online" shows under their name in a direct chat.
- **Typing indicator.** "Reneesh is typing…" appears for the others in the conversation.
- **Read ticks.** On your own messages: one tick = sent, two blue ticks = seen; hover shows who has seen it (channels and record threads show every follower who has read it).
- **Retention.** New setting `CHAT_RETENTION_DAYS` in `.env` (blank or 0 keeps everything, minimum 30). Messages older than that and their files are removed every few hours; pinned messages are kept; each purge is written to the Activity log.

**Note.** Live events are held in the memory of the API process. That is fine for the single server in use now; if the API is ever run as several copies, a shared channel (Postgres LISTEN/NOTIFY or Redis) is needed for instant delivery across copies (screens still work by polling).

**Files.** apps/api/src/chat/{hub,retention,service,routes}.ts, apps/api/src/app.ts, apps/api/src/api/route-catalog.ts, packages/db/src/chat.ts, apps/web/src/{chat.js,app.js,index.html}, tests/integration/chat.test.ts, .env.example.

**Needs you:** pull, restart the API (no migration), hard-refresh. If you sit behind a proxy that buffers responses (nginx), the stream header `X-Accel-Buffering: no` is already sent; Cloudflare/other proxies may need response buffering off for `/api/chat/stream`.

## Modification #144 — Chat (phase 4): notifications, floating chat bubble and pop-out window

**Date:** 2026-10-26

**Why.** People are not always on the Chat page, or even in the portal. A new message needs to reach them wherever they are.

**What changed.**

- **Pop-up on any page.** When a message arrives and you are not looking at that conversation, a small card appears in the bottom-right corner (sender, where, first lines). Click it to open the conversation. Mentions stay longer and are highlighted. Muted conversations stay quiet unless you are mentioned.
- **Floating chat bubble** (bottom-right, every page except Chat) with the unread count. It opens a compact chat panel: recent conversations, reply without leaving what you are doing, **Open full Chat** and **Pop out** buttons.
- **Pop-out window.** Opens Chat in its own small browser window (already signed in), no menus, to keep beside other work. Also available from the Chat page header.
- **Desktop alerts.** When the portal window is in the background, new messages show as a normal system notification; clicking it brings you back to the conversation. Turn on from Chat > bell icon (Notifications).
- **Alerts when the browser is closed (background push).** Optional, per browser, from the same Notifications screen. Needs a one-time server setup (see below); on an iPhone the portal must be added to the Home Screen first.
- **Email when mentioned.** Only if you have not read the message after a few minutes (default 5), and only if email is switched on for the server. Each person can turn it off in Notifications.

**One-time server setup (optional features).** Everything above except background push and email works as soon as you pull and refresh.

- Background push: run `npm run vapid`, put the two lines into `.env` as `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` (and optionally `VAPID_SUBJECT=mailto:you@company.com`), restart the API. Browser push requires the portal to be served over HTTPS (localhost is fine for testing).
- Email: `EMAIL_ENABLED=true`, `EMAIL_FROM` (a verified sender) and `EMAIL_PROVIDER_API_KEY` for **Resend** (resend.com; the only provider built in), plus `PORTAL_PUBLIC_URL` so the email links to the portal. Mail is only sent for mentions still unread after `CHAT_EMAIL_DELAY_MINUTES`. Timers live in the API process, so a restart inside that window drops a pending email.

**Files.** packages/db/migrations/056_chat_notifications.sql, packages/db/src/chat.ts, packages/contracts/src/index.ts, apps/api/src/chat/{notifier,push,service,routes}.ts, apps/api/src/mail/mailer.ts, apps/api/src/api/route-catalog.ts, apps/web/src/{chat.js,app.js,index.html,sw.js,icon.svg}, tests/integration/chat.test.ts, package.json (web-push), .env.example.

**Needs you:** pull, `npm install` (new package `web-push`), restart the API (applies migration 056), hard-refresh. Then the optional VAPID and email setup above.

## Modification #145 — Chat look: compact header, one-row filters, tidier composer

**Date:** 2026-10-26

**Why.** The "New chat" button wrapped onto two lines and stretched the header, the filter chips wrapped onto a second row, and the message box looked heavy.

**What changed.** "New chat" is now a compact pill on one line with small icon buttons beside the title; the filters sit in one row (they scroll sideways if the window is narrow); the conversation list has softer rounded rows; the message box is one rounded bar (attach, camera, text, needs-reply, send) that highlights when focused. Display only.

**Files.** apps/web/src/index.html.

**Needs you:** pull and hard-refresh. No migration or API restart.

## Modification #146 — Chat moved out of Records and renamed Live Chat

**Date:** 2026-10-26

**Why.** Chat is used all day and should not sit inside a menu group.

**What changed.** The menu item is now **Live Chat**, shown on its own at the top of the sidebar above Overview (with its unread badge), instead of inside Records. The screen heading, the floating bubble and the chat panel use the same name. Display only.

**Files.** apps/web/src/{index.html,app.js,chat.js}.

**Needs you:** pull and hard-refresh.

## Modification #147 — Dashboard moved to the top, above Live Chat

**Date:** 2026-10-26

**Why.** Overview held only Dashboard, so the group was an extra click for one item.

**What changed.** **Dashboard** now sits first in the top block of the sidebar, with **Live Chat** below it. The empty Overview group is gone. Display only.

**Files.** apps/web/src/index.html.

**Needs you:** pull and hard-refresh.

## Modification #148 — New password rule: 10 characters, capital first, number and symbol

**Date:** 2026-10-26

**Why.** The 12-character minimum was too strict for the team.

**What changed.** Every new password (first-time setup, adding a team login, an admin setting a temporary password, and a person choosing their own) must now be at least 10 characters, start with a capital letter, and include at least one number and one symbol, for example `Welcome@123`. The forms and the API both check it, and the hint text and README say so. Passwords already set keep working: sign-in is unchanged, and the rule only applies when a password is created or changed.

**Files.** apps/api/src/auth/local-auth.ts, apps/api/src/api/openapi.ts, apps/web/src/{app.js,index.html}, README.md, tests/unit/password-rule.test.ts.

**Needs you:** pull, restart the API, hard-refresh. No migration.

## Modification #149 — Form fields no longer stretch apart when a neighbour shows an error

**Date:** 2026-10-26

**Why.** In "Add a teammate login", an error under Password made that row taller, and the Role box was pushed down and stretched.

**What changed.** A form field now keeps its label and box at the top when a neighbouring field in the same row is taller. This applies to every form that uses the standard field layout. Display only.

**Files.** apps/web/src/index.html.

**Needs you:** pull and hard-refresh.

## Modification #150 — Billing: warranty jobs are internal billing; frozen Job card column fixed

**Date:** 2026-10-26

**Why.** Jobs finished as In Warranty are billed internally to JDI or JER-C/INS. They usually carry no amount, and when spares or charges are added there is still no ERP invoice: accounts take the report and make internal adjustments. They were showing as "Not invoiced" with a Record button, which made the "Not yet invoiced" figure look wrong.

**What changed.**

- Warranty jobs (job type CSIJW) now have their own stage, **Internal billing**, with a grey label and an "Internal" note in place of the Record button. They still appear in the ledger, the bill-to statement and the Excel download so accounts can adjust from the report.
- They no longer count in **Invoiced in ERP** or **Not yet invoiced**. A new total, **Internal (warranty)**, shows what they add up to. The statement heading reads "Warranty CSIJW (internal)". "Internal billing" is also a Stage filter.
- Out-of-warranty jobs are unchanged: B2C pays and needs an invoice and confirmed payment; B2B is billed to the channel at the current rate plus any spares added by hand, and the ERP number can be recorded when it exists.
- The frozen Job card column no longer lets the next column's text show through on striped or hovered rows.

**Files.** packages/db/src/billing-ledger.ts, apps/web/src/{app.js,index.html}, tests/integration/job-billing.test.ts.

**Needs you:** pull, restart the API, hard-refresh. No migration.

## Modification #151 — Billing: jobs billed to a sales channel are no longer flagged "Not invoiced"

**Date:** 2026-10-26

**Why.** Out-of-warranty jobs where the sales channel pays (B2B, billed to JDI or JER-C/INS) showed **Not invoiced** in amber with a **Record** button, as if an ERP invoice were missing. For these jobs the amount is the current rate plus any spares added, and an ERP number may not exist.

**What changed.**

- A job paid by the sales channel with no ERP number now shows the grey stage **Billed to channel** and a small "Channel" note instead of the Record button. If an ERP number is recorded later (for example on the job card), it moves to **Invoiced to channel** and Record is available again.
- **Not yet invoiced** now counts only jobs the customer pays. A new total, **Billed to channel, no ERP no.**, shows the channel amounts. "Billed to channel" is a Stage filter.
- Customer-paid jobs are unchanged (Not invoiced, then awaiting payment, then Paid).

**Check.** Two jobs in the list show bill-to "Not set" (JBC-2026-00142 and JBC-2026-00028): no sales channel is on the job or on its branch, so they cannot be billed to anyone yet. Set the channel on the job card.

**Files.** packages/db/src/billing-ledger.ts, apps/web/src/app.js, tests/integration/job-billing.test.ts.

**Needs you:** pull, restart the API, hard-refresh. No migration.

## Modification #152 — Billing: every job billed to a sales channel is "Internal billing"

**Date:** 2026-10-26

**Why.** Warranty jobs and out-of-warranty B2B jobs are both billed to JDI or JER-C/INS, so both are internal billing with no ERP invoice to chase. Showing two different stages for them was confusing.

**What changed.** Every job not paid by the customer, warranty or out of warranty, now shows the stage **Internal billing** and the note **Channel** in the last column instead of Record. The "Billed to channel" stage and its total from #151 are removed; the **Internal billing** total covers all of them. Only jobs the customer pays (B2C) follow the invoice and payment flow: Not invoiced, Invoiced awaiting payment, Paid, with Record. "Not yet invoiced" and "Invoiced in ERP" count customer-paid jobs only.

**Files.** packages/db/src/billing-ledger.ts, apps/web/src/app.js, tests/integration/job-billing.test.ts.

**Needs you:** pull, restart the API, hard-refresh. No migration.

## Modification #153 — Salesman is required on a B2C job under warranty

**Date:** 2026-10-26

**Why.** A direct customer (B2C) job under warranty is billed internally to a sales channel (Internal billing, see #152), but a B2C job has no school or branch to supply a salesman, so these jobs had no channel and showed "Not set" as the bill-to party.

**What changed.**

- When the customer type is B2C and the final warranty status is In Warranty (or, if no final status is set, the registered warranty is In Warranty), **Salesman is required** on the service job card (create and edit) and on the walk-in form. The field gets a star, and a pop-up tells the user as soon as the customer type or warranty makes it required and again if they try to save without one. Saving is blocked until a salesman is chosen. The API enforces the same rule.
- Choosing the salesman fills the **Sales channel** from the salesman master (also done by the API for B2C jobs), and billing uses it: payer Sales channel, bill to that channel, shown as **Internal billing**.
- If the chosen salesman is not linked to a sales channel in the Salesmen master (and no channel was picked by hand), a pop-up says to **contact the admin** to link the salesman to a channel, the Sales channel box is shaded, and saving is blocked until it is fixed or a channel is picked.
- BER and Rejected jobs follow the same rule: it depends only on B2C and In Warranty.
- Cancelled jobs, out-of-warranty jobs and B2B jobs are not affected. B2B still takes the salesman from the branch master.
- Delivery highlight now also marks a missing salesman on these jobs.

**Files.** apps/api/src/job-cards/service.ts, apps/web/src/app.js, tests/integration/job-billing.test.ts.

**Needs you:** pull, restart the API, hard-refresh. No migration. Existing B2C warranty jobs with no salesman will ask for one the next time they are saved.

## Modification #154 — Delivery & installation masters (phase 1)

**Date:** 2026-10-27

**Why.** The portal can only create repair jobs. To capture Delivery + Installation (CSIDI), Delivery only (CSIDO) and Installation only (CSIII) work later, the portal needs the lookups the master Excel keeps in hidden sheets. This is phase 1 of the plan saved in the project (claude/dandi-activity-capture-plan-2026-10-27). No delivery job screen yet.

**What changed.**

- **Category mapping** (Salesmen & channels page, new section): item group → Installable yes/no → pricing category (Freestanding Refrigerator / Washing Machine / Cooker). Seeded from the workbook (FRIDGE, FREEZER, WASHING MACHINE, COOKER). An item group that is not installable can only be delivered (CSIDO). The page also lists stock-master groups that are not mapped yet, with their item counts, so the admin can link them. Admin edits it; every change is logged. New permissions category_mappings.read (admin, management, sales) and category_mappings.write (admin); the admin can grant them to other roles on the roles page.
- **Channel reporting name** (same page): the workbook's name for each sales channel (JDI → HAA, JER-C/INS → INS), set by the admin. It labels revenue lines for the comparison and never changes a price.
- **Billing rules can depend on the brand** (Billing → Billing rules): "brand is" or "brand is not". When several rules match, the most specific one (the most conditions) wins; between equally specific rules the oldest wins. Before this, the oldest matching rule always won. Example: salesman Raneesh Jose, brand is VENUS → JDI; salesman Raneesh Jose, brand is not VENUS → JER-C/INS. Repair job cards use the job card brand with the same rules. On the Add a rule form the **Salesman** and **Brand** are picked from the Salesmen master and the Stock master brand list instead of being typed, so a misspelled name can no longer create a rule that never matches.

**Files.** packages/db/migrations/057_dandi_masters.sql, packages/db/src/category-mappings.ts, packages/db/src/billing-rules.ts, packages/db/src/sales-channels.ts, apps/api/src/category-mappings/, apps/api/src/job-cards/billing.ts, apps/api/src/job-cards/service.ts, apps/api/src/api/route-catalog.ts, apps/api/src/api/openapi.ts, packages/contracts/src/index.ts, apps/web/src/app.js, apps/web/src/index.html, tests/unit/billing.test.ts, tests/integration/dandi-masters.test.ts.

**Needs you:** pull, npm install, restart the API (runs migration 057), hard-refresh. Then open Salesmen & channels: check the reporting names (JDI should show HAA, JER-C/INS should show INS), link the unmapped stock groups, and add the Raneesh Jose brand rules on Billing → Billing rules. The salesman name must be written as it is spelled in the Salesmen master; the Raneesh / Reneesh spelling difference with the workbook is handled in the comparison phase.

## Modification #155 — Billing rules moved to Management → Billing

**Date:** 2026-10-27

**Why.** Billing rules decide which sales channel is billed, so they belong with the billing ledger, not with the job invoices.

**What changed.**

- **Management → Billing** has a fourth tab, **Billing rules**, after Cost allocation. The period filters and totals above the ledger are hidden on that tab because they do not apply to it.
- The Invoices page no longer has a Billing rules tab; it shows the job invoices directly.
- Same rules, same permissions: anyone who can open Billing can read the rules; only the super admin (sales channels write) sees the Add a rule form and the Turn on / Turn off buttons. Salesman and Brand are picked from the masters (see #154).

**Files.** apps/web/src/app.js, tests/e2e/billing.spec.ts.

**Needs you:** pull and hard-refresh. No migration, no API restart needed.

## Modification #156 — Delivery & installation pricing engine (phase 2)

**Date:** 2026-10-27

**Why.** Before the Delivery & Installation entry screen is built, the arithmetic has to match the master Excel to the fils. This is phase 2 of the plan in the project (claude/dandi-activity-capture-plan-2026-10-27). Nothing is visible in the screens yet.

**What changed.**

- A single pricing function prices one delivery note whose lines are each chosen as CSIDI, CSIDO or CSIII, with the rules of the Net Sale Current sheet: batch or standard rate and discount tier from the note's total quantity of that type (all categories together), net rate never below the minimum, one transport charge per note on CSIDI only when the note has more than 1 unit and no CSIDO line, no transport on CSIII, and one CSIDO charge per note (flat 100 alone, the regional 60 / 90 when the note also has CSIDI). Rates, tiers, transport and the flat CSIDO charge are read from Pricing Masters → D+I Admin Entry.
- Item rules: an item whose group is not installable can only be CSIDO; an unlinked group cannot be priced as installed; CSIDO on an installable item gives a warning.
- A service prices a note from item codes (stock master group → category mapping → pricing category). There is no screen or API route for it yet; the entry screen (phase 3) will use it for the live price.

**Checked against the workbook (19 Oct 2026).**

- Net Sale Current sample, 48 lines / 37 invoices: every line matches, except one CSIDI coded 3PL non-electronics item that the workbook prices at 60 (Default rate) and the portal only allows as delivery only (100). Portal total 4,890 instead of 4,850.
- 629 lines of the CSIDI sheet / 434 invoices: all 312 CSIDI and 277 CSIDO lines match. 31 of the 40 CSIII lines differ by AED −703.25 in total: on notes with several installation-only lines, the stored history priced each line on its own quantity, while the live Net Sale Current formula (used here) prices on the note's total. Needs your decision (see below).

**Files.** apps/api/src/dandi-jobs/pricing-engine.ts, apps/api/src/dandi-jobs/service.ts, packages/db/src/category-mappings.ts, tests/unit/dandi-pricing-engine.test.ts, tests/integration/dandi-pricing.test.ts, tests/fixtures/dandi-net-sale-19oct.json, tests/fixtures/dandi-csidi-sheet-19oct.json.

**Needs you:** nothing to pull for use; decide the installation-only rule (below) before phase 3.

## Modification #157 — Delivery & Installation: enter a job (phase 3)

**Date:** 2026-10-27

**Why.** Delivery + Installation (CSIDI), Delivery only (CSIDO) and Installation only (CSIII) work was only in the master Excel. Phase 3 of the plan lets the team enter each job on the portal, with the price calculated as they type. The portal calculates but does not feed the revenue dashboard yet (phase 4), so the one-month parallel run against the Excel can start.

**What changed.**

- **New page: Service desk → Delivery & Installation**, with two tabs. **New job** is the entry form; **Jobs** lists and filters every job and opens one.
- One job = one ERP delivery note. The form has: service date, region (Dubai / Sharjah, from the pricing master), ERP delivery note (Ref Inv, required), ERP Inv No (required only when the admin switch is on), CSOSC order no. (optional), B2B customer, salesman and notes.
- The B2B customer is picked from the B2B customer list. Picking it fills the salesman from the customer record; the salesman is a dropdown from the salesmen master, and the sales channel shows under it, read only. A salesman with no channel gives a "contact the admin" pop-up and the job cannot be completed.
- Items are picked from the stock master (vouchers and other charges are left out; 3PL items are allowed). Each line is item + quantity + the activity the user chooses: CSIDI, CSIDO or CSIII. An item whose group is not installable can only be Delivery only; choosing Delivery only on an installable item shows a warning pop-up and still lets the user continue.
- A live price panel shows CSIDI / CSIDO / CSIII totals and any errors or warnings, and the revenue of each line; it recalculates after every change.
- Status is Draft, Completed or Cancelled. Only Completed counts as revenue, and the figures are frozen on the job and its lines at completion. Completing checks the customer, salesman and channel, delivery note, at least one line, a price with no errors, and the ERP Inv No when required.
- The same delivery note on another job is a warning only. Each line keeps the channel of the salesman, unless a billing rule (for example salesman + brand) names another one.
- Admin only: **Reopen** a completed or cancelled job as a draft (audited; the frozen figures are cleared), cancel a completed job, and the Jobs tab setting "The ERP Inv No is required before a job can be completed" (off to start with).
- Every job gets a reference DIJ-YYYY-NNNNN. Create, edit, complete, cancel, reopen and the setting change are on the Activity log.
- New permissions (Roles & permissions): di_jobs.read and di_jobs.write (given to every role that has the service job card read / write), di_jobs.reopen and di_jobs.configure (admin).

**Files.** packages/db/migrations/058_dandi_jobs.sql, packages/db/src/di-jobs.ts, packages/db/src/references.ts, apps/api/src/dandi-jobs/jobs-service.ts, apps/api/src/dandi-jobs/routes.ts, apps/api/src/api/route-catalog.ts, apps/api/src/api/openapi.ts, apps/web/src/app.js, apps/web/src/index.html, tests/integration/dandi-jobs.test.ts, tests/unit/dandi-job-routes.test.ts, tests/e2e/delivery-installation.spec.ts.

**Needs you:** pull, run `npm install` only if asked, restart the API (migration 058 runs on start), then hard-refresh. Check under Roles & permissions that the right roles have Delivery & Installation. Before the first real job: under Management → Salesmen & channels, make sure each salesman has a channel and the unlinked stock groups are mapped.

## Modification #158 — Delivery & Installation: unlinked item groups are delivery only

**Date:** 2026-10-27

**Why.** The Category Mapping page said all 44 unlinked stock groups had to be linked before they could be used on a delivery job. That is not needed: an item that is not installable is only ever Delivery only.

**What changed.**

- A stock group that is not linked is treated as delivery only (CSIDO) with no warning, and a new line for it starts as CSIDO.
- It still cannot be priced as Delivery + Installation or Installation only; the price panel says to link the group. Link only the groups that can be installed (for example air conditioners).
- The help text on Salesmen & channels → Delivery & installation categories says so.

**Files.** apps/api/src/dandi-jobs/pricing-engine.ts, apps/web/src/app.js, apps/web/src/index.html, tests/unit/dandi-pricing-engine.test.ts.

**Needs you:** pull and hard-refresh. No migration, no API restart needed for the screen text; restart the API for the price change.

## Modification #159 — Delivery & Installation: revenue feed, comparison with the master Excel, salesman spellings (phase 4)

**Date:** 2026-10-27

**Why.** Phase 4 of the plan. During the one-month parallel run the portal calculates Delivery & Installation revenue next to the master Excel; this shows where the two agree, lets accounts switch the portal in when they do, and fixes the "RENEESH JOSE / Raneesh Jose" spelling problem.

**What changed.**

- **Compare with Excel** (new tab on Delivery & Installation, for admin and management): pick a month; the CSIDI / CSIDO / CSIII lines of the active master-workbook upload are matched to Completed portal jobs by the delivery note or the ERP Inv No. Shows the month totals per activity (Excel, portal, difference) and lists what needs attention: delivery notes only in Excel, only in the portal, or with a different revenue or quantity. A "Matches" list is one tick away. Notes also point out a different salesman or sales channel (after spellings and channel reporting names are applied) and a job dated in another month. Delivery-only quantity is not compared (the workbook counts per line, the portal per note).
- **Revenue feed (off by default):** Management → Budget Variance → settings has a new switch, "Count CSIDI / CSIDO / CSIII from Completed Delivery & Installation jobs". When on, Completed jobs are counted on their service date at the figures frozen at completion, mapped to the same streams as the workbook job types, and those three job types in the workbook upload are ignored so nothing is counted twice. Cancelled or reopened jobs leave the figure.
- **Salesman spellings** (Salesmen & channels): add another spelling of a salesman (for example RENEESH JOSE for Raneesh Jose). The B2B customer picker on Delivery & Installation then shows the master name and its channel, and the comparison treats both spellings as the same person.
- New permission di_jobs.compare (admin, management). Spellings follow salesmen.read / salesmen.write.

**Files.** packages/db/migrations/059_dandi_feed_compare.sql, packages/db/src/budget-variance.ts, packages/db/src/di-compare.ts, packages/db/src/salesman-aliases.ts, apps/api/src/budget-variance/service.ts, apps/api/src/dandi-jobs/compare.ts, apps/api/src/dandi-jobs/jobs-service.ts, apps/api/src/dandi-jobs/routes.ts, apps/api/src/salesman-aliases/, apps/api/src/api/route-catalog.ts, apps/api/src/api/openapi.ts, apps/web/src/app.js, apps/web/src/index.html, tests/unit/dandi-compare.test.ts, tests/unit/dandi-job-routes.test.ts, tests/integration/dandi-feed-compare.test.ts, tests/e2e/delivery-installation.spec.ts.

**Needs you:** pull, restart the API (migration 059), hard-refresh. Leave the new Budget Variance switch off until the Compare tab is clean for the month. Then add the spelling RENEESH JOSE → Raneesh Jose under Salesmen & channels.

## Modification #160 — Download the master Excel files you uploaded

**Date:** 2026-10-27

**Why.** To check the stock master and the revenue / budget masters against the ERP and the Excel files, you need to be able to get the data back out of the portal as Excel.

**What changed.**

- **Stock master** (Stock master page): a "Download JDI / JMS / TGE Excel" button on each channel that has an upload, and "Download item list (all channels)" — one row per item code (ItemCode, ItemDesc, Grade, MainGroup, Group, SubGroup, Brand, TYPE, last channel, and whether each channel still sends it).
- **Revenue and Budget masters** (Service Revenue and Budget Variance source line): a "Download Excel" button next to the source file name for admins who may upload.
- **From now on** the portal keeps the original file of the newest stock upload per channel and the active revenue / budget workbook, and downloads give you that file exactly as uploaded. Older uploads of the same channel / kind keep their rows but not the file, so storage stays small.
- **Files uploaded before this change** have no stored copy. For those the download is an Excel rebuilt from the rows the portal read: stock files have the same 18 ERP columns (and can be uploaded again as they are); the revenue master gives the "Revenue Source" sheet; the budget gives one row per P&L line with the 12 months. The page says which kind you got. Other sheets of the big master workbook (formulas, pricing sheets) are not kept by the portal and are not in a rebuilt file.
- The download buttons are small pill-shaped buttons so they do not dominate the page.
- Every download is written to the audit log. Stock downloads need stock.write; revenue / budget downloads need revenue_dashboard.write (admin).

**Files.** packages/db/migrations/060_master_file_downloads.sql, packages/db/src/stock-master.ts, packages/db/src/revenue-dashboard.ts, apps/api/src/stock-master/{download,service,routes}.ts, apps/api/src/revenue-dashboard/{download,service,routes}.ts, apps/api/src/api/route-catalog.ts, apps/web/src/app.js, tests/integration/master-downloads.test.ts, tests/e2e/master-downloads.spec.ts.

**Needs you:** pull, restart the API (migration 060), hard-refresh. Re-upload the three stock files and the two workbooks once if you want the exact original files kept from now on.

## Modification #161 — One stock master: the ERP Item Listing

**Date:** 2026-10-27

**Why.** The stock master was built from three ERP stock-valuation files (JDI, JMS, TGE), so it only held items that had stock. The ERP Item Listing holds every item as soon as it is created, so it replaces them: one file, one table.

**What changed.**

- **One upload.** Stock master → "Upload ERP Item Listing" takes the one file (columns read: Item Code, Item Desc, Maingrp Name, Grp Name, SUBGRPNAME, BRANDNAME). The channel picker and the three channel cards are gone. An item that appears on several rows (one per barcode) is stored once; item codes that differ only in upper / lower case are one item. Each upload adds new items and updates the ones that changed (the report lists them). Items no longer in the file are kept and counted as "not in the latest file". The older ERP stock-valuation column names are still accepted. A full listing (about 120,000 rows) takes about 10 seconds.
- **One table in the database.** `stock_items` is now `stock_master` (item code, description, main group, group, sub group, brand, when last seen). The `stock_positions` (location, stock, WAC, value …) and `stock_item_channels` tables are dropped, and the grade, type and channel columns are gone. `stock_uploads` stays as the upload log (what, when, who, the change report and the original file). The earlier per-channel upload rows stay as history only.
- **Everywhere the stock master is used now reads the same table**, unchanged in behaviour: item and brand pickers on New request, Schedule, Warranty approvals, VAS sale, Quotation and Inspection; the job card prefill; Billing rules brand list; Delivery & Installation item search and pricing; Category Mapping (group list and item check). Appliances (MDA, SDA) are still offered first and vouchers / 3PL stay hidden.
- **Download.** One "Download Excel" button gives the newest uploaded file exactly as uploaded (rebuilt from the table, with the same six columns, if no copy is kept).

**Files.** packages/db/migrations/061_single_stock_master.sql, packages/db/src/stock-master.ts, packages/db/src/category-mappings.ts, packages/db/src/di-jobs.ts, apps/api/src/stock-master/{parser,download,service,routes}.ts, apps/api/src/api/route-catalog.ts, apps/web/src/app.js, apps/web/src/index.html, tests/unit/stock-parser.test.ts, tests/integration/{master-downloads,dandi-pricing,dandi-masters,dandi-jobs,dandi-feed-compare,job-card-master-prefill}.test.ts, tests/e2e/master-downloads.spec.ts.

**Needs you:** pull, restart the API (migration 061 — it removes the per-channel stock rows and keeps every item you already have), hard-refresh. Then Stock master → upload the Item Listing once. Category Mapping will list more item groups to link now that every item is in; link only the installable ones (the rest are delivery only).

## Modification #162 — Worked example on Delivery & Installation → Compare with Excel

**Date:** 2026-10-27

**Why.** To trust the comparison, a user has to be able to take one invoice or delivery note and check it line by line by hand, the way the Logic tab of the Service Revenue Dashboard lets them check the master workbook.

**What changed.**

- **New section "Worked example — pick any invoice"** at the top of Delivery & Installation → Compare with Excel. Pick any invoice / delivery note of the month from the list (every one is offered, matching or not), type one, or click an Inv/Del No in the comparison table.
- **Excel — master workbook:** each CSIDI / CSIDO / CSIII line of that invoice with quantity, revenue and how the workbook priced it, the same reading as the Service Revenue Dashboard Logic tab (flags a line where the rules rebuild a different figure).
- **Portal:** each portal job carrying that delivery note or ERP Inv No, line by line: pricing category, base rate (batch or standard), discount tier and %, net rate, labour, transport, the delivery-only charge, revenue and a plain-words note. Completed jobs show the figures saved when they were completed; a Draft is priced live ("if completed now") and is not counted; a Cancelled job is shown but not counted. The units on the note that decide the batch rate and discount tier are shown.
- **Comparison:** Excel vs portal per activity (quantity, revenue, difference) and the same notes the table gives (salesman, channel, other month), plus a "To check by hand" formula line.
- Needs di_jobs.compare (admin, management). No migration.

**Files.** apps/api/src/dandi-jobs/example.ts, apps/api/src/dandi-jobs/{jobs-service,routes}.ts, apps/api/src/api/route-catalog.ts, packages/db/src/{revenue-dashboard,di-jobs}.ts, apps/web/src/app.js, apps/web/src/index.html, tests/integration/dandi-worked-example.test.ts, tests/unit/dandi-job-routes.test.ts, tests/e2e/delivery-installation.spec.ts.

**Needs you:** pull, restart the API (no migration), hard-refresh. Open Compare with Excel for the month and try a matching invoice, then a "differs" one.

## Modification #163 — Admin → Masters (Stock master + Customers), customer lookup by code, tidier Compare table

**Date:** 2026-10-27

**Why.** The B2B customer list behind every "Look up B2B customer / Branch / School" box lived only in the database and could be changed only by a developer running an import. Admins need to see it, download it and upload new customers the way they do the stock master. The Compare with Excel table also carried a Notes column that the worked example now explains better.

**What changed.**

- **Admin → Masters** (replaces the Stock master menu item) with two tabs: **Stock master** (unchanged) and **Customers**.
- **Customers master.** Download the current customer master as Excel (Cust Code, Customer, Salesman, Sales Channel, Last Sales Order No, Last Invoice Date), edit it, and upload it back; or download the last uploaded file as uploaded. Each upload adds new customers and updates the ones that changed (matched by Cust Code); a blank salesman keeps the stored one; customers not in the file are kept and counted. Only Cust Code and Customer are required; any other column in the file is ignored (so an ERP customer or invoice report works), and where a customer has several rows the first is used. The upload report lists changed customers and warns about salesmen that are not in Salesmen & channels. A lookup box on the tab finds a customer by name or code. New permission `b2b_master.write` (admin); no changes to the customer table itself.
- **The sales channel comes from the salesman only** (Salesmen & channels). The channel stored on a customer was only a tag from the original import, so it is no longer used: not in the customer file, not on the Walk-in / Schedule / job card lookups, not as a fallback when a salesman has no channel. Last sales order no and last invoice date are also not part of the file; values already stored are left as they are.
- **Look up by customer code.** Every B2B customer lookup (complaints, New request, Schedule, Walk-in, job card, quotations, Delivery & Installation) now also finds a customer by its Cust Code (for example 191065 finds GEMS Wellington International School); an exact code comes first. Typing or picking a code in the B2B Branch / School field loads the customer's salesman and channel as the name does.
- **Compare with Excel table:** the Notes column is removed (the reasons are in the worked example — click an Inv/Del No), and Status is shown as a coloured label.

**Files.** packages/db/migrations/062_b2b_customer_master.sql, packages/db/src/{b2b-master,b2b-branches}.ts, apps/api/src/b2b-master/{parser,download,service,routes}.ts, apps/api/src/api/route-catalog.ts, apps/web/src/app.js, apps/web/src/index.html, apps/api/src/job-cards/service.ts, tests/integration/{b2b-master,final-status}.test.ts, tests/e2e/{master-downloads,delivery-installation}.spec.ts.

**Needs you:** pull, restart the API (migration 062), hard-refresh. Admin → Masters → Customers → Download customer master to see what the portal holds today.

## Modification #164 — Completed Delivery & Installation jobs appear in the Billing ledger

**Date:** 2026-10-27

**Why.** A completed Delivery & Installation job showed its internal billing on the job but not on the Billing page, so accounts had no single internal-billing report for the month. Once every October job is verified against the master workbook, Billing can be relied on for the whole picture.

**What changed.**

- **Billing ledger** now also lists every line of a **Completed** Delivery & Installation job, one row per line. Stage is **Internal billing** (no Record button, same as warranty jobs billed to a channel); **Bill to** is the line's sales channel; **Amount** is the revenue saved when the job was completed; **Type** is CSIDI, CSIDO or CSIII. Draft and Cancelled jobs are left out; a job you reopen drops out until it is completed again.
- The same rows feed the Billing totals, Bill-to statement, Cost allocation and the Excel export (new Source column). The "jobs" counts in these views count lines.
- Clicking a D&I reference in the ledger opens that job in Delivery & Installation.
- The Type filter gains CSIDI, CSIDO and CSIII.

**Files.** packages/db/src/billing-ledger.ts, apps/api/src/invoices/service.ts, apps/web/src/app.js, tests/integration/dandi-billing-ledger.test.ts, tests/e2e/billing.spec.ts.

**Needs you:** pull, restart the API (no migration), hard-refresh. Complete a D&I job and look for its lines under Billing, Stage "Internal billing".

## Modification #165 — "Back to" bar between pages, clearer mixed-type Billing rows, Compare shows 0.00

**Date:** 2026-10-27

**Why.** (1) In Compare with Excel → Worked example, a note that exists only in the portal showed dashes for Excel, which looked like missing data. (2) A Delivery & Installation job with two activity types (for example DIJ-2026-00002: CSIDI and CSIDO) appeared in Billing under one type when filtered, which confused accounts. (3) Clicking a link inside a page (Billing → a job) moved the user to another page with no way back except the sidebar.

**What changed.**

- **Compare with Excel:** the Excel side shows 0.00 (not a dash) beside the Portal figure and the Difference, in the worked example and the comparison table.
- **Billing ledger:** each Delivery & Installation line says "job also has CSIDO · job total 117.00" under its type, and filtering Type to CSIDI / CSIDO / CSIII shows a note that only those lines are listed and a job with other types appears again under them. Rows stay one per line because Cost allocation needs brand and group per line.
- **Back to <page> bar (whole portal):** when a link inside a page opens another page, the new page shows a bar at the top, "← Back to Billing", with the trail as a breadcrumb (each earlier page is clickable). Going back returns to the page you left; Billing keeps its filters, tab and page. Clicking the sidebar always starts fresh. Works for every in-page link (job card → complaint, appointment → job card, Compare → job, and so on) because it hooks the shared page switch. Keyboard and screen-reader friendly (breadcrumb landmark, visible focus ring); on a phone only the Back button shows.

**Files.** packages/db/src/billing-ledger.ts, apps/web/src/app.js, apps/web/src/index.html, tests/integration/dandi-billing-ledger.test.ts, tests/e2e/billing.spec.ts.

**Needs you:** pull, restart the API (no migration), hard-refresh. Open Billing, click a DIJ reference, then use Back to Billing.

## Modification #166 — Back bar polish, Warranty column shows the activity type for Delivery & Installation

**Date:** 2026-10-27

**Why.** The "Back to" bar showed the sidebar arrow in the page names ("Back to Billing →") and looked plain; and in Billing the Warranty column was blank for Delivery & Installation lines, where warranty does not apply.

**What changed.**

- **Back bar:** page names no longer carry the sidebar arrow. New look: a clean card with a blue edge, a soft "‹ Back to Billing" button, and a chevron breadcrumb with the current page highlighted. Opening a job from far down a long table now scrolls to the top, where the bar is.
- **Billing ledger and Excel export:** for jobs other than CSIJW / CSIJO (CSIDI, CSIDO, CSIII), Registered and Final Warranty show the activity type, the same as the Type column.

**Files.** apps/web/src/app.js, apps/web/src/index.html, packages/db/src/billing-ledger.ts, tests/e2e/billing.spec.ts, tests/integration/dandi-billing-ledger.test.ts.

**Needs you:** pull, restart the API (no migration), hard-refresh.

## Modification #167 — Ref doc no on the Jobs and Delivery & Install sheets of the revenue report

**Date:** 2026-10-27

**Why.** Accounts use the master workbook's Ref DocNo (the CSOSC order an invoice came from, or "Direct"). The Service Revenue Dashboard → Reports → Export report (.xlsx) carried it only on the Source detail sheet.

**What changed.**

- **Delivery & Install** and **Jobs** sheets gain a **Ref doc no** column, next to CSOSC order. The Source detail sheet keeps its own.
- **Jobs (CSIJW / CSIJO):** the portal now reads Ref DocNo from the workbook's CSIJW and CSIJO sheets (matched by Inv/Del No) when the master is uploaded, and stores it on the line (new columns ref_doc_no, ref_doc_dt; migration 063). Delivery & Installation lines already had it in their pricing detail, so they need no re-upload.
- Checked on the 6 Oct workbook: all 556 repair lines and all 1,165 Delivery & Installation lines carry a Ref doc no.

**Files.** packages/db/migrations/063_revenue_line_ref_doc.sql, packages/db/src/revenue-dashboard.ts, apps/api/src/revenue-dashboard/{parser,export}.ts, tests/unit/{revenue-workbook,revenue-export-sheets}.test.ts.

**Needs you:** pull, restart the API (migration 063). Re-upload the master workbook (Service Revenue Dashboard → upload) so the Jobs sheet gets its Ref doc no; until then that column is empty for repair jobs, while Delivery & Install shows it straight away.

## Modification #168 — Ref doc no pill on the worked examples

**Date:** 2026-10-27

**Why.** When a reviewer picks an invoice in Service Revenue Dashboard → Logic applied → Worked example, the master workbook's Ref DocNo (the CSOSC order it came from, or "Direct") was not shown, though accounts use it.

**What changed.**

- The worked example header shows the invoice's **Ref doc no** as a coloured pill beside the invoice number: indigo for a CSOSC order, teal for "Direct", pink for anything else. Nothing is shown when the workbook has none.
- The same pill appears above the "Excel — master workbook" lines in Delivery & Installation → Compare with Excel → Worked example.
- Delivery & Installation lines (CSIDI / CSIDO / CSIII) show it straight away; repair jobs (CSIJW / CSIJO) show it after the master is re-uploaded (see #167).

**Files.** apps/api/src/revenue-dashboard/logic-summary.ts, apps/web/src/app.js, apps/web/src/index.html, tests/unit/revenue-logic-summary.test.ts, tests/e2e/delivery-installation.spec.ts.

**Needs you:** pull, restart the API (no migration), hard-refresh.

## Modification #169 — Rules by job type removed from Logic applied

**Date:** 2026-10-27

**Why.** Requested: hide the Rules by job type cards from Service Revenue Dashboard → Logic applied for now.

**What changed.**

- The Rules by job type section (one card per job type) is no longer rendered. The steps, zero-revenue explanation, Worked example, rates and reconciliation sections are untouched.
- The Revenue Logic sheet in the Excel export still has its rules section.

**Files.** apps/web/src/app.js, apps/api/src/changelog/changelog-data.ts.

**Needs you:** pull, restart the API (no migration), hard-refresh.

## Modification #170 — Tasks edit panel: Save changes button out of view

**Date:** 2026-10-27

**Why.** Editing a task (remarks, progress, dates) showed only Delete, Discuss and Cancel; there was no way to save.

**What changed.**

- Root cause: `body.is-authenticated footer` (navy fill, sidebar-width left padding) matched the edit panel's own `<footer>`, shifting its buttons right past the screen edge. The panel footer now resets those rules.
- Footer layout: Delete / Discuss left, Cancel / Save changes right; wraps instead of overflowing. The edit button is labelled Save changes (Add for new items).

**Files.** apps/web/src/index.html, apps/web/src/tasks.js, apps/api/src/changelog/changelog-data.ts.

**Needs you:** pull, restart the API (no migration), hard-refresh.

## Modification #171 — Ref doc no pill in the Explorer and Reports job tables

**Date:** 2026-10-29

**Why.** Accounts wanted the workbook's Ref DocNo against every transaction when drilling down in Reports, as already shown on the worked examples (#168).

**What changed.**

- The job table (Reports drill-down and Explorer) has a Ref doc no column with a coloured pill in place of Cost status. Cost status moves to the row's detail line and stays a filter.
- Download this view (.xlsx) gets a Ref doc no column.

**Files.** apps/web/src/app.js, apps/web/src/index.html, apps/api/src/revenue-dashboard/view-export.ts, apps/api/src/changelog/changelog-data.ts.

**Needs you:** pull, restart the API (no migration), hard-refresh.

## Modification #172 — Ref doc no pill under the invoice number in the job tables

**Date:** 2026-10-29

**Why.** The Ref doc no column from #171 was blank for Delivery & Installation lines (their ref is held in the pricing data) and replaced Cost status; the chosen layout is the pill beside the invoice number, as in Logic applied.

**What changed.**

- Job tables (Reports drill-down, Explorer): the Ref doc no pill sits under the invoice number; Cost status column restored; the Ref doc no column removed.
- The lines query returns the repair-sheet Ref doc no, or the pricing one when that is empty, so CSIDI / CSIDO / CSIII show it.

**Files.** apps/web/src/app.js, apps/web/src/index.html, packages/db/src/revenue-dashboard.ts, apps/api/src/revenue-dashboard (unchanged view export column stays).

**Needs you:** pull, restart the API (no migration), hard-refresh.

## Modification #173 — Ref doc no moved into the job row details

**Date:** 2026-10-29

**Why.** The pill under the invoice number made the job tables busy; it should show only when a row is opened, in the table's font size.

**What changed.** Reports drill-down and Explorer job tables: the Ref doc no pill is removed from the row and shown in the row's expanded detail line (small, coloured, label shown as the field name).

**Files.** apps/web/src/app.js, apps/web/src/index.html, apps/api/src/revenue-dashboard (none), changelog data.

**Needs you:** pull, restart the API (no migration), hard-refresh.

## Modification #174 — Compare with Excel: Refresh button and jump to the worked example

**Date:** 2026-10-29

**Why.** A job completed in another tab did not show in Compare with Excel until the page was reloaded; clicking a row of a long table left the worked example out of sight.

**What changed.**

- Compare with Excel has a Refresh button (next to the month): re-reads the comparison and the worked-example invoice from the database; shows when it was last updated.
- Clicking an Inv/Del No in the table scrolls to the Worked example.

**Files.** apps/web/src/app.js, tests/e2e/delivery-installation.spec.ts, changelog data.

**Needs you:** pull, restart the API (no migration), hard-refresh.

---

## Modification #175 — Cust Code pill beside the Ref doc no pill in the worked examples

**Date:** 2026-10-29

**Why.** The master workbook has a Cust Code on every transaction; the worked examples showed only the Ref doc no.

**What changed.**

- Amber "Cust code" pill next to the Ref doc no pill in Compare with Excel > Worked example and Logic applied > Worked example.
- D&I lines take it from the CSIDI/CSIDO/CSIII sheet; repair jobs (CSIJW/CSIJO) take it from the workbook repair sheets, stored in new `revenue_lines.cust_code` (migration 064).

**Files.** parser.ts, logic-summary.ts, packages/db/src/revenue-dashboard.ts, app.js, index.html, tests, changelog data.

**Needs you:** pull, restart the API (migration 064), hard-refresh; re-upload the master workbook so repair jobs fill Cust Code.

---

## Modification #176 — Custom roles (New role, rename, delete) with Finance, Sales Coordinator and Receptionist

**Date:** 2026-10-30

**Why.** Roles & permissions only had the four built-in roles. An administrator could not add a role such as Service Coordinator.

**What changed.**

- Roles & permissions has a **New role** button: enter a name and optionally copy the permissions of an existing role (saved permissions), then tick or untick permissions like any other role.
- Roles you create show **Rename** and **Delete** in their column header, with the number of users who hold them. Delete is refused while any user still has the role; the four built-in roles cannot be renamed or deleted, and Administrator stays fixed.
- Users page: the Role drop-down (new login and per-row) lists every role, including custom ones; a login can only be given a role that exists.
- Starter roles added: **Finance** (revenue dashboard, budget vs actual, reports, invoices), **Sales Coordinator** (Sales permissions plus job cards, invoices, D&I jobs read) and **Receptionist** (complaints, appointments, customers, scheduler, job cards). They are ordinary custom roles: edit, rename or delete them.
- Migration 065 replaces the four-role CHECK constraints with a format check and a foreign key (`local_auth_users.role` -> `roles.code`, ON DELETE RESTRICT), adds `roles.is_builtin` and a unique role name. Migration 066 seeds the three starter roles.
- API: `POST /api/role-matrix`, `PATCH /api/role-matrix/{role}`, `DELETE /api/role-matrix/{role}`; each is audited (`roles.created`, `roles.renamed`, `roles.deleted`).

**Files.** packages/db/migrations/065_custom_roles.sql, 066_starter_custom_roles.sql, packages/db/src/roles.ts, apps/api/src/roles/service.ts and routes.ts, apps/api/src/auth/local-auth.ts, route-catalog.ts, openapi.ts, apps/web/src/app.js, index.html, tests/integration/custom-roles.test.ts, changelog data.

**Needs you:** pull, restart the API (migrations 065 and 066 run on start), hard-refresh. Open Roles & permissions to check what the three starter roles can do and adjust the ticks; then assign them in Users. The old Apps Script portal is not changed.

---

## Modification #177 — Roles & permissions: role picker, Administrator and Management always visible

**Date:** 2026-10-30

**Why.** With custom roles the matrix grew a column per role: names wrapped onto several lines and the Rename/Delete buttons sat misaligned under the headers.

**What changed.**

- One toolbar with a **Role to edit** drop-down (built-in and custom roles), a Built-in/Custom tag with the user count, **Rename** and **Delete** (custom roles only) and **+ New role**.
- The matrix shows Administrator and Management as read-only **Reference** columns next to the one role being edited, so you can compare while you tick. Choosing Management edits Management itself.
- Headers no longer wrap; the permission column and module headings stay in view when the table scrolls sideways on a small screen.
- Unsaved ticks are kept when you switch roles; the drop-down marks roles with "(unsaved)", changed ticks are highlighted, and Save/Discard sit in one row above the table.
- Creating a role selects it straight away so you can tick its permissions.

**Files.** apps/web/src/app.js, apps/web/src/index.html, tests/e2e/custom-roles.spec.ts, changelog data.

**Needs you:** pull and hard-refresh (no migration, no API restart).

---

## Modification #178 — Roles & permissions: smaller, tidier buttons and rows

**Date:** 2026-10-30

**Why.** After the role-picker layout the buttons, drop-down, tags and table rows looked oversized.

**What changed.**

- Buttons, drop-down and tags are about a quarter smaller (34 px high, Rename/Delete 28 px), with a small upper-case label over the drop-down.
- Table rows, headers, check boxes and module headings are tighter, so many more permissions fit on screen; the toolbar and Save/Discard bar take less height.

**Files.** apps/web/src/index.html, changelog data.

**Needs you:** pull and hard-refresh (no migration, no API restart).

---

## Modification #179 — Thomson Quote Calculator: step-by-step page, Single unit mode

**Date:** 2026-10-30

**Why.** The Quote Calculator tab was confusing (tab named like the page, five cards in no clear order, client details at the bottom, cost and margin beside the customer price) and a single unit was priced like a whole project (project fee, survey visit, two transport trips).

**What changed.**

- Tabs renamed **New quote** and **Issued quotes**. The page is five numbered steps: 1 Client & site, 2 Items, 3 Services & transport, 4 Review, 5 Save & print. A sticky **Quote total** on the right updates as you go.
- Step 2 shows the rate and a hint for the next volume tier ("Add 47 more units to reach the 50+ tier at 74.00 AED per unit"). Labels are plain language ("Customer pays this % of transport", with a tooltip).
- Step 3 lets you untick a service to leave it out of a quote; editing the rates and technician hours for one quote moved under "Adjust rates...". With every service ticked the numbers are exactly the same as before.
- Step 4 shows the customer view; cost and margin are in a collapsed "Internal view".
- New **Project / Single unit** switch. Single unit uses the base rate, no project fee, survey or training, charges the selected region's round-trip transport (one trip per line, so price changes with the region), adds an optional call-out charge once and raises the total to a minimum charge when needed. Saved quotes are tagged and show as "Single unit" in Issued quotes; the printout title and totals wording follow.
- Thomson Pricing Admin has a **Single-unit quotes** card: Call-out charge and Minimum quote total (both 0 until set). No database change (stored with the Thomson pricing configuration; the sale line carries `quoteMode`).
- Test fix: the permission-copy check in `permissions-flat-rates` now covers built-in roles only (the starter custom roles from #176 were failing it).

**Files.** apps/web/src/app.js, index.html, packages/contracts/src/index.ts, tests/e2e/thomson-quote-calculator.spec.ts, tests/unit/thomson-single-unit.test.ts, tests/integration/permissions-flat-rates.test.ts, changelog data.

**Needs you:** pull, restart the API (contracts changed; no migration), hard-refresh. Then set the call-out charge and minimum in Thomson Pricing Admin > Single-unit quotes.

---

## Modification #180 — Thomson Pricing Admin: Volume tier rates table

**Date:** 2026-10-30

**Why.** The Quote Calculator shows the rate for a line by tier ("87.00 AED per unit (tier 300+)"), but Thomson Pricing Admin only showed the Base rate, so an admin could not see or adjust the tier rates the calculator uses.

**What changed.** New **Volume tier rates** card next to Regions in Thomson Pricing Admin: for each appliance it shows Base (read-only) and the 50+, 150+, 300+ and 500+ rates as editable fields. Editing a Base rate in Appliance Rates re-calculates that appliance's tiers as before; you can then adjust any tier. Saved with the normal Save button; the Quote Calculator uses the stored tier rates. No database change, no API change.

**Files.** apps/web/src/app.js, apps/web/src/index.html, tests/e2e/thomson-admin-tiers.spec.ts.

**Needs you:** pull and hard-refresh.

---

## Modification #181 — Thomson Quote Calculator: live total, transport line, "not added yet" reminder

**Date:** 2026-10-30

**Why.** The total only moved after pressing Add to quote, so choosing a region, appliance or quantity gave no feedback.

**What changed.**

- The **Quote total** now updates as you change region, appliance, quantity, site visits or training sessions, including the item being chosen (a "Preview" badge shows it is not added yet). Adding it removes the badge; nothing is counted twice.
- One-line **Transport** under the total, with the region and amount (or "Not charged to the customer" when the share is 0%).
- If an item sits un-added for 10 seconds, a small notification appears bottom right: "Not added to your quote yet" with the item, region and price, an **Add to quote** button and **Dismiss**. It shows once per selection and closes itself after 15 seconds.
- No database or API change.

**Files.** apps/web/src/app.js, apps/web/src/index.html, tests/e2e/thomson-quote-calculator.spec.ts.

**Needs you:** pull and hard-refresh.

## Modification #182 — Quotations: units, linked charges, 5% VAT per line and in total, one print block per unit

**Date:** 2026-11-02

**Why.** B2B quotations (schools with many villas and apartments) need each unit's own location and complaint, labour chosen per row, and VAT like the old portal. The new portal showed QO-014 as 490.00 while the old portal and the sheet had 514.50.

**What changed.**

- Each quotation has **Units** (item code, description, brand, serial no., warranty, **Location**, complaint, diagnosis) and **charge lines** (Part, Labour, Service, Other) linked to a unit or to the whole quotation. Labour can be one row or on every unit.
- 5% VAT is shown on every line and in the total; the total is always worked out on the server.
- Print gives one block per unit.
- `npm run db:enrich-quotations` upgrades already migrated quotations from the sheet (dry run first; quotations edited in the portal are skipped; audit event keeps the old values).

**Files.** apps/web/src/app.js, index.html, packages/contracts/src/index.ts, packages/db/src/quotations.ts, legacy-import/*, enrich-quotations.ts, migration 067.

**Needs you:** pull, `npm.cmd install`, `npm.cmd run db:migrate`, restart, hard-refresh.

## Modification #183 — Quotations and inspections: Customer type and B2B Branch / School; quotation status

**Date:** 2026-11-02

**Why.** B2B work needs the correct customer captured at the start, and only approved quotations should become service job cards.

**What changed.**

- **Quotations and inspections** get **Customer type** (required) and **Look up B2B Branch / School**. B2C has no branch; for B2B picking a branch fills customer name and project.
- **Quotation status** (Pending, Approved, Rejected) is chosen in a popup when Save quotation is clicked. Inspections have no status.
- Only an **Approved** quotation can be made into a service job card (button and server check); the job card carries the customer type and branch.
- Quotation list now shows Type, Total (AED), Status and Customer approval.
- Unit "Location" field renamed from "Location / address", with the address examples in a tooltip.
- Existing quotations that already have a job card become Approved; the rest start as Pending.

**Files.** apps/web/src/app.js, index.html, packages/contracts/src/index.ts, packages/db/src/quotations.ts, inspections.ts, apps/api/src/quotations, inspections, job-cards, migration 068.

**Needs you:** pull, `npm.cmd run db:migrate`, restart, hard-refresh.

## Modification #184 — Quotations: complaint and diagnosis hidden for B2B

**Date:** 2026-11-02

**Why.** A B2B quote (a school or building) has several units, each with its own complaint, so the single quote-level boxes were confusing. A B2C quote has one unit and still needs them.

**What changed.**

- Choosing Customer type B2B hides the quote-level "Customer complaint" and "Technical diagnosis" boxes; B2C shows them.
- Nothing is deleted: text already saved on a quote stays and still prints. Each unit keeps its own complaint.
- Inspections are unchanged.

**Files.** apps/web/src/app.js, tests/e2e/quotation-units.spec.ts.

**Needs you:** pull, hard-refresh. No database change.

## Modification #185 — Quotations: one service job card per unit, Units and Job cards columns, edit page, job card opens on its own page

**Date:** 2026-11-02

**Why.** A school quotation has many units. Making one job card for the whole quote hid which units were done, and the job-card form opened under the quotation instead of on the job-card page.

**What changed.**

- A quotation with two or more units gets one service job card per unit, until every unit has one. A quotation with one unit or none still gets a single job card. Job cards made before this change count as covering the whole quotation.
- Created quotations list: new **Units** column and **Job cards** column ("1 of 3 created", amber while partial, green when all are created).
- Opening a quotation: the page scrolls to the edit page and focuses its heading. The header shows status, type, branch, units and total as chips. A "Service job cards" box shows progress ("1 of 3 units"), a bar, and for each unit either its job card link or a **Create job card** button.
- **Create job card** now opens the Service job cards page with the form filled for that unit (complaint, item, brand, serial, location). Cancel goes back to the quotation.
- A job card made from a multi-unit quote with no unit named is refused ("choose the unit"); a unit that already has a job card cannot get a second.
- The customer's approval now releases every waiting job card of the quotation, not just one.
- Edit page restyled: separate cards, unit cards with an accent edge, sticky save bar, visible focus rings, reduced-motion support.

**Files.** migration 069, packages/db job-cards and quotations, apps/api job-cards service/routes/route-catalog, warranty-approvals service, apps/web app.js and index.html, tests.

**Needs you:** pull, `npm.cmd run db:migrate`, restart the API, hard-refresh.

## Modification #186 — Quotation edit page: cleaner Remove buttons and Service job cards box

**Date:** 2026-11-02

**Why.** The Remove unit button looked like an unstyled browser button, and the Service job cards list repeated the long item description for every unit.

**What changed.**

- Remove unit and the charge Remove buttons are now outlined red buttons with a hover state and keyboard focus ring.
- Service job cards box: a header with the title and a "1 of 3 created" chip and progress bar; each unit is a row with a number badge (a tick once done), the **item code** and a **brand** chip, the location below, and either a **Create job card** button or a green job card link.
- Each unit in the job-card list now comes with its item code, brand and location from the server.

**Files.** apps/web/src/app.js, index.html, apps/api/src/job-cards/service.ts, tests/e2e/quotation-units.spec.ts.

**Needs you:** pull, restart the API, hard-refresh. No database change.

## Modification #187 — Quotation print: one units table, one charges table, compact

**Date:** 2026-11-02

**Why.** A quotation with several units printed one section per unit (details grid, complaint, diagnosis, charges each), so a 3-unit quote ran to 3 pages, and the customer details repeated the same name three times.

**What changed.**

- Customer details show only filled fields. For B2B, Customer name and Project name are left out when they just repeat the B2B branch / school.
- Units / equipment is one table (item code, description, brand, serial no., warranty), one row per unit. Each unit's location, complaint and diagnosis sit on a small note line under its row.
- Charges are one table for the whole quotation with a Unit column (U1, U2, All). The per-unit "No charges." lines are gone.
- Empty complaint / diagnosis boxes and empty approval fields no longer take space. A 3-unit B2B quote now prints on one page.

**Files.** apps/web/src/app.js.

**Needs you:** pull, hard-refresh. No database change.

## Modification #188 — Quotation date and ERP / ORION status in the list; LPO pending on the Reports Total revenue card

**Date:** 2026-11-02

**Why.** Management could not see when a quotation was raised, nor which quotations are already invoiced in the ERP (ORION) and which are still waiting. Quotations that are not invoiced yet were invisible next to revenue.

**What changed.**

- Created quotations has a **Quotation date** column and an **ERP / ORION** column (green chip = Invoiced, red = Pending invoice or not set). The Project / site column is gone: the project or site shows as a small line under the customer, only when it differs from the customer or branch name.
- The quotation form has a mandatory **ERP / ORION status** dropdown (Pending invoice / Invoiced), red until Invoiced is chosen. It must be set before the Quotation status pop-up appears. The API also refuses to save a quotation without it. Existing quotations start blank and are set by hand.
- Service Revenue Dashboard > Reports: the **Total revenue** card has a coloured **LPO pending** section. It adds up the quotation value (subtotal, excluding VAT) of quotations whose Quotation status is Pending or Approved and whose **ERP / ORION status is Pending invoice**, for the selected Year and Month, by quotation date. Whether a job card exists does not matter. **Invoiced** quotations are left out because they already sit inside that month's revenue. It is not added to revenue; the revenue figure is unchanged.
- New API route `GET /api/revenue-dashboard/lpo-pending` (year, month; needs revenue dashboard read). Quotation list also filters by `erpStatus`.

**Notes.** The Week filter does not apply to LPO pending. Rejected quotations and quotations with a blank ERP status are left out until set.

**Files.** packages/db/migrations/070_quotation_erp_status.sql, packages/contracts/src/index.ts, packages/db/src/quotations.ts, apps/api/src/quotations/service.ts, apps/api/src/revenue-dashboard/{service,routes}.ts, apps/api/src/api/route-catalog.ts, apps/web/src/app.js, index.html, tests.

**Needs you:** pull, `npm.cmd run db:migrate`, restart the API, hard-refresh. Then set the ERP / ORION status on each existing quotation.

## Modification #189 — Click-to-sort on every table; LPO pending shown on Budget vs Actual

**Date:** 2026-11-02

**Why.** Lists could not be re-ordered (for example Created quotations by date), and Budget vs Actual gave no hint that a month had quotations still waiting to be invoiced.

**What changed.**

- Every data table in the portal can be sorted by clicking a column heading (click again to reverse; an arrow shows the direction). Dates (2026-09-29, 29 Sep 2026, 29/09/2026, with or without time), numbers (1,234.50, AED 12, 5%) and text each sort correctly; references like QO-2026-00002 sort naturally; empty cells go last. Tables with input fields or expandable detail rows are left alone.
- Sorting re-orders the rows shown on screen. Lists that load in pages sort the current page only.
- Budget vs Actual chart: each month that has LPO pending shows a light amber dashed segment stacked on top of that month's Actual bar, with the value; the tooltip says how many quotations and "Not invoiced yet. Not included in Actual." It is information only: the Actual bar, the variance and the tables are unchanged.
- New API route `GET /api/revenue-dashboard/lpo-pending-by-month` (same rule as LPO pending on Reports: Pending / Approved quotations with ERP / ORION status Pending invoice, by quotation date).

**Files.** apps/web/src/app.js, index.html, apps/api/src/revenue-dashboard/{service,routes}.ts, apps/api/src/api/route-catalog.ts, packages/db/src/quotations.ts, tests/e2e/sort-and-lpo-chart.spec.ts.

**Needs you:** pull, restart the API, hard-refresh. No database change.

## Modification #190 — Shared Appliance Master; AMC quotes need no unit value

**Date:** 2026-11-05

**Why.** Thomson Pricing Admin listed 12 appliances but the AMC Quote Calculator only 8, because each kept its own list. And the AMC calculator asked for a unit value per appliance, which customers never give: they give only the appliance and the quantity.

**What changed.**

- New **Appliance Master** tab (Pricing Masters). One list of appliances used by both AMC and Thomson. Each row has AMC and Thomson tick boxes, an **AMC reference value** (an internal replacement price) and Active. A saved name is locked, because both calculators find the appliance by name: retire it with Active instead.
- First open: built from what is already saved. All 12 appliances, with the 8 AMC reference values taken from the existing AMC unit prices. The four AMC never listed (Built-in Refrigerator, Combination Oven + Hob, Built-in Cooker Gas/Ceramic, Built-in Microwave Oven) start at 0: enter their values.
- **AMC Quote Calculator:** the appliance drop-down lists every active, AMC-ticked master appliance. The user enters only appliance and quantity; the reference value is used behind the scenes, so the plan prices work exactly as before. An appliance with no reference value shows a "Set value" tag. An "Override reference values (advanced)" tick shows and edits the value for one-off contracts.
- Printed AMC certificate leaves out unit price and equipment value when the value came from the master. Contracts saved with customer-given values still print them.
- **Thomson:** calculations unchanged. A new Thomson appliance added in the master appears in Thomson Pricing Admin **switched off with zero rates**, so nothing is quoted at 0 AED until you set its rates and tick it Active. Retiring an appliance in the master switches it off in Thomson.
- AMC Admin no longer has its own Appliance Catalog (a note points to the master). The old saved list is kept but unused.

**Files.** packages/db/migrations/071_appliance_master.sql, packages/contracts/src/index.ts, packages/db/src/pricing-config-defaults.ts, packages/db/src/amc-contracts.ts, apps/api/src/pricing-config/{service,routes}.ts, apps/web/src/{app.js,index.html}, tests/integration/appliance-master.test.ts, tests/e2e/amc-calculator-master.spec.ts.

**Needs you:** pull, `npm.cmd run db:migrate`, restart the API, hard-refresh. Open Appliance Master, enter the AMC reference value for the four new appliances, Save. Then set rates for any new Thomson appliance.

## Modification #191 — Rename an appliance in the Appliance Master

**Date:** 2026-11-05

**Why.** Saved appliance names were locked in the Appliance Master, so a typo or a better display name could not be fixed.

**What changed.**

- The Appliance name on a saved row can now be edited. On Save, the matching Thomson Pricing Admin row is renamed too and keeps its rates, tiers and installation time. If Thomson already has a row under the new name, that row is left alone.
- A saved appliance still cannot be deleted: untick Active to retire it.
- Past AMC contracts, Thomson quotes and saved appliance lines keep the name they were issued with. Two appliances cannot share a name.

**Files.** packages/contracts/src/index.ts, apps/api/src/pricing-config/service.ts, apps/web/src/app.js, tests/integration/appliance-master.test.ts.

**Needs you:** pull, restart the API, hard-refresh. No database change.

## Modification #192 — Appliance Master moved to Admin > Masters

**Date:** 2026-11-05

**Why.** The Appliance Master is a master list like Stock master and Customers, so it belongs under Admin > Masters rather than Pricing Masters.

**What changed.**

- Admin > Masters now has a third tab, **Appliances**, after Stock master and Customers. It is the same Appliance Master (AMC and Thomson ticks, AMC reference value, Active, rename of saved names).
- The Appliance Master tab is removed from Pricing Masters.
- The Masters page and its sidebar entry now also show for anyone with the pricing configuration permission, so the Appliances tab appears for those users (they see only the tabs they are allowed to use).

**Files.** apps/web/src/{app.js,index.html}, tests/e2e/appliance-master-rename.spec.ts.

**Needs you:** pull, restart the API, hard-refresh. No database change.

## Modification #194 — Admin can reopen, re-price and re-save an issued AMC quote, with full history

**Date:** 2026-11-05

**Why.** When management asks for a lower price, the admin changes the AMC rates in the Admin section. The quotes already issued kept their old numbers. Admin needed to pull an issued quote back, have it show the new prices, save it again, and still be able to see what was saved before.

**What changed.**

- New permission **amc_contract.revise**, given to the Admin role only (other roles can be given it from Roles).
- **AMC Issued** tab: admin sees **Edit** (Quote and Lost records) and **History** (all records) beside each quote. Sold records have no Edit; reopen them to Quote first so the sold value used by revenue is never changed silently.
- **Edit** opens the quote in the Quote Calculator with the client and site details and the appliances filled in. Lines that use the internal reference value are re-priced from the current Appliance Master, and the three plan prices are recalculated from the current Admin rates. A banner shows the previous prices for comparison and a "Reason for this change" field is offered.
- **Save revision** keeps the same AMC reference (revision counter Rev 2, Rev 3…). The version being replaced is stored, with who saved it and when, in a new history table. The list shows a "Rev n" tag on edited quotes.
- **History** lists every earlier version with date, saved-by, reason, appliance count and the three plan prices, and each version can be printed (the certificate is marked "Rev n — superseded").
- Every revision writes an audit event with the plan prices before and after.
- API: `PUT /api/amc-contracts/{id}` (revise; 409 when Sold) and `GET /api/amc-contracts/{id}/revisions`, both needing amc_contract.revise.

**Database.** Migration 072 (new table amc_contract_revisions, columns revision and revision_note on amc_contracts, the permission and its Admin grant).

**Files.** packages/db/migrations/072_amc_contract_revisions.sql, packages/db/src/amc-contracts.ts, packages/contracts/src/index.ts, apps/api/src/amc-contracts/*, apps/api/src/api/{route-catalog,openapi}.ts, apps/web/src/app.js, tests/integration/amc-revise.test.ts, tests/e2e/amc-revise.spec.ts.

**Needs you:** merge, `git pull`, `npm.cmd run db:migrate`, restart the API, hard-refresh. Log out and in once so the new permission reaches your session.

## Modification #193 — AMC Quote Calculator plan table: column headers no longer overlap

**Date:** 2026-11-05

**Why.** In the AMC Quote Calculator's Plan Pricing table, long column labels (Transport cost, Parts reserve, Price excl./incl. VAT) ran into each other because the table used fixed equal-width columns.

**What changed.** The table now sizes columns automatically, wraps header labels onto two lines, right-aligns the numeric columns and uses even spacing. It scrolls sideways only on narrow screens. Display only; no pricing logic changed.

**Files.** apps/web/src/{app.js,index.html}.

**Needs you:** pull and hard-refresh. No API restart or database change.

## Modification #195 — AMC Quote Calculator: Refresh rates without clearing the appliances

**Date:** 2026-11-05

**Why.** The calculator reads the Admin AMC rates and the Appliance Master only when the page is opened. With the calculator open in one browser tab and the Admin rates being changed and saved in another, the calculator kept the old rates, and the only way to pick up the new ones was to reload the page and enter the appliances again.

**What changed.**

- A **Refresh rates** button at the top of the Quote Calculator reloads the Admin AMC rates and the Appliance Master and re-prices the appliances already entered. Quantities, client details and the appliance list stay as they are. Lines that use the internal reference value take the latest reference value; a value typed by hand through the advanced override stays as typed.
- A note beside the button says when the rates were loaded, and whether they were updated or were already up to date.
- When the user switches back to the calculator's browser tab, the rates are also checked quietly (at most every 5 seconds) and updated if they changed.
- The "+ Add appliance" list is refreshed too, so a newly added or switched-off appliance shows up.
- Display only; pricing formulas are unchanged and nothing is saved.

**Files.** apps/web/src/app.js, tests/e2e/amc-calculator-master.spec.ts.

**Needs you:** pull and hard-refresh. No API restart or database change.

## Modification #196 — Refresh rates on the VAS and Thomson calculators, the Rate Card page and the rate-card charges

**Date:** 2026-11-05

**Why.** Admin pricing can change at any time. Each page read its rates once, when it was opened, so a page left open in another browser tab kept showing the old rates. After #195 fixed this for the AMC calculator, the rest of the portal was checked for the same problem.

**What was checked and what changed.**

- **VAS Quote Calculator** and **Thomson Quote Calculator**: each now has the same **Refresh rates** button and "rates loaded at" note as AMC, plus a quiet check when the browser tab is shown again. The VAS price and plan stay as entered. On Thomson the lines and client details stay and are re-priced; the Region/Appliance lists are refreshed; a line whose appliance was switched off in Admin is removed with a note; an Additional Services amount the user changed for this quote stays, while one still equal to the old admin default follows the new default.
- **Rate Card page** (read-only): shows when it was loaded, has a **Refresh rates** button, and reloads quietly when the tab is shown again.
- **MDA service charge and OOW inspection charge** used on job cards: these were read once for the whole session; they are now re-read after a minute.
- **Delivery + Installation jobs**: already priced by the server on every change, so nothing needed.
- Admin pages show saved values and are unchanged.

Display only; no pricing formulas, API or database changes.

**Files.** apps/web/src/app.js, tests/e2e/calc-refresh-rates.spec.ts.

**Needs you:** pull and hard-refresh. No API restart or database change.

## Modification #197 — New AMC pricing: AMC Admin Rates (New) and AMC Quote Calculator (New) (side by side with the originals)

**Date:** 2026-11-05

**Why.** The original AMC calculator prices a quote as the higher of cost-plus and a percentage of equipment value. The percentage won on every plan, so Basic RM was priced about 8 times its cost, visits were tied to the price percentage, there was no volume discount and no appliance age. A new, per-appliance model was agreed. The original Admin page and Calculator are **untouched** so the two can be compared; they are dropped only when the user says so.

**What changed.**

- **AMC Admin Rates (New)** (Quote Calculators > Admin): every setting is editable with a tooltip — visit and labour cost, breakdown calls, call-out terms (normal labour AED 125, Basic RM discount 30 %, AED 80 handling charge when not repairable), overhead and profit, per-plan settings (Basic retainer AED 15 per appliance; Standard 1 planned visit; Premium 2 planned visits and a parts reserve), a separate cap % of equipment value for each plan (4 / 8 / 20 %), appliance age bands (Year 4 to 7+ risk factors), the volume ladder (1-25 none, 26-100 5 %, 101-300 10 %, 301-1000 15 %, 1000+ 20 %), the usual price range, and optional fixed rates per appliance (0 = use the calculated rate). A read-only table shows the calculated yearly rate per appliance for each plan, updating as you type. Save, Revert to default, History and Restore work like the other Admin pages.
- **AMC Quote Calculator (New)**: pick appliances (from Appliance Master) and quantities, pick the age band. Each plan shows planned visits, price before discount, volume discount, cap, price excl./incl. VAT, price per appliance and % of value. The cap wins; when it prices a plan below cost a red **Below minimum margin** warning shows the shortfall in AED; amber warnings show below the target margin or outside the usual range. Call-out terms are shown. A **Compare** table prices the same appliances with the original formulas. **Refresh rates** works as on the other calculators.
- The "Rate overrides per appliance" table spans the full width with short column headings (Appliance, Basic RM, Standard, Premium), so the headings no longer overlap.
- Saving, issuing and printing v2 quotes come in the next change; this one does not save quotes.
- Database: migration 073 adds the `amc_pricing_v2` configuration domain and a `pricing_model` column on `amc_contracts` (default `v1`, for the next change).

**Files.** packages/contracts/src/index.ts, packages/db/src/pricing-config-defaults.ts, packages/db/migrations/073_amc_pricing_v2.sql, apps/api/src/pricing-config/routes.ts, apps/web/src/amc-v2-core.js, apps/web/src/app.js, apps/web/src/index.html, tests/unit/amc-v2-core.test.ts, tests/integration/amc-pricing-v2.test.ts, tests/e2e/amc-calculator-v2.spec.ts.

**Needs you:** pull, `npm.cmd run db:migrate`, restart the API, hard-refresh.

## Modification #198 — AMC Quote Calculator (New): save, issue, AMC Issued (New) and print

**Date:** 2026-11-05

**Why.** #197 added the new AMC pricing screens but they could not save a quote. This completes the new calculator so a quote can be issued, found again, marked Sold or Lost and printed. The original calculator and its AMC Issued list are unchanged.

**What changed.**

- **Save / issue:** AMC Quote Calculator (New) has an "Issue an AMC Contract — Customer Certificate" section like the original (client, attention to, site, commencement date, contract ref.). It saves all 3 plans with the rate per appliance, the volume discount, the call-out wording and the appliance age. Same reference numbers (AC-YYYY-NNNNN).
- **AMC Issued (New):** a second tab on the new calculator listing only new-calculator quotes, with the same Print, Sold / Lost / Reopen and, for admins, Edit and History (with a reason for each change) as the original. Editing reopens the quote with the current Admin rates and the same appliance age. The original calculator's AMC Issued tab now lists only original quotes. Sold quotes from either calculator count as AMC revenue as before.
- **Print:** the certificate for a new-calculator quote adds a "Contract pricing (per year)" table (rate per appliance, quantity, total, volume discount) and "Call-out and repair terms" for the chosen plan. Cost, margin and the cap are never printed.
- **Standard PMC covers minor parts:** the Standard parts reserve default is now 2.5 % of appliance value (it was 0), matching the Standard scope (filters, belts, seals). The call-out wording says major spare parts are extra on Standard, parts extra on Basic RM and all mechanical parts except the compressor are included on Premium. Existing saved Admin values are not changed; set "Standard: parts reserve" in AMC Admin Rates (New) to 2.5 to match.
- The rate overrides table headings no longer overlap (full-width card, shorter headings).
- Database/API: `pricing_model` ('v1' original, 'v2' new) is stored on each AMC contract and filterable on the list; revising a quote keeps its model. Planned visits are stored per appliance per year (1 or 2) rather than the contract total.
- The amber "below target margin" warning is unchanged and still shows whenever a volume discount reduces the price below the target margin.

**Files.** packages/contracts/src/index.ts, packages/db/src/amc-contracts.ts, packages/db/src/pricing-config-defaults.ts, apps/api/src/amc-contracts/service.ts, apps/api/src/api/route-catalog.ts, apps/api/src/api/openapi.ts, apps/web/src/amc-v2-core.js, apps/web/src/app.js, tests/unit/amc-v2-core.test.ts, tests/integration/amc-v2-contracts.test.ts, tests/e2e/amc-v2-issue.spec.ts.

**Needs you:** pull, restart the API, hard-refresh. No new database migration (073 from the last change already added the column). Then in AMC Admin Rates (New) set "Standard: parts reserve" to 2.5 and Save.

## Modification #199 — AMC Admin Rates (New): every Appliance Master appliance listed, reference values typed and saved there

**Date:** 2026-11-06

**Why.** The read-only "calculated yearly rate per appliance" table on AMC Admin Rates (New) only showed AMC-enabled appliances and the reference values could only be changed in Admin > Masters. The person setting prices wanted one list of all appliances to enter the reference value and see the rates calculate.

**What changed.**

- The table is now "Appliance reference values & calculated yearly rate per appliance". It lists **every active appliance** from Appliance Master (names still come from there; none is stored on this page). Each row has an **AMC** tick, an editable **Reference value (AED)**, and the calculated Basic RM, Standard PMC and Premium PMC yearly rates, which recalculate as you type (before the volume discount and the cap). Appliances not ticked for AMC show a dash.
- A **Save reference values** button writes the ticks and values back to Appliance Master (separate from this page's Save, which saves the pricing settings). The AMC calculators pick them up on the next Refresh rates.
- Fixed per-appliance rates are still entered in "Rate overrides per appliance (optional)"; 0 keeps the calculated rate.

**Files.** apps/web/src/app.js, tests/e2e/amc-calculator-v2.spec.ts. No API or database change.

**Needs you:** pull, hard-refresh.

## Modification #200 — AMC Admin Rates (New): reference values kept in the AMC pricing master, not Appliance Master

**Date:** 2026-11-06

**Why.** Appliance Master is the master for appliances, not for rates. The reference values typed on AMC Admin Rates (New) should not be written into it.

**What changed.**

- The list of appliances on AMC Admin Rates (New) still comes from Appliance Master (new appliances appear automatically; the AMC Yes/No column shows its flag). The **reference value** typed beside each appliance is now saved **with the AMC pricing master** by this page's normal Save (so Revert to default, History and Restore cover it). The separate "Save reference values" button is gone and Appliance Master is no longer written from this page.
- AMC Quote Calculator (New) reads the reference value from the AMC pricing master. An appliance not valued there yet starts from its Appliance Master value, so nothing appears empty.
- Renaming an appliance in Appliance Master carries its saved reference value across (matched by name).
- The "Rate overrides per appliance" table is removed from the page (it was a duplicate way of setting prices). The original AMC calculator keeps using the Appliance Master values until it is dropped.
- Saved AMC pricing configurations without reference values still load (the list starts empty).

**Files.** packages/contracts/src/index.ts, packages/db/src/pricing-config-defaults.ts, apps/api/src/pricing-config/service.ts, apps/web/src/app.js, tests/e2e/amc-calculator-v2.spec.ts, tests/integration/amc-pricing-v2.test.ts. No database migration.

**Needs you:** pull, restart the API, hard-refresh. Enter the reference values again on AMC Admin Rates (New) if you want them different from Appliance Master, then Save.

## Modification #201 — AMC Admin Rates (New): live planned-visit cost, plain-language tooltips and a temporary "How it works" tab

**Date:** 2026-11-06

**Why.** Management could not follow how the Standard and Premium rates are built (where the 31.73 per planned visit comes from, what the caps and reserves do). The page needed to show the working and every tooltip needed plain wording.

**What changed.**

- **Visit & labour cost** now ends with a green box, "Planned visit cost per appliance". It shows the whole visit (labour + transport), the number of appliances it is shared by, and the result for Standard and Premium. It recalculates on every edit, saved or not.
- **Every tooltip** on AMC Admin Rates (New) was rewritten in plain words with a worked example, including card headings, table column headings, the About text, and which settings only change the printed quote wording (labour charge, Basic discount, handling charge) and which change the price.
- New temporary tab **How it works (temporary)** next to **Rates**: step 1 cost of a planned visit, step 2 cost and price of one appliance (Standard and Premium, with Basic explained), step 3 a whole quote (volume discount, cap, break-even, red/amber result), and a "which setting to change" table. It uses the values currently on screen; the example appliance value, age and quantity can be changed in the tab. The tab can be removed later without touching anything else.
- Engine helpers `visitBreakdown` and `exampleRate` added to `amc-v2-core.js` (display only; prices are unchanged).

**Files.** apps/web/src/amc-v2-core.js, apps/web/src/app.js, apps/web/src/index.html, tests/unit/amc-v2-core.test.ts, tests/e2e/amc-calculator-v2.spec.ts. No API or database change.

**Needs you:** pull, hard-refresh (no restart or migration).

## Modification #202 — AMC Quote Calculator (New): print a Quotation first, Certificate only after Sold

**Date:** 2026-11-06

**Why.** The only print option produced the signed "Annual Maintenance Contract" (approved plan, signatures) even while the quote was still a Quote. A customer should first receive a quotation and only get the contract certificate once the quote is approved.

**What changed (new-calculator quotes only; the original calculator and its Print are unchanged).**

- **Print quotation** (AMC Issued (New) list for every quote, and right after Save in the calculator): one customer document with all 3 plans side by side: rate per appliance for each plan, price before discount, volume discount, any price adjustment, value excl. VAT, VAT and value incl. VAT, then each plan's inclusions, exclusions and call-out terms, payment terms and a client acceptance box (tick the plan, sign). Nothing internal (cost, margin, cap) is printed.
- **Print certificate** appears in the list only once the quote is marked **Sold**, and prints the approved plan as before.
- The "Plan to print" dropdown after saving is no longer shown for new-calculator quotes (the quotation shows every plan). The plan dropdown in the list is still used to choose the approved plan when marking Sold.
- Admin History (earlier versions) prints the quotation of that version for new-calculator quotes.
- **Choose which plans appear:** tick boxes (all ticked to start with) next to Print quotation, in the list and right after Save. For example, tick only Basic RM and Standard and the quotation shows just those two (rates, prices, inclusions, call-out terms and the acceptance box). At least one plan must stay ticked.
- No validity period was added to the quotation (none was specified).

**Files.** apps/web/src/app.js, tests/e2e/amc-v2-issue.spec.ts. No API or database change.

**Needs you:** pull, hard-refresh.

## Modification #203 — AMC Issued lists: professional layout with grouped actions

**Date:** 2026-11-06

**Why.** The AMC Issued list had a long, cramped actions column (plan tick boxes, Print, Edit, History, date, Sold, Lost all stacked in one cell) and a clipped plan dropdown.

**What changed (both AMC Issued lists; display only).**

- Each quote is a two-line entry. Top line: bold reference with its date underneath, client, appliances, status chip, plan, price right-aligned. Second line: a toolbar with the actions grouped as **Quotation** (plan pills, Print quotation, Print certificate), **Manage** (Edit, History) and **Outcome** (sold date, Sold, Lost).
- Smaller buttons, pill-style plan toggles that fill when ticked, wider plan dropdown, keyboard focus outline, dark-mode colours.

**Files.** apps/web/src/app.js, apps/web/src/index.html. No API or database change.

**Needs you:** pull, hard-refresh.

## Modification #204 — New UAE Dirham symbol across the portal; cleaner AMC quotation

**Date:** 2026-11-06

**Why.** Management asked for the new UAE Dirham symbol instead of "AED" wherever a rate or amount is shown, and for the printed AMC quotation to look like a standard AMC quote (no discount rows, amounts with thousand separators).

**What changed.**

- Every on-screen label, amount, tooltip, chart and printed document now uses the new Dirham symbol (U+20C3) before the amount, e.g. "Unit price (₃)". The symbol is new and most fonts do not have it yet, so a tiny (1 KB) Dirham font is embedded in the portal and in every print window, and listed first in the font stacks (page, charts, print).
- **AMC quotation:** removed "Price before discount", "Volume discount" and "Contract price adjustment". Each plan now shows one rate per appliance (after any discount) and the excl. VAT, VAT and incl. VAT totals. Amounts print with thousand separators (12,636.80). The same separators are used on the AMC contract certificate.
- Intentionally still "AED" (text only, no font possible): the ROI management email, CSV/Excel export headers and the Currency Code field, the ROI plain-text summary, amount-in-words, and API-side outputs.

**Files.** apps/web/src/app.js, apps/web/src/index.html, apps/web/src/amc-v2-core.js, apps/web/src/approve.js and affected tests. No API or database change.

**Needs you:** pull, hard-refresh.

## Modification #205 — AMC quotation: discount rows back, no per-unit rates

**Date:** 2026-11-06

**Why.** Management wants the customer to see the discount given, and does not want per-appliance rates itemised on the quotation.

**What changed (printed AMC quotation only).**

- **Yearly price by plan** shows **Price before discount**, **Volume discount** (% and amount) and **Contract price adjustment** again, followed by excl. VAT, VAT and incl. VAT.
- The Basic RM / Standard PMC / Premium PMC rate columns are removed from the appliance schedule, which now lists appliance type and quantity only. A professional "*" note under it says the annual charge is calculated per appliance and depends on appliance type, age and the selected plan, with a unit-wise breakdown available on request.

**Files.** apps/web/src/app.js, tests/e2e/amc-v2-issue.spec.ts. No API or database change.

**Needs you:** pull, hard-refresh.

## Modification #206 — Inspections: Technician picked from the Technicians master

**Date:** 2026-11-06

**Why.** The Technician on an inspection was free text, so names were typed inconsistently.

**What changed.**

- On **New inspection** and the inspection **edit** form, Technician is now a dropdown of the active technicians from the Technicians master (tooltip explains where to manage them). It still saves the technician's name, so printouts, lists and exports are unchanged.
- An older inspection whose technician is no longer in the master (or was typed by hand) keeps that name selectable, so nothing is lost on edit.
- A user without the technicians.read permission sees the field disabled (showing any saved name) instead of a free-text box.
- Only inspections changed; job card, quotation and other forms are untouched.

**Files.** apps/web/src/app.js, tests/e2e/inspection-technician-master.spec.ts. No API or database change.

**Needs you:** pull, hard-refresh.

## Modification #207 — AMC quotation: "Special contract discount" so the price rows add up

**Date:** 2026-11-06

**Why.** Management questioned the "Contract price adjustment" row: price before discount minus the volume discount did not equal the contract value, and the gap was unexplained.

**What changed (printed AMC quotation only).** When the final price is below the discounted price (the plan's maximum price applied), that gap is now labelled **Special contract discount** and printed as a negative amount, so Price before discount - Volume discount - Special contract discount = Contract value excl. VAT. A price increase, if ever needed, is still labelled Contract price adjustment. The gap is worked from the printed 2-decimal amounts, so the rows add up to the cent.

**Files.** apps/web/src/app.js, tests/e2e/amc-v2-issue.spec.ts. No API or database change.

**Needs you:** pull, hard-refresh.

## Modification #208 — Standard PMC: shared call-out allowance printed on the quote

**Date:** 2026-11-06

**Why.** Standard includes repair labour, but the price only allows for the expected number of call-outs. Without a limit, a few heavy-use sites could use far more than was priced and the contract would lose money.

**What changed.**

- **Standard allowance:** repair labour and minor parts are included for a shared pool of call-outs for the whole contract, equal to appliances x Breakdown calls per appliance per year, rounded up (for example 1,595 x 0.12 = 192). The number is printed on the Standard quotation and certificate for the quoted quantity. Call-outs beyond it are charged at the normal labour charge.
- **New admin setting:** "Standard: discount on call-outs beyond the included number" in AMC Admin Rates (New), default 0%.
- Tooltips, the card note, the "How it works" tab and the calculator note explain the allowance. The plan prices do not change.
- Quotes saved earlier keep the wording they were saved with.

**Files.** apps/web/src/amc-v2-core.js, apps/web/src/app.js, packages/contracts/src/index.ts, packages/db/src/pricing-config-defaults.ts, tests/unit/amc-v2-core.test.ts, tests/e2e/amc-v2-issue.spec.ts. No database migration (the new setting is optional in the saved settings).

**Needs you:** pull, restart the API, hard-refresh. Consider raising the normal labour charge so call-outs above the allowance earn money.

## Modification #209 — AMC quotation and certificate: included / not included, 75% + 25% payment, general terms, certificate button

**Date:** 2026-11-06

**Why.** Feedback on the printed AMC quotation: make what is covered easier to read, change the payment terms, add the general terms, and make the certificate button easy to find.

**What changed (new AMC calculator documents only; the original calculator is untouched).**

- **Included / Not included:** under each plan on the quotation these now sit side by side in a two-column box with a green "Included" and a red "Not included / separately quoted" heading. Each item is its own bullet (green dot for included, red dot for not included); phrases that belong together, such as "damage caused by misuse, power events, water, fire...", stay on one bullet, and "subject to..." conditions are shown in italics.
- **Payment terms (quotation and certificate):** 75% payable in advance on acceptance and before service commencement; the remaining 25% within 30 days of the commencement date. The 30-day timing is an assumption to confirm. The original calculator keeps its 100% advance wording.
- **General Terms and Conditions:** the same list the original certificate uses is now also printed on the quotation (the new-calculator certificate already had it).
- **Print certificate:** in AMC Issued (New) the button was hidden until a quote was Sold. It is now always visible: greyed out with "Available after Sold" until the customer approves (choose the approved plan, then click Sold), then active.
- The certificate's "Contract price adjustment" row, when it is a reduction, reads "Special contract discount" like the quotation.

**Files.** apps/web/src/app.js, tests/e2e/amc-v2-issue.spec.ts. No API or database change.

**Needs you:** pull, hard-refresh. Confirm the 25% timing (30 days from commencement).

## Modification #210 — AMC quotation: compact bullet lists and 1-month validity

**Date:** 2026-11-06

**Why.** The Included / Not included bullet lists took too much space, and the quotation had no validity period.

**What changed (printed AMC quotation, new calculator).**

- The Included / Not included lists are smaller (10.5 pt text, tighter spacing, smaller dots), so each plan's scope takes roughly half the height.
- **Quotation validity: 1 month.** Shown in the Quotation details ("1 month, valid until <date>", counted from the date that revision was saved) and as a short Quotation validity section before Client acceptance.

**Files.** apps/web/src/app.js, tests/e2e/amc-v2-issue.spec.ts. No API or database change.

**Needs you:** pull, hard-refresh.

## Modification #211 — AMC quotation: closing block never spills to a third page alone

**Date:** 2026-11-06

**Why.** On some quotations only the final disclaimer line ("This quotation is issued by Jacky's Distribution LLC ...") landed alone on page 3.

**What changed (printed AMC quotation, new calculator).**

- Client acceptance, the plan tick boxes, the signature boxes and the disclaimer are now one block that is never split across pages; if it does not fit, the whole block moves together instead of leaving one line behind.
- Slightly tighter spacing in General Terms and the disclaimer (9 pt) so typical quotations stay on two pages.

**Files.** apps/web/src/app.js. No API or database change.

**Needs you:** pull, hard-refresh, reprint the quote.

## Modification #212 — AMC quotation (new calculator): management layout and wording changes

**Date:** 2026-11-06

**Why.** Management reviewed the printed quotation and asked for a fixed three-page layout, a new header and wording changes. The layout was approved on sample PDFs before it was built.

**What changed (printed quotation, new AMC calculator).**

- **Header:** larger logo, "Jacky's Service Center" under it, "AMC Quotation" centred (smaller, bolder) and "Contract Ref: ..." on the same line. The printed date and time are removed.
- **Three fixed pages:** page 1 = quotation details, appliance schedule, Yearly price by plan and a new Plans at a glance table; page 2 = Basic RM and Standard PMC in full (each plan section is never split); page 3 = General Terms, Payment terms, Quotation validity, Client acceptance and signatures.
- **Yearly price table** gains "Price per appliance per year (excl. VAT)" and "Equivalent per month (incl. VAT)". **Plans at a glance** shows planned visits, call-out labour, spare parts and the handling charge, read from the call-out text saved with each plan so it always matches page 2.
- **Wording** (also applied when reprinting quotes saved earlier): Parts Replacement, Compressor or sealed-system Jobs, Refrigerant/gas recharge or leak repairs, Cosmetic damage Correction, General Consumables, Erratic power fluctuations, Tightening and calibration wherever applicable, Labor cost for the listed RM services. Call-out terms: "will be extra", "handling charge will be applicable if the appliance is not repairable", "Call-outs beyond this will be chargeable at ...", "Major spare parts will be charged additionally, in accordance with the quote approved prior to the commencement of work". General Terms: "logged in through", "weekends, public holidays", "labor-only AMC, unless covered", "Wherever required". Client acceptance: "kindly sign and return".
- **Boxes and alignment:** Payment terms, Quotation validity, Client acceptance and General Terms are in boxes like the call-out box, with right-justified text; body text is one size on all pages; a little space between the Included / Not included table and the call-out box.
- **New option in the calculator:** "Round included call-outs - Round up to the next 10" (per quote). Prints the Standard included call-outs rounded up (192 becomes 200) on that quote only; the price does not change.

**Files.** apps/web/src/app.js, apps/web/src/amc-v2-core.js, tests/unit/amc-v2-core.test.ts, tests/e2e/amc-v2-issue.spec.ts. No API or database change. The original calculator's printouts are unchanged.

**Needs you:** pull, hard-refresh, reprint a quote. Tick "Round up to the next 10" only on quotes where management wants it. A quote with all three plans puts Premium PMC on its own page and the terms start on page 4.

## Modification #213 — AMC quotation: "Equivalent per month" row removed

**Date:** 2026-11-06

**Why.** Management did not want the monthly equivalent shown.

**What changed.** The "Equivalent per month (incl. VAT)" row is removed from Yearly price by plan on the new-calculator quotation. The "Price per appliance per year (excl. VAT)" row stays.

**Files.** apps/web/src/app.js, tests/e2e/amc-v2-issue.spec.ts. No API or database change.

**Needs you:** pull, hard-refresh, reprint the quote.

## Modification #214 — LPO pending carries forward to the current month

**Date:** 2026-11-09

**Why.** LPO pending was counted in the month the quotation was created, so a quotation still waiting to be invoiced dropped out of sight in later months. Management wants to keep seeing what is pending.

**What changed.**

- **Carry-forward:** a Pending / Approved quotation whose ERP / ORION status is Pending invoice now shows in every month from its quotation month until it is marked Invoiced. The current month shows everything still open, split into "raised this month" and "carried forward" with the oldest age in days.
- **Past months:** show the position at that month-end, using a new Invoiced date (`invoiced_at`) that is stamped automatically (Dubai date) when the status becomes Invoiced and cleared if it is set back. Quotations already Invoiced before this change have no date and stay out, so history does not move.
- **Screens:** the Total revenue card and the Budget vs Actual chart tooltip show the carried-forward split. It is information only and is never added to revenue.

**Files.** packages/db/migrations/074_quotation_invoiced_at.sql, packages/db/src/quotations.ts, apps/web/src/app.js, tests/integration/quotation-lpo-pending.test.ts, tests/e2e/lpo-pending-report.spec.ts.

**Needs you:** pull, `npm.cmd run db:migrate`, restart the API, hard-refresh.

## Modification #215 — ERP / ORION invoice number, Invoice check, and a total under the quotations list

**Date:** 2026-11-09

**Why.** An Invoiced status was only a manual choice, so a quotation could be marked Invoiced with no invoice in ERP and nobody would notice. Management also wanted the quotations list to show a total.

**What changed.**

- **Invoice number:** when the ERP / ORION status is Invoiced the quotation now needs the ERP / ORION invoice number (shown only for Invoiced, with a tooltip). It is cleared if the status goes back to Pending invoice. Quotations already Invoiced before this change can still be edited without one.
- **Invoice check (Reports, new pill):** each Invoiced quotation's invoice number is matched against the invoice numbers (Inv/Del no.) in the active master workbook. Not found within 7 days of being marked Invoiced is flagged red; within 7 days it shows as waiting; an amount that differs from the quotation subtotal (excl. VAT) by more than 1 is flagged. Older Invoiced quotations with no number are counted as not checked. The 7 days is the `invoice_check_grace_days` setting.
- **Quotations list total:** under the Created quotations table, a selector (All quotations / Invoiced / Pending invoice) filters the list and shows the total of every matching quotation (incl. and excl. VAT, and the count), not just the 50 on screen. No styling changed.

**Files.** packages/db/migrations/075_quotation_erp_invoice_no.sql, packages/db/src/quotations.ts, packages/contracts/src/index.ts, apps/api/src/quotations/_, apps/api/src/revenue-dashboard/_, apps/api/src/api/route-catalog.ts, apps/web/src/app.js, apps/web/src/index.html, tests (quotation-invoice-check, quotation-lpo-pending, quotation-units, lpo-pending-report).

**Needs you:** pull, `npm.cmd run db:migrate`, restart the API, hard-refresh. Upload the master workbook as usual; the Invoice check reads the active upload.

## Modification #216 — Dirham sign in the ROI and email previews, Invoice check help, styled quotations total bar

**Date:** 2026-11-09

**Why.** The email previews still showed "AED"; the new quotations total bar needed to match the page; management needed a plain-language explanation of the Invoice check.

**What changed.**

- **Previews:** the Send ROI email preview and the Reports "Formatted email" preview show amounts with the Dirham sign. The email that is copied, downloaded or sent still says "AED", because the recipient's mail app may not have a font with the new sign.
- **Quotations total bar:** the ERP / ORION selector and the total under the Created quotations table are now a bordered bar in the page's own colours: the selector on the left, and Total incl. VAT (large), Excl. VAT and Quotations on the right. It stacks on a phone and is hidden on the New quotation tab.
- **Invoice check help:** hovering the Invoice check pill, or the About this view tip, explains the check in plain words.

**Files.** apps/web/src/index.html, apps/web/src/app.js, apps/web/src/tasks.js, tests/e2e/quotation-units.spec.ts, tests/e2e/lpo-pending-report.spec.ts. No API or database change.

**Needs you:** pull, hard-refresh.

## Modification #217 — Send ROI: LPO pending block under the Management Summary

**Date:** 2026-11-09

**Why.** Management should see which quotations are still waiting to be invoiced, how long they have waited, and which month they came from, in the weekly ROI itself.

**What changed.** The ROI Management Summary now ends with "Quotations awaiting invoice (LPO pending)" for the month the ROI week falls in:

- **Tiles:** waiting to be invoiced (AED, excl. VAT), number of quotations, and the amount carried forward from earlier months.
- **By the month the quotation was created:** quotations, approved, pending, oldest age (red over 30 days) and value, with a total.
- **Quotations to follow up:** the oldest 8 (reference, customer, created date, status, age, value), then "+ n more".
- **Invoice check:** quotations marked Invoiced that are not in the master workbook after 7 days (red) or "all found" (green).
- Same figures in the plain-text version. Left out when nothing is pending. The preview shows the Dirham sign; the email text keeps AED.

**Files.** packages/db/src/quotations.ts, apps/api/src/revenue-dashboard/*, apps/api/src/api/route-catalog.ts (new GET /api/revenue-dashboard/lpo-pending-detail), apps/web/src/roi-core.js, apps/web/src/app.js, tests (roi-core unit, quotation-lpo-pending integration, roi-lpo-section e2e). No database change.

**Needs you:** pull, restart the API, hard-refresh, open Send ROI.

## Modification #218 — Thomson Quote Calculator: Project timeline, phases and Smart advice

**Date:** 2026-11-09

**Why.** A Thomson project quote showed a price but not how long the work would take, so crew size, phasing and customer site readiness were not visible in the quote.

**What changed.**

- **New tab beside Services & transport (step 3): Project timeline.** A live projection of working days from the items added, using Technicians deployed and Working hours per day (Deployment Economics), each appliance's Avg install minutes and the region. Installation days are rounded up once for the whole project; site-survey and training visits are added as separate days. The tab label shows the live day count.
- **Continuous or phase to phase.** Continuous means the crew is on site every working day. Phase to phase splits the items into phases (name, quantity per item, wait before the phase). Each phase is rounded up on its own, so phasing can add site trips and transport cost; the quote re-prices transport by phase. The wait defaults to the admin figure and can be overridden per phase when the customer has confirmed readiness. A planned start date gives an estimated completion date (Saturday and Sunday are not worked).
- **Crew for this quote.** Technicians and overtime hours per day can be changed for the quote only; overtime is costed at the admin multiplier.
- **Smart advice.** When the working days go above the admin threshold, a card shows options (more technicians, overtime, doing the work continuously) with the days saved and the effect on margin worked out from the admin rates. An option that would take the margin below the admin guard is marked "Below guard". Apply sets it on the quote. Within the threshold it shows "On track".
- **Thomson Pricing Admin: new card "Project timeline & Smart advice".** High-duration threshold (default 10 working days), default readiness gap between phases (3), maximum technicians (6), overtime hours per day (2) and multiplier (1.5), minimum margin guard (15%), maximum phases (12). All optional, with tooltips; Reset to defaults and History work as before.
- **Saved and printed.** A project quote now stores its schedule (work method, technicians, working days, waits, phases, estimated completion) and the printed quotation shows a Project schedule block. Single-unit quotes and quotes issued earlier are unchanged.

**Files.** apps/web/src/thomson-schedule.js, apps/web/src/app.js, apps/web/src/index.html, packages/db/migrations/076_thomson_sale_schedule.sql, packages/db/src/thomson-sales.ts, packages/db/src/pricing-config-defaults.ts, packages/contracts/src/index.ts, apps/api/src/thomson-sales/service.ts, tests/unit/thomson-schedule.test.ts, tests/integration/thomson-sale-schedule.test.ts, tests/e2e/thomson-quote-calculator.spec.ts.

**Needs you:** pull, run the database migration, restart the API, hard-refresh. Open Thomson Pricing Admin to check the new card.

## Modification #221 — Thomson Issued quotes: status, schedule and outcome like AMC Issued (New)

**Date:** 2026-11-09

**Why.** Issued Thomson quotes were a plain table with a Print button. Management needs to see which are still open, which were sold or lost, and the project schedule each was quoted on.

**What changed.**

- **Issued quotes list:** each quote shows the reference and date, client and site, type (Project or Single unit) with working days and phases, units and lines, a status chip (Quote, Sold with its date, Lost with the reason), total price and margin with the margin percentage. Filter pills show All, Quote, Sold or Lost.
- **Actions row:** Print quotation, and the outcome: pick the sold date and click Sold, or Lost (with an optional reason); Reopen takes a Sold or Lost quote back to Quote.
- **Lines and schedule:** an expandable section lists the lines, the work method, technicians, working days, waits and the phase table.
- **New API:** PATCH /api/thomson-sales/{id}/status and a status filter on the list.
- **Revenue:** unchanged, except that a quote marked Lost is no longer counted in Budget vs Actual (Quote and Sold quotes count as before).
- **Not in this change:** editing a saved Thomson quote and its History (the AMC revisions feature).

**Files.** packages/db/migrations/077_thomson_sale_status.sql, packages/db/src/thomson-sales.ts, packages/db/src/budget-variance.ts, packages/contracts/src/index.ts, apps/api/src/thomson-sales/*, apps/api/src/api/route-catalog.ts, apps/api/src/api/openapi.ts, apps/web/src/app.js, apps/web/src/index.html, tests/integration/thomson-sale-status.test.ts, tests/e2e/thomson-quote-calculator.spec.ts.

**Needs you:** pull, run the database migration, restart the API, hard-refresh.

## Modification #220 — Thomson calculator: transport now matches the project days

**Date:** 2026-11-09

**Why.** Transport trips were rounded up line by line while the timeline counted the project's days once, so a quote with several lines showed more transport than the schedule justified.

**What changed.** A project's installation days are now worked out once for the whole team (once per phase when phased) and each line carries its share by install hours, so the trips charged equal the working days shown on the Project timeline. A quote with one line is priced exactly as before; quotes with several lines can show slightly lower transport. Single-unit quotes are unchanged.

**Files.** apps/web/src/thomson-schedule.js, apps/web/src/app.js, tests/unit/thomson-schedule.test.ts, tests/e2e/thomson-quote-calculator.spec.ts. No API or database change.

**Needs you:** pull, hard-refresh. Quotes already issued keep their saved prices.

## Modification #219 — Thomson calculator: Quote total panel no longer overlaps or hides under the header

**Date:** 2026-11-09

**Why.** On a long quote (the Project timeline tab open) the Quote total panel sat under the page header when scrolling, and could overlap the right edge of the steps.

**What changed.** The Quote total panel now stays just below the page header and follows the scroll, and the steps column can no longer grow into it. On a short window the panel scrolls inside itself.

**Files.** apps/web/src/index.html, tests/e2e/thomson-quote-calculator.spec.ts. No API or database change.

**Needs you:** pull, hard-refresh.

## Modification #222 — Admin → AI settings and optional AI wording of the Thomson Smart advice

**Date:** 2026-11-09

**Why.** The Thomson Smart advice is worked out by the calculator. The company wanted the option of having an AI service put it into words, using a key they can swap later.

**What changed.**

- **New page: Management → Pricing Masters → AI settings (admin only).** Choose the provider (Anthropic Claude, OpenRouter, or Custom for any service with the common chat/completions interface), model, an optional base address (https only) and the API key, switch it on or off, and Test connection. The key is stored encrypted and is never shown again (only its last four characters); Remove key clears it.
- **Thomson calculator.** When AI is set up, the Smart advice card shows an "AI wording" switch (remembered per browser). With it on, the advice is written by the AI and marked "AI-worded". The days, margins and options are still worked out by the calculator; only the sentences come from the AI. With no key, if the AI is off, or if it fails, the calculator shows its own computed advice and nothing breaks.
- **New API:** GET/PUT /api/ai-settings, POST /api/ai-settings/test, GET /api/ai-settings/status, POST /api/thomson-advice. New permission ai_settings.manage (admin).
- **Needs a server secret:** the key is encrypted with AI_SETTINGS_SECRET (at least 16 characters; if it is not set, ATTACHMENT_URL_SECRET is used). Changing that secret later means entering the key again.

**Files.** packages/db/migrations/078_ai_settings.sql, packages/db/src/ai-settings.ts, packages/contracts/src/index.ts, apps/api/src/ai/*, apps/api/src/api/route-catalog.ts, apps/api/src/api/openapi.ts, apps/web/src/app.js, apps/web/src/index.html, tests/integration/ai-settings.test.ts, tests/e2e/ai-settings.spec.ts.

**Needs you:** pull, run the database migration, restart the API (set AI_SETTINGS_SECRET in .env first), hard-refresh. Then open AI settings, paste your key and click Test connection.

## Modification #223 — AI settings moved to Admin → Masters

**Date:** 2026-11-09

**Why.** AI settings is not a pricing master, so it did not belong under Pricing Masters.

**What changed.** AI settings is now a tab in Management → Masters (next to Stock master, Customers and Appliances), shown to admins only. It is removed from the Pricing Masters tab strip. Nothing about how it works changed.

**Files.** apps/web/src/app.js, apps/web/src/index.html, tests/e2e/ai-settings.spec.ts. No API or database change.

**Needs you:** pull, hard-refresh.

## Modification #224 — Thomson Issued quotes: Edit and History

**Date:** 2026-11-09

**Why.** An issued Thomson quote could only be reprinted or marked Sold/Lost. When the customer changed the order there was no way to correct it without issuing a new quote and losing the reference.

**What changed.**

- **Edit (admin).** In Issued quotes, a quote that is not Sold now has an **Edit** button. It reopens the quote in the calculator with its items, services, crew and phases as they were built (older quotes that were saved before this change come back without their per-phase quantities, and the calculator says so). Prices are recalculated with the **current** Thomson Pricing Admin values. **Save revision** keeps the same reference, becomes "Rev 2, 3…", and takes an optional reason.
- **History (admin).** Every earlier version is kept. History lists each revision with who saved it, when, the reason, units and totals, and any version can be printed.
- **Sold quotes are locked**, as for AMC: reopen to Quote first, then edit.
- **API:** PUT /api/thomson-sales/{id} (save a revision, 409 when Sold), GET /api/thomson-sales/{id}/revisions. New permission thomson_sale.revise (admin). New quotes now also store what the calculator needs to reopen them.

**Files.** packages/db/migrations/079_thomson_sale_revisions.sql, packages/db/src/thomson-sales.ts, packages/contracts/src/index.ts, apps/api/src/thomson-sales/*, apps/api/src/api/route-catalog.ts, apps/api/src/api/openapi.ts, apps/web/src/app.js, apps/web/src/index.html, tests/integration/thomson-sale-revise.test.ts, tests/e2e/thomson-quote-calculator.spec.ts.

**Needs you:** pull, run the database migration (079), restart the API, hard-refresh.

## Modification #225 — Thomson calculator: Ask AI chat about the quote

**Date:** 2026-11-09

**Why.** The Smart advice only words a fixed set of options. The service manager also wants to ask free questions about the margin and profit of the quote they are preparing or of an issued quote.

**What changed.**

- **Ask AI chat.** When AI is set up (Admin → Masters → AI settings), an **Ask AI** button appears at the bottom of the Thomson calculator, next to the Live Chat button. It opens a small chat with suggested questions. Each question is sent with the quote's current figures: lines, unit rates, equipment, services, transport charged and transport cost, price, cost, margin and margin %, the minimum-margin guard, the crew and schedule, and the add-on switches. The AI is told to use only those figures and cannot change the quote.
- **Issued quotes.** Each issued quote has an **Ask AI** button that opens the chat about that saved quote (any status). "Use my current quote" switches back. A quote opened with Edit is the quote in the calculator, so the chat follows it as you change it.
- **Privacy.** The client name, contact number and site address are never sent to the AI.
- **API:** POST /api/thomson-chat (permission quote_calculators.use). If the AI is off or fails, the chat says so and the calculator keeps working.

**Files.** apps/api/src/ai/*, apps/api/src/api/route-catalog.ts, apps/api/src/api/openapi.ts, packages/contracts/src/index.ts, apps/web/src/app.js, apps/web/src/index.html, tests/integration/ai-settings.test.ts, tests/e2e/thomson-quote-calculator.spec.ts. No database change.

**Needs you:** pull, restart the API, hard-refresh.

## Modification #226 — Thomson calculator: change a line's quantity and override its unit rate

**Date:** 2026-11-09

**Why.** While preparing or editing a quote, the quantity of an item already added could not be changed without removing and re-adding it, and the unit rate always came from the tier in Thomson Pricing Admin.

**What changed.**

- **Edit quantity in place.** In step 2 (Items) the quantity of each added line is now a field. Changing it recalculates the tier, services, transport, schedule and margin at once. If the quote has phases, the line's quantity is re-split across the phases in proportion.
- **Override the unit rate.** The unit rate of each line is now a button that opens a pop-up. Choose the tier (automatic for the quantity, Base, 50+, 150+, 300+, 500+), change the discount % on that tier or type a rate per unit; the three stay in step. The pop-up shows the effect on equipment, line total and margin against the master rate, and warns when the line falls below the minimum-margin guard. "Use master rate" removes the override. The master rate in Thomson Pricing Admin is never changed.
- **Saved and edited quotes.** A custom rate is marked "Custom rate · list X" in the calculator, the Issued quotes detail and the Ask AI chat, and is kept when the quote is edited again.
- **Permission.** Only roles that have **thomson_sale.override_rate** can use the pop-up; admin has it by default. Other roles get it in Roles & permissions. The API refuses a custom rate from a user without it (403). If a user without the permission edits a quote that has custom rates, the master rates are used and a note says so.

**Files.** packages/db/migrations/080_thomson_override_rate_permission.sql, packages/db/src/thomson-sales.ts, packages/contracts/src/index.ts, apps/api/src/thomson-sales/*, apps/api/src/api/openapi.ts, apps/web/src/app.js, apps/web/src/index.html, tests/integration/thomson-sale-revise.test.ts, tests/e2e/thomson-quote-calculator.spec.ts.

**Needs you:** pull, run the database migration (npm.cmd run db:migrate), restart the API, hard-refresh. Give thomson_sale.override_rate to other roles in Roles & permissions if wanted.

## Modification #227 — Thomson printed quotation: show transport charged to the customer, not our transport cost

**Date:** 2026-11-09

**Why.** The printed Thomson quotation had a "Transport cost" column showing our internal transport cost per line (for example 470.73 and 1449.27) even when the customer pays 0% of transport and the total does not include it. That is internal information and contradicted the Quote total in the portal.

**What changed.**

- The printed lines table now shows **Transport charged**, which is what is actually in the line total on top of equipment and services. It is 0.00 when the customer pays no transport. For single-unit quotes the column is called **Transport & call-out** because the call-out charge and minimum top-up are included.
- Our internal transport cost is no longer printed. It is still saved and shown in the portal's Internal view.

**Files.** apps/web/src/app.js. No database or API change.

**Needs you:** pull, hard-refresh.

## Modification #228 — Thomson printed quotation: totals row under the project lines

**Date:** 2026-11-09

**Why.** The printed lines table had no total for the appliances, so the customer could not see the total units or the total appliance value without adding the lines up.

**What changed.** A **Total** row now closes the printed lines table: total quantity, total appliance subtotal, total add-on revenue, total transport charged and total price. It uses the same figures as the lines above, so it always matches the Total project price.

**Files.** apps/web/src/app.js. No database or API change.

**Needs you:** pull, hard-refresh.

## Modification #229 — Ask AI across the portal: Admin pricing, Masters, AMC calculators and Revenue / Budget

**Date:** 2026-11-09

**Why.** The Ask AI chat only existed inside the Thomson calculator. Admins and users want to ask for advice wherever there are figures to read.

**What changed.**

- **One Ask AI button** (bottom right, next to Live Chat) now appears on: all **Admin pricing pages** (VAS, Rate Card, D+I, AMC Admin Rates and the new one, Thomson pricing), **Admin → Masters** (Stock master and Appliances), the **AMC Quote Calculator** (original and New), and **Service Revenue Dashboard, Budget vs Actual and Budget Variance**. The Thomson calculator keeps its own chat.
- **What the AI reads.** Each page hands over the figures it is showing: pricing pages their current settings (including unsaved edits), calculators the appliances, plan prices and settings, revenue and budget pages the figures on screen, Masters the rows shown. Customer, client, contact, phone, e-mail, address and staff fields are left out on the page and removed again by the API. The Masters Customers tab and the AI settings tab are never shared. Revenue views grouped by customer or sales person, and individual lines, are not sent. Quote, contract and job references may be included.
- **Advice only.** The AI explains, compares and suggests; it cannot change anything.
- **Permissions, one per section** (admin has all; other roles get them in Roles & permissions): `ai_ask.pricing_admin`, `ai_ask.masters`, `ai_ask.amc`, `ai_ask.revenue`. The button is hidden without the permission or when AI is not set up (Admin → Masters → AI settings); the API returns 403 without it.
- **API:** POST /api/ai-ask (section, title, messages, context). Migration 081 adds the permissions.
- **Later:** other sections (complaints, appointments, job cards, quotations, inspections, warranty, dashboards) follow in later PRs.

**Files.** packages/db/migrations/081_ask_ai_permissions.sql, packages/contracts/src/index.ts, apps/api/src/ai/*, apps/api/src/api/route-catalog.ts, apps/api/src/api/openapi.ts, apps/web/src/app.js, tests/integration/ai-settings.test.ts, tests/e2e/ask-ai-portal.spec.ts.

**Needs you:** pull, run the database migration (npm.cmd run db:migrate), restart the API, hard-refresh. Give the `ai_ask.*` permissions to other roles in Roles & permissions if wanted.

## Modification #230 — Admin → Archive: the original AMC Quote Calculator and AMC Admin Rates

**Date:** 2026-11-09

**Why.** The new AMC Quote Calculator and AMC Admin Rates (New) replace the originals. The originals should leave the menus but stay available to an admin, with all their data.

**What changed.**

- **New Admin → Archive page** (admin only, permission `archive.view`). It lists the archived pages with what replaced them and an **Open** button for each.
- **Archived:** AMC Quote Calculator (original, with its AMC Issued list and saved quotes) and AMC Admin Rate Section (original, no longer a tab in Pricing Masters). Both are removed from the sidebar and the Quote Calculators menu, and their pages say "Archived page" when opened.
- **Nothing is deleted.** Rates, saved original quotes, printouts, APIs and permissions are unchanged. The Dashboard "AMC contracts" tile now opens the new AMC calculator.
- Migration 082 adds `archive.view` (admin only by default; can be granted in Roles & permissions).

**Files.** packages/db/migrations/082_archive_permission.sql, apps/web/src/app.js, apps/web/src/index.html, tests/e2e/archive.spec.ts (new), tests/e2e/amc-*.spec.ts and permissions-flat-rates.spec.ts (open the archived pages directly).

**Needs you:** pull, run the database migration (npm.cmd run db:migrate), restart the API, hard-refresh.

## Modification #231 — Ask AI can read the uploaded Revenue and Budget workbooks, not only the screen

**Date:** 2026-11-09

**Why.** The Ask AI on the Revenue and Budget pages only saw what was on screen. Questions about other months, streams or last year's budget need the uploaded workbook data.

**What changed.**

- On Service Revenue Dashboard, Budget vs Actual and Budget Variance, the Ask AI panel has a tick box **Also read the uploaded workbook data (all periods, summarised)**, on by default.
- When ticked, the API itself builds a summary from the workbooks already uploaded to the portal: revenue by month, job type, sales channel, cost status and job status with totals, and the budget by stream and month with actual revenue by month. The browser cannot choose what is read.
- **Permissions apply:** the revenue part needs `revenue_dashboard.read`, the budget part needs `revenue_dashboard.budget_actual`; a person without them gets only what is on screen.
- **Never sent:** customers, sales people and individual lines. The original .xlsx file is not read; the AI uses the parsed data the portal stores.
- Other sections (Masters, pricing, AMC) are unchanged.

**Files.** apps/api/src/ai/workbook.ts (new), apps/api/src/ai/service.ts, apps/api/src/ai/routes.ts, apps/api/src/api/openapi.ts, packages/contracts/src/index.ts, apps/web/src/app.js, apps/web/src/index.html, tests/integration/ai-workbook.test.ts (new), tests/integration/ai-settings.test.ts, tests/e2e/ask-ai-portal.spec.ts. No database change.

**Needs you:** pull, restart the API, hard-refresh.

## Modification #232 — Ask AI on the Complaints pages (counts and statuses only)

**Date:** 2026-11-09

**Why.** First of the operational sections to get Ask AI (next ones follow one PR each: appointments, job cards, quotations, inspections, warranty approvals).

**What changed.**

- The **Ask AI** button now appears on **Complaints** and **Service requests**. It knows which filter is on screen and how many rows are listed.
- A tick box **Also read the overall complaint counts and statuses (all complaints)**, on by default, lets the AI answer beyond the 50 rows on screen. The API builds the figures from the database: complaints by status, open complaints by age (0-2, 3-7, 8-14, 15+ days), by month (last 12), by customer type, region, brand and warranty classification.
- **Never sent:** customer names, contact numbers, e-mails, addresses, descriptions, notes, or the search text typed in the list. Complaint references are not needed and are not sent.
- **Permissions:** new `ai_ask.complaints` (admin by default; grant it in Roles & permissions). The overall counts also need `complaints.read`.
- Migration 083 adds the permission.

**Files.** packages/db/migrations/083_ask_ai_complaints_permission.sql, apps/api/src/ai/ops-snapshot.ts (new), apps/api/src/ai/service.ts, apps/api/src/ai/routes.ts, apps/api/src/api/openapi.ts, packages/contracts/src/index.ts, apps/web/src/app.js, tests/integration/ai-ops-snapshot.test.ts (new), tests/integration/ai-settings.test.ts, tests/e2e/ask-ai-portal.spec.ts.

**Needs you:** pull, run the database migration (npm.cmd run db:migrate), restart the API, hard-refresh. Give `ai_ask.complaints` to other roles if wanted.

## Modification #233 — Ask AI on the other quote calculators: VAS, AMC (New and original), and their issued quotes

**Date:** 2026-11-09

**Why.** The Thomson Quote Calculator has an Ask AI on each issued quote. The other calculators should have the same.

**What changed.**

- **Ask AI on each issued quote** in **AMC Issued (New)**, the original AMC Issued (in Admin → Archive) and **VAS Issued**: an **Ask AI** button next to Print opens the chat about that saved quote (reference, status, revision, appliances, plan prices and the figures behind them). "Use this page instead" in the chat header switches back to the page.
- **VAS Quote Calculator page** now has the Ask AI button too: selling price, value band, every plan's fee, service fee and claims allowed, and the VAS settings.
- The AMC calculators already had Ask AI on the page (#229). Thomson keeps its own.
- **Never sent:** client / customer names, contact numbers, e-mails, addresses, locations, project names, and who created or saved a record. This is removed on the page and again by the API.
- **Permissions:** AMC uses `ai_ask.amc`; VAS uses the new `ai_ask.vas` (migration 084, admin by default, grant it in Roles & permissions). The button is hidden without the permission or when AI is not set up.

**Files.** packages/db/migrations/084_ask_ai_vas_permission.sql, apps/api/src/ai/service.ts, apps/api/src/ai/routes.ts, apps/api/src/api/openapi.ts, packages/contracts/src/index.ts, apps/web/src/app.js, tests/e2e/ask-ai-portal.spec.ts.

**Needs you:** pull, run the database migration (npm.cmd run db:migrate), restart the API, hard-refresh.

## Modification #234 — Ask AI on the Appointments page (counts and statuses only)

**Date:** 2026-11-09

**Why.** Appointments hold customer details, so the AI gets counts and statuses only, never names or contacts.

**What changed.**

- **Ask AI button on Appointments** (page-level). It reads the filters on screen (status, date range, rows listed).
- **Tick box "Also read the overall appointment counts and statuses"**: the API builds, from the database, totals by status, open appointments by due date (overdue / today / next 7 days / later), by month (last 12), customer type, region, brand and warranty, and how many open appointments have no technician.
- **Never sent:** customer names, contact numbers, e-mails, addresses, fault descriptions, technician names, appointment references.
- **Permissions:** new `ai_ask.appointments` (admin by default; grant it in Roles & permissions). The overall counts also need `appointments.read`.
- Migration 085 adds the permission.

**Files.** packages/db/migrations/085_ask_ai_appointments_permission.sql, apps/api/src/ai/ops-snapshot.ts, apps/api/src/ai/service.ts, apps/api/src/ai/routes.ts, apps/api/src/api/openapi.ts, packages/contracts/src/index.ts, apps/web/src/app.js, tests/integration/ai-ops-snapshot.test.ts, tests/integration/ai-settings.test.ts, tests/e2e/ask-ai-portal.spec.ts.

**Needs you:** pull, run the database migration (npm.cmd run db:migrate), restart the API, hard-refresh. Give `ai_ask.appointments` to other roles if wanted.

## Modification #235 — Ask AI on the Job cards page (counts and statuses only)

**Date:** 2026-11-09

**Why.** Job cards hold customer details, so the AI gets counts and statuses only.

**What changed.**

- **Ask AI button on Job cards** (page-level). It reads the status filter and rows listed on screen.
- **Tick box "Also read the overall job card counts and statuses"**: the API builds totals by job status, final status, closure approval, age of open jobs, month (last 12), customer type, region, brand, warranty and source.
- **Never sent:** customer names, contacts, addresses, complaints, service notes, parts, technician names, job card references.
- **Permissions:** new `ai_ask.job_cards` (admin by default; grant it in Roles & permissions). The overall counts also need `service_job_card.read`.
- Migration 086 adds the permission.

**Files.** packages/db/migrations/086_ask_ai_job_cards_permission.sql, apps/api/src/ai/ops-snapshot.ts, apps/api/src/ai/service.ts, apps/api/src/ai/routes.ts, apps/api/src/api/openapi.ts, packages/contracts/src/index.ts, apps/web/src/app.js, tests/integration/ai-ops-snapshot.test.ts, tests/integration/ai-settings.test.ts, tests/e2e/ask-ai-portal.spec.ts.

**Needs you:** pull, run the database migration (npm.cmd run db:migrate), restart the API, hard-refresh. Give `ai_ask.job_cards` to other roles if wanted.

## Modification #236 — Ask AI on the Quotations page (counts and statuses only)

**Date:** 2026-11-09

**Why.** Quotations hold customer and project details, so the AI gets counts, statuses and totals only.

**What changed.**

- **Ask AI button on Quotations** (page-level). It reads the filters and rows listed on screen.
- **Tick box "Also read the overall quotation counts and statuses"**: the API builds totals by status, ERP status, age of pending quotations, month (last 12, with value), customer type and warranty, and the value by status.
- **Never sent:** customer names, contacts, project names, site locations, complaints, diagnoses, parts, signatures and quotation references.
- **Permissions:** new `ai_ask.quotations` (admin by default; grant it in Roles & permissions). The overall counts also need `quotation.read`.
- Migration 087 adds the permission.

**Files.** packages/db/migrations/087_ask_ai_quotations_permission.sql, apps/api/src/ai/ops-snapshot.ts, apps/api/src/ai/service.ts, apps/api/src/ai/routes.ts, apps/api/src/api/openapi.ts, packages/contracts/src/index.ts, apps/web/src/app.js, tests/integration/ai-ops-snapshot.test.ts, tests/integration/ai-settings.test.ts, tests/e2e/ask-ai-portal.spec.ts.

**Needs you:** pull, run the database migration (npm.cmd run db:migrate), restart the API, hard-refresh. Give `ai_ask.quotations` to other roles if wanted.

## Modification #237 — Ask AI on the Inspections page (counts and statuses only)

**Date:** 2026-11-09

**Why.** Inspection reports hold customer and site details, so the AI gets counts and totals only.

**What changed.**

- **Ask AI button on Inspections** (page-level). It reads the filters and rows listed on screen.
- **Tick box "Also read the overall inspection counts and statuses"**: the API builds totals by review state, quotation raised or not, age of unreviewed inspections, month (last 12, with estimated repair cost), customer type and warranty.
- **Never sent:** customer names, contacts, project names, site locations, complaints, findings, diagnoses, faulty parts, signatures, the search text typed in the list, and inspection references.
- **Permissions:** new `ai_ask.inspections` (admin by default; grant it in Roles & permissions). The overall counts also need `inspection.read`.
- Migration 088 adds the permission.

**Files.** packages/db/migrations/088_ask_ai_inspections_permission.sql, apps/api/src/ai/ops-snapshot.ts, apps/api/src/ai/service.ts, apps/api/src/ai/routes.ts, apps/api/src/api/openapi.ts, packages/contracts/src/index.ts, apps/web/src/app.js, tests/integration/ai-ops-snapshot.test.ts, tests/integration/ai-settings.test.ts, tests/e2e/ask-ai-portal.spec.ts.

**Needs you:** pull, run the database migration (npm.cmd run db:migrate), restart the API, hard-refresh. Give `ai_ask.inspections` to other roles if wanted.

## Modification #238 — Ask AI on the Warranty approvals page (counts and statuses only)

**Date:** 2026-11-09

**Why.** Warranty approvals hold customer details and private approval links, so the AI gets counts and totals only.

**What changed.**

- **Ask AI button on Warranty approvals** (page-level). It reads the filters and rows listed on screen.
- **Tick box "Also read the overall warranty approval counts and statuses"**: the API builds totals by status (with estimated cost), age of pending approvals, month (last 12, with estimated cost), source (job card / inspection / quotation), warranty and how decisions were made.
- **Never sent:** customer names, contacts, item descriptions, notes, decision notes, who decided, the private approval link and approval references.
- **Permissions:** new `ai_ask.warranty_approvals` (admin by default; grant it in Roles & permissions). The overall counts also need `warranty_approval.read`.
- Migration 089 adds the permission.

**Files.** packages/db/migrations/089_ask_ai_warranty_approvals_permission.sql, apps/api/src/ai/ops-snapshot.ts, apps/api/src/ai/service.ts, apps/api/src/ai/routes.ts, apps/api/src/api/openapi.ts, packages/contracts/src/index.ts, apps/web/src/app.js, tests/integration/ai-ops-snapshot.test.ts, tests/integration/ai-settings.test.ts, tests/e2e/ask-ai-portal.spec.ts.

**Needs you:** pull, run the database migration (npm.cmd run db:migrate), restart the API, hard-refresh. Give `ai_ask.warranty_approvals` to other roles if wanted.

## Modification #239 — Ask AI on the Delivery and installation jobs page (counts and statuses only)

**Date:** 2026-11-09

**Why.** Delivery & Installation jobs hold B2B customer details, so the AI gets the job being entered plus counts and revenue totals only.

**What changed.**

- **Ask AI button on Delivery and installation jobs** (page-level). It reads the filters and rows listed on screen.
- **Tick box "Also read the overall delivery and installation counts and statuses"**: the API builds totals by status (with revenue), age of drafts, month (last 12 completed jobs, with CSIDI / CSIDO / CSIII revenue), region and sales channel.
- **Never sent:** customer names and codes, salesman names, delivery note, ERP invoice and CSOSC numbers, notes and job references.
- **Permissions:** new `ai_ask.delivery_install` (admin by default; grant it in Roles & permissions). The overall counts also need `di_jobs.read`.
- Migration 090 adds the permission.

**Files.** packages/db/migrations/090_ask_ai_delivery_install_permission.sql, apps/api/src/ai/ops-snapshot.ts, apps/api/src/ai/service.ts, apps/api/src/ai/routes.ts, apps/api/src/api/openapi.ts, packages/contracts/src/index.ts, apps/web/src/app.js, tests/integration/ai-ops-snapshot.test.ts, tests/integration/ai-settings.test.ts, tests/e2e/ask-ai-portal.spec.ts.

**Needs you:** pull, run the database migration (npm.cmd run db:migrate), restart the API, hard-refresh. Give `ai_ask.delivery_install` to other roles if wanted.

## Modification #240 — Ask AI on the Walk-in job cards page (counts and statuses only)

**Date:** 2026-11-09

**Why.** Walk-in job cards hold customer details, so the AI gets which fields are filled (not their values for personal fields) and counts only.

**What changed.**

- **Ask AI button on Walk-in job cards** (page-level). It reads the filters and rows listed on screen.
- **Tick box "Also read the overall walk-in job card counts and statuses"**: the API builds totals (and today) by job status, month, customer type, warranty, brand and region, for walk-in job cards only.
- **Never sent:** customer names, contacts, e-mails, addresses, serial numbers, the complaint, accessories, condition notes, salesman and technician names.
- **Permissions:** new `ai_ask.walk_in` (admin by default; grant it in Roles & permissions). The overall counts also need `service_job_card.read`.
- Migration 091 adds the permission.

**Files.** packages/db/migrations/091_ask_ai_walk_in_permission.sql, apps/api/src/ai/ops-snapshot.ts, apps/api/src/ai/service.ts, apps/api/src/ai/routes.ts, apps/api/src/api/openapi.ts, packages/contracts/src/index.ts, apps/web/src/app.js, tests/integration/ai-ops-snapshot.test.ts, tests/integration/ai-settings.test.ts, tests/e2e/ask-ai-portal.spec.ts.

**Needs you:** pull, run the database migration (npm.cmd run db:migrate), restart the API, hard-refresh. Give `ai_ask.walk_in` to other roles if wanted.

## Modification #241 — Ask AI on the Rate card page (the standard rates on screen)

**Date:** 2026-11-09

**Why.** Sales and the service desk ask which rate applies; the AI can read the rates and explain them.

**What changed.**

- **Ask AI button on the Rate Card page.** It reads the standard rates on screen: repair and inspection rates, delivery and installation rates by mode, regions with round-trip cost, quantity bands and discounts.
- No customer data is involved on this page, so there is no overall-counts tick box.
- **Never sent:** nothing personal exists on this page; rates only (the page has no customer data).
- **Permissions:** new `ai_ask.rate_card` (admin by default; grant it in Roles & permissions). The overall counts also need `rate_card.view`.
- Migration 092 adds the permission.

**Files.** packages/db/migrations/092_ask_ai_rate_card_permission.sql, apps/api/src/ai/ops-snapshot.ts, apps/api/src/ai/service.ts, apps/api/src/ai/routes.ts, apps/api/src/api/openapi.ts, packages/contracts/src/index.ts, apps/web/src/app.js, tests/integration/ai-ops-snapshot.test.ts, tests/integration/ai-settings.test.ts, tests/e2e/ask-ai-portal.spec.ts.

**Needs you:** pull, run the database migration (npm.cmd run db:migrate), restart the API, hard-refresh. Give `ai_ask.rate_card` to other roles if wanted.

## Modification #242 — Ask AI on the Tasks page (your own tasks)

**Date:** 2026-11-09

**Why.** Tasks, objectives and issues are what each person reports to management every week; the AI can help plan, prioritise and summarise them.

**What changed.**

- **Ask AI button on the Tasks page.** It reads your tasks on screen (title, type, status, priority, start and due dates, progress, remarks and notes) with counts by status, priority and type, overdue and due-this-week counts. Archived items are left out; when an admin views a colleague's tasks the AI reads those.
- **Ask AI on one task:** an **Ask AI** button in the task panel opens the chat about just that item.
- No server-side counts are read; the AI works from what the Tasks page has loaded.
- **Never sent:** customer or staff personal fields (removed on the page and again by the API: any field named like customer, contact, e-mail, address, assignee or owner) and other people's tasks unless an admin is viewing them.
- **Permissions:** new `ai_ask.tasks` (admin by default; grant it in Roles & permissions). The overall counts also need `tasks.use`.
- Migration 093 adds the permission.

**Files.** packages/db/migrations/093_ask_ai_tasks_permission.sql, apps/api/src/ai/ops-snapshot.ts, apps/api/src/ai/service.ts, apps/api/src/ai/routes.ts, apps/api/src/api/openapi.ts, packages/contracts/src/index.ts, apps/web/src/app.js, tests/integration/ai-ops-snapshot.test.ts, tests/integration/ai-settings.test.ts, tests/e2e/ask-ai-portal.spec.ts.

**Needs you:** pull, run the database migration (npm.cmd run db:migrate), restart the API, hard-refresh. Give `ai_ask.tasks` to other roles if wanted.

## Modification #243 — Fix: a new quotation could not be saved when the ERP / ORION status is "Pending invoice"

**Date:** 2026-11-10

**Why.** Creating a new quotation with ERP / ORION status "Pending invoice" (quotation status Pending) failed with "The request is invalid: erpInvoiceNo: String must contain at least 1 character(s)".

**What changed.**

- The quotation form sends a blank ERP invoice number whenever the status is not Invoiced (the number only applies to Invoiced quotations). The API rule for that field refused a blank value. It now accepts blank; the number is still required when the status is Invoiced, still capped at 60 characters, and is cleared whenever the status is not Invoiced.
- New unit test covers the blank number and the 60-character cap.

**Files.** packages/contracts/src/index.ts, tests/unit/quotation-erp-invoice-empty.test.ts, modification.md.

**Needs you:** pull and restart the API. No migration.

## Modification #244 — Quotation date is set by the system

**Date:** 2026-11-10

**Why.** The quotation date should not depend on what a person types: it must be the day the quotation is really created.

**What changed.**

- **New quotation:** the date is stamped by the system with today's date (Dubai time) when the quotation is saved. The **Quotation date** box on the form now shows today's date, is read-only and has a hint that it is set automatically. It refreshes each time the New quotation panel is opened.
- **Editing a quotation:** the date never changes, whatever is sent. The quotation reference number still follows the quotation's date as before.
- **Older quotations** keep the dates they already have. Imports and the database layer are unchanged.
- The form no longer sends a date; if an old client still does, the API ignores it.
- Tests: unit tests for the create/edit rule (fail without the change) and a browser check that the field is read-only, shows today's date and that no date is sent.

**Files.** apps/api/src/quotations/routes.ts, apps/web/src/app.js, tests/unit/quotation-date-auto.test.ts, tests/e2e/quotation-units.spec.ts, modification.md.

**Needs you:** pull, restart the API, hard-refresh. No migration.

## Modification #245 — Ask AI on the Service Revenue Dashboard can answer questions about one date

**Date:** 2026-11-10

**Why.** Asked "for 2026-11-10, how many CSIDI jobs were created and how many jobs had delivery charges billed?", the AI answered that it could not check a single date. It was only given totals by month, job type and channel, never by day.

**What changed.**

- When **Also read the uploaded workbook data** is ticked, the AI now also receives a **day-by-day table for the latest 240 order dates** of the revenue workbook: for each date and job type, the number of lines, the number of distinct invoices, the units and the revenue. (It is sent as a table keyed by date, because the request cleaner keeps only the first 60 items of any list.)
- The AI is told how to read it: lines are workbook rows (what the dashboard calls jobs), invoices are distinct invoice / delivery numbers, CSIDI = delivery + installation, **CSIDO = delivery only (the delivery charges billed)**, CSIII = installation only; it must say whether it is counting lines or invoices and say so if a date is outside the table.
- Still never sent: customers, sales people, invoice or order numbers, or individual lines.
- Integration test extended (a date with 2 CSIDI lines on one invoice and 1 CSIDO line).

**Files.** apps/api/src/ai/workbook.ts, apps/api/src/ai/service.ts, tests/integration/ai-workbook.test.ts, modification.md.

**Needs you:** pull and restart the API. No migration. Merge after PR #164 (it builds on it).

## Modification #246 — Ask AI can look up exact revenue figures for any date, month or filter

**Date:** 2026-11-10

**Why.** The day-by-day table (#245) covers the latest 240 dates only, and the AI could not answer other combinations (an older date, a date range by channel, a billing code in one month).

**What changed.**

- On the Service Revenue Dashboard, when **Also read the uploaded workbook data** is ticked and the person has revenue access, Ask AI now works in two steps. First the AI is asked for a small lookup plan (at most 3 lookups: group by up to 2 of date, period, year, month, week, job type, channel, cost status, billing code, job sheet status, order status; optional equality filters and a date range). The server checks the plan against a fixed list, runs it read-only on the active revenue workbook, and gives the results back to the AI to write the answer.
- Each result row has lines, distinct invoices, units and revenue. At most 150 rows per lookup.
- Customers, sales people and invoice or order numbers can not be asked for or returned. A plan that is invalid, or any failure, just means the AI answers from the summaries as before.
- Costs one extra provider call per question in this mode.

**Files.** apps/api/src/ai/revenue-lookup.ts (new), apps/api/src/ai/service.ts, tests/unit/ai-revenue-lookup-plan.test.ts, tests/integration/ai-revenue-lookup.test.ts, tests/integration/ai-settings.test.ts, modification.md.

**Needs you:** pull and restart the API. No migration. Merge after PR #165 (it builds on it; #164 first).

## Modification #247 — Ask AI can answer from Net Sale Current, CSIDI, CSIDO and CSIII

**Date:** 2026-11-10

**Why.** The AI could only see the "Revenue Source" sheet of the daily master workbook (as summaries, a day table and lookups). Questions about the other sheets (net sales by brand or group, the CSIDI / CSIDO / CSIII invoice sheets with their status, trips, discount tier and so on) could not be answered.

**What changed.**

- When the master workbook (.xlsm) is uploaded on the Service Revenue Dashboard, the portal now also keeps the **Net Sale Current**, **CSIDI**, **CSIDO** and **CSIII** sheets (all columns, every row) with that upload. There is no extra step: the same daily upload does it. Migration 094 adds the table `workbook_sheet_rows`.
- **Dropped when the file is read, never stored:** customer name, customer code, TRN number and the free-text Remarks column. Everything else, including sales person, is kept, as Vysakh decided.
- With "Also read the uploaded workbook data" ticked and revenue access, the AI is told which sheets and columns exist. It can ask for lookups on them (group by up to 2 columns, equality filters, up to 3 numeric sums, a date range on the sheet's date column). The server checks every sheet and column name against what was stored, then runs read-only SQL. Same two-step flow as #246, at most 3 lookups per question in total.
- Fix found on the way: revenue lookups could ask for 150 rows but the request cleaner keeps only 60 items of any list, so the cap is now 60.
- Next sheets (masters) can be added by one line in `EXTRA_SHEETS`.
- Tests: sheet reader (customer columns dropped), lookup checks, lookup SQL on stored rows; real workbook checked (Net Sale Current 102 rows, CSIDI 689, CSIDO 311, CSIII 40; no customer name present).

**Files.** packages/db/migrations/094_workbook_sheet_rows.sql, packages/db/src/workbook-sheets.ts, apps/api/src/revenue-dashboard/extra-sheets.ts, parser.ts, service.ts, apps/api/src/ai/sheet-lookup.ts, workbook.ts, service.ts, revenue-lookup.ts, tests, modification.md.

**Needs you:** pull, run the migration (npm.cmd run db:migrate), restart the API, then **upload the master workbook once again** (the sheets are only read at upload time). No new permission.

## Modification #248 — Ask AI understands the delivery-charge lines and can search by part of a value

**Date:** 2026-11-10

**Why.** Asked "how many lines with delivery charges today, and the total by sales person?", the AI said it could not see line descriptions or sales person names. Checked against the workbook: the data is stored, but (a) the AI had no hint that in Net Sale Current the delivery / installation charge lines are the rows whose **Invi Item Code** starts with "SERV" (the model is in Invi Item Desc, the ERP Net Val is 0 and the workbook charge is in **Proposed Revenue**), and (b) lookups could only match an exact value, so "all SERV codes" could not be asked.

**What changed.**

- Each extra sheet now carries a short description for the AI (what a row is, which column is the sales person, which holds the charge).
- Lookups can also ask for **text contains** (case-insensitive, for text columns), for example Invi Item Code contains "SERV".
- If the last upload was made before sheets were stored, the AI is told to ask for the workbook to be uploaded again, instead of just saying it cannot see the data.

**Files.** apps/api/src/revenue-dashboard/extra-sheets.ts, apps/api/src/ai/sheet-lookup.ts, workbook.ts, tests, modification.md.

**Needs you:** pull and restart the API. No migration. If Ask AI still says it cannot see sales persons, upload the master workbook again.

## Modification #249 — Transport rules: 2-trip daily cap with portal-wide admin toggles

**Date:** 2026-11-11

**Why.** Decided with the Head of Service (Project doc claude/transport-trip-logic-plan-2026-11-10.md): transport was charged per invoice, so one salesperson could pay transport many times a day although Service runs only 2 delivery rounds, which can make sales GP negative. The master workbook now carries the new rule (Service_Dashboard_Master_ACC_OCT_22_Final_NewTransportRule.xlsm). The portal must follow it, and an admin must be able to recalculate the whole Service Revenue Dashboard with other settings, including a full revert to the old logic, to show management.

**The rule (new master).** A CSIDI invoice with more than 1 unit pays the regional trip charge (Dubai 60 / Sharjah 90); a single-unit CSIDI invoice pays no transport (its standard rate includes it); a mixed CSIDI + CSIDO invoice pays one regional charge on its CSIDO line; a delivery-only invoice pays its AED 100. Per salesperson per day only the 2 highest installation transport charges are charged (equal: lower invoice number first); delivery-only invoices are outside the cap. CSIII never. With the cap off this is exactly the old logic.

**What changed.**

- Three toggles, stored once for the whole portal (table revenue_transport_rules), changed only with the new permission revenue_dashboard.transport_rules (admin):
  - **2-trip daily cap** - ON: at most 2 charged installation trips per salesperson per day (new master). OFF: no daily limit (old master).
  - **Delivery-only cap** (only with the cap ON) - ON: delivery-only invoices count toward the 2 (strictest). OFF: they always pay their AED 100 (new master).
  - **Mixed-invoice transport** - ON: 1 installed unit + delivery-only items pays 60/90 (as today). OFF: no transport on these invoices.
- revenue_lines.workbook_revenue (new) keeps the revenue exactly as uploaded; revenue_lines.revenue is the figure under the toggles, so every existing report (job types, months, salespeople, budget, exports, Ask AI) follows the toggles without SQL changes. Recalculated after every upload and every toggle save. The adjustment is worked out per invoice and put on its carrying line (the CSIDI line with transport, or the CSIDO line), from the stored revenue lines, so a workbook whose Revenue Source was not recalculated in Excel is still handled correctly.
- Works with both masters: the new master's "Transport Before Cap" / "Revenue Before Cap" columns give the old figures; an older master's Transport Charge / Proposed Revenue are the old figures.
- `GET /api/revenue-dashboard/transport-rules` (revenue_dashboard.read): active toggles, preset (new_master / old_master / custom), banner text, whether it matches the uploaded workbook, whether Excel recalculated the file, workbook vs current totals, revenue split by job type with transport as its own line, salesperson-days with each trip (rank, charged or not). `PUT` (admin): save and recalculate.
- Migration 095. Replaces the read-only test endpoint of PR #170 (never merged).
- Checked through the normal upload with both real masters: default toggles 112,050.25 (= the new Excel); cap OFF 112,950.25 (= old figures); strict 105,840.25; mixed OFF 111,060.25; a new master not saved in Excel is flagged and still gives 112,050.25.

**Files.** packages/db/migrations/095_revenue_transport_rules.sql, packages/db/src/revenue-transport-rules.ts, apps/api/src/revenue-dashboard/transport-rules.ts (new), service.ts, routes.ts, apps/api/src/api/route-catalog.ts, packages/db/src/workbook-sheets.ts, tests/unit/transport-rules.test.ts, tests/integration/transport-rules-db.test.ts, modification.md.

**Needs you:** pull, run the migration (npm.cmd run db:migrate), restart the API, then upload the master workbook (the new one, opened and saved in Excel). The toggles screen follows in the next step.

## Modification #429 — Fleet screens closer to the mockup

- **Date:** 2026-12-24
- **Status:** Code complete — pull, restart the API and hard-refresh. No migration.
- **Scope:** Operations > Fleet only.

**What changed.**
- Buttons are smaller, as drawn in the mockup.
- Tyre rotation and replacement show as one Tyres row.
- "Do next" reads as an instruction, for example "book engine oil and filter, 450 km over".
- The overview subtitle says all vehicles are registered in Dubai.

**Files.** apps/web/src/fleet.js, apps/web/src/fleet.css, apps/api/src/fleet/, tests/unit/fleet-rules.test.ts.

## Modification #428 — Petty cash menu icon

- **Date:** 2026-12-24
- **Status:** Code complete — pull and hard-refresh. No migration, no API change.
- **Scope:** Sidebar only.

**What changed.**
- Petty cash now has a banknote icon. It had the same calendar icon as Leave planner.

**Files.** apps/web/src/index.html, tests/e2e/operations-menu.spec.ts.

## Modification #427 — Fleet, part 1: vehicles and maintenance

- **Date:** 2026-12-24
- **Status:** Code complete — pull, run `npm run db:migrate` (migration 134), restart the API, hard-refresh.
- **Scope:** New page Operations > Fleet. Nothing else changes.

**What changed.**
- Vehicles are added by hand. Only the plate number is required; driver, km, renewal dates and photos can be filled in later. No vehicle data is pre-loaded.
- Each vehicle has a maintenance table (engine oil, filters, fuel filter, brakes, AC, battery, tyres) showing overdue, due soon (500 km or 14 days), OK or not entered.
- Service records keep date, km, work done, garage, invoice number and cost. A higher km reading updates the vehicle.
- Mulkiya, insurance, inspection and invoice photos or PDFs can be uploaded. Registration and insurance are flagged from 60 days before expiry.
- Alerts show on the Fleet page only; no bell or email alerts.
- New permissions `fleet.read` and `fleet.write`, given to the admin role.
- Drivers, fines, weekly check, cost per vehicle and Excel export come in later parts.

**Files.** packages/db/migrations/134_fleet_vehicles.sql, packages/db/src/fleet.ts, apps/api/src/fleet/, apps/api/src/api/route-catalog.ts, apps/api/src/api/openapi.ts, packages/contracts/src/index.ts, apps/web/src/fleet.js, apps/web/src/fleet.css, apps/web/src/index.html, apps/web/src/app.js, tests/unit/fleet-rules.test.ts, tests/integration/fleet.test.ts.

## Modification #426 — Phone layout

- **Date:** 2026-12-24
- **Status:** Code complete — pull and hard-refresh the browser. No migration, no API change.
- **Scope:** Portal on screens 900px wide or less. Desktop is unchanged.

**What changed.**
- Header: menu button, logo, notifications and account. The menu slides out from the left; theme, colours and barcode scan are at its bottom.
- Live chat, Ask AI and My notes are behind one floating button.
- Service job cards, service requests, complaints and schedules show as cards. Column sorting and bulk sticker selection stay desktop-only.
- Dashboard figures show in two columns. Page headings are shorter.
- "Add to Home screen" uses the Jacky's crest as the icon. Opening full screen without the address bar needs the portal on HTTPS (the server).

**Files.** apps/web/src/phone.js, apps/web/src/phone.css, apps/web/src/manifest.webmanifest, apps/web/src/assets/app/, apps/web/src/index.html, apps/web/src/app.js, tests/e2e/phone-layout.spec.ts.

## Modification #425 — Sidebar: new "Operations" group

- **Date:** 2026-12-24
- **Status:** Code complete — pull and hard-refresh the browser. No migration, no API change.
- **Scope:** Sidebar menu.

**What changed.**
- A new sidebar group, Operations, sits below Records. Petty cash, Leave planner and Tasks moved into it from Records. They are not service operations. Fleet will be added there later.
- Permissions are unchanged. A user with none of these permissions does not see the group.
- The Petty cash page path now reads "Operations > Petty cash".
- Test added: the three items are in Operations and no longer in Records.

**Files.** apps/web/src/index.html, apps/web/src/petty-cash.js, tests/e2e/operations-menu.spec.ts.

## Modification #424 — Job card page 8: this job's own prices

- **Date:** 2026-12-23
- **Status:** Code complete — pull, hard-refresh the browser. No migration, no API change.
- **Scope:** Job card, page 8 "Quotation (view only)".

**What changed.**
- On a job card that is on a combined quotation, page 8 now shows only this job's own charge lines (type, description, quantity, unit price, VAT, line total), with this job's subtotal, VAT and total including VAT in a light blue band.
- The total of the whole quotation ("all N jobs") shows in smaller text below. It is left out when the quotation has one job.
- The jobs on the quotation show as blue chips, and the job being viewed is a dark blue chip marked "this job".
- Prices are still set on the quotation. Page 8 stays view only. Prices show for roles that can read quotations.
- Test added: only this job's lines are shown, never another job's.

**Files.** apps/web/src/app.js, apps/web/src/quotation-links.js, tests/e2e/quotation-job-page.spec.ts.

## Modification #423 — Quotations: close the two old routes, stamp the date on job-first quotations

- **Date:** 2026-12-23
- **Status:** Code complete — pull and restart the API. No migration.
- **Scope:** API only.

**What changed.**
- `POST /api/quotations` (a quotation with no job card) and `POST /api/quotations/{id}/job-card` (a job card made from a quotation) now answer 409 with a plain message. The screens no longer used them.
- A quotation made from ticked job cards gets today's date (Dubai) from the system, never from the screen. (The old route did this; the new route did not, so it is added there.)
- Tests updated to match.

**Files.** apps/api/src/quotations/routes.ts, apps/api/src/job-cards/routes.ts, apps/api/src/quotation-links/service.ts, tests.

## Modification #422 — Quotations: impact fixes, smaller controls, scrolling list

- **Date:** 2026-12-23
- **Status:** Code complete — pull and restart the API; hard-refresh. No migration.
- **Scope:** Quotations list, pick list and link dialogs, quotation edit, job card link route.

**What changed.**
- The Job cards count on a quotation (and the "unused" filter) now include job-first links.
- The older route `POST /api/job-cards/{id}/quotation-link` is closed: it skipped the customer check, the log and the notification. The pick list and the Link button are the only ways in.
- A quotation made from job cards cannot have its customer name or customer type changed (409). Old quotations linked by hand can still be corrected.
- Buttons, chips, tabs and text in the new pick list, dialogs, Admin bar and Masters tab follow the portal tab size. The Link existing job card and Open buttons in the list are small.
- The Quotations list scrolls inside its own panel (horizontal and vertical), with the header and the Reference column fixed, like the Service job cards list.

**Files.** apps/web/src/index.html, quotation-links.js, packages/db/src/quotations.ts, apps/api/src/quotations/service.ts and routes.ts, apps/api/src/job-cards/service.ts, tests.

## Modification #421 — Quotations: job-first (pick list, linked form, 8th job card page) (part 2)

- **Date:** 2026-12-23
- **Status:** Code complete — same pull, migration (133 from #420), restart and hard-refresh as part 1.
- **Scope:** Quotations (New quotation), job card (8 of 8 page, top strip), notifications. Built from boards 1, 2 and 5 of the approved "Job-first quotation mockup".

**Why.** From now on a quotation is raised from job cards, so the quotation and the job can never drift apart.

**What changed.**
- New quotation opens a pick list. Only Out Warranty jobs in Customer approval pending can be ticked; other jobs are shown greyed with the reason (Ready to quote / Not ready / All open). Jobs of one customer name and type can be ticked together for one combined quotation. A job already quoted is never offered.
- The quotation form keeps its units and charges editor, with a linked-job-cards banner (Remove, Change job cards) and the customer fields locked to the ticked jobs.
- Saving calls `POST /api/quotation-links/create` (quotation.write): one transaction that checks every job again, creates the quotation, links each job (kind "new"), logs each link and writes an audit event.
- A job card with a quotation gets a view-only 8th page with Open quotation and Unlink (if allowed). The top strip also shows Open quotation.
- In Warranty to Out Warranty then opens the pick list with that job ticked.
- Tests: new picker test, integration test for create-from-jobs, older quotation tests updated to go through the pick list; Masters tab selector in the TAT test made exact.

**Files.** apps/api/src/quotation-links/service.ts and routes.ts, apps/api/src/quotations/service.ts (createQuotationWithClient), apps/web/src/app.js, quotation-links.js, index.html, tests/integration/quotation-links.test.ts, tests/e2e/quotation-links.spec.ts and others.

**Needs you:** pull, `npm.cmd run db:migrate` (already done if part 1 was merged first), restart the API, hard-refresh. Give the CCE role quotation_link.link only if the CCE should link old quotations.

## Modification #420 — Quotations: link old quotations to job cards, and no "Create job card" on a quotation (part 1)

- **Date:** 2026-12-23
- **Status:** Code complete — pull, run the migration (`npm.cmd run db:migrate`), restart the API, hard-refresh. Then give the roles their new permissions.
- **Scope:** Quotations list and details, Admin > Masters, notifications. Built from the approved "Job-first quotation mockup" (boards 3, 4, 6, 7).

**Why.** The CCE makes the job card and the technical supervisor makes a separate quotation. The two were never linked, and approved quotations kept showing "Create job card". Quotations are now made from job cards (part 2 follows). Part 1 cleans up the old records and removes the old button.

**What changed.**

- The old "Create job card" button is gone from every quotation. The quotation details show a **Linked job cards** panel instead: each linked job with its status, who linked it and when, **Open job card**, and **Unlink** (only for people with that permission).
- The Quotations list has an **Action** column and a **Job cards** column that shows the linked job numbers, "Not linked" or "No job (old record)". Filter chips: All, Not linked, Linked, No job (old record). The filters run on the server (`linkState`).
- **Link existing job card** (old quotations only): suggested matches by same customer, phone or model, a search for any job card, an optional note. For the record only: no change to charges or status, works for any job status including Delivered and In Warranty. A quotation made from job cards cannot be linked this way.
- **Unlink** needs a reason. Every link, unlink and "no job" mark is kept in the new table `quotation_link_log`.
- **Admin > Masters > Quotation linking** (Admin only): the ON/OFF switch for linking, the three counts, and the switch change log. When it is OFF the Link buttons disappear for everyone; Unlink still works. The quotations screen shows Admin an information bar only.
- Notifications (the bell, last 14 days) for Service Head and anyone with the unlink or manage permission: every link, unlink, switch change and every In Warranty to Out Warranty change.
- One quotation can now hold several job cards (the UNIQUE on `job_card_quotation_links.quotation_id` is dropped). A job card still belongs to one quotation only.
- New permissions: `quotation_link.link`, `quotation_link.unlink`, `quotation_link.manage`. Admin has all three. Roles that hold `service_job_card.approve_closure` (Service Head) get link and unlink. Give the CCE `quotation_link.link` under Roles if you want her to link.
- Migration 133. API: `/api/quotation-links/*`, `/api/quotations/{id}/link-suggestions`, `link-job`, `unlink-job`, `no-job`.
- README: the live database is `jackys_service_portal_staging`.

**Files.** packages/db/migrations/133_quotation_job_link.sql, packages/db/src/quotation-links.ts, apps/api/src/quotation-links/, apps/web/src/quotation-links.js, app.js, index.html, route-catalog.ts, tests/integration/quotation-links.test.ts, tests/e2e/quotation-links.spec.ts.

**Needs you:** pull, run the migration, restart the API, give roles the permissions, hard-refresh. Then link the old quotations (Quotations list, filter Not linked).

## Modification #417 — Leave planner: clearer wording on the bar tooltip

- **Date:** 2026-12-21
- **Status:** Code complete — pull and hard-refresh. No migration, no API restart.
- **Scope:** Leave planner bar tooltip.

**Why.** A past approved leave read "Taken by Vysakh", which looked like Vysakh had taken the leave. "Taken" is the status (the dates are past) and Vysakh is the approver.

**What changed:** The tooltip now reads "1 Nov to 30 Nov 2026 · 30 days · Taken (approved by Vysakh)". Same for Approved and Planned leave.

## Modification #419 — Housekeeping: BUILD_STATUS and AI snapshot test

- **Date:** 2026-12-21
- **Status:** Code complete — documentation and test only. No migration, no API restart.
- **Scope:** `docs/BUILD_STATUS.md`, `tests/integration/ai-ops-snapshot.test.ts`.

**What changed:** BUILD_STATUS.md has a "Since September 2026" summary and the latest baseline. The AI snapshot test now clears job cards before appointments so it no longer fails on a database that already has job cards.

## Modification #418 — Petty cash: printed voucher department name

- **Date:** 2026-12-21
- **Status:** Code complete — pull and hard-refresh. No migration, no API restart.
- **Scope:** Printed petty cash voucher.

**What changed:** The Dept. field on the printed voucher now reads "Jacky's Service Center" instead of "Service".

## Modification #416 — Petty cash: Accounts verifies before Management, and everyone sees where a voucher stands

- **Date:** 2026-12-21
- **Status:** Code complete — pull, run the migration (npm.cmd run db:migrate), restart the API, hard-refresh.
- **Scope:** Petty cash voucher sign-off, notification bell, voucher print.

**Why.** Management (the VP) should approve last, after Accounts has looked at the voucher. The bell also showed nothing when the custodian submitted a voucher.

**What changed:**

1. New order: Receiver (custodian), Dept. Head checks, **Accounts verifies**, Management approves, Accounts releases the funds, custodian confirms the cash. Accounts verifies with the existing release permission, so no role change is needed.
2. New button **Verify voucher (Accounts)** and a new status Verified. The stepper has six steps (Submitted, Checked, Verified, Approved, Released, Received) in two rows of three. Who signs lists six lines. The printed voucher shows Receiver, Dept. Head, Accounts, Management.
3. Reopen also works on a Verified voucher and clears the Accounts verification.
4. The notification bell now follows every step. Everyone who works with petty cash sees one item per voucher in progress: "waiting for you" (counts on the badge) for the person who must act next, and "waiting for (Dept. Head, Accounts, Management, the custodian)" as information for the others. The bell refreshes every minute.
5. A voucher that is already Checked when you update now waits for Accounts to verify. A voucher already Approved goes straight to release.

**Database:** migration 132 (new status and the columns verified_by and verified_at).

## Modification #415 — Petty cash: Accounts is told about a cash difference, and an accepted one can be changed

- **Date:** 2026-12-21
- **Status:** Code complete — pull and restart the API, hard-refresh. No migration.
- **Scope:** Notification bell, email, Month close.

**Why.** Accounts only learned about a difference by opening Month close, and an accepted difference could not be undone if it was a mistake.

**What changed:**

1. When the custodian confirms cash received with a difference, Accounts and Admin (anyone with the release or manage permission) get an item in the notification bell: "Petty cash: cash difference to review". Clicking it opens Petty cash. The item disappears once the difference is accepted or added to the next release.
2. The same people also get an email, when outgoing email is set up on the server (EMAIL_ENABLED and the provider key). Without it only the bell is used.
3. New button **Change to add to next release** on an accepted difference (Month close, Accounts and Admin only). The difference is then carried into the next release. It is refused while another voucher is released and waiting for its cash, and an accepted difference only.

## Modification #414 — Petty cash: a cash difference stays visible and blocks the next voucher, plus tooltips

- **Date:** 2026-12-21
- **Status:** Code complete — pull and restart the API, hard-refresh. No migration.
- **Scope:** Petty cash home, Month close, table tiles.

**Why.** After a 15.00 shortfall was accepted, Cash in hand showed 2,985.00 and the home card read "Spent 15.00", so the 15.00 looked like an expense. Nothing on the voucher said it had been accepted. A second voucher could also be prepared while a difference was still waiting for Accounts.

**What changed:**

1. The cash card now reads "Spent X · Short 15.00 · Owed to staff Y". The short amount is the difference confirmed at receipt, and it stays in the book until Accounts adds it to a later release.
2. The voucher card of a closed voucher says "Difference of -15.00 accepted by (name) on (date)" or "added to the next release".
3. While a received voucher has a difference waiting for Accounts, no other voucher can be prepared (counting and submitting are refused with a message, and the Prepare button is replaced by a note). New expenses can still be entered and stay open. After Accounts accepts the difference or adds it to the next release, the next voucher can be prepared.
4. (i) tooltips: Snap a receipt, Cash in hand (book), Vouchers this month, Accept difference and Add to next release, and the table tiles.

## Modification #413 — Petty cash: up to 2 vouchers a month and a Cash received step

- **Date:** 2026-12-21
- **Status:** Code complete — pull, run the migration (npm.cmd run db:migrate), restart the API, hard-refresh.
- **Scope:** Petty cash home, Month close, voucher print, Admin settings.

**Why.** A month could only have one voucher, and the book showed the float restored the moment Accounts released the money, although the cash can take days to reach the service center.

**What changed:**

1. Admin setting **Vouchers per month** (1 or 2, default 2). Entries not on a voucher yet stay open and go on the next one.
2. New entries are allowed while a voucher waits for approval. Entries on a submitted voucher stay locked until it is reopened.
3. New last step **Received**. After Accounts releases, the custodian opens **Confirm cash received**, enters the date, the float top-up and the staff reimbursement counted, and a note.
4. If the amounts differ the note is required. The book balance follows what was really received, and the voucher shows a difference.
5. Accounts and Admin see the difference in Month close and choose **Accept difference** or **Add to next release**. A carried difference is added to the next release.
6. Cash in hand and Owed to staff change only after the cash is confirmed. Until then the home screen shows what is on the way from Accounts.
7. Who signs now follows the real order: Receiver, Dept. Head, Management, Accounts, Cash received.
8. Voucher numbers now end with the voucher number of the month (PCV-2026-12-1). Existing vouchers become number 1. Print voucher prints only the entries of that voucher.

**Database:** migration 131 (additive). Existing entries of submitted months are placed on that month's voucher.

## Modification #412 — Petty cash: separate permission to release the funds

- **Date:** 2026-12-21
- **Status:** Code complete — pull, run the migration (npm.cmd run db:migrate), restart the API, hard-refresh.
- **Scope:** Petty cash voucher sign-off, Roles & permissions.

**Why.** One permission (approve) controlled both Approve voucher (Management) and Release funds (Accounts), so an Accounts user could also approve a voucher.

**What changed:**

1. New permission `petty_cash.release` (Petty cash: release the funds after Management approval). Only it shows the Release funds (Accounts) button and allows the release.
2. `petty_cash.approve` now only approves (description updated).
3. Migration 130 gives `petty_cash.release` to every role that already has `petty_cash.approve`, so nothing stops working. Then untick Approve and tick Release on the Accounts role; the Management role keeps Approve.
4. A user with only Release can open Petty cash and upload the signed scan.

## Modification #411 — Petty cash: voucher print no longer adds the receipt pages

- **Date:** 2026-12-21
- **Status:** Code complete — pull and hard-refresh. Front end only, no migration.
- **Scope:** Records > Petty cash > Print voucher.

**Why.** The original invoices and receipts are handed to Accounts with the voucher, so printing a copy of each attachment after the voucher is not needed.

**What changed:**

1. Print voucher now prints the voucher only. The attachment pages are gone.
2. The Settlement table still shows how many attachment files there are, and the footer says the originals go to Accounts with the voucher.
3. Accounts can still open any receipt from its entry (Open receipt) and print it from the browser.

## Modification #410 — Weekly ROI email: wider Remarks / Next Action, Status on one line

- **Date:** 2026-12-19
- **Status:** Code complete — pull and hard-refresh. Front end only, no migration.
- **Scope:** The email built by Send weekly ROI (Copy formatted email and the .eml draft); Result and Objective tables.

**Why.** In Outlook the Objective Status pill ("In Progress") wrapped onto two lines, and the Remarks / Next Action columns were narrower than needed.

**What changed (approved mockup "ROI email column widths mockup"):**

1. Result table: Task Description 25% (was 32%), Priority 70, Status 104 (was 96), % 52; Remarks / Next Action takes the rest.
2. Objective table: fixed widths for Task Description 25% (was 30%), Priority 70, Target 92, Status 104, Due 58; Next Action takes the rest. Before, Target, Status and Due had no width and Outlook squeezed Status.
3. Pill text (Status, Priority, kind) uses non-breaking spaces so it cannot wrap in Outlook.

## Modification #409 — Send weekly ROI: new look for the left pane (approved mockup option B)

- **Date:** 2026-12-19
- **Status:** Code complete — pull and hard-refresh. Front end only, no migration.
- **Scope:** Tasks and Revenue dashboard > Send weekly ROI dialog (left pane only; the preview and the email are unchanged).

**Why.** The left pane looked crowded: checkboxes centred in a wide cell with wrapped labels, and four stacked full-width buttons.

**What changed:**

1. Four numbered steps: Week, Recipients, Message and What to include. One step is open at a time (Recipients on opening); a closed step shows a green tick and a one-line summary with an Edit link.
2. To and Cc are removable address chips. Type or paste addresses and press Enter, a comma or a semicolon; a wrong address turns red. Behind the chips the same To and Cc lists are used as before.
3. Greeting and Opening note sit side by side, with the Signature under them.
4. Management Summary, Customer care activity and Field operations are tick tiles with a one-line note. Units pending to collect is a small field on the same step.
5. Copy formatted email, Outlook draft (.eml) and Mail app (text) are one row at the bottom, always visible; Save recipients and signature as my defaults is a link under them.
6. The help sentences (nothing is sent from the portal; type the pending units each week) are (i) tooltips. Font sizes are the existing ones.

## Modification #408 — Send weekly ROI: Copy, Download and Open mail buttons visible again

- **Date:** 2026-12-19
- **Status:** Code complete — pull and hard-refresh. Front end only, no migration.
- **Scope:** Tasks > Send weekly ROI dialog.

**Problem.** In the Send weekly ROI dialog the Copy formatted email and Download Outlook draft (.eml) buttons were pushed out of view to the left, and only the last buttons showed.

**Cause.** Modification #402 (Linked tasks) added a rule that lays the buttons of small dialogs out in one row. The ROI dialog shares the same button-bar class, so its four buttons were forced into one row too wide for the panel.

**Fix.** The ROI dialog's button bar is marked as stacked, so its four buttons are one under another again, exactly as before #402. The other dialogs (Link, Import and the rest) keep the one-row bar.

## Modification #407 — Petty cash: look and feel matched to the approved mockup

- **Date:** 2026-12-18
- **Status:** Code complete — pull, restart the API, hard-refresh. Front end only, no migration.
- **Scope:** Records > Petty cash (all views), the voucher print and Admin > Masters > Petty cash.

**Why.** The built screens were checked side by side against the approved mockup boards and differed in many small ways.

**What changed:**

1. Cards home: green cash bar, to-do line with a "Fix now" link, filled grey filter chips, "Dec" date tile, 4-step filled voucher stepper (Draft, Checked, Approved, Released).
2. Add expense: three side-by-side steps (receipt, what you bought, who paid) with a done/active look, and Save inside step 3. Label "Total on the bill (AED)".
3. Table view: breadcrumb, title "Petty cash book", Download .xlsx, Month voucher, oldest entry first, dark rule above the total, footnote sentence.
4. Month close: title "December close (Service Head and Admin)" with a status chip, filled step circles, TRN wording, Prepare voucher button, sign-off wording, and an Admin settings panel.
5. Voucher print: footer at the bottom of page 1 (printed date, page count), "For accounts use only" underlines and stamp box, each attached receipt on its own page.
6. Settings: two-column layout, regular-weight inputs, amounts with commas, permissions note.

**Kept on purpose (not in the mockup):** view switch and month arrows, Snap a receipt, Date / Description / Invoice no. fields, Largest single expense row, editable categories with Active tick, Print voucher and Upload scan buttons.

## Modification #406 — Leave planner: users with a login add and change their own leave

- **Date:** 2026-12-18
- **Status:** Code complete — pull, run the migration (npm.cmd run db:migrate, migration 129, wording only), restart the API, hard-refresh.
- **Scope:** Records > Leave planner, permission "Leave planner: see your own leave" (leave_planner.self).

**Why.** A user with a login and only the own-leave tick could see his row but not add leave (adding needed the permission that lets a person add for everyone).

**What changed:**

1. A user with leave_planner.self, whose Service staff record is linked to his login, can add and change his own leave: Add my leave button, click an empty space in his own row, click his own bar. He cannot add or change anyone else's.
2. His leave is saved as Planned. Only an approver approves it. If it goes past the role limit or the days left, he cannot save it; an approver must, with a reason (same rule as before).
3. He can change or cancel his own Planned leave. Approved leave is still changed only by an approver, with a reason.
4. The other permissions are unchanged: read is view-only, write adds for anyone, approve and manage as before. A user who has write keeps adding for everyone.
5. The permission wording in Roles & Permissions now says he can add his own leave.

**Needs to work.** The staff member must be linked to the login in Admin > Masters > Service staff (Portal login).

**Data / API.** Migration 129 changes one permission description only. No new tables. Routes accept the own-leave permission for check, create and update; the service allows only his own row.

**Tests.** tests/integration/leave-planner.test.ts and tests/e2e/leave-planner.spec.ts, passing.

## Modification #405 — Petty cash for the service center

- **Date:** 2026-12-18
- **Status:** Code complete — pull, run the migration (npm.cmd run db:migrate, migration 128), restart the API, hard-refresh, give the new permissions to the roles, then in Admin > Masters > Petty cash set the float, custodian and categories.
- **Scope:** New page Records > Petty cash and a new tab Admin > Masters > Petty cash. Mockup "Petty cash mockup" approved 18 Dec (Option B cards with Option A as a Table view).

**Why.** There was no petty cash record. Staff buy spare parts with their own money and are reimbursed later on a paper voucher. Management will give the service center a float (AED 2,000 or 3,000, not confirmed), and the service center reports its spending at month end.

**What changed:**

1. **Expenses with proof.** Every expense needs its invoice or receipt attached (PDF or photo). If the bill has a supplier TRN it is entered (15 digits). With a TRN the 5% input VAT is worked out (total / 21); with no TRN the entry shows "No TRN, no VAT claim".
2. **Two ways to pay.** From the float, or from the staff member's own money (name required). Own-money entries are listed as owed to staff until the voucher is released.
3. **Cards home (Option B).** Cash in hand, a to-do strip, filter chips (All, Float, Own money, Missing receipt), the expense cards and the voucher progress. A Table view switch shows the same month as a table with the totals tiles.
4. **Add expense in 3 steps.** Receipt, what was bought, who paid. Save stays off until all three are done. An expense above the largest single expense (default AED 500) needs a note for Management.
5. **One monthly voucher (PCV-YYYY-MM).** Draft, Submitted, Checked (Dept. Head), Approved (Management), Released (Accounts). Submit needs every entry to have a receipt and the counted cash entered (with a reason if it differs from the book). Entries lock on submit; an approver can reopen with a reason. The signed scan can be uploaded.
6. **Voucher print** in the same style as the quote and job card prints: Jacky's header, details, expense table with DHS and FILS, total in words, settlement, the four signature lines (Dept. Head, Receiver, Accounts, Management), the For Accounts Use Only box with A/c. Head, Dept., Amount and stamp, then the attached invoice images.
7. **Admin settings.** Float, low cash alert, custodian, largest single expense, and the categories with their A/c. Head (names to be given by Accounts).
8. **Download .xlsx** of the month.
9. **Five new permissions** (all given to Admin): petty_cash.read, .write (custodian), .check (Dept. Head), .approve (Management and Accounts steps), .manage (settings).

**Assumptions taken (tell me if any should change):** page is under Records; five default categories (Spare parts, Tools and consumables, Fuel and parking, Courier and transport, Other); float amount is an Admin setting; A/c. Head names are blank until Accounts gives them.

**Data / API.** Migration 128 (petty_cash_settings, categories, vouchers, expenses, files, five permissions), additive only. Routes under /api/petty-cash; receipt downloads use signed links.

**Tests.** tests/integration/petty-cash.test.ts and tests/e2e/petty-cash.spec.ts, passing.


## Modification #404 — Annual leave planner for the service center staff

- **Date:** 2026-12-18
- **Status:** Code complete — pull, run the migration (npm.cmd run db:migrate, migration 127), restart the API, hard-refresh, then give the new permissions to the roles.
- **Scope:** New page Records > Leave planner, and a new tab Admin > Masters > Service staff. Mockup "Annual leave planner mockup" approved 18 Dec.

**Why.** Staff take leave their own way and clash (two helpers or two technicians off together). Every person is entitled to 30 days of paid leave a year. The Service Head plans at the start of the year and approves.

**What changed:**

1. **Yearly planner.** Staff grouped by team role, months across, a bar for each leave (Planned dashed, Approved solid, Taken grey), and Entitled, Planned and Left for each person. Year switch, team role filter, Download .xlsx and Add leave.
2. **Add leave on behalf of staff.** Anyone with the add and change permission enters leave for any staff member. Click an empty space in a row to start with that date, click a bar to edit, approve or cancel.
3. **Clash rule, limit per team role.** On any day, the number of other people of the same team role who are off must stay below the limit (default 1 for every role, changed in Masters > Service staff > Role limits). Management has no limit.
4. **Over the limit or over the days left.** Shows a red warning with who is already off and when. Only a user with the approve permission can go ahead, and a reason is required. The leave is saved as approved, marked "past the limit" with the reason, and written to the activity log.
5. **Calendar days.** Both the first and last day count. Leave across New Year is split by year for the balance. Taken is worked out automatically (approved and the end date has passed, Dubai time).
6. **Service staff master (new list).** Everyone in the service center, with or without a login. Optional link to a portal login and to a technician record. The Technician master and the user logins are not changed. Management staff can be marked hidden.
7. **Who sees what.** Admin and users with Manage see everyone. Users with See leave planner see everyone except hidden management rows. Users with Own leave only see just their own row.
8. **Approved leave can only be changed or cancelled by an approver, with a reason.** The same person cannot be booked twice on the same days.
9. **Five new permissions** (all given to Admin): leave_planner.read, .self, .write, .approve, .manage.

**Defaults taken (tell me if any should change):** leave year is the calendar year, no carry-over, annual leave only (no sick or unpaid), and HR means any role given the approve permission.

**Data / API.** Migration 127 (service_staff, leave_role_limits, staff_leaves, five permissions), additive only. Routes under /api/leave.

**Tests.** tests/integration/leave-planner.test.ts and tests/e2e/leave-planner.spec.ts, passing.

## Modification #403 — Click-to-sort column headings in the Tasks list

- **Date:** 2026-12-18
- **Status:** Code complete — pull, restart the API, hard-refresh. No migration.
- **Scope:** Tasks tab, List view only. Board, Timeline, Archive and the weekly ROI email are unchanged.

**Why.** Every other tab sorts when a column heading is clicked; the Tasks list did not. Mockup "Tasks sort mockup" approved 18 Dec.

**What changed:**

1. **Same look and behaviour as the other tabs.** Click a heading to sort, click again to reverse. A faint arrow shows on each sortable heading and turns into a navy up or down arrow on the active one.
2. **Columns.** Item, Priority, Start, Due, Progress and Remarks / next action. The tick box and the edit column do not sort.
3. **Order rules.** Priority sorts Urgent, High, Medium, Low on the first click. Dates sort by real date (31 Dec 2026 before 31 Jan 2027). Blank dates and blank remarks always go last, in both directions.
4. **Inside each status group.** Not started, In progress and Completed each sort on their own and keep their order. A linked group stays together under its violet header and sits where its first task lands.
5. **Remembered.** The chosen column and direction are kept on that screen (browser preference `tk-sort`), like the Group and Linked-only toggles.

**Data / API.** None.

**Tests.** tests/e2e/tasks-sort.spec.ts (sort, reverse, blanks last, priority order, per-group, remembered) plus the linked-tasks and task-record-link specs, all passing.

## Modification #402 — Linked tasks in the Tasks tab

- **Date:** 2026-12-18
- **Status:** Code complete — pull, run `npm run db:migrate` (migration 126), restart the API, hard-refresh.
- **Scope:** Tasks tab (List, Board, Timeline), New item panel, Edit item panel. Weekly ROI email and Archive are unchanged.

**Why.** Management asked for a way to show that two tasks are related (for example "Orion issues Related to S/N and invoice validation" and "ORION to have mandatory changes from CSOIN → DN") without merging them, so users stop getting confused by similar tasks.

**What changed:**

1. **A link only relates two tasks.** Both stay separate: each keeps its own owner, status, priority, dates, progress and remarks. Completing, archiving or deleting one never changes the other (deleting a task only removes its link).
2. **List.** Once any task is linked, a bar above the list shows "Linked only", "Group linked tasks together" (both off by default) and "2 of 12 tasks are linked". With grouping on, the linked tasks of a status group sit under one violet header "Linked tasks · 2" (with who linked them, when, and Edit links) and a violet edge on their rows. With grouping off, a small violet chip under the title reads "Linked: <other task>". A link button at the end of each row opens the Link dialog.
3. **Board and Timeline.** Board cards and Timeline names show a small violet "Linked" dot, and Timeline bars of linked tasks get a violet outline. Nothing else on those two views changed.
4. **Link dialog.** Shows both tasks stay separate, "Linking from", the tasks linked now (with Unlink), a search by title (or owner for Administrator) and the tasks that can be linked. Administrator can also "Assign the linked task to" a user (default: keep the current owner); the new owner then sees a small "Assigned by" note. Nothing else about the task changes.
5. **Who can link.** An Administrator can link any two tasks. Anyone else can link only tasks he created and that are assigned to him, and sees only those in the dialog. Only the person who made a link, or an Administrator, can unlink it. Only an Administrator can assign.
6. **Similar tasks hint.** While a new task title is typed, open tasks with words in common (3+ letters, or capital codes like DN) are listed under the title with "Matched on: ...". "Link" joins the new task to that one when it is added; "Ignore and keep adding" hides the hint. Nothing is linked unless Link is pressed.

**Data (additive).** Migration 126 adds roi_task_links (one row per pair, unique), and two nullable columns on roi_tasks: created_by_profile_id (existing tasks are set to their owner) and assigned_by_profile_id. No existing task is otherwise changed.

**API.** GET /api/roi/tasks now returns `links`, `createdByProfileId`, `assignedByName` on each task. New: GET /api/roi/tasks/similar, GET /api/roi/tasks/{id}/linkable, POST /api/roi/tasks/{id}/links, DELETE /api/roi/tasks/{id}/links/{otherId} (audited as roi.task_linked / roi.task_unlinked).

**Tests.** tests/integration/roi-task-links.test.ts (rules, assign, unlink, delete, similar hint) and tests/e2e/linked-tasks.spec.ts (List grouping, Board and Timeline dot, dialog for Administrator and normal user, hint).

**Files.** packages/db (migrations/126_roi_task_links.sql, src/roi-tasks.ts), packages/contracts, apps/api/src (roi-tasks/service.ts, routes.ts; api/route-catalog.ts), apps/web/src (tasks.js, app.js, index.html), tests, modification.md.

**Needs you:** pull, `npm run db:migrate`, restart the API, hard-refresh. Open Tasks, press the link button on a task, link two tasks, then turn on "Group linked tasks together".

## Modification #401 — Model no. (item code) and Purchase date boxes no longer drop lower than their neighbours

- **Date:** 2026-12-17
- **Status:** Code complete — pull, hard-refresh (front end only, no migration, no API restart).
- **Scope:** every form that shows the green "auto-filled" badge on a label or the "warranty days left" pill (Service job card Product step, walk-in job card, new request, quotation, inspection, Delivery + Installation New job).

**What changed:**
1. **The cause.** In a narrow column the label "Model no. (item code)", its (i) tooltip and the "auto-filled" badge do not fit on one line. The badge wrapped to a second line, so that label row became taller and the Model no. box sat lower than Item description and Brand.
2. **The fix.** Each field that carries the badge now measures its own width. When the column is narrow (about 255 px or less) the badge shows as a small green tick instead of the words, so every label row stays one line high and the boxes line up. In a wide column nothing changes: the full "auto-filled" badge shows as before.

3. **Purchase date.** The green "364 warranty days left" pill sat inside the Purchase date label; once a date was entered it wrapped to a second line and pushed the date box lower than Serial number. The pill now sits under the date box (like the "Default for this group" hint under Service type), so the label row never changes height.

**Not changed:** font sizes, colours, the (i) tooltip text, and the layout of every other field.

**Files.** apps/web/src/index.html

**Needs you:** pull, hard-refresh, open Create service job card from a completed appointment and check that Item description, Model no. and Brand line up. Try a smaller browser window or a higher Windows display scale to see the tick badge.

## Modification #400 — Turnaround time on the Dashboard: On hold board, Turnaround by stage, Excel report (part 2 of 2)

- **Date:** 2026-12-16
- **Status:** Code complete — pull, restart the API, hard-refresh (no migration).
- **Scope:** Dashboard > Overview and Board, Reports > Service Job Cards.

**What changed:**
1. **Dashboard tiles (built to the approved Option 2 board).** Six tiles in one strip: Open cases, Appointments today, Awaiting job card, Late cases (now "Over 5 working days in WIP"), **On hold** (new, purple, clock paused, shows how many are over the hold limit) and Average TAT (on-time %, last 30 days, and how many migrated jobs were left out).
2. **Turnaround by stage** replaces the Case pipeline: Appointments (green up to 3 days, red above), Job cards in WIP (green up to 3, amber 4 to 5, red above 5) and On hold (green up to 5, red above), in working days. Targets come from Admin > Masters > TAT.
3. **On hold: follow up and close.** Longest waiting first, with filter chips (All, Customer approval pending, Spare pending), the date it went on hold, days on hold, the last Status remark, and the actions Record approval / Spare received (opens the date and remark pop-up, then moves the job to WIP) and Follow up (opens the job card). Shows 5 rows, Show all for the rest.
4. **Board tab.** Same engine: ages are working days from the visit date (walk-ins from the job card), held cards read "On hold", migrated jobs carry a Migrated tag, and the KPI and legend wording explain the rules.
5. **Migrated jobs** (the 34 of 19 Nov and the 8 of 14 Dec once marked in Admin) stay out of the averages, Late counts and on-time %.
6. **Excel report** (Reports > Service Job Cards): the TAT (days) column uses the same engine (working days, only WIP counts); new columns **Days on hold** and **Migrated**.

**Not changed:** the pills and hours filter in the Job cards list (job-card-tat.js), the hours TAT in the job-card export, and the appointment report TAT. No board covers them; say if you want them moved onto the same engine.

**Files.** packages/db (tat-jobs.ts new, dashboard-board.ts), apps/api/src/reports (definitions.ts, service.ts), apps/web/src (app.js, index.html), tests/integration/tat-dashboard.test.ts, tests/e2e/tat-dashboard.spec.ts, modification.md.

**Needs you:** pull, restart the API, hard-refresh. Open the Dashboard and compare with the Option 2 board; then Admin > Masters > TAT > mark the two bulk days as migrated and watch Average TAT and Late cases change.

## Modification #399 — Turnaround time (TAT) on working days: engine, status-change question, Admin tools (part 1 of 2)

- **Date:** 2026-12-16
- **Status:** Code complete — pull, run the migration (npm.cmd run db:migrate, adds 125), restart the API, hard-refresh.
- **Scope:** Job cards (status change), Admin > Masters > TAT, reschedule history. The Dashboard tiles, the On hold board and the report columns follow in part 2; until then the Dashboard and the Excel report still show the old TAT.

**What changed:**
1. **TAT engine.** One clock per job, working days only (Sundays and the public holidays in Admin are skipped). Only time in WIP counts. Spare pending and Customer approval pending pause the clock (counted separately as days on hold); BER, Rejected, Repair Completed and Cancelled stop it. Scheduled jobs start at the appointment visit date, walk-ins at job card creation; a reschedule restarts the clock.
2. **Question when a job leaves a pending status.** Moving a job out of Spare pending or Customer approval pending now opens the Option 2 pop-up: status pills, the date it really happened (from the day it went on hold up to today; quick buttons Today, Yesterday, Pause start), a required remark and a note showing from which day the clock restarts and how many working days on hold are not counted. Customer decision (Rejected or Cancelled) has an Outcome switch. Footer: Cancel, Save and continue. The Customer approval to WIP case also asks how the customer approved, as before. The date, remark and who entered it are saved as history, and a line is added under Service rendered. Moving between the two pending statuses asks nothing. The server refuses the change without a date and remark.
3. **Admin > Masters > TAT** (built to the approved Option 2 mockup: two columns, colour bars, weekday buttons, holiday chips, Choose / Preview / Apply steps with the before and after effect). Targets (appointments green up to 3 days; job cards green up to 3, amber up to 5, red above; on hold green up to 5), the weekdays and public holidays that never count (UAE National Day 2 to 3 Dec 2026 and New Year 1 Jan 2027 are pre-loaded), **Mark migrated jobs** (choose the bulk days, preview the effect on the 30-day average, apply, or remove the mark) and a list of dates typed 3 or more days back.
4. **Reschedule history.** Every reschedule keeps the earlier visit date (migration 125 table appointment_visit_dates).
5. Migration 125 also adds the migrated flag on job cards and the TAT events table.

**Not changed yet:** the Dashboard Average TAT, Late cases and the Excel TAT column (part 2).

**Files.** packages/db (tat-engine.ts, tat.ts, appointments.ts, job-cards.ts, migrations/125_tat_working_days.sql), packages/contracts, apps/api/src (job-cards/service.ts, tat-admin.ts, routes.ts; api/route-catalog.ts, openapi.ts), apps/web/src (app.js, index.html), tests (unit/tat-engine, integration/tat-pending-exit, tat-admin, customer-approval-flow; e2e/phase5-records), modification.md.

**Needs you:** pull, run the migration, restart the API, hard-refresh. Open Admin > Masters > TAT, tick the two bulk days (19 Nov and 14 Dec), press Preview and check the numbers before Mark as migrated.

## Modification #398 — Out Warranty note keeps its italic when the email is copied

- **Date:** 2026-12-15
- **Status:** Code complete — pull, hard-refresh (front end only, no API restart or migration).
- **Scope:** Appointments > Send message > Copy (email wording).

**What changed:** Copy on an Out Warranty email put plain text on the clipboard, so pasting into Outlook lost the italic and the smaller size of the Note. Copy now also puts rich text (HTML) on the clipboard: the Note pastes italic at 10 pt, everything else as normal 11 pt Calibri text, with a blank line between paragraphs (Outlook drops paragraph margins, so real blank lines are used). Plain-text targets still get the same text. WhatsApp copy, In Warranty messages and the subject copy are unchanged.

**Files.** apps/web/src/app.js, tests/e2e/appointment-day-messages.spec.ts, modification.md.

**Needs you:** pull, hard-refresh. Open an Out Warranty appointment > Message > email Copy, paste into a new Outlook message and check the Note is italic and smaller.

## Modification #397 — Out Warranty note in the customer appointment messages

- **Date:** 2026-12-15
- **Status:** Code complete — pull, restart the API, hard-refresh (no migration).
- **Scope:** Appointments > Send message (email preview, WhatsApp, Copy).

**What changed:** For **Out Warranty** jobs only, the customer messages (appointment booked and rescheduled) now end with a small italic note before "Kind regards": *Note: As this product is out of warranty, we will share a quotation with you for approval before any repair work begins. An inspection fee of AED 60 (inclusive of VAT) applies only if you choose not to proceed with the repair.* The AED amount is read from the Rate card line **OOW inspection**, so a price change there shows in the next message; if that line is missing the note says "A standard inspection fee" with no amount. In the preview the note shows italic and slightly smaller; WhatsApp gets it between underscores (italic in WhatsApp); Copy copies it. In Warranty jobs and the technician message are unchanged.

**Files.** apps/api/src/appointments (messages.ts, service.ts), apps/web/src (app.js, index.html), tests/unit/appointment-messages.test.ts, tests/integration/appointment-messages.test.ts, tests/e2e/appointment-day-messages.spec.ts, modification.md.

**Needs you:** pull, restart the API, hard-refresh. Open an Out Warranty appointment > Message, check the email preview, the WhatsApp wording and Copy; then an In Warranty one, which should look as before.

## Modification #396 — Reports > Clubbed jobs

- **Date:** 2026-12-15
- **Status:** Code complete — pull, restart the API, hard-refresh (no migration).
- **Scope:** Service Revenue Dashboard > Reports.

**What changed:** A new **Clubbed jobs** button in the Reports row (after Channel & sales) lists every clubbed invoice (one invoice, more than one salesman) with the charge the invoice makes once and how it was split. It follows the Year, Month, Week and Job type filters. Each invoice is one line (date, customer, job type, number of salesmen, invoice revenue, shared charge, each share) and starts collapsed; clicking it opens each salesman with his own lines, his share and what he is credited for the invoice. The credited amounts add up to the invoice revenue. **Download this view (.xlsx)** gives one row per salesman per clubbed invoice, so finance can filter or pivot. It only lists what By Salesperson already credits; no figure changes.

**Files.** apps/api/src/revenue-dashboard (clubbed-jobs.ts, clubbed-export.ts, service.ts, routes.ts), apps/api/src/api/route-catalog.ts, packages/db/src/revenue-dashboard.ts, apps/web/src (app.js, index.html), tests/integration/clubbed-jobs-report.test.ts, tests/e2e/clubbed-jobs-report.spec.ts, modification.md.

**Needs you:** pull, restart the API, hard-refresh. Open Reports > Clubbed jobs, pick the month, open an invoice and check the split.

## Modification #395 — Freezers follow the fridge rule by capacity (preview first)

- **Date:** 2026-12-15
- **Status:** Code complete — pull, run migration 124, restart the API, hard-refresh. Nothing changes until you press Apply.
- **Scope:** Service Revenue Dashboard > Rate card > Fridge pricing; Delivery & Installation items; Stock Master capacity.

**What changed:**
- Freezers (item group FREEZER) are priced with the same capacity rule as fridges: 500 L and under, only unit = market rate; 1 to 10 units on an invoice of 2 or more = base; above 10 = second tier; over 500 L = market for the only unit, otherwise special rate. Plug 10 on top. Size is read from the capacity (litres) exactly as for fridges; no litres means 400 L and the item is listed in Stock Master > Fridge capacity.
- No switch on the rule itself. The card is now "Fridge & freezer pricing" with an "Applies to: Fridge, Freezer" strip and an (i) note.
- **Freezers preview** (Rate card > Fridge pricing): lists each freezer invoice with today's figure, the figure under the fridge rule and the difference, plus a total. Nothing is saved. **Apply to freezers** switches them over and recalculates every figure (migration 124, column `freezers_follow_fridge`, off by default).
- Delivery & Installation items: fridge and freezer lines show a small "Fridge rule" chip in the Group cell with the reason as a tooltip. New and re-priced jobs use the rule once Apply is pressed.
- The market and special rates still come from the D+I Pricing Master; no master was changed.

**Files.** packages/db/migrations/124_freezers_follow_fridge.sql, packages/db/src (category-mappings, di-jobs, revenue-rate-overrides, stock-master), apps/api/src/revenue-dashboard (fridge-scenario, service, routes), apps/api/src/api/route-catalog.ts, apps/web/src (app.js, index.html), tests/unit/freezer-fridge-rule.test.ts, tests/e2e/fridge-logic-switch.spec.ts, modification.md.

**Needs you:** pull, run migration 124, restart the API, hard-refresh. Open Rate card > Fridge pricing > Freezers preview, check the total, then Apply.

## Modification #394 — Step layouts: a wide table no longer widens the page

- **Date:** 2026-12-15
- **Status:** Code complete — pull and hard-refresh (front end only).
- **Scope:** Delivery & Installation New job (and every form on the side-rail layout).

**What changed:** In a narrower window (about 1,150 px or less, or a zoomed browser) the Items table pushed the whole page wider, so the page scrolled sideways, the header and sidebar shifted and the step rail overlapped the menu. The step area can now shrink, so only the table scrolls inside its own box and the page stays put.

**Files.** apps/web/src/index.html, tests/e2e/form-workflow.spec.ts, modification.md.

**Needs you:** pull and hard-refresh.

## Modification #393 — Fridge pricing New logic / Old logic switch is a proper pill again

- **Date:** 2026-12-14
- **Status:** Code complete — pull and hard-refresh (front end only).
- **Scope:** Service Revenue Dashboard > Rate card > Fridge pricing.

**What changed:** The New logic / Old logic switch had a white card with a border around each option (generic label styling), so it did not look like a pill. The options are plain again inside one grey pill, with the active one in green. No behaviour change.

**Files.** apps/web/src/index.html, modification.md.

**Needs you:** pull and hard-refresh.

## Modification #392 — Closed (Delivered) jobs open as the step layout, read-only

- **Date:** 2026-12-14
- **Status:** Code complete — pull and hard-refresh (front end only, no migration, no API restart).
- **Scope:** Service job cards, Job card tab of a Delivered job.

**What changed:**
1. A Delivered job now opens on the Job card tab in the same step layout as the job card form (Admin > Form layouts, "Service job card"), read-only, instead of the long page. If Admin has chosen a layout for "Service job card: view tab" that choice is used.
2. Users who cannot edit a Delivered job just see the steps (the separate "Step view" tab is gone). Admin (and anyone allowed to edit closed jobs) keeps the "Edit job" tab, which opens the editable form.
3. If the job card layout is set to Classic, nothing changes.
4. The Quotation panel is no longer shown on a closed job that has no quotation.

**Files.** apps/web/src/app.js, tests/e2e/form-workflow.spec.ts, modification.md.

**Needs you:** pull and hard-refresh.

## Modification #391 — Job list scrolls inside its panel; Awaiting schedule jobs card matches the others

- **Date:** 2026-12-14
- **Status:** Code complete — pull and hard-refresh (front end only, no migration, no API restart).
- **Scope:** Service job cards list, Dashboard.

**What changed:**
1. The Service job cards list has its own scroll panel (up and down, left and right, bars on the right and bottom). The header row stays on top and the checkbox and Reference columns stay on the left, so a job can be chosen without scrolling the page.
2. Columns are slightly narrower (less side padding, narrower Customer column). Font sizes are unchanged.
3. Dashboard: Awaiting schedule jobs now has the same card look as the other cards (round calendar icon, no maroon top bar). The 2-day and 3+ day tiles keep their yellow and red tint.

4. Column heading sorting (the up/down arrow on each heading) now works on the Service job cards list. It had been switched off there since the sticker tick boxes were added, because the sorter skipped any table with an input in a row. The tick box column no longer blocks it. The Sticker column is not sortable.

**Files.** apps/web/src/index.html, apps/web/src/app.js, tests/e2e/job-list-sort.spec.ts, modification.md.

**Needs you:** pull and hard-refresh.

## Modification #390 — Job card and quotation link; walk-in "Waiting for collection"

- **Date:** 2026-12-14
- **Status:** Code complete — pull, run migration 123, restart the API, hard-refresh.
- **Scope:** Service job cards, Quotations, job card list. Requested by Gelloyd.

**What changed:**
1. **Quotation from a job card (job first).** An Out Warranty job card gets a Quotation panel with "Create quotation". The new quotation opens prefilled from the job (customer, contact, model, serial, complaint). When it is saved it is linked to the job card. One quotation per job card, one job card per quotation.
2. **Warranty rule.** A quotation is only for Out Warranty jobs. For an In Warranty job the user is asked "Change to Out Warranty?" and the service charge is then taken from the Rate card. Only Admin or Service Head can confirm; others are told to ask them. The change is audited.
3. **Chips.** The job list and the job card show: "Waiting for PO approval" (quotation Pending and job Customer approval pending), a glowing "Quotation approved" (record how the customer approved, then set WIP), "Quotation rejected" (nothing moves; set BER or Rejected yourself). Click the reference to open the quotation. The quotation page shows the linked job card.
4. **Waiting for customer collection (walk-in jobs only).** A walk-in job at Repair Completed and not Delivered shows "Waiting for collection" with days waiting, a new status filter and a "Customer contacted" column. New follow-up box: "Customer contacted on" (with "Contacted today") and who recorded it.
5. **Status remark** on the job card (what is awaited, for example the LPO), with a tooltip on Job status: "Waiting for the customer's approval (PO, quote or other). Check the remarks for what is awaited."
6. The job list search also finds the linked quotation reference.

**Not changed:** existing jobs, quotations, billing, TAT and revenue figures. Quotation-sourced and scheduled jobs behave as before. Old walk-in jobs that are Repair Completed and not Delivered now show the new label.

**Database:** migration 123 adds table job_card_quotation_links and columns customer_contacted_on / by, status_remark, repair_completed_at (stamped by a trigger, backfilled).

**Tests:** tests/integration/job-quotation-link.test.ts; tests/e2e/job-quotation-link.spec.ts.

**Files.** packages/db/migrations/123_job_quotation_link.sql, packages/db/src/job-cards.ts, apps/api/src/job-cards/{service,routes}.ts, apps/api/src/api/route-catalog.ts, apps/web/src/app.js, index.html, tests, modification.md.

**Needs you:** pull, run migration 123, restart the API, hard-refresh.

## Modification #389 — Model service types: no review for the group default; Approve wording

- **Date:** 2026-12-14
- **Status:** Code complete — pull, restart the API, hard-refresh (no migration).
- **Scope:** Admin > Model service types, job card, walk-in.

**What changed:**
1. **Default type, no review.** A model takes the default type of its main group (MDA = MDA Standard, SDA = SDA). Nothing is stored and nothing goes to the bell or the review list. The job card and walk-in show "Default for this group".
2. **Review only when needed.** A request is raised only when a user saves a job with a type different from the type on file or the group default (shown as "Type changed", compared with "Group default"), or when the model has no default (not MDA / SDA), which stays a "New model".
3. **Approve once.** After Approve the model keeps that type and never comes back. Approving also closes other waiting requests for the same model and type. A changed type applies to that job only until approved; jobs are never blocked.
4. **Wording.** "Verify / Verified" is now "Approve / Approved" on the screens and messages. "Master today" is now "Type on file". The Change dropdown starts on the requested type. Stored values are unchanged.
5. **One-time clean-up.** A banner on To review lists the waiting requests that only use the group default (preview first), then "Close N requests" closes them. They stay in History as "Default type of the main group, no review needed". "Leave them for now" does nothing.

**Tests:** service-type-review integration (default type raises nothing, changed type raises a change against the default, sibling requests close on approve, clean-up closes only default-type requests); service-type e2e (Approve label, Type changed, clean-up banner).

**Files.** apps/api/src/job-cards/service.ts, apps/api/src/service-types/{service,routes}.ts, apps/api/src/api/route-catalog.ts, packages/db/src/model-service-types.ts, apps/web/src/app.js, index.html, tests, modification.md.

**Needs you:** pull, restart the API, hard-refresh. Then open Admin > Model service types and use the clean-up banner to close the waiting default-type requests.

---

## Modification #388 — Tooltips no longer cut off inside steps

- **Date:** 2026-12-11
- **Status:** Code complete — pull and hard-refresh (no migration).
- **Scope:** every form on a step layout.

**What changed:** the step cards clipped anything that stuck out of them, so the (i) help bubbles were cut off at the card edge (walk-in Brand and Contact number, and the same on other forms). The step cards and the New request extra-units box no longer clip. Added a test that no card around a tooltip clips it.

---

## Modification #387 — Step layouts: alignment fixes, Job card tab as steps (Admin choice), Admin icons

- **Date:** 2026-12-11
- **Status:** Code complete — pull, run the database migration (122), restart the API, hard-refresh.
- **Scope:** every form on a step layout (job card, walk-in, new request, quotation, inspection, D+I New job), Service job card view tab, Admin menu.

**What changed:**
1. **Alignment.** Fields in a row now always line up: the "required" tag no longer takes its own row (it sits in the field corner, and is left out when the label already shows a red star). Walk-in and D+I steps no longer have the inset header band and flush fields; step headers span the full width and fields have the same padding as the other forms. Checked automatically on every step of every layout (no field in a row is lower than its neighbours).
2. **Job card tab as steps.** New Admin > Form layouts row **Service job card: view tab**. Classic (the starting choice) keeps the full page; Step bar, Side rail or Focus show the opened job read-only in steps. The Edit tab keeps the job card layout and stays editable. When the view tab is Classic, Delivered jobs still get the read-only Step view tab for people who cannot edit.
3. Admin menu: Roles & permissions, Model service types and Form layouts share the shield icon.

**Tests:** form-workflow e2e (11), delivery-installation, walk-in-visit; form-layouts integration updated for the new row.

---

## Modification #386 — Step layout for Delivery + Installation New job, read-only step view for Delivered job cards

- **Date:** 2026-12-11
- **Status:** Code complete — pull and hard-refresh (no migration).
- **Scope:** Delivery + Installation > New job, Service job card (Delivered), Admin > Form layouts.

**What changed** (follows #385):
1. **Delivery + Installation: New job** can now be switched to Step bar, Side rail or Focus in Admin > Form layouts (starts Classic). Steps: Job, Customer and sales, Items (salesman groups or items, and the price box), Notes. Complete job stays disabled until every step is green; the page's own Save draft (kept on the server) keeps working at any time. A locked (Completed or Cancelled) job shows the same steps read-only.
2. **Delivered job cards** open a **Step view** tab with the same steps, read-only, for people who cannot edit them, whenever the job card form is on a step layout. Admin still gets the editable Edit job tab.
3. The Admin option for D+I is no longer greyed out.

**Tests:** form-workflow e2e now 9 tests (adds D+I and Delivered read-only).

---

## Modification #385 — Step layouts for long forms, switched per page by Admin

- **Date:** 2026-12-11
- **Status:** Code complete — pull, run the database migration (121), restart the API, hard-refresh.
- **Scope:** Service job card (create, edit, from quotation), Walk-in job card, New request, Quotation (new and edit), Inspection quotation, Admin > Form layouts, notification bell.

**What changed** (as approved on the "Admin form layouts" and "Job workflow" mockups):
1. Long forms can now be shown as steps instead of one long page. Three looks: **A Step bar**, **B Side rail**, **D Focus** (with a live Job summary). **Classic** is the current long page.
2. New Admin page **Form layouts**: one switch per form with a preview picture next to each option. Changes are written to the Activity log. Starting layouts: Job card B, Walk-in D, New request A, Quotation A, Inspection classic, D+I New job classic.
3. Required fields are tagged "required" and turn amber while empty. The final Save/Create stays disabled until every step is green; a list under the form shows what is still missing and jumps to it.
4. **Save draft** works at any time. It is kept on that device (not on the server) and offers Restore or Discard the next time the form opens.
5. Short forms, Admin forms, calculators and login are left as they are. D+I New job is not wired yet (its buttons are redrawn by the page), so it stays Classic and its option is greyed out.
6. **Bell fix.** The notification bell did not show for real logins because the endpoint had no signed-in check and returned an error. Fixed; the bell always shows and the badge appears only when there is something to review.

**Tests:** new e2e (`form-workflow.spec.ts`, 7 tests), HTTP integration test (`form-layouts.test.ts`), unit test for the step logic.

---

## Modification #384 — Service type is mandatory on every job

- **Date:** 2026-12-11
- **Status:** Code complete — pull and hard-refresh (no migration).
- **Scope:** Service job cards (all entry points), Walk-in job card, API.

**What changed:**
1. A job must always carry a Service type. It fills automatically from the model master, or from the stock main group (MDA gives MDA Standard, SDA gives SDA). For any other item (not in the master and not MDA / SDA, or typed by hand) the user must choose one of the five types; the API refuses to save until they do.
2. The **Walk-in job card** now has a Service type per model line, filled the same way and required.
3. The job card label reads "Service type (required)". Quotation and appointment job cards use the same job card form.
4. Test fixes: the long-failing Logic applied e2e (it looked for the workbook figure in a table cell; the page shows text) and the billing MDA-lock e2e (PR #318).

**Heads-up.** Older jobs of another group (for example TV) must be given a type the next time they are saved.

---

## Modification #383 — Service type per model and automatic service charge on job cards

- **Date:** 2026-12-11
- **Status:** Code complete — pull, run the database migration (120), hard-refresh. Behaviour change in billing, see "Heads-up".
- **Scope:** Service job cards (Product section), notification bell (whole portal), Admin > Model service types, Billing.

**What changed** (as approved on the "Model service type, review bell and service charge" mockup):
1. **Model service type master.** Each model has a type: SDA, MDA Standard, MDA Built-in, MDA Gas charging or AC. The job card Product section has a **Service type** field filled from the master ("From model master, verified by ..."). A new model asks the user to choose; the job still saves, the type is stored unverified and a review is raised.
2. **Changing a known model's type** on a job shows a prompt ("set earlier ... changes this job only"), a reason is required, and a review request is raised. The model changes only when Admin or Service Head verify. The first entry stays; a different later entry is flagged as a conflict.
3. **Automatic service charge** from the live Rate card (all rates VAT-inclusive) by type and warranty: SDA 50 / 60, MDA Standard 100 / 125, MDA Built-in 100 in warranty / 150 out, Gas charging 200 in warranty. AC and Gas out of warranty have no Rate card line, so the typed charge stands (nothing is guessed). The field is locked while a line applies. BER, Rejected and Cancelled jobs keep the outcome charge.
4. **Notification bell** top right with a count badge and dropdown, portal-wide; Model service reviews feed it now, other modules (Tasks later) plug into the same list.
5. **Admin > Model service types:** tabs To review, Verified models, History, Re-apply charges. Verify, Change, Reject; conflicts Keep first / Use new.
6. **Re-apply charges** (Admin or Service Head): preview first (job, now, new, difference, total), then apply with a confirm. Jobs with an issued tax invoice are listed and never changed; models with no type or no Rate card line are skipped. Every run is written to the activity log.

**Heads-up.** Before this, only MDA jobs filled the charge (always the warranty-list MDA line, even out of warranty) and SDA was typed. Now SDA fills automatically and MDA out of warranty takes the Non-Warranty line (125). Issued invoices are frozen; **credit notes for issued invoices are a separate item** (parked).

**Behind the scenes.** Migration 120, model_service_types and requests tables, permission service_types.review, endpoints /api/service-type-reviews, /api/service-types/model, /api/service-types/reapply-charge, /api/notifications. Tests: unit (charge rules), integration (reviews, re-apply), e2e (bell, page, job card).

---

## Modification #382 — Budget Variance: tighter Variance and Budget versions tabs

- **Date:** 2026-12-10
- **Status:** Code complete — pull and hard-refresh (front end only, no API or database change).
- **Scope:** Budget Variance page, Variance and Budget versions tabs (Stream mapping & settings is unchanged).

**What changed** (as approved on the "Budget Variance look" mockup; no figures change):
1. **Variance:** the budget version picker sits beside the tabs; Budget, Actual, Variance and Qty rows are about 26 px tall; open months are shaded lavender and italic under a "Forecast" chip, closed months under a "Closed" chip; red and green stay on the Variance row only.
2. **Budget versions:** compact list with status chips (approved green, draft grey, Active purple) and a small Open button; "New version" is one compact row of four fields with Create at the end.

**Behind the scenes.** app.js (renderBudgetVariance markup), index.html (CSS scoped to #budgetVarWorkspace).

---

## Modification #381 — Revenue Dashboard: shared style tokens on every tab

- **Date:** 2026-12-10
- **Status:** Code complete — pull and hard-refresh (front end only, no API or database change).
- **Follow-up (same day):** the same look now also applies to the Budget vs Actual and Budget Variance pages (they had stayed on the old blue buttons); the three inner tabs on Budget Variance (Variance, Budget versions, Stream mapping & settings) now use the same switcher bar; on Reports the view pills now sit on their own row with the action buttons below, Send ROI at the right.
- **Scope:** Service Revenue Dashboard tabs (Overview, Explorer, Reports, Logic applied, Rate card, Scenario test, Transport rules). Billing, Tasks and Delivery + Installation are unchanged.

**What changed** (all six approved on the "Style tokens explained" board; only size, spacing and colour, no figure changes):
1. **Buttons:** one smaller button (8 px corners, 12.5 px text) on every tab; one purple for the main action, white with a grey border for the rest.
2. **Sub-tabs:** one small switcher bar with the active tab in purple.
3. **Figure cards:** smaller number, tighter card, 8 px corners, no coloured edge bar.
4. **Boxes and table rows:** less padding (rows 7 px, headings 6 px), so more fits on screen.
5. **Explanations:** the Transport rules switches show their full explanation in the (i) beside the label instead of a long paragraph on each row.
6. **Colours:** one purple for actions and grey for everything else (rules chip, basis chips and the Overview chip are grey); red only for a negative difference, green only for OK.

**Behind the scenes.** index.html (one token block scoped to #revenueDashWorkspace), app.js (Transport rules switches use the tooltip). Test: e2e transport-rules updated and a new token test (button and tab look, chip colour, one icon per switch).

---

## Modification #380 — Delivery & Installation > Transport rules: switches drawn correctly

- **Date:** 2026-12-10
- **Status:** Code complete — pull and hard-refresh (front end only, no API or database change).
- **Scope:** Delivery & Installation > Transport rules tab.

**What changed.**
- The three switches (Daily trip cap, Delivery-only cap, Mixed-invoice transport) were drawn as small white knobs sitting on top of the labels, with no track. A general checkbox reset for the Delivery & Installation workspace (it sets the width to auto) was overriding the switch size. The switches now keep their 42 x 24 size and look like the ones on the Revenue Dashboard Transport rules tab.
- Each row showed three info icons (a decorative purple one, the real tooltip and a second purple one). Each row now shows the single working tooltip icon.
- No wording, rule or saved setting changes.

**Behind the scenes.** index.html (two rules scoped to #deliveryInstallWorkspace), tests/e2e/di-transport-rules.spec.ts (switch width and one icon per row).

---

## Modification #379 — Compare with Excel: "Why:" names the daily trip cap when the portal leaves a trip uncharged

- **Date:** 2026-12-10
- **Status:** Code complete — pull and restart the API. No database change.
- **Scope:** Delivery + Installation > Compare with Excel (list notes and the worked example).

**What changed.**
- Option A (keep the Daily trip cap line) approved with mockup board "Trip-Cap-Why". Nothing is forced onto the job; the cap line stays.
- When the workbook charges a trip and the portal's daily cap leaves it uncharged (for example 16101586: workbook 160.00, portal 130.00), the difference is now named **Daily trip cap** (it could read "Other portal rules" before). The label is one line, "Daily trip cap", for both directions.
- One plain-words sentence under the Why line says which trip (salesman, share, trip number of the day) was left uncharged, in the same wording as the Revenue Dashboard note.
- The **Worked example** on Compare with Excel now shows the same "Why:" line (it did not before; the invoice list never shows notes). It is the last bullet under the Comparison table.
- No figures, rates or cap rules change.

**Behind the scenes.** dandi-jobs/jobs-service.ts (differenceCauses returns causesOf and capNoteOf; the worked example uses them), example.ts (passes them to the comparison), compare.ts (capNoteOf option, sentence after the Why line). Test: unit dandi-compare (sentence only when the cause is the cap).

---

## Modification #378 — Appointment messages: email / WhatsApp switch, new customer wording, copy icons

- **Date:** 2026-12-09
- **Status:** Code complete — pull, restart the API, hard-refresh. No database change.
- **Scope:** Schedules > appointment > Send message.

**What changed.**
- **New customer wording** (booked and rescheduled): "Dear ...", a thank-you, Reference / Product / Date on their own lines, "Kind regards". The **technician is no longer named**: "Our technician will contact you soon to confirm the visit."
- **Email vs WhatsApp wording.** Each customer message has a small icon switch (envelope / WhatsApp). Email is the default. The email wording does not say "reply to this message": it gives the Service Centre phone (+971 4 336 1695) and service@jackys.com for changes, with the contact line in the signature. The WhatsApp wording keeps "simply reply to this message". The switch picks the wording used by Preview, Copy and the Send button (one button: Email or WhatsApp).
- **Copy icon** on every message row (customers and technician). It copies the wording shown; in email mode the subject has its own copy icon. The icon turns green with a tick for two seconds.
- Product line tidied: the brand is not repeated when the model already starts with it ("VENUS VENUS" becomes "VENUS"), and "," gets a space.
- The technician message is unchanged. The Email send link now carries the email wording; the prepared-message history stores the wording of the channel used.

**Behind the scenes.** appointments/messages.ts (emailBody, customerBody), service.ts (history body), app.js (loadAppointmentMessages), index.html styles. Tests: unit (wording, no technician name, email vs WhatsApp, brand repeat), e2e (switch, copy, send).

---

## Modification #377 — Stock Master: professional look for the Fridge capacity (litres) card

- **Date:** 2026-12-09
- **Status:** Code complete — pull, restart the API, hard-refresh. No database change.
- **Scope:** Masters > Stock Master > Fridge capacity (litres). Layout and styling only; the same buttons, rules and saved values.

**What changed.**
- The summary sentence became filter tiles: All fridges and freezers, Read from description, Default 400 (needs review, amber), Unusual figure (only when there are any) and Typed by you (purple). Clicking a tile filters the list.
- Grouped toolbar: search, source filter and a new size-group filter (Small / Large at the saved cut-off). "Work out all again" and "Download list" sit top right.
- The table reads like a register: code and description in one cell, litres in a box with an "L" tag, a **Size at N L** column that follows the admin cut-off, the source as a coloured badge, sticky headings and a "Showing x to y of z" footer.
- Save appears only on a row you changed (with a "Changed" note); typed rows have a Reset link that works the litres out from the description again.
- The Download list also honours the size-group filter (the file already shows the size group).

**Behind the scenes.** app.js (smRenderCapacity), index.html (.smc styles), stock-master service and listCapacityItems (size filter, returns the cut-off). Tests: integration size filter, e2e card.

---

## Modification #376 — Fridge cut-off (small / large) as an admin setting, set to 500 L; fridge capacity download

- **Date:** 2026-12-09
- **Status:** Code complete — pull, run the migration (npm.cmd run db:migrate), restart the API, hard-refresh.
- **Scope:** Service Revenue Dashboard (Rate card, Fridge pricing), Delivery + Installation jobs and Billing, D+I Quote Calculator, Compare with Excel, exports, Stock Master (Fridge capacity).

**Why.** Management wants the cut-off between "400 L and under" and "over 400 L" fridges at 500 L. It was fixed in the code. It is now one number an admin can change later without a new build.

**What changed.**
- **Large fridge cut-off (litres)** is a new field in Revenue Dashboard > Rate card > Fridge pricing (admin only, 50 to 1,500). Migration 119 adds it to the fridge logic row and sets it to **500**. A fridge is large when its litres are above the number.
- **Every place follows it:** the dashboard (all tabs and exports, recalculated when you save), the scenario test, Compare with Excel and its "Why" lines, D+I job pricing and Billing, the D+I Quote Calculator (the two fridge boxes and their rules), Pricing Masters fridge card, the Rate card tooltips and worked examples, the Stock Master note, the AI summary. Every "400 L and under / over 400 L" label now reads the saved number.
- **No litres on file** keeps the 400 L default (small at 500 L). If an admin sets the cut-off below 400, the field shows a warning that those fridges become large.
- **Stock Master > Fridge capacity: Download list.** An Excel file of what the screen shows (the filter and search apply): item code, description, group, sub group, brand, litres, source and size group.
- A save from an older screen that does not send the cut-off keeps the saved value.

**Effect on November (Nov-27 workbook, Stock Master litres with the values you typed):** fridge labour 14,910.00 at 400 L and at 500 L, no invoice changes. The 500 L cut-off also keeps 401 to 500 L fridges small if their litres are later worked out from the description (for example invoice 16101592: 500 instead of 1,200).

**Behind the scenes.** fridge-scenario.ts (cutoffOf, groupLabour), pricing-engine.ts, dandi-calc-core.js, revenue-rate-overrides.ts, capacity-litres.ts (default 500), stock-master download and route /api/stock/capacity/download, app.js labels. Unit, integration and e2e tests added (cut-offs 200, 400, 500 in all three engines).

---

## Modification #375 — Thomson Quote Calculator: tooltips on transport, cost and margin

- **Date:** 2026-12-09
- **Status:** Code complete — pull and hard-refresh. No migration, no API restart (front end only).
- **Scope:** Thomson Quote Calculator, Review table and Internal view (New quote and Edit).

**Why.** The Review table showed Transport 0.00 while the Internal view showed a transport cost, which looked like a mismatch. Both are right: one is what the customer is charged, the other is our own cost.

**What changed.** Small (i) tooltips, no figures or columns changed: Review "Transport" (charged to the customer = trip cost x transport share); Internal view "Transport cost" (our cost, absorbed when the customer does not pay), "Total cost" (labour + add-on services + transport) and "Margin" (line total minus total cost). Not printed. The two table frames let the bubbles show above the header row.

**Behind the scenes.** app.js (tipHtml in the two table headers), index.html (.tq-tip-wrap), e2e assertion added.

---

## Modification #374 — Thomson quotation: number of site visits not printed

- **Date:** 2026-12-09
- **Status:** Code complete — pull and hard-refresh. No migration, no API restart (front end only).
- **Scope:** Thomson Quote Calculator: printed quotation and Issued quotes.

**Why.** The client should not see how many site visits are included, only that the Site Survey is Included. Portal users still need the number.

**What changed.**
- Printed quotation, "Services in this quotation": the Site Survey status shows only **Included** (no "6 visits"). The charge column (AED 150.00 per site visit), prices, totals, schedule and terms are unchanged. Old issued quotes print the new way too.
- Issued quotes (Option B on the mockup): the Type column shows "N site visits" in bold under the working days, for portal users only. It is never printed.

**Behind the scenes.** thomson-terms-core.js (print table no longer writes the count), app.js (Issued quotes line). Unit and e2e tests updated.

---

## Modification #373 — Compact, professional Revenue Dashboard (Rate card, Scenario test, Transport rules)

- **Date:** 2026-12-05
- **Status:** Code complete — pull, hard-refresh. No migration, no API restart (front end only).
- **Scope:** Service Revenue Dashboard: Rate card (header, Portal overrides, Fridge pricing), Scenario test, Transport rules.

**Why.** The Portal overrides box and the Rate card header were tall and bulky. These are the options you approved on the mockup board.

**What changed.**
- **Installation-only discount** is now a small finance table (Option C): two radio rows, Whole note and Each line on its own, with revenue and the difference against the workbook, and one Save button. The iPhone switch is gone; the saved setting and every figure are the same.
- **Rate card header** (Option B): slim lock bar, five small figure tiles, and the three sub-tabs as one small switcher. The button is now "Apply" with a tooltip: it applies the rates to Pricing Masters once you confirm.
- **Fridge pricing:** Workbook, Portal and Difference sit in one row under the rule table.
- **Scenario test:** one slim banner line "Test only: nothing here changes your dashboard" with an (i) tooltip; smaller buttons, Run scenario in purple.
- **Transport rules:** three switch rows with the help in an (i) tooltip (Admin and notes.read also see a one-line summary).

**Not changed.** The six shared style changes on the other tabs wait for your decision. Figures, rules and permissions are untouched.

**Behind the scenes.** Front end only (app.js, index.html). The e2e test for the discount now uses the radio rows.

---

## Modification #372 — Notes for Admin only; Rate card and Scenario test get their own permissions

- **Date:** 2026-12-05
- **Status:** Code complete — pull, run the migration (npm.cmd run db:migrate), restart the API, hard-refresh.
- **Scope:** Roles & Permissions, Service Revenue Dashboard, Delivery + Installation job screen, Billing/Compare notes.

**Why.** Users should see a clean portal. The long explanatory notes are for Admin and for roles Admin chooses; tooltips stay for day-to-day work.

**What changed.**
- New permission **notes.read** ("See the explanatory notes and banners"). Admin has it; no other role until you tick it. Without it the long notes are hidden and a small (i) takes their place, whose tooltip is the note's first sentence plus "Ask an administrator for the full explanation." Existing (i) tooltips on headings are unchanged.
- Notes covered: the installation-only discount note and chip (Overview, Explorer, Reports), the Rate card switch caption and explanation, the Rate card changed-cells notes, the Scenario test notes, the Logic applied footnotes and CSIJO note, the Reports notes (transport, CSIJO split), and on the D+I job and Compare screens the price and worked-example notes.
- New tab permissions **revenue_dashboard.tab_rate_card** and **revenue_dashboard.tab_scenario**. Both are Admin only from day one; roles that could open Logic applied no longer see Rate card or Scenario test until you tick them. The Rate card tab reads the same rules as Logic applied, so the server accepts either permission for those reads. The Scenario test routes need tab_scenario (and its Excel export needs export as well).

**Behind the scenes.** Migration 118 adds the three permission rows (no role is given them). Front end: class `note-admin` on each covered note, `no-notes` on the page when notes.read is missing.

**Tests.** tests/e2e/notes-admin-only.spec.ts (without notes.read: no note, no chip, no Rate card or Scenario test tab; with the permissions all show); tests/integration/notes-permissions.test.ts; existing Rate card, Scenario and notice specs now carry the new permissions.

## Modification #371 — Rate card: the installation-only switch box matches the approved mockup

- **Date:** 2026-12-05
- **Status:** Code complete — pull and hard-refresh. Front end only.
- **Scope:** Revenue Dashboard > Rate card > Portal overrides, the Installation-only discount box from #368.

**Why.** The box built in #368 did not look like the mockup you approved: the highlighted side touched the edge of the card, the explanation sat in a grey block and Save was a plain grey button.

**What changed.** Purple outline on the box, padding around the Whole note / switch / Each line row, the explanation in a light bordered card, and Save as the purple primary button, as in the approved board. No figures or behaviour changed.

## Modification #370 — Tasks: follow up a Delivery & Installation job

- **Date:** 2026-12-05
- **Status:** Code complete — pull, run the migration (npm.cmd run db:migrate), restart the API, hard-refresh.
- **Scope:** Tasks > "Add a task from a record".

**Why.** Service desk only offered Job card, so a Delivery & Installation job could not be followed up from Tasks.

**What changed.** Service desk now has two record types: Job card and **Delivery & Installation**. Search finds D+I jobs by job number, delivery note, invoice, CSOSC, customer or salesman; each result shows the delivery note, status and service date, and cancelled jobs are not offered. The task keeps an indigo **D+I job** chip with the job number and customer; clicking it opens the job on the Delivery & Installation page. Only users with `di_jobs.read` see the new record type. Existing tasks are unchanged.

**Behind the scenes.** Migration 117 widens `roi_tasks_record_type_check` to include `di_job`; the record type list in the contracts, the record lookup in `packages/db/src/roi-tasks.ts`, `apps/web/src/tasks.js` and the open-record link in `apps/web/src/app.js`.

**Tests.** tests/integration/roi-task-di-job.test.ts (link, label, list by record, permission, unknown job); tests/e2e/task-record-link.spec.ts (new case for the picker, cancelled hidden, row text, task title).

## Modification #369 — Revenue Dashboard: the installation-only discount note shows only where it is needed

- **Date:** 2026-12-04
- **Status:** Code complete — pull and hard-refresh. Front end only, no restart, no migration.
- **Scope:** Service Revenue Dashboard notice from #368.

**Why.** The yellow note about the installation-only discount sat above the tabs, so it showed on every dashboard tab, including the Rate card (which already has its own switch box) and Transport rules.

**What changed.** The full note shows on **Overview** only. **Explorer** and **Reports** show a one-line chip ("Installation-only: portal tiers, each line on its own (i)") with the full text as a tooltip on hover or focus. Logic applied, Rate card, Scenario test and Transport rules show nothing. It still appears only while the portal's rule differs from the workbook.

**Tests.** tests/e2e/install-tier-notice.spec.ts (full note on Overview, chip and tooltip on Reports, nothing on Logic applied).

## Modification #368 — Installation-only discount: one simple switch (Whole note / Each line) for the dashboard, the job, Billing and Compare, on the portal's own tiers

- **Date:** 2026-12-04
- **Status:** Code complete — pull and **restart the API** (calculation). No migration. Hard-refresh the browser. The dashboard recalculates itself when opened.
- **Scope:** Service Revenue Dashboard, Delivery + Installation job and Billing, Compare with Excel, exports, Archive page. Master workbook untouched.

**Why.** Management was confused by three places deciding the same thing (the "Advanced rule" fold, "Older rows: Current rates" and the Pricing Masters), and invoice 16101592 showed 1,895.00, 1,857.80 and 2,081.00 depending on the screen. The Service Head wants the sales team to get the portal's discount, not the workbook's (the workbook stops at 25%, the portal goes to 35%), with one switch anyone can understand.

**What changed.**
1. **One switch** on Rate card > Portal overrides, iPhone style: **Whole note** (tier read on the note's total installation units) or **Each line** (tier read on each line's own quantity). The amount of every installation-only line under each choice is shown beside the switch, with a tooltip and a short explanation. Saved with the same fridge-logic settings row (`install_tier_basis`, 'invoice' = Whole note, 'line' = Each line).
2. **Both choices use the portal's own tiers** (Pricing Masters > Installation Only), including the rows below 41 units. The job engine already read them; the dashboard now does too (`installTiers`), so editing any discount row in the master moves the job at once and the dashboard when it is opened. Fridges keep the fridge rule; every line keeps the AED 35 minimum rate and its own discount.
3. **Each line on the dashboard** re-prices installation-only lines on their own quantity from the master (it used to keep the workbook's figure). Earlier months can therefore differ from the workbook; a yellow notice at the top of the Revenue Dashboard says so, and Compare with Excel names the cause ("Installation-only discount tier (portal tiers)").
4. **Retired and moved to Admin > Archive (inactive):** the "Advanced rule" fold and "Older rows: Current rates". Older rows always show as booked; the stored `reprice_older` value is no longer read.
5. Compare with Excel, the worked examples and the Excel export wording follow the switch.

**Expected for 16101592** (cooker 20, fridge 20, washer 11): Whole note 876.00 + 500.00 + 481.80 = **1,857.80**; Each line 1,020.00 + 500.00 + 561.00 = **2,081.00**. With the 51-60 row at 25%, Whole note gives 1,895.00; at 20%, 1,988.00.

**Not changed.** The D+I Quote Calculator (quotations) still reads the tier on the quote's total units, whatever the switch says. Category rates (batch, standard, minimum) still come from the workbook and Rate card for the dashboard.

**Tests.** tests/unit/install-tier-switch.test.ts (job and dashboard on both choices, master edits, minimum rate), tests/e2e/fridge-logic-switch.spec.ts (the switch, Save, no Advanced rule or Older rows).

## Modification #367 — Service Revenue Dashboard: the portal's 51+ unit tiers are added above the workbook's last row, whatever maximum that row holds

- **Date:** 2026-12-04
- **Status:** Code complete — pull and **restart the API** (revenue calculation). No migration. Then click **Update tier basis** once (Rate card > Portal overrides > Advanced rule) to re-price the stored figures.
- **Scope:** Service Revenue Dashboard (installation-only and delivery + installation tiers). Master workbook untouched.

**Why.** Invoice 16101592 still read 25% for 51 installation units. Read from the live database: the workbook's last installation-only row is "41+ units" with a **maximum of 100**, while the portal's Installation Only table has 41-50 at 25%, 51-60 at 27%, up to 91-100 at 35%. #365 and #366 decided whether the workbook's last row was "open" from its maximum (999999, then 1,000 or more), so a "41+" row capped at 100 counted as closed at 100 and none of the portal's tiers inside 51-100 were added.

**What changed.** The workbook's last row is now treated as a floor, not a ceiling: every portal tier that starts above that row's minimum (41) is added, whatever number that row holds as its maximum. The workbook's own rows are never overwritten; its last row is closed just below the first portal tier it overlaps (41-50).

**Expected for 16101592** (Whole invoice, Older rows "As booked"): cooker 20 x 43.80 = 876.00, fridge 500.00, washer 11 x 43.80 = 481.80, total 1,857.80, as on the job.

**Tests.** The workbook's open row holding 999999, 9999, 1000, 100 or nothing all give 27% for 51 units and 25% for 45.

## Modification #366 — Service Revenue Dashboard: the workbook's open "41+" row is recognised whatever its maximum holds

- **Date:** 2026-12-04
- **Status:** Code complete — pull and **restart the API** (revenue calculation). No migration.
- **Scope:** Service Revenue Dashboard (installation-only and delivery + installation tiers). Master workbook untouched.

**Why.** After #365 the dashboard still read 25% for 51 installation units (invoice 16101592 stayed at 1,895.00 with "Whole invoice" on). #365 recognised the workbook's open last row only when its maximum was exactly 999999. An uploaded workbook can hold another large number, or nothing (read as 0), so the portal's tiers above 41 were still not added.

**What changed.** The last workbook row counts as open when its maximum is 1,000 or more, or lower than its own minimum. The portal's 51-60 (27%) and higher tiers are then added above it, as in #365. Nothing else changes.

**Tests.** An open row with a maximum of 999999, 9999, 1000 or 0 all give 27% for 51 units and 25% for 45.

## Modification #365 — Service Revenue Dashboard: installation-only invoices follow the portal's discount tiers (51 units and above)

- **Date:** 2026-12-04
- **Status:** Code complete — pull and **restart the API** (revenue calculation). No migration. Then set the dashboard's installation-only basis to "Whole invoice" (Rate card > Portal overrides > Advanced rule) so the portal tiers are used.
- **Scope:** Service Revenue Dashboard (rate rebuild of installation-only and delivery + installation lines). The master workbook is untouched.

**Why.** The portal's pricing master gives 27% for 51 to 60 units (and more above). The job already used it, but the dashboard never did, for two reasons.

1. The workbook's discount table ends in an open row ("41+ units", 25%). The dashboard only added the portal's tiers above the workbook's last *finite* row, so with an open row nothing above 41 was ever added. 51 units therefore read 25%, not 27%.
2. The "Whole invoice" setting moved each line from the tier of its *own* quantity to the tier of the invoice total. For invoice 16101592 the workbook had already priced both lines on the whole invoice (45 per unit), so that step was taken twice: the dashboard fell to 1,709.00.

**What changed.**

- The portal's tiers above the start of the workbook's open row (51 to 60, 61 to 70 ... up to 35%) are now added. The workbook's own rows (up to 41+ at 25%) are never overwritten, and the open row is closed below the first portal tier.
- The whole-invoice step now starts from the tier the workbook actually applied to the row (its own discount rate), so it changes 25% to 27% once, not twice.
- Unchanged and already in place: the AED 35 minimum rate (per unit, after the discount) and the discount taken on each line (units x net rate), never on the invoice total.

**Expected for invoice 16101592** with the setting on "Whole invoice": cooker 20 x 43.80 = 876.00, fridge 500.00, washer 11 x 43.80 = 481.80, total 1,857.80, the same as the job.

**Tests.** Portal tiers are added above an open "41+" row and the workbook's rows are kept; the whole-invoice step does not take the workbook's tier twice. Both fail without the change.

## Modification #364 — Delivery & Installation job price: #363 withdrawn, installation-only tier is read on the whole note again

- **Date:** 2026-12-04
- **Status:** Code complete — pull and **restart the API** (pricing change). No migration.
- **Scope:** Delivery & Installation job pricing (live price and the price frozen when a job is completed).

**Why.** #363 made the job read each installation-only line on its own quantity when the dashboard setting is "each line". That was a wrong reading and it made invoice 16101592 worse: the job showed 2,081.00 (cooker and washer at the 11-20 tier, 15%) against 1,895.00 on the Revenue Dashboard.

**What was really behind the first gap (1,857.80 job against 1,895.00 dashboard).**

- The workbook's own figures for this invoice are 45 per unit (60 less 25%) for both the 20-unit and the 11-unit line. A line of 11 or 20 units on its own would be 15%, so the workbook read the whole invoice (51 units) and its tier table stops at "41+ units: 25%".
- The portal's D+I pricing master has one more tier, 51-60 units at 27%, so the job read 43.80 for the same 51 units. With the dashboard on "each line", it keeps the workbook's own 45. The 37.20 is only that extra 51-60 tier (20 x 1.20 + 11 x 1.20).

**What changed.**

- The job engine is back to reading the tier on the note's total installation units (the change of #363 is reverted). A guard test keeps it so.
- No figure changes other than undoing 2,081.00: the invoice prices 1,857.80 on the job again.
- To make the job match the workbook and the dashboard (1,895.00), remove the 51-60 units tier from the D+I pricing master (Pricing Masters, Installation Only discounts). To keep the 27% tier, set the dashboard Installation-only tiers to "Whole invoice (portal rule)"; both then show 1,857.80. This is a pricing decision for Vysakh; nothing is changed here.

## Modification #362 — Delivery & Installation: technician chosen from the Technicians master

- **Date:** 2026-12-04
- **Status:** Code complete — pull, **restart the API** (the job options now carry the technician list), hard-refresh. No migration.
- **Scope:** Delivery & Installation > New job and open job (Technician field).

**Why.** The Technician field was free text, so names were typed differently each time (and printed that way on the unit sticker).

**What changed.**

- Technician is now a drop-down of the active technicians in the Technicians master (Select a technician at the top).
- A job saved earlier with a typed name that is not in the master still shows that name, so it is not lost.
- Still optional, still saved as the technician's name, still printed on the sticker. Nothing else changes. Applies to jobs created from Compare with Excel too.
- Tests: options include only active technicians (integration); the field is a drop-down and the chosen name is saved (end-to-end).

## Modification #361 — Compare with Excel: columns fit without scrolling, customer shortened

- **Date:** 2026-12-04
- **Status:** Code complete — pull and hard-refresh. Front end only. No restart, no migration.
- **Scope:** Delivery & Installation > Compare with Excel (look only).

**Why.** Long customer names stretched the table so users had to scroll sideways to see the Excel and Portal amounts.

**What changed.**

- The Customer column shows the first 30 characters (then …). Hovering a name shows the full name.
- Tighter column spacing and a slightly smaller status tag so every column fits on screen.
- Nothing else changes: same rows, same figures, same buttons.
- New end-to-end check: long name shortened, full name on hover, no sideways scroll.

## Modification #360 — Delivery & Installation: Create job from a Compare with Excel line

- **Date:** 2026-12-04
- **Status:** Code complete — pull, **restart the API** (one new read-only endpoint), hard-refresh. No migration.
- **Scope:** Delivery & Installation > Compare with Excel and New job.

**Why.** Compare with Excel showed rows "Only in Excel" (for example three December invoices) but the only way to act was to re-type each job by hand.

**What changed.**

- Every "Only in Excel" row has a **Create job** button, shown only to users who can already create jobs (`di_jobs.write`).
- It opens the New job tab filled from the master workbook: service date, ERP delivery note (the Inv/Del No), CSOSC no. when Excel has one, customer (B2B by customer code, otherwise B2C name), salesman, and each line's quantity and type. An invoice with several salesmen opens as a clubbed job with one group each.
- Items are matched to the stock master when one of the Excel model codes (or its billing code) is exactly an item code. A line that cannot be placed is listed in the blue banner with the closest items to pick, or Skip.
- The banner shows the Excel total next to the normal live portal price. Region and technician are not in Excel, so the user chooses them.
- Nothing is saved until Save. The job is a normal Draft: pricing, the 2-trip daily cap, duplicate check and Complete work exactly as before. If a job already carries the note the button explains and does not open a second one.
- New read-only endpoint `GET /api/di-jobs/compare/prefill?invoice=` (permission `di_jobs.write`). It changes no data.
- Tests: integration (pre-fill, existing-job check, the completed job pairs with its Excel line), route permission, and two end-to-end tests (button fills the form; no button without the right).

## Modification #359 — Quotations: tidier look for quick add and the units list

- **Date:** 2026-12-04
- **Status:** Code complete — pull and hard-refresh. Front end only. No restart, no migration.
- **Scope:** Records > Quotations, the Units section (look only).

**Why.** The first version of Quick add (#358) looked cluttered: the columns did not line up, the model name was cut off and the currency sign was oversized.

**What changed.**

- Units list is one clean table with column headings (Unit, Model, Serial no., Location, Subtotal) and a Units total row. Item code in bold with the description under it (wraps, not cut), "S/N missing" and "Add location" prompts, amounts right-aligned with the currency in the heading, a plain Edit link. On a phone the rows stack.
- Quick add bar is two calmer rows (model, quantity, Add button; then the optional charge) with a green confirmation after adding.
- The open unit panel is lighter (thin border, soft tint). All its fields are unchanged.
- Behaviour, saved data, totals and print are unchanged.

## Modification #358 — Quotations: quick add several units of one model

- **Date:** 2026-12-04
- **Status:** Code complete — pull and hard-refresh. Front end only. No restart, no migration.
- **Scope:** Records > Quotations, New quotation and Edit quotation (the Units section).

**Why.** A quote for one model with 9 units meant pressing Add unit nine times and typing the same model and charge nine times.

**What changed.**

- New **Quick add** bar above the units: pick a model (brand and description fill from the stock master), set Quantity (type it or use the plus and minus buttons), optionally a charge for each unit, then **Add N units**.
- It creates ordinary units, one per quantity, each with its own copy of the charge, shown as compact rows (Unit, model, S/N and location, subtotal). **Edit** opens the full unit card with every field as before; **Collapse** closes it. Expand all / Collapse all and **Paste or scan S/Ns** (fills the units in order) appear when there are two or more units.
- Up to 50 units per quotation (the existing limit).
- Unchanged: Add unit (opens a full card as before), unit charges, VAT, totals, saved data, the print-out, approvals and Create job card for each unit. Purchase date and invoice no. are not added to quotations.

## Modification #357 — Schedules: calendar restyled as a floating toolbar (replaces the Monet look)

- **Date:** 2026-12-04
- **Status:** Code complete — pull and hard-refresh. Front end only. No restart, no migration.
- **Scope:** Schedules > Appointments, calendar look only.

**Why.** You did not like the Monet look and chose Style C, the floating toolbar.

**What changed.**

- A dark pill floats over the top of the calendar with the previous / next buttons, month title, Today, Month / Week and the four status counts.
- Clean full-width grid with thin lines, hatched empty cells for days of other months, today as a filled circle.
- The "Other months" buttons sit at the bottom left as floating pills.
- Still one month only, and visit chips still show the full customer name (wraps, reference underneath). Dark mode supported; on a narrow screen the pill sits above the grid.
- The pill is a little narrower than the calendar and takes its colour from the chosen palette (navy, emerald, indigo, teal, amber), as do today's circle and the selected day.
- Behaviour is unchanged from #356.

## Modification #356 — Schedules: Monet-style calendar that shows one month only

- **Date:** 2026-12-04
- **Status:** Code complete — pull and hard-refresh. Front end only. No restart, no migration.
- **Scope:** Schedules > Appointments, calendar and the All appointments list.

**Why.** The month grid mixed days of two months, so the counts and the list did not match what you saw. You asked for a more professional calendar that shows only the selected month, and chose the Monet style in Inter.

**What changed.**

- Month view shows the selected month only. Days of the previous or next month are hatched, empty cells with no number and no visits.
- The four status counts, the calendar and the All appointments list all cover that month (first to last day), so they always agree.
- New "Other months" strip: Earlier / Later with the count and the nearest month holding appointments, and one click to go there. It follows the status, technician, search and TAT filters.
- Monet look: soft watercolour header, pill buttons, status chips in the header, rounded light cells, pastel visit chips, today as a filled circle. Dark mode supported.
- Visit chips give the customer name the full width (wraps to two lines) with the reference underneath, so names are no longer cut off.
- Not changed: drag to reschedule, Week view, filters, Print list, Print sheets. Export and Print all pending still cover every date unless From / To are set.

## Modification #355 — Schedules: Export covers every date unless From / To are set

- **Date:** 2026-12-04
- **Status:** Code complete — pull and hard-refresh. Front end only. No restart, no migration.
- **Scope:** Schedules > Appointments, Export menu (CSV and Excel).

**Why.** With Scheduled selected the dashboard showed 13, but Export gave only the 9 (or 13) falling in the calendar month on screen, because the export used the calendar's dates. The dashboard counts every date.

**What changed.**

- Export (CSV and Excel) now sends dates only when From / To are filled in or a day was clicked. Otherwise it exports every appointment matching the status, technician, search and TAT filters, whatever month the calendar shows.
- The CSV now also fetches every match (before it only saved the rows on screen).
- The Excel file's Filter line says "all dates" in that case.

## Modification #354 — Schedules: list matches the calendar, dashboard tiles clear old filters, Print all pending flows

- **Date:** 2026-12-04
- **Status:** Code complete — pull and hard-refresh. Front end only. No restart, no migration.
- **Scope:** Schedules > Appointments list, dashboard appointment tiles, Print all pending.

**Why.** Three mismatches found on 4 Dec: (1) the calendar showed 9 Scheduled but the list under it only 5, because the list covered 1 to 31 December while the calendar grid also shows the end of November and the start of January; (2) a search, technician or TAT filter left from earlier could hide appointments after clicking a dashboard tile; (3) Print all pending put every technician and day on its own page (13 appointments ran to 9 pages).

**What changed.**

- In month view the list covers the same days as the calendar grid, and the range label shows them (for example December 2026 (29 Nov – 2 Jan)). Week view was already the same.
- The calendar now also follows the TAT filter, like the list.
- Clicking a dashboard appointment tile (status or Today) clears the search, technician and TAT filters.
- Print all pending flows day after day and technician after technician on the same pages, keeping each table together, instead of one page each.

## Modification #353 — Schedules: TAT column, TAT filter and Export (CSV or Excel)

- **Date:** 2026-12-04
- **Status:** Code complete — pull, restart the API (new filter and export route), hard-refresh. No migration.
- **Scope:** Schedules > Appointments list.

**Why.** Same need as the Service job cards: see how long each appointment has been waiting, and export the list with the colours.

**What changed.**

- New TAT column at the end of the list: days and hours since the appointment was booked. Open appointments (Scheduled, In Progress) keep counting and refresh every minute. Completed and Cancelled stop at their closed time, shown grey.
- Colours as on Service job cards: green up to 72 hours, yellow up to 5 days, amber up to 7 days, red above. Hover shows booked time, hours and band.
- New TAT filter: open over 72 hours, 5 days or 7 days.
- New Export menu: CSV (what is on screen) or Excel (.xlsx, every appointment matching the filters up to 5,000, in the portal's look with the TAT colours and a legend).
- API: GET /api/appointments accepts tat; new GET /api/appointments/export.

## Modification #352 — Schedules: Print all pending

- **Date:** 2026-12-04
- **Status:** Code complete — pull, restart the API (new query option on the daily list), hard-refresh. No migration.
- **Scope:** Schedules > Appointments, print buttons.

**Why.** Print list and Print sheets only print the From / To dates (today when empty), so there was no way to print every pending Scheduled visit at once.

**What changed.**

- New button Print all pending beside Print sheets. It ignores the dates and the status filter and prints every Scheduled appointment, oldest date first, in the same technician daily list layout (one page per day and technician).
- The title reads All pending scheduled with the appointment count and the first and last date.
- Days before today are marked Overdue in the heading.
- The technician dropdown still narrows it to one technician. If a visit has no technician, printing stops and lists it, as before.
- Print list and Print sheets are unchanged.
- API: GET /api/appointments/daily-list accepts pending=true (no dates needed).

## Modification #351 — Schedules: a dashboard tile always shows its own status

- **Date:** 2026-12-04
- **Status:** Code complete — pull and hard-refresh. Front end only. No restart, no migration.
- **Scope:** Dashboard appointment tiles, Schedules > All appointments list.

**Why.** After #350, clicking the Scheduled tile showed the Scheduled filter but listed every appointment. Opening Schedules also starts an unfiltered load; with all dates it is slow, finished last and replaced the filtered list.

**What changed.** Only the newest appointment load now draws the list, so an older slow load can no longer overwrite it. The tile also sets its filters after the page switch. Test added: a slow unfiltered load cannot replace the Scheduled list.

## Modification #350 — Dashboard appointment tiles show every date on the Schedules list

- **Date:** 2026-12-04
- **Status:** Code complete — pull and hard-refresh. Front end only. No restart, no migration.
- **Scope:** Dashboard appointment tiles, Schedules > All appointments list.

**Why.** The dashboard showed 16 Scheduled appointments, but clicking the tile opened a list of 5. The dashboard counts every date. The list only showed the calendar month (December), so Scheduled appointments in other months were hidden. Multi-unit visits were not the cause: each unit is its own appointment row (tagged Visit X of N) and is counted separately in both places.

**What changed.**

- Clicking a dashboard appointment tile now lists that status across all dates, and the range label reads "all dates".
- Moving the calendar (Previous, Next, Today) or leaving the page returns the list to the calendar period.
- The calendar itself still shows the current month.

## Modification #349 — Service job cards: Export menu with CSV and Excel (.xlsx)

- **Date:** 2026-12-04
- **Status:** Code complete — pull, restart the API (new download), hard-refresh. No migration.
- **Scope:** Service job cards list.

**What changed.**

- "Export CSV" is now an **Export** menu with two choices: CSV (as before, what is on screen) and Excel (.xlsx).
- The Excel file is made on the server for the same filters as the list (status, search, TAT) and holds every matching job card, up to 5,000, not only the rows on screen. It follows the portal look: title band with the export time, filter and count; coloured Status, Final status, Customer type and TAT cells (green, yellow, amber, red, grey with a tick for finished jobs); frozen header; filter arrows; a Total row that follows the filter (SUBTOTAL); real dates; a TAT colour legend.
- Columns: Reference, Appointment, Customer, Contact, Customer type, Status, Final status, Final status reason, Technician, Created, Updated, TAT (days + hours), TAT (hours), TAT band, Total cost, Service charge, Grand total.
- New API: GET /api/job-cards/export (permission service_job_card.read). The TAT filter is also listed on GET /api/job-cards.
- Tests: tests/unit/job-card-export.test.ts (same TAT rules as the screen; workbook contents).

**Files.** apps/api/src/job-cards/export.ts (new), service.ts, routes.ts, apps/api/src/api/route-catalog.ts, apps/web/src/app.js, apps/web/src/index.html, tests, modification.md.

## Modification #348 — Service job cards: TAT column, filter and CSV

- **Date:** 2026-12-04
- **Status:** Code complete — pull, restart the API (new list filter), hard-refresh. No migration.
- **Scope:** Service job cards list (walk-in WJC and appointment JBC cards).

**Why.** Users need to see how long each job card has been pending. Mockup approved 4 Dec: bands, stop rule and filter.

**What changed.**

- New TAT column after Final status: days and hours since the job card was created (for example 9d 3h, or 7h). Running jobs refresh every minute while the list is open.
- Colours: green up to 72 hours, yellow up to 5 days, amber up to 7 days, red above. Hover shows start time, hours and band.
- A finished job stops counting and shows its final TAT in grey with a tick. Finished means status Completed or Cancelled, job status Repair Completed, BER, Rejected or Cancelled, or final status Delivered. Stop time = finalized time, else final status time, else last update (jobs marked Repair Completed, BER or Rejected before this change have no separate time, so the last update is used).
- New filter beside Status: TAT all / running over 72 hours / over 5 days / over 7 days. It is done on the server (running jobs only), so it works on the whole list, not just the page on screen.
- Export CSV gets three columns at the end: TAT (days + hours), TAT (hours, a plain number), TAT band.
- Tests: tests/unit/job-card-tat.test.ts (6), tests/integration/job-card-tat-filter.test.ts.

**Files.** apps/web/src/job-card-tat.js (new), apps/web/src/app.js, apps/web/src/index.html, packages/db/src/job-cards.ts, apps/api/src/job-cards/service.ts, tests, modification.md.

## Modification #347 — Logic applied: "Workbook shows" moved from a column to a note

- **Date:** 2026-12-01
- **Status:** Code complete — front end only: pull and hard-refresh. No migration, no API restart.
- **Scope:** Service Revenue Dashboard, Logic applied, Worked example.

**What changed.** The worked example table lost its "Workbook shows" column, so every column now fits on screen without sideways scrolling. What the workbook shows is kept as information in a small "Workbook shows (for information)" note under the table: each line's workbook figure with its explanation, and the invoice total in the workbook. Figures and logic are unchanged.

**Files.** apps/web/src/app.js, apps/web/src/index.html, modification.md, apps/api/src/changelog/changelog-data.ts.

## Modification #346 — Service Revenue Dashboard: salesmen show the portal's name, not the workbook's spelling

- **Date:** 2026-12-01
- **Status:** Code complete — pull and restart the API. No migration.
- **Scope:** Service Revenue Dashboard, salesman names.

**Why.** The master workbook writes some salesmen differently (for example "SANU 0502011675") from the Salesmen list in the portal ("SANU"). The dashboard showed the workbook spelling, so the same person could appear under two names. The portal's Salesmen list, with its Salesman spellings, is now the one name everywhere; only the name changes, every figure stays as uploaded.

**What changed.**

- Before each calculation the stored workbook data (revenue lines and the Salesman / Sales Person / Sm Name columns of the stored sheets) is brought to the portal's spelling, using the Salesmen list and the Salesman spellings (also ignoring capital letters and extra spaces). By Salesperson, the worked example, filters, search, exports, credits and trips all follow it.
- The dashboard notices a change to the Salesmen list or its spellings and recalculates once by itself (shown as "the Salesmen list or its spellings"), so no re-upload is needed.
- A name that is not in the Salesmen list is left as the workbook wrote it.
- Tests: tests/integration/revenue-salesman-names.test.ts (names change, amounts equal), revenue-fingerprint unit test.

**Files.** packages/db/src/revenue-salesmen.ts (new), apps/api/src/revenue-dashboard/service.ts, fingerprint.ts, tests, modification.md.

**Needs you:** pull and restart the API. No migration. Hard-refresh; the first time the dashboard opens it recalculates once.

## Modification #345 — Logic applied: the worked example no longer runs past the page

- **Date:** 2026-12-01
- **Status:** Code complete — front end only: pull and hard-refresh. No migration, no API restart.
- **Scope:** Service Revenue Dashboard, Logic applied, Worked example.

**What changed.** On an invoice with several salesmen (for example 16101571) the example table was wider than the page, so the Credited to column, the Invoice total line and the Salesmen label at the top were cut off at the right. The card is now kept inside the page: the table scrolls sideways inside its own card if it is still too wide, and the How it is priced and workbook-note columns are narrower so most invoices fit without scrolling. Figures and wording are unchanged.

**Files.** apps/web/src/index.html, modification.md, apps/api/src/changelog/changelog-data.ts.

## Modification #344 — Delivery + Installation: Clubbed job (one delivery note, several salesmen)

- **Date:** 2026-12-01
- **Status:** Code complete — pull, run `npm.cmd run db:migrate` (migration 116), restart the API and hard-refresh. The master Excel is not changed. Merge PR #274 first (this PR builds on it).
- **Scope:** Delivery & Installation: New job, Jobs list, job view, Billing, Budget vs Actual, Compare with Excel, reports.

**What changed.** New job has a **Clubbed job** switch (with an (i) tooltip). Switched on, the Customer and sales and Items sections give way to **Salesman groups**: one group is one salesman (and, for Delivery only and Installation only, one customer), each with its own item search and lines. The activity is chosen once for the whole note, so delivery + installation lines for different salesmen cannot be mixed. Delivery + Installation keeps one customer for the note. Two groups with the same salesman and customer are joined into one. With only one salesman the portal says "This is not a clubbed note. Use the normal form." Switched off, the form is exactly as before. Same permission as today (di_jobs.write).
- **One job, one charge, shared equally.** The note is priced once (the transport or flat delivery fee is made once). At completion that one charge is split equally between the salesmen, the last one taking any odd fils (three salesmen: 33.33, 33.33, 33.34), and each share is stored on that salesman's first line (trip share). Line revenue and the job total do not change. A "How this note is charged" table under the live price shows the charge and who it is credited to.
- **Daily trip cap per salesman.** The view di_job_trip_cap now gives a clubbed note one trip for each salesman, in his own day, with his share as the charge; he is charged only if the share is within his highest charges that day. A normal job and a clubbed job of the same salesman both use up his trips. The third trip is free. Billing and Budget vs Actual take the uncharged share off the carrying line (di_line_effective adds the removed amounts), so the job total stays as priced and only the cap reduces it.
- **Jobs list** shows Multiple (n) for salesmen and customers (names on hover); search also finds line salesmen and customers. Billing, the reports (Salesman shows all salesmen; Clubbed Note and Trip Charge Share columns) and the stickers use each line's own salesman and customer.
- **Compare with Excel** notes: a clubbed note says its one trip charge is shared equally; Excel clubbed but entered in the portal without the Clubbed job option says to use it.

**Files.** packages/db/migrations/116_di_clubbed_jobs.sql, packages/db/src/di-jobs.ts, di-compare.ts, billing-ledger.ts, apps/api/src/dandi-jobs/jobs-service.ts, compare.ts, apps/api/src/reports/definitions.ts, apps/web/src/app.js, index.html, tests/integration/di-clubbed-job.test.ts, tests/unit/dandi-compare.test.ts, modification.md, apps/api/src/changelog/changelog-data.ts.

## Modification #343 — Logic applied: clubbed invoice table laid out cleanly

- **Date:** 2026-12-01
- **Status:** Code complete — pull, restart the API, hard-refresh. No migration. The master Excel is not changed.
- **Scope:** Service Revenue Dashboard, Logic applied, Worked example.

**What changed.** The first version of the clubbed-invoice table (#342) squeezed "How it is priced" into a narrow column, because the credited amounts were added to that text and Salesman and Customer each took a column. Now one column, Salesman / customer, shows the salesman in bold with the customer small beneath it (customers shown only when the invoice has more than one). "How it is priced" is back to its original text and keeps a minimum width; the shared charge is shown only in the Credited to column and the Credited per salesman panel. Rows align at the top.

**Files.** apps/api/src/revenue-dashboard/service.ts, apps/web/src/app.js, apps/web/src/index.html, modification.md, apps/api/src/changelog/changelog-data.ts.

## Modification #342 — Logic applied: a clubbed invoice shows who the shared charge is credited to, line by line

- **Date:** 2026-12-01
- **Status:** Code complete — pull, restart the API and hard-refresh (the credited split is now sent with each line). No migration. The master Excel is not changed.
- **Scope:** Service Revenue Dashboard, Logic applied, Worked example.

**What changed.** On a clubbed invoice such as 16101585 the line table showed the AED 100 flat delivery fee on the first line (one salesman) and 0.00 on the others, while the Credited per salesman panel further down said 50 / 50. The two looked contradictory. The worked example now has a **Credited to** column: the line that carries the charge lists each salesman and his share (AED 50.00 and 50.00), the other lines show a dash. The "How it is priced" text of that line says the charge is credited equally between the salesmen and names the amounts. The Invoice total row adds "= 50.00 + 50.00 credited". The Credited per salesman panel moved directly under the table. The Revenue and Credited to headers have (i) tooltips: revenue stays on the line the portal places the charge on, so line figures, the invoice total and Compare with Excel match the workbook, and who is credited is shown in Credited to. Line revenue and totals are unchanged.

**Files.** apps/api/src/revenue-dashboard/credit.ts, logic-summary.ts, service.ts, apps/web/src/app.js, apps/web/src/index.html, tests/unit/clubbed-invoices.test.ts, modification.md, apps/api/src/changelog/changelog-data.ts.

## Modification #341 — Service Revenue Dashboard: clubbed invoices (one invoice, several salesmen)

- **Date:** 2026-12-01
- **Status:** Code complete — pull, restart the API, hard-refresh. No migration. The master Excel is not changed. The figures recalculate by themselves once after the restart (release number changed).
- **Scope:** Service Revenue Dashboard (By Salesperson, Logic applied worked example and invoice picker, Transport rules), the report and view exports, Compare with Excel (capped trip amounts).

**What changed.** The ERP now lets one invoice carry lines of more than one salesman (job clubbing). The dashboard read only one salesman per invoice, so the picker and the worked example showed a single name and the once-per-invoice charges were credited to whichever line came first. Rules agreed with the Head of Service:

- **Credit.** The charge an invoice makes once (the flat delivery fee of AED 100, the regional transport on a mixed invoice, the installation trip charge) is credited equally between the salesmen (2: 50/50, 3: 33.33 / 33.33 / 33.34, the last takes the remainder). Each salesman keeps the unit prices of his own lines. Only who is credited changes: line revenue, invoice totals, the grand total and the Excel figures stay as they are.
- **2-trip cap.** A clubbed invoice is one trip in each salesman's own day. The trip charge is split equally and each share ranks within that salesman's day; only his 2 highest charges are charged (as the rule works today), so a share that would be his 3rd trip is not charged. Single-salesman invoices follow today's rules unchanged.
- **By Salesperson** (tab, charts, management email, the Excel report sheet and the view export Breakdown) shows the credited figures, with an (i) tooltip and a note in the Excel files. The job list, the totals under a salesperson filter and Compare with Excel stay by line.
- **Picker and worked example.** The picker shows "Multiple (n)" (names on hover) and the first customer plus how many more. The worked example gets a Salesmen pill, Salesman and Customer columns when they differ, a "Credited per salesman" panel, and a warning when delivery + installation and delivery-only lines of different salesmen sit on one invoice (an entry mistake, for example 16101578). The Transport note names each salesman's share, his trip number and whether it was charged.
- **Transport reports** (Transport rules card, the salesperson transport view and its Not charged export, the export's Trip no. of day column and note, Compare with Excel's capped trip amount) count trips per salesman and use the amount the cap really left uncharged, which for a clubbed invoice can be one share.

Checked on the corrected master workbook: 6 clubbed invoices (16101568, 16101571, 16101578, 16101585, 16101586, 16101590) split as above; 16101586 is the only one the cap changes (-AED 30, Reneesh Jose's share, his 3rd trip that day).

**Not in this change.** The Clubbed job option when creating a Delivery + Installation job (with its migration) and the Compare with Excel notes for it follow as a separate change. Invoice 16101570 (one salesman, two customers) was entered before this logic and is left as it is.

**Files.** apps/api/src/revenue-dashboard/credit.ts, credited-group.ts (new), transport-rules.ts, service.ts, logic-summary.ts, export.ts, view-export.ts, apps/api/src/dandi-jobs/jobs-service.ts, packages/db/src/revenue-dashboard.ts, apps/web/src/app.js, apps/web/src/index.html, tests/unit/clubbed-invoices.test.ts, modification.md, apps/api/src/changelog/changelog-data.ts.

## Modification #340 — Portal alignment pass: icons, labels, numbers, boxes and menu on one line

- **Date:** 2026-12-01
- **Status:** Code complete — pull and hard-refresh (front end only). No API restart, no migration. The master Excel is not changed.
- **Scope:** Dashboard, side menu (every page), Pricing Masters, quote calculators, Salesmen & channels, Tasks, Schedules, page header.

**What changed.** Management asked for every tab to be checked for icons, labels, text boxes and numbers that are out of line. All 45 pages were screenshotted and measured, and the shared causes were fixed once. Dashboard tiles: each tile is now three fixed rows (icon and label, number, note), top-aligned, so the numbers in a strip sit on one line whatever the length of the label or note (a button centred its content, so a two-line note or label moved the number); the five tiles also stay on one row at laptop width. Side menu: dot, icon, label and arrow keep their own columns, long names wrap instead of being cut, Awaiting visits gets its arrow, and Finance has its own icon instead of the Dashboard icon. Page header: a stray ">" after the "All prices in AED" pill is removed. The (i) icon is one size and never squeezed; in the dark section banners it is now white and visible. Pricing Masters: labels reserve two lines so boxes line up when one label wraps, and Save, Revert and History sit together. Quote calculators: the (i) sits right after its label. Salesmen & channels: the Add channel and Add spelling buttons line up with their boxes. Tasks: segmented control, search, dropdowns and the archive button share one height. Schedules: the "All appointments" heading has the same gap as other headings. Dark theme: the Case pipeline title was dark blue on a dark card and is now readable.

**Files.** apps/web/src/index.html, modification.md, apps/api/src/changelog/changelog-data.ts.

## Modification #339 — Service Revenue Dashboard: figures recalculate by themselves after a release or a settings change

- **Date:** 2026-11-30
- **Status:** Code complete — pull and restart the API (backend). No migration. The master Excel is not changed.
- **Scope:** Service Revenue Dashboard (all tabs and the export).

**What changed.** The dashboard keeps a calculated revenue figure on every line, and until now it only refreshed when the workbook was uploaded or Save & recalculate was pressed on the Rate card. After a code release, or a change in Pricing Masters (discount tiers, flat rates), the stored figures stayed old until someone remembered to press the button. Each recalculation now saves a fingerprint of what it was calculated from: the latest release number, the Pricing Masters, the fridge and re-price settings, the locked custom rates and the transport rules. When the API starts, and whenever the dashboard is opened, the portal compares that fingerprint with the current one; if anything differs it recalculates the active workbook once and writes an audit entry (revenue_dashboard.auto_recalculated) saying which of the five changed. If nothing changed it does nothing. A batch recalculated before this release has no fingerprint, so it recalculates once on the first open after this release. Save & recalculate on the Rate card stays for forcing it. If the automatic run fails, the dashboard still opens and the error is logged.

**Files.** apps/api/src/revenue-dashboard/fingerprint.ts (new), service.ts, packages/db/src/revenue-rate-overrides.ts, tests/unit/revenue-fingerprint.test.ts, tests/integration/revenue-auto-recalculate.test.ts, modification.md, apps/api/src/changelog/changelog-data.ts.

## Modification #338 — Service Revenue Dashboard: discount tiers above the workbook's last row follow the portal

- **Date:** 2026-11-30
- **Status:** Code complete — pull, restart the API (backend), then press Save & recalculate on the Rate card once. No migration. The master Excel is not changed.
- **Scope:** Service Revenue Dashboard (all tabs and the export), Compare with Excel.

**What changed.** The master workbook's volume-discount table ends at 41-50 units at 25%, while the portal's Pricing Masters (D+I Admin Entry) now go to 91-100 units at 35%. For an invoice with more delivery + installation or installation-only units than the workbook's last tier, the dashboard used the workbook's last tier (25%); it now reads the portal's tier for that quantity (51-60 27%, 61-70 29%, 71-80 31%, 81-90 33%, 91-100 35%), the same as job entry. Every tier the workbook holds, up to 50 units, stays exactly as it is, and the workbook figure of each line is unchanged. If the workbook's table already reaches further, nothing is added. Applies to the revenue calculation, Rate card, Logic applied, Compare with Excel and the export. A line affected shows as a portal-rule difference from Excel.

**Files.** apps/api/src/revenue-dashboard/pricing-logic.ts, service.ts, logic-summary.ts, export.ts, apps/api/src/dandi-jobs/jobs-service.ts, tests/unit/portal-tiers-above-workbook.test.ts, modification.md, apps/api/src/changelog/changelog-data.ts.

## Modification #337 — Compare with Excel: each differing note says why it differs

- **Date:** 2026-11-30
- **Status:** Code complete — pull and restart the API (backend). No migration.
- **Scope:** Service desk → Delivery & Installation → Compare with Excel, monthly comparison.

**What changed.** Every note marked "differs" now ends with a line "Why: ..." that splits the difference (portal minus Excel) by cause, and the same split is returned as `causes` on the row. Causes: **New fridge rule** (fridge lines the portal prices with the capacity and invoice-total rule), **Installation-only invoice tier** (only when the Rate card basis is "Whole invoice"), **Other portal rules** (for example older rows re-priced), **Daily trip cap** (the workbook leaves the trip uncharged, the job charges it) and **Job entered differently from the delivery note** (items, quantities or prices). The first three come from the dashboard figure of the note against the workbook's own; the last two from the job against the dashboard figure. Causes with no amount are left out. Figures and pricing are unchanged. This replaces the stale list of 26 differing notes: the screen now gives the live list with its causes.

**Files.** apps/api/src/dandi-jobs/compare.ts, apps/api/src/dandi-jobs/jobs-service.ts, packages/db/src/di-compare.ts, tests/unit/dandi-compare.test.ts, modification.md, apps/api/src/changelog/changelog-data.ts.

## Modification #336 — Compare with Excel: the Excel side now shows the workbook's own figure, and the daily trip cap is respected

- **Date:** 2026-11-30
- **Status:** Code complete — pull, restart the API (backend). No migration. Stacked on #335: merge that PR first.
- **Scope:** Service desk → Delivery & Installation → Compare with Excel (worked example and the monthly comparison).

**What changed.** The "Excel — master workbook" side of the worked example, and the Excel column of the monthly comparison, were reading the portal's recalculated revenue instead of the figure stored from the master workbook. For invoice 16101431 (2 fridges of 350 L) it showed AED 60 (the new fridge rule, 2 x 30) as "Excel" when the workbook says 114. Both now read the workbook figure (falling back to the portal figure only if no workbook figure is stored). The worked example also applies the daily trip cap: when the cap leaves a trip uncharged (here the salesperson's 3rd trip of the day) it says so, instead of "Rules give AED 174 ... the once-per-invoice transport is missing from the workbook row". Pricing and revenue figures are unchanged.

**Files.** packages/db/src/di-compare.ts, packages/db/src/revenue-dashboard.ts, apps/api/src/dandi-jobs/jobs-service.ts, apps/api/src/revenue-dashboard/logic-summary.ts, tests/unit/revenue-logic-summary.test.ts, modification.md, apps/api/src/changelog/changelog-data.ts.

## Modification #335 — Portal overrides now also lists the lines the new fridge rule changes

- **Date:** 2026-11-30
- **Status:** Code complete — pull, restart the API (the Rate card now returns the fridge effect), hard-refresh. No migration.
- **Scope:** Service Revenue dashboard, Rate card → Portal overrides.

**What changed.** The Portal overrides tab showed only the older rows that are re-priced at current rates. It now has a second box, **New fridge rule**, with lines changed, units and the change in revenue, and a fold "Every line the fridge rule changes" (date, invoice, customer, type, category, quantity, without the rule, with the rule, change, why). A line is listed when its portal revenue differs from the same calculation without the fridge rule (the invoice's fridge units decide batch or market rate, capacity and plug), using the current re-price setting. The tab badge counts both boxes. The Impact tab stays hidden until your own rates are locked. No rate, switch or revenue figure changed.

**Files.** apps/api/src/revenue-dashboard/service.ts, apps/web/src/app.js, tests/e2e/fridge-logic-switch.spec.ts, modification.md, apps/api/src/changelog/changelog-data.ts.

## Modification #333 — Rate card Rates tab: transport rows no longer show as categories

- **Date:** 2026-11-30
- **Status:** Code complete — pull and restart the API (backend parser). No migration. Then re-upload the master workbook (or press recalculate) so the Rate card re-reads it.
- **Scope:** Service Revenue dashboard, Rate card → Rates (Delivery + installation CSIDI and Installation only CSIII tables).

**What changed.** The CSIDI and CSIII tables listed four extra rows (REGIONAL TRANSPORT, Round Trip (AED), 60, 90) with 0.00 rates. They were never rates. The workbook's category list (column J) used to end at a blank row; the new Dishwasher row filled that blank, so the reader ran on into the transport block directly below. The reader now stops at the transport block. The real transport charges still show in their own "Once-per-invoice transport" card. No rate, discount or revenue figure changed.

**Files.** apps/api/src/revenue-dashboard/parser.ts, tests/unit/revenue-workbook.test.ts, modification.md, apps/api/src/changelog/changelog-data.ts.

## Modification #332 — Overview top card: Excel figure, portal figure and the difference

- **Date:** 2026-11-27
- **Status:** Code complete — pull, restart the API (the Overview summary now returns the Excel figure), hard-refresh. No migration.
- **Scope:** Service Revenue dashboard, Overview tab (replaces the small tag of #331 with a full card).

**What changed.** A wide card at the top of the Overview shows Total revenue (the portal figure) with three boxes: **Excel (locked)**, **Portal** and **Difference** (AED and %), two bars comparing Excel and Portal, and **Where the difference comes from**: older rows at current rates (from the Rate card re-price effect) and other portal rules (the remainder: fridge rule, installation discount, your own rates). The Excel figure and the difference follow the Overview filters (year, month, job type and the rest). The older-rows step is shown only when the filters are year and month only, and the Rate card switch is on; otherwise one "Portal rules" step is shown. People without Rate card access still see the three figures. The master Excel is never changed.

**Files.** packages/db/src/revenue-dashboard.ts (summary totals gain workbookRevenue), apps/web/src/app.js, apps/web/src/index.html, tests/e2e/overview-excel-vs-portal.spec.ts, modification.md, apps/api/src/changelog/changelog-data.ts.

## Modification #331 — Overview "Total revenue" card says it is the portal figure

- **Date:** 2026-11-27
- **Status:** Code complete — pull and hard-refresh (frontend only). No migration, no API restart.
- **Scope:** Service Revenue dashboard, Overview tab.

**What changed.** The Overview Total revenue card now carries a "Portal figure" tag with the words "after portal rules" and a link "compare with the Excel" that opens the Rate card tab, where the Workbook figure, Portal figure and Difference sit side by side. The number itself is unchanged: Overview always showed the portal figure (for example 118,226.75), while the Rate card also shows the master Excel figure (124,482.75). The card follows the Overview filters, so the Excel figure is not repeated beside it.

**Files.** apps/web/src/app.js, apps/web/src/index.html, modification.md, apps/api/src/changelog/changelog-data.ts.

## Modification #330 — Rate card simplified to three tabs: Rates, Fridge pricing, Portal overrides

- **Date:** 2026-11-27
- **Status:** Code complete — pull and hard-refresh (frontend only). No migration, no API restart.
- **Scope:** Service Revenue dashboard, Rate card tab.

**What changed.** The five tabs become three, named after what management asks. **Rates** keeps the price list and gains a banner "Override active: older locked rows are re-priced at current rates" with the AED effect and a link to the lines. **Fridge pricing** is unchanged. **Portal overrides** (formerly Older rows) holds the re-price switch and the list of every line that changes. The installation-only discount basis (formerly the Discount tiers tab) moves into a fold "Advanced rule (admin only)" at the bottom of Portal overrides, with its figures and Update tier basis button unchanged. The Impact tab is unchanged. No rate, switch or revenue logic changed.

**Files.** apps/web/src/app.js, apps/web/src/index.html, tests/e2e/fridge-logic-switch.spec.ts, modification.md, apps/api/src/changelog/changelog-data.ts.

## Modification #329 — Rate card: "saved" message shown inside the open tab, tier basis in the key figures

- **Date:** 2026-11-27
- **Status:** Code complete — pull and hard-refresh (frontend only). No migration, no API restart.
- **Scope:** Service Revenue dashboard, Rate card tab.

**What changed.** Clicking "Update tier basis" (and the other save buttons) did save, but the confirmation, or an error, was drawn above the tabs and was out of sight on a scrolled page, so it looked as if nothing happened. The message now appears at the top of the open tab and scrolls into view. The key-figure strip gains **Install tiers** (Whole invoice / Each line) so the saved choice is always visible. The three figures inside the Discount tiers card compare both options on purpose and do not change when the choice is saved.

**Files.** apps/web/src/app.js, modification.md, apps/api/src/changelog/changelog-data.ts.

## Modification #328 — Rate card page: key figures, section tabs, tooltips and the line list for older rows

- **Date:** 2026-11-27
- **Status:** Code complete — pull, restart the API (the older-rows effect now lists its lines), hard-refresh. No migration.
- **Scope:** Service Revenue dashboard, Rate card tab (look 1, Material, light).

**What changed.** Below the header and the "Rates locked" bar the page is now organised as: a strip of key figures (Workbook figure, Portal figure, Difference, Fridge pricing, Older rows), then five section tabs - Rates, Fridge pricing, Discount tiers, Older rows (with a lines badge), Impact - showing one section at a time. Every card heading and key figure has a small (i) tooltip in plain words for management. The Older rows tab gains a "What is the difference?" note, summary figures and a collapsible list **Every line that changes** (date, invoice, customer, type, category, quantity, as booked, current, change, why; up to 1,000 lines). The Change column is highlighted (red for a decrease, green for an increase) in both tables, and the primary button "Save re-price & recalculate" now sits in a bar right under the two options instead of at the bottom. Editing rates always shows the Rates tab. Layout and wording only: no rate or revenue logic changed.

**Files.** apps/web/src/app.js, apps/web/src/index.html, apps/api/src/revenue-dashboard/service.ts (repriceEffect.detail), tests/e2e/fridge-logic-switch.spec.ts.

## Modification #327 — "Older rows" switch: re-price the older locked rows at current rates

- **Date:** 2026-11-27
- **Status:** Code complete — needs pull, run the migration (npm.cmd run db:migrate), restart the API, hard-refresh; then choose "Current rates" in the Rate card and save
- **Scope:** Service Revenue dashboard, Rate card (admins). Portal only: the master workbook and its locked rows are not changed.

**What it does.** Older locked rows of the master workbook were booked at older rates (for example cookers at AED 80). A new card "Older rows (booked at older rates)" in the Rate card has two choices: **As booked (workbook)**, the default, or **Current rates**, which rebuilds the labour of those rows with the Rate card as it stands. Transport, quantities, rows fed live from the ERP and fridges (priced by the fridge logic) are left as they are. Later rate changes re-price these rows too. The card lists the affected lines by month and category with As booked, Current rates and Change, so the effect is seen before saving. "Save re-price & recalculate" re-prices every tab and export and writes an audit entry; "As booked" goes back at any time (the workbook figure of each line is always kept).

**Files.** packages/db/migrations/115_revenue_reprice_older.sql (column reprice_older on revenue_fridge_logic), packages/db/src/revenue-rate-overrides.ts, apps/api/src/revenue-dashboard/rate-overrides.ts (repriceAdjustments), apps/api/src/revenue-dashboard/service.ts (repriceEffect, saved with the fridge-logic settings), apps/web/src/app.js, tests/unit/rate-overrides.test.ts, tests/e2e/fridge-logic-switch.spec.ts.

## Modification #326 — One fridge on an invoice of 2 or more units pays the batch rate

- **Date:** 2026-11-27
- **Status:** Code complete — needs pull, API restart, hard-refresh, then Save & recalculate in the Rate card (no migration)
- **Scope:** Service Revenue dashboard, D+I Billing engine / New job, D+I Quote Calculator

**The rule.** Fridges used to be counted per size group only, so a single fridge on an invoice with other appliances was charged the market rate (100). Now the invoice total decides, as for every other category: a fridge that is the only unit on the invoice (per invoice number and job type, CSIDI and CSIII counted separately) pays the market rate (installation only 60); when the invoice has 2 or more units in total, one fridge pays the batch rate (400 L and under: base 30, minimum 20; over 400 L: special 60), still with no discount tiers. Separate invoice numbers are never combined.

**What changed.**

- groupLabour (dashboard) and fridgeGroupLabour (calculator) take the invoice total; the billing engine passes the CSIDI or CSIII total. The three implementations stay identical.
- Rate card, Pricing Masters help, fridge tips, Logic applied examples, Ask AI and export notes use the invoice-total wording.
- Layout: the long "Workbook shows" note in Logic applied now wraps inside its cell.
- Examples: invoice 16101581 portal 430 to 360, invoice 16101582 247 to 177. Expected portal total about AED 2,770 lower.

**Files.** apps/api/src/revenue-dashboard/fridge-scenario.ts, apps/api/src/dandi-jobs/pricing-engine.ts, apps/web/src/dandi-calc-core.js, apps/web/src/app.js, apps/web/src/index.html, apps/api/src/ai/workbook.ts, apps/api/src/revenue-dashboard/export.ts, tests (fridge-scenario, pricing engine, calc-core).
## Modification #325 — Dishwasher row in the Service Revenue Dashboard Rate card and Scenario test

**Date:** 2026-11-27

**Why.** Dishwasher was in Pricing Masters, but the dashboard's Rate card & Scenario test lists the categories of the uploaded master workbook, so it had no Dishwasher row until a workbook with that row was uploaded.

**What changed.**

- A stored upload whose workbook has no Dishwasher row now gets one, from the portal's own rates (Delivery + installation 60 / 100 / 35, Installation only 60 / 60 / 35), in front of Default. It follows Pricing Masters like the other categories.
- The Rate card, Scenario test, Apply to Pricing Masters and dashboard pricing all use it. A workbook that already has the row is left as it is.
- No past figure changes: there are no dishwasher invoices before 25 Nov.
- Test added (an upload without the row shows it, an upload with the row is not doubled). No migration. Restart the API, then hard-refresh.

**Status.** Code complete.

## Modification #324 — Dishwasher is a fourth Delivery + Installation rate category

**Date:** 2026-11-27 (effective 25 Nov 2026)

**Why.** The technical team confirmed that freestanding dishwashers are installed like washing machines and need their own rate card. Before this, a dishwasher could only be Delivery only.

**What changed.**

- New pricing category **Freestanding Dishwasher**. Rates copy the washing machine: Delivery + Installation (CSIDI) special 60 / market 100, Installation only (CSIII) special 60 / market 60, minimum 35. Same discount tiers, transport rules, capacity per trip and labour minutes as the washing machine. No litre bands, no plug line.
- Category Mapping: ERP group **DISH WASHER** is added as installable and linked to Freestanding Dishwasher. Built-in dishwashers stay outside this rate card and follow the Thomson Quote Calculator.
- Pricing Masters (Admin Entry), the Revenue Rate card, New job live price, the D+I Quote Calculator (fourth appliance row) and the Service Revenue Dashboard logic summary, scenario run and Excel export all include the fourth category.
- Saved masters from before this change get the dishwasher entries automatically on read, save and restore. Values an admin already typed are never overwritten.
- Fridge, washing machine and cooker rates and capacities are unchanged. No past figure changes (no dishwasher installation history exists).
- Tests: engine (single, pair, mixed note, installation only), calculator, legacy configuration fill, masters and mapping suites pass.

**Needs you.** Pull, run `npm.cmd run db:migrate` (migration 114), restart the API, hard-refresh.

**Status.** Code complete.

## Modification #323 — Sticker button on every row of the Service job cards list

**Date:** 2026-11-26

**Why.** To print a unit sticker you had to open the job first. It is a daily task, so it now sits in the list.

**What changed.**

- A new last column, **Sticker** (with an info tooltip), and a printer-icon button on every job card row. One click prints with the option saved in Label settings: A or B opens the sticker for that job, C prints the barcode label for that job. The job is not opened.
- Hover or keyboard focus shows a tooltip with the active option, for example "Print sticker · Option C · 6 per label". It follows Label settings after you save them.
- While the job is loading the button shows a small spinner.
- An amber dot on the button means the serial number is missing. It still prints with "S/N missing", as inside the job.
- If a required detail is empty, the same "Sticker cannot be printed yet" pop-up opens as inside the job.
- Tick boxes, the selection bar and opening a job from its reference are unchanged.
- Tests: new e2e test for the list button (option C and A), label, scan, printing and tooltip suites pass. No migration, no API restart, hard-refresh only.

**Status.** Code complete.

## Modification #322 — Option D (barcode stickers on an A4 sheet) removed from Label settings

**Date:** 2026-11-26

**Why.** The A4 sticker sheet is not needed for the service operations; labels print on the Zebra roll.

**What changed.**

- Label settings now has three options: **A**, **B** and **C** (Option D and its Sheet type, Start at cell and New sheet are gone).
- The print pop-up, the Service job cards selection bar and the Delivery + Installation buttons no longer have the A4 sheet wording or start-cell picker.
- A computer that still had option D saved uses option C from now on (its barcode label); it can be changed in Label settings.
- Options A, B and C, the short barcode keys and Scan a unit are unchanged.
- Tests updated (unit and e2e). No migration, no API restart, hard-refresh only.

**Status.** Code complete.

## Modification #321 — Barcode label (option C) overlap fix when a delivery note field holds several notes

**Date:** 2026-11-26

**Why.** In Delivery + Installation, option C with 8 per label printed overlapping text ("NAW-16150014,16150010" in both columns). The delivery note field held two notes, so the short code did not apply, the portal fell back to the full long text and each cell was wider than its half of the label.

**What changed.**

- The barcode key uses the **first** delivery note ("NAW-16150014,16150010", unit 3 gives 1615001403) and the text under it is short: "NAW-16150014-3 +1" (the +1 means one more note on the job). Names with letters before the number, like NAW-, work too.
- **Scan a unit** finds the job when the scanned note is any one of the notes in the field.
- Cell text can never run wider than its cell now (it is cut with "…" instead of overlapping).
- Tests: unit test for a two-note job with 8 units, scan and label e2e pass.
- No migration, no API restart, hard-refresh only.

**Status.** Code complete, in PR #249.

## Modification #320 — Label settings options C and D (barcode label and A4 sheet), now in Delivery + Installation too

**Date:** 2026-11-26

**Why.** Management asked to print several job barcodes on one sticker (5, 6 or 8), and the service team wanted the printing choice in Delivery + Installation as well as in Service job cards. The long job number (JBC-2026-00301) also forced thin 2-dot bars on the Zebra, which print light.

**What changed.**

- **One polished Label settings dialog** (replaces the old one) with four options and a live preview of the real print: **A** two stickers on a 4 x 6 in label (as before), **B** one 100 x 75 mm sticker (as before), **C** barcode label on the Zebra 4 x 6 in roll (5 jobs in rows with an optional visit barcode, or 6 or 8 per label; more jobs print on the next label automatically), **D** barcode stickers on an A4 sheet (6 or 8 cells, with Start at cell; the next free cell is remembered and moves on after each print; New sheet resets it). Shift right and down, tooltips on every field, test label or test sheet.
- **Compact barcode keys** for C and D (Code 128 set C, digits only): J26000301 for JBC-2026-00301, V26000112 for WI-2026-00112, 1610143101 for delivery note 16101431 unit 1. They fit 3-dot bars (0.375 mm), 101 modules instead of 189. The A and B stickers are unchanged.
- **Scan a unit** reads the compact keys and the long forms, and a visit code (WI- reference, or its compact key) lists every job card of that visit with an Open button.
- **Service job cards:** tick boxes in the list (select all), a selection bar with the active option, and Print stickers / Print barcode label / Print barcode stickers that follows the saved option; a pop-up lists the jobs (S/N missing is a warning, missing required details stop the print as before) and for an A4 sheet asks for the start cell. A Label settings button (with the active option as a badge) sits on the list and on the job card.
- **Delivery + Installation:** Label settings on the Jobs list and in every job's Unit stickers box. With A or B nothing changes. With C or D the main button prints one barcode label for the whole delivery note; the customer warranty sticker keeps its own button (Print customer stickers) and always prints readable.
- Walk-in stickers follow the saved option too (with C or D one barcode label with the visit barcode).
- Settings stay per computer (browser storage), shared by both sections.
- Tests: tests/unit/label-core.test.ts (4 new), tests/e2e/label-options.spec.ts, tests/e2e/scan-lookup.spec.ts (compact keys).

**Not included.** Photo of a real print is still awaited, so bar darkness on the Zebra is not yet confirmed; no change to the A and B sticker barcodes (they could use the compact key later). The Print unit sticker button of a single job card prints one barcode when C or D is saved.

**Files.** apps/web/src/label-core.js, apps/web/src/app.js, apps/web/src/index.html, tests, modification.md, changelog-data.ts.

**Needs you:** pull and hard-refresh (Ctrl+Shift+R). No migration, no API restart.

## Modification #319 — My notes: smaller side tab, swatches stay round

**Date:** 2026-11-25

**Why.** The minimised "My notes" tab on the right edge was a little big, and when the note panel was made as narrow as possible the colour dots were squeezed into ovals.

**What changed.** The tab is smaller (34 x 108 px instead of 46 x 150, smaller icon, label and dot). The five colour dots keep a fixed round size at every panel width; at the narrowest width the title and the saved text shrink instead (the saved text shows "..." when it does not fit). Look only: no API, no migration.

**Files.** apps/web/src/index.html, modification.md, changelog-data.ts.

**Needs you:** pull and hard-refresh (Ctrl+Shift+R). No migration, no API restart.

## Modification #318 — My notes: floating private note panel on every page

**Date:** 2026-11-25

**Why.** Users wanted a professional sticky note that is always on screen while they work (call-backs, S/Ns to check, reminders), without leaving the page they are on.

**What changed.**

- A floating "My notes" panel for every signed-in user, available on every page and kept when moving between pages. It sits above the Live Chat button; the minimised tab sits on the right edge.
- Minimised tab: drag it up or down the right edge to where it suits you (a plain click opens the note); the dot on it shows the note has text.
- Resizable: drag the grip at the top-left corner. Long notes scroll inside the panel.
- Five muted colours (Navy, Slate, Teal, Plum, Sand), smooth open and close, Add time (stamps the date and time), Clear (asks twice).
- Private to each user and saved to the account (not just the browser), so it follows the user to another computer. It is also kept in the browser for an instant show after refresh. Text, colour, size, tab position and open or minimised are all remembered. Saving is automatic; the footer shows Saved HH:MM.
- Not shown in the chat pop-out window and not printed.
- New API: GET and PUT /api/me/note (any signed-in user, own note only; PUT takes only the fields that changed). Migration 113 adds user_notes.
- Tests: tests/integration/user-notes.test.ts; tests/e2e/my-notes.spec.ts.

**Not included.** No shared team notes, no notes per job card, no rich text. A note is limited to 20,000 characters.

**Files.** packages/db/migrations/113_user_notes.sql, packages/db/src/user-notes.ts, packages/contracts/src/index.ts, apps/api/src/user-notes/routes.ts, apps/api/src/auth/application-auth.ts, apps/api/src/api/route-catalog.ts, apps/api/src/api/openapi.ts, apps/web/src/app.js, apps/web/src/index.html, tests, modification.md, changelog-data.ts.

**Needs you:** pull, run `npm.cmd run db:migrate` (migration 113), restart the API, hard-refresh (Ctrl+Shift+R).

## Modification #317 — Walk-in job card: several units in one visit

**Date:** 2026-11-25

**Why.** B2B customers often bring several units at once (for example 5 of one model, each with its own S/N, plus 2 of another model). CCE had to retype the customer and every item for each unit, and the open-records warning made the form feel blocked.

**What changed.**

- Walk-in form: the customer is entered once. "Items brought in" holds one line per model (model, brand, description, warranty, quantity, fault for all). Each line has one row per unit (S/N, purchase date, invoice no., optional different fault). "Add another model" adds a line. Paste or scan S/Ns fills the rows in order. Blank S/Ns are allowed and the card shows them as missing.
- One job card is still opened per unit, so billing, parts, stickers and delivery are unchanged. All cards of a visit share a visit reference WI-YYYY-NNNNN. A retry or double press never creates duplicate cards (request key).
- Same serial number: a red stop only when that S/N is already on an open job card. A card stops counting when its job status is BER, Cancelled or it is Delivered. The row can be confirmed with "Different repair, open anyway". Open appointments and complaints with the same S/N, and same model already open for the customer, are amber information only. The same S/N twice in one visit is stopped.
- Units per visit limit: default 10. Only an administrator can change it, in Admin > Masters > Walk-in.
- After saving: one result table, one combined intake receipt, one sticker print, "Add more units for this customer" (keeps the customer, resets the items) and "New customer". A single unit still opens the same screen as before.
- Schedules > New request: the Purchase details note from #316 is now a tooltip (the tooltips test requires no inline notes).
- New API: POST /api/job-cards/walk-in/visit, POST /walk-in/serial-check, GET and PUT /walk-in/settings, GET /api/job-cards/visit/{reference}.
- Migration 112 adds the visit columns, the serial index, the walk_in_settings table and the walk_in_visit reference counter.
- Tests: tests/integration/walk-in-visit.test.ts; tests/e2e/walk-in-visit.spec.ts.

**Not included.** Two visits entered at the very same moment with the same S/N are not hard-locked against each other. Appointment and complaint creation are unchanged. "Request warranty approval for all units" and searching job cards by visit reference in the screen are not built yet (the API route exists).

**Files.** packages/db/migrations/112_walk_in_visits.sql, packages/db/src/walk-in-settings.ts, packages/db/src/job-cards.ts, packages/db/src/references.ts, packages/contracts/src/index.ts, apps/api/src/job-cards/service.ts, apps/api/src/job-cards/routes.ts, apps/api/src/api/route-catalog.ts, apps/api/src/api/openapi.ts, apps/web/src/app.js, apps/web/src/index.html, tests, modification.md, changelog-data.ts.

**Needs you:** pull, run `npm.cmd run db:migrate` (migration 112), restart the API, hard-refresh (Ctrl+Shift+R).

## Modification #316 — Schedules: optional Purchase details (S/N, Invoice number, Invoice date, Received date)

**Date:** 2026-11-25

**Why.** Technicians need the serial number and purchase invoice details on the visit, but CCE often do not have them when scheduling. They must be optional at booking, and the technician writes any missing one by hand on the printed appointment sheet.

**What changed.**

- New optional "Purchase details" card on Schedules > New request: S/N (serial number), Invoice number, Invoice date, Received date (the day the customer received the unit), each with a tooltip. None blocks Save or Book. Each extra item of a multi-item visit has its own four fields, and visit drafts keep them.
- Appointment detail shows a Purchase details section.
- Appointment sheet (Daily schedule print): the old Reference section is replaced by Purchase details (two fields per row). An entered field prints its value; a blank one prints a ruled write-in line, not a red "Not entered" gap. The Complaint source and Complaint ref moved into the top Customer box. The sheet stays on one A4 page (Work done and Parts used boxes are slightly shorter).
- Job card prefill from a completed appointment now fills Serial number (from S/N) and Purchase date (from Invoice date). The purchase invoice number is not copied, because the job card Invoice no. is the service invoice.
- Migration 111 adds serial_no, invoice_number, invoice_date, received_date to appointments (all nullable).
- Tests: tests/integration/appointment-purchase-details.test.ts (save, visit items, daily list, job card prefill); e2e in phase4-scheduling.spec.ts (form payload, print with blank and entered fields).

**Not included.** There is no general appointment edit route yet, so a value forgotten at booking is written on the sheet or entered on the job card (Serial number, Purchase date).

**Files.** packages/db/migrations/111_appointment_purchase_details.sql, packages/db/src/appointments.ts, packages/db/src/daily-list.ts, packages/contracts/src/index.ts, apps/api/src/job-cards/service.ts, apps/api/src/api/openapi.ts, apps/web/src/app.js, apps/web/src/index.html, tests, modification.md, changelog-data.ts.

**Needs you:** pull, run `npm.cmd run db:migrate` (migration 111), restart the API, hard-refresh (Ctrl+Shift+R).

## Modification #315 — Job entry Live price: daily trip cap note

**Date:** 2026-11-25

**Why.** Billing, Budget vs actual and the dashboard charge only the highest 2 transport trips per salesperson per service date, but job entry prices one note at a time, so a user could see a transport charge on screen that Billing later leaves uncharged (for example 16101431, trip 3 of 3 for RENEESH JOSE on 12 Oct).

**What changed.** Under Live price a short "Daily trip limit" note appears (display only, the Live price figure is not changed). It looks at the same salesperson's completed Delivery + Installation notes on the same service date and ranks this note the way Billing does (highest charge first, lower ERP delivery note first on a tie). Three cases: this trip would not be charged (warning style, says which trip of how many); this trip is charged but pushes another note out of the cap; this is the last charged trip of the day. No note for a first trip, for notes without transport, or when the cap is off in the D+I Transport rules tab; the limit follows that tab. The price also re-calculates when the service date, salesman or delivery note changes. Counts completed jobs only. The Excel export is not changed.

**Files.** apps/api/src/dandi-jobs/trip-note.ts (new), apps/api/src/dandi-jobs/jobs-service.ts, apps/web/src/app.js, apps/web/src/index.html, tests/unit/dandi-trip-note.test.ts, tests/e2e/delivery-installation.spec.ts, modification.md, changelog-data.ts.

**Needs you:** pull, restart the API, hard-refresh (Ctrl+Shift+R). No migration.

## Modification #314 — Service Revenue Dashboard follows the portal rules: Logic applied shows portal figures, installation-only tiers on the invoice total

**Date:** 2026-11-25

**Why.** The Logic applied invoice lookup explained the master workbook's own figures (for example 16101431 at 114 and 16101171 at 200) while the dashboard held different portal figures, and installation-only (CSIII) lines were still priced on each line's own quantity as the workbook does.

**What changed.** New admin switch on the Rate card, "Installation-only (CSIII) discount tiers": **Whole invoice (portal rule, the default)** or **Each line on its own (workbook)**, with the total of the 40 installation-only lines under each setting shown beside it. With the portal rule on, the dashboard re-prices installation-only lines on the invoice's total installation units (fridges follow the fridge capacity rule and have no tier). The Logic applied invoice lookup, and the example opened with the tab, now show the portal figure of every line with a Capacity column, a "How it is priced (portal rules)" column and the workbook's figure beside it; the badge reads "Installation-only invoice" where that is the case. The Excel export gets an "Installation-only tiers" line in the Summary and a reason tag "Installation-only invoice tier" on the lines this moves. Workbook figures are kept, so either setting is reversible.

**Files.** packages/db/migrations/110_revenue_install_tier_basis.sql, packages/db/src/revenue-rate-overrides.ts, apps/api/src/revenue-dashboard (service, rate-overrides, scenario-run, pricing-logic, logic-summary, export), apps/web/src/app.js, tests, modification.md, changelog-data.ts.

**Needs you:** pull, `npm.cmd run db:migrate`, restart the API, hard-refresh (Ctrl+Shift+R). Then open Rate card and press **Update tier basis** once: it re-prices the dashboard under the whole-invoice rule. Existing installation-only lines keep the workbook's rate when the row is locked history; only the tier moves.

## Modification #313 — D+I Quote Calculator layout fix, grouped quantities; job entry capacity column and price breakdown

**Date:** 2026-11-25

**Why.** After #312 the calculator page looked broken, and job entry showed no fridge capacity or price detail.

**What changed.** Fixed a markup slip that closed the calculator's left column one tag early, which pushed Special discount, Client details and Price breakdown out of the grid. Quantities are grouped (Refrigerators, Other appliances, Add-ons) with full labels and a rule line under each fridge box. D+I job entry gets a Capacity column and a "How this price is calculated" table under Live price (master rate, tier, net rate, labour, transport, revenue and the rule applied per line).

**Files.** apps/web/src/app.js, apps/web/src/index.html, modification.md, changelog-data.ts.

**Needs you:** pull, hard-refresh (Ctrl+Shift+R). No migration, no API restart.

## Modification #312 — New fridge and 13A/15A plug logic in the D+I Quote Calculator, Pricing Masters and D+I Billing engine

**Date:** 2026-11-25

**Why.** The new fridge and plug logic already drives the Service Revenue Dashboard (#304 to #306). The quote calculator and the billing engine still priced every fridge as one size with discount tiers, so a quote or a job entered in the portal could disagree with the dashboard.

**What changed.**
- **One source of truth.** The fridge and plug settings (base rate, second tier, minimum, Option A / B, plug amount, new / old switch) are the single row the Rate card already saves. New read route `GET /api/pricing-config-fridge-logic` (any of pricing_config.read, quote_calculators.use, di_jobs.read, revenue_dashboard.read) feeds the calculator and the Pricing Masters card.
- **D+I Quote Calculator.** With the new logic on, the single Fridge box becomes two (400 L and under / over 400 L) and a 13A/15A plug box is added. Fridges are priced as a group with no discount tiers (1 unit market; 2 to 10 base; above 10 second tier; over 400 L: 1 unit market, 2 or more special), only when the quote is one customer at one site, otherwise market per unit. The plug is amount x quantity, no discount, not a unit, trip or crew-adjusted, and is excluded from the average per unit; the printed quote shows it as its own line. Washing machines and cookers are unchanged. With the old logic switched on the calculator is exactly as before. The group rule is a copy of the dashboard's, and a unit test keeps the two equal.
- **Pricing Masters (D+I Admin Entry).** New card "Fridge pricing and 13A/15A plug" showing the same settings; editing needs revenue_dashboard.rate_card_edit, saves through the Rate card route (which also re-prices the dashboard and is audited). Market and special stay the D+I fridge rates of the table on the same page.
- **D+I Billing engine (job entry).** Fridge lines of CSIDI and CSIII are priced as groups per job type and size, litres from the Stock Master (400 L and a warning when unknown), no discount tiers; fridge units still count for the note's tiers, batch rate and transport. A REPAIR-MATERIAL line is the plug: amount x quantity, not a unit or transport, error on a Delivery only line, not charged (warning) under the old logic. Following the Rate card switch. The dashboard still reads only the master workbook.
- **Verified on the Oct 22 master** (see the PR): old logic with workbook rates equals the workbook (123,559.75); the new logic equals a hand calculation for all 167 fridge groups.

**Files.** apps/web/src/app.js, apps/web/src/dandi-calc-core.js, apps/api/src/dandi-jobs/pricing-engine.ts, service.ts, jobs-service.ts, apps/api/src/pricing-config/routes.ts, service.ts, apps/api/src/api/route-catalog.ts, tests (unit, integration, e2e), modification.md, changelog-data.ts.

**Needs you:** pull and restart the API; hard-refresh (Ctrl+Shift+R). No migration. REPAIR-MATERIAL must be in the Stock Master to be picked in job entry.

## Modification #311 — Logic applied: "How fridges are priced" as three tiles

**Date:** 2026-11-25

**Why.** You preferred the three-tile layout (Option B) to the table in #310.

**What changed.** Three tiles: 400 L and under (1 unit, 2 to 10 units, units above 10), over 400 L (1 unit, 2 or more units) and the 13A/15A plug (each plug, times quantity, on top of the cooker rate), with the four short notes kept below (no volume discount tiers; other categories unchanged including their discount tiers; litres from the Stock Master, no litres = 400 L and flagged; workbook not changed). Rates still read from the Rate card. Display only: no figure changes.

**Files.** apps/web/src/app.js, apps/web/src/index.html, modification.md.

**Needs you:** pull, hard-refresh (Ctrl+Shift+R). No migration, no API restart.

## Modification #310 — Logic applied: "How fridges are priced" as a rate table

**Date:** 2026-11-25

**Why.** The card was six long sentences with the rates buried inside them and confused readers.

**What changed.** One short table: fridge size, units on the invoice and the rate per unit (400 L and under: 1 unit, 2 to 10 units, units above 10; over 400 L: 1 unit, 2 or more units; the 13A/15A plug as its own row), with a four-line footer for the notes (no volume discount tiers, other categories unchanged, litres from the Stock Master, workbook not changed). Every rate is still read from the Rate card, so an admin rate change shows at once. Display only: no figure changes.

**Files.** apps/web/src/app.js, apps/web/src/index.html, modification.md.

**Needs you:** pull, hard-refresh (Ctrl+Shift+R). No migration, no API restart.

## Modification #309 — Worked example: repair and delivery invoices with the same number are separate documents

**Date:** 2026-11-25

**Why.** The ERP numbers each document series on its own (confirmed with the ERP team), so a repair invoice (CSIJO / CSIJW) can carry the same number as an unrelated delivery or installation invoice (CSIDI / CSIDO / CSIII). In the Logic applied worked example, picking invoice 16101035 showed a November repair and a July delivery for another customer under one total. In the Oct 22 master, 16 numbers (16101019 to 16101036, except 16101021, 16101034) are used this way.

**What changed.**

- An invoice is now its number plus its job family (repair, or delivery / installation). The picker lists one row per family and each card total equals its dropdown row.
- A pasted number that exists in both families shows two cards, each labelled "Repair invoice" or "Delivery / installation invoice". "number::repair" or "number::delivery" can also be pasted.
- A repair card has no transport note; the trip and cap notes of the Export report are limited to delivery lines; the summary worked example no longer mixes the two series.
- Display only: no rate, revenue figure or total changes. Delivery lines of one invoice (CSIDI, CSIDO, CSIII) stay together.

**Files.** packages/db/src/revenue-dashboard.ts, apps/api/src/revenue-dashboard/service.ts, export.ts, logic-summary.ts, apps/web/src/app.js, index.html, tests/integration/revenue-invoice-family.test.ts, modification.md.

**Needs you:** pull, restart the API, hard-refresh (Ctrl+Shift+R). No migration.

## Modification #308 — Logic applied: rate chips back to small inline pills

**Date:** 2026-11-25

**Why.** After #306/#236 the Logic applied tab showed each live rate as a full-width stacked box and broke every sentence. The chip used the class name `rl-live`, which the old live-example panel already used for a grid layout, so the panel style won.

**What changed.** The chip has its own class (`rl-rate`) and is now a small rounded pill that sits inside the sentence, in How fridges are priced and in Worked examples. Rates are still read from the Rate card. No figures, logic or data change.

**Files.** apps/web/src/app.js, apps/web/src/index.html, tests/e2e/fridge-logic-switch.spec.ts, modification.md.

**Needs you:** pull, hard-refresh (Ctrl+Shift+R). No migration, no API restart.

## Modification #307 — Fridge pricing step 2: Export report, Ask AI notes, Scenario wording, compact look, "13A/15A"

**Date:** 2026-11-24

**Why.** Step 1 (#306) put the new fridge logic live. This step makes the exports and notes say so, keeps the totals consistent everywhere, and tidies the look.

**What changed.**

- Export report (.xlsx): the Summary names the new fridge logic with the rates it used (read from the saved settings and the Rate card, never typed), shows the workbook figure, the portal figure and the difference, and the number of fridge lines on the default 400 L. The job sheet gains Workbook revenue, Fridge litres, Litres source, Default litres, Fridge rule applied and 13A/15A plug columns, and fridge or plug lines that differ from the old-logic rebuild are labelled "New fridge logic" or "13A/15A plug" in "Why they differ" instead of looking like errors. The Revenue Logic sheet says the new fridge logic is in force.
- Total check: on your master with the settings used in testing, the dashboard total, the Export report total and the Scenario test total are the same (120,913.50 in the test; workbook 123,559.75).
- Ask AI: the revenue data it is given now carries a plain description of how fridges and the 13A/15A plug are priced (rates from the saved settings), or says the old logic is in force.
- Scenario test: the labels now read "Old logic (live rates)" and "New logic (these rates)", and its note says the live dashboard follows the logic chosen on the Rate card.
- Rate card and Scenario test: compact look (slimmer header, smaller boxes and tables, rate tables beside the fridge rules, compact result figures); the fridge switch is an iPhone-style New logic / Old logic pill with the workbook, portal and difference figures beside the rules, and its save button reads "Save & recalculate".
- Wording: "13A plug" is now "13A/15A plug" on every screen, note, export and rule text. Figures are not changed.

**Files.** apps/api/src/revenue-dashboard/export.ts, service.ts, scenario-run.ts, scenario-export.ts, fridge-scenario.ts, apps/api/src/ai/workbook.ts, apps/web/src/app.js, apps/web/src/index.html, tests (export sheets, scenario run), modification.md.

**Needs you:** pull, restart the API (export and Ask AI wording are in the API), hard-refresh. No migration. Then download Export report (.xlsx) and compare its Summary with the Rate card figures.

## Modification #306 — Fridge pricing: new logic live, with a Rate card switch (step 1 of 3)

**Date:** 2026-11-24

**Why.** After testing on the Scenario test tab, management confirmed the new fridge logic and the 13A plug charge. This step puts them live on the Service Revenue Dashboard, with a way back.

**What changed.** Fridges now follow the new logic on every invoice, past months included: a size group of 400 L and under uses the market rate for one unit, the base rate for 2 to 10 units and the second-tier rate for units above 10; over 400 L uses the market rate for one unit and the special rate for 2 or more. No volume discount tiers for fridges. 13A plug lines (item code REPAIR-MATERIAL) on CSIDI and CSIII are charged the plug amount times the line quantity, on top of the cooker rate. Washing machines, cookers and all other categories are unchanged. All rates are read from the Rate card and the new "Fridge pricing" card (base rate, second tier, minimum, whether the second tier covers only the units above 10, plug amount), so a change by an admin changes the figures and every note. The master workbook is not changed: each line keeps its workbook figure and the Rate card shows the workbook figure beside the portal figure. Because the figures are stored on each revenue line, Overview, Explorer and Reports follow the new logic from this step. The Logic applied tab has two new sections, "How fridges are priced" and "Worked examples", with every rate shown from the Rate card. New table revenue_fridge_logic holds the saved settings and the switch.

**Look.** The Rate card and Scenario test tabs are tighter: slimmer header, smaller boxes and tables, rate tables side by side with the fridge rules, and the fridge switch is an iPhone-style New logic / Old logic pill with the workbook, portal and difference figures beside it.

**Go back any time.** Rate card > Fridge pricing > Old logic (admins only, press "Save & recalculate"). The figures return to the old logic exactly; the Logic applied sections for fridges are shown only while the new logic is on. Back up the staging database before the first run.

**Also changing in the next steps.** Step 2: Export report (.xlsx) logic note and a sheet naming the logic used, fridge litres and the Default litres flag, Ask AI notes, and a check that dashboard total = Export report total = Scenario total. Step 3: Pricing Masters, D+I Billing engine and the D+I Quote Calculator (13A plug quantity field).

**Files.** packages/db/migrations/109_revenue_fridge_logic.sql, packages/db/src/revenue-rate-overrides.ts, apps/api/src/revenue-dashboard/scenario-run.ts (fridgeRevenue), service.ts, routes.ts, apps/api/src/api/route-catalog.ts (PUT /api/revenue-dashboard/fridge-logic), apps/web/src/app.js, apps/web/src/index.html, tests/unit/scenario-run.test.ts, modification.md.

**Needs you:** pull, npm.cmd run db:migrate, restart the API, hard-refresh. The new logic is on straight away for the active workbook (the figures are recalculated when the settings are saved or a workbook is uploaded; press "Save & recalculate" once to refresh the current upload).

## Modification #305 — Scenario test: 13A plug line (REPAIR-MATERIAL)

**Date:** 2026-11-24

**Why.** ERP now bills the 13A plug on a cooker job as its own line with value 0 (item code REPAIR-MATERIAL, "SERVICE - MATERIAL PURCHASE FOR REPAIR/INSTALLATION", seen on invoice 16101580). The portal charges an amount you set for each plug.

**What changed.** The Scenario test tab now counts the REPAIR-MATERIAL lines of CSIDI and CSIII invoices (read from the master's Net Sale Current sheet) and adds the plug amount (15 now, editable on the tab) times the line quantity, on top of the cooker rate. No discount, not counted as a unit, a trip or transport. A new "13A plugs (new)" row shows in the totals and the by-category table, each plug invoice is listed with its rule, and the Excel export carries the plug count and total. A plug line whose invoice has no revenue line is listed as not matched. Live figures are not changed (the live switch is still to come).

**Files.** apps/api/src/revenue-dashboard/fridge-scenario.ts, scenario-run.ts, scenario-export.ts, service.ts, apps/web/src/app.js, tests/unit/scenario-run.test.ts, tests/e2e/rate-scenario.spec.ts, modification.md.

**Needs you:** pull, restart the API (no migration), hard-refresh. To see it work, upload a master that includes the plug invoice (for example 16101580) and open Scenario test.

## Modification #304 — Service Revenue Dashboard: Scenario test tab (new fridge logic, test only)

**Date:** 2026-11-24

**Why.** Management wants fridges priced by size and quantity instead of the volume discount tiers. Because it touches the whole dashboard, it is tried first on a copy: nothing live changes until you confirm.

**What changed.** New "Scenario test" tab next to the Rate card on the Service Revenue Dashboard. It runs your uploaded workbook through the new fridge logic next to the current logic and shows both totals and the difference: by category, job type and salesperson, and line by line with the rule that priced each invoice. Scenario rates are editable on the tab (they start from the live rates) and are never saved. New fridge logic, CSIDI and CSIII: fridge 400 L and under = 1 unit market rate, 2 to 10 units base (30), over 10 second tier (20; temporary Option B charges only the units above 10, Option A charges all units, switch on the tab), no discount tiers, minimum 20; fridge over 400 L = 1 unit market rate, 2 or more the special rate (60), no discount tiers. Units are counted per invoice, per job type and per size. Washing machines, cookers and all other categories keep today's logic. Litres come from the Stock Master by the model in the sales workbook; a model with no litres is priced as 400 L and flagged "Default litres" (also listed on its own sheet in the export). The 13A plug amount is a setting (15) but no plug line is counted until the ERP line wording is given. "Export comparison (.xlsx)" downloads Summary, By category, By job type, By salesperson, Changed invoices and Default litres. On your Oct 22 workbook: current 121,175.25 (matches the dashboard), new logic 121,038.00 with the starting settings; 172 fridge lines, 3 on the default.

**Files.** apps/api/src/revenue-dashboard/fridge-scenario.ts, scenario-run.ts, scenario-export.ts (new), service.ts, routes.ts, pricing-logic.ts and rate-overrides.ts (two helpers exported), apps/api/src/api/route-catalog.ts (GET /api/revenue-dashboard/scenario, POST .../scenario/run, POST .../scenario/export), packages/db/src/stock-master.ts (capacityForCodes), apps/web/src/app.js, apps/web/src/index.html, tests (unit x2, e2e), modification.md.

**Needs you:** pull, restart the API (no migration), hard-refresh, open Service Revenue Dashboard > Scenario test, compare, tell me which option (A or B) and rates to keep.

## Modification #303 — Stock Master: fridge capacity (litres)

**Date:** 2026-11-24

**Why.** Management wants fridges up to 400 L and fridges over 400 L priced differently on Delivery + installation and Installation only. The master carries no litres, so the portal now reads them from the item description. This step only stores and shows the litres; nothing is priced from them yet (the Rate card scenario test comes next).

**What changed.** For Fridge and Freezer items the ERP Item Listing upload now works out a capacity in litres from the description (a number with L, LTR or LITRES; gross when gross and net are both written; cubic feet converted; a range in the sub group name; otherwise 400, marked "Default 400"; figures under 20 L or over 1,500 L are marked for checking). Admin > Masters > Stock master has a new "Fridge capacity (litres)" card: counts by source, a review list (Default 400 first), search, typing litres for one item (kept when a new file is uploaded), "Use description" to hand it back, and "Work out all again" for items stored before this change. On your master file: 2,185 fridges and freezers, 1,366 read from the description, 12 cubic feet, 8 gross, 3 from the sub group, 6 to check, 790 default 400.

**Files.** packages/db/migrations/108_stock_capacity_litres.sql, packages/db/src/capacity-litres.ts, packages/db/src/stock-master.ts, apps/api/src/stock-master/service.ts and routes.ts, apps/api/src/api/route-catalog.ts (GET /api/stock/capacity, PUT /api/stock/capacity/:itemCode, POST /api/stock/capacity/recalculate), apps/web/src/app.js, tests (unit, integration, e2e), modification.md.

**Needs you:** pull, npm.cmd run db:migrate, restart the API, hard-refresh, then press "Work out all again" once on the Stock master page (or upload the master again).

## Modification #302 — Thomson quotation print: services, VAT and terms and conditions

**Date:** 2026-11-23

**Why.** Management asked for the Thomson quotation print to state clearly what the customer is paying for, how transport is handled on phase-by-phase work, and the terms the work is done under.

**What changed.** Print only; the calculator screens, the review step and Issued quotes keep the separate Transport column. On the printed Thomson quotation: (1) transport is never named, the customer's share is added into one "Services" column (on a single-unit quote the round trip and call-out go into it the same way); the "Customer transport share" row is gone. (2) Total excluding VAT, VAT 5% and Total including VAT. (3) A "Services in this quotation" table built from the ticks (Site Survey, Project Management Fee, Testing & Commissioning, Training): Included with the count and rate, or Not included, each with a plain explanation. (4) "Phase to phase" now reads "Phase by phase", and phased projects get a "Phased work and site visits" box with the price of an extra visit (the customer's share of the round trip; the full round trip at 0% and 100%), saved with the quote. (5) Standard Terms and conditions (scope, site readiness, access, storage, phased work and extra visits, changes, delays, handover in 3 working days, warranty as per the sales terms with nothing extra, liability, rescheduling with 14 days' written notice, validity 30 days, UAE law). No waiting-time charge and no payment clause for now.

**Files.** apps/web/src/thomson-terms-core.js (new), apps/web/src/app.js, apps/web/src/index.html, packages/contracts/src/index.ts, tests/unit/thomson-terms-core.test.ts, tests/e2e/thomson-quote-calculator.spec.ts, modification.md.

**Needs you:** pull, restart the API (the quote schedule has one new optional field; no migration), hard-refresh. Quotes saved before this change print the same new wording; the extra-visit price appears once a phased quote is saved again. Management or legal should confirm the clauses (the 14-day notice has not been checked against UAE consumer law).

## Modification #301 — Rate card: column headings Market and Special

**Date:** 2026-11-20

**Why.** After #300 the Rate card tab still showed the old words "Batch" and "Standard" in its table headings and in the effect lines.

**What changed.** Label rename only: the Rate card tab's delivery + installation and installation-only table headings, the rate names in the effect list, and the base rate table in the Rate card view now read Special (was Batch) and Market (was Standard). No figures or rules change.

**Files.** apps/web/src/app.js, modification.md.

**Needs you:** pull and hard-refresh (no restart, no migration).

## Modification #300 — Rate card: "Standard rate" is now "Market rate", "Batch rate" is now "Special rate"

**Date:** 2026-11-20

**Why.** Management wanted the Rate card to use the terms Market rate and Special rate.

**What changed.** Label rename only; no figure, rule or calculation changes. Applies on the Service Revenue Dashboard Rate card tab (the delivery + installation and installation-only tables, the editable rate rows, the effect and history lines) and the Logic sheet of the Export report (.xlsx). Pricing Masters, the D+I Admin Entry page and the explanatory Logic applied text keep their wording for now.

**Files.** apps/web/src/app.js, apps/api/src/revenue-dashboard/logic-sheet.ts, rate-overrides.ts, modification.md.

**Needs you:** pull, restart the API (no migration), hard-refresh.

## Modification #299 — Send ROI: To and Cc start empty for the service team

**Date:** 2026-11-20

**Why.** The built-in To and Cc list is the administrator's own ROI distribution. Gelloyd (CCE) and Siva (Technical Supervisor) were getting it pre-filled in their Send ROI.

**What changed.** Only the administrator starts with the built-in To and Cc list. Every other role starts with both boxes empty and types the recipients; "Save recipients & signature as my defaults" still works for them. Anyone who has already saved their own defaults keeps them.

**Files.** apps/api/src/roi-tasks/service.ts, tests/integration/roi-tasks.test.ts, modification.md.

**Needs you:** pull, restart the API (no migration), hard-refresh. If Gelloyd or Siva have already saved the old list as their defaults, they clear the boxes and save once.

## Modification #298 — Send ROI: Customer care activity and Field operations blocks

**Date:** 2026-11-20

**Why.** The customer care coordinator and the technical supervisor each send a weekly ROI with the same kind of figures every week, typed by hand. Management wanted those figures filled in from the portal, with counts and quantities only and no AED. The administrator's own ROI, including the Management Summary, stays exactly as it was.

**What changed.**

- **Customer care activity** (permission "ROI: include the Customer care activity block"): jobs by billing code, delivery and installation by sales channel, repair services by sales channel, the Channel detail table (sales channel, jobs, quantity), and a Service dashboard table (appointments and job cards created and completed, this week and overall).
- **Field operations** (permission "ROI: include the Field operations block"): deliveries and installations by channel, repairs attended this week, and a Pending table (units repaired but not delivered back, pending appointments by warranty, out of warranty and not stated, appointments in the next 7 days).
- **Typed line.** In Send ROI, the technical supervisor types "Units pending to collect from customer" each week; it goes into the Pending table.
- Each block has its own tick-box in Send ROI, shown only to roles that hold the permission. Administrator has both, unticked by default; the Management Summary tick-box is unchanged.
- Quantities come from the uploaded revenue workbook (channels such as INS, HAA, 3PTY), so a week shows figures once its workbook rows are uploaded; otherwise the table says so. Pending and dashboard tables come from live portal records.
- New endpoint GET /api/roi/blocks (needs the Tasks tab permission; returns only the blocks the user holds). No revenue amounts are returned.
- No migration.

**Files.** packages/db/src/roi-blocks.ts, apps/api/src/roi-tasks/service.ts, routes.ts, apps/api/src/api/route-catalog.ts, apps/web/src/roi-core.js, tasks.js, app.js, tests/integration/roi-blocks.test.ts, modification.md.

**Needs you:** pull, restart the API (no migration), hard-refresh. Then on the Roles page tick the two block permissions on CCE (Customer care) and Technical Supervisor (Field operations).

## Modification #297 — Send ROI: a separate permission for each data block

**Date:** 2026-11-20

**Why.** The Management Summary (AED revenue figures) showed in Send ROI for anyone with Service Revenue Dashboard access, so team members such as the customer care coordinator and the technical supervisor could tick it. Management wanted it for administrators only, and role-specific blocks for the service team instead.

**What changed.** Three new permissions on the Roles page, each switched on per role:

- ROI: include the Management Summary (revenue figures in AED). Given to Administrator only.
- ROI: include the Customer care activity block (counts, no revenue). Block itself follows in the next change.
- ROI: include the Field operations block (counts, no revenue). Block itself follows in the next change.
- The Management Summary tick-box in Send ROI, and the Send ROI button on the Service Revenue Dashboard, now need the Management Summary permission as well as Service Revenue Dashboard access. The server also refuses to log an ROI that includes the summary without it.
- "Use the Tasks (ROI) tab" is unchanged: anyone with it can still send their own ROI (Results, Objectives, Issues).
- Not covered: this does not stop a role with Service Revenue Dashboard access from opening that dashboard. Remove that access from a role if its members should not see revenue at all.

**Files.** packages/db/migrations/107_roi_block_permissions.sql, apps/api/src/roi-tasks/service.ts, apps/web/src/app.js, apps/web/src/tasks.js, tests/integration/roi-tasks.test.ts, tests/e2e/roi-lpo-section.spec.ts, modification.md.

**Needs you:** pull, run `npm.cmd run db:migrate`, restart the API, hard-refresh.

## Modification #296 — Dashboard: dispatch board look with vector icons

**Date:** 2026-11-20

**Why.** He asked for a fresh, professional look for the Dashboard Overview and Kanban board, approved from the mockup with real figures and an icon on every item.

**What changed.** Look and markup only. Every click, filter, tab, refresh and data call works as before.

- **Overview.** The five headline numbers are one connected strip with a vector icon on each. New Case pipeline panel: one bar of open cases by stage (Scheduled, On site, Awaiting job card, Job card open, In progress), a legend with count, average days and late per stage including Done, and an on track / at risk / late bar. On track is open cases minus at risk minus late.
- **Kanban board.** Each lane heading has a vector icon (calendar, pin, hourglass, file, wrench, check). The summary numbers have icons too; reference numbers use a monospace face.
- Light and dark themes both work; works on phone width.

**Files.** apps/web/src/index.html, apps/web/src/app.js, modification.md.

**Needs you:** pull and hard-refresh. No migration, no API restart.

## Modification #295 — Reports: missing columns added and six new reports

**Date:** 2026-11-20

**Why.** He asked whether everything users enter is also available in the Reports page. A column-by-column comparison of the database tables with the 11 reports found fields that were saved but never reported, and records with no report at all.

**What changed.** Reports only, nothing changes on screen except the Reports page. The page, preview, search, date range and Excel download all work the same way; the report list and columns come from the server.

- **Columns added to existing reports.**
  - Quotations: status, ERP status, ERP invoice no, invoiced date, warranty status, customer type, B2B branch/school, source ref, subtotal, VAT rate and amount, signature date.
  - Inspections: date of collection, customer type, B2B branch/school, source ref, signature date.
  - AMC Contracts: status, pricing model (old or v2), revision and note, sold plan and prices, sold date, who marked it sold, lost reason.
  - Thomson Sales: status, sold date, lost reason, who changed the status and when, revision and note, payment schedule.
  - Service Job Cards: customer details, school contacts, sales order, purchase date, accessories and condition notes, final warranty and the reason it changed, linked quotation, billing and payment details, portal invoice and TRN, who finalised, the full closure approval trail, sticker attached (when and by whom).
  - Job Status Wise, Scheduler, VAS and Rate Card Sales: the equivalent missing fields.
  - Every main record report now also has Created By, Last Updated By and Last Updated.
- **New reports.**
  - Delivery + Installation Jobs (CSIDI, CSIDO, CSIII totals, invoice references, who completed or cancelled).
  - Delivery + Installation Lines (rate kind, discount tier, labour, transport, revenue per line).
  - Complaints (with the appointment booked from each).
  - Tasks (ROI), administrators only, because normal users only see their own tasks.
  - Warranty Approvals (decision, who, how; the private approval link is never included).
  - Revenue Rate Changes (every time custom rates were locked, reset or applied to Pricing Masters, with who, when and the rates changed).
- Each new report needs the same permission as its own page (D+I jobs, complaints, warranty approvals, revenue dashboard).
- New integration test runs every report against the real database and checks the new reports return saved records.

**Files.** apps/api/src/reports/definitions.ts, tests/integration/report-definitions.test.ts, modification.md.

**Needs you:** pull and restart the API (the report list is read from the server), then hard-refresh. No migration.

## Modification #294 — Tasks: executive table look with a delayed row hover

**Date:** 2026-11-20

**Why.** He asked to replace the Option A look (#293) with Option B (executive table), add a hover that lifts one row, and a thin visible line between task rows.

**What changed.** Styling only, no behaviour change. Replaces the Option A look from #293. The five KPIs sit in one bordered strip with coloured figures; the view switch is a squared segmented control with a dark active tab; status groups are plain headings with a thin rule; the table has a dark header rule and a thin visible line under every task row (including the last one). Row hover: after the pointer rests on a row for 2 seconds, that row lifts (shadow, 1% zoom, dark left edge) and the other rows in the same list fade to 55%. Moving off restores everything at once. Not used on touch screens or when the system asks for reduced motion. Checked in light and dark themes; Board, Timeline and the Flow look are unchanged.

**Files.** apps/web/src/index.html, modification.md.

**Needs you:** pull and hard-refresh. No migration, no API restart.

## Modification #293 — Tasks: material workspace look

**Date:** 2026-11-20

**Why.** The Tasks page did not look professional enough. He chose Option A (Material workspace) from three mockups.

**What changed.** Styling only, no behaviour change. Soft white cards with gentle shadows and larger corners, rounded pill buttons and filters, the four KPI cards with a coloured status dot (open, done, due this week, overdue, issues), the view switch (List / Board / Timeline) as a rounded segmented control, each status group as its own card with a coloured count, roomier table rows with lighter headings, thicker progress bars in teal, and rounder priority pills. Works in light and dark themes (card text now follows the theme). The Flow look, Board and Timeline views, and all task actions are unchanged.

**Files.** apps/web/src/index.html, modification.md.

**Needs you:** pull and hard-refresh. No migration, no API restart.

## Modification #292 — Unit stickers: larger, bolder text and a darker barcode

**Date:** 2026-11-20

**Why.** On the Zebra printout the small entries were hard to read, with unused space left on every side, and the barcode scanned poorly after printing.

**What changed.** Smaller side and top margins (4 to 2.5 mm) and bigger bold text on both stickers: rows 9 pt, labels 8 pt, the number 14 pt, status and brand 12 pt. The service job sticker is larger again (rows 10.5 pt, work done 11 pt) because it has more spare room. Long description and customer lines wrap to two lines instead of being cut, and the Copy 1 / Copy 2 caption moved to the top right. **Barcode:** bars are now 0.375 mm wide (3 printer dots at 203 dpi, was 0.25 mm / 2 dots) and 9.5 mm tall, so they print thicker and darker; the width shrinks automatically for longer codes. Checked on the worst case (delivered + installed with technician, long description, long customer name): everything fits inside the 75 mm label.

**Files.** apps/web/src/label-core.js, modification.md.

**Needs you:** pull and hard-refresh. No migration, no API restart. Print one sticker from the Delivery + installation page and one from Service jobs to confirm.

## Modification #291 — Service Revenue Dashboard: custom rates made visible everywhere (only while locked)

**Date:** 2026-11-20

**Why.** After locking custom rates, management and the Service team must see at once that the figures are not the workbook figures, by how much, and why. Everything below appears only while custom rates are locked; with workbook rates (or while editing without locking) every screen and export is exactly as before.

**What changed.**

- **Banner on every dashboard tab** (Overview, Explorer, Reports, Logic applied, Transport rules): custom rates in force, locked by / on, workbook revenue to custom revenue and the difference, with an Open Rate card button.
- **Rate card after lock:** new tables "Effect of each rate" (each rate measured on its own, jobs affected, revenue effect), "Effect by salesperson" and "Example invoices" (biggest changes, workbook vs custom, with the reason in plain words).
- **Logic applied tab:** a "Custom rates are in force" box with the changed rates (workbook value struck through) and a "Why the figures differ from the workbook" note: workbook figures are kept as uploaded, custom = workbook figure + rate difference with the same rules, what changed, what did not change. The reconciliation check stays on workbook rates.
- **Export report (.xlsx):** highlighted Summary note (locked by / when, workbook revenue, custom revenue, difference), a new "Rate changes" sheet (rate, workbook, custom, lines affected, revenue effect, total), a "Workbook revenue (AED)" column next to revenue on the job-line sheets, and a note on the Logic sheet. The "Workbook minus rules" columns compare against the custom rates so the rate change is not shown as a workbook error.
- New `GET /api/revenue-dashboard/rate-card/status` (revenue_dashboard.read).

**Files.** apps/api/src/revenue-dashboard/rate-overrides.ts, service.ts, routes.ts, export.ts, apps/api/src/api/route-catalog.ts, packages/db/src/revenue-dashboard.ts, packages/db/src/revenue-rate-overrides.ts, apps/web/src/app.js, apps/web/src/index.html, tests/unit/rate-overrides.test.ts.

**Needs you:** pull, restart the API, hard-refresh. No migration.

## Modification #290 — Service Revenue Dashboard: editable Rate card, lock and recalculate, apply to Pricing Masters

**Date:** 2026-11-19

**Why.** The Rate card only showed the workbook's rates. Management needed to try different rates, see the loss or gain on the whole revenue, and then (only if wanted) push those rates into the Pricing Masters.

**What changed.**

- **Rate card tab, admin only.** Edit the job-type rates (CSIJW, CSIJO, CSIDO flat charge, BER/RWR), the D+I and Install-only batch / standard / minimum rate per appliance, the volume discount %, and the Dubai / Sharjah transport. Changed cells are highlighted with the workbook value struck through. A "Pricing Masters" column shows what the masters hold today (for information).
- **Layout.** Cards in the same style as the original Rate card (Job-type rates with the once-per-invoice transport, Volume discount, Delivery + installation, Installation only). Edit mode puts inputs in the cards; after locking, management sees four boxes (workbook revenue, custom revenue, difference AED and %), a difference table by job type and by month, and Apply to Pricing Masters opens a two-step popup.
- **Lock & recalculate revenue.** Stores the rates and recalculates all revenue at them. Only the rates change: tier boundaries, trips, daily cap, which lines carry the once-per-invoice charge and any line with an actual ERP value stay as they are. With no custom rates (or rates equal to the workbook) every figure is exactly what it was before; "Back to workbook rates" restores it.
- **Effect on revenue.** Workbook vs custom revenue, loss or gain in AED and %, jobs changed, and the difference per job type.
- **Apply to Pricing Masters** (pill, disabled until custom rates differ from the masters). Two-step confirmation: list of changes, then type APPLY. Until applied, Pricing Masters, the calculators and the Rate Card page keep the old rates.
- **Pricing Masters history (D+I Admin Entry).** Each entry shows where it came from (Applied from Revenue Rate card / Workbook (Excel) rates), with the existing Load this entry, and a new "Restore workbook rates" button (confirm by typing RESTORE).
- New permission revenue_dashboard.rate_card_edit (admin role). Audit events: rate_card_locked, rate_card_reset, and the pricing history entries carry their source and the list of changes.

**Files.** packages/db/migrations/106_revenue_rate_overrides.sql, packages/db/src/revenue-rate-overrides.ts, packages/db/src/pricing-configs.ts, apps/api/src/revenue-dashboard/rate-overrides.ts (new), service.ts, routes.ts, transport-rules.ts, apps/api/src/pricing-config/service.ts, apps/api/src/api/route-catalog.ts, apps/web/src/app.js, apps/web/src/index.html, tests/unit/rate-overrides.test.ts.

**Needs you:** pull, run npm.cmd run db:migrate (migration 106), restart the API, hard-refresh. Note: the workbook's CSIJO is 119 while Pricing Masters hold 125; the editor starts from the workbook rates and shows the masters value beside it.

## Modification #289 — D+I Quote Calculator: polish

**Date:** 2026-11-19

**What changed.** The summary panel no longer slides under the top bar when you scroll; fonts in the calculator are lighter and smaller (labels, inputs, table, totals); card titles stay readable in the dark theme; the struck-through old unit price sits on its own line.

**Files.** apps/web/src/index.html, modification.md.

**Needs you:** pull and hard-refresh. No migration, no API restart.

## Modification #288 — D+I Quote Calculator: professional layout and an admin special discount

**Date:** 2026-11-19

**Why.** The first D+I Quote Calculator looked like a copy of the old portal, its fields and tooltips did not line up, and there was no way to give an extra discount on the total.

**What changed.**

- **New layout.** Numbered cards (Job details, Appliance quantities, Special discount, Client details, Price breakdown) with a navy summary panel that stays in view and shows the total, status and key facts. Service type is a two-button switch. Every field has the same label row, with its tooltip always at the right edge and the input on the same line in every column and card. Each appliance card shows the live unit price. Works in light and dark and on a phone (the summary moves to the top).
- **Special discount (admin only, needs pricing_config.write).** Choose a percentage or an amount, type the value. The box shows the **maximum allowed** and checks the result against the **Minimum charge per unit** (35 today): green "Discount OK" with the lowest unit price after the discount, or amber "Limited to the minimum charge" when you asked for more, in which case only the allowed part is applied. "Use maximum allowed" and "Clear discount" buttons.
  - The discount comes off the appliance charges only (transport is never discounted) and is shared across the lines by how much room each has above the minimum, so no unit price can go below it.
  - It shows in the breakdown (Subtotal, Special discount, Transport, Total), in the summary panel, in the unit price on each appliance card, and as a "Special discount" row on the printed proposal. Nothing is saved.
- Users without pricing_config.write do not see the discount box and get the same prices as before.

**Files.** apps/web/src/dandi-calc-core.js, apps/web/src/app.js, apps/web/src/index.html, tests/unit/dandi-calc-core.test.ts, tests/e2e/dandi-calculator.spec.ts.

**Needs you:** pull and hard-refresh. No API restart, no migration.

## Modification #287 — D+I Admin Entry: discount ranges follow the maximum units

**Date:** 2026-11-19

**Why.** Changing "Maximum units per quote" from 50 to 100 left the quantity-discount tables ending at 41–50, so every quote of 51 to 100 units silently used the 41–50 discount and the ranges had to be typed by hand.

**What changed.**

- In D+I Admin Entry, changing the maximum now re-splits the discount table of both D+I and Installation Only:
  - A bigger maximum adds ranges after the last tier, 10 units wide (50 to 100 adds 51–60, 61–70, 71–80, 81–90 and 91–100) and **fills in their discount**: each range goes up 2 points on the one before and stops at the largest whole % that keeps the unit price at or above the Minimum charge per unit (lowest batch rate x (1 − discount) ≥ minimum; with minimum 35 that is 41% for D+I, lowest batch 60, and 36% for Installation Only, lowest batch 55). Every % can be edited afterwards.
  - A smaller maximum drops the tiers beyond it and trims the last one. Percentages and custom labels you set are kept.
  - A note under each table says how many ranges were added and from which unit.
- **Maximum units per quote is now a number box** (any whole number from 1 to 500) instead of the 50 / 60 / 100 list; saved values of 50, 60 and 100 stay valid. A value that is not a whole number from 1 goes back to the last good one.
- Ranges can still be edited, added or removed; extra tiers stay optional.
- Nothing changes until Save; Reset to defaults and History / Restore work as before.

**Files.** apps/web/src/dandi-tiers.js (new), packages/contracts/src/index.ts, apps/web/src/app.js, apps/web/src/index.html, tests/unit/dandi-tiers.test.ts (new), tests/e2e/permissions-flat-rates.spec.ts.

**Needs you:** pull, hard-refresh (no API restart, no migration). Then set the maximum to 100, check the new percentages (edit any you want) and Save.

## Modification #286 — D+I Quote Calculator (new page under Quote Calculators)

**Date:** 2026-11-19

**Why.** The old Apps Script portal had a D+I Installation Pricing Calculator; the new portal only had the D+I Admin Entry page (the rates) and no calculator, so sales could not price a Delivery + Installation or Installation Only job.

**What changed.**

- New page **Quote Calculators > D+I Quote Calculator**, separate from the Thomson, AMC and VAS calculators. It reads its rates from D+I Admin Entry, so there is still one place to change prices, and has "Refresh rates" like the other calculators.
- Inputs as in the old calculator: service type (D+I or Installation Only), region, customer grouping, customer sites, planned trips, crew size, include transportation (Installation Only), and quantities for Refrigerator, Washing Machine and Cooker (maximum from D+I Admin Entry). Every field has a tooltip. The total on the right updates live and shows a clear "Ready to quote / Not ready" state and the reason.
- The pricing rules are the old calculator's, kept exactly: batch rate and quantity discount only for one customer at one site with more than one unit; unit price never below the minimum unit rate; crew factor on the labour; transport per planned trip at the region's round-trip cost; D+I needs enough trips (up to 17 units = 1, more = 2); over-limit quotes are blocked. A test compares 4,320 input combinations against a copy of the old logic: all equal.
- **Print proposal** in the Thomson quotation layout, one price per unit: appliance, qty, unit price, line total, a transport line, total box, quantity-discount note, signatures and terms. Nothing is saved (no quote number is stored; the print carries a time-based DIQ number).
- An **Internal view: cost and margin** (D+I only) is shown only to users with pricing_config.read.
- API: `dandi_pricing` can now be read with quote_calculators.use, but for anyone without pricing_config.read the internal labour cost inputs (cost per hour, minutes per unit) come back as zero.
- No Ask AI button on this page yet (it needs a new section on the Ask AI side).

**Files.** apps/web/src/dandi-calc-core.js (new), apps/web/src/app.js, apps/web/src/index.html, apps/api/src/pricing-config/routes.ts, tests/unit/dandi-calc-core.test.ts (new), tests/unit/flat-rates-and-gates.test.ts, tests/e2e/dandi-calculator.spec.ts (new).

**Needs you:** pull, restart the API, hard-refresh. No migration. Users who should use it need the Quote calculators permission (the same one as the other calculators).

## Modification #285 — Sheet sync: bring appointments and job cards up to date from the old sheet

**Date:** 2026-11-19

**Why.** The old Google Sheet kept being used after the 2 Nov import (until 19 Nov), while the portal added delivery dates, Delivered status, charges and invoice numbers of its own. A normal import only adds new records and a replace would erase the portal's work. Only Schedules (appointments) and Service job cards are brought across; every other section stays untouched.

**What changed.**

- `npm run import:sheets` has a new **sync mode** (`--sync --decisions <reviewed file>`):
  - Appointments and job cards that are new in the sheet are created (same rules as before; APT numbers continue after the highest).
  - Existing ones change **only** in the fields the reviewed file marks "take the sheet". Fields marked "keep the portal", and everything not listed (delivery date, Delivered, charges, invoice numbers, sticker tick, billing), are left exactly as they are.
  - A status change writes a status-history row ("Updated from Google Sheet (migration sync)"); a job card moves between Open and Completed by the same rule the import uses.
  - Quotations, inspections, Thomson, AMC, VAS and complaints are never touched.
  - Without `--apply` it runs inside a transaction that is rolled back, so the dry run shows the exact counts and writes `sync-changes.csv` (record, field, before, after). Re-running changes nothing.
- The decision file is the reviewed `migration_review.csv` (the Group column says "take the sheet" or "keep the portal"); unknown fields, bad values and duplicates are refused.
- Tests: tests/integration/legacy-sync.test.ts (new records added, take/keep respected, portal charge and Delivered untouched, second run no-op).

**Files.** packages/db/src/legacy-import/sync.ts, packages/db/src/import-sheets.ts, tests/integration/legacy-sync.test.ts, modification.md.

**Needs you:** after merging, pull, then run the dry run and the apply steps given in the chat. No migration, no API restart before the apply.

## Modification #284 — "Sticker attached" confirmation before Delivered

**Date:** 2026-11-19

**Why.** Every repaired unit should leave with its printed sticker. Management asked that staff confirm the sticker is on the unit before a job card can be marked Delivered.

**What changed.**

- New tick **Sticker attached** on the job card edit form, below Final status. Tick it after printing the unit sticker (Print unit sticker) and sticking it on the unit.
- A job card cannot be set to **Delivered** (final status Delivered, or completing it from the status flow) until the tick is ticked. The portal shows a pop-up "Sticker not attached" and the API refuses with the same message.
- Job cards imported from the old sheet are **exempt**, so old records are not blocked. Job cards already Delivered are untouched.
- The tick records who ticked it and when (kept in the database).
- Nothing else changes: billing, invoice and payment gates work as before.
- Migration 105 adds the sticker columns to job cards.
- Tests: tests/integration/job-status.test.ts (Delivered is refused without the tick); the existing Delivered tests now tick it.

**Files.** packages/db/migrations/105_job_card_sticker_attached.sql, packages/db/src/job-cards.ts, packages/contracts/src/index.ts, apps/api/src/job-cards/service.ts, apps/web/src/app.js, tests/integration (Delivered tests).

**Needs you:** pull, **run `npm.cmd run db:migrate`** (migration 105), restart the API, hard-refresh. Tell the team: print the sticker, stick it, tick "Sticker attached", then mark Delivered.

## Modification #283 — Scan a unit and repeat-repair warning

**Date:** 2026-11-19

**Why.** With stickers on repaired and installed units, the warehouse and service team need to scan a sticker and see the unit at once, and be warned when the same unit comes back for repair.

**What changed.**

- New **Scan a unit** button (barcode icon) at the top of the portal, next to the account menu. It opens a box that a USB barcode scanner types into like a keyboard (or type the code and press Enter). It shows for anyone who can read job cards or Delivery and Install.
- A job card number (for example JBC-2026-00412) shows the unit, owner, warranty, received date, technician, work done and parts, with **Open job card** and **Reprint sticker**.
- A unit code from a Delivery and Install sticker (for example 16101023-1) shows the brand, model, description, customer, installed (or delivered) date and the warranty start date.
- **Repeat repair warning:** if another job card has the same serial number within the 90 days before this one, an amber box says it is the 2nd (3rd, and so on) job on that serial and names the previous one. It is checked only where a serial exists (repair jobs); installed units have no serial.
- The Job cards list search now also finds a serial number.
- No database change, no pricing or billing change.
- Tests: tests/e2e/scan-lookup.spec.ts.

**Files.** apps/web/src/app.js, apps/web/src/index.html, packages/db/src/job-cards.ts, tests/e2e/scan-lookup.spec.ts.

**Needs you:** pull, restart the API, hard-refresh. No migration.

## Modification #282 — Delivery and Install: B2C customers and unit stickers

**Date:** 2026-11-19

**Why.** Installed units should carry a sticker (brand, model, install date, warranty start) so a unit that returns for repair shows its warranty start straight away. Delivery and Install also needed to take individual (B2C) customers, not only B2B branches.

**What changed.**

- New **Customer type** on a Delivery and Install job: **B2B** (the customer lookup, as before; this stays the default) or **B2C** (customer name and phone typed in). A B2C job cannot be completed without a name and a phone number.
- New optional **Technician** field, printed on the sticker.
- New **Unit stickers** panel on a saved job: **Print all stickers (n)** and **Print stickers for this item**; the Jobs list has a **Stickers** button on every row. One sticker per unit. The sticker has the brand, model or item code, description, category, customer, "DN … · unit i of n", technician, **INSTALLED ON** and **WARRANTY STARTS** (the service date), a boxed status (DELIVERED + INSTALLED, INSTALLED or DELIVERED), the one-year note (unless a VAS plan was bought) and the service contact line. The barcode is the delivery note and unit number, for example 16101023-1.
- If a required detail is missing, the same "Sticker cannot be printed yet" pop-up lists it.
- **Nothing else changes:** pricing, the 2-trip cap, billing and revenue read the same lines as before. B2B jobs behave exactly as before. In the billing ledger a B2C job now shows customer type B2C (B2B jobs still show B2B).
- Migration 104 adds customer type (default B2B), customer phone and technician to Delivery and Install jobs.
- Tests: tests/integration/dandi-b2c.test.ts (a B2C job prices and completes to the same revenue as the same B2B job), tests/e2e/delivery-installation.spec.ts; the existing pricing, trip-cap, billing, compare and transport tests pass unchanged.

**Files.** packages/db/migrations/104_di_job_customer_type.sql, packages/db/src/di-jobs.ts, packages/db/src/billing-ledger.ts, apps/api/src/dandi-jobs/jobs-service.ts, apps/web/src/app.js, apps/web/src/index.html, tests/integration/dandi-b2c.test.ts, tests/e2e/delivery-installation.spec.ts.

**Needs you:** pull, **run `npm.cmd run db:migrate`** (migration 104), restart the API, hard-refresh.

## Modification #281 — Unit stickers: print a sticker from a service job card (Zebra GK420t)

**Date:** 2026-11-19

**Why.** The service centre wants a printed sticker on every repaired unit (and later every installed unit) so the status, job card number and contact line travel with the unit. Requested by the Customer Service & Documentation Clerk and approved after mock-ups.

**What changed.**

- New **Print unit sticker** button on the job card detail, beside Print. The sticker shows a boxed status (REPAIRED, BER, REJECTED, SPARE PENDING, IN SERVICE and so on, readable in black and white), a Code 128 barcode of the job card number, model, serial, owner, warranty, received date and technician, work done, parts and the line "For service enquiries contact: +971 4 336 1695 · service@jackys.com".
- New **Label settings** window: layout **A** (two stickers on one 4 x 6 in label, a unit copy and a customer copy with a dashed line; the default) or layout **B** (one sticker per 100 x 75 mm label), a small left/right and up/down shift, and **Print a test sticker**. Saved per computer, so no code change is needed after the first print test.
- If a required detail is missing, a pop-up "Sticker cannot be printed yet" lists each required field as Missing or Done.
- The barcode bar is 0.25 mm (2 printer dots at 203 dpi) so the GK420t prints it crisply. Printing goes through the normal Windows driver of the PC the printer is attached to; nothing is configured inside the portal.
- No API, database or pricing change.
- Tests: tests/unit/label-core.test.ts (barcode checked against a reference encoder and a decoder).

**Files.** apps/web/src/label-core.js, apps/web/src/app.js, apps/web/src/index.html, tests/unit/label-core.test.ts.

**Needs you:** pull, hard-refresh. No migration, no API restart. Then open Label settings and print a test sticker; set the Windows paper size to 100 x 150 mm (or 100 x 75 mm for layout B), scale 100%.

## Modification #280 — Tooltips across the Schedules tabs

**Date:** 2026-11-18

**Why.** After the day's changes the Schedules page has four tabs and many fields. Anyone should be able to hover and learn what a tab, field or button does, so nobody is left guessing.

**What changed.**

- **Tabs:** each of Appointments, New request, Daily schedule and Awaiting has a hover description.
- **New request:** (i) tooltips on Complaint source, Salesman, Appointment date, Customer type, Customer name, Email, Address, Region, B2B Branch / School, Site contact person and number, Customer number, Sales order no., Brand, Model, Serial number or item code and Describe the issue. The "More items in this visit" heading explains visits; the buttons explain themselves (Add another item, Book appointment, Save visit as draft, New item, Same appliance repeat visit).
- **Appointments:** hover text on the search, status, date and technician filters, Print list and Print sheets, the calendar buttons, Show all dates, the detail buttons (Discuss, Duplicate, Print, Unassign, Create service job card, Download calendar file) and the row Message button; (i) tooltips on the All appointments heading, the Assign technician, Reschedule date, Next status and cancel reason fields.
- **Daily schedule:** (i) tooltips on From, To, Group by, Show visits and Technician; hover text on Today, Tomorrow, Print list, Print appointment sheets and each Sheet button.
- **Awaiting:** (i) tooltips on Items and Waiting (what green, yellow and red mean); hover text on Finish and book and Delete.
- No behaviour change, no migration. Tests: tests/e2e/tooltips.spec.ts.

**Files.** apps/web/src/index.html, apps/web/src/app.js, tests/e2e/tooltips.spec.ts.

**Needs you:** pull, hard-refresh. No migration, no API restart.

## Modification #279 — Daily schedule: show visits grouped (optional)

**Date:** 2026-11-18

**Why.** Items booked together as one visit are one stop for the technician, but the Daily schedule listed them as unrelated rows.

**What changed.**

- New **Show visits** setting on Schedules > Daily schedule: **Separate rows** (the default, exactly as before) or **Grouped together**. The choice is remembered per browser.
- Grouped: items of the same visit that are on the same day and under the same technician (or branch) appear in one block. A header shows the customer, phone and address once, with a "Visit · n items" tag; each item keeps its own appointment number, status, tick box and Sheet button. Ticking the header ticks all its items.
- An item moved to another day or technician is not pulled into the block; it stays a normal row under its own day and technician.
- **Print list** follows the setting: a grey band "VISIT — customer · phone · address · n items, one stop", then the items marked "(visit 1/n)" and "Same stop". Low-ink, readable in black and white.
- The daily list data now carries each item's visit group, position and size. No migration.
- Tests: tests/e2e/printing.spec.ts, tests/integration/appointment-visit.test.ts.

**Files.** packages/db/src/daily-list.ts, apps/web/src/app.js, apps/web/src/index.html.

**Needs you:** pull, restart the API, hard-refresh. No migration.

## Modification #278 — Repeat-customer lookup on New request

**Date:** 2026-11-18

**Why.** A customer who has called before should not be typed in again, and their earlier appliances should be one click away.

**What changed.**

- On Schedules > New request, typing a phone number (6 or more digits) or the start of a name (3 or more letters) looks up that customer's earlier appointments. It waits for a short pause in typing, so it does not search on every key.
- Phone matches ignore spaces, dashes and +971: 050 123 4567, +971 50 123 4567 and 0501234567 find the same customer. Name matches on the start of the name.
- A panel shows each customer found (up to 3) with their earlier appointments (up to 5 each), of every status including cancelled, newest first.
- **Use this customer** fills in the customer, address, region and B2B details. Date and technician stay blank.
- **Copy item** adds that appliance as item 1 if the form has no item yet, otherwise as another item of the visit. **Same appliance again** does the same and starts the issue with "Repeat visit (previous APT-…):".
- Light on the database: migration 103 adds two indexes (phone last 9 digits, name start), the search only runs after a pause, asks once per distinct search, returns at most 20 rows, and a failure never blocks the form.
- New API: `GET /api/appointments/customer-lookup?phone=&name=` (appointments view permission).
- Tests: tests/integration/appointment-visit.test.ts, tests/e2e/phase4-scheduling.spec.ts.

**Files.** packages/db/migrations/103_appointment_customer_lookup_indexes.sql, packages/db/src/appointments.ts, apps/api/src/appointments/*, apps/api/src/api/route-catalog.ts, apps/web/src/app.js, apps/web/src/index.html.

**Needs you:** pull, run the migration (npm.cmd run db:migrate), restart the API, hard-refresh.

## Modification #277 — Duplicate an appointment as a new request

**Date:** 2026-11-18

**Why.** For a customer who calls again, the CCE should not re-type everything. The old portal had "Duplicate as Awaiting Jobs" on an existing request; the new portal now has its own version.

**What changed.**

- Appointment details have **Duplicate as new request**, and every row of the appointments list has a **Duplicate** button. It works for any status (completed, cancelled, scheduled).
- It opens Schedules > New request pre-filled with the customer: type, name, contact, email, address, region, B2B school and contacts, customer number and sales order no.
- The date and technician are left blank so you choose them fresh. How the request reached you (source) is also left for you to pick.
- A strip at the top says "Copied from APT-… · item · status" with two choices: **New item** (brand, model, serial and issue empty) or **Same appliance, repeat visit** (brand, model, serial and warranty copied, and the issue starts with "Repeat visit (previous APT-…):").
- From there it is the normal form: add more items, save as draft, or book.
- Needs the same permission as booking an appointment. No migration, no API change.
- Test: tests/e2e/phase4-scheduling.spec.ts.

**Files.** apps/web/src/app.js, apps/web/src/index.html, tests/e2e/phase4-scheduling.spec.ts.

**Needs you:** pull and hard-refresh. No migration, no API restart.

## Modification #276 — Multi-item visit and Awaiting: professional restyle

**Date:** 2026-11-18

**Why.** The first versions of the multi-item visit (#274) and drafts (#275) worked, but looked plain. You asked for a more professional finish.

**What changed.** Look only, nothing changes in how booking works.

- The "More items in this visit" section is a card with a header and an item count.
- Each extra item is a card with a numbered badge, a one-line summary (brand and model, issue, date) and a status pill ("Different date or technician", "Book later"). **Collapse** and **Edit** fold an item down to its summary. The amber reminder about same customer and location stays.
- A summary bar under the form says how many appointments are booked now and how many items are kept as a draft, next to **Save visit as draft** and the main **Book** button.
- Awaiting tab: the waiting pill shows an icon and words (overdue, due soon, Today) so it still reads on a black and white print. Dashboard card tiles are Visits waiting, Waiting 2 days and Overdue (3+ days).
- The appointments list tag now reads "Visit 1 of 3".
- Tests: existing e2e tests updated and passing.

**Files.** apps/web/src/app.js, apps/web/src/index.html.

**Needs you:** pull and hard-refresh. No migration, no API restart.

## Modification #275 — Visit drafts: save a visit for later, Awaiting tab and dashboard card

**Date:** 2026-11-18

**Why.** A CCE often knows the customer and the items but not yet the date or technician. They need to keep the visit and finish it later, as the old portal's "Awaiting schedule jobs" did.

**What changed.**

- New request has **Save visit as draft**. Only the customer name is needed. The draft keeps every item as entered.
- Schedules has a fourth tab, **Awaiting**, with a count. It lists the drafts, oldest first, with who saved them and how long they have waited: green under 2 days, **yellow at 2 days**, **red at 3 days or more** (72 hour turnaround).
- **Finish and book** loads the draft into New request with all its items. Book it as a normal visit, or tick **Book this item later** on some items: the rest are booked now and the later ones stay in the draft.
- Booking a draft removes it. Delete removes a draft you no longer need.
- The Dashboard has an **Awaiting schedule jobs** card (waiting visits, waiting 2 days, waiting 3+ days). It shows only when drafts exist, and a click opens the Awaiting tab.
- Drafts do not use up technician capacity; the daily limit is checked when the visit is booked.
- New API: `GET/POST /api/appointments/visit-drafts`, `PUT/DELETE /api/appointments/visit-drafts/{id}` (view and booking permissions of appointments).
- Tests: tests/integration/appointment-visit.test.ts (drafts), tests/e2e/phase4-scheduling.spec.ts (two new tests).

**Files.** packages/db/migrations/102_visit_drafts.sql, packages/db/src/visit-drafts.ts, packages/contracts/src/index.ts, apps/api/src/appointments/*, apps/api/src/api/route-catalog.ts, apps/api/src/api/openapi.ts, apps/web/src/app.js, apps/web/src/index.html.

**Needs you:** pull, run the migration (npm.cmd run db:migrate), restart the API, hard-refresh.

## Modification #274 — Multi-item visit: book several items for one customer in one go

**Date:** 2026-11-18

**Why.** One customer visit often covers several items (a washer and a fridge). Booking them meant filling the whole New request form again for each item. The old portal had "Duplicate as Awaiting Jobs" for this; the new portal now has a proper version.

**What changed.**

- On Schedules > New request, below the item, **+ Add another item to this visit** adds an item (brand, model, serial or item code, warranty, issue, date, technician). Item 1 is the normal form. The button becomes **Book all n items**.
- Each item is its own appointment with its own appointment number, and becomes its own job card later. The items are linked as one visit, and the appointments list shows a **Visit 1/2** tag next to the number.
- Items start with the same date and technician. If you change an item's date or technician, a notice reminds you that all items are the same customer and location. It only shows when you change one of those two.
- Book all is all-or-nothing. If a technician is full on a day, nothing is booked and the message names the item ("Item 2 of 2: Assignment limit for the day reached ...").
- New API: `POST /api/appointments/visit` (needs the same permission as booking an appointment). Single appointments are unchanged.
- Drafts (Save visit as draft, Awaiting tab, dashboard card) come next as a separate step.
- Tests: tests/integration/appointment-visit.test.ts; tests/e2e/phase4-scheduling.spec.ts (new visit test).

**Files.** packages/db/migrations/101_appointment_visits.sql, packages/db/src/appointments.ts, packages/contracts/src/index.ts, apps/api/src/appointments/*, apps/api/src/api/route-catalog.ts, apps/api/src/api/openapi.ts, apps/web/src/app.js, apps/web/src/index.html.

**Needs you:** pull, run the migration (npm.cmd run db:migrate), restart the API, hard-refresh.

## Modification #273 — Schedules: Appointments, New request and Daily schedule in one page

**Date:** 2026-11-18

**Why.** Service desk had three separate menu items for the same work (New request, Daily schedule, Appointments).

**What changed.**

- One menu item, **Schedules**, in Service desk. It opens with three tabs: **Appointments**, **New request** and **Daily schedule**.
- The three old menu items are gone from the sidebar. The pages themselves are unchanged and everything that links to an appointment or the daily schedule still lands on the right tab.
- The page heading reads Schedules; the line under it describes the tab you are on.
- Permissions are unchanged: Schedules needs the appointments view permission, and the New request tab shows only for people who can create appointments.
- Tests: tests/e2e/phase4-scheduling.spec.ts (new tab test); other e2e specs updated to open Schedules.

**Files.** apps/web/src/app.js, apps/web/src/index.html, tests/e2e/*.

**Needs you:** pull, hard-refresh. No migration, no API restart.

## Modification #272 — Appointments: "All appointments" list follows the calendar and date filters

**Date:** 2026-11-18

**Why.** The "All appointments" count stayed at 50 whatever you chose. The list only fetched the first 50 rows and showed how many it had received, and moving the calendar to another month or week did not reload the list at all.

**What changed.**

- The list now follows the calendar: the month or week you are viewing (Previous, Next, Today, Month, Week, and "+n more") decides which appointments are listed.
- If you set From/To dates, those are used instead. Moving the calendar afterwards clears the dates so the list follows the new period.
- The count is the true total for that period and filters (search, status, technician), not the page size. The list loads every page (100 at a time), so nothing is cut off at 50.
- The heading shows the period next to the count, for example "All appointments 23 · November 2026".
- Tests: tests/e2e/phase4-scheduling.spec.ts (new test for month, week, next, date filter, then calendar move).

**Files.** apps/web/src/app.js, apps/web/src/index.html, tests/e2e/phase4-scheduling.spec.ts.

**Needs you:** pull, hard-refresh. No migration, no API restart.

## Modification #271 — Appointment sheet print: low-ink look and slightly larger type

**Date:** 2026-11-18

**Why.** Sheets are printed in black and white; the dark navy section bars used a lot of ink, and the smaller type from #270 was a little too small.

**What changed (print layout only).**

- Section headers (Customer details, Product details, Reference) are a light grey band with dark text inside a thin outlined box, instead of solid navy. The summary cards have thin borders and no tinted background; warranty and status print as plain text.
- Type is between the #269 and #270 sizes: table text 11.25px, card name and date 15px, labels 10px.
- A required detail with no value prints as a dashed-outline cell: red text on a pale red background on a colour printer, a light grey cell with a dashed black outline in black and white. The legend reads "Dashed box = required but not entered".
- Required details keep the red asterisk (grey in B&W) and bold values.
- Tests: tests/e2e/phase4-scheduling.spec.ts (unchanged, still passes).

**Files.** apps/web/src/app.js.

**Needs you:** pull, hard-refresh. No migration, no API restart.

## Modification #270 — Appointment sheet print: smaller fonts

**Date:** 2026-11-18

**Why.** After printing the #269 layout the fonts looked too big.

**What changed (print layout only).** Smaller type and tighter row spacing on the appointment sheet: summary card name 13.5px (was 17px), table text 10.5px (was 12px), labels 9.5px, section headers 8.5px. Nothing else changes.

**Files.** apps/web/src/app.js.

**Needs you:** pull, hard-refresh. No migration, no API restart.

## Modification #269 — Appointment sheet print: switched to the summary-cards layout

**Date:** 2026-11-18

**Why.** After printing the #268 layout the user preferred the earlier "Sample B" look, without tick boxes.

**What changed (print layout only).**

- Two summary cards at the top: Customer (name, contact, region, type) and Visit (appointment date, technician, warranty, status).
- Below them, three label/value tables: Customer details, Product details and Reference. Fault reported, Work done, Parts used and the signature boxes are unchanged.
- Required details keep the red asterisk and bold values; a required detail with no value prints in red as "Not entered".
- Warranty now sits in the Visit card; Salesman and Sales order sit under Product details.
- Tests: tests/e2e/phase4-scheduling.spec.ts (print case updated).

**Files.** apps/web/src/app.js, tests/e2e/phase4-scheduling.spec.ts.

**Needs you:** pull, hard-refresh. No migration, no API restart.

## Modification #268 — Appointment sheet print: grouped sections with required details highlighted

**Date:** 2026-11-18

**Why.** Technicians and users asked for a more professional appointment sheet in which the details above "Fault reported" can be read and verified quickly.

**What changed (print layout only; no data or rules change).**

- The details are grouped into four boxes: Customer details (one table), Product details, Appointment & technician, and Other references.
- Required details carry a red asterisk and bold values: customer name, contact number, region, address, brand, model, sub group, item code, warranty, appointment date and technician. A required detail with no value prints as a red "Not entered — confirm with customer" cell.
- Applies to every appointment sheet print: the single Print button on an appointment, and the Daily schedule "appointment sheets" batch print. "Fault reported", "Work done", "Parts used" and the signature boxes are unchanged.
- Trial layout: the user will print it and say whether it needs revising.
- Tests: tests/e2e/phase4-scheduling.spec.ts (new print case).

**Files.** apps/web/src/app.js, tests/e2e/phase4-scheduling.spec.ts.

**Needs you:** pull, hard-refresh. No migration, no API restart.

## Modification #267 — Delivery & Installation: permissions for the Transport rules tab

**Date:** 2026-11-17

**Why.** The D&I Transport rules tab was visible to everyone who can read D&I jobs, and only changing it was admin-only. The admin asked to control it from Roles & permissions.

**What changed.**

- Two new permissions under DI JOBS: `di_jobs.transport_rules.read` (see the Transport rules tab) and `di_jobs.transport_rules.write` (change the daily cap, delivery-only cap, mixed-invoice switch and trips a day). The tab is hidden without the view permission, and the API refuses both calls without the matching permission.
- Defaults keep today's behaviour: every role that has `di_jobs.read` gets the view permission, every role that has `di_jobs.configure` (admin) gets the change permission. Untick a role in Roles & permissions to restrict it, or tick change for another role to let it edit.
- A role that can view but not change sees the settings read-only with a short note.
- Tests: tests/unit/dandi-job-routes.test.ts, tests/e2e/di-transport-rules.spec.ts (new case: tab hidden without view permission).

**Files.** packages/db/migrations/100_di_transport_rules_permissions.sql, apps/api/src/dandi-jobs/routes.ts, apps/web/src/app.js.

**Needs you:** pull, `npm run db:migrate` (migration 100), restart the API, hard-refresh. Then open Roles & permissions > DI JOBS to see the two new rows.

## Modification #266 — Service Revenue Dashboard export: transport rules banner and "Transport not charged" column

**Date:** 2026-11-14

**Why.** The Export report (.xlsx) already followed the 2-trip daily cap (its revenue comes from the same saved lines as the dashboard, and #259 made "Why they differ" say "Daily trip cap"), but the file did not say which transport rules it followed, nor how much transport the cap left uncharged.

**What changed (display only; no revenue figure, rule or total changes).**

- Summary sheet: three new rows after Limitation: Transport rules (new master / old master / custom), the switches in plain words (daily cap and max trips, delivery-only cap, mixed-invoice transport) and the total transport left uncharged by the cap with the number of invoices, for the rows in that report.
- Revenue Logic sheet: the same rules banner and switch sentence at the top.
- Delivery & Install sheet: new column "Transport not charged (AED)" beside "Why they differ", shown once per invoice (on its first job line) so the subtotal never counts a trip twice; it follows Excel filters like the other money columns and is dropped when no job has a value.
- Delivery & Install sheet: two more columns, "Trip no. of day" (the invoice's rank among that salesperson's trips of the day, highest charge first, ties by ERP Ref Inv) and "Transport note" ("Trip 3 of 3 that day: transport AED 60 not charged (only the 2 highest charges a day are charged)."), both on the first line of each invoice.
- Delivery & Install sheet trimmed for accounts review: 20 technical columns moved to the Source detail sheet (Parent subcategory, Parent item(s), Billing item code(s), Raw ERP lines, Appliance category/Pricing type/Discount/Base rate/Net rate/Transport/Billing qty of the "before" group, Rebuilt from rules (AED), Revenue basis, Invoice CSIDI qty, Invoice has CSIDO, Invoice has CSIDI, First line of its type on invoice, Data source, Pricing status, Remarks flags). Nothing is deleted. "Workbook minus rules" and "Why they differ" stay because they explain the cap.
- "Download this view" is unchanged.
- Tests: tests/unit/revenue-export-sheets.test.ts (new case).

**Files.** apps/api/src/revenue-dashboard/export.ts, logic-sheet.ts, service.ts, tests/unit/revenue-export-sheets.test.ts.

**Needs you:** pull, restart the API. No migration, no browser refresh needed.

## Modification #265 — Tasks: add a task from an issued AMC contract, Thomson quote or VAS sale

**Date:** 2026-11-14

**Why.** After #264 worked for quotations, inspections and job cards, the same follow-up was wanted for the saved quotes of the quote calculators.

**What changed.**

- "Add from a record" has a third section, **Quote calculators**, with AMC contract (both calculators), Thomson quote and VAS sale. Pick one from the issued list; the New task panel opens filled in ("Follow up: AC-... · client"). Everything else is as in #264.
- The task chip (purple AMC, teal Thomson, pink VAS) opens that calculator's Issued tab, switches to the right AMC calculator (New or original) and highlights the row for a few seconds. These records are rows in an Issued list, not pages of their own.
- A type only shows for people who can read it (amc_contract.read, thomson_sale.read, vas_sale.read); creating a task for one you cannot read is refused.
- Tests: tests/integration/roi-task-record-link.test.ts (extended), tests/e2e/task-record-link.spec.ts (new case).

**Files.** packages/db/migrations/099_roi_task_record_calculators.sql, packages/db/src/roi-tasks.ts, packages/contracts/src/index.ts, apps/web/src/tasks.js, apps/web/src/app.js, apps/web/src/index.html.

**Needs you:** pull, run `npm run db:migrate` (migration 099), restart the API, hard-refresh.

## Modification #264 — Tasks: add a task from a quotation, inspection or job card

**Date:** 2026-11-13

**Why.** Follow-ups on quotations, inspections and job cards were typed into Tasks by hand, with no link back to the record. Staff wanted to pick the record and have it carried into the task.

**What changed.**

- Tasks has a new "Add from a record" button beside New task. Pick the section (Records or Service desk), then the type (Records: Quotation, Inspection; Service desk: Job card), search by reference or customer and pick one record. The normal New task panel opens filled in: title "Follow up: QO-... · customer" (editable), the record details in the private notes. Everything after that works exactly as New task.
- One record per task. The task keeps a coloured record chip (blue Quotation, green Inspection, orange Job card) that opens the record. It shows in the List, Board, Timeline, archive list, Dashboard task lane and in the task panel.
- Quotation, inspection and job card pages show a follow-up strip under the heading: the open tasks that follow the record (select one to open it) and an "Add to tasks" button (or "Add another follow-up"). It appears only for people with the Tasks permission.
- A record chip only opens for people who may read that record; creating a task for a record you cannot read is refused. Only Quotations, Inspections and Job Cards for now.
- Tests: tests/integration/roi-task-record-link.test.ts, tests/e2e/task-record-link.spec.ts.

**Files.** packages/db/migrations/098_roi_task_record_link.sql, packages/db/src/roi-tasks.ts, packages/contracts/src/index.ts, apps/api/src/roi-tasks/service.ts, apps/api/src/api/route-catalog.ts, apps/web/src/tasks.js, apps/web/src/app.js, apps/web/src/index.html.

**Needs you:** pull, run `npm run db:migrate` (migration 098), restart the API, hard-refresh.

## Modification #263 — Service Revenue Dashboard: CSIJO original invoice vs channel-billed

**Date:** 2026-11-13

**Why.** CSIJO (Non-Warranty Repairs) has two kinds of job: jobs with an actual ERP value (the original invoice, revenue is that value) and jobs with 0 in ERP that are priced by the rate card (or the flat BER / RWR charge) and billed to the sales channel. Management wanted to see the two separately.

**What changed.**

- New label "CSIJO basis" with two values: Original invoice (ERP value above 0 and revenue is not rate x quantity, the same test as the existing "Actual ERP job value" basis) and Channel-billed (everything else in CSIJO). Other job types carry no basis. It is a label only: no revenue figure, rate, channel rule or total changes.
- Overview: when the Job type filter is CSIJO, the CSIJO split cards (revenue, share, jobs, units), a proportion bar and a monthly chart in two tints; two sub-rows under CSIJO in the Job type breakdown. Nothing else on Overview changes.
- Explorer: two extra KPI cards, a Basis column on the job list and the basis in the job detail.
- Reports: new "CSIJO split" view (by month and by sales channel, with totals and channel share).
- Logic applied: a CSIJO card explaining both ways a job is valued, with live figures.
- New "CSIJO basis" filter on every tab; it also works as a drill-down breakdown. Both Excel exports (full report and "Download this view") get a CSIJO basis column.
- Tests: tests/integration/csijo-basis.test.ts (split adds up to CSIJO, grand total unchanged, filter, matrix, job list).

**Files.** packages/db/src/revenue-dashboard.ts, packages/contracts/src/index.ts, apps/api/src/api/route-catalog.ts, apps/api/src/revenue-dashboard/export.ts, apps/api/src/revenue-dashboard/view-export.ts, apps/web/src/app.js, apps/web/src/index.html.

**Needs you:** pull, restart the API, hard-refresh. No migration.

## Modification #262 — Brand supplier-details template for the sales team (Stock Master)

**Date:** 2026-11-13

**Why.** For brands that carry the manufacturer's or supplier's own warranty (Nikai, Akai, Super General and others) the service team gets complaint requests but has no contact, call center, service center email, supplier contact or complaint registration link, so the sales team handles them and customers wait. The sales team needs a template to supply these details brand by brand.

**What changed.**

- Stock Master page (Admin): new "Download brand template" button. It builds an Excel from the live Stock Master: one row per brand supplied in the MDA and SDA categories, with the category, the product groups and the item count already filled in.
- Sheets: "Brand details" (the form) and "Products by brand" (reference: brand, product group, sub group, item count). No title row and no Read me sheet.
- The form has six bands: From the portal (grey), Warranty, Supplier / distributor, Brand service center, Complaint registration (link), Sales sign off (filled by, remarks). Drop-downs for brand type and who provides the warranty. A Status column shows Not started, Partly filled or Complete (Complete once warranty provider, supplier company, supplier phone, service center phone and service center email are filled). Venus and Thomson are marked Own brand; Philips carries a note (own brand for air conditioners only).
- New API: GET /api/stock/supplier-template (needs stock.write); audited as stock.brand_template_downloaded. No migration.
- Test: tests/integration/brand-supplier-template.test.ts.

**Files.** packages/db/src/stock-master.ts, apps/api/src/stock-master/supplier-template.ts, apps/api/src/stock-master/service.ts, apps/api/src/stock-master/routes.ts, apps/api/src/api/route-catalog.ts, apps/web/src/app.js, tests/integration/brand-supplier-template.test.ts, modification.md.

**Needs you:** pull, restart the API, hard-refresh, open Stock Master and click Download brand template.

## Modification #261 — Quotations list: month filter, management report, ORION Ref column

**Date:** 2026-11-13

**Why.** Management wanted to review quotations month by month and receive a weekly report, and the Units column duplicated what the Job cards column should show.

**What changed.**

- Records → Quotations: a month filter next to the search box (All months, or any month that has quotations, newest first, with the count). It works together with the search and the ERP / ORION filter, and the totals bar follows it.
- New "Download report" button: an Excel report for the selected month, or all months. A Summary sheet (overall total, and counts and amounts by quotation status with a Total row) and a Quotations sheet with Reference, date, customer, contact, type, units, subtotal, VAT, total, status, ERP / ORION and ORION Ref. The total row and the Summary use SUBTOTAL formulas, so they change when the list is filtered in Excel; the portal's search and ERP / ORION filter also narrow what is downloaded.
- The Units column is removed. The Job cards column shows the unit count (for example "8 units") until the quotation is Approved and Invoiced in ERP / ORION; from then on it shows the job card progress ("0 of 8 created", "All 8 created") as before.
- New "ORION Ref" column shows the quotation's ERP / ORION invoice number, or a dash when there is none.
- New API: GET /api/quotations/months, GET /api/quotations/export, and a `month` (YYYY-MM) parameter on GET /api/quotations. No migration.
- Tests: tests/integration/quotation-month-report.test.ts, new cases in tests/e2e/quotation-units.spec.ts.

**Files.** packages/contracts/src/index.ts, packages/db/src/quotations.ts, apps/api/src/quotations/service.ts, apps/api/src/quotations/routes.ts, apps/api/src/api/route-catalog.ts, apps/web/src/app.js, apps/web/src/index.html, tests/integration/quotation-month-report.test.ts, tests/e2e/quotation-units.spec.ts, modification.md.

**Needs you:** pull, restart the API, hard-refresh the browser. No migration.

## Modification #260 — Delivery & Installation gets its own Transport rules tab

**Date:** 2026-11-13

**Why.** After #258 Billing, the comparison and Budget vs Actual followed the Service Revenue Dashboard's Transport rules, so changing a toggle to test the dashboard also changed what Billing charges. Delivery & Installation now has its own settings.

**What changed.**

- New "Transport rules" tab on the Delivery & Installation screen with the same switches as the dashboard: Daily trip cap, Delivery-only cap (needs the daily cap), Mixed-invoice transport and Trips a day. Everyone with D&I access sees it; only users with di_jobs.configure (admin) can save. Help is in (i) tooltips.
- The tab shows what the rules do to Completed jobs: trips not charged, transport not charged, and an expandable list of the salesperson-days over the cap (job, delivery note, trip, charge, Charged / Not charged).
- Migration 097 adds `di_transport_rules` (one row, seeded from the dashboard's current setting, so nothing changes on migration) and points the trip cap view at it. Billing, Portal vs Excel comparison and Budget vs Actual read these settings, live on the next page load; jobs themselves are not changed.
- Service Revenue Dashboard: unchanged, keeps its own rules.
- New API: GET and PUT /api/di-jobs/transport-rules; saves are audited (di_job.transport_rules_changed).
- Tests: tests/integration/dandi-trip-cap.test.ts (own rules, dashboard rules do not move Billing, save and impact), tests/e2e/di-transport-rules.spec.ts.

**Files.** packages/db/migrations/097_di_transport_rules.sql, packages/db/src/di-transport-rules.ts, apps/api/src/dandi-jobs/jobs-service.ts, apps/api/src/dandi-jobs/routes.ts, apps/api/src/api/route-catalog.ts, apps/web/src/app.js, tests/integration/dandi-trip-cap.test.ts, tests/e2e/di-transport-rules.spec.ts, modification.md.

**Needs you:** pull, run `npm run db:migrate` (migration 097), restart the API, hard-refresh the browser.

## Modification #259 — Report export: "Why they differ" no longer lists capped trips as pricing differences

**Date:** 2026-11-13

**Why.** The rate card has no daily trip cap, so in the Service Revenue Report export a trip the 2-trip cap left uncharged showed as a "CSIDI transport" difference, as if the workbook had missed the transport.

**What changed.**

- In the Excel export, when the difference on a line is exactly the transport charge the daily cap leaves uncharged (under the saved Transport rules), "Why they differ" now says "Daily trip cap". Other differences keep their own cause.
- The same wording is used in the export's Logic sheet "Check against the workbook" section and in the worked example.
- Dashboard figures and the Service Revenue Dashboard itself are unchanged.
- Test: tests/unit/revenue-export-sheets.test.ts.

**Files.** apps/api/src/revenue-dashboard/service.ts, export.ts, logic-sheet.ts, logic-summary.ts, tests/unit/revenue-export-sheets.test.ts, modification.md.

**Needs you:** pull, restart the API. No migration needed.

## Modification #258 — Delivery & Installation: 2-trip daily cap applied in Billing, comparison and Budget vs Actual

**Date:** 2026-11-12

**Why.** The Service Revenue Dashboard caps installation transport at 2 trips per salesperson per day, but the Delivery & Installation figures frozen at completion had no cap, so Billing could charge more transport than the master workbook logic. The dashboard itself must keep reading the master workbook only and is not touched.

**What changed.**

- New database views `di_job_trip_cap` and `di_line_effective` (migration 096) apply the same Transport rules the dashboard uses (daily cap, delivery-only cap, mixed-invoice transport, max trips) when figures are read. Cap groups by the portal **service date** and the salesperson; highest transport charge first; equal charges ordered by the ERP delivery note (Ref Inv). Delivery-only notes stay outside the cap unless the admin switches the delivery-only cap on.
- Figures frozen on a completed job are not changed (they stay the full price); the uncharged transport is taken off the line that carries it when read.
- Billing shows the capped amount, with a note under the amount ("Transport AED N not charged: trip R of the day for SALESMAN (M-trip daily cap)"). Rows whose whole amount was transport stay visible. The Billing Excel export gains "Transport Not Charged (AED)" and "Transport Note".
- The Portal vs Excel comparison and Budget vs Actual (portal D&I feed) use the capped figures.
- Delivery & Installation job screen: the frozen-price note says Billing may charge less transport where the daily cap applies.
- Service Revenue Dashboard: unchanged.
- Test: tests/integration/dandi-trip-cap.test.ts (4 trips for one salesperson on one date, cap off, 3 trips, delivery-only outside the cap). Existing D&I and billing integration tests pass.

**Files.** packages/db/migrations/096_dandi_trip_cap_view.sql, packages/db/src/billing-ledger.ts, packages/db/src/di-compare.ts, packages/db/src/budget-variance.ts, apps/api/src/invoices/service.ts, apps/web/src/app.js, apps/web/src/index.html, tests/integration/dandi-trip-cap.test.ts, modification.md.

**Needs you:** pull, run `npm run db:migrate` (migration 096), restart the API, hard-refresh the browser.

## Modification #257 — Sales person view: a Show group lists all its invoices; tinted figure tiles

**Date:** 2026-11-11

**Why.** Vysakh asked that clicking a Show group (All, Not charged, Charged, Delivery only, No transport) loads every invoice of that group below for checking, instead of opening them one by one from the Invoice list, and that the three figure tiles get a light colour each.

**What changed.**

- Clicking a Show group lists all its invoices below, oldest first, each with its pricing and Transport note, under a heading such as "Charged invoices · RENEESH JOSE · November 2026 — Showing 7 of 7 · oldest first". Large groups load 20 at a time with a "Show next 20" button.
- The Invoice list and paste box stay for checking a single invoice; choosing one replaces the list with that invoice. Changing the year, month, week or job type keeps the chosen group and lists it again.
- The "Show all invoices of <name>" button is no longer shown when the sales person panel is open (the groups do the same).
- The three figure tiles are separate cards with a thin border and a light shade: teal for trips charged, amber for trips not charged, indigo for days over the cap (dark theme included).

**Files.** apps/web/src/app.js, apps/web/src/index.html, modification.md.

**Needs you:** pull and hard-refresh the browser. No migration, no API restart.

## Modification #256 — Worked example: no "transport missing" warning for trips the cap left uncharged

**Date:** 2026-11-11

**Why.** After uploading the new master (saved in Excel), invoice 16101431 still showed "Rules give AED 174; the workbook shows AED 114 — the once-per-invoice transport is missing from the workbook row". The workbook is right: it was the 3rd installation trip of the day and the 2-trip daily cap leaves it uncharged. The worked example re-priced the line with the rate card, which has no cap.

**What changed.**

- When the Transport note says the trip was not charged under the daily cap, the line's warning is removed if the difference is exactly that trip charge.
- The "Transport:" bullet now reads: "AED 60 would be added once for this invoice (more than 1 unit), but the 2-trip daily cap leaves it uncharged (see below)." For a mixed invoice (charge on the delivery-only line) the bullet says the same for the regional rate.
- Other differences (older rates, missing charges unrelated to the cap) still show their warning.
- Example lines carry the rules-minus-workbook amount and cause of a warning (checkDiff, checkCause) for this comparison.

**Files.** apps/api/src/revenue-dashboard/logic-summary.ts, apps/api/src/revenue-dashboard/service.ts, modification.md.

**Needs you:** pull, restart the API, hard-refresh the browser. No migration.

## Modification #255 — Sales person transport view in the worked example

**Date:** 2026-11-11

**Why.** With many invoices per sales person, management could not easily find the invoices whose transport the 2-trip daily cap left uncharged. Vysakh approved the mock-up (version 2, clean dashboard style, only the essential details).

**What changed.**

- Logic applied > Worked example: choosing a sales person opens a "Transport · <name> · <period>" panel for the year / month / week / job type chosen:
  - Three figures: installation trips charged (of all installation trips, with a bar), trips not charged (count and AED), days over the cap (of the days with invoices).
  - "Show" switch: All · Not charged · Charged · Delivery only · No transport, with counts. It narrows the Invoice list; invoices the cap left uncharged are marked "⚠ Not charged · trip N" in the list.
  - Days over the cap: one row per day with the charged trips (grey, with their rank) and the trips not charged (amber); clicking an invoice opens it below.
  - "Not-charged list (.xlsx)": date, invoice, customer, trip of the day, transport not charged, total; plus an About sheet (filters, rules, source file).
  - With the cap off, or no day over the cap, the panel says so in one line. Nothing changes when no sales person is chosen.
- The Transport note under each invoice is shorter: a bold status ("Transport charged ⃃ 60", "Transport not charged", "No transport", "Delivery-only fee ⃃ 100 charged") and one sentence; the rules name moved to its tooltip.
- New API routes (revenue_dashboard.tab_logic): GET /api/revenue-dashboard/logic/salesperson-transport and /export. These figures name customers, so they are not passed to Ask AI.
- Checked on the real 22 Oct master: SHIVA, August 2026: 35 of 42 trips charged, 7 not charged (AED 420), 6 days over the cap; matches the mock-up.

**Files.** apps/api/src/revenue-dashboard/service.ts, routes.ts, apps/api/src/api/route-catalog.ts, apps/web/src/app.js, apps/web/src/index.html, modification.md.

**Needs you:** pull, restart the API, hard-refresh the browser. No migration.

## Modification #254 — Rate card moved to its own tab

**Date:** 2026-11-11

**Why.** Vysakh asked to move the rate card out of Logic applied into its own tab between Logic applied and Transport rules, so Logic applied ends with the worked example.

**What changed.**

- New "Rate card" tab between Logic applied and Transport rules (same access as Logic applied). It holds Job-type rates, Volume discount, the CSIDI and CSIII rate cards, Once-per-invoice charges and "How the workbook compares with these rules".
- Logic applied now ends with "Worked example — pick any invoice" (a one-line pointer to the Rate card tab below it).
- Once-per-invoice charges has a "Daily trip cap" row from the transport rules in force (2 trips, delivery-only outside the cap; or Off), and a Mixed-invoice transport row when that switch is off.
- Fix: since #249 the workbook check compared the dashboard figures (after the trip cap) with the rate card, so it reported the 15 capped trips (-900) as "locked rows kept at an older rate". It now compares the figures before the cap (all lines agree on the 22 Oct master) and states the cap separately: "The cap in force leaves 15 trip(s) uncharged, AED 900 in total; see the Transport rules tab." This also works with the new master, whose own figures already carry the cap.
- Pricing Masters flat-rate note now points to the Rate card tab.

**Files.** apps/web/src/app.js, apps/api/src/revenue-dashboard/service.ts, modification.md.

**Needs you:** pull, restart the API, hard-refresh the browser. No migration.

## Modification #253 — Worked example: pick by sales person

**Date:** 2026-11-11

**Why.** Vysakh asked to look at the worked example by sales person for a chosen year, month or week, besides picking one invoice or pasting numbers.

**What changed.**

- New "Sales person" box in Logic applied > Worked example, next to Job type. Its choices follow the year, month, week and job type chosen ("No sales person" for lines without one). The Invoice list then shows only that sales person's invoices, and each invoice in the list now shows its sales person.
- "Show all N invoices of <name>" button (with a sales person chosen and more than one invoice): opens all the listed invoices at once, oldest first, at most the latest 20, each with its pricing and Transport note. Choosing a week shows a salesperson's days with trip 1, 2, 3 and which were not charged.
- The "N invoices match" line stays visible after an invoice is opened.
- API: GET /api/revenue-dashboard/logic/invoices accepts salesPerson (already part of the revenue filters) and also returns salesPersons for the other filters.

**Files.** packages/db/src/revenue-dashboard.ts, apps/api/src/revenue-dashboard/service.ts, apps/web/src/app.js, apps/web/src/index.html, modification.md.

**Needs you:** with #252: pull, restart the API, hard-refresh the browser.

## Modification #252 — Worked example says why transport was or was not charged

**Date:** 2026-11-11

**Why.** Vysakh asked that management and users checking an invoice under Logic applied > Worked example can see why transport was or was not charged under the new rule.

**What changed.**

- Every invoice in the worked example now ends with a Transport note (green when charged or not applicable, amber when the rules removed a charge):
  - Charged: "AED 90 charged: trip 1 of 3 for RENEESH JOSE on 2026-11-10 (only the 2 highest transport charges of a salesperson's day are charged)."
  - Over the cap: "No transport charged under the 2-trip daily cap: this was trip 3 of 3 for ... AED 60 not charged; the unit prices stay as they are." with "Workbook total / Dashboard under the current rules / change".
  - Single unit: "No transport: a single delivery + installation unit. Its standard rate already includes transport."
  - Delivery only: "Delivery-only fee AED 100 charged. Delivery-only invoices are outside the 2-trip daily cap." (or not charged when the Delivery-only cap is ON and it is over the 2 trips).
  - Mixed 1-unit invoice with Mixed-invoice transport OFF; installation only (CSIII); no daily cap in force (old master logic).
  - The active transport rules are named under each note.
- The line amounts are the uploaded workbook figures again (they had shown the dashboard figure since #249, while the text explained the workbook pricing); the dashboard figure appears in the note when it differs.
- Checked on the real 22 Oct master in the browser (invoices 16101431 over the cap, 16101450 single unit, 16101452 delivery only, 16101559 charged, 16101172 installation only).

**Files.** apps/api/src/revenue-dashboard/service.ts, packages/db/src/revenue-dashboard.ts, apps/web/src/app.js, apps/web/src/index.html, modification.md.

**Needs you:** pull, restart the API, hard-refresh the browser. No migration.

## Modification #251 — Transport rules moved to their own tab

**Date:** 2026-11-11

**Why.** Vysakh asked to move the Transport rules panel from the top of every tab to its own tab after Logic applied, to keep the dashboard tidy.

**What changed.**

- New tab "Transport rules" after Logic applied on the Service Revenue Dashboard, for everyone who can open the dashboard. It holds the full panel (banner, flags, totals, revenue split with Transport as its own line, salesperson-days over the cap, the three switches for admins). The month filter applies to it.
- The other tabs no longer show the panel. A one-line notice appears above the tabs only when the rules need attention (not the new master logic, figures differ from the uploaded workbook, not yet applied to the upload, or a warning such as no stored CSIDI sheet), with an "Open Transport rules" button. Nothing is shown when all is in order.
- The job type notes on Overview and Reports stay.
- e2e: tests/e2e/transport-rules.spec.ts updated (panel only on the new tab; notice opens the tab).

**Files.** apps/web/src/app.js, apps/web/src/index.html (styles), tests/e2e/transport-rules.spec.ts, modification.md.

**Needs you:** pull and hard-refresh the browser. No migration, no API restart needed.

## Modification #250 — Transport rules panel on the Service Revenue Dashboard

**Date:** 2026-11-11

**Why.** Step 3 of the transport plan: show the active transport rules to everyone and let an admin switch the three toggles from the dashboard itself, to show management the effect (modification #249 holds the logic).

**What changed.**

- New "Transport rules" panel at the top of the Service Revenue Dashboard (all tabs), for everyone who can see the dashboard:
  - Banner chip: "new master logic", "old master logic" or "Custom transport rules: figures differ from the master workbook".
  - Flags: figures differ from the uploaded master workbook (and which logic the file uses); the uploaded workbook was not recalculated in Excel; rules not yet applied to the current upload; no stored CSIDI sheet.
  - Uploaded workbook total vs dashboard total under the rules, and the change.
  - Revenue split: repairs, CSIDI + CSIII unit prices, CSIDO delivery-only fees and **Transport - trip charges as its own line** (uploaded workbook / these rules / change), for the month chosen in the filters or all months.
  - Expandable list of salesperson-days with more than 2 installation trips, each trip with its rank and Charged / Not charged.
- The three toggles with their ON / OFF explanations (tooltip and text under each): 2-trip daily cap, Delivery-only cap (disabled while the cap is off), Mixed-invoice transport. Admins (revenue_dashboard.transport_rules) get the switches, "New master" / "Old master" shortcuts and "Save and recalculate" (recalculates every figure for everyone). Others see the settings read-only and who changed them last.
- Job type tables (Overview "Job type breakdown" and Reports "Job type detail"): a note with the transport included under the active rules.
- The panel can never stop the dashboard: an error or unexpected answer just hides it.
- e2e: tests/e2e/transport-rules.spec.ts (admin saves cap off; read-only for others). Checked in a browser against the local API with the real 22 Oct master: every dashboard figure follows the toggles (default 112,050; cap off 112,950).

**Files.** apps/web/src/app.js, apps/web/src/index.html (styles), tests/e2e/transport-rules.spec.ts, modification.md.

**Needs you:** with #249: pull, migrate, restart, hard-refresh the browser.

## Modification #430 — Fleet drivers and fines

- **Date:** 2026-12-24
- **Status:** Code complete — pull, run the migration (npm.cmd run db:migrate), restart the API and hard-refresh.
- **Scope:** Operations > Fleet only.

**What changed.**
- New Drivers screen: driver list with licence expiry, "Change driver for a period" and the history of changes.
- New Fines screen: add a fine from the HR message, with the file attached. The portal shows who was driving on that date. Status goes Open, Driver confirmed, Paid.
- Overview shows open fines, and "today: name" when a temporary driver has the vehicle.
- Main driver on a vehicle is now picked from the driver list. Names typed earlier become driver records.
- Fleet in the menu now has Overview, Vehicles, Drivers and Fines.
- No new permissions: the two fleet permissions cover drivers and fines.

**Files.** packages/db/migrations/135_fleet_drivers_fines.sql, packages/db/src/fleet-drivers.ts, packages/contracts, apps/api/src/fleet/, apps/api/src/api/route-catalog.ts, apps/web/src/fleet.js, fleet.css, index.html, phone.js, tests/integration/fleet-drivers.test.ts.

## Modification #431 — Fleet weekly check, cost per vehicle, Excel export, screens matched to the mockup

- **Date:** 2026-12-24
- **Status:** Code complete — pull, run the migration (npm.cmd run db:migrate), restart the API and hard-refresh.
- **Scope:** Operations > Fleet, plus fleet items in the notification bell.

**What changed.**
- New Weekly check screen for a phone: odometer, tyres, lights and brakes, oil and coolant, AC, comment and photo. A reported problem shows in Do next.
- New role "Fleet driver" with one permission, fleet.check. That login sees only the weekly check, for the vehicle the driver has today. Link the login on the Drivers screen.
- People with fleet write access can enter a check for any vehicle.
- Overview: cost per vehicle for the year and Export to Excel.
- Fleet renewals and overdue services show in the notification bell. No emails.
- Screens matched to the approved mockup: wording of the maintenance and service history tables, next service column, Mulkiya photo box, vehicle names, weekly check title and layout, and a stray line on the driver and fine forms.

**Files.** packages/db/migrations/136_fleet_weekly_check.sql, packages/db/src/fleet-checks.ts, fleet-drivers.ts, packages/contracts, apps/api/src/fleet/, apps/api/src/api/route-catalog.ts, apps/api/src/auth/application-auth.ts, apps/api/src/service-types/service.ts, apps/web/src/fleet.js, fleet.css, app.js, index.html, tests/integration/fleet-checks.test.ts.
- Tooltips on the Operations pages (Fleet, Petty cash, Leave planner, Tasks): (i) beside headings, fields and summary figures, and help on hover for menu items, tabs, buttons and column headings. All wording is in apps/web/src/help-tips.js.
- Vehicle names: a number model such as HINO 300 is no longer shortened to "300".

## Modification #432 — Operations tooltips use the portal's own tooltip design

- **Date:** 2026-12-24
- **Status:** Code complete — pull, restart the API and hard-refresh. No migration.
- **Scope:** Fleet, Petty cash, Leave planner and Tasks tooltips from #431.

**What changed.**
- The (i) and its bubble now look the same as everywhere else in the portal: navy circle, dark bubble above with a pointer.
- Menu items, tabs, buttons and column headings show the same bubble instead of the browser's grey hint.

**Files.** apps/web/src/help-tips.js, index.html.

## Modification #433 — Dates read dd/mm/yyyy everywhere

- **Date:** 2026-12-24
- **Status:** Code complete — pull, restart the API and hard-refresh. No migration.
- **Scope:** Every screen, date box, Excel and CSV download, printed page and customer message.

**What changed.**
- Date boxes show and accept dd/mm/yyyy on any computer, with a calendar and the date in words underneath.
- A wrong date turns the box red and blocks saving. The warning goes once it is corrected.
- Screens, reports, prints, CSV files and messages write dd/mm/yyyy. Excel cells are real dates.
- Delivery and reference dates on workbook upload were read as Excel numbers (46312); now read as dates. The download also corrects ones already stored.

**Files.** apps/web/src/date-box.js and the other web pages, apps/api/src/day-first.ts, the export files, revenue-dashboard/parser.ts, appointments/messages.ts.

## Modification #434 — Fewer tooltips on the Operations pages

- **Date:** 2026-12-24
- **Status:** Code complete — pull and hard-refresh. No migration.
- **Scope:** Fleet, Petty cash, Leave planner, Tasks and their menu items.

**What changed.**
- The (i) stays only where someone could be unsure, as on the quotation form.
- Hover help on menu items, tabs, buttons and column headings is removed.

**Files.** apps/web/src/help-tips.js.

## Modification #435 — Body type tooltip back on Add vehicle

- **Date:** 2026-12-24
- **Status:** Code complete — pull and hard-refresh. No migration.
- **Scope:** Fleet, Add and Edit vehicle.

**What changed.**
- Body type has its (i) again, with an example.

**Files.** apps/web/src/help-tips.js.

## Modification #436 — Service intervals by vehicle and fuel type

- **Date:** 2026-12-24
- **Status:** Code complete — pull, run the migration (137), restart the API and hard-refresh.
- **Scope:** Fleet.

**What changed.**
- Vehicles have a Vehicle type and a Fuel type; the maintenance intervals follow them.
- New Service plans page: one plan for each type and fuel. A petrol plan has spark plugs in place of the diesel fuel filter.
- Intervals can be changed for one vehicle. That change wins over the plan.
- Only roles with the new permission fleet.admin (given to admin) can change plans or a vehicle's intervals.

**Files.** migration 137, apps/api/src/fleet/, packages/db/src/fleet.ts, packages/contracts, apps/web/src/fleet.js and fleet.css.

## Modification #437 — Fleet status labels and boxes

- **Date:** 2026-12-24
- **Status:** Code complete — pull and hard-refresh.
- **Scope:** Fleet.

**Why.** The Service Head asked for light, professional highlighting on the Fleet pages, approved as a mockup with the labels on one level.

**What changed.**

- Fleet status labels have a dot and a fine border.
- Overview totals and a vehicle's Documents boxes have a fine coloured border and a status label at the foot, level across the row.
- No coloured side bars or filled rows.

**Files.** apps/web/src/fleet.js and fleet.css. No migration.

## Modification #438 — Revenue export: rule wording, lock time and transport column

- Date: 25 Dec 2026
- Status: built, awaiting review
- Scope: Service Revenue Dashboard Excel export only. The workbook's daily trip limit is no longer listed as an AED transport charge; the rate lock time shows in Dubai time as dd/mm/yyyy; the Transport (AED) column leaves out trips the daily cap did not charge. No revenue figure changes and no database change.

## Modification #439 — Revenue dashboard: small pills instead of two large notes

- Date: 25 Dec 2026
- Status: built, awaiting review
- Scope: Service Revenue Dashboard screen only. The "Custom rates in force" box is now a small orange pill naming the rate change (opens Rate card); the installation-only note is a small pill on Overview too, with the full text on hover or focus. No revenue figure, price or database change.

## Modification #440 — Revenue export: simpler sheets for Accounts

- Date: 25 Dec 2026
- Status: built and checked, awaiting review
- Scope: Excel export of the Service Revenue Dashboard. Delivery & Install now has 23 columns, and on every line Labour + Transport + 13A/15A plug = Revenue; the delivery-only charge shows under Transport and all portal notes are in one column. Audit columns moved to Source detail. Jobs loses only "Unit price". Summary keeps one workbook reference line. The "Rate changes" sheet and the "Check against the workbook" section are removed. No revenue total, price or database change.

## Modification #441 — Revenue dashboard: workbook figure marked as before the portal rules

- Date: 25 Dec 2026
- Status: built, awaiting review
- Scope: Service Revenue Dashboard wording and screen only. Logic applied and Rate card show a pill with the workbook figure, marked as before fridge, transport and other rules. The workbook comparison boxes and section on those two tabs are removed. Text that said revenue is the workbook figure now says portal figure. No revenue figure, price or database change.

## Modification #442 — Fleet: Mulkiya front and back, and driving licence copy

- Date: 28 Dec 2026
- Status: built and checked, awaiting review
- Scope: Fleet module. Mulkiya copy takes a front and a back (photos), or one PDF under Front. A driving licence copy can be uploaded the same way, from the vehicle page (main driver) or the Drivers page, and is one copy per driver. Uploading a side replaces that side only. Migration 138. No price or revenue change.

## Modification #443 — Fleet: permission for driving licence copies

- Date: 28 Dec 2026
- Status: built and checked, awaiting review
- Scope: Fleet module. New permission "Fleet: see and manage driving licence copies", given to Admin; other roles can be ticked in Roles & permissions. Without it the licence copy shows Restricted and the server refuses upload and delete; licence number and expiry stay visible. Migration 139. No price or revenue change.

## Modification #444 — Fresh page from the sidebar, and a warning before unsaved typing is lost

- Date: 29 Dec 2026
- Status: built and checked, awaiting review
- Scope: Whole portal. Clicking a sidebar page already visited reloads it fresh, at the top. Leaving a page or tab with typing that is not saved asks first (Stay on this page / Clear and continue), using the existing pop-up and buttons. Search boxes and list filters do not count. Closing or refreshing the browser with unsaved typing shows the browser's own warning. No database, price or revenue change.

## Modification #445 — No sign-in page flash while the portal reloads

- Date: 29 Dec 2026
- Status: built and checked, awaiting review
- Scope: When already signed in, the public page and sign-in form stay hidden while the session is checked, after a sidebar reload or a browser refresh. Sign-in itself is unchanged. No database, price or revenue change.

## Modification #446 — Sidebar opens a fresh page without reloading the portal

- Date: 2026-12-29
- Status: Built, tested, awaiting merge
- Scope: Clicking a sidebar item (same page or another) no longer reloads the portal, so there is no blink. Screens built on opening already start clean; `window.jdFreshScreens` in app.js now clears what the older screens remember (open records, half-made new ones, forms, searches, filters, calendar) and restarts Tasks, Fleet, Leave planner and Petty cash. The unsaved-work warning from #444 is unchanged. Saved view preferences (for example Tasks list or timeline, petty cash cards or table) are kept, as before. All sidebar screens are covered, so no second stage is needed. No database change.

## Modification #447 — Smaller "Leave without saving?" pop-up

- Date: 2026-12-29
- Status: Built, tested, awaiting merge
- Scope: The unsaved-work pop-up is narrower, with smaller heading, text, close button and buttons (the compact 34px size used on the work screens), as in the approved mockup. Wording, colours and behaviour are unchanged. Other pop-ups are not touched.

## Modification #448 — New request: B2B search from the customer name box

- Date: 2026-12-29
- Status: Built, tested, awaiting merge
- Scope: With Customer type B2B, typing a name or customer code in Customer / Company name lists matches from the B2B master list. Picking one (there, or in Look up B2B Branch / School) fills the name, B2B Branch / School, customer number and last sales order no. The name can be typed over (end customer's name); the customer number stays. B2C shows no list, and a number filled from the master list is removed if the type is changed to B2C. No database change.

## Modification #449 — No past dates when booking a visit

- Date: 29 Dec 2026
- Status: Built
- Scope: Bug reported by Vysakh: customer care could book a visit for yesterday. A visit date must now be today (Dubai date) or later when booking or moving a visit: New request (and its extra items), booking from a complaint, rescheduling, and publishing the daily schedule. The date box greys out earlier days and shows "Appointment date cannot be earlier than today."; the server refuses it too. Only Administrators, or a role given the new permission "Schedules: book or move a visit to a past date" (appointments.backdate, migration 140), can use a past date. Existing past visits can still be updated and closed. Delivery & Installation dates still accept the past, as agreed; job card and inspection dates are unchanged.

## Modification #451 — Tab clicks no longer send the page to the top

- Date: 29 Dec 2026
- Status: Built, tested, awaiting merge
- Scope: Since #446 every tab click moved the page to the top. Now only sidebar clicks do. A Service Revenue Dashboard tab (Overview to Transport rules) shows its own content with the tab row just under the top bar. Section tabs (for example Budget vs Actual, Budget Variance) stay where they are. No database, price or revenue change.

## Modification #452 — Dashboard tabs and sidebar clicks no longer glide

- Date: 29 Dec 2026
- Status: Built, tested, awaiting merge
- Scope: Since #451 each Service Revenue Dashboard tab click scrolled to the content with an animation, which felt like lag. The page now moves at once, as does the return to the top after a sidebar click. No database, price or revenue change.

## Modification #453 — Dashboard tabs stay still while they load

- Date: 29 Dec 2026
- Status: Built, tested, awaiting merge
- Scope: The automatic scroll on a Service Revenue Dashboard tab click (#451, #452) is removed, as it looked like a page refresh. The tab area keeps its height while a tab loads, so the page does not jump. No database, price or revenue change.

## Modification #454 — Service Revenue Dashboard tabs load faster

- Date: 29 Dec 2026
- Status: Built, tested, awaiting merge
- Scope: The dashboard asks for its banner data together instead of one request after another, and fetches the rate card once. Figures already loaded are kept for one minute, so going back to a tab shows them at once; any save or upload, or opening the dashboard again, reads fresh. Figures compared on every tab before and after: identical. No database, price or revenue change.

## Modification #455 — Scenario test runs again after discount tiers change

- Date: 29 Dec 2026
- Status: Built, tested, awaiting merge
- Scope: Rates locked before discount tiers were added or removed were refused with "The volume discount tiers have changed", even after a reload. The locked rates are now fitted to the current tiers: added tiers take today's figure. No database, price or revenue change.

## Modification #456 — Smooth change of tab on the Service Revenue Dashboard

- Date: 29 Dec 2026
- Status: Built, tested, awaiting merge
- Scope: The tab highlight slides to the clicked tab. The old content stays, faded, until the new tab is ready, then the new one eases in. The banner is swapped in one go. No movement when animation is switched off on the computer. Figures compared before and after: identical. No database, price or revenue change.

## Modification #457 — Tooltips no longer cut off

- Date: 30 Dec 2026
- Status: Built, tested, awaiting merge
- Scope: An (i) bubble that a box or the screen edge would cut off now floats above everything (seen on the Transport rules switches). Other tooltips are unchanged. No database, price or revenue change.

## Modification #458 — Sliding tabs across the portal

- Date: 30 Dec 2026
- Status: Built, tested, awaiting merge
- Scope: Tabs and view switches across the portal have the sliding highlight, what they open appears softly, and so does a screen picked in the sidebar. No movement when animation is switched off on the computer. New file apps/web/src/smooth-tabs.js. No database, price or revenue change.

## Modification #459 — No false "Leave without saving?" inside Quotation, Inspection and Warranty approval forms

- Date: 30/12/2026
- Status: Done
- Scope: Clicking inside a form on Quotations, Inspections or Warranty approvals, after typing something, showed the unsaved work warning, and "Clear and continue" cleared the form. These three pages keep a tab name on the whole screen, so every click there was read as a tab click (from #444/#446). Only real tab buttons count now. The warning still shows for the sidebar and for tab changes with unsaved typing.

## Modification #460 — New quotation starts with the Rate card service charge

- Date: 30/12/2026
- Status: Done
- Scope: A quotation made from job cards now starts each unit with a Service line, "Service charge (type)", priced from the live Rate card for Out Warranty (same rule as the job card). The price is entered without 5% VAT, so with "Add VAT" ticked the total equals the Rate card. It can be edited. With no Rate card line (for example AC) the unit starts empty and a message asks to have the service type reviewed. Existing quotations, job card charges and Pricing Masters are unchanged.

## Modification #461 — Quote value and Remaining tabs on each quotation unit

- Date: 30/12/2026
- Status: Done
- Scope: Above each unit's charges, two small tabs: type the agreed Quote value (before VAT, or switch to including VAT) and Remaining shows what is left after the lines. + Add puts it in a Part line. It reads Matched when the lines equal the value and Over by when they are above it. A working helper only: the quote value is not saved or printed. No change to totals, saving or existing quotations.

## Modification #462 — Quote value greyed out on saved quotations

- Date: 2026-12-30
- Status: Done
- Scope: On Edit quotation (a saved quotation, e.g. Pending approval) the Quote value and Remaining tabs from #461 are greyed out and cannot be typed in or clicked. New quotations are unchanged. Web only.

## Modification #463 — Hide master workbook information, Revenue tab in Masters, Transport rules tick

- Date: 2026-12-30
- Status: Built, waiting for review
- Scope: Admin > Masters has a new Revenue tab with the Service Dashboard master and Service Budget workbook uploads (moved off the dashboard and budget pages) and a setting for master workbook information: Everyone (default), Admin only or Nobody. When hidden, the revenue dashboard, budget pages, Ask AI and Excel downloads show no file names, workbook comparisons, columns or wording; figures are unchanged. New permission "Service Revenue Dashboard tab: Transport rules", granted at first to every role that could already open the dashboard. Migration 141.

## Modification #464 — Revenue tab: Admin role can change the setting, layout as mocked up

- Date: 2026-12-30
- Status: Built, waiting for review
- Scope: A login with the Admin role can now change the master workbook information setting (before, only the first kind of admin account could), and "Admin only" counts that login as Admin. Admin > Masters > Revenue now looks as approved: dark title banner, section cards and the standard blue Upload buttons. No database change.

## Modification #465 — Clear petty cash test entries only

- Date: 2026-12-30
- Status: Done
- Scope: New command `npm run db:clear-petty-cash` (dry run by default) removes petty cash expenses, vouchers, uploaded files and their audit entries before Accounts testing; settings, categories and other modules are kept.

## Modification #466 — Petty cash changes asked by Accounts

- Date: 2026-12-30
- Status: Done
- Scope: The float can no longer go below zero (Float expenses above the cash in hand are refused; the float setting must be above zero and cover what is already spent). Up to 5 files on one expense. Vouchers per month is a limit of 1 to 10, default 4. The printed voucher has a "Created by" box with the user's name. Migration 142.

## Modification #467 — Notifications grouped, Clear all and desktop pop-ups

- Date: 2026-12-30
- Status: Done
- Scope: The bell groups items by type (Petty cash, Quotations, Service types, Fleet). A Clear all icon removes everything except items still waiting for that person, for that person only. A "Desktop notifications" row turns browser pop-ups on or off (chat alerts use the same switch in that browser); the server checks once a minute and sends one pop-up for each item that newly starts waiting, including with the portal closed. Needs the VAPID keys in `.env`. Clicking an item or pop-up opens its page. Migration 143.

## Modification #468 — Clearer month close, send back for Accounts, Add expense layouts

- Date: 2026-12-30
- Status: Done
- Scope: Month close shows the person's own step at the top with the voucher's expenses and receipts listed under the vouchers; the checklist and Prepare voucher show only to the custodian. Accounts can send a voucher back with a reason while it waits for their verification, and the custodian gets a bell item. Admin > Form layouts has a new row, Petty cash: add expense (Classic stays the default). Migration 144.

## Modification #469 — Names under each signature on the printed petty cash voucher

- Date: 2026-12-30
- Status: Done
- Scope: The voucher print signature boxes read Submitted by, Checked by, Verified by and Approved by, each with the person's name, role and on-screen date, beside Created by.

## Modification #470 — Desktop pop-ups within seconds, and an accurate on/off message

- Date: 2026-12-31
- Status: Done
- Scope: The server checks for new pop-ups straight after anything is saved in the portal (at most one check every 5 seconds), with the once-a-minute check as a backup. An open portal refreshes its bell when a pop-up arrives, and otherwise every 20 seconds. "Desktop notifications are on" shows only when this browser is registered to the person signed in; Turn on remakes a registration made with an old server key. A pop-up that cannot be sent is written to the server window. No migration.

## Modification #471 — Open and closed petty cash vouchers look different

- Date: 2026-12-31
- Status: Done
- Scope: In Petty cash > Cards, a closed voucher (cash received, no difference to review) is grey with a lock and its expense list heading is grey with "closed". Every other voucher is light green with a green border; its list heading is green with "in progress" or "reopened". No migration.

## Modification #472 — Repair material shown as its own line

- Date: 2026-12-31
- Status: Verified
- Scope: The ERP line REPAIR-MATERIAL (plug, reducer, Teflon) is listed as its own "Repair material" line in the Logic applied invoice lookup (quantity x saved amount, not a unit, no discount); the line that carried it now shows only its activity. "13A/15A plug" is renamed "Repair material" across the dashboard, Rate card, Pricing Masters, D+I Quote Calculator, job entry messages, Scenario test and exports. Display and wording only: totals, stored revenue and salesman credit do not change. No migration.

## Modification #473 — "Clear and continue" opens the tab you chose

- Date: 2026-12-31
- Status: Code complete — waiting for Vysakh's test
- Scope: On the Service Revenue Dashboard, "Clear and continue" landed on Overview instead of the clicked tab, because the page is drawn again after the click. The wanted tab is now opened once the new tabs appear, unless the user has clicked something else first. No migration.

## Modification #474 — A dashboard tab no longer shows the Overview under it

- Date: 2026-12-31
- Status: Code complete — waiting for Vysakh's test
- Scope: After #473 the chosen tab was highlighted but the Overview, still loading, could finish last and paint over it. The Service Revenue Dashboard now draws one page at a time and draws only the latest one asked for, which also covers quick clicks between tabs. No migration.

## Modification #475 — Petty cash: the unsettled amount is shown separately; top buttons resized

- Date: 2026-12-31
- Status: Code complete — waiting for Vysakh's test
- Scope: A difference that Accounts adds to the next release is shown on its own line to whoever verifies, approves or releases, in the cash received pop-up, on the voucher screen and on the printed voucher. It now belongs to one voucher only (the earliest open one that was not already released before Accounts decided), so it cannot be counted on two. "Snap a receipt" and "+ Add expense" are the size of the view tabs, in teal. Migration 145.

## Modification #476 — No shadow of the Overview after "Clear and continue"

- Date: 2026-12-31
- Status: Code complete — waiting for Vysakh's test
- Scope: On the Service Revenue Dashboard, choosing another tab while the page was still loading copied the half-loaded Overview and left it faded over the new tab. A half-loaded page is no longer copied, and a redrawn page starts with no left-over switching state. No migration.

## Modification #477 — Petty cash: Accounts can release less than the voucher amount

- Date: 2026-12-31
- Status: Code complete — waiting for Vysakh's test
- Scope: At release, Accounts enters the amount handed over (never more, never zero) with a reason when it is less. The custodian confirms only what was released. The amount held back is added to a later voucher automatically and shown on its own line in the release panel, the cash received pop-up, the month close screen and the printed voucher. Accounts can correct the amount until the custodian confirms. Management gets a notification, with no second approval. A real cash shortage still goes to Accounts for review. The "cash difference waiting" message is highlighted and smaller. Migration 146.

## Modification #478 — Send ROI follows the company week: Week 1 is the week holding 1 January

- Date: 2027-01-02
- Status: Code complete — waiting for Vysakh's test
- Scope: HR rule: the week ending 01/01/2027 is Week 1, not Week 53. Tasks, Send ROI and the Customer care and Field operations figures now number weeks the way the revenue workbook does (Monday to Sunday, 1 January in week 1); rows the workbook files under 2026 week 53 are counted in 2027 Week 1. The Management Summary takes the month holding most of the week (its Thursday), so this week shows December 2026; December's last row reads W1. Past ROI mails, 2026 week numbers and the workbook are unchanged. No migration.
