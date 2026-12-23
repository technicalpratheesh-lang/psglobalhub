"""20 Dec round: service-day client cycles, days left, collection reminders, commission per service, documents without
zero rows, feedback link, 28-day months, business logos for staff, form drafts, Tata staff & customer master import.
Fictitious data only. Usage: DEV_STATE=../devstate python3 tests/round20_test.py"""
import io, os, re, sys, sqlite3, time
sys.path.insert(0, os.path.dirname(__file__))
from flows_lib import BASE, H, DBF, one, val, ok, login, post, loc_id, today, summary  # noqa: E402
import requests
from datetime import date, timedelta

T = today()
d = lambda n: (date.fromisoformat(T) + timedelta(days=n)).isoformat()
mgr, fin = login("manager@demo.test"), login("finance@demo.test")
own = login("owner@demo.test", "OwnerPass@123")
def sql(s, *p):
    con = sqlite3.connect(DBF); con.execute(s, p); con.commit(); con.close()
def cron():
    requests.get(BASE + "/__scheduled?cron=0+2+*+*+*"); time.sleep(3)
MB = "(SELECT branch_id FROM users WHERE email='manager@demo.test')"


def fresh_duty(k, start, extra=None):
    cl = one(f"SELECT * FROM clients WHERE entity_id=1 AND branch_id={MB} ORDER BY id LIMIT 1 OFFSET ?", k)
    st = one(f"SELECT * FROM staff_members WHERE entity_id=1 AND branch_id={MB} AND approval='approved' AND staff_type='nurse' ORDER BY id LIMIT 1 OFFSET ?", k)
    sql("UPDATE assignments SET status='completed', end_date=? WHERE (client_id=? OR staff_member_id=?) AND status IN ('active','hold')", d(-120), cl["id"], st["id"])
    sql("UPDATE staff_members SET status='available' WHERE id=?", st["id"])
    data = {"client_id": cl["id"], "staff_member_id": st["id"], "shift": "24h", "start_date": start, "cycle_days": "28", "client_rate": "1000", "staff_rate": "700",
            "billing_mode": "per_day", "status": "active", "auto_renew": "1", "branch_id": cl["branch_id"], "service_type": "home_nursing"}
    data.update(extra or {})
    r = post(mgr, "/m/duties", data)
    du = one("SELECT * FROM assignments WHERE client_id=? AND staff_member_id=? ORDER BY id DESC LIMIT 1", cl["id"], st["id"])
    mgr.get(BASE + f"/m/duties/{du['id']}")  # present by default
    return du, st, cl


print("1. Client cycle = 28 days of service; leave days extend it")
du, st, cl = fresh_duty(0, d(-35))
ok(du["client_cycle_basis"] == "service", "new duties count service days")
sql("UPDATE attendances SET status='leave' WHERE assignment_id=? AND date IN (?,?,?)", du["id"], d(-30), d(-29), d(-28))
page = mgr.get(BASE + f"/m/duties/{du['id']}").text
ok("Client cycle — days of service" in page and "leave day(s)" in page, "duty page shows the service-day cycle and leave days")
cron()
inv = one("SELECT * FROM invoices WHERE assignment_id=? AND status != 'cancelled' ORDER BY period_start LIMIT 1", du["id"])
ok(inv and inv["period_start"] == d(-35) and inv["period_end"] == d(-35 + 30), f"invoice covers 28 service days: ends 3 days later (got {inv and inv['period_end']})")
ok(inv and inv["days"] == 28 and abs(inv["amount"] - 28000) < 1, "28 days × ₹1,000 billed — the family's 3 days not billed, not lost")
ok(inv and "3 leave day(s) not counted" in (inv["notes"] or ""), "invoice note explains the extension")
sal = one("SELECT * FROM salaries WHERE assignment_id=? ORDER BY period_start LIMIT 1", du["id"])
ok(sal and sal["period_end"] == d(-35 + 27) and sal["units"] == 25, "staff salary stays on calendar days (25 days worked)")
lst = mgr.get(BASE + "/m/duties?view=active").text
ok("days left" in lst and "service" in lst, "duties list shows service days left")
pg = mgr.get(BASE + f"/m/duties/{du['id']}").text
ok("service days left" in pg and "invoice on" in pg, "duty page: days left and invoice date")

print("2. Calendar duties keep the old rule")
du2, _, _ = fresh_duty(1, d(-35), {"client_cycle_basis": "calendar"})
sql("UPDATE attendances SET status='leave' WHERE assignment_id=? AND date IN (?,?)", du2["id"], d(-30), d(-29))
cron()
inv2 = one("SELECT * FROM invoices WHERE assignment_id=? AND status != 'cancelled' ORDER BY period_start LIMIT 1", du2["id"])
ok(inv2 and inv2["period_end"] == d(-35 + 27) and inv2["days"] == 26, "calendar duty billed after 28 calendar days (26 days)")

