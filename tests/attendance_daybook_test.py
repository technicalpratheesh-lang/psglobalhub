"""Present by default, Stop / Emergency exit, and the Daybook report (.md) import. Fictitious names, 90000xxxxx numbers only.
Usage: DEV_STATE=../devstate python3 tests/attendance_daybook_test.py"""
import os, re, sqlite3, sys
sys.path.insert(0, os.path.dirname(__file__))
from flows_lib import BASE, H, DBF, q, one, val, ok, login, post, loc_id, today, summary  # noqa: E402

T = today()
d = lambda n: val("SELECT date(?, ?)", T, f"{n} days")
owner = login("owner@demo.test", "OwnerPass@123")
mgr = login("manager@demo.test")
KKD = 1
cl = val("SELECT id FROM clients WHERE entity_id=1 AND status='active' ORDER BY id LIMIT 1")
mk = lambda n, ph: loc_id(post(mgr, "/m/staff", {"branch_id": KKD, "name": n, "phone": ph, "employment": "temporary", "status": "available", "verification": "verified", "daily_rate": "800", "gender": "female"}))
duty = lambda st, start: loc_id(post(mgr, "/m/duties", {"position": "Test carer 1", "branch_id": KKD, "client_id": cl, "staff_member_id": st, "shift": "day_12h", "start_date": start, "cycle_days": "28",
                                                        "client_rate": "1000", "staff_rate": "700", "status": "active", "auto_renew": "1", "billing_mode": "per_day"}))
marks = lambda a: {r["date"]: r for r in q("SELECT date, status, notes, office_verified FROM attendances WHERE assignment_id=?", a)}

print("1. Present by default")
s1 = mk("Default Present Nurse", "9000077001"); a1 = duty(s1, d(-9))
ok(a1 > 0, "duty created 9 days ago")
m = marks(a1)
ok(len(m) == 10 and all(x["status"] == "present" for x in m.values()), f"every day from the start to today is present ({len(m)} days)")
ok(all(x["notes"] == "Auto: present by default" and x["office_verified"] == 0 for x in m.values()), "marked as automatic")
post(mgr, f"/duties/{a1}/attendance", {"date": d(-3), "status": "absent", "leave_reason": "fever"})
board = mgr.get(BASE + "/attendance-board", headers=H).text
ok("End…" in board and "auto" in board and "present by default" in board, "attendance board shows auto marks, the rule and End… links")
ok(marks(a1)[d(-3)]["status"] == "absent", "an absent mark by the office stays (not overwritten)")
ok(val("SELECT COUNT(*) FROM attendances WHERE assignment_id=?", a1) == 10, "re-running adds no duplicates")
mgr.get(BASE + f"/m/duties/{a1}", headers=H)
ok(val("SELECT COUNT(*) FROM attendances WHERE assignment_id=? AND status='present'", a1) == 9, "9 present + 1 absent")

print("2. Stop duty")
page = mgr.get(BASE + f"/m/duties/{a1}", headers=H).text
ok("Stop duty" in page and "Emergency exit" in page and 'id="end"' in page, "duty page has Stop duty and Emergency exit")
r = post(mgr, f"/duties/{a1}/end", {"kind": "stop", "last_day": d(1)})
ok(val("SELECT status FROM assignments WHERE id=?", a1) == "active", "a last day in the future is refused")
r = post(mgr, f"/duties/{a1}/end", {"kind": "stop", "last_day": d(-2), "reason": "Family stopped the service"})
row = one("SELECT * FROM assignments WHERE id=?", a1)
ok(row["status"] == "completed" and row["end_date"] == d(-2) and row["auto_renew"] == 0 and row["stop_reason"].startswith("Stopped"), "duty ended on the last day, plan stopped")
m = marks(a1)
ok(d(-1) not in m and T not in m and m[d(-3)]["status"] == "absent" and m[d(-2)]["status"] == "present", "auto marks after the last day removed; office marks kept")
ok(val("SELECT status FROM staff_members WHERE id=?", s1) == "available", "staff is available again")
mgr.get(BASE + "/attendance-board", headers=H)
ok(val("SELECT COUNT(*) FROM attendances WHERE assignment_id=? AND date > ?", a1, d(-2)) == 0, "no new marks after the duty ended")

