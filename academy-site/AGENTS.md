# AGENTS.md — rules for AI coding agents editing the academy website

This is the public **DearCare Academy website**. It is a Cloudflare Worker using Hono with server-rendered `hono/jsx`, and Tailwind CSS. There is no React and no client framework; `public/assets/site.js` is the only browser script. Every push to `main` deploys to production. **Work on a branch and open a pull request.**

## Content comes from the dashboard, not from code
Courses, videos, news, gallery, testimonials, FAQs, partners and all text and contact settings are rows in the shared D1 database, edited in the PSGlobalHub dashboard. **Never hard-code content** that the office should be able to change. If a page needs a new editable field:
1. Add the column or settings key in the dashboard (repo root of **psglobalhub**; this folder is `academy-site/`). Write a migration in `migrations/`, and add the field to its CMS form (`src/crud/resources/website.tsx`, or `GROUPS` in `src/routes/website.tsx` for settings).
2. Then read it here. Settings are available as `c.get('s')[key]`.

**This website never runs migrations or changes the schema.** Its deploy is `.github/workflows/deploy-site.yml` at the repo root; run npm commands inside `academy-site/`.

## Rules
- Use only `?` placeholders in SQL (the `Db` helper in `src/db.ts`).
- Show only published rows (`published = 1`, `show_on_website = 1`).
- Use `media(key)` for every image or video URL. Uploaded files are served from `/media/` (only keys under `site/`); paths starting with `/` are static files in `public/`.
- Website forms must keep the honeypot (`<Honeypot />`), call `guard()` and use `nextCode()` for record numbers. New records must set `source = 'website'` and raise `officeAlert()`.
- Never make student documents public. Store them with `storePrivate()` outside `site/`.
- Do not use external CDNs or trackers. Put new browser libraries in `public/assets/`.
- Keep pages accessible: alt text, labels on inputs, visible focus, and respect for `prefers-reduced-motion` (already in `styles.css`).

## Before you finish
```
npm ci
npm run typecheck
npm run build:css
```