print("3. Payment-collection reminder to the staff 5 / 2 days before the bill")
du3, st3, cl3 = fresh_duty(2, d(-23))
cron()
a = one("SELECT * FROM alerts WHERE type='collect_reminder' AND dedupe_key LIKE ? ORDER BY id DESC LIMIT 1", f"collect-{du3['id']}-%")
ok(a is not None and "5" in a["dedupe_key"][-2:], "reminder 5 days before the invoice")
ok(val("SELECT COUNT(*) FROM messages WHERE kind='collect_reminder' AND ref_id=?", du3["id"]) == 1, "WhatsApp message queued for the staff member")
cron()
ok(val("SELECT COUNT(*) FROM messages WHERE kind='collect_reminder' AND ref_id=?", du3["id"]) == 1, "not repeated the same day")

print("4. Commission per service")
r = post(own, "/settings/commission", {"c_home_nursing": "10", "i_home_nursing": "2"})
ok(one("SELECT * FROM service_commissions WHERE entity_id=1 AND service_type='home_nursing'")["company_pct"] == 10, "commission saved")
ok("Commission per service" in own.get(BASE + "/settings/commission", headers=H).text, "settings page")
du4, _, _ = fresh_duty(3, d(-30), {"staff_rate": "", "incentive_pct": ""})
ok(du4["staff_rate"] == 900 and du4["incentive_pct"] == 2, "staff pay = ₹1,000 − 10% = ₹900; incentive 2% filled")
cron()
s4 = one("SELECT * FROM salaries WHERE assignment_id=? ORDER BY period_start LIMIT 1", du4["id"])
ok(s4 and abs(s4["incentive"] - s4["units"] * 1000 * 0.02) < 1 and abs(s4["net"] - (s4["gross"] + s4["incentive"] - s4["advance_deduction"])) < 1, "incentive added to the salary")
ok("company" in mgr.get(BASE + f"/m/duties/{du4['id']}").text, "duty page shows the per-day commission")

print("5. Invoice / receipt: duty period, no zero lines")
doc = fin.get(BASE + f"/invoices/{inv['id']}/print", headers=H).text
ok("Period of work" in doc and "1 month" in doc, "invoice shows the duty period (28 days = 1 month)")
ok("Already paid" not in doc and "Balance due" not in doc and "Received</td>" not in doc, "no ₹0 paid / balance lines")

print("6. Feedback link")
post(mgr, "/feedback/run")
fr = one("SELECT * FROM feedback_requests WHERE status='pending' ORDER BY id DESC LIMIT 1")
if fr:
    pg = requests.get(BASE + f"/f/{fr['token']}").text
    ok("1 = very poor, 5 = excellent" in pg and "தமிழ்" in pg and re.search(r"Care in \w+ \d{4}", pg), "stars explained, languages, month in words")
    r = requests.post(BASE + f"/f/{fr['token']}", data={"care_score": "4", "complaint": "fictitious note"}, headers={"Origin": BASE})
    ok(r.status_code == 422 and 'value="4" checked' in r.text.replace("checked=\"\"", "checked") or 'checked' in r.text and "fictitious note" in r.text, "missing stars: answers kept")
    data = {k: "5" for k in ["care_score", "punctuality_score", "behaviour_score", "hygiene_score", "communication_score"]}
    r1 = requests.post(BASE + f"/f/{fr['token']}", data=data, headers={"Origin": BASE}); r2 = requests.post(BASE + f"/f/{fr['token']}", data=data, headers={"Origin": BASE})
    ok("Thank you" in r1.text and "Thank you" in r2.text and val("SELECT COUNT(*) FROM client_reviews WHERE id IN (SELECT review_id FROM feedback_requests WHERE id=?)", fr["id"]) == 1, "double tap saves one review")
else:
    ok(False, "no feedback request to test")

print("7. 28-day months, staff logos, drafts")
ok(re.search(r"1 month \+ \d+ days", mgr.get(BASE + "/m/duties?view=active").text) is not None, "duty lengths shown as months of 28 days")
su = one("SELECT u.* FROM users u WHERE u.email='field@demo.test'")
fp = login("field@demo.test").get(BASE + "/field").text
ok("mark-tata.webp" in fp and 'data-logo="/brand/mark-tata.webp"' in fp, "staff screens carry the Tata logo (also for the loader)")
ok("logo-mark.webp" in mgr.get(BASE + "/").text, "office keeps the PSGlobalHub logo")
ux = requests.get(BASE + "/vendor/ux.js").text
ok("draft:" in ux and "psgSent" in ux and "PSG_T" in mgr.get(BASE + "/m/clients/new").text, "form drafts are kept on the device")