print("3. Emergency exit")
s2 = mk("Exit Test Nurse", "9000077002"); a2 = duty(s2, d(-5))
post(mgr, f"/duties/{a2}/end", {"kind": "emergency_exit", "last_day": d(-1)})
ok(val("SELECT status FROM assignments WHERE id=?", a2) == "active", "emergency exit needs a reason")
r = post(mgr, f"/duties/{a2}/end", {"kind": "emergency_exit", "last_day": d(-1), "reason": "Left without notice", "replace": "1"})
loc = r.headers.get("location", "")
ok("/m/duties/new?" in loc and f"client_id={cl}" in loc and f"start_date={T}" in loc, "goes straight to a replacement duty from the next day")
row = one("SELECT * FROM assignments WHERE id=?", a2)
ok(row["status"] == "completed" and row["end_date"] == d(-1) and "Emergency exit: Left without notice" in row["stop_reason"], "emergency exit recorded with the reason")
ok(T not in marks(a2), "no mark for days after the exit")
ok(val("SELECT level FROM alerts WHERE dedupe_key=?", f"exit-{a2}") == "critical", "critical alert for the office")
s3 = mk("Replacement Nurse", "9000077003")
a3 = loc_id(post(mgr, "/m/duties", {"position": "Test carer 2", "branch_id": KKD, "client_id": cl, "staff_member_id": s3, "shift": "day_12h", "start_date": T, "cycle_days": "28", "client_rate": "1000", "staff_rate": "700", "status": "active", "auto_renew": "1", "billing_mode": "per_day"}))
ok(a3 > 0 and marks(a3).get(T, {}).get("status") == "present", "replacement duty is present from its first day")

print("4. Daybook report import (.md)")
con = sqlite3.connect(DBF)
con.execute("DELETE FROM clients WHERE legacy_id IN ('9990','9991')"); con.execute("DELETE FROM staff_members WHERE legacy_id IN ('8880','8881','8882')")
con.execute("INSERT INTO clients (entity_id, branch_id, client_code, legacy_id, name, phone, status, kind) VALUES (1, 1, 'TST-CL-1', '9990', 'Testpayer Alpha', '9000077101', 'active', 'family')")
con.execute("INSERT INTO staff_members (entity_id, branch_id, staff_code, legacy_id, name, phone, status, verification, employment) VALUES (1, 1, 'TST-ST-1', '8880', 'Teststaff One', '9000077201', 'on_duty', 'pending', 'temporary')")
sid = con.execute("SELECT id FROM staff_members WHERE legacy_id='8880'").fetchone()[0]
con.execute("INSERT INTO advances (entity_id, branch_id, payee_type, payee_id, payee_name, date, amount, recovered, kind, notes) VALUES (1, 1, 'staff', ?, 'Teststaff One', ?, 3000, 0, 'advance', 'XL:9990:8880:x Staff advance for this duty (from duty sheet).')", (sid, d(-4)))
con.commit(); con.close()
D1, D2 = d(-4), d(-3)
HEAD = "| State | Business | Kind | Registered client / payee | Patient / client field | Reg no. | Amount ₹ | Payment type | Mode / bank | Duty | Start | End | Status | Ref | V1 transfer / reference | Profile / duty link | Cross approval | Notes | Record ID |\n" + "| --- " * 19 + "|\n"
row = lambda *c: "| " + " | ".join(c) + " |\n"
MD = f"""# Test owner review

## Final Tata accounts

| Date | Client receipts (₹) |
| --- | --- |
| {D1} | 1.00 |

## Full saved Daybook register (8 rows)

### {D1}

{HEAD}{row('final', 'Tata Home Nursing', 'Client Receipt', 'Testpayer Alpha', 'Patient X', '9990', '24,000.00', 'Service payment', 'UPI / IOB', 'Patient care', D1, d(23), '', '6340001', 'Transferred — TX-1', 'Pending', 'Office', '', 'tst-rec-1')}{row('final', 'Tata Home Nursing', 'Staff Payment', 'Teststaff One', 'Testpayer Alpha', '8880', '3,000.00', 'Salary advance', 'Office cash', 'Patient care', D1, d(23), '', '', 'Transferred — TX-2', 'Pending', 'Office', '', 'tst-adv-1')}{row('draft', 'Tata Home Nursing', 'Client Receipt', 'Testpayer Draft', '', '9991', '23,000.00', 'Service payment', 'UPI / IOB', '', '', '', '', '', '', '', '', '', 'tst-draft-1')}{row('final', '(not assigned)', 'Personal Expense', 'Some Shop', '', '', '213.00', '', 'UPI / SIB', '', '', '', '', '1341', 'Transferred — TX-3', 'Not required', '', 'personal', 'tst-pers-1')}

### {D2}

{HEAD}{row('final', 'Tata Home Nursing', 'Office Expense', 'Test Landlord', '', '', '11,000.00', '', 'Office cash', '', '', '', '', '', 'Transferred — TX-4', 'Not required', 'Office', 'Rent', 'tst-rent-1')}{row('final', 'Tata Home Nursing', 'Staff Payment', 'Newstaff Zeta', 'Testpayer Alpha', '8882', '1,500.00', 'Salary advance', 'UPI / SIB', 'Patient care', D2, d(24), '', '6711', 'Transferred — TX-5', 'Pending', 'Office', '', 'tst-adv-2')}{row('final', 'Tata Home Nursing', 'Client Receipt', 'Testpayer Alpha', 'Patient X', '9990', '24,000.00', 'Service payment', 'Office cash', 'Patient care', D2, d(24), '', '', 'Held — A matching payment already exists.', '', 'Office', '', 'tst-held-1')}{row('final', 'DearCare Services', 'Office Expense', 'Allowance', '', '', '300.00', '', 'Bank transfer / SIB', '', '', '', '', '6349', 'Held — DearCare entry retained separately', '', '', '', 'tst-dcs-1')}

## V1 daily recorded entries (0 rows)

| Date | Entry type |
| --- | --- |
"""
owner.get(BASE + "/workspace/1?to=/import", headers=H)
def up(mode):
    r = owner.post(BASE + "/import", data={"branch_id": KKD, "mode": mode}, files={"file": ("Tata_Complete_Data.md", MD.encode())}, headers=H, allow_redirects=False)
    job = re.search(r"job=([a-f0-9-]+)", r.headers.get("location", "")).group(1)
    return owner.post(BASE + "/import/chunk", data={"job": job, "offset": 0, "mode": mode, "size": 20}, headers=H).json()
