"""21 Dec round: home checks by verified field staff, one login / one nurse in several businesses, receipt and salary
voucher layout, business logos for office users and signed-out pages, job questions on the duty form.
Fictitious data only. Usage: DEV_STATE=../devstate python3 tests/round21_test.py"""
import os, re, sys, sqlite3, json
sys.path.insert(0, os.path.dirname(__file__))
from flows_lib import BASE, H, DBF, one, val, ok, login, post, today, summary  # noqa: E402
import requests

T = today()
own = login("owner@demo.test", "OwnerPass@123")
mgr, fin, fld = login("manager@demo.test"), login("finance@demo.test"), login("field@demo.test")
def sql(s, *p):
    con = sqlite3.connect(DBF); con.execute(s, p); con.commit(); con.close()
FID = val("SELECT id FROM users WHERE email='field@demo.test'")
MB = "(SELECT branch_id FROM users WHERE email='manager@demo.test')"

print("1. Field staff verification")
sql("DELETE FROM home_checks"); sql("UPDATE users SET field_verified_at=NULL, field_verify_json=NULL"); sql("DELETE FROM user_roles"); sql("DELETE FROM staff_entities"); sql("UPDATE clients SET home_checked_at=NULL")
pg = mgr.get(BASE + "/home-checks?tab=staff").text
ok("Police clearance certificate" in pg and "ID proof seen" in pg, "field staff list with the verification checklist")
cl = one(f"SELECT * FROM clients WHERE entity_id=1 AND branch_id={MB} AND home_checked_at IS NULL ORDER BY id DESC LIMIT 1")
r = post(mgr, "/home-checks", {"client_id": cl["id"], "user_id": FID, "due_on": T})
ok(val("SELECT COUNT(*) FROM home_checks WHERE client_id=?", cl["id"]) == 0, "an unverified field staff member gets no client")
post(mgr, f"/field-staff/{FID}/verify", {"check": ["id", "address"]})
ok(val("SELECT field_verified_at FROM users WHERE id=?", FID) is None, "half the checklist: saved, not verified")
post(mgr, f"/field-staff/{FID}/verify", {"check": ["id", "address", "police", "phone", "training"], "note": "Seen originals"})
ok(val("SELECT field_verified_at FROM users WHERE id=?", FID) is not None, "required checks ticked: verified")
ok(fld.post(BASE + f"/field-staff/{FID}/verify", data={"check": ["id"]}, headers=H, allow_redirects=False).status_code in (302, 403, 422) and val("SELECT field_verify_json FROM users WHERE id=?", FID).count('"police"') == 1, "field staff cannot verify themselves")

print("2. Home check: assign → visit → verify → nurse")
ok(fld.get(BASE + f"/care/assess/new?client_id={cl['id']}").status_code == 403 or val("SELECT COUNT(*) FROM home_checks") == 0, "before assigning the client may be out of reach")
post(mgr, "/home-checks", {"client_id": cl["id"], "user_id": FID, "due_on": T, "instructions": "Check the stairs"})
hc = one("SELECT * FROM home_checks WHERE client_id=? ORDER BY id DESC LIMIT 1", cl["id"])
ok(hc and hc["status"] == "assigned" and hc["assigned_user_id"] == FID, "home check assigned")
r = post(mgr, "/home-checks", {"client_id": cl["id"], "user_id": FID})
ok(val("SELECT COUNT(*) FROM home_checks WHERE client_id=?", cl["id"]) == 1, "no second open check for the same client")
home = fld.get(BASE + "/field").text
ok("Home checks to do" in home and "Check the stairs" in home, "field app shows the home check with the note")
ok(val("SELECT COUNT(*) FROM alerts WHERE user_id=? AND type='home_check'", FID) >= 1, "field staff notified")
ok(fld.get(BASE + f"/care/assess/new?client_id={cl['id']}").status_code == 200, "assigned field staff can open the assessment")
a = {"assessor": "Field Tester", "role": "field_coordinator", "visit": T, "mobility": "walks", "lat": str(cl["lat"] or 11.25), "lng": str(cl["lng"] or 75.78), "accuracy": "20"}
r = fld.post(BASE + f"/care/assess?client_id={cl['id']}", data=a, headers=H, allow_redirects=False)
hc = one("SELECT * FROM home_checks WHERE id=?", hc["id"])
ok(hc["status"] == "submitted" and hc["assessment_id"], f"assessment submitted → home check waits for verification ({hc['status']})")
pg = mgr.get(BASE + "/home-checks?tab=verify").text
ok(cl["name"] in pg and "Open assessment" in pg, "manager sees it to verify")
post(mgr, f"/home-checks/{hc['id']}/decide", {"decision": "back"})
ok(one("SELECT status FROM home_checks WHERE id=?", hc["id"])["status"] == "submitted", "send back needs a note")
post(mgr, f"/home-checks/{hc['id']}/decide", {"decision": "back", "note": "Photo of the room missing"})
ok(one("SELECT status FROM home_checks WHERE id=?", hc["id"])["status"] == "sent_back", "sent back with a note")
ok("Photo of the room missing" in fld.get(BASE + "/field").text, "field staff sees why")
fld.post(BASE + f"/care/assess?client_id={cl['id']}", data=a, headers=H, allow_redirects=False)
post(mgr, f"/home-checks/{hc['id']}/decide", {"decision": "verify", "note": "OK"})
hc = one("SELECT * FROM home_checks WHERE id=?", hc["id"])
ok(hc["status"] == "verified" and val("SELECT home_checked_at FROM clients WHERE id=?", cl["id"]), "verified; client marked home-checked")
ok(val("SELECT status FROM care_assessments WHERE id=?", hc["assessment_id"]) == "reviewed", "assessment marked reviewed")
ok("Assign a nurse" in mgr.get(BASE + "/home-checks?tab=done").text, "next step: assign a nurse")
ok(fld.get(BASE + "/home-checks").status_code in (302, 403, 422), "field staff cannot open the office home-check page")

