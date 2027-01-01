# AGENTS.md — rules for AI coding agents (ChatGPT / Codex / Claude) editing this repo

PSGlobalHub (centralised ERP) runs Tata Home Nursing, DearCare Services and DearCare Academy, each with multiple branches, and manages the content of the academy website. This repo is the dashboard. It is one Cloudflare Worker (`psglobalhub`):

- Hono 4 with server-rendered `hono/jsx`, in TypeScript
- D1 (SQLite) for the database
- R2 for uploaded files
- Cron Triggers for scheduled jobs

There is **no React and no client build step**. Pages are rendered on the server. Small interactive parts use Alpine.js, which is vendored in `public/vendor`.

Every push to `main` deploys to production through `.github/workflows/deploy.yml`. **Work on a branch and open a pull request.** Never push directly to `main` unless the owner asks.

## Before you finish any change

```bash
npm ci
npm run typecheck        # must pass — CI blocks deploy otherwise
npm run build:css        # if you added Tailwind classes
```

If you can run the app (see README → Local testing), also run `tests/smoke.py`, `tests/flows.py`, `tests/site_flows.py`, `tests/i18n_test.py` and `tests/owner_tools_test.py`. All must report 0 failures. When behaviour changes, add a check to `tests/flows.py` (or `tests/owner_tools_test.py` for plans, approvals, matching, documents, backups and exports). Add new pages to `PAGES` in `tests/smoke.py`.

## Layout

```
src/index.tsx            app entry: middleware, route mounting, /m/:slug CRUD routes, error pages, cron handler
src/lib/
  app.ts                 App context: db, user, access, insert/patch/remove (audited), nextCode, alert, upload, flash
  db.ts                  thin D1 wrapper: all / first / value / run / batch / insert / update
  access.ts              who can see what: Access.can(module), scope(alias) -> SQL for entity/branch isolation
  auth.ts                PBKDF2 passwords, sessions, login lockout
  config.ts              roles, role->module map (MODULES), categories, rates, enums
  files.ts               R2 upload + signed /files links
  util.ts                dates (IST), money (inr), labels, crypto helpers
  render.tsx             page() / mobile() wrappers
src/views/               layout.tsx (sidebar nav, switcher), ui.tsx (Badge, Card, Stat, PostButton…)
src/crud/                generic module engine: list / form / show / CSV for every "resource"
  resources/*.tsx        one file per area: care, reception, finance, academy, org
  registry.ts            slug -> resource
src/services/            business logic: ledger (maker-checker), payroll, plans (auto-renew), field (GPS), academy, reports, profit, risk, matching,
                         documents, backup, exports, importer + import_v1 (old-system history), cron, demo
src/i18n/                t(), translateHtml(); ml.ts (Malayalam) and ta.ts (Tamil) dictionaries
src/routes/              special screens and POST actions that are not plain CRUD; api.ts = mobile JSON API
migrations/              numbered SQL files applied by wrangler
public/                  static files; public/vendor = vendored JS/CSS (no CDNs)
tests/                   smoke.py (every screen × role), flows.py (end-to-end business checks)
```

## The academy website lives in `academy-site/`

The website code is in the folder `academy-site/` of this repo (moved here from the old `dearcare-academy` repo in Dec 2026). It has its own `package.json`, `wrangler.toml` (Worker `dearcare-academy`) and `AGENTS.md`, and deploys through `.github/workflows/deploy-site.yml` only when something under `academy-site/` changes; the dashboard workflow ignores that folder. Run its commands inside the folder (`cd academy-site && npm ci && npm run typecheck`). It is a second Worker bound to the **same D1 database and R2 bucket**.
- **This repo owns the schema.** Website tables (`site_*`, the website columns on `courses`, `enquiries.email/course_id`, `students.course_id/source/profile_json`) are created here in `migrations/`. The website never runs migrations.
- Never rename or drop a column the website reads. Check `academy-site/src/lib.ts` (COURSE_COLS) and `academy-site/src/index.tsx` first. When you add a website field, add the migration here, then use it in `academy-site/` (one PR is fine: the dashboard deploy applies the migration).
- Public website files are R2 keys under `site/`, created by `app.upload(folder, file, { media: 'image' | 'video' | 'any' })`, or form fields with `media:`. Every other key is private. File columns may also hold a path starting with `/` for a file that ships with the website.
- CMS screens: `src/crud/resources/website.tsx` (module `website`) and `src/routes/website.tsx` (settings form; the keys are listed in `GROUPS`). Adding a settings key only requires adding it to `GROUPS`; the website reads every key from `site_settings`.
- Certificate links use `app.verifyUrl(code)`, which points to `SITE_URL`.

## Languages (English / Malayalam / Tamil)

Every user picks a language from the top bar. It is stored in `users.lang`, plus a `ch_lang` cookie for signed-out pages.
- Write UI text in English, wrapped in `t()` from `src/i18n`: `t('Save')`, or `t('{n} records', { n })` for text with values. Labels given to `F.*` fields, columns, resource titles, `Badge`, `Card`, `Stat` and `PostButton` are translated automatically, so pass plain English there.
- **Add every new phrase to both `src/i18n/ml.ts` and `src/i18n/ta.ts`.** The key is the exact English text. A missing phrase simply shows in English, so nothing breaks.
- Page HTML also goes through `translateHtml()`. Any text node or placeholder/title that exactly matches a dictionary key is translated, even when it isn't wrapped in `t()`.
- Keep placeholders such as `{n}` identical in all three languages. Never translate data (names, addresses) or values stored in the database.
- Use `currentLang()` when formatting dates or months for display (`ml-IN` / `ta-IN`).

