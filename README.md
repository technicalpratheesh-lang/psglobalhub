# PSGlobalHub — Centralised ERP Platform (Cloudflare)

One owner dashboard for **Tata Home Nursing**, **DearCare Services** and **DearCare Academy**, with multiple branches. It covers clients, staff, duties, live GPS tracking, accounts with maker-checker approval, payroll, the academy (students, fees, faculty payroll, batch P&L, certificates) and the **content of the academy website**.

It runs on Cloudflare:

- **Workers** runs the app: server-rendered TypeScript built with Hono.
- **D1** is the database. Its resource name is still `carehub`.
- **R2** stores files, in the bucket `carehub-files`.
- **Cron Triggers** run the daily jobs.

Each push to `main` deploys automatically.

| Folder | Worker | What it is | Deployed by |
|---|---|---|---|
| repo root | `psglobalhub` | The dashboard. It **owns the database schema** (`migrations/`). | `.github/workflows/deploy.yml` |
| `academy-site/` | `dearcare-academy` | The public academy website. It reads and writes the same D1 and R2, and never runs migrations. | `.github/workflows/deploy-site.yml` (only when `academy-site/` changes) |

---

## 1. Moving from "carehub" to "psglobalhub" (one time)

The Worker was renamed, so Cloudflare treats it as a new Worker. The database and files stay exactly as they are.

```powershell
cd E:\psglobalhub
# copy the new files over the old ones (keep the .git folder), then:
npm install
npx wrangler secret put SESSION_SECRET      # the new Worker needs the secret too (any long random string)
git add . ; git commit -m "PSGlobalHub rebrand + website CMS" ; git push
```

The push runs GitHub Actions, which applies migration `0003_website_cms.sql` and deploys `psglobalhub`. Your app is then at `https://psglobalhub.psglobalhub.workers.dev`. Everyone has to sign in again, because session cookies are tied to the address.

When the new address works, remove the old Worker. You can do this in the dashboard under Workers & Pages → carehub → Settings → Delete, or with `npx wrangler delete carehub`. This removes only the old Worker; it does not touch data.

---

## 2. Fresh setup (only for a brand-new Cloudflare account)

```bash
npm install && npx wrangler login
npx wrangler d1 create carehub                 # put the database_id into wrangler.toml (and academy-site/wrangler.toml)
npx wrangler r2 bucket create carehub-files    # enable R2 in the dashboard first
npx wrangler secret put SESSION_SECRET
npm run deploy                                 # CSS + migrations + deploy
```

Then open `/setup` and create the **owner** account.

Use **Workers Paid ($5/month)**. The free plan allows only about 50 database queries per request, which is too few for the dashboard, payroll and imports.

---

## 3. GitHub → auto-deploy (ChatGPT edits)

Add these under repo Settings → Secrets and variables → Actions:
- `CLOUDFLARE_API_TOKEN`: a token with Workers Scripts Edit, **D1 Edit**, Workers R2 Storage Edit, Account Settings Read and Memberships Read.
- `CLOUDFLARE_ACCOUNT_ID`

Each push to `main` then runs: typecheck → build CSS → apply new migrations → deploy. A failed typecheck stops the deploy. `AGENTS.md` has the rules for ChatGPT/Codex.

---

## 4. Academy website content (dashboard → website)

The sidebar's **Academy website** section controls the public site. Changes show there within about a minute.

| Screen | Controls |
|---|---|
| Website overview | Website enquiries and online registrations, courses shown on the site |
| Pages & contact info | Logo, announcement bar, hero text and picture, number strip, about text, "why us", contact details, map, social links, Google title and description, footer |
| Courses (Academy section) | Each course's **Website** part: show/hide, featured, web address, tagline, summary, overview, duration, age, fee (optional), image, highlights, curriculum, careers |
| Videos | YouTube links or uploaded MP4 files (up to 95 MB), cover image, optional course page |
| News & updates | Articles with cover image, drafts or published |
| Gallery, Testimonials, FAQs, Partner logos | As named |
| Subscribers | Newsletter emails from the website footer |

