"""Owner tools: plans that renew, approvals inbox, nurse matching, profit, documents, risk, backups, exports, academy, app install.
Needs both workers running on one --persist-to folder, the dashboard started with --test-scheduled, and demo data loaded.
Usage: DEV_STATE=../devstate python3 tests/owner_tools_test.py"""
import gzip, io, os, re, subprocess, sys, tempfile, xml.etree.ElementTree as ET
sys.path.insert(0, os.path.dirname(__file__))
import requests
from flows_lib import BASE, H, q, one, val, ok, login, post, loc_id, today, summary  # noqa: E402

T = today()
owner = login("owner@demo.test", "OwnerPass@123")
mgr = login("manager@demo.test"); fin = login("finance@demo.test")
KKD = 1
import time
def cron():
    r = requests.get(BASE + "/__scheduled?cron=0+2+*+*+*")
    time.sleep(2.5)  # the job finishes in the background (waitUntil)
    return r
d = lambda n: val("SELECT date(?, ?)", T, f"{n} days")

print("\n1. Care plans repeat every cycle")
cl = val("SELECT id FROM clients WHERE entity_id=1 AND status='active' ORDER BY id LIMIT 1")
mk = lambda n, ph: loc_id(post(mgr, "/m/staff", {"branch_id": KKD, "name": n, "phone": ph, "employment": "temporary", "status": "available", "verification": "verified", "daily_rate": "800", "gender": "female"}))
st = mk("Plan Test Nurse", "9000008801")
r = post(mgr, "/m/duties", {"position": "Test carer 1", "branch_id": KKD, "client_id": cl, "staff_member_id": st, "shift": "day_12h", "start_date": d(-60), "cycle_days": "28",
                            "client_rate": "1200", "staff_rate": "800", "status": "active", "plan_name": "Monthly day care", "auto_renew": "1", "billing_mode": "per_day"})
duty = loc_id(r); ok(duty > 0, "plan created (starts 60 days ago, 28-day cycles)")
post(mgr, f"/duties/{duty}/fill-present", {"date": d(-60)}); post(mgr, f"/duties/{duty}/fill-present", {"date": d(-30)})
ok(cron().status_code == 200, "daily job ran")
inv = q("SELECT * FROM invoices WHERE assignment_id=? ORDER BY period_start", duty)
sal = q("SELECT * FROM salaries WHERE assignment_id=? ORDER BY period_start", duty)
ok(len(inv) == 2 and len(sal) == 2, f"2 finished cycles billed automatically ({len(inv)} invoices, {len(sal)} salaries)")
ok(inv and inv[0]["amount"] == 28 * 1200 and sal[0]["status"] == "draft", "invoice = 28 days × ₹1,200; salary waits as draft")
ok(val("SELECT renewed_cycles FROM assignments WHERE id=?", duty) == 2, "plan remembers 2 cycles done")
cron()
ok(val("SELECT COUNT(*) FROM invoices WHERE assignment_id=?", duty) == 2, "running again creates nothing twice")
ok(val("SELECT COUNT(*) FROM alerts WHERE type='plan_cycle' AND url=?", f"/m/duties/{duty}") == 2, "office alerted for each billed cycle")
page = mgr.get(BASE + f"/m/duties/{duty}").text
ok("Monthly day care" in page and "repeats monthly" in page.lower(), "duty page shows the plan repeating")

# fixed plan with an end date that has passed → pushed forward
st2 = mk("Fixed Plan Nurse", "9000008802")
r = post(mgr, "/m/duties", {"position": "Test carer 2", "branch_id": KKD, "client_id": cl, "staff_member_id": st2, "shift": "24h", "start_date": d(-35), "end_date": d(-8), "cycle_days": "28",
                            "staff_rate": "700", "status": "active", "plan_name": "Fixed 24h package", "auto_renew": "1", "billing_mode": "fixed", "plan_amount": "30000"})