print("3. One login, different role in another business")
uid = val("SELECT id FROM users WHERE email='reception@demo.test'")
post(own, f"/users/{uid}/roles", {"entity_id": 2, "role": "finance"})
ok(val("SELECT role FROM user_roles WHERE user_id=? AND entity_id=2", uid) == "finance", "owner gave reception a finance role in DearCare Services")
rec = login("reception@demo.test")
rec.get(BASE + "/workspace/2", allow_redirects=True)
pg = rec.get(BASE + "/m/transactions").text
ok(rec.get(BASE + "/m/transactions").status_code == 200, "in DearCare Services the login works as finance")
ok("DearCare Services" in rec.get(BASE + "/").text, "dashboard is in DearCare Services")
rec.get(BASE + "/workspace/1", allow_redirects=True)
ok(rec.get(BASE + "/finance/approvals").status_code in (302, 403), "back in Tata it is reception again (no approvals)")
ok(fin.post(BASE + f"/users/{uid}/roles", data={"entity_id": 2, "role": "owner"}, headers=H, allow_redirects=False).status_code in (403, 302), "only the owner adds roles")

print("4. Same nurse in two businesses")
st = one("SELECT * FROM staff_members WHERE entity_id=1 AND approval='approved' AND staff_type='nurse' ORDER BY id DESC LIMIT 1")
post(own, f"/staff/{st['id']}/businesses", {"entity_id": 2})
ok(val("SELECT COUNT(*) FROM staff_entities WHERE staff_member_id=? AND entity_id=2", st["id"]) == 1, "nurse linked to DearCare Services")
own.get(BASE + "/workspace/2", allow_redirects=True)
form = own.get(BASE + "/m/duties/new").text
ok(f'value="{st["id"]}"' in form and "TATA" in form, "DearCare Services duty form offers the Tata nurse (with business code)")
own.get(BASE + "/workspace/1", allow_redirects=True)

print("5. Job questions on the duty form")
form = mgr.get(BASE + f"/m/duties/new?client_id={cl['id']}").text
ok("Job questions for the chosen service" in form and "How many members in the family" in form and "How many children need care?" in form, "duty form has the service questions")
cl2 = one(f"SELECT * FROM clients WHERE entity_id=1 AND branch_id={MB} ORDER BY id LIMIT 1 OFFSET 2")
st2 = one(f"SELECT * FROM staff_members WHERE entity_id=1 AND branch_id={MB} AND approval='approved' AND staff_type='nurse' ORDER BY id LIMIT 1 OFFSET 2")
sql("UPDATE assignments SET status='completed' WHERE (client_id=? OR staff_member_id=?) AND status IN ('active','hold')", cl2["id"], st2["id"])
sql("UPDATE staff_members SET status='available' WHERE id=?", st2["id"])
post(mgr, "/m/duties", {"client_id": cl2["id"], "staff_member_id": st2["id"], "shift": "24h", "start_date": T, "cycle_days": "28", "client_rate": "1000", "staff_rate": "700",
     "billing_mode": "per_day", "status": "active", "branch_id": cl2["branch_id"], "service_type": "home_maid", "client_cycle_basis": "service",
     "cn__on": "1", "cn_family_members": "5", "cn_care_count": "1", "cn_maid_duties": ["cooking", "laundry"], "cn_kids_count": "2"})