Website forms land in the dashboard:
- **Course enquiries** go to Enquiries (DearCare Academy, source "Website").
- **Hospital staffing requests** go to Enquiries (DearCare Services).
- **Online registrations** become **Students** (status Registered, eligibility Pending). The photo and documents go into Document verification, and the full form appears on the student page.

The office gets an alert for each one.

Files uploaded for the website are stored under `site/` in R2 and are public through the website. Student documents and photos stay private.

Who can edit the website: the owner, entity admins, and branch managers who have DearCare Academy access.

**Certificate verification** now lives on the website at `/verify`. QR codes on printed certificates use `SITE_URL` from `wrangler.toml`, and old `/verify` links on the dashboard forward there. **Change `SITE_URL`** in this repo when the website gets its domain, then push.

---

## 5. Local testing (both Workers, one database)

```bash
# dashboard repo
cp .dev.vars.example .dev.vars        # SESSION_SECRET=…, ALLOW_DEMO=true, SITE_URL=http://127.0.0.1:8788
npx wrangler d1 migrations apply DB --local --persist-to ../devstate
npx wrangler dev --port 8787 --inspector-port 9230 --persist-to ../devstate --test-scheduled
# website (second terminal)
cd academy-site && npx wrangler dev --port 8788 --persist-to ../../devstate
```

Open `http://127.0.0.1:8787/setup` and create an owner. Then go to Organisation → Load demo data.

```bash
pip install requests
python3 tests/smoke.py                                   # every screen × role (394 requests)
DEV_STATE=../devstate python3 tests/i18n_test.py         # languages, dark mode, every screen in ml + ta
DEV_STATE=../devstate BACKUPS=folder python3 tests/import_test.py   # real backup import on a fresh DB
DEV_STATE=../devstate python3 tests/flows.py             # 88 business checks
DEV_STATE=../devstate python3 tests/site_flows.py        # 51 website + CMS checks
DEV_STATE=../devstate python3 tests/people_test.py       # statements, feedback, recruitment, performance, outbox, staff self-service
DEV_STATE=../devstate python3 tests/owner_tools_test.py  # 70 checks: plans, approvals, matching, documents, risk, backups, exports, academy
# start the dashboard with --test-scheduled for owner_tools_test (it triggers the daily job)
```

---

## 6. Bringing in the old data (backups)

Go to **Organisation → Import** (owner only). Import the files in this order into the **Tata · Kozhikode** branch. Run **Preview** first, then **Import**.

| # | File | Becomes |
|---|---|---|
| 1 | `nurse-review-2026-10-08.json` (V1) | Staff / nurses (571) |
| 2 | `client-master-2026-10-09.json` (V1) | Clients (473) |
| 3 | `duty-review-2026-10-09.json` (V1) | Duties (132; cycles that ended are marked completed). Missing clients are created by name |
| 4 | `payment-history-2026-10-15.json` (V1) | 1,000 client receipts as approved day-book entries in their bank/cash accounts, plus 18,062 salary rows kept as read-only **history** (never due, never in payroll) |
| 5 | `DearCare_Daybook_2026-12-07.tar.gz`, uploaded as it is | DearCare Services / Academy payments, enquiries (test entries skipped), professionals, organisation details |

Every record remembers its old ID, so importing a file twice never duplicates. Later exports from the old site can be imported the same way.

**After importing receipts:** in Finance → Cash & bank, set each account's **opening balance** and **opening date** to the real balance on your start date. Older entries stay in reports but no longer change today's balance.

## 7. Three separate businesses

Tata Home Nursing, DearCare Services and DearCare Academy each have their **own dashboard, menus, entries, approvals, alerts and reports**. Nothing is combined.
- Switch with the coloured buttons in the top bar (on phones, the coloured box under it). The last workspace you used opens next time. An amber number on a button means approvals are waiting in that business.
- The colour strip, the sidebar card and the dashboard banner always show which business's books are open.
- Owners also get **All three — side by side** in the menu: each business in its own column, never added together.
- **Menu tabs per business:** Tata and DearCare Services show care tabs, DearCare Academy shows academy tabs. To fine-tune, open **Menu tabs for …** at the bottom of the menu (or Organisation → Entities → Menu tabs), tick what that business uses and save. Dashboard, Alerts, Approvals and Organisation always stay.
- Money between businesses still goes through **Contra / inter-entity**, and each side keeps its own entry.