fx = loc_id(r); ok(fx > 0, "fixed-amount plan created (end date already passed)")
ok(val("SELECT client_rate FROM assignments WHERE id=?", fx) == round(30000 / 28, 2), "per-day value worked out from the plan amount")
cron()
ok(val("SELECT end_date FROM assignments WHERE id=?", fx) == d(20), f"end date pushed forward one cycle to {d(20)}")
ok(val("SELECT amount FROM invoices WHERE assignment_id=?", fx) == 30000, "fixed plan billed ₹30,000 regardless of attendance")
ok(val("SELECT status FROM assignments WHERE id=?", fx) == "active", "plan still active")
ok(val("SELECT gross FROM salaries WHERE assignment_id=?", fx) == 28 * 700, "present by default: salary drafted for 28 days × ₹700")

# per-day plan with nothing marked: every day counts as present by default, so the cycle is billed
st3 = mk("Unmarked Plan Nurse", "9000008803")
r = post(mgr, "/m/duties", {"position": "Test carer 3", "branch_id": KKD, "client_id": cl, "staff_member_id": st3, "shift": "day_12h", "start_date": d(-35), "cycle_days": "28",
                            "client_rate": "1000", "staff_rate": "700", "status": "active", "auto_renew": "1"})
um = loc_id(r); cron()
ok(val("SELECT amount FROM invoices WHERE assignment_id=?", um) == 28 * 1000 and val("SELECT COUNT(*) FROM alerts WHERE type='plan_unmarked' AND url=?", f"/m/duties/{um}") == 0, "present by default: cycle billed 28 days × ₹1,000, no 'unmarked' alert")
post(mgr, f"/duties/{um}/fill-present", {"date": d(-35)}); cron()
ok(val("SELECT amount FROM invoices WHERE assignment_id=?", um) == 28 * 1000 and val("SELECT renewed_cycles FROM assignments WHERE id=?", um) == 1, "billed the morning after attendance is marked")

# stop after this cycle
post(mgr, f"/duties/{duty}/plan", {"action": "stop_cycle_end", "reason": "Family moving"})
row = one("SELECT * FROM assignments WHERE id=?", duty)
ok(row["auto_renew"] == 0 and row["end_date"] == d(23) and row["stop_reason"] == "Family moving", f"stop after cycle → ends {row['end_date']}")
r = post(mgr, f"/duties/{duty}/plan", {"action": "stop_now"})
ok(val("SELECT end_date FROM assignments WHERE id=?", duty) == row["end_date"], "stopping needs a reason")
post(mgr, f"/duties/{duty}/plan", {"action": "resume"})
ok(val("SELECT auto_renew FROM assignments WHERE id=?", duty) == 1 and val("SELECT end_date FROM assignments WHERE id=?", duty) is None, "resume → repeats again")
# a stopped plan whose end date has passed closes itself and bills the short last cycle
import sqlite3
from flows_lib import DBF
con = sqlite3.connect(DBF); con.execute("UPDATE assignments SET auto_renew=0, end_date=? WHERE id=?", (d(-2), fx)); con.commit(); con.close()
cron()
ok(val("SELECT status FROM assignments WHERE id=?", fx) == "completed", "stopped plan closed on its end date")
ok(val("SELECT COUNT(*) FROM invoices WHERE assignment_id=?", fx) == 2, "short last cycle billed (pro-rated)")
ok(val("SELECT status FROM staff_members WHERE id=?", st2) == "available", "nurse freed for a new duty")

print("\n2. Approvals inbox (one tap)")
r = owner.get(BASE + "/finance/approvals")
ok(r.status_code == 200 and "ap-card" in r.text, "inbox renders as cards")
ok(re.search(r'data-pending[^>]*>\s*\d+', r.text) is not None, "approvals badge shows a count")
draft = val("SELECT id FROM salaries WHERE assignment_id=? AND status='draft' ORDER BY id LIMIT 1", duty)
j = owner.post(BASE + f"/salaries/{draft}/approve", headers={**H, "x-quick": "1"}).json()
ok(j["ok"] and val("SELECT status FROM salaries WHERE id=?", draft) == "approved", "one-tap approve answers JSON: " + j["message"])
j = owner.post(BASE + f"/salaries/{draft}/approve", headers={**H, "x-quick": "1"}).json()
ok(not j["ok"] and j["message"], "second tap explains why: " + j["message"])
tx = val("SELECT id FROM transactions WHERE status='draft' AND created_by=(SELECT id FROM users WHERE email='finance@demo.test') LIMIT 1")
if tx:
    j = fin.post(BASE + f"/transactions/{tx}/approve", headers={**H, "x-quick": "1"}).json()
    ok(not j["ok"], "maker cannot approve own entry from the inbox")
