# DearCare Academy — website (Cloudflare Workers)

The public website for DearCare Academy: a modern, animated site with these pages:

- home, courses and each course's page
- videos & gallery, news, about, contact
- course enquiry, hospital staffing enquiry, online registration
- certificate verification

**All content is edited in the PSGlobalHub dashboard** (sidebar → *Academy website*). This Worker reads and writes the same Cloudflare D1 database and R2 bucket as the dashboard, so:
- courses, videos, news, gallery, testimonials, FAQs, partner logos, contact details, logo and SEO text come straight from the dashboard;
- enquiries, registrations (with photo and documents) and newsletter signups appear in the dashboard immediately, with an alert to the office;
- certificates issued in the dashboard can be verified here at `/verify/<code>`.

This folder is `academy-site/` inside the **psglobalhub** repo (moved from the old `dearcare-academy` repo in Dec 2026). The database schema belongs to the dashboard at the repo root (`migrations/`); the website never runs migrations.

## Deploy

Push to `main`. `.github/workflows/deploy-site.yml` (at the repo root) deploys the website Worker `dearcare-academy` whenever something under `academy-site/` changes; it uses the repo's `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets, like the dashboard. A change that needs a new column: put the migration and the website change in the same push — the dashboard deploy applies the migration.

By hand, from your computer:
```powershell
cd E:\psglobalhub\academy-site
npm install
npm run deploy          # builds CSS and deploys
```

## Connect the domain dearcareacademy.in (registered at Hostinger)
A Worker can only use a domain whose DNS is on Cloudflare, so the domain stays registered (and renewed) at Hostinger and only its nameservers move to Cloudflare.
1. Cloudflare → **Add a domain** → `dearcareacademy.in` → Free plan. Cloudflare copies the current DNS records. Check that the **MX** and **TXT** (SPF/DKIM) records of the email are in the list, or email stops working.
2. Hostinger → Domains → dearcareacademy.in → **DNS / Nameservers** → *Change nameservers* → the two Cloudflare nameservers Cloudflare shows. Wait until Cloudflare says the domain is **Active** (minutes to a few hours).
3. Cloudflare → Workers & Pages → **dearcare-academy** → Settings → Domains & Routes → **Add custom domain**: `dearcareacademy.in`, then again `www.dearcareacademy.in`. If Cloudflare says a DNS record already exists for the name (the old Hostinger site's A / CNAME record), delete that record in Cloudflare DNS and add the custom domain again.
4. Set `SITE_URL = "https://dearcareacademy.in"` in `academy-site/wrangler.toml` **and** in the dashboard's `wrangler.toml` (repo root), then push. From then on `www.dearcareacademy.in` and the workers.dev address redirect to `https://dearcareacademy.in`, the sitemap uses the domain, and certificate QR codes point to it.
5. Google Search Console: add `dearcareacademy.in` and submit `https://dearcareacademy.in/sitemap.xml`.

Old links such as `/agda.html`, `/anbc.html`, `/dhca.html`, `/enquiry.html`, `/register.html` and `/corporate-enquiry.html` redirect to the new pages, so Google results and printed links keep working.

## Local development
Run it next to the dashboard so both share one local database:
```
cd academy-site
npx wrangler dev --port 8788 --persist-to ../../devstate
```
See the dashboard README → *Local testing*. The end-to-end website tests are `tests/site_flows.py` at the repo root, because they drive both.

## How it is built
- `src/index.tsx`: routes, forms, `/media/*` (public R2 files under `site/` only, with range requests for video), sitemap, robots, redirects
- `src/pages.tsx`: page templates
- `src/views.tsx`: layout, header, footer, icons
- `src/lib.ts`: data loading, form spam guard, numbering
- `src/styles.css` + `tailwind.config.js`: design system and animations
- `public/assets/site.js`: small vanilla JavaScript for scroll reveal, counters, menu and video/photo lightbox

There is no CDN and no tracking. The font (Plus Jakarta Sans) is self-hosted.

Forms have a honeypot, a minimum fill time, at most 6 submissions per connection per hour, and a cross-site check. Uploaded student documents are private and visible only in the dashboard.
