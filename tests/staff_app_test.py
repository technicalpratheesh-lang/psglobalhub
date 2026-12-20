"""Nurse sign-up + approval, open duties, internal staff daily work + monthly salary, care forms (assessment + patient
care card) with patient IDs, GPS checks, staff bills (distance charge, WhatsApp, payment verification).
Fictitious data only. Usage: DEV_STATE=../devstate python3 tests/staff_app_test.py"""
import base64, json, os, re, sys, urllib.parse, sqlite3
sys.path.insert(0, os.path.dirname(__file__))
from flows_lib import BASE, H, q, one, val, ok, login, post, loc_id, today, summary, DBF  # noqa: E402
import requests

T = today()
d = lambda n: val("SELECT date(?, ?)", T, f"{n} days")
owner = login("owner@demo.test", "OwnerPass@123")
mgr, fin = login("manager@demo.test"), login("finance@demo.test")
KKD = 1
GPS = {"lat": "11.2588", "lng": "75.7804", "accuracy": "12"}

def flash(r):
    v = r.cookies.get("ch_flash") or ""
    try: return json.loads(base64.urlsafe_b64decode(v + "=" * (-len(v) % 4)).decode())
    except Exception: return {}

def png():
    return ("id.png", base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), "image/png")

# a client with a known location 3 km from the branch office
post(owner, "/m/branches/1", {**{k: v for k, v in one("SELECT * FROM branches WHERE id=1").items() if k in ("entity_id", "code", "name", "zone", "district", "state", "address", "phone")}, "lat": "11.2500", "lng": "75.7700", "active": "1"})
ok(abs((val("SELECT lat FROM branches WHERE id=1") or 0) - 11.25) < 1e-6, "branch office location saved")
cl = loc_id(post(mgr, "/m/clients", {"branch_id": KKD, "name": "Test Family Menon", "phone": "9000079001", "kind": "family", "status": "active", "patient_name": "Sample Patient A", "patient_age": "78", "patient_gender": "female", "lat": "11.2770", "lng": "75.7700", "location": "Sample Nagar"}))
ok(cl > 0, "client created")
p1 = one("SELECT * FROM patients WHERE client_id=?", cl)
ok(p1 and p1["patient_code"] == val("SELECT client_code FROM clients WHERE id=?", cl) + "-P1" and p1["name"] == "Sample Patient A", "patient record made with code = client code + -P1")
post(mgr, f"/m/clients/{cl}", {**{k: v for k, v in one("SELECT * FROM clients WHERE id=?", cl).items() if v is not None and k not in ("id", "created_at", "updated_at", "client_code")}, "patient_name": "Sample Patient A2"})
ok(val("SELECT name FROM patients WHERE id=?", p1["id"]) == "Sample Patient A2", "editing the client keeps patient P1 in step")

print("1. Nurse sign-up and approval")
pub = requests.Session()
ok(pub.get(BASE + "/join").status_code == 200 and "Register" in pub.get(BASE + "/login").text, "public sign-up page, linked from the sign-in page")
form = {"entity_id": "1", "branch_id": "1", "name": "Signup Nurse One", "phone": "9000079101", "gender": "female", "designation": "GNM Nurse", "experience_years": "4",
        "languages": "Malayalam", "address": "Test address", "home_area": "Feroke", "id_proof_type": "aadhaar", "id_proof_last4": "123456781234", "password": "NursePass1", "confirm": "NursePass1", "consent": "1",
        "q_qualification": "GNM", "q_experience": "1–3 years", "q_live_in": "Yes", "q_tasks": "Yes", "q_start": "Immediately", "q_travel": "Yes"}