du = one("SELECT * FROM assignments WHERE client_id=? AND staff_member_id=? ORDER BY id DESC LIMIT 1", cl2["id"], st2["id"])
cj = json.loads(du["care_json"] or "{}")
ok(cj.get("family_members") == 5 and cj.get("maid_duties") == ["cooking", "laundry"], "housemaid answers saved on the duty")
ok("kids_count" not in cj, "questions of another service are not kept")
pg = mgr.get(BASE + f"/m/duties/{du['id']}").text
ok("Job details for this duty" in pg and "Washing clothes" in pg, "duty page shows the job details")

print("6. Receipt and salary voucher layout")
acct = val("SELECT id FROM accounts WHERE entity_id=1 AND active=1 ORDER BY id LIMIT 1")
sql("INSERT INTO invoices (entity_id, branch_id, invoice_no, client_id, assignment_id, period_start, period_end, days, rate, amount, status) VALUES (1, ?, 'T21-INV-1', ?, ?, ?, ?, 28, 1000, 28000, 'issued')", du["branch_id"], du["client_id"], du["id"], T, T)
inv_id = val("SELECT id FROM invoices WHERE invoice_no='T21-INV-1'")
post(fin, f"/invoices/{inv_id}/receive", {"account_id": acct, "amount": "5000", "mode": "upi", "reference": "UTR21INV", "date": T, "counterparty_name": "Payer Son 21"})
sql("INSERT INTO salaries (entity_id, branch_id, payee_type, payee_id, payee_name, assignment_id, period_start, period_end, units, rate, gross, net, status) VALUES (1, ?, 'staff', ?, 'T21 Nurse', ?, ?, ?, 28, 700, 19600, 19600, 'approved')", du["branch_id"], du["staff_member_id"], du["id"], T, T)
sal_id = val("SELECT id FROM salaries WHERE payee_name='T21 Nurse'")
post(own, f"/salaries/{sal_id}/pay", {"account_id": acct, "mode": "upi", "reference": "UTR21SAL", "date": T, "counterparty_name": "Nurse GPay 21"})
tx = one("SELECT * FROM transactions WHERE entity_id=1 AND direction='in' AND link_type='invoice' AND status IN ('draft','approved') ORDER BY id DESC LIMIT 1")
if tx:
    r = fin.get(BASE + f"/transactions/{tx['id']}/receipt").text
    ok("Service details" in r and "Payment details" in r and "Office verification" in r, "receipt has the three blocks")
    ok("Receipt ref" in r and "MD final" in r and "Cross verify" in r, "office verification rows")
    ok("Assigned staff" in r and "Duty hours" in r and "Payer Son 21" in r and "UTR21INV" in r, "service rows from the duty, payer and UTR")
else:
    ok(False, "no client receipt in demo data")
pay = one("SELECT * FROM transactions WHERE entity_id=1 AND direction='out' AND link_type='salary' ORDER BY id DESC LIMIT 1")
if pay:
    v = fin.get(BASE + f"/transactions/{pay['id']}/print").text
    ok("SALARY VOUCHER" in v and "Duty &amp; salary details" in v and "Monthly rate (28 days)" in v and "Voucher ref" in v, "salary voucher layout")
    ok("Nurse GPay 21" in v and "UTR21SAL" in v, "received-by GPay name and UTR on the voucher")
    ok(not re.search(r"<small>[^<]*</small><b[^>]*>(0|₹0)</b>", v), "no zero rows")
else:
    ok(False, "no salary payment in demo data")
post(fin, "/m/transactions", {"account_id": acct, "date": T, "direction": "in", "category": "other_income", "amount": "150", "mode": "upi", "party_name": "Test Payer 21", "counterparty_name": "Son of Test Payer", "reference": "UTR21XYZ", "branch_id": 1})
t3 = one("SELECT * FROM transactions WHERE party_name='Test Payer 21' ORDER BY id DESC LIMIT 1")
ok(t3 and t3["counterparty_name"] == "Son of Test Payer", "payment sent by / GPay name saved")
if t3:
    r = fin.get(BASE + f"/transactions/{t3['id']}/receipt").text
    ok("Son of Test Payer" in r and "UTR21XYZ" in r, "receipt shows who sent it and the UTR")

print("7. Business logos")
ok("mark-tata.webp" in mgr.get(BASE + "/").text, "manager in Tata sees the Tata logo")
own.get(BASE + "/workspace/2", allow_redirects=True)
ok("mark-dcs.webp" in own.get(BASE + "/").text, "owner switched to DearCare Services sees its logo")
ok("mark-dcs.webp" not in own.get(BASE + "/group").text, "owner's group page keeps PSGlobalHub")
own.get(BASE + "/workspace/1", allow_redirects=True)
anon = requests.Session()
ok("ent-tata.webp" in anon.get(BASE + "/login?b=TATA").text, "login page with the Tata link shows the Tata logo")
ok("ent-tata.webp" in anon.get(BASE + "/get-app").text, "remembered on the next page (get the app)")
ok("PSGLOBAL" in requests.get(BASE + "/login").text and "PSGLOBAL" not in anon.get(BASE + "/login").text, "plain login keeps PSGlobalHub; the business link replaces it")