## 7b. Test users

Organisation → **Test users** (owner) creates one login for every role in each business, all with the password **11223344**: admin, manager, accounts, reception, care coordinator, field coordinator and a nurse for Tata and DearCare Services, and admin, manager, accounts, reception, faculty and a student for the Academy. Each test nurse gets a test client and a short test duty (never billed), so the field app can be tried. Everything is named "TEST ·". **Remove all test users** deletes them when testing is done; anyone who made an entry in the books is switched off instead of deleted, and those entries are listed to be voided.

## 7a. Languages, dark mode, phones

- Use the language button in the top bar (and on the sign-in page) to switch between **English, മലയാളം and தமிழ்**. The choice is saved per user, so a nurse can use Tamil while the office uses English. It covers the dashboard, the field app, the student portal and the faculty pages.
- The moon/sun button switches between **light and dark mode**.
- On phones, lists turn into cards and a bottom bar gives quick access to Home, Duties, Live, Alerts and Menu.

## 8. Owner tools

| Where | What it does |
|---|---|
| **Duty → Plan / scheme** | A plan repeats every cycle (e.g. monthly) **until an admin stops it**. Each morning the system bills every finished cycle: the client invoice is issued and the nurse salary is drafted for approval. Per-day plans wait until that cycle's attendance is marked (the office gets an alert). Choose **Fixed amount per cycle** for packages. On the duty page: **Stop after this cycle**, **Stop today** (a reason is required) or **Resume**. |
| **Approvals** (badge in the top bar and bottom bar) | Every receipt, payment, salary, field claim and certificate waiting for you, as cards. One tap approves; reject asks for a reason. Works on a phone. |
| **Install app** (user menu) | Adds PSGlobalHub to the phone or computer home screen, with shortcuts to Approvals, Attendance, Find a nurse and the field app. |
| **Care → Find a nurse** (also on clients, enquiries and duties as *Find replacement*) | Ranks available nurses by distance, service, care skills, preferred gender and language, reviews and grade, with the reasons shown. **Assign** opens a pre-filled duty. Add client and nurse map locations for distance matching. |
| **Reports → Profit by duty** | Earnings, nurse pay and margin per duty, client, nurse, branch or service; flags duties that lose money, have thin margins, unpaid or unmarked days, or overdue invoices. |
| **Care → Staff documents** (and a card on every staff page) | Police clearance, ID, certificates, medical fitness and more with expiry dates. Alerts 30 and 7 days before expiry; a list of working staff missing required documents. |
| **Reports → Risk & fraud checks** | 10 checks: far-away check-ins, attendance never confirmed by GPS, two duties on one day, salary days above attendance, repeated UTR/cheque numbers, same-day duplicates, approved entries changed later, cash shortages, cash not counted for 3+ days, self-approved entries. |
| **Organisation → Backups** (owner) | The whole database is saved every night at 02:45 IST (newest 30 kept, private). **Back up now** and **Download** any time. Restore steps are on the page. |
| **Reports → Tally / GST export** | Tally Prime XML vouchers, a day-book CSV and a GST sales register per entity and period. Set each entity's GST rate and SAC code under Organisation → Entities. |
| **Academy → Fees due** | Overdue and upcoming instalments with a **WhatsApp reminder** button (English + Malayalam message). Batches get **Certificates for passed students** and **Print all certificates**. Completed students get **Join Tata / DearCare Services as staff** — one click creates the staff record and copies the certificate into their documents. |

## 9. Daily jobs, live tracking, mobile API, security

- **Cron (IST):**
  - 07:30 plan billing & renewals, reminders, document expiry alerts
  - 08:00 owner summary
  - 10:30 missed check-ins
  - 02:15 clean-up
  - 02:45 database backup