r = pub.post(BASE + "/join", data={**form, "password": "short", "confirm": "short"}, files={"id_file": png()}, headers=H, allow_redirects=False)
ok(r.status_code == 422 and not val("SELECT id FROM users WHERE phone='9000079101'"), "weak password refused")
r = pub.post(BASE + "/join", data={**form, "name": "", "phone": ""}, headers=H, allow_redirects=False)
ok(r.status_code == 422, "name and mobile are required (ID proof is optional since Dec 2026)")
r = pub.post(BASE + "/join", data=form, files={"id_file": png()}, headers=H, allow_redirects=False)
ok(r.status_code == 302 and r.headers["location"] == "/field", "sign-up accepted and signed in")
st1 = one("SELECT * FROM staff_members WHERE phone='9000079101'")
ok(st1 and st1["approval"] == "pending" and st1["status"] == "inactive" and st1["id_proof_last4"] == "1234", "staff record pending, inactive, only last 4 digits kept")
ok(val("SELECT COUNT(*) FROM staff_documents WHERE staff_member_id=?", st1["id"]) == 1, "ID document stored for the office")
r = pub.post(BASE + "/join", data={**form, "name": "Dup"}, files={"id_file": png()}, headers=H, allow_redirects=False)
ok(r.status_code == 422 and "already" in r.text, "same mobile cannot register twice")
home = pub.get(BASE + "/field").text
ok("Waiting for approval" in home and "Open duties" not in home, "pending nurse sees only 'waiting for approval'")
ok(pub.get(BASE + "/jobs", allow_redirects=False).status_code == 302, "pending nurse cannot open duties list")
r = post(mgr, "/m/duties", {"branch_id": KKD, "client_id": cl, "staff_member_id": st1["id"], "shift": "day_12h", "start_date": T, "cycle_days": "28", "client_rate": "1000", "staff_rate": "700", "status": "active", "auto_renew": "1", "billing_mode": "per_day"})
ok(not val("SELECT id FROM assignments WHERE staff_member_id=?", st1["id"]), "a pending sign-up cannot be given a duty")
ok("Signup Nurse One" in mgr.get(BASE + "/staff-approvals").text, "manager sees the sign-up in Staff approvals")
ok(post(fin, f"/staff-approvals/signup/{st1['id']}/approve").status_code == 403, "finance cannot approve sign-ups")
post(mgr, f"/staff-approvals/signup/{st1['id']}/approve")
st1 = one("SELECT * FROM staff_members WHERE id=?", st1["id"])
ok(st1["approval"] == "approved" and st1["status"] == "available" and st1["approved_by"], "approved → available")
ok("approved" in val("SELECT title FROM alerts WHERE user_id=? ORDER BY id DESC LIMIT 1", st1["user_id"]), "nurse is told")
form2 = {**form, "name": "Signup Nurse Two", "phone": "9000079102"}
pub2 = requests.Session()
pub2.post(BASE + "/join", data=form2, files={"id_file": png()}, headers=H)
st2 = one("SELECT * FROM staff_members WHERE phone='9000079102'")
post(mgr, f"/staff-approvals/signup/{st2['id']}/reject", {"note": "Documents unclear"})
ok(val("SELECT approval FROM staff_members WHERE id=?", st2["id"]) == "rejected" and val("SELECT is_active FROM users WHERE id=?", st2["user_id"]) == 0, "rejected sign-up: login switched off")
ok(requests.post(BASE + "/login", data={"login": "9000079102", "password": "NursePass1"}, headers=H, allow_redirects=False).status_code == 422, "rejected nurse cannot sign in")

