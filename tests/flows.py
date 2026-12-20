"""End-to-end workflow tests for the Cloudflare build (HTTP + direct checks on the local D1 file)."""
import glob, io, os, re, sqlite3, sys, requests

BASE = "http://127.0.0.1:8787"
H = {"Origin": BASE}
# Local D1 file. Run both workers with the same --persist-to folder (see README) and pass it as DEV_STATE.
STATE = os.environ.get("DEV_STATE", os.path.join(os.path.dirname(__file__), "..", ".wrangler", "state"))
DBF = glob.glob(STATE + "/v3/d1/miniflare-D1DatabaseObject/*.sqlite")[0]
SITE = os.environ.get("SITE", "http://127.0.0.1:8788")   # academy website worker (separate repo)
passed = failed = 0

def q(sql, *p):
    con = sqlite3.connect(DBF); con.row_factory = sqlite3.Row
    rows = [dict(r) for r in con.execute(sql, p).fetchall()]; con.close(); return rows
def one(sql, *p):
    r = q(sql, *p); return r[0] if r else None
def val(sql, *p):
    r = one(sql, *p); return list(r.values())[0] if r else None
def ok(cond, label):
    global passed, failed
    if cond: passed += 1; print("  ✔", label)
    else: failed += 1; print("  ✘", label)
def login(who, pw="Demo@1234"):
    s = requests.Session()
    r = s.post(BASE + "/login", data={"login": who, "password": pw}, headers=H, allow_redirects=False)
    assert r.status_code == 302, (who, r.status_code)
    return s
def post(s, url, data=None, files=None, follow=True):
    r = s.post(BASE + url, data=data or {}, files=files, headers=H, allow_redirects=False)
    if r.status_code >= 500: print("    !! 500", url, r.text[:200])
    return r
def loc_id(r):
    m = re.search(r"/m/[a-z-]+/(\d+)", r.headers.get("location", "")); return int(m.group(1)) if m else 0
def flash(s):
    """Open the redirect target to read the flash message"""
    r = s.get(BASE + "/alerts")
    m = re.findall(r'(?:bg-emerald-50|bg-amber-50|bg-rose-50)[^>]*>(.*?)</div>', r.text, re.S)
    return " ".join(re.sub("<[^>]+>", " ", x) for x in m)
def ws(s, entity_id):
    """Open an entity's workspace (Tata = 1, DearCare Services = 2, DearCare Academy = 3), as the top-bar switcher does"""
    s.post(BASE + "/scope", data={"entity_id": str(entity_id), "branch_id": ""}, headers=H, allow_redirects=False)
def today():
    return val("SELECT date('now','+330 minutes')")

owner = login("owner@demo.test", "OwnerPass@123")
mgr = login("manager@demo.test"); fin = login("finance@demo.test"); coord = login("field@demo.test")
KKD, MLP, ACAD = 1, 2, 6
tata_bank = val("SELECT id FROM accounts WHERE entity_id=1 AND type='bank'")
dca_bank = val("SELECT id FROM accounts WHERE entity_id=3 AND type='bank'")
T = today()
start = val("SELECT date(?, '-30 days')", T)