- **Live tracking:** field staff use `/field` (GPS check-in, 300 m geofence, SOS). For background tracking, a Flutter app can use the JSON API under `/api/v1`: `login`, `me`, `location` (up to 500 points per call), `check-in`, `check-out`, `visits`, `sos`.
- **Import:** Organisation → Import accepts V1 JSON or CSV. Run Preview first. Importing the same file again updates by phone number.
- **Security:**
  - PBKDF2 passwords and login lockout
  - HttpOnly sessions and CSRF checks
  - private R2 files opened through signed 60-minute links
  - per-entity and per-branch isolation
  - owner-only audit log
  - maker-checker on money
- **Backups:** nightly SQL backups in R2 (Organisation → Backups) plus D1 Time Travel (30 days). Download a backup now and then and keep it off Cloudflare.

## Importing active staff and clients from Excel

Organisation → Data import → **Download Excel template** (`public/templates/psglobalhub-import-template.xlsx`).

- Sheets: **Staff** and **Clients**. Required columns (red headings): Name, Mobile number (10 digits), ID proof type, ID number – last 4 digits.
- Row 2 is an EXAMPLE row and is never imported. Rows missing a required field, or repeating a mobile number from an earlier row, are listed with their Excel row number and skipped.
- A person whose mobile number already exists in the chosen branch is updated, not duplicated. Empty cells never erase existing details.
- Upload the .xlsx as it is, press Preview, then Import. After import, upload each person's ID card scan on their record.

## Search

- **Every list** (clients, staff, duties, enquiries, invoices, salaries, students, admissions, faculty, visits, calls…) has a search box. Every word typed must match (any order, any case). Phone numbers can be typed with spaces, dashes or +91; part of a number (e.g. last 5 digits) works too. Duties can be found by client, patient or nurse name and by their mobile numbers.
- **Global search**: the box in the sidebar (press `/` anywhere) or the search icon on mobile opens `/search`, which shows matching clients, staff, duties, enquiries, students and faculty of the current business only, and only the sections the user's role can open.
- **Other pages** with long lists (attendance board, payroll, test users, approvals, nurse matching…) get a type-to-filter box automatically. Press Esc to clear.

## Start fresh for one business + Tata duty sheet

- **Organisation → Businesses → (business) → Start fresh…** (owner only). Step 1: *Back up now* (full database copy under Organisation → Backups). Step 2, within 30 minutes: type the business code (e.g. `TATA`) and delete. Removes every record of that business — clients, staff, duties, attendance, invoices, Daybook, salaries, advances, enquiries, students, logins (never the owner) and their uploaded files. Kept: the business, branches, shifts, account names, settings and the other businesses. Numbering restarts at 000001.
- **Tata duty intake sheet** (`Duty Entry` sheet, one row per duty with client and staff on the same line): upload it on Data import as it is. Clients are matched by *Old Client Registration No.*, staff by *Old Staff Registration No.* (same phone + same name under another number = same person). Each row becomes a duty (staff start → 28-day cycle, ₹ per cycle billing, staff pay ÷ cycle days per day), plus the staff advance. Client cycle dates, locality, office check and notes go into the duty notes. Excel dates read month-first are turned back; phones with a leading 0 or +91 are cleaned; odd ones are kept and listed as ⚠ warnings. Re-importing the same sheet updates instead of duplicating.

## Attendance: present by default, Stop and Emergency exit

- Every running duty is marked **present** for each day from its start (at most 45 days back) up to today: nightly before plans run, when the attendance board or a duty page opens, when a duty is created or loaded, and before payroll. These marks show "auto". The office only marks exceptions (A / ½ / L); an office mark is never overwritten.
- **Duty page → End this duty** (or *End…* on the attendance board): **Stop duty** (last day + reason) or **Emergency exit** (last day + what happened, critical alert, optional jump to a replacement duty from the next day). The duty is completed on the last day, the plan stops, and automatic marks after that day are removed.

## Daybook report (.md)

Upload the owner-review report (with a "Full saved Daybook register" table) on Data import. Final entries of the chosen business become approved Daybook entries (vouchers, account by Office cash / SIB / IOB / Federal, client or staff linked by old number, or by name when unique). Drafts, personal / unassigned and other businesses' rows are skipped and listed; rows *held as possible duplicates* come in as **drafts** for approval. Salary advances also become advances (recovered from salary) — an advance already loaded from the duty sheet for the same staff and amount is linked, not doubled; someone not on file gets a basic staff record. Re-importing changes nothing.