print("2. Open duties")
r = post(mgr, "/open-duties", {"client_id": cl, "shift": "24h", "start_date": d(1), "client_rate": "1500", "staff_rate": "1000", "cycle_days": "28", "requirements": "Ryles tube feeding"})
od = int(re.search(r"/open-duties/(\d+)", r.headers["location"]).group(1))
ok(val("SELECT status FROM open_duties WHERE id=?", od) == "open" and val("SELECT patient_id FROM open_duties WHERE id=?", od) == p1["id"], "open duty posted with the patient")
# second approved nurse (made by the office)
n2 = loc_id(post(mgr, "/m/staff", {"branch_id": KKD, "name": "Office Nurse Three", "phone": "9000079103", "employment": "temporary", "status": "available", "verification": "verified", "staff_type": "nurse", "gender": "female"}))
r = post(mgr, f"/people/staff/{n2}/login")
pw3 = re.search(r"Temporary password: (\S+)", flash(r).get("ok", "")).group(1)
nurse3 = login("9000079103", pw3)
jobs = pub.get(BASE + "/jobs").text
ok("Ryles tube feeding" in jobs and "₹1,000" in jobs and "Test Family Menon" not in jobs and "1,500" not in jobs, "nurse sees area, needs and own pay — not the client name or client rate")
post(pub, f"/jobs/{od}/apply", {"note": "Near my home"}); post(nurse3, f"/jobs/{od}/apply")
ok(val("SELECT COUNT(*) FROM duty_applications WHERE open_duty_id=? AND status='applied'", od) == 2, "two nurses applied")
post(pub, f"/jobs/{od}/apply")
ok(val("SELECT COUNT(*) FROM duty_applications WHERE open_duty_id=?", od) == 2, "cannot apply twice")
a1 = val("SELECT id FROM duty_applications WHERE open_duty_id=? AND staff_member_id=?", od, st1["id"])
r = post(mgr, f"/staff-approvals/application/{a1}/approve")
duty = val("SELECT assignment_id FROM open_duties WHERE id=?", od)
ok(duty and val("SELECT staff_member_id FROM assignments WHERE id=?", duty) == st1["id"] and val("SELECT status FROM open_duties WHERE id=?", od) == "filled", "approving creates the duty and fills the posting")
ok(val("SELECT status FROM duty_applications WHERE open_duty_id=? AND staff_member_id=?", od, n2) == "rejected", "other applicant rejected and told")
ok(val("SELECT staff_rate FROM assignments WHERE id=?", duty) == 1000 and val("SELECT status FROM staff_members WHERE id=?", st1["id"]) == "on_duty", "duty uses the posted pay; nurse on duty")