print("\n1. Enquiry → client → staff → duty")
r = post(mgr, "/m/enquiries", {"branch_id": KKD, "name": "Flow Test Family", "phone": "9000009001", "interest": "care_service", "service_type": "home_nursing", "status": "new", "source": "call"})
enq = loc_id(r); ok(enq > 0, "manager creates enquiry")
ok((val("SELECT enquiry_code FROM enquiries WHERE id=?", enq) or "").startswith("TATA-EQ-"), "enquiry numbered " + str(val("SELECT enquiry_code FROM enquiries WHERE id=?", enq)))
post(mgr, f"/enquiries/{enq}/convert/client")
client = val("SELECT id FROM clients WHERE phone='9000009001'")
ok(client and val("SELECT status FROM enquiries WHERE id=?", enq) == "converted", "enquiry converted to client")
r = post(mgr, f"/m/clients/{client}", {"branch_id": KKD, "name": "Flow Test Family", "phone": "9000009001", "kind": "family", "status": "active", "lat": "11.2588", "lng": "75.7804"})
ok(val("SELECT lat FROM clients WHERE id=?", client) == 11.2588, "client edited with GPS location")
r = post(mgr, "/m/staff", {"branch_id": KKD, "name": "Flow Nurse", "phone": "9000009002", "employment": "temporary", "status": "available", "verification": "verified", "daily_rate": "750"})
staff = loc_id(r); ok(staff > 0, "staff created")
ok(val("SELECT designation FROM staff_members WHERE id=?", staff) == "Home Nurse", "blank designation falls back to default")
duty_form = {"branch_id": KKD, "client_id": client, "staff_member_id": staff, "shift": "24h", "start_date": start, "cycle_days": "28", "client_rate": "1200", "staff_rate": "750", "status": "active", "client_cycle_basis": "calendar"}
r = post(mgr, "/m/duties", duty_form); duty = loc_id(r)
ok(duty > 0, "duty created")
ok(val("SELECT status FROM staff_members WHERE id=?", staff) == "on_duty", "staff marked on duty")
r = post(mgr, "/m/duties", duty_form)
ok(r.status_code == 422 and "already has running duty" in r.text, "double 24h duty for the same nurse blocked")
r = post(mgr, "/m/duties", {**duty_form, "client_rate": "abc"})
ok(r.status_code == 422 and "must be a number" in r.text, "form validation shows field errors")

print("\n2. Attendance → salary & invoice")
post(mgr, f"/duties/{duty}/fill-present", {"date": start})
days = val("SELECT COUNT(*) FROM attendances WHERE assignment_id=?", duty)
ok(days >= 28, f"cycle bulk-marked present ({days} days)")
post(mgr, f"/duties/{duty}/attendance", {"date": val("SELECT date(?, '-25 days')", T), "status": "absent"})
post(mgr, f"/duties/{duty}/attendance", {"date": val("SELECT date(?, '-24 days')", T), "status": "half_day"})
post(mgr, f"/duties/{duty}/generate/salary", {"start": start})
sal = one("SELECT * FROM salaries WHERE assignment_id=?", duty)
ok(sal and sal["units"] == 26.5 and sal["gross"] == 26.5 * 750, f"salary = 26.5 days × ₹750 = {sal and sal['gross']}")
post(mgr, f"/duties/{duty}/generate/invoice", {"start": start})
inv = one("SELECT * FROM invoices WHERE assignment_id=?", duty)
ok(inv and inv["amount"] == 26.5 * 1200, f"invoice = {inv and inv['amount']}")
post(mgr, f"/duties/{duty}/generate/salary", {"start": start})
ok(val("SELECT COUNT(*) FROM salaries WHERE assignment_id=?", duty) == 1, "second generate does not duplicate the salary")
ok(mgr.get(BASE + f"/m/duties/{duty}").status_code == 200, "duty page with cycle calendar renders")

