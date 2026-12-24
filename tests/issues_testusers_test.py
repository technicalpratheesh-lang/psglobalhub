"""Error & warning log, removing test logins, day book filters. Fictitious data.
Usage (fresh demo database): DEV_STATE=../devstate python3 tests/issues_testusers_test.py"""
import sqlite3, os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
from flows_lib import DBF, BASE, H, one, q, val, ok, login, post, today, summary  # noqa: E402
import requests

own = login("owner@demo.test", "OwnerPass@123")
mgr, rec = login("manager@demo.test"), login("reception@demo.test")
get = lambda s, u: s.get(BASE + u, allow_redirects=False)
acc = val("SELECT id FROM accounts WHERE entity_id=1 LIMIT 1")
branch = val("SELECT branch_id FROM users WHERE email='manager@demo.test'")

print("1. Errors and warnings are logged")
duty = one("SELECT * FROM assignments WHERE status='active' AND entity_id=1 ORDER BY id LIMIT 1")
d = {k: duty[k] for k in ["client_id", "staff_member_id", "shift", "start_date", "cycle_days", "status", "branch_id", "billing_mode", "client_cycle_basis", "service_type", "client_rate", "staff_rate"] if duty[k] is not None}
ok(post(mgr, "/m/duties", d).status_code == 422, "a duplicate duty is refused")
time.sleep(0.5)
x = one("SELECT * FROM issue_log WHERE source='entry' AND path='/m/duties'")
ok(x and x["kind"] == "error" and x["status"] == "open" and "duplicate" in x["message"].lower(), "and logged as a live error")
page = own.get(BASE + "/issues").text
ok(all(s in page for s in ["duplicate", "Demo Branch Manager", "Mark fixed", "Live"]), "owner sees it with who entered it")
ok(get(mgr, "/issues").status_code == 403, "only the owner opens the log")
post(own, f"/issues/{x['id']}/fixed", {"note": "Told the manager"})
ok(val("SELECT status FROM issue_log WHERE id=?", x["id"]) == "fixed", "can be marked fixed")
post(mgr, "/m/duties", d); time.sleep(0.5)
ok(val("SELECT status FROM issue_log WHERE id=?", x["id"]) == "open", "happening again makes it live again")
entry = {"date": today(), "direction": "in", "category": "other_income", "amount": "0", "account_id": acc, "branch_id": branch, "party_name": "Demo Zero"}
post(mgr, "/m/transactions", entry); time.sleep(0.5)
ok(val("SELECT status FROM issue_log WHERE path='/m/transactions' AND source='entry'") == "open", "a refused day book entry is logged")
post(mgr, "/m/transactions", {**entry, "amount": "77"}); time.sleep(0.5)
ok(val("SELECT status FROM issue_log WHERE path='/m/transactions' AND source='entry'") == "fixed", "saving it correctly turns it Fixed")

print("2. Duplicates found in the records")
post(mgr, "/m/transactions", {**entry, "amount": "77", "allow_duplicate": "1"})
ids = [r["id"] for r in q("SELECT id FROM transactions WHERE party_name='Demo Zero'")]
ok(len(ids) == 2, "two identical entries exist")
own.get(BASE + "/issues")
c = one("SELECT * FROM issue_log WHERE source='check' AND message LIKE '%Demo Zero%'")
ok(c and c["status"] == "open", "found as a possible double entry")
post(own, f"/transactions/{ids[1]}/reject")
own.get(BASE + "/issues")
ok(val("SELECT status FROM issue_log WHERE id=?", c["id"]) == "fixed", "Fixed by itself once the record is corrected")

print("3. Day book filters")
post(mgr, "/m/transactions", {**entry, "direction": "out", "category": "staff_salary", "amount": "4321", "party_name": "Demo Salary Payee"})
book = lambda s, qs: s.get(BASE + "/m/transactions?" + qs).text
ok("Demo Salary Payee" in book(mgr, "group=salary") and "Demo Zero" not in book(mgr, "group=salary"), "salary filter")
ok("Demo Salary Payee" not in book(mgr, "direction=in") and "Demo Salary Payee" in book(mgr, "direction=out"), "payment in / payment out")
ok("Demo Salary Payee" not in book(mgr, "from=2020-01-01&to=2020-01-31"), "date range")
ok('name="from"' in book(mgr, "") and "Office payments" in book(mgr, "") and "₹4,321" in book(mgr, "group=salary&direction=out"), "date boxes, buttons and totals on screen")
ok('class="card p-2"' not in book(rec, ""), "no totals for someone who only enters")