print("3. Care assessment and patient care card")
# duty starts tomorrow; give nurse a current duty view by moving start to today
post(mgr, f"/m/duties/{duty}", {**{k: v for k, v in one("SELECT * FROM assignments WHERE id=?", duty).items() if v is not None and k not in ("id", "created_at", "updated_at", "duty_code")}, "start_date": T})
home = pub.get(BASE + "/field").text
ok("Patient care card" in home and "Care assessment" in home and "Make a bill" in home, "nurse home: care card, assessment and bill buttons for the duty client")
form_page = pub.get(BASE + f"/care/assess/new?client_id={cl}").text
ok("നഴ്‌സ് / സ്റ്റാഫ് വിലയിരുത്തൽ" in form_page and "Patient ID · " + p1["patient_code"] in form_page and 'name="mobility"' in form_page, "assessment form keeps its design, bilingual labels and patient/client IDs")
other = loc_id(post(mgr, "/m/clients", {"branch_id": KKD, "name": "Other Family", "phone": "9000079002", "kind": "family", "status": "active", "patient_name": "Sample Patient B"}))
ok(pub.get(BASE + f"/care/assess/new?client_id={other}").status_code == 403, "nurse cannot open a client she does not serve")
A = {"assessor": "Signup Nurse One", "role": "Qualified nurse", "visit": T, "mobility": "Uses walker", "bed": ["Suitable bed available", "Clean bedsheets available"], "needs_list": ["Feeding assistance"], "meds": "As per prescription", "patient_id": p1["id"]}
r = post(pub, f"/care/assess?client_id={cl}", A)
ok(not val("SELECT id FROM care_assessments WHERE client_id=?", cl), "nurse cannot submit without GPS")
r = post(pub, f"/care/assess?client_id={cl}", {**A, "lat": "11.2771", "lng": "75.7701", "accuracy": "10"})
asm = one("SELECT * FROM care_assessments WHERE client_id=?", cl)
data = json.loads(asm["data_json"]) if asm else {}
ok(asm and asm["patient_id"] == p1["id"] and asm["assignment_id"] == duty and data.get("bed") == ["Suitable bed available", "Clean bedsheets available"] and asm["geo_flag"] == 0, "assessment saved with patient, duty, every answer and location (at home)")
view = pub.get(BASE + f"/care/assess/{asm['id']}").text
ok("SUBMITTED TO OFFICE" in view and "Uses walker" in view, "read-only view shows the saved answers")
card = pub.get(BASE + f"/care/patients/{p1['id']}").text
ok("Patient Care Card" in card and "അടിസ്ഥാന വിവരങ്ങൾ" in card and 'name="bp"' in card, "care card keeps its tabs and bilingual fields")
V = {"visit_type": "nurse", "visit_at": d(-1) + "T10:00", "complaint": "Mild cough", "bp": "128/80", "sugar": "142 after food", "pulse": "78", "nursing_care": "Dressing changed", "next_visit": d(2), "handover": "Watch sugar"}
post(pub, f"/care/patients/{p1['id']}/visits", {**V, "bp": "high", **GPS})
ok(not val("SELECT id FROM patient_visits WHERE patient_id=?", p1["id"]), "BP must look like 120/80")
post(pub, f"/care/patients/{p1['id']}/visits", {**V, "lat": "11.40", "lng": "75.90", "accuracy": "15"})
v = one("SELECT * FROM patient_visits WHERE patient_id=?", p1["id"])
ok(v and v["bp"] == "128/80" and v["visit_at"] == d(-1) + " 10:00" and json.loads(v["data_json"]).get("nursing_care") == "Dressing changed", "visit saved with vitals and nurse section")
ok(v["geo_flag"] == 1 and val("SELECT COUNT(*) FROM alerts WHERE type='geofence' AND url LIKE ?", f"/care/patients/{p1['id']}%") == 1, "visit sent far from the home is flagged and the office alerted")
post(pub, f"/care/patients/{p1['id']}/visits", {**V, "visit_type": "doctor", "diagnosis": "Chest infection", **GPS})
ok(json.loads(val("SELECT data_json FROM patient_visits WHERE visit_type='doctor' AND patient_id=?", p1["id"])).get("diagnosis") == "Chest infection", "doctor visit keeps the doctor section")
post(pub, f"/care/patients/{p1['id']}", {"name": "Sample Patient A2", "age": "79", "main_concern": "Needs help walking", "family_report": "Diabetic, on insulin"})
ok(val("SELECT main_concern FROM patients WHERE id=?", p1["id"]) == "Needs help walking", "patient details saved from the card")
card = pub.get(BASE + f"/care/patients/{p1['id']}").text
ok("BP 128/80" in card or "BP 128/80 mmHg" in card, "card header shows the latest visit")
rep = mgr.get(BASE + "/care-reports").text
ok(v["ref_no"] in rep and "away" in rep, "office sees the visit in Care reports with the location flag")
post(mgr, f"/care/visits/{v['id']}/review", {"note": "Checked"})
ok(val("SELECT status FROM patient_visits WHERE id=?", v["id"]) == "reviewed", "office marks reviewed")
ok("Patients &amp; care card" in mgr.get(BASE + f"/m/clients/{cl}").text or "Patients & care card" in mgr.get(BASE + f"/m/clients/{cl}").text, "client page shows patients and care reports")
ok(post(pub, f"/care/visits/{v['id']}/review").status_code == 403, "nurse cannot review")
post(mgr, f"/clients/{cl}/patients", {"name": "Sample Patient C", "age": "40"})
ok(val("SELECT patient_code FROM patients WHERE client_id=? ORDER BY id DESC LIMIT 1", cl).endswith("-P2"), "second patient gets -P2")