print("\n3. Money in, maker-checker, duplicates")
rec = {"amount": "20000", "account_id": tata_bank, "date": T, "mode": "upi", "reference": "UTR-FLOW-1"}
post(fin, f"/invoices/{inv['id']}/receive", rec)
tx = one("SELECT * FROM transactions WHERE reference='UTR-FLOW-1'")
ok(tx and tx["status"] == "draft", f"receipt saved as draft {tx and tx['voucher_no']}")
ok(val("SELECT paid_amount FROM invoices WHERE id=?", inv["id"]) == 0, "invoice not paid until approved")
post(fin, f"/invoices/{inv['id']}/receive", rec)
ok("duplicate" in flash(fin), "duplicate receipt blocked")
post(fin, f"/transactions/{tx['id']}/approve")
ok("Maker-checker" in flash(fin), "maker cannot approve their own entry")
post(mgr, f"/transactions/{tx['id']}/approve")
i2 = one("SELECT * FROM invoices WHERE id=?", inv["id"])
ok(val("SELECT status FROM transactions WHERE id=?", tx["id"]) == "approved" and i2["paid_amount"] == 20000 and i2["status"] == "partly_paid", "checker approves → invoice partly paid")
post(owner, f"/transactions/{tx['id']}/reject", {"reason": "test void"})
ok(val("SELECT status FROM transactions WHERE id=?", tx["id"]) == "void" and val("SELECT paid_amount FROM invoices WHERE id=?", inv["id"]) == 0, "voiding reverses the invoice payment")
r = post(fin, "/m/transactions", {"branch_id": KKD, "date": T, "direction": "out", "category": "rent", "amount": "5000", "account_id": dca_bank})
ok(r.status_code == 422 and not val("SELECT id FROM transactions WHERE account_id=? AND category='rent' AND amount=5000", dca_bank), "Tata entry cannot go into an Academy account")
r = post(fin, "/m/transactions", {"branch_id": KKD, "date": T, "direction": "in", "category": "rent", "amount": "5000", "account_id": tata_bank})
ok(r.status_code == 422 and "does not match" in r.text, "income/expense category mismatch blocked")

print("\n4. Inter-entity transfer")
post(owner, "/finance/transfer", {"from_account_id": tata_bank, "to_account_id": dca_bank, "amount": "10000", "date": T, "note": "flow test"})
pair = q("SELECT * FROM transactions WHERE transfer_group IS NOT NULL")
ok(len(pair) == 2 and len({p["entity_id"] for p in pair}) == 2, "two entries, one in each entity's books")
out_leg = [p for p in pair if p["direction"] == "out"][0]
post(mgr, f"/transactions/{out_leg['id']}/approve")
ok(all(x["status"] == "approved" for x in q("SELECT status FROM transactions WHERE transfer_group IS NOT NULL")), "approving one leg approves both")
r = owner.get(BASE + f"/reports/profit-loss?from={T}&to={T}")
ok("Inter-entity transfer" not in r.text, "transfer excluded from P&L")

print("\n5. Salary approve → pay → approve payment")
post(fin, f"/salaries/{sal['id']}/approve")
post(fin, f"/salaries/{sal['id']}/pay", {"account_id": tata_bank, "date": T, "mode": "upi", "reference": "SAL-FLOW"})
stx = one("SELECT * FROM transactions WHERE link_type='salary' AND link_id=?", sal["id"])
ok(stx and val("SELECT status FROM salaries WHERE id=?", sal["id"]) == "approved", "salary payment drafted")
post(owner, f"/transactions/{stx['id']}/approve")
ok(val("SELECT status FROM salaries WHERE id=?", sal["id"]) == "paid", "salary marked paid after approval")