print("4. Removing test users")
ok(get(mgr, "/settings/test-users").status_code == 403, "owner only")
ok("Demo Reception" in own.get(BASE + "/settings/test-users").text, "test logins are listed")
rid = val("SELECT id FROM users WHERE email='reception@demo.test'")
unused = val("SELECT id FROM users WHERE role='nurse' AND last_login_at IS NULL ORDER BY id DESC LIMIT 1")
owner_id = val("SELECT id FROM users WHERE email='owner@demo.test'")
post(own, "/settings/test-users", {"id": [str(rid)]})
ok(val("SELECT is_active FROM users WHERE id=?", rid) == 1, "nothing happens without typing REMOVE")
post(own, "/settings/test-users", {"id": [str(rid), str(unused), str(owner_id)], "confirm": "REMOVE"})
ok(val("SELECT removed_at FROM users WHERE id=?", rid) and get(rec, "/").status_code in (302, 401), "a used login is switched off and signed out")
ok(requests.post(BASE + "/login", data={"login": "reception@demo.test", "password": "Demo@1234"}, headers=H, allow_redirects=False).status_code != 302, "and cannot sign in again")
ok("Demo Reception" not in own.get(BASE + "/m/users").text, "and leaves the user list")
ok(val("SELECT COUNT(*) FROM users WHERE id=? AND removed_at IS NULL", unused) == 0, "an unused login is removed too")
ok(val("SELECT is_active FROM users WHERE id=?", owner_id) == 1, "the owner can never be removed")
print("5. Voucher and staff payment history")
st = one("SELECT * FROM staff_members WHERE entity_id=1 AND status!='inactive' AND (SELECT COUNT(*) FROM transactions WHERE party_type='staff' AND party_id=staff_members.id)=0 ORDER BY id LIMIT 1")
adv = {**entry, "direction": "out", "category": "staff_advance", "amount": "100", "party_name": "", "staff_id": st["id"], "paid_time": "01:48", "mode": "upi", "reference": "DEMOUTR100", "description": "Demo advance note"}
post(mgr, "/m/transactions", adv)
tx = one("SELECT * FROM transactions WHERE reference='DEMOUTR100'")
ok(tx and tx["party_type"] == "staff" and tx["party_id"] == st["id"] and tx["party_name"] == st["name"] and tx["paid_time"] == "01:48", "day book entry links the staff member and keeps the time")
v = mgr.get(BASE + f"/transactions/{tx['id']}/print").text
ok(v.index("Payment purpose") < v.index("Paid to") and "Paid by" in v, "purpose comes first, then paid to and paid by")
ok(all(s in v for s in ["01:48 AM", st["staff_code"], "Total advances to date", "Department", "Subcategory", "DEMOUTR100"]), "time, staff ID, advance total and bank details are separate fields")
ok("Office / cross check pending" in v and "MD / final approval pending" in v and "Entry by Demo Branch Manager" in v, "approval steps with who entered")
ok("size:A5 landscape" in v and "logo-tata-white" in v and 'class="amtbox"' in v, "A5 landscape, business logo and highlighted amount")
post(own, f"/transactions/{tx['id']}/approve")
ok("MD / final approval done" in own.get(BASE + f"/transactions/{tx['id']}/print").text, "approval shows once given")
p = mgr.get(BASE + f"/m/staff/{st['id']}").text
ok("Payments to this staff member" in p and tx["voucher_no"] in p, "the staff profile lists it with the total")
print("6. Attachments, old staff numbers and business colours")
con = sqlite3.connect(DBF); con.execute("UPDATE staff_members SET legacy_id='1042' WHERE id=?", (st["id"],)); con.commit(); con.close()
f = mgr.get(BASE + "/m/transactions/new").text
ok('data-scan="1"' in f and "/vendor/docscan.js" in f, "the proof box reads details from the chosen file")
ok(all(mgr.get(BASE + "/vendor/ocr/" + n).status_code == 200 for n in ("tesseract.min.js", "pdf.min.mjs", "eng.traineddata.gz")), "the reader is served by the app itself")
post(mgr, "/m/transactions", {**adv, "reference": "DEMOATT1", "amount": "101", "allow_duplicate": "1"}, files={"attachment_key": ("proof.png", b"\x89PNG\r\n\x1a\n" + b"0" * 200, "image/png")})
ok('data-preview="image"' in book(mgr, ""), "the day book has a Preview link for the attachment")
ok("Old #1042" in book(mgr, ""), "old staff number in the day book table")
v = mgr.get(BASE + f"/transactions/{tx['id']}/print").text
ok('class="who"' in v and "Old #1042" in v, "staff name highlighted with the old number")
dcs = val("SELECT id FROM entities WHERE code='DCS'")
con = sqlite3.connect(DBF)
con.execute("UPDATE transactions SET entity_id=?, branch_id=(SELECT id FROM branches WHERE entity_id=? LIMIT 1) WHERE reference='DEMOATT1'", (dcs, dcs)); con.commit(); con.close()
own.cookies.set("ch_ws", str(dcs))
r = own.get(BASE + f"/transactions/{val('SELECT id FROM transactions WHERE reference=?', 'DEMOATT1')}/print")
ok(r.status_code == 200 and "#c46200" in r.text and "#24476b" not in r.text and "#b8c4d6" not in r.text, "DearCare Services voucher uses orange, no blue")
summary()