print("4. Internal staff daily work")
iw = loc_id(post(mgr, "/m/staff", {"branch_id": KKD, "name": "Internal Staff Four", "phone": "9000079104", "employment": "permanent", "status": "available", "verification": "verified", "staff_type": "internal", "monthly_salary": "15000", "joined_on": d(-40), "gender": "male"}))
r = post(mgr, f"/people/staff/{iw}/login")
ok(val("SELECT role FROM users WHERE phone='9000079104'") == "staff", "internal staff login gets the staff role")
iws = login("9000079104", re.search(r"Temporary password: (\S+)", flash(r).get("ok", "")).group(1))
ok("Daily work" in iws.get(BASE + "/worklog").text, "work entry page opens")
W = {"date": T, "in_time": "09:30", "out_time": "17:45", "duty_types": ["Office duty", "Phone follow-up"], "details": "Calls", **GPS}
post(iws, "/worklog", {**W, "duty_types": []})
ok(not val("SELECT id FROM work_logs WHERE staff_member_id=?", iw), "at least one duty required")
post(iws, "/worklog", {k: v for k, v in W.items() if k not in GPS})
ok(not val("SELECT id FROM work_logs WHERE staff_member_id=?", iw), "location required")
post(iws, "/worklog", W)
wl = one("SELECT * FROM work_logs WHERE staff_member_id=? AND date=?", iw, T)
ok(wl and wl["status"] == "pending" and wl["minutes"] == 495, "entry pending, 8h15m")
post(iws, "/worklog", {**W, "date": d(-2), "out_time": "13:00"})
post(iws, "/worklog", {**W, "date": d(-20)})
ok(not val("SELECT id FROM work_logs WHERE staff_member_id=? AND date=?", iw, d(-20)), "more than 7 days back refused")
st = one("SELECT * FROM staff_members WHERE id=?", iw)
ok("Pending" in iws.get(BASE + "/worklog").text, "month calendar shows pending")
post(mgr, f"/staff-approvals/worklog/{wl['id']}/reject", {})
ok(val("SELECT status FROM work_logs WHERE id=?", wl["id"]) == "pending", "reject needs a reason")
post(mgr, f"/staff-approvals/worklog/{wl['id']}/reject", {"note": "Wrong out time"})
ok(val("SELECT status FROM work_logs WHERE id=?", wl["id"]) == "rejected", "rejected with reason")
post(iws, "/worklog", {**W, "out_time": "17:30"})
ok(val("SELECT status FROM work_logs WHERE id=?", wl["id"]) == "pending", "staff can correct and resubmit")
w2 = val("SELECT id FROM work_logs WHERE staff_member_id=? AND date=?", iw, d(-2))
post(mgr, "/staff-approvals/worklog/bulk", {"ids": [wl["id"], w2]})
ok(val("SELECT COUNT(*) FROM work_logs WHERE staff_member_id=? AND status='approved'", iw) == 2, "bulk approve")
post(iws, "/worklog", {**W, "out_time": "18:00"})
ok(val("SELECT out_time FROM work_logs WHERE id=?", wl["id"]) == "17:30", "approved day is locked")
reg = mgr.get(BASE + f"/work-logs/staff/{iw}").text
ok("absent" in reg.lower() and "present" in reg.lower(), "register shows present and absent days (no entry = absent)")
# monthly salary for last month: approve one day there
# fixture: two approved days last month (entered directly — the app only allows 7 days back)
import sqlite3
from flows_lib import DBF
lm_day = val("SELECT date(date(?, 'start of month'), '-3 days')", T)
con = sqlite3.connect(DBF)
for dd in (lm_day, val("SELECT date(?, '-1 day')", lm_day)):
    con.execute("INSERT INTO work_logs (entity_id, branch_id, staff_member_id, date, in_time, out_time, minutes, duty_types, status) VALUES (1, 1, ?, ?, '09:00', '17:00', 480, '[\"Office duty\"]', 'approved')", (iw, dd))
con.commit(); con.close()
lm = lm_day[:7]
post(fin, "/work-logs/payroll", {"month": lm})
sal = one("SELECT * FROM salaries WHERE payee_type='staff' AND payee_id=? AND assignment_id IS NULL", iw)
dim = int(val("SELECT strftime('%d', date(?, 'start of month', '+1 month', '-1 day'))", lm + "-01"))
present = val("SELECT COUNT(*) FROM work_logs WHERE staff_member_id=? AND status='approved' AND date LIKE ?", iw, lm + "%")
ok(sal and sal["units"] == present and abs(sal["gross"] - round(15000 / dim, 2) * present) < 0.05 and sal["status"] == "draft", f"monthly salary: 15000 ÷ {dim} × {present} approved day(s)")
post(fin, "/work-logs/payroll", {"month": lm})
ok(val("SELECT COUNT(*) FROM salaries WHERE payee_type='staff' AND payee_id=? AND assignment_id IS NULL", iw) == 1, "no duplicate salary")
post(fin, "/work-logs/payroll", {"month": T[:7]})
ok(val("SELECT COUNT(*) FROM salaries WHERE payee_type='staff' AND payee_id=? AND period_start=?", iw, T[:7] + "-01") == 0, "current month refused until it ends")
post(mgr, "/work-logs/duties", {"list": "Office duty\nHome visit\nOther"})
ok("Home visit" in iws.get(BASE + "/worklog").text, "office edits the duty list")