print("8. Recruitment form: only the basics are required")
anon2 = requests.Session(); anon2.get(BASE + "/join")
r = anon2.post(BASE + "/join", data={"entity_id": 1, "branch_id": 1, "name": "Basic Applicant 21", "phone": "9000000921", "designation": "Home Nurse", "password": "Applicant@21", "confirm": "Applicant@21", "consent": "1"}, headers=H, allow_redirects=False)
sm = one("SELECT * FROM staff_members WHERE phone='9000000921'")
ok(r.status_code == 200 and sm and sm["user_id"] is None and sm["approval"] == "pending", "registered with name and mobile only (no gender, address, ID proof or screening)")
ok(sm and sm["id_proof_type"] is None and sm["id_proof_last4"] is None and sm["aadhaar_key"] is None, "ID proof left empty for the office to collect")
form = requests.get(BASE + "/join").text
ok('name="password"' not in form and "/brand/ent-" in form and "logo-mark" not in form, "no password box; the business logo, not PSGlobalHub")
ok('name="id_file" accept="image/*,application/pdf" class="inp"' in form and 'name="id_file" accept="image/*,application/pdf" required' not in form, "ID proof upload is optional on the form")

print("Home checks: office staff, several clients in one go")
RID = val("SELECT id FROM users WHERE email='reception@demo.test'")
rec = login("reception@demo.test")
sql("DELETE FROM home_checks"); sql("UPDATE clients SET home_checked_at=NULL"); sql("UPDATE users SET field_verified_at=NULL WHERE id=?", RID)
two = [r[0] for r in sqlite3.connect(DBF).execute(f"SELECT id FROM clients WHERE entity_id=1 AND branch_id={MB} AND status IN ('active','prospect') ORDER BY id LIMIT 2")]
pg = mgr.get(BASE + f"/home-checks?tab=new&client_id={two[1]}").text
ok("Office staff" in pg and f'value="{RID}"' in pg, "office staff can be chosen")
ok(re.search(rf'name="client_id" value="{two[1]}" checked', pg) is not None, "the client you came from is already ticked")
post(mgr, "/home-checks", {"client_id": two, "user_id": RID, "due_on": T})
ok(val("SELECT COUNT(*) FROM home_checks") == 0, "a first-time person needs the checks confirmed")
post(mgr, "/home-checks", {"client_id": two, "user_id": RID, "due_on": T, "checked": "1"})
ok(len(two) == 2 and val("SELECT COUNT(*) FROM home_checks WHERE assigned_user_id=?", RID) == 2, "two clients sent in one go")
ok(val("SELECT field_verified_at FROM users WHERE id=?", RID) is not None, "the confirmation is recorded on the person")
for path in ("/", "/app"):
    ok("Home checks to do" in rec.get(BASE + path).text, f"office staff see their home checks on {path}")
ok(rec.get(BASE + f"/care/assess/new?client_id={two[0]}").status_code == 200, "and can open the assessment")

print("10. Home checks page order, search form, submitted state")
pg = mgr.get(BASE + "/home-checks").text
order = [pg.find(x) for x in ("Send for a home check", "With field staff", "To verify", "Done", "Field &amp; office staff")]
ok(all(i > 0 for i in order) and order == sorted(order), "tabs: send, with field staff, to verify, done, staff (right)")
ok("3. Tick the clients" in pg and 'x-model="q"' in pg and "Tick all shown" in pg and "clients ticked" in pg, "send form opens first, with search, tick all and a Send button at the top")
cl3 = one(f"SELECT * FROM clients WHERE entity_id=1 AND branch_id={MB} AND home_checked_at IS NULL AND id NOT IN (SELECT client_id FROM home_checks WHERE status IN ('assigned','sent_back','submitted')) ORDER BY id LIMIT 1")
post(mgr, "/home-checks", {"client_id": cl3["id"], "user_id": FID, "due_on": T})
a3 = {**a, "lat": str(cl3["lat"] or 11.25), "lng": str(cl3["lng"] or 75.78)}
r = fld.post(BASE + f"/care/assess?client_id={cl3['id']}", data=a3, headers=H, allow_redirects=False)
ok(r.status_code in (302, 303) and r.headers.get("location", "").rstrip("/").endswith("/field"), f"after the home check the field staff goes back to their work list ({r.headers.get('location')})")
home = fld.get(BASE + "/field").text
ok("Submitted" in home and "waiting for verification" in home and cl3["name"] in home, "work list shows it as submitted")

summary()