r = fin.get(BASE + "/finance/approvals"); ok(r.status_code == 200, "finance user opens the inbox")

print("\n3. Find a nurse")
con = sqlite3.connect(DBF)
con.execute("UPDATE clients SET lat=11.2588, lng=75.7804, pref_gender='female', pref_language='Malayalam', condition='Ryles tube feeding, bed sore care' WHERE id=?", (cl,))
con.execute("UPDATE staff_members SET home_lat=11.26, home_lng=75.79, gender='female', languages='Malayalam, Tamil', skills='Ryles tube, bed sore dressing', verification='verified' WHERE id=?", (st2,))
con.commit(); con.close()
r = mgr.get(BASE + f"/match?client_id={cl}")
ok(r.status_code == 200, "match page for a client")
first = re.search(r'href="/m/staff/(\d+)"[^>]*>★', r.text)
ok(first and int(first.group(1)) == st2, "closest matching nurse ranked first")
ok("km away" in r.text and "speaks" in r.text and "skills:" in r.text, "reasons shown (distance, language, skills)")
ok(f"/m/duties/new?client_id={cl}&amp;staff_member_id=" in r.text or f"/m/duties/new?client_id={cl}&staff_member_id=" in r.text, "assign button pre-fills the duty")
r = mgr.get(BASE + f"/match?duty_id={duty}"); ok(r.status_code == 200 and "Replacement for" in r.text and "replaces_id" in r.text, "replacement finder from a duty")
enq = val("SELECT id FROM enquiries WHERE interest='care_service' LIMIT 1")
if enq: ok(mgr.get(BASE + f"/match?enquiry_id={enq}").status_code == 200, "match from an enquiry")
r = mgr.get(BASE + f"/match?client_id={cl}&pref_gender=male&busy=1"); ok(r.status_code == 200 and "family prefers a male nurse" in r.text, "search can be adjusted")

print("\n4. Profit by duty")
for by in ["duty", "client", "staff", "branch", "service"]:
    r = owner.get(BASE + f"/reports/profit?from={d(-60)}&to={T}&by={by}")
    ok(r.status_code == 200 and "Margin" in r.text, f"profit {by} view")
r = owner.get(BASE + f"/reports/profit?from={d(-60)}&to={T}")
ok("Monthly day care" in r.text or "₹" in r.text, "duty rows shown")

print("\n5. Staff documents & expiry")
files = {"file": ("police.pdf", b"%PDF-1.4 test", "application/pdf")}
post(mgr, f"/staff/{st}/documents", {"doc_type": "police_clearance", "reference": "PCC-123", "issued_on": val("SELECT date(?, '-12 months', '+10 days')", T)}, files=files)
doc = one("SELECT * FROM staff_documents WHERE staff_member_id=? AND doc_type='police_clearance'", st)
ok(doc and doc["expires_on"] == val("SELECT date(?, '+9 days')", T), f"expiry worked out from 12-month validity ({doc and doc['expires_on']})")
post(mgr, f"/staff/{st}/documents", {"doc_type": "aadhaar", "reference": "1234 5678 9012"})
ok(not val("SELECT id FROM staff_documents WHERE staff_member_id=? AND doc_type='aadhaar'", st), "Aadhaar numbers refused")
cron()
ok(val("SELECT COUNT(*) FROM alerts WHERE type='doc_expiry' AND url=?", f"/m/staff/{st}") >= 1, "expiry alert raised")
r = mgr.get(BASE + "/staff-documents"); ok(r.status_code == 200 and "PCC-123" in r.text, "expiry list shows it")
r = mgr.get(BASE + "/staff-documents?tab=missing"); ok(r.status_code == 200, "missing documents tab")
r = mgr.get(BASE + f"/m/staff/{st}"); ok("Documents &amp; expiry" in r.text or "Documents & expiry" in r.text, "documents card on the staff page")

print("\n6. Risk & fraud checks")
r = owner.get(BASE + f"/risk?from={d(-60)}&to={T}")
ok(r.status_code == 200 and r.text.count('class="card group"') == 10, "10 checks run")
r = mgr.get(BASE + "/risk"); ok(r.status_code == 200, "manager sees checks for their branches")