## Look & feel
- The shared CSS, including dark mode, lives in `STYLE` in `src/views/layout.tsx`. Dark mode is the `dark` class on `<html>`, set from the `ch_theme` cookie. Prefer the shared classes (`card`, `btn btn-p|btn-g|btn-d`, `inp`, `tbl`, `chip`), which already have dark versions.
- Tables with class `tbl tbl-cards` turn into stacked cards on phones. Give each `<td>` a `data-label` (the list engine does this automatically).
- Phones get a bottom navigation bar, and the sidebar sections are collapsible.

## Hard rules

1. **Database changes go in a new migration only.** Add `migrations/000N_short_name.sql`, numbered after the last one. Never edit a migration that is already in the repo; production has already applied it. Use SQLite syntax. Use `ALTER TABLE … ADD COLUMN` for new columns. Never drop or rename columns that hold live data without the owner's approval.
2. **Always scope queries.** Every list or lookup of branch data must include `app.access.scope('t')` (or the resource's default scoping). This is what stops a Malappuram manager from seeing Kozhikode data, and Tata staff from seeing Academy students. Never write `SELECT … FROM clients` without a scope in a user-facing route.
3. **Write through `app.insert / app.patch / app.remove`.** They record the audit log. Use raw `db.run` only for noisy tables such as location_pings and sessions.
4. **Money flows through `src/services/ledger.ts`.** Never set `invoices.paid_amount`, `fee_installments.paid` or `salaries.status='paid'` directly. Record a transaction (always `draft`) and let `approve()` apply it. Approved transactions are immutable: correct them by voiding with `reject()`. Maker-checker means the user who created an entry cannot approve it.
5. **D1 has no interactive transactions.** When several writes must succeed together, build statements with `db.insertStmt / db.updateStmt / db.stmt` and run them in one `db.batch([...])`. Keep each request under about 900 queries: loop in chunks, not row by row, for big jobs.
6. **Dates:** store timestamps as UTC `YYYY-MM-DD HH:MM:SS` using `nowUtc()`. Store business dates as `YYYY-MM-DD` in IST using `today()`. In SQL, "today" means `date('now','+330 minutes')`, not `date('now')`. Show dates with `dmy()` and money with `inr()`.
7. **Files are private.** Upload with `app.upload(file, folder)`, store only the returned key, and link with `app.fileUrl(key)`. Never make the R2 bucket public, and never put Aadhaar or other documents in `public/`.
8. **No secrets in code.** Secrets are set with `wrangler secret put` and read from `app.env`. Do not commit `.dev.vars`.
9. **No external CDNs.** Put new browser libraries in `public/vendor/` and reference them locally.
10. **Keep roles intact.** Permissions live in `MODULES` in `src/lib/config.ts`. Check them with the guards `need('module')` and `role(...)` from `src/routes/_shared.ts`. `OWNER_ONLY` items must stay owner-only.
11. Use only fictitious names and `9000000xxx` phone numbers in tests and demo data. Never real client or staff data.

## How to add a normal module screen (list + form + detail + CSV)

1. If you need a new table, add a migration (rule 1). Include `id INTEGER PRIMARY KEY AUTOINCREMENT`, `entity_id`, `branch_id`, `created_at` and `updated_at`.
2. In the right file under `src/crud/resources/`, add:
   ```ts
   export const things = resource({
     slug: 'things', table: 'things', title: 'Things', singular: 'Thing', module: 'care',
     search: ['t.name'],
     fields: () => [F.text('name', 'Name', { required: true }), F.select('status', 'Status', enumOptions(['open','closed']), { default: 'open' })],
     columns: [{ key: 'name', label: 'Name' }, { key: 'status', label: 'Status', render: (r) => <Badge v={r.status} /> }],
     display: (r) => r.name,
   });
   ```
   Optional hooks are `beforeSave(app, data, existing)` and `afterSave(app, id, data, existing)`. Throw `new UserError(['message'])` to show a validation error. Other options are `filters`, `actions`, `panel` (extra content on the detail page), `where`, `hasBranch:false` (entity-level) and `headOffice:true`.
3. Register it in `src/crud/registry.ts`.
4. Add a sidebar link in `src/views/layout.tsx`, gated by `can('<module>')`.
5. The screens are now at `/m/things`. Add the slug to `tests/smoke.py` if that file lists slugs.

## How to add a custom page or action

Create or extend a router in `src/routes/` using the `router()`, `auth`, `need()` and `form()` helpers from `_shared.ts`, then mount it in `src/index.tsx`. Render with `page(app, 'Title', <jsx/>)`. After a POST, return `app.back('Saved')` or `c.redirect(...)`. HTML forms need nothing extra for CSRF; the Origin header is checked automatically.

## Three separate businesses (workspaces) — never mix them

Tata Home Nursing, DearCare Services and DearCare Academy keep **separate books, operations and reports**. Office users always work inside ONE entity at a time (the *workspace*, switched in the top bar).
- `app.access.entities` / `app.access.branches` hold only the open workspace. All scoped queries, pickers, dashboards, reports, approvals and alerts follow it automatically. Never add an "all entities" option.
- `app.access.allEntities` / `allBranches` are for the switcher and deliberate cross-entity work only: inter-entity transfers (money leaves the open workspace), placing an academy student into Tata/Services, converting an enquiry into a student, and user access. When such an action creates a record in another entity, redirect via `/workspace/{id}?to=/path` so it opens in that entity's books.
- `app.access.isAcademy` decides which menus and dashboard tiles show (academy vs care).
- The owner's `/group` page puts the three side by side without adding them together.
- **Menu tabs** are defined once in `src/lib/menu.ts` (key, link, icon, label, permission, default `kinds`). Each business shows only its tabs; the owner overrides them per business at `/entities/:id/menu` (stored as JSON in `entities.menu`). Add every new page there, and use `shows(access, key)` for shortcuts and buttons that lead to a tab.
- **Speed:** a page is a few round trips to D1, not dozens. Fetch independent data with `Promise.all`, use grouped queries instead of a query per row (see `Reports.branches`, `accountBalances`), and keep every page under 50 queries (Cloudflare free plan limit). The `Server-Timing` response header shows the query count.
- Field staff, faculty and students (`NO_WORKSPACE` in `src/lib/access.ts`) are not narrowed to a workspace.

## Owner tools — rules to keep

- **Care plans** (`src/services/plans.ts`): a duty *is* the plan. `auto_renew = 1` means it repeats every cycle until an admin stops it. The 07:30 job bills each finished cycle (client invoice + draft salary) once, tracked by `assignments.renewed_cycles`. Per-day plans wait until the cycle has attendance (and alert the office). Fixed plans (`billing_mode = 'fixed'`, `plan_amount` per cycle) bill the amount regardless of attendance. Never bill more than the 3 newest cycles in one run. Stop/resume only through `setPlan()`.
- **Approvals inbox** (`/finance/approvals`): one-tap actions post with an `x-quick: 1` header and `app.back()` then answers JSON. Any new approve/reject route works in the inbox automatically if it ends with `app.back(...)`. The badge count is `pendingCount()` in `src/lib/render.tsx`.
- **Nurse matching** (`src/services/matching.ts`): scores must stay explainable — every point added pushes a plain reason or warning.
- **Staff documents**: `staff_documents`, types and validity in `STAFF_DOC_TYPES` (`src/lib/config.ts`). Never store Aadhaar numbers (the upload refuses 12-digit numbers). The newest document of a type is the one that counts.
- **Backups** (`src/services/backup.ts`): R2 keys under `backups/` are private and owner-only. If you add a table, it is included automatically; add it to `SKIP` only if it is a log that is not needed to restore.
- **Exports** (`src/services/exports.ts`): approved entries only. Tally receipts debit the cash/bank ledger; payments credit it.
- **Risk checks** (`src/services/risk.ts`): each check returns `{ title, why, rows }`; keep the wording neutral — a hit is something to verify, not an accusation.

## Cron jobs

The schedules are in `wrangler.toml` under `[triggers]` and are in UTC. The handlers are in `src/services/cron.ts` under `runCron`, keyed by the cron string. Raise notifications with `app.alert({ type, level, title, body, link, entity_id, branch_id, dedupe_key })`. The `dedupe_key` stops the same alert from repeating each day.

## Style

- Use TypeScript, two-space indentation and single quotes.
- Keep business logic in `services/`, not in JSX.
- Use Tailwind utility classes plus the shared classes `.inp`, `.btn`, `.card` and `.tbl`.
- Keep the UI text in plain English. Use Indian formats: ₹, DD/MM/YYYY and 10-digit mobile numbers.

## Proof of identity (ID proof)

- Store only the ID type and the **last 4 digits** (`id_proof_type`, `id_proof_last4`). Never store a full Aadhaar number anywhere: `idLast4()` in `src/services/importer.ts` reduces any pasted number to its last 4 digits, both in forms (`beforeSave`) and in the Excel import.
- Card scans: clients `id_proof_key`, staff `aadhaar_key` (private R2, never under `site/`).
- If the template's columns change, edit `tests/make_import_template.py`, run `python3 tests/make_import_template.py public/templates/psglobalhub-import-template.xlsx`, and keep `mapTemplateStaff` / `mapTemplateClient` in step. Test: `tests/excel_import_test.py`.

## Search

- List search: set `search: [...]` columns on the resource (joined aliases allowed). `searchWhere()` in `src/crud/engine.tsx` does word-AND matching, phone normalisation and escapes `%`/`_`. Keep columns ≤ ~12 (D1 allows 100 bound parameters; 5 words × columns + scope params).
- Global search: add a group to `GROUPS` in `src/routes/search.tsx`; it uses `quickSearch()`, which applies the resource's access scope and module permission.
- Client-side quick filter (`public/vendor/dialogs.js`): any page whose `<main>` has ≥ 6 `table.tbl > tbody > tr` or `[data-qf-item]` elements and no `input[name=q]` gets it. Mark card lists with `data-qf-item`; opt a page out with `<main data-no-qf>`.
- Test: `tests/search_test.py`.

## Start fresh / duty sheet

- `src/services/reset.ts`: one D1 batch (all-or-nothing, `PRAGMA defer_foreign_keys = on`). D1 rejects compound SELECTs with many UNIONs — keep each query to one SELECT. Bind only the parameters a statement uses. A reset requires a backup from the last 30 minutes (separate request, so each stays under the free plan's query limit). Add any new entity-scoped table to the delete list.
- `src/services/dutysheet.ts`: whole sheet in one request (rows are merged across the sheet). Duties use `legacy_ref = XL:<old client no>:<old staff no>:<staff start>`; advances carry it at the start of `notes`. Test: `tests/dutysheet_test.py` (fictitious data). Never commit real duty sheets.

## Present by default / Daybook report

- `src/services/autopresent.ts`: one `WITH RECURSIVE … INSERT OR IGNORE` (UNIQUE assignment_id+date). Auto rows: `notes = 'Auto: present by default'`, `office_verified = 0`. Call `autoPresent` before anything that counts days; `clearAutoAfter` when a duty ends. Tests that assumed "no marks = no attendance" were updated.
- `POST /duties/:id/end` (`kind` = stop | emergency_exit). The old "Close duty" button is gone (route kept).
- `src/services/daybookmd.ts`: dates come from the `### YYYY-MM-DD` headings; `legacy_ref = DB:<Record ID>`; new advances carry `DB:<id>` at the start of `notes`. Test: `tests/attendance_daybook_test.py`.

## Round: leave ranges / active staff / completeness / office check / phone app

- Range marks: `POST /duties/:id/leave-range`, `POST /staff/:id/leave-range` (UPSERT on assignment_id+date, office_verified = 1).
- Staff state: `POST /staff/:id/active|inactive`; duties `beforeSave` refuses inactive/leave staff for a new or changed staff member.
- Completeness rules live in `src/lib/completeness.ts` (page `/complete-details`, badge `src/views/completeness.tsx`, dashboard count).
- Office check: migration 0009 (`office_checked_by/at/name`), permission `finance.check` (reception, finance, branch_manager), `src/views/ticks.tsx`. Resources can declare `customFilters` for filters handled in `where`.
- Phone home `/app` (`src/routes/quick.tsx`); manifest `start_url` is `/app`; service-worker cache `psg-v4`.
- Android TWA in `android/` (package `com.psglobalhub.app`), built only by `.github/workflows/android.yml`; `/.well-known/assetlinks.json` from `app_settings.android_sha256` (migration 0010, owner page `/android-app`). Pushing workflow files needs a GitHub token with the `workflow` scope.
- Test: `tests/mobile_features_test.py`.

## Split payments / error log

- `Ledger.parseParts(form, total?)` reads `part_account/part_amount/part_mode/part_ref` (or the single fields); `Ledger.recordSplit()` writes linked drafts (`split_group` = first id, migration 0011). Approve/reject cascade over `split_group`. For salaries only part 1 carries the link. UI: `src/views/payparts.tsx`.
- `error_logs` (migration 0012) is written by `app.onError` and by the engine when `panels` throws; owner page `/errors`.
- Test: `tests/split_payment_test.py`.

## D1 read budget
Stay under the free plan's 5M rows/day. Use `cached()` from `src/lib/cache.ts` for heavy totals that only change with money, and call `bumpLedger(app)` after anything that changes transactions or accounts. Use date ranges (`created_at >= ? AND created_at < ?`), not `date(col) = ?`, so indexes are used. Check `Server-Timing` rows on new pages.

## Staff app notes
- Roles: `staff` = internal staff (daily work entry), home `/field` like `nurse` and `field_coordinator` (FIELD_ROLES in config). Permission `staff.approve` (branch_manager, entity_admin, owner) approves sign-ups, duty applications and work entries; nobody approves their own work entry.
- `canReachClient()` in services/staffapp.ts decides who may open a client's care forms and bills — use it for any new staff-side client page.
- Field roles must send GPS with reports (`checkPlace`); office users may submit without it.
- Open-duty approval reuses the Duties resource hooks (`beforeSave`/`afterSave`) so all duty rules still apply.
- Care form fields are defined once in views/careforms.ts (ASSESS_KEYS, VISIT_* lists) and stored as JSON; only vitals/next visit are columns.
- Bill rates always come from the server-side price list; never trust amounts from the form. Payment verification = `Ledger.record` with link_type `staff_bill`.
- Tests: tests/staff_app_test.py (102 checks).

## Checklist part 2 (Dec 2026): statements, feedback, recruitment, performance, outbox, staff self-service
- Migration 0019. Services in `src/services/people.ts`; office + public pages in `src/routes/people.tsx`; staff pages in `src/routes/staffself.tsx`.
- **Client statement** `/clients/:id/statement` and public `/s/<clients.statement_token>`: billed / received / advance (approved client receipts not linked to an invoice) / outstanding, invoice and receipt history. `ShareBox` takes `email` (mailto button).
- **Monthly feedback**: `feedback_requests` (one per running duty per month, token link `/f/<token>`), created by the daily job on the 1st or the *Create now* button on `/feedback`; one reminder after 5 days; expired after 45. Answers go into `client_reviews` (five `*_score` 1–5, `client_score` = average × 16 so the old /80 scale still works, `source = 'feedback_link'`). Average < 3, any score ≤ 2 or a complaint → `low_rating` alert + review `open`; close with `POST /reviews/:id/resolve`.
- **Messages** (`messages` table, `/messages`): everything the system wants sent (payment reminders, feedback, interview/joining reminders, duty offers) is queued with a `dedupe_key`; the office sends it by WhatsApp/email from the device and marks sent / failed (with reason) / skipped. Links are stored relative and get the site address on the page. Real automatic delivery needs the WhatsApp Business API — not built.
- **Recruitment** (`/recruitment`, `staff.approve`): stages in `staff_members.recruit_stage` (STAGES in people.ts), `source` from `?src=` on `/join` and `/join/quick`, screening answers (`SCREENING`) optional; on the full `/join` only business, office, name, mobile and password are required (gender, address, ID proof type / last 4 / file, screening are optional, Dec 2026), interview (phone/video/office), score + remarks, verification checklist (`verify_json`), reference. `setStage()` keeps `approval` in step; *training* creates a DearCare Academy enquiry; *rejected* closes the login. Quick registrations have no login; the full `/join` with the same mobile completes the same record. Staff agreement `/me/agreement` (typed name = signature) sets `agreement_accepted_at` + `joined_confirmed_at`.
- **Duty offers**: `POST /open-duties/:id/offer` → `duty_applications.status = 'offered'`; nurse accepts (→ `applied`, office still gives the duty) or declines on `/me/work`.
- **Performance** (`/performance`): `incentives` (referral ₹1,000 tracked from `ref_phone` at sign-up, eligible after 90 present days; 3-month bonus per quarter), approve by `staff.approve`, pay by finance (`Ledger.record`, category `staff_incentive`, link_type `incentive`, maker-checker). `staff_assessments` (skills every 6 months → `next_due`, alert when due; supervisor visits).
- **Staff self-service**: `/me/work` (duties, attendance this/last month, leave, offers), `/me/pay` (+ `/me/pay/:id` payslip via `slipDoc()` from finance.tsx), `/me/reviews`, `POST /me/availability` (available / leave; not while on duty). Every query is keyed on the signed-in staff id.
- Daily job: `peopleDaily()` in the 02:00 UTC cron.
- Testing environment: `wrangler.staging.toml` + `.github/workflows/staging.yml` (push to branch `staging`; separate D1 `carehub-staging`, bucket `carehub-files-staging`, no crons). Production deploy prints a D1 Time Travel restore point before new migrations.
- Test: `tests/people_test.py` (65 checks).

## Loader and error screens
- `public/vendor/ux.js` (every layout): top progress bar + animated loader on navigation (after 450 ms; at once for a company/branch switch through `/scope` or `/workspace/:id`), "taking longer" after 12 s, gives up after 45 s; skips downloads/exports/prints/new tabs. The loader title is kept in `sessionStorage.psgLoad` so the next page shows the CSS-only boot overlay (`BOOT` in layout.tsx) until it is fully parsed — a company dashboard can take a few seconds to stream.
- Offline: banner on `offline`, links/forms are stopped with a "No internet" screen; background `fetch` failures show a toast (busy for 429/503, error for 5xx, at most every 15 s). API: `PSG.ux.load/hide/error/toast`.
- Server: `src/views/errorscreen.tsx` (`ErrorScreen`, `kindFor(status)`, `isBusy(err)`) used by `app.onError`/`notFound`; D1 limit / overload errors return 503 "Server is busy" with auto-retry after 20 s. `public/offline.html` reloads itself when the connection returns. Service worker cache `psg-v6`.

## Tentative cycle figures (duties)
- `dutyEstimate(app, duty)` in `src/services/payroll.ts`: current cycle (clamped to end_date), present / half / leave / absent counts, days worked so far, days left (counted as present while the duty runs), client and staff amounts so far and for the full cycle (fixed plans: plan amount pro-rated as in `clientCycle`), advance that would be recovered, margin, and all-cycle billed / received / due / salaries. Nothing is saved.
- Duty page: `EstimateCard` beside the calendar (money shown to care / finance / payroll). Cycles table shows ≈ amounts for cycles not yet invoiced or paid.
- Duties list: column "This cycle (so far)" from SQL (`CYC_START`, `UPTO` in care.tsx; today in IST).

## Engineer priority checklist (20/12/2026) — migration 0020
- **Separate billing and salary dates**: `assignments.bill_start_date` (NULL = start_date). `billAnchor / billCycleFor / separateBilling` in payroll.ts. Salary cycles run from `start_date`; client invoices from the billing anchor (`clientCycle(start)` bills only days from the duty start; fixed plans pro-rated). `runPlans` bills client cycles separately (`billClientCycles`). Duty page shows a second "Client billing cycles" table.
- **Duty status `hold`** (+ `hold_reason`): no attendance, billing or salary; `POST /duties/:id/activate` (checks duplicates) → active. Duties list tabs: Active / On hold / History (custom filter `view`).
- **Two-step approval** (per business, `app_settings two_step:<entity>`, `/finance/controls`, owner): `Ledger.approve` then requires office check first, a different checker, and owner / entity_admin for the final approval. Off by default.
- **Reconciliation** `/reconcile` (`account_reconciliations`): actual vs book balance on a date, difference alerted.
- **Commission & GST** `/reports/commission`: billed / collected / staff payable / commission per duty; GST shown on commission and on billing.
- **Agreements** (`agreements`): `POST /duties/:id/agreement` (client | staff, personalised text snapshot), public `/a/<token>` accept (tick + typed name, IP, time), `/agreements`, `/agreements/:id/print`.
- **Biodata** `/staff/:id/biodata` → public `/bio/<staff.bio_token>` (no phone / ID numbers); new link revokes the old one. `staff_members.qualification`.
- **Client page** `/s/<token>` now also shows the client's running care, staff biodata links, agreements and pending feedback.
- **Management dashboard** `/management` (owner / entity_admin).
- **Backups**: nightly `syncFiles` copies new documents/photos and the DB backup into the separate bucket `carehub-files-backup` (binding FILES_BACKUP, created by deploy.yml). `.github/workflows/restore-test.yml` = restore drill: live DB export → staging DB, row counts compared.
- **Migration register workbook** (`src/services/migrationbook.ts`): Data import recognises the Tata migration workbook (sheets "Office duties" + "Transactions"); office duties via the duty-sheet importer in conservative mode (new duties ON HOLD, existing codes never changed, existing records only get empty fields filled); transactions via the Daybook importer (final rows of the chosen business; drafts/personal/other businesses skipped; held/duplicate rows and contras as drafts; `DB:<record id>` keeps re-imports idempotent). The Excel reader now accepts namespaced XML (`<x:row>`).
- Tata logo: `public/brand/ent-tata.webp` (colour) and `logo-tata-white.webp`; brand colours orange #f08019 / charcoal #3d3a3a.
- Test: `tests/priority_test.py` (43 checks).

## Customer / family app (migration 0021)
- Role `client` (ROLES "Customer / family", module `customer`, no workspace). `clients.user_id` links the login; created from the client page → **Create customer app login** (`POST /people/client/:id/login`, phone + temporary password). Home path `/family`.
- `src/routes/customer.tsx`: `/family` (carer with photo / biodata, today's attendance, amount due, feedback, agreements, call / WhatsApp office), `/family/reports` (+ `/visit/:id`, `/assessment/:id`, read-only, GPS details hidden), `/family/activity` (45 days of attendance with check-in/out, visits, service history), `/family/payments` (statement; bills and receipts open through their private /i/ and /r/ links, created on demand). Every query is keyed on the client linked to the signed-in user; `canReachClient` lets a client reach only its own record.
- Mobile bottom nav for `client`: Home · Reports · Activity · Payments.
- New DearCare Services / Academy logos: `ent-dcs.webp`, `ent-dca.webp` (colour), `logo-dcs-white.webp`, `logo-dca-white.webp`; brand teal #015962 with orange #f7941d (DCS) / green #5fae2e (DCA). SW cache psg-v7.
- Test: `tests/customer_test.py` (20 checks).

## Expenses tab (migration 0022)
- `/expenses` (`src/routes/expenses.tsx`, permission `finance`): payments out of the open business by group (`EXPENSE_GROUPS` in config.ts). Presets today / yesterday / last 7 days / this month / custom range; filters account, mode, status, search; group chips with totals; day-by-day table for a range; CSV (`?format=csv`) and print.
- Counted as expense: office (office_expense, rent, utilities, stationery), staff food, travel (+ field_allowance), donations, other (other_expense, refund, marketing, tax, training_material, bank_charges, loan_repayment). Staff payments (salaries, advances, incentives) are a group that is off by default (`?staff=1`).
- Shown separately, not counted: **external** (`external_payment` + `inter_entity_out`) and **bank transfers** (`contra_out`). `external_payment` is in NON_PL_CATEGORIES (out of P&L) and needs `transactions.paid_for` (form validation).
- New categories: stationery, staff_food, donation, external_payment, bank_charges. The Daybook importer's `expenseCategory()` maps food / donation / stationery / bank charge keywords.
- `/expenses/reclassify` (`finance.approve`): suggests a better category for old office_expense / other_expense entries from payee + note; only ticked rows change; each change is audited; `bumpLedger` after.
- Test: `tests/expenses_test.py` (29 checks).

## Duty break — family takes care for a while (migration 0023)
- `src/services/pause.ts`: `pauseDuty(app, duty, from, days, reason, staffLeave)` — the running duty gets `end_date = from − 1`, `auto_renew = 0` and a "Break: …" stop reason (the morning job bills and pays its short last cycle and closes it, as for any stopped plan); a continuation duty is created **on hold** with the same client, staff, rates and plan, `start_date = resume_date = from + days`, `paused_from_id` = the old duty, a fixed end date shifted by the break. Nothing is billed or paid for the break days (no duty covers them).
- Refused when the break starts inside a cycle that is already billed (`renewed_cycles`), when an invoice or salary already covers the break, more than 60 days ahead, or when a break is already planned.
- `resumeDue()` in the 02:00 UTC cron (after `runPlans`): continuation duties whose `start_date` has come are activated (`activateDuty`, also used by `POST /duties/:id/activate`) → fresh cycle from that day; problems (staff inactive / on another duty) raise `duty_resume_blocked`. With `pause_staff_leave = 1` the staff member is set to `leave` once the break has started (only if no other running duty).
- Routes (priority.tsx): `POST /duties/:id/pause`, `POST /duties/:id/resume-date` (move the restart; today or earlier starts it now), `POST /duties/:id/cancel-pause` (only before the break starts; restores the running duty). Activating a paused duty early starts it today.
- Duty page: "Break — family will take care for a while" card (action *Family care break…*), banner on the old duty, "On a break" card on the continuation.
- Test: `tests/pause_test.py` (32 checks).

## One location box / self-fill links (migration 0024)
- **Location field**: `F.coords(latCol, lngCol, label)` (engine type `coords`, `pair` = longitude column) renders ONE box plus a "My location" button and saves both columns. Accepts "11.2588, 75.7804", a Google Maps link (`!3d…!4d…` pin first, then `?q=`, then `@lat,lng`) or a short `maps.app.goo.gl` link (followed up to 4 redirects). Parser in `src/lib/coords.ts`. Used for client home, staff home and branch. Empty box clears both.
- **Self-fill links**: `clients.fill_token` / `staff_members.fill_token`; public `/u/<token>` (no login, noindex, English / Malayalam / Tamil buttons). Fields in `FIELDS` of `src/services/selffill.ts`. Empty details are saved at once; details already on file become a pending `detail_updates` row the office applies or dismisses at `/details-sent` (menu *Details sent in*). Only the last 4 ID digits are kept (`idLast4`); bank details and ID digits are never shown back on the public page; uploads go to private R2 (`clients-self/`, `staff-self/`). At most 10 submissions per person per day.
- Office: client / staff page action *Link to fill details* → `/details-link/:type/:id` (ShareBox, new link revokes the old); Complete details → *Send self-fill links…* (`POST /details-link/:type/bulk`) queues messages (kind `details_link`) for everyone listed with a mobile number.
- Test: `tests/selffill_test.py`.

## Care questions per service / staff logins from the share link (migration 0025)
- `src/lib/careneeds.ts`: question groups (`GROUPS`: common, maid, nursing, baby, hospital, physio) and `BY_SERVICE` (e.g. `housemaid_nursing` = nursing + maid; baby_care / delivery_care = baby + mother care). Answers in `clients.care_json`; `readNeeds()` keeps only known keys/options; `needsSummary()` for display. Form block `NeedsForm` / `NeedsSummary` in `src/views/careneeds.tsx` (groups show for the chosen service; `show` conditions such as due date only when expecting). Client page card *Care requirements* (`POST /clients/:id/care-needs`); the family answers the same on the self-fill link (saved at once, merged).
- New service `housemaid_nursing` (Housemaid cum Home Nursing); matching gives related credit to home nursing / home maid / elderly care staff.
- Staff share link (`/details-link/staff/:id`, bulk send): the app login is created automatically (`src/services/welcome.ts` `ensureLogin`, random unknown password, `users.must_change_pw = 1`) and the WhatsApp text carries a ONE-TIME sign-in link `/welcome/<token>` (table `login_links`, 7 days, single use; GET only shows *Continue* so link previews never use it), `/get-app` and the details form. After the link: `/password?first=1` without the current password; any GET is redirected there while `must_change_pw` is set. Owner sets the Play Store link and/or uploads the APK on `/android-app` (served at `/get-app/android.apk`).
- Test: `tests/selffill_test.py` (55 checks).

## Round 20 Dec (migration 0026)
- **Client cycle on service days** (`src/services/svccycle.ts`, `assignments.client_cycle_basis` = `service` default | `calendar`): a client cycle is `cycle_days` (28) days of service; leave/absent days extend it; the invoice is made the morning after the 28th service day; the next cycle starts the day after the last invoice (`openStart`). A client billing date before the duty start credits days served on the client's earlier duty. Salaries keep calendar cycles. `runPlans` → `billServiceCycles(d, final)`; manual *Bill days so far / Create invoice* goes through `POST /duties/:id/generate/invoice`. Duty page card *Client cycle — days of service* (days left, leave days, last service day, invoice date, duty end); duties list shows days left + bill date; family app shows care days left.
- **Collection reminders** (`src/services/collect.ts`, daily job): 5 and 2 days before a client's invoice the staff on duty gets an app notice (alert with `user_id`) and a WhatsApp message in Messages (`collect_reminder`, dedupe per cycle + day).
- **Commission per service** (`service_commissions`, `/settings/commission`, owner / entity_admin): company % → staff pay = client charge − % when a duty's staff pay is left empty; staff incentive % → `assignments.incentive_pct` (filled on new duties) → each salary gets `incentive` (also in `allowances`, so the salary form's net stays right). Duty page shows client / staff / company per day.
- **Documents**: invoice shows *Duty period* with days as 28-day months; *Already paid* / *Balance due* only when not zero; receipt shows the duty period of the linked invoice and only non-zero Acct./Paid/Due boxes.
- **Feedback link** `/f/<token>`: English / Malayalam / Tamil, star meaning, month in words, answers kept on an error, single save (request claimed with `UPDATE … WHERE status='pending'` before the review is written), WhatsApp office after sending.
- **28-day months**: `monthsDays(n, t)` in util.ts ("1 month + 5 days"), used for duty lengths (list, duty page, staff and family apps) and invoice periods.
- **Business logos for staff & customers**: `ownBrand(app)` in layout.tsx (roles nurse / staff / field_coordinator / client) → `entLogos()` in docs.ts (`/brand/mark-<code>.webp`, `ent-<code>.webp`); sidebar, phone header, page title and the loader (`<html data-logo>` read by ux.js, `--psg-logo` in the boot overlay). New Tata logo (blue #0a7fe0 + green): `ent-tata.webp`, `logo-tata-white.webp`, `mark-tata.webp`. SW cache psg-v8.
- **Form drafts** (ux.js): every POST form with text fields keeps what was typed in localStorage (`draft:<page>|<action>|<n>`, 7 days; passwords, PINs, bank / card fields, files and hidden fields never kept; `data-no-draft` opts out). Restored with a notice + Discard; cleared after a successful submit (next page loads without the error screen).
- **Tata staff & customer master workbook** (`src/services/tatamaster.ts`, Data import type `tatamaster`): Staff Nurses (match: old 4-digit register no. from the last-name column or typed in the name, salary-ledger TH no., mobile, then a unique exact full name; partial name matches are NOT added and are listed for review), Customers + V1 Customers (match: mobile, then a unique exact name; same-file duplicates merged), Dec Office Duties via the migration-register duty import (on hold). Existing records only get empty details filled; differences listed. Religion, health, disability and marital status are never imported. Review sheets are counted only.
- Test: `tests/round20_test.py`.

## Round 21 Dec (migration 0027): home checks, one login in several businesses, receipt / voucher layout, logos, job questions
- **Home checks** (`src/services/homecheck.ts`, `src/routes/homecheck.tsx`, `/home-checks`, owner / entity_admin / branch_manager with `care`): the office sends a client (`home_checks`, status assigned → submitted → verified | sent_back | cancelled) to a **verified** field staff member (role `field_coordinator`, main or via `user_roles`). An open check lets that person reach the client (`canReachClient`); saving the care assessment (`POST /care/assess`) calls `linkAssessment` → submitted + alert. Verify sets `clients.home_checked_at` and marks the assessment reviewed; send back needs a note. Field app `/field` shows *Home checks to do*.
- **Field staff verification** (tab *Field staff*): checklist `FIELD_CHECKS` (required: ID, address, police clearance, smartphone + GPS, training) → `users.field_verified_at/by`, `field_verify_json`. Only verified field staff get home checks.
- **One login, several businesses**: `user_roles` (user, entity, role, branch or NULL = all). `access.ts` loads them into `access.roles`; the open business decides `user.role` / `entity_id` / branches (`baseRole` = the main role). Owner-only card on the user page (`UserRolesCard`, `/users/:id/roles`). Phone header shows a business · role switcher when there is more than one.
- **One nurse, several businesses**: `staff_entities`; `Opt.staff` lists linked staff with their business code; `dutyConflicts` checks the nurse's duties in every business. Card on the staff page (`StaffBusinessesCard`); removal refused while duties run there. Each business bills and pays its own duties.
- **Receipt / voucher layout** (`src/services/docdata.ts`, `sectionsHtml` / `voucherHtml` in docs.ts): receipt blocks *Service details* (client ID, location, service period in 28-day months, payment sent by, assigned staff, service, duty hours, staff category), *Payment details*, *Office verification* (Final / pending, ref, entered by, updated, cross verify = office check, MD final = approval). `/transactions/:id/print` is now the salary / payment voucher (*Duty & salary details*: client, registration, monthly rate = staff rate × 28, duty status, location, salary period, etc.). Empty / zero rows are left out. `transactions.counterparty_name` (payer / GPay name) is a field on every payment form (`payparts.tsx` → `parseParts`).
- **Logos**: `ownBrand()` now also gives office users the open business's logo (sidebar, header, title, loader); `/group` keeps PSGlobalHub. Signed-out pages (`/login`, `/welcome/:token`, `/get-app`) use `publicBrand()` (`src/lib/pubbrand.ts`): `?b=<code>` or the link's user → cookie `psg_b`.
- **Job questions on the duty form**: engine field type `custom` (`render(app, record)`, not saved by the engine). `NeedsForm serviceField="service_type"` follows the duty's Service select; `beforeSave` stores `readNeeds()` in `assignments.care_json` (new duty starts from the client's answers). New groups `home` (family members, how many need care, staff preferred, language, food, pets), `elderly`, `accident`, `institution`; every service has job questions (`BY_SERVICE`). Shown on the duty page and the staff app; copied to a break continuation.
- Test: `tests/round21_test.py` (45 checks).

## Speed: database round trips (Jan 2027)
Every D1 query is a network round trip, so a page's wait is the number of queries that run **one after another**, not the total. Keep it low:
- **Smart Placement** is on for both Workers (`[placement] mode = "smart"` in both `wrangler.toml`): the Worker runs next to the database.
- Per request: `loadSession` is one query (session JOIN user); `Access.load` loads settings, branches, businesses, `branch_user` and `user_roles` in ONE `Promise.all` and filters in code (small tables). The top-bar counts (`chromeCounts()` in render.tsx) start in the middleware for HTML page views and run alongside the page.
- Never query inside a loop over cycles, duties or rows. Load the rows once and work them out in code (duty page cycles, `/payroll` due cycles), or group in SQL. Start independent queries together with `Promise.all`; start a query early and `await` it later when its result is needed further down.
- The list engine loads count, rows, summary and filter options together. Detail pages show a linked record's name from the joined `<name>_name` column instead of loading the whole option list.
- To find slow pages locally, add `await new Promise((r) => setTimeout(r, 50))` to `Db.all/first/batch` (never commit it): page time / 50 ms ≈ round trips.

## Home checks — page order and the staff side (Jan 2027)
- Tabs: Send for a home check (opens first) · With field staff · To verify · Done, and *Field & office staff* on the right. The send form has a search box, *Tick all shown* / *Clear*, a ticked count and a Send button pinned at the top.
- After the assigned person saves the care assessment for a home check, they return to their home screen (`homePath`: `/field` for field staff) with "Home check submitted"; the card there shows it as *Submitted* for 7 days (`myChecks`).