print("\n6. Nurse field app: GPS check-in / geofence / live ping")
r = post(mgr, f"/people/staff/{staff}/login")
m = re.search(r"Temporary password: (Care@\d+)", flash(mgr))
nurse_pw = m.group(1) if m else None
nurse_uid = val("SELECT user_id FROM staff_members WHERE id=?", staff)
ok(nurse_uid and nurse_pw, f"field-app login created ({nurse_pw})")
nurse = login("9000009002", nurse_pw)
con = sqlite3.connect(DBF); con.execute("DELETE FROM attendances WHERE assignment_id=? AND date=?", (duty, T)); con.commit(); con.close()
post(nurse, "/field/check-in", {"lat": "11.2700", "lng": "75.7804", "accuracy": "12"})
att = one("SELECT * FROM attendances WHERE assignment_id=? AND date=?", duty, T)
ok(att and att["geo_flag"] == 1 and att["check_in_distance"] > 1000, f"check-in {att and att['check_in_distance']} m away is flagged")
ok(val("SELECT COUNT(*) FROM alerts WHERE type='geofence'") >= 1, "geofence alert raised for the office")
r = nurse.post(BASE + "/field/ping", data={"lat": "11.2590", "lng": "75.7805", "accuracy": "10", "battery": "64"}, headers={**H, "Accept": "application/json"})
ok(r.status_code == 200 and val("SELECT last_battery FROM users WHERE id=?", nurse_uid) == 64, "live ping stored (battery 64%)")
post(nurse, "/field/check-out", {"lat": "11.2590", "lng": "75.7805"})
ok(val("SELECT check_out_at FROM attendances WHERE id=?", att["id"]) is not None, "check-out recorded")
pos = [p for p in owner.get(BASE + "/live/positions").json() if p["id"] == nurse_uid]
ok(pos and pos[0]["status"] == "live" and pos[0]["duty"]["client"] == "Flow Test Family", "owner's live map shows the nurse live at the client")
ok(len(owner.get(BASE + f"/live/trail/{nurse_uid}").json()["points"]) >= 2, "route trail available")
post(nurse, "/field/sos", {"lat": "11.2590", "lng": "75.7805", "note": "test"})
ok(val("SELECT COUNT(*) FROM alerts WHERE type='sos' AND level='critical'") >= 1, "SOS creates a critical alert")
ok(nurse.get(BASE + "/m/clients", allow_redirects=False).status_code == 403, "nurse blocked from office screens")

print("\n7. Field coordinator visit & claim")
post(coord, "/field/visit", {"work_type": "client_visit", "client_id": client, "lat": "11.25", "lng": "75.78"})
coord_id = val("SELECT id FROM users WHERE email='field@demo.test'")
v = one("SELECT * FROM field_visits WHERE user_id=? AND status='open'", coord_id)
ok(v is not None, "visit started with GPS")
png = io.BytesIO(b"\x89PNG\r\n\x1a\n" + b"0" * 100)
post(coord, f"/field/visit/{v['id']}/end", {"outcome": "Met family, assessment done", "lat": "11.25", "lng": "75.78"}, files={"evidence": ("ev.png", png, "image/png")})
v = one("SELECT * FROM field_visits WHERE id=?", v["id"])
ok(v["status"] == "submitted" and v["claim_amount"] == 250 and v["evidence_key"], "visit submitted with ₹250 claim + photo evidence in R2")
post(coord, "/field/visit", {"work_type": "client_visit", "client_id": client})
v2 = one("SELECT * FROM field_visits WHERE user_id=? AND status='open'", coord_id)
post(coord, f"/field/visit/{v2['id']}/end", {"outcome": "second visit same client"})
ok(val("SELECT claim_amount FROM field_visits WHERE id=?", v2["id"]) == 0, "second claim for the same client same day = ₹0")
post(mgr, f"/field-visits/{v['id']}/approved")
ok(val("SELECT status FROM field_visits WHERE id=?", v["id"]) == "approved", "manager approves the claim")
post(fin, "/payroll/claims", {"user_id": coord_id, "account_id": tata_bank, "days": "1"})
ctx = one("SELECT * FROM transactions WHERE category='field_allowance'")
ok(ctx and ctx["amount"] == 550, "allowance payment = ₹250 visit + ₹300 day")