before = val("SELECT COUNT(*) FROM transactions WHERE entity_id=1")
p = up("preview")
ok(p["entries"] == 5 and p["drafts"] == 1 and val("SELECT COUNT(*) FROM transactions WHERE entity_id=1") == before, f"preview: 5 Tata entries (1 held as draft), nothing saved ({p['entries']})")
errs = " | ".join(p["errors"])
ok("draft — not imported" in errs and "personal / unassigned" in errs and "belongs to DearCare Services" in errs, "draft, personal and DearCare rows listed and skipped")
p = up("import")
tx = {r["legacy_ref"]: r for r in q("SELECT * FROM transactions WHERE legacy_ref LIKE 'DB:tst-%'")}
ok(len(tx) == 5, f"5 entries saved ({len(tx)})")
rec = tx.get("DB:tst-rec-1", {})
ok(rec.get("status") == "approved" and rec.get("direction") == "in" and rec.get("category") == "client_receipt" and rec.get("party_type") == "client" and rec.get("amount") == 24000 and rec.get("date") == D1, "receipt: approved, linked to the client by old number, dated from the heading")
ok(rec.get("voucher_no", "").startswith("TATA-RV-") and rec.get("mode") == "upi" and rec.get("reference") == "6340001", "voucher number, UPI mode and bank reference kept")
ok(tx.get("DB:tst-rent-1", {}).get("category") == "rent", "office expense 'Rent' → Rent category")
ok(tx.get("DB:tst-held-1", {}).get("status") == "draft" and "HELD" in tx.get("DB:tst-held-1", {}).get("description", ""), "held receipt saved as a draft for approval")
adv = one("SELECT * FROM advances WHERE payee_id=? AND amount=3000", sid)
ok(val("SELECT COUNT(*) FROM advances WHERE payee_id=?", sid) == 1 and adv["transaction_id"] == tx["DB:tst-adv-1"]["id"] and tx["DB:tst-adv-1"]["link_type"] == "advance", "advance from the duty sheet linked to its payment, not added twice")
z = one("SELECT * FROM staff_members WHERE legacy_id='8882'")
ok(z and "Daybook" in (z["notes"] or "") and val("SELECT COUNT(*) FROM advances WHERE payee_id=? AND amount=1500 AND transaction_id IS NOT NULL", z["id"]) == 1, "unknown staff with an advance gets a staff record so the advance is recovered")
ok(val("SELECT COUNT(*) FROM accounts WHERE entity_id=1 AND name LIKE '%IOB%'") == 1, "bank account named in the report exists")
p = up("import")
ok(p["created"] == 0 and val("SELECT COUNT(*) FROM transactions WHERE legacy_ref LIKE 'DB:tst-%'") == 5 and val("SELECT COUNT(*) FROM staff_members WHERE legacy_id='8882'") == 1, "importing the same report again adds nothing")
ok(owner.get(BASE + "/finance/approvals", headers=H).status_code == 200, "approvals page opens with the held draft")
print("5. Nurse check-in and check-out, including a night shift")
s9 = mk("Night Shift Nurse", "9000077009")
a9 = loc_id(post(mgr, "/m/duties", {"position": "Night carer", "branch_id": KKD, "client_id": cl, "staff_member_id": s9, "shift": "night_12h", "start_date": d(-2), "cycle_days": "28", "client_rate": "1000", "staff_rate": "700", "status": "active", "auto_renew": "1", "billing_mode": "per_day"}))
post(mgr, f"/people/staff/{s9}/login")
pw = re.search(r"Temporary password: (Care@\d+)", mgr.get(BASE + "/", headers=H).text)
ok(pw is not None, "app login created for the nurse")
nurse = login("9000077009", pw.group(1))
att = lambda day: one("SELECT * FROM attendances WHERE assignment_id=? AND date=?", a9, day)
here = {"lat": "11.2590", "lng": "75.7805", "accuracy": "10"}
con = sqlite3.connect(DBF); con.execute("UPDATE clients SET lat=11.2590, lng=75.7805 WHERE id=?", (cl,)); con.commit(); con.close()  # shift check-in is locked to the home
post(nurse, "/field/check-out", here)
ok(att(T)["check_out_at"] is None, "no check-out without a check-in, even though the day is marked present")
con = sqlite3.connect(DBF)
con.execute("UPDATE attendances SET check_in_at=datetime('now','-10 hours') WHERE assignment_id=? AND date=?", (a9, d(-1))); con.commit(); con.close()
home = nurse.get(BASE + "/field", headers=H).text
btn = re.search(r'action="/field/check-out".*?<button[^>]*>', home, re.S).group(0)
ok("disabled" not in btn.split("<button")[1], "after midnight the check-out button still works")
post(nurse, "/field/check-out", here)
ok(att(d(-1))["check_out_at"] and att(T)["check_out_at"] is None, "it closes last night's check-in")
post(nurse, "/field/check-in", here)
ok(att(T)["check_in_at"], "check-in recorded for today")
post(nurse, "/field/check-out", here)
ok(att(T)["check_out_at"], "and checked out")