print("5. Staff bills")
post(mgr, "/staff-bills/settings", {"items": "Home visit | 300\nInjection | 150\nWound dressing | 300", "free_km": "5", "per_km": "40", "upi_id": "tatatest@okaxis", "upi_name": "Tata Test"})
ok(len(json.loads(val("SELECT value FROM app_settings WHERE key='bill_settings:1'"))["items"]) == 3, "price list saved")
page = pub.get(BASE + f"/bills/new?client_id={cl}").text
ok("Wound dressing" in page and "Travel · 3 km" in page, "bill form shows services and distance from the branch (3 km)")
post(pub, f"/bills?client_id={cl}", {"qty_0": "1", "qty_1": "2", **GPS})
b = one("SELECT * FROM staff_bills WHERE client_id=? ORDER BY id DESC", cl)
ok(b and b["service_total"] == 600 and b["travel_charge"] == 0 and b["total"] == 600 and b["distance_source"] == "client", "within 5 km: services only (300 + 2 × 150)")
far = loc_id(post(mgr, "/m/clients", {"branch_id": KKD, "name": "Far Family", "phone": "9000079003", "kind": "family", "status": "active", "patient_name": "Sample Patient D", "lat": "11.3300", "lng": "75.7700"}))
km = val("SELECT 1")  # straight line ≈ 8.9 km
post(mgr, f"/bills?client_id={far}", {"qty_2": "1"})
fb = one("SELECT * FROM staff_bills WHERE client_id=?", far)
ok(fb and 8.5 < fb["distance_km"] < 9.5 and fb["extra_km"] == 4 and fb["travel_charge"] == 160 and fb["total"] == 460, f"beyond 5 km: ₹40 per started km ({fb and fb['distance_km']} km → 4 × ₹40)")
post(pub, f"/bills?client_id={cl}", {"qty_0": "0", **GPS})
ok(val("SELECT COUNT(*) FROM staff_bills WHERE client_id=?", cl) == 1, "empty bill refused")
post(pub, f"/bills?client_id={other}", {"qty_0": "1", **GPS})
ok(val("SELECT COUNT(*) FROM staff_bills WHERE client_id=?", other) == 0, "cannot bill a customer you do not serve")
r = post(pub, f"/bills/{b['id']}/share")
loc = r.headers.get("location", "")
txt = urllib.parse.unquote(loc)
ok(loc.startswith("https://wa.me/919000079001?text=") and b["bill_no"] in txt and "/b/" + b["share_token"] in txt and "₹600" in txt, "WhatsApp opens on the staff phone with the bill and the customer link")
ok(val("SELECT share_count FROM staff_bills WHERE id=?", b["id"]) == 1, "sharing recorded")
cust = requests.get(BASE + f"/b/{b['share_token']}").text
ok("Payment due" in cust and "upi://pay?pa=tatatest%40okaxis" in cust and "am=600.00" in cust, "customer link: bill with UPI pay button (no login)")
ok(requests.get(BASE + "/b/notarealtokenxxxxxxxx").status_code == 404, "unknown bill link is not found")
post(pub, f"/bills/{b['id']}/paid", {"mode": "upi"})
ok(val("SELECT status FROM staff_bills WHERE id=?", b["id"]) == "unpaid", "UPI needs a reference or screenshot")
post(pub, f"/bills/{b['id']}/paid", {"mode": "upi", "reference": "UPI123456"})
ok(val("SELECT status FROM staff_bills WHERE id=?", b["id"]) == "reported", "staff marks paid → office to verify")
ok("Paid — to verify" in mgr.get(BASE + "/staff-bills").text and b["bill_no"] in fin.get(BASE + "/staff-bills").text, "dashboard lists bills waiting for verification")
post(fin, f"/staff-bills/{b['id']}/not-received", {"note": "Not in statement"})
ok(val("SELECT status FROM staff_bills WHERE id=?", b["id"]) == "unpaid", "not received → back to unpaid, staff told")
post(pub, f"/bills/{b['id']}/paid", {"mode": "upi", "reference": "UPI123456"})
acc = val("SELECT id FROM accounts WHERE entity_id=1 AND type != 'cash' AND active=1 LIMIT 1") or val("SELECT id FROM accounts WHERE entity_id=1 LIMIT 1")
post(fin, f"/staff-bills/{b['id']}/verify", {"account_id": acc, "date": T, "mode": "upi", "reference": "UPI123456"})
b2 = one("SELECT * FROM staff_bills WHERE id=?", b["id"])
tx = one("SELECT * FROM transactions WHERE id=?", b2["transaction_id"]) if b2["transaction_id"] else None
ok(b2["status"] == "verified" and tx and tx["amount"] == 600 and tx["status"] == "draft" and tx["link_type"] == "staff_bill" and tx["category"] == "client_receipt", "verify → draft Day book receipt linked to the bill")
ok("Paid — thank you" in requests.get(BASE + f"/b/{b['share_token']}").text, "customer link now shows paid")
post(mgr, f"/transactions/{tx['id']}/reject", {"reason": "Wrong account"})
ok(val("SELECT status FROM staff_bills WHERE id=?", b["id"]) == "reported", "rejecting the receipt sends the bill back for verification")
ok(post(pub, f"/staff-bills/{b['id']}/verify", {"account_id": acc, "date": T}).status_code == 403, "staff cannot verify their own bill")