print("\n7. Backups")
r = post(owner, "/backups/run"); ok(r.status_code == 302, "manual backup")
r = owner.get(BASE + "/backups"); key = re.search(r'/backups/download\?key=([^"]+)"', r.text)
ok(key is not None, "backup listed")
raw = owner.get(BASE + "/backups/download?key=" + key.group(1)).content
sql = gzip.decompress(raw).decode()
ok('INSERT INTO "clients"' in sql and 'INSERT INTO "users"' in sql and 'INSERT INTO "sessions"' not in sql, f"gzipped SQL with all tables ({len(raw)//1024} KB), no sessions")
ok(mgr.get(BASE + "/backups").status_code == 403 and owner.get(BASE + "/backups/download?key=imports/x").status_code == 404, "owner only; only backup files")
# restore into a fresh local database and compare
tmp = tempfile.mkdtemp()
root = os.path.join(os.path.dirname(__file__), "..")
env = {**os.environ, "WRANGLER_SEND_METRICS": "false"}
subprocess.run(["npx", "wrangler", "d1", "migrations", "apply", "DB", "--local", "--persist-to", tmp], cwd=root, env=env, capture_output=True)
open(os.path.join(tmp, "b.sql"), "w").write(sql)
res = subprocess.run(["npx", "wrangler", "d1", "execute", "DB", "--local", "--persist-to", tmp, "--file", os.path.join(tmp, "b.sql")], cwd=root, env=env, capture_output=True, text=True)
import glob
rdb = glob.glob(tmp + "/v3/d1/miniflare-D1DatabaseObject/*.sqlite")
if rdb:
    rc = sqlite3.connect(rdb[0])
    same = all(rc.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0] == val(f"SELECT COUNT(*) FROM {t}") for t in ["clients", "staff_members", "assignments", "transactions", "invoices", "salaries", "users"])
    ok(same, "restored copy has the same records")
else:
    ok(False, "restore ran: " + res.stderr[-300:])

print("\n8. Tally / GST export")
r = fin.get(BASE + "/exports"); ok(r.status_code == 200, "export page")
x = fin.get(BASE + f"/exports/download?entity_id=1&from={d(-90)}&to={T}&kind=tally")
root_el = ET.fromstring(x.content)
v = root_el.findall(".//VOUCHER")
bal = all(abs(sum(float(a.text) for a in vv.findall(".//AMOUNT"))) < 0.001 for vv in v)
ok(x.status_code == 200 and len(v) > 0 and bal, f"Tally XML: {len(v)} balanced vouchers")
c = fin.get(BASE + f"/exports/download?entity_id=1&from={d(-90)}&to={T}&kind=daybook")
ok(c.status_code == 200 and c.text.lstrip("﻿").startswith("Date,Voucher"), "day book CSV")
con = sqlite3.connect(DBF); con.execute("UPDATE entities SET gst_rate=18, sac_code='999319' WHERE id=1"); con.commit(); con.close()
g = fin.get(BASE + f"/exports/download?entity_id=1&from={d(-90)}&to={T}&kind=gst")
lines = g.text.lstrip("﻿").splitlines()
ok(g.status_code == 200 and "18%" in g.text and lines[-1].startswith("TOTAL"), "GST register with 18% split into CGST/SGST")
tot = lines[-1].split(","); ok(abs(float(tot[5]) + float(tot[7]) + float(tot[8]) - float(tot[9])) < 0.05, "taxable + CGST + SGST = total")

print("\n9. Academy")
ws = lambda sess, e: sess.post(BASE + "/scope", data={"entity_id": str(e), "branch_id": ""}, headers=H, allow_redirects=False)
ws(owner, 3)
r = owner.get(BASE + "/academy/fees?show=all"); ok(r.status_code == 200, "fees due page")
ins = val("SELECT i.id FROM fee_installments i WHERE i.status IN ('due','partly_paid') AND i.source='direct' LIMIT 1")
if ins:
    r = post(owner, f"/fees/{ins}/remind")
    ok(r.status_code == 302 and r.headers["location"].startswith("https://wa.me/91"), "WhatsApp reminder opens with the message")
    ok(val("SELECT last_reminded_at FROM fee_installments WHERE id=?", ins) is not None, "reminder time recorded")