print("Day book: client name list")
with sqlite3.connect(DBF) as con:
    acc = con.execute("SELECT id FROM accounts WHERE entity_id=1 ORDER BY id LIMIT 1").fetchone()[0]
cname = val("SELECT name FROM clients WHERE id=?", cl)
page = mgr.get(BASE + "/m/transactions/new?direction=in", headers=H).text
ok('name="client_party_id"' in page and 'data-when="party_type=client"' in page and cname in page, "the form lists client names when the party type is Client")
base = {"branch_id": KKD, "date": T, "direction": "in", "category": "client_receipt", "amount": "1234", "account_id": acc, "mode": "upi", "party_type": "client", "client_party_id": cl, "party_name": ""}
tid = loc_id(post(mgr, "/m/transactions", base))
row = one("SELECT * FROM transactions WHERE id=?", tid)
ok(row["party_type"] == "client" and row["party_id"] == cl and row["party_name"] == cname, "entry is linked to the client and takes the name")
edit = mgr.get(BASE + f"/m/transactions/{tid}/edit", headers=H).text
ok(re.search(rf'<option value="{cl}" selected', edit) is not None, "the client is shown selected on edit")
post(mgr, f"/m/transactions/{tid}", {**base, "party_name": "Relative of client"})
row = one("SELECT * FROM transactions WHERE id=?", tid)
ok(row["party_id"] == cl and row["party_name"] == "Relative of client", "a typed payer name is kept")
post(mgr, f"/m/transactions/{tid}", {**base, "party_type": "vendor", "client_party_id": "", "party_name": "Test Vendor"})
row = one("SELECT * FROM transactions WHERE id=?", tid)
ok(row["party_type"] == "vendor" and row["party_id"] is None, "changing the party type removes the client link")
with sqlite3.connect(DBF) as con:
    eid, bid = con.execute("SELECT entity_id, id FROM branches WHERE entity_id != 1 ORDER BY id LIMIT 1").fetchone()
    other = con.execute("INSERT INTO clients (entity_id, branch_id, client_code, name, phone, status) VALUES (?,?,'TEST-OTHER-1','Other Business Client','9000077099','active')", (eid, bid)).lastrowid
n = val("SELECT COUNT(*) FROM transactions")
post(mgr, "/m/transactions", {**base, "client_party_id": other, "amount": "4321"})
ok(val("SELECT COUNT(*) FROM transactions") == n, "a client of another business is refused")

summary()