print("8. Tata staff & customer master workbook (fictitious)")
import openpyxl
wb = openpyxl.Workbook(); ws = wb.active; ws.title = "Migration Guide"; ws.append(["Tata Home Nursing: Staff and Customer Migration"])
s = wb.create_sheet("Staff Nurses")
s.append(["Nurse ID", "First Name", "Last Name", "Email", "Phone Number", "Gender", "Date of Birth", "Age", "Address", "City", "Taluk", "State", "PIN Code", "Languages", "Experience (Years)", "Service Type", "Shift Pattern", "Category", "Status", "Marital Status", "Religion", "Mother Tongue", "NOC Status", "Created Date", "Health Status", "Disability", "Source of Information", "Reference Name", "Reference Phone", "Reference Relation", "Recommendation Details", "Family References", "Legacy nurse reg no (salary source)", "Recorded name (salary source)", "Legacy registration match"])
ex = one("SELECT * FROM staff_members WHERE entity_id=1 AND staff_type='nurse' ORDER BY id LIMIT 1")
sql("UPDATE staff_members SET legacy_id='7701', languages=NULL WHERE id=?", ex["id"])
s.append(["901", ex["name"].split()[0], "7701", "", "9000077001", "Female", "1980-02-03", "", "Test House", "Testcity", "Testtaluk", "Kerala", "670001", "Malayalam, Tamil", "5", "Home Nurse", "24 Hour", "Permanent", "assigned", "Married", "XYZ-religion", "Malayalam", "", "6/23/2025", "XYZ-health", "XYZ-disab", "", "", "", "", "", "", "TH20990001", "", "Exact nurse ID match"])
s.append(["902", "Fictina Newnurse 7702", ".", "", "9000077002", "Female", "1985-05-06", "", "New House", "Newcity", "", "Tamilnadu", "", "Tamil", "2", "HM", "24 Hour", "Temporary", "unassigned", "", "", "", "", "3/31/2026", "", "", "", "", "", "", "", "", "", "", ""])
s.append(["903", "Fictina Newnurse", "7702", "", "9000077002", "Female", "", "", "", "", "", "", "", "", "", "HM", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""])
c = wb.create_sheet("Customers")
c.append(["Client Type", "Status", "Created Date", "Notes", "Requestor Name", "Requestor Phone", "Requestor Email", "Patient Name", "Patient Age", "Patient Gender", "Requestor Address", "Requestor District", "Requestor City", "Requestor Pincode", "Service Required", "Start Date", "Care Duration", "Relation"])
c.append(["individual", "approved", "2026-10-09", "", "Fictus Payer", "9000077101", "fictus@example.test", "Fictus Patient", "81", "female", "Lane 1", "Kozhikode", "Kozhikode", "673001", "elderly_care", "2026-10-09", "", "son"])
v = wb.create_sheet("V1 Customers")
v.append(["Client Code", "Patient Code", "Payer Name", "Payer Phone", "Payer Relationship", "Patient Name", "Service Type", "Primary Condition", "Mobility", "Assessment Status", "Service Location", "Client Status", "Created At"])
v.append(["CL-FICT1", "PT-FICT1", "Fictus P", "9000077101", "Son", "Fictus Patient", "Housemaid cum Home Nursing", "Not assessed", "Bedridden", "Assessment Pending", "Testplace", "Active", "2026-10-08 10:00:00"])
wb.create_sheet("Dec Office Duties").append(["Client", "Staff", "Old staff reg.", "Old client reg."])
buf = io.BytesIO(); wb.save(buf)
def run(mode):
    r = own.post(BASE + "/import", data={"branch_id": "1", "mode": mode}, files={"file": ("fict.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}, headers=H, allow_redirects=False)
    job = re.search(r"job=([a-f0-9-]+)", r.headers.get("location", "")).group(1); off = 0; out = {"created": 0, "updated": 0, "errors": []}
    while True:
        j = own.post(BASE + "/import/chunk", data={"job": job, "offset": off, "mode": mode, "size": 200}, headers=H).json()
        out["created"] += j["created"]; out["updated"] += j["updated"]; out["errors"] += j["errors"]; off = j["next"]
        if off >= j["total"]: return out, j
p, j = run("preview")
ok(j["label"] == "Tata staff & customer master", "workbook recognised")
a1, _ = run("import")
e = one("SELECT * FROM staff_members WHERE id=?", ex["id"])
ok(e["languages"] == "Malayalam, Tamil" and e["name"] == ex["name"], "existing nurse matched by old register no.; empty details filled, name kept")
n = one("SELECT * FROM staff_members WHERE phone='9000077002'")
ok(n and n["legacy_id"] == "7702" and n["name"] == "Fictina Newnurse" and n["service_type"] == "home_maid" and n["state"] == "Tamil Nadu", "new nurse: old no. from the name, service mapped")
ok(val("SELECT COUNT(*) FROM staff_members WHERE phone='9000077002'") == 1, "row repeated in the file not added twice")
ok(val("SELECT COUNT(*) FROM staff_members WHERE notes LIKE '%XYZ%' OR skills LIKE '%XYZ%' OR address LIKE '%XYZ%'") == 0, "religion / health / disability not stored")
cc = one("SELECT * FROM clients WHERE phone='9000077101'")
ok(cc and cc["patient_name"] == "Fictus Patient" and cc["patient_age"] == 81 and val("SELECT COUNT(*) FROM clients WHERE phone='9000077101'") == 1, "customer + V1 customer with the same mobile = one client")
ok(cc and '"bedridden"' in (cc["care_json"] or ""), "V1 mobility kept as a care answer")
a2, _ = run("import")
ok(a2["created"] == 0, "importing again adds nothing")
ok(any("Review sheets" in x or "Staff Nurses:" in x for x in a1["errors"]), "report has per-sheet totals")

summary()