print("\n8. Academy: student → admission → fees → certificate")
ws(owner, 3)
r = post(owner, "/m/students", {"branch_id": ACAD, "name": "Flow Student", "phone": "9000009010", "eligibility": "eligible", "status": "registered"})
stu = loc_id(r); ok(stu > 0, "student registered")
batch = val("SELECT id FROM batches LIMIT 1")
r = post(owner, "/m/admissions", {"branch_id": ACAD, "student_id": stu, "batch_id": batch, "admitted_on": T, "discount": "1000", "payment_plan": "installments", "installment_count": "3", "status": "active"})
adm = loc_id(r)
ins = q("SELECT * FROM fee_installments WHERE admission_id=? ORDER BY seq", adm)
ok(len(ins) == 3 and sum(i["amount"] for i in ins) == 14000, "3 instalments totalling ₹14,000 (fee 15,000 − 1,000)")
post(owner, f"/fees/{ins[0]['id']}/pay", {"amount": ins[0]["amount"], "account_id": dca_bank, "date": T, "reference": "FEE-FLOW"})
ftx = one("SELECT * FROM transactions WHERE reference='FEE-FLOW'")
ok(ftx and ftx["batch_id"] == batch and ftx["entity_id"] == 3, "fee receipt booked to the Academy and tagged to the batch")
post(owner, f"/transactions/{ftx['id']}/approve")
ok(val("SELECT status FROM fee_installments WHERE id=?", ins[0]["id"]) == "paid" and val("SELECT fee_paid FROM admissions WHERE id=?", adm) == ins[0]["amount"], "instalment paid after approval")
post(owner, f"/academy/batch/{batch}/attendance", {"date": T, "session_type": "theory", f"status_{adm}": "present"})
ok(val("SELECT status FROM class_attendances WHERE admission_id=?", adm) == "present", "class attendance saved")
post(owner, f"/academy/admission/{adm}/assessment", {"kind": "final", "title": "Final", "max_marks": "100", "marks": "78", "assessed_on": T})
ok(val("SELECT marks FROM assessments WHERE admission_id=?", adm) == 78, "assessment recorded (78%)")
pdf = io.BytesIO(b"%PDF-1.4\n" + b"0" * 200)
r = post(owner, "/m/certificates", {"entity_id": 3, "admission_id": adm, "title": "Certificate in Caregiving", "grade": "A", "issued_on": T}, files={"file_key": ("cert.pdf", pdf, "application/pdf")})
cert = one("SELECT * FROM certificates WHERE admission_id=?", adm)
ok(cert and cert["certificate_no"].startswith("DCA-CERT-") and len(cert["verify_code"]) == 10 and cert["file_key"], f"certificate drafted {cert and cert['certificate_no']} with the signed file")
post(mgr, f"/certificates/{cert['id']}/issue")
ok(val("SELECT status FROM certificates WHERE id=?", cert["id"]) == "draft", "Tata manager cannot issue an Academy certificate")
post(owner, f"/certificates/{cert['id']}/issue")
ok(val("SELECT status FROM certificates WHERE id=?", cert["id"]) == "issued", "owner issues the certificate (fee balance override noted)")
r = requests.get(SITE + f"/verify/{cert['verify_code']}")
ok("Genuine certificate" in r.text and "Flow Student" in r.text, "public verification page shows Genuine")
ok("No certificate found" in requests.get(SITE + "/verify/NOTREAL123").text, "unknown code shows not found")
post(owner, f"/people/student/{stu}/login")
m = re.search(r"Temporary password: (Care@\d+)", flash(owner))
student = login("9000009010", m.group(1))
r = student.get(BASE + "/portal")
ok(r.status_code == 200 and "Certificate in Caregiving" in r.text, "student portal shows course & certificate")
post(student, "/portal/upload", {"doc_type": "sslc"}, files={"file": ("sslc.pdf", io.BytesIO(b"%PDF-1.4 x"), "application/pdf")})
ok(val("SELECT COUNT(*) FROM student_documents WHERE student_id=? AND status='pending'", stu) == 1, "student uploads a document for verification")
doc = val("SELECT id FROM student_documents WHERE student_id=?", stu)
post(owner, f"/documents/{doc}/verify", {"status": "verified", "remarks": "ok"})
ok(val("SELECT status FROM student_documents WHERE id=?", doc) == "verified", "office verifies the document")
ok(student.get(BASE + "/m/clients", allow_redirects=False).status_code == 403, "student blocked from office screens")
post(owner, f"/certificates/{cert['id']}/revoke", {"reason": "test"})
ok("revoked" in requests.get(SITE + f"/verify/{cert['verify_code']}").text, "a revoked certificate shows as revoked")