## Leave ranges, active staff, complete details, office check, phone app

- **Absent / leave for several days**: duty page (one duty) or staff page (all their running duties) → from, to, mark as Leave / Absent / Half day / Present (undo), reason. Up to 60 days ahead; planned leave is never overwritten by the automatic "present". *Leave…* links on the attendance board.
- **Active / inactive staff**: staff page → *Make inactive* (refused while a duty is running) / *Make active*. Inactive or on-leave staff are not offered in the duty form and a duty for them is refused.
- **Complete details** (Care → Complete details, dashboard to-do, the bar on each client/staff page): clients being served and active staff with empty details, worst first; each card shows only the missing fields. Scans/photos are uploaded on the full form.
- **Office check + approval**: Finance → *Office check* (also for reception) — step 1, someone other than the maker ticks each entry against the cash/bank proof; step 2 is the existing approval. Both done = green double tick in the Day book (filter *Office check*). Imported Daybook reports keep their "Cross approval" name as the office check.
- **Phone app**: `/app` is the phone home (big tiles, who is absent today, duties ending soon); the installed app and the bottom bar open it. **Android app**: Organisation → *Android app* (owner) explains the one-time signing key, and GitHub Actions → *Build Android app* produces the `.apk` (phones) and `.aab` (Play Store). See `android/README.md`.

## Split payments and error log

