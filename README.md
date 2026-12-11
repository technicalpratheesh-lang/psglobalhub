# CareHub ERP — Cloudflare edition

One system for **Tata Home Nursing**, **DearCare Services** and **DearCare Academy**, with multiple branches and one owner who sees and controls everything.

It runs on Cloudflare:

- **Workers** runs the app. It is server-rendered TypeScript built with Hono.
- **D1** is the database (SQLite).
- **R2** stores uploaded files.
- **Cron Triggers** run the daily jobs.

Pushing to GitHub deploys it automatically.

---

## 1. One-time setup (about 15 minutes)

You need Node 20+, a Cloudflare account and a GitHub account.

```bash
npm install
npx wrangler login

# Database
npx wrangler d1 create carehub
#   -> copy the "database_id" it prints into wrangler.toml (replace 00000000-...)

# File storage
npx wrangler r2 bucket create carehub-files

# Secret used to sign sessions and file links (any long random string, keep it safe)
npx wrangler secret put SESSION_SECRET

# Create the tables and first deploy
npm run db:migrate:remote
npm run deploy
```

Then open `https://carehub.<your-subdomain>.workers.dev/setup` and create the **owner** account. This works only while there are no users. After that, `/setup` redirects to the login page.

### Plan

Use **Workers Paid ($5/month)**. The free plan allows only about 50 database queries per request and 10 ms of CPU. Dashboards, payroll and imports need more than that. Paid allows 1,000 queries and 30 s of CPU, and covers D1 and R2 easily at this size.

### Custom domain

Go to Cloudflare dashboard → Workers & Pages → carehub → Settings → Domains & Routes → Add, then enter something like `erp.tatahomenursing.in`. The domain's DNS must be on Cloudflare.

---

## 2. Edit from GitHub / ChatGPT (auto-deploy)

1. Create a **private** GitHub repo and push this folder to it:
   ```bash
   git init && git add . && git commit -m "CareHub ERP"
   git branch -M main
   git remote add origin https://github.com/<you>/carehub.git
   git push -u origin main
   ```
2. In the repo, go to Settings → Secrets and variables → Actions and add:
   - `CLOUDFLARE_API_TOKEN`: create it at dash.cloudflare.com → My Profile → API Tokens, using the **"Edit Cloudflare Workers"** template, and add **D1: Edit** permission.
   - `CLOUDFLARE_ACCOUNT_ID`: shown on the Workers overview page.
3. Every push to `main` now runs `.github/workflows/deploy.yml`. It typechecks, builds the CSS, applies any new database migrations and deploys.

ChatGPT (Codex, or ChatGPT connected to GitHub) can edit the repo directly. **`AGENTS.md`** tells it how the code is organised and the rules to follow. Ask it to work on a branch and open a pull request, then merge when you are happy. A failed typecheck stops the deploy, so a broken edit never goes live.

---

## 3. Run it on your computer

```bash
cp .dev.vars.example .dev.vars        # then set SESSION_SECRET, ALLOW_DEMO=true
npm run db:migrate:local
npm run dev                            # http://127.0.0.1:8787
```

Open `/setup` to create an owner. Then go to **Organisation → Load demo data**. This adds fictitious nurses, clients, duties, six months of accounts and an Academy batch. The demo users are `manager@demo.test`, `finance@demo.test`, `reception@demo.test` and `field@demo.test`, all with password `Demo@1234`.

### Tests

With `npm run dev` running:

```bash
pip install requests
python3 tests/smoke.py   # opens every screen as every role (338 requests)
python3 tests/flows.py   # 88 end-to-end business checks (duties, payroll, maker-checker, GPS, academy, isolation, API)
```

To include the import check, set `STAFF_JSON=path/to/nurse-review.json` before running `tests/flows.py`.

To test the daily jobs, start dev with `npx wrangler dev --test-scheduled`, then:
`curl "http://127.0.0.1:8787/__scheduled?cron=0+2+*+*+*"`.

---

## 4. Bringing in the data from the current ChatGPT site

Go to **Organisation → Import**. Upload the staff or client JSON exported from the old site (`nurse-review-*.json`, `client-master-*.json`), or a CSV.

1. Run it as **Preview** first. Preview changes nothing and shows what would be created, updated or skipped.
2. Then run **Import**.

Matching uses phone numbers, so importing the same file again updates records instead of duplicating them. Large files are processed in chunks of 200 rows.

---

## 5. Daily jobs (Cron Triggers, IST)

| Time | Job |
|---|---|
| 07:30 | Reminders: follow-ups due, salaries due in 7/3 days, duties ending, fee instalments overdue, certificates ready |
| 08:00 | Yesterday's summary alert for the owner |
| 10:30 | Missed check-ins: nurses on duty who have not checked in |
| 02:15 | Clean-up: GPS points older than 90 days, expired sessions |

---

## 6. Live tracking and the mobile API

Nurses and field staff open `/field` on their phones and add it to the home screen. That gives them check-in and check-out with a GPS geofence (300 m by default), visit logging with a photo, and an SOS button. While the page is open it sends the phone's position every 30 s. The owner sees everyone on **Live tracking**.

**Limitation:** a browser cannot send location while the phone screen is locked. For tracking all day in the background, build a small Flutter app that uses the JSON API:

| Endpoint | Purpose |
|---|---|
| `POST /api/v1/login` `{login, password}` | Returns `{token}`. Field roles only |
| `GET /api/v1/me` | Profile and today's duty |
| `POST /api/v1/location` `{lat,lng,accuracy,battery}` or `{points:[…]}` | Up to 500 points per call, for offline catch-up |
| `POST /api/v1/check-in`, `/check-out`, `/visits`, `/visits/:id/end`, `/sos` | Same actions as the web field page |

Send `Authorization: Bearer <token>` with every call after login.

---

## 7. Security notes

- Passwords are stored as PBKDF2-SHA256 hashes. After 6 wrong attempts, login is locked for 5 minutes.
- Sessions use an HttpOnly cookie. Forms are protected against CSRF.
- Uploaded files (Aadhaar, certificates, evidence photos) are **private** in R2. They open only through signed links that expire after 60 minutes.
- Each user sees only their own entity and branches. The owner sees everything and can filter with the switcher at the top.
- Every create, edit, approval and deletion is recorded in the owner-only **Audit log**.
- Money entries need a second person to approve them (maker-checker). Approved entries are locked; you void them, you don't edit them.
- Keep `ALLOW_DEMO="false"` in production.
- **Backups:** D1 Time Travel can restore any point in the last 30 days (`npx wrangler d1 time-travel restore carehub --timestamp=…`). For extra safety, run `npx wrangler d1 export carehub --remote --output=backup.sql` weekly.