batch = val("SELECT id FROM batches ORDER BY id LIMIT 1")
r = post(owner, f"/academy/batch/{batch}/certificates"); ok(r.status_code == 302, "certificates for passed students (eligible get drafts, others listed)")
r = owner.get(BASE + f"/academy/batch/{batch}/certificates/print"); ok(r.status_code == 200, "print all certificates")
stu = one("SELECT * FROM students WHERE status IN ('completed','admitted') AND id NOT IN (SELECT student_id FROM placements) LIMIT 1")
if stu:
    r = post(owner, f"/students/{stu['id']}/make-staff/1")
    sid = val("SELECT id FROM staff_members WHERE student_id=? AND entity_id=1", stu["id"])
    ok(sid and r.headers["location"] == f"/workspace/1?to=/m/staff/{sid}", "student becomes Tata staff in one click (opens in the Tata workspace)")
    r2 = owner.get(BASE + r.headers["location"], allow_redirects=True)
    ok(r2.status_code == 200 and "Tata Home Nursing" in r2.text and stu["name"] in r2.text, "the new staff record opens in Tata's books")
    ws(owner, 3)
    ok(val("SELECT status FROM students WHERE id=?", stu["id"]) == "placed" and val("SELECT staff_member_id FROM placements WHERE student_id=?", stu["id"]) == sid, "placement recorded and linked")
    post(owner, f"/students/{stu['id']}/make-staff/1")
    ok(val("SELECT COUNT(*) FROM staff_members WHERE student_id=? AND entity_id=1", stu["id"]) == 1, "clicking twice does not duplicate the staff record")

ws(owner, 1)

print("\n10. Separate businesses: menus and speed")
nav = lambda html: html.split('<nav class="flex-1')[1].split("</nav>")[0]
ws(owner, 1); t1 = owner.get(BASE + "/")
ok('href="/match"' in nav(t1.text) and 'href="/m/students"' not in nav(t1.text), "Tata menu: care tabs, no academy tabs")
ws(owner, 3); t3 = owner.get(BASE + "/")
ok('href="/m/students"' in nav(t3.text) and 'href="/m/enquiries"' in nav(t3.text) and 'href="/m/duties"' not in nav(t3.text) and 'href="/live"' not in nav(t3.text), "Academy menu: academy tabs and enquiries, no duties or live map")
ws(owner, 2)
post(owner, "/entities/2/menu", {"on": ["enquiries", "clients", "staff", "duties", "attendance", "daybook", "accounts", "payroll", "salaries", "pl"]})
t2 = owner.get(BASE + "/")
ok('href="/m/duties"' in nav(t2.text) and 'href="/match"' not in nav(t2.text) and 'href="/m/invoices"' not in nav(t2.text) and 'href="/risk"' not in nav(t2.text), "owner switches DearCare Services tabs off: they disappear")
ok('href="/finance/approvals"' in nav(t2.text) and 'href="/m/users"' in nav(t2.text), "Approvals and Organisation always stay")
ok("Find a nurse" not in t2.text.split("<main")[1], "dashboard shortcut for a switched-off tab is hidden too")
ok('href="/match"' in nav(owner.get(BASE + "/workspace/1?to=/").text), "Tata keeps its own tabs (settings are per business)")
post(owner, "/entities/2/menu", {"reset": "1"})
ok(val("SELECT menu FROM entities WHERE id=2") is None, "reset to standard tabs")
for e in (1, 2, 3):
    ws(owner, e); r = owner.get(BASE + "/")
    nq = int(re.search(r'queries";dur=(\d+)', r.headers.get("Server-Timing", "")).group(1))
    ok(nq <= 30, f"workspace {e} dashboard needs only {nq} database queries (free plan limit is 50)")
ws(owner, 1)

print("\n11. Installable app")
ok(requests.get(BASE + "/sw.js").status_code == 200 and "serviceWorker" in owner.get(BASE + "/").text, "service worker registered")
m = requests.get(BASE + "/manifest.webmanifest").json(); ok(len(m.get("shortcuts", [])) == 4 and m["display"] == "standalone", "manifest with home-screen shortcuts")
ok(requests.get(BASE + "/offline.html").status_code == 200, "offline page")

summary()
