"""Smoke test for the Cloudflare build: every screen, as every role, over HTTP."""
import re, sys, requests

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8787"
H = {"Origin": BASE}
fails = 0
count = 0

def session(login, pw):
    s = requests.Session()
    r = s.post(BASE + "/login", data={"login": login, "password": pw}, headers=H, allow_redirects=False)
    assert r.status_code == 302, f"login failed for {login}: {r.status_code} {r.text[:200]}"
    return s

def hit(s, url, expect=(200,), who=""):
    global fails, count
    count += 1
    r = s.get(BASE + url, allow_redirects=False)
    ok = r.status_code in expect
    if r.status_code == 500 or not ok:
        fails += 1
        print(f"FAIL [{who}] GET {url} -> {r.status_code} {r.text[:300]!r}")
    return r

SLUGS = ["enquiries","clients","staff","duties","invoices","reviews","calls","visitors","handovers","field-visits","accounts","transactions","salaries","advances",
         "courses","batches","students","admissions","faculty","certificates","placements","entities","branches","users","shifts",
         "site-videos","site-testimonials","site-faqs","site-partners","site-gallery","site-posts","site-subscribers"]
MODULE = {"enquiries":"care","clients":"care","staff":"care","duties":"care","invoices":"finance","reviews":"care","calls":"reception","visitors":"reception","handovers":"reception",
          "field-visits":"field","accounts":"finance","transactions":"finance","salaries":"payroll","advances":"payroll","courses":"academy","batches":"academy","students":"academy",
          "admissions":"academy","faculty":"academy","certificates":"academy","placements":"academy","entities":"entities","branches":"entities","users":"users","shifts":"entities",
          **{k:"website" for k in ["site-videos","site-testimonials","site-faqs","site-partners","site-gallery","site-posts","site-subscribers"]}}
ROLEMODS = {
  "owner": None,
  "branch_manager": {"dashboard","live","care","reception","field","finance","finance.approve","payroll","reports","academy","users"},
  "finance": {"dashboard","finance","finance.approve","payroll","reports"},
  "reception": {"dashboard","care","reception","finance.entry"},
}
NOCREATE = {"salaries", "site-subscribers"}
PAGES = ["/", "/punch", "/attendance-points", "/attendance-report", "/alerts", "/live", "/live/positions", "/attendance-board", "/finance/approvals", "/finance/transfer", "/payroll", "/reports/profit-loss", "/reports/branches", "/academy/documents", "/audit", "/import", "/password", "/website", "/website/settings", "/website/upload", "/match", "/reports/profit", "/risk", "/staff-documents", "/staff-documents?tab=missing", "/backups", "/exports", "/academy/fees", "/recruitment", "/recruitment?stage=approved", "/feedback", "/feedback?tab=low", "/feedback?tab=staff", "/feedback?tab=answered", "/performance", "/messages", "/messages?status=sent", "/clients/1/statement", "/performance/assess/1", "/recruitment/1", "/reconcile", "/finance/controls", "/reports/commission", "/management", "/agreements", "/m/duties?view=hold", "/m/duties?view=history", "/staff/1/biodata", "/expenses", "/expenses?p=month&staff=1", "/expenses/reclassify", "/details-sent", "/details-sent?tab=all", "/details-link/clients/1", "/details-link/staff/1", "/get-app", "/settings/commission", "/home-checks", "/home-checks?tab=open", "/home-checks?tab=new", "/home-checks?tab=done", "/home-checks?tab=staff", "/m/duties/new", "/settings/roles", "/settings/roles?role=finance", "/issues", "/issues?status=fixed&kind=error", "/settings/test-users", "/m/transactions?group=salary&direction=out&from=2026-01-01&to=2026-12-31"]

def run(role, login, pw):
    s = session(login, pw)
    mods = ROLEMODS[role]
    for p in PAGES:
        hit(s, p, (200,) if role == "owner" else (200, 302, 403), role)
    for slug in SLUGS:
        allowed = mods is None or MODULE[slug] in mods or (slug == 'transactions' and 'finance.entry' in mods) or (slug == 'invoices' and 'care' in mods)  # care staff view/share invoices
        if not allowed:
            hit(s, f"/m/{slug}", (403,), role)
            continue
        r = hit(s, f"/m/{slug}", (200,), role)
        hit(s, f"/m/{slug}?export=csv", (200,), role)
        if slug not in NOCREATE and slug != "advances" or mods is None:
            hit(s, f"/m/{slug}/new", (200, 403, 404), role)
        ids = re.findall(rf'href="/m/{slug}/(\d+)"', r.text)
        if ids:
            hit(s, f"/m/{slug}/{ids[0]}", (200,), role)
            hit(s, f"/m/{slug}/{ids[0]}/edit", (200, 403, 404), role)

if __name__ == "__main__":
    run("owner", "owner@demo.test", "OwnerPass@123")
    for role, login in [("branch_manager", "manager@demo.test"), ("finance", "finance@demo.test"), ("reception", "reception@demo.test")]:
        run(role, login, "Demo@1234")
    # field roles: field app works, office screens blocked
    for login in ["field@demo.test", "9000000104"]:
        s = session(login, "Demo@1234")
        hit(s, "/field", (200,), login)
        for p in ["/me/work", "/me/pay", "/me/reviews", "/me/agreement"]: hit(s, p, (200, 422), login)
        hit(s, "/recruitment", (403,), login)
        hit(s, "/m/clients", (403,), login)
        hit(s, "/", (302,), login)
    print(f"\n{count} requests, {fails} failures")