print("\n9. Faculty payroll & batch P&L")
fac = one("SELECT * FROM faculties LIMIT 1")
post(owner, "/payroll/faculty", {"month": T[:7]})
fs = one("SELECT * FROM salaries WHERE payee_type='faculty'")
n = val("SELECT COUNT(*) FROM faculty_sessions WHERE faculty_id=? AND substr(date,1,7)=?", fac["id"], T[:7])
ok(fs and fs["gross"] == n * 800, f"faculty salary = {n} sessions × ₹800 = {fs and fs['gross']}")
r = owner.get(BASE + f"/m/batches/{batch}")
ok(r.status_code == 200 and "Batch profit" in r.text, "batch page shows profit after faculty cost")
post(owner, f"/people/faculty/{fac['id']}/login")
m = re.search(r"Temporary password: (Care@\d+)", flash(owner))
teacher = login(fac["phone"], m.group(1))
r = teacher.get(BASE + "/teach")
ok(r.status_code == 200 and val("SELECT batch_code FROM batches WHERE id=?", batch) in r.text, "faculty sees their own batch")
post(teacher, f"/academy/batch/{batch}/session", {"faculty_id": "999", "date": T, "session_type": "practical", "hours": "2", "topic": "xyz-topic"})
ok(val("SELECT faculty_id FROM faculty_sessions WHERE topic='xyz-topic'") == fac["id"], "faculty can only log sessions as themselves")

print("\n10. Branch & entity isolation")
ws(owner, 1)
mlp_client = val("SELECT id FROM clients WHERE branch_id=? LIMIT 1", MLP)
ok(mgr.get(BASE + f"/m/clients/{mlp_client}").status_code == 404, "Kozhikode manager cannot open a Malappuram client")
r = post(mgr, "/m/clients", {"branch_id": MLP, "name": "Sneaky", "phone": "9000009099", "kind": "family", "status": "active"})
ok(not val("SELECT id FROM clients WHERE phone='9000009099'"), "manager cannot create records in another branch")
mgr_id = val("SELECT id FROM users WHERE email='manager@demo.test'")
con = sqlite3.connect(DBF); con.execute("INSERT INTO branch_user (branch_id, user_id) VALUES (?, ?)", (MLP, mgr_id)); con.commit(); con.close()
ok(mgr.get(BASE + f"/m/clients/{mlp_client}").status_code == 200, "after adding Malappuram as an extra branch, the manager can see it")
con = sqlite3.connect(DBF); con.execute("DELETE FROM branch_user WHERE user_id=?", (mgr_id,)); con.commit(); con.close()
ok("Flow Student" not in mgr.get(BASE + "/m/students").text, "Tata manager cannot see Academy students")
ws(owner, 3)
ok("Flow Test Family" not in owner.get(BASE + "/m/clients").text, "owner in the Academy workspace does not see Tata clients")
ok(owner.get(BASE + f"/m/students/{stu}").status_code == 200, "owner in the Academy workspace opens the student")
ws(owner, 1)
ok("Flow Test Family" in owner.get(BASE + "/m/clients").text, "owner in the Tata workspace sees Tata clients")
ok(owner.get(BASE + f"/m/students/{stu}").status_code == 404, "an Academy student is not reachable from the Tata workspace")
post(owner, "/scope", {"entity_id": "", "branch_id": ""})
ok("Flow Test Family" in owner.get(BASE + "/m/clients").text, "there is no combined view: an empty switch keeps the open workspace")
ok(mgr.get(BASE + "/audit", allow_redirects=False).status_code == 403, "audit log is owner-only")
r = post(mgr, "/m/users", {"name": "Bad", "email": "bad@demo.test", "password": "Password123", "role": "owner", "branch_id": KKD, "is_active": "1"})
ok(not val("SELECT id FROM users WHERE email='bad@demo.test'"), "manager cannot create an owner account")