print("5b. Invoice sharing")
con = sqlite3.connect(DBF)
con.execute("INSERT INTO invoices (entity_id, branch_id, client_id, invoice_no, period_start, period_end, days, rate, amount, paid_amount, due_on, status) VALUES (1, 1, ?, 'TATA-INV-TEST1', ?, ?, 10, 1500, 15000, 5000, ?, 'issued')", (cl, d(-10), d(-1), T))
con.commit(); con.close()
inv = val("SELECT id FROM invoices WHERE invoice_no='TATA-INV-TEST1'")
pg = fin.get(BASE + f"/m/invoices/{inv}").text
m = re.search(r'href="(https://wa\.me/[^"]+)"', pg)
msg = urllib.parse.unquote(m.group(1)) if m else ""
tok = val("SELECT share_token FROM invoices WHERE id=?", inv)
ok(msg.startswith("https://wa.me/919000079001?text=") and "TATA-INV-TEST1" in msg and "balance due ₹10,000" in msg and f"/i/{tok}" in msg, "invoice page: WhatsApp to the client's number with the amount, balance and link")
ok("Share…" in pg and "Copy link" in pg, "Share… (any app) and Copy link buttons")
ipub = requests.get(BASE + f"/i/{tok}").text
ok("TATA-INV-TEST1" in ipub and "Balance due" in ipub and "am=10000.00" in ipub, "customer invoice link: balance and UPI pay for the balance (no login)")
fin.get(BASE + f"/m/invoices/{inv}")
ok(val("SELECT share_token FROM invoices WHERE id=?", inv) == tok, "the link stays the same")
ok(requests.get(BASE + "/i/notarealtokenxxxxxxxx").status_code == 404, "unknown invoice link is not found")

print("6. Staff app pages")
for u in ["/field", "/jobs", "/my-reports", "/me", "/bills", "/bills/new"]:
    ok(pub.get(BASE + u).status_code == 200, f"nurse {u}")
for u in ["/field", "/worklog", "/me", "/bills"]:
    ok(iws.get(BASE + u).status_code == 200, f"internal staff {u}")
for u in ["/staff-approvals", "/open-duties", "/open-duties/new", "/care-reports", "/care-reports?kind=assessments", "/work-logs", "/staff-bills", "/staff-bills/settings", f"/open-duties/{od}", "/app", "/"]:
    ok(mgr.get(BASE + u).status_code == 200, f"manager {u}")
ok('href="/jobs"' in pub.get(BASE + "/field").text and 'href="/worklog"' in iws.get(BASE + "/field").text, "bottom bar: Duties for nurses, Daily work for internal staff")
summary()