- **Split payment** (e.g. ₹15,000 cash + ₹10,000 UPI): new Day book entry → "Split payment (optional)" section; invoice receipts, fee receipts and salary payments → **Split (e.g. cash + UPI)** button (up to 5 parts; a salary's parts must add up to the net pay). Each part is its own entry in its own account (so cash and bank balances stay right), linked as one split; approving, rejecting or voiding one part does the same to all parts. A salary is marked paid — and advances recovered — once.
- **Errors**: an unexpected error now shows a reference number (the owner also sees the message) and is listed under Organisation → **Errors** with the page and details. If one section of a record page fails, the rest of the page still opens.

## Keeping database reads low (Cloudflare D1 free plan: 5M rows read per day)
- Every response has a `Server-Timing: rows;dur=N` header with the rows read. Queries reading over 5,000 rows are logged with a warning.
- Indexes for the busy lists and reports are in `migrations/0013_read_indexes.sql`.
- Account balances and the monthly chart are cached in `app_settings` (`cache:*`). The cache is cleared whenever money changes (`bumpLedger`) and expires after 15 minutes anyway.
- Counts on list pages stop at 1,000 (shown as "1,000+"). Alert lists only look back 60–180 days.
- Present-by-default runs once a day for each business when pages open. The night job and the duty-sheet import always run it, and a single duty is filled when it is saved.
- Android build: `android.yml` no longer uses `setup-android`. It writes `sdk.dir` from the SDK already on the runner.

## Staff app (Dec 2026)
- **Nurse sign-up** (`/join`, linked from the sign-in page): name, mobile (login), ID proof type + last 4 digits + scan, address, skills, password. The person can sign in at once but only sees "waiting for approval". Managers/owner approve or reject in **Staff approvals**. Pending sign-ups can't be given duties or made active.
- **Open duties** (`/open-duties`): the office posts a duty without a nurse. Approved nurses of that business see it in the app (area, patient needs, shift, dates, their pay — never the client name, phone or client rate) and apply. "Give duty" in Staff approvals creates the duty with the normal duty checks; other applicants are told.
- **Daily work (internal staff)**: staff with Staff type = Internal staff (login role `staff`) enter in/out time, ticked duties from the business's duty list, details, client and an optional document, with GPS. Present only after a manager approves; a day with no approved entry is absent (every day counts). `/work-logs` shows the register, edits the duty list, and makes draft monthly salaries: monthly salary ÷ days in month × approved days.
- **Care forms**: the Tata *Care assessment* and *Patient care card V2* keep their design and English + Malayalam labels (`src/views/careforms.ts`). Patients are records of their own (`patients`, code = client code + `-P1`, `-P2`…). Visits (supervisor / nurse / doctor) and assessments save every answer, the staff location and distance from the client's home; far-away submissions are flagged and alerted. The office reviews them in **Care reports**; the client page shows patients, latest vitals and reports.
- **Location**: recorded only when staff check in/out, submit a report, a work entry or a bill. Live sharing stays as an optional switch in the app.
- **Staff bills**: staff pick services from the office price list; travel = free up to N km from the branch office (straight line), then ₹X per started km (default 5 km / ₹40, per business in `/staff-bills/settings`, with the UPI ID). "Send on WhatsApp" opens WhatsApp on the staff phone with the bill and a public link `/b/<token>` (UPI pay button). Staff mark it paid (cash / UPI + reference or screenshot); the office checks the money arrived and records it — a draft Day book receipt linked to the bill. Rejecting that receipt sends the bill back for verification.
- Branch office locations (Branches & zones → Latitude/Longitude) are needed for the travel charge.

## No duplicate duties (Dec 2026)
- A running duty is refused (Duties form, open-duty approval, Excel duty-sheet import) when its dates overlap another running duty and:
  - it is the same nurse at the same home (any shifts) — a duplicate; or
  - it is the same nurse at another home on an overlapping shift (24 h = day + night; hourly never clashes); or
  - the client already has a nurse on that shift and the new duty has no **Second carer / position** written.
- The same person is also matched by mobile number across two staff records, and the same client by phone across two client records.
- Replacing a nurse ("Replace staff" / replacement for) is not a clash: the old duty is closed.
- The import skips clashing rows with a ⚠ warning in the preview; nothing half-loads.
- **Duty review** (`/duty-review`, Care operations) lists clashing running duties already in the system, grouped: same duty twice, one nurse in two places, two carers on one shift. Per duty: *End here* (last day + reason), *Cancel as duplicate* (only when no invoices/salaries; removes its automatic attendance), or *Keep — save position*. Nothing is deleted; decisions are in the audit log. The dashboard warns while any group remains.
- Side menu redesigned: light, icon section headers (open state remembered), business chip, user at the bottom, shrink-to-icons button (desktop).
- **Sharing client invoices:** each invoice page has *WhatsApp* (to the client's number, with amount, balance and link), *Share…* (the phone's share list: SMS, Gmail, Telegram…) and *Copy link*. The link `/i/<token>` shows the invoice with the balance, a UPI pay button (business UPI ID from Staff bills settings) and Print / Save PDF. Staff bills have the same Share… / Copy link under "Other ways to share".
- Staff app: nurses see a reminder when today's visit report is missing; internal staff can fill a new day with **Same as my last entry**.
- **Service invoices** (`/invoices/service/new`, Finance menu and client page): rows from the per-business service list (`/invoices/services`, 36 medical services, rates start at ₹0), rate and qty typed on the invoice, discount, optional "remember rates". Editable until a payment is recorded. Stored as `invoices.kind = 'service'` with `items_json`.
- **Branded documents** (`src/views/docs.ts`): receipt in the DearCare receipt-book design (navy band, white logo, coloured RECEIPT No., Acct./Paid/Due, mode ticks, signatures, Academy course row) and invoice with logo. Logos: `public/brand/logo-dcs-white.webp`, `logo-dca-white.webp` (cut from the printed receipt books), `ent-tata.webp`.
- **Receipts are shareable at once** (`/r/<token>`): the customer copy says Received; the office copy says Pending verification until approved; a rejected receipt's link shows cancelled. Split payments print as one receipt.
- Entity addresses/phones/website (migration 0018) are printed on documents; phone is free text ("0495 2351412, 9142 113 114").

## Testing environment (staging)
Push to a `staging` branch to deploy a separate test copy (`psglobalhub-staging`) with its own database and files — production data is never touched. Set its secret once: `npx wrangler secret put SESSION_SECRET --config wrangler.staging.toml`. When the change is right, merge `staging` into `main`. Before every production migration the deploy log prints a D1 Time Travel restore point (`npx wrangler d1 time-travel restore carehub --bookmark=…`).