print("\n11. Mobile API")
r = requests.post(BASE + "/api/v1/login", json={"login": "9000009002", "password": "wrong"})
ok(r.status_code == 422, "wrong password rejected")
r = requests.post(BASE + "/api/v1/login", json={"login": "9000009002", "password": nurse_pw})
tok = r.json().get("token")
ok(tok and len(tok) > 40, "API login returns a token")
AH = {"Authorization": f"Bearer {tok}"}
ok(requests.get(BASE + "/api/v1/me", headers=AH).json()["duty"]["client"] == "Flow Test Family", "API /me returns the current duty")
r = requests.post(BASE + "/api/v1/location", headers=AH, json={"points": [{"lat": 11.26, "lng": 75.78, "accuracy": 8, "recorded_at": "2026-01-01T10:00:00Z"}, {"lat": 11.261, "lng": 75.781, "accuracy": 9}]})
ok(r.json().get("saved") == 2, "API accepts an offline batch of GPS points")
ok(requests.get(BASE + "/api/v1/me", headers={"Authorization": "Bearer bad"}).status_code == 401, "bad token rejected")

print("\n12. Reports, prints, files, audit, import")
r = owner.get(BASE + "/reports/profit-loss")
ok(r.status_code == 200 and "Tata Home Nursing" in r.text and "DearCare Academy" not in r.text.split("<main")[1].split("Workspace")[0], "Tata P&L shows only Tata books")
ok(owner.get(BASE + "/group").status_code == 200, "owner can still see all three side by side")
ok(owner.get(BASE + "/reports/branches").status_code == 200, "branch comparison renders")
ok(val("SELECT COUNT(*) FROM audit_logs WHERE subject_type='transactions' AND action='updated'") > 0, "audit trail records approvals")
for u in [f"/invoices/{inv['id']}/print", f"/transactions/{tx['id']}/print", f"/salaries/{sal['id']}/slip"]:
    ok(owner.get(BASE + u).status_code == 200, "print " + u)
ws(owner, 3)
ok(owner.get(BASE + f"/certificates/{cert['id']}/print").status_code == 200, "print certificate (Academy workspace)")
r = owner.get(BASE + f"/m/students/{stu}")
links = re.findall(r'href="(/files\?[^"]+)"', r.text)
ok(links, "private file link is signed")
if links:
    link = links[0].replace("&amp;", "&")
    ok(requests.get(BASE + link).status_code == 200, "signed file link opens (from R2)")
    ok(requests.get(BASE + re.sub(r"s=[0-9a-f]+", "s=bad", link)).status_code == 403, "tampered file link refused")
ws(owner, 1)
staff_json = open(os.environ["STAFF_JSON"], "rb").read() if os.environ.get("STAFF_JSON") else None
if staff_json:
    r = post(owner, "/import", {"type": "", "branch_id": KKD, "mode": "preview"}, files={"file": ("staff.json", io.BytesIO(staff_json), "application/json")})
    job = re.search(r"job=([a-f0-9-]+)", r.headers.get("location", ""))
    ok(job, "V1 staff file uploaded for import")
    tot = {"created": 0, "updated": 0, "skipped": 0, "errors": 0}
    off = 0
    while job:
        d = owner.post(BASE + "/import/chunk", data={"job": job.group(1), "offset": off, "mode": "preview"}, headers=H).json()
        for k in ("created", "updated", "skipped"): tot[k] += d[k]
        tot["errors"] += len(d["errors"]); off = d["next"]
        if off >= d["total"]: break
    before = val("SELECT COUNT(*) FROM staff_members")
    ok(tot["created"] + tot["updated"] + tot["skipped"] == 571 and tot["errors"] == 0, f"preview of real V1 staff file: {tot}")
    ok(val("SELECT COUNT(*) FROM staff_members") == before, "preview saved nothing")

print(f"\n{passed} passed, {failed} failed")
