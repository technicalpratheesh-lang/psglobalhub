"""Engineer priority checklist (20/12/2026): separate client billing date, duty hold → activate, history tab, two-step
approval, bank reconciliation, commission & GST, agreements, biodata, management dashboard, client page, migration
workbook import (synthetic, fictitious data). Usage: DEV_STATE=../devstate python3 tests/priority_test.py"""
import io, os, sys, sqlite3
sys.path.insert(0, os.path.dirname(__file__))
from flows_lib import BASE, H, DBF, q, one, val, ok, login, post, today, summary  # noqa: E402
import requests
from datetime import date, timedelta

T = today()
d = lambda n: (date.fromisoformat(T) + timedelta(days=n)).isoformat()
owner = login("owner@demo.test", "OwnerPass@123")
mgr, fin = login("manager@demo.test"), login("finance@demo.test")
pub = requests.Session()
def sql(s, *p):
    con = sqlite3.connect(DBF); con.execute(s, p); con.commit(); con.close()

print("1. Separate client billing and staff salary dates")
cl = one("SELECT * FROM clients WHERE entity_id=1 ORDER BY id LIMIT 1")
st = one("SELECT * FROM staff_members WHERE entity_id=1 AND branch_id=? AND approval='approved' AND staff_type='nurse' ORDER BY id LIMIT 1", cl["branch_id"])
sql("UPDATE assignments SET status='completed', end_date=? WHERE client_id=? AND status='active'", d(-60), cl["id"])
sql("UPDATE assignments SET status='completed', end_date=? WHERE staff_member_id=? AND status='active'", d(-60), st["id"])
sql("UPDATE staff_members SET status='available' WHERE id=?", st["id"])
r = post(mgr, "/m/duties", {"client_id": cl["id"], "staff_member_id": st["id"], "shift": "24h", "start_date": d(-40), "bill_start_date": d(-50), "client_cycle_basis": "calendar", "cycle_days": "28",
                            "client_rate": "", "staff_rate": "750", "billing_mode": "fixed", "plan_amount": "28000", "status": "active", "auto_renew": "1", "branch_id": cl["branch_id"]})
du = one("SELECT * FROM assignments WHERE client_id=? AND staff_member_id=? ORDER BY id DESC LIMIT 1", cl["id"], st["id"])
ok(du and du["bill_start_date"] == d(-50) and du["start_date"] == d(-40), "duty saved with its own client billing start")
page = mgr.get(BASE + f"/m/duties/{du['id']}").text
ok("Client billing cycles" in page and "billed here from" in page and "Client billing cycle" in page, "duty page shows client billing cycles separately from salary cycles")
r = post(fin, f"/duties/{du['id']}/generate/invoice", {"start": d(-50)})
inv = one("SELECT * FROM invoices WHERE assignment_id=? AND period_start=?", du["id"], d(-50))
ok(inv and inv["period_end"] == d(-23) and abs(inv["amount"] - round(28000 * 18 / 28, 2)) < 1 and inv["due_on"] == d(-22), "first client bill: day 1–28 of the client cycle, pro-rated from the duty start, due on day 29")
post(fin, f"/duties/{du['id']}/generate/salary", {"start": d(-40)})
sal = one("SELECT * FROM salaries WHERE assignment_id=? AND period_start=?", du["id"], d(-40))
ok(sal and sal["period_end"] == d(-13) and sal["due_on"] == d(-12), "staff salary on its own 28-day cycle, payable on day 29")
r = post(mgr, f"/m/duties/{du['id']}/edit", {**{k: du[k] for k in ['client_id', 'staff_member_id', 'shift', 'start_date', 'cycle_days', 'staff_rate', 'billing_mode', 'plan_amount', 'status', 'branch_id', 'client_cycle_basis']}, "bill_start_date": d(-10), "auto_renew": "1"})
ok(val("SELECT bill_start_date FROM assignments WHERE id=?", du["id"]) == d(-50), "billing start after the duty start is refused")

print("\n2. Duty on hold → verified & active; Active / Hold / History")
cl2 = one("SELECT * FROM clients WHERE entity_id=1 AND id != ? AND branch_id=? ORDER BY id DESC LIMIT 1", cl["id"], cl["branch_id"])
st2 = one("SELECT * FROM staff_members WHERE entity_id=1 AND id != ? AND branch_id=? AND approval='approved' AND staff_type='nurse' ORDER BY id DESC LIMIT 1", st["id"], cl["branch_id"])
sql("UPDATE assignments SET status='completed', end_date=? WHERE (client_id=? OR staff_member_id=?) AND status='active'", d(-30), cl2["id"], st2["id"])
sql("UPDATE staff_members SET status='available' WHERE id=?", st2["id"])
post(mgr, "/m/duties", {"client_id": cl2["id"], "staff_member_id": st2["id"], "shift": "24h", "start_date": d(-5), "cycle_days": "28", "client_rate": "1000", "staff_rate": "700", "billing_mode": "per_day", "status": "hold", "branch_id": cl2["branch_id"]})
h = one("SELECT * FROM assignments WHERE client_id=? AND staff_member_id=? ORDER BY id DESC LIMIT 1", cl2["id"], st2["id"])
ok(h["status"] == "hold" and h["hold_reason"], "duty saved on hold with a reason")
mgr.get(BASE + f"/m/duties/{h['id']}")
ok(val("SELECT COUNT(*) FROM attendances WHERE assignment_id=?", h["id"]) == 0, "no attendance while on hold")
lst = mgr.get(BASE + "/m/duties?view=hold").text
ok(h["duty_code"] in lst and "History (ended)" in lst, "On hold tab lists it; History tab offered")
ok(h["duty_code"] not in mgr.get(BASE + "/m/duties?view=history").text, "not in history")
post(mgr, f"/duties/{h['id']}/activate")
ok(val("SELECT status FROM assignments WHERE id=?", h["id"]) == "active" and val("SELECT COUNT(*) FROM attendances WHERE assignment_id=?", h["id"]) >= 5, "verified → active, attendance marked from its start")

print("\n3. Two-step approval (entry → office check → MD)")
acc = val("SELECT id FROM accounts WHERE entity_id=1 AND type='cash'")
post(owner, "/finance/controls", {"entity_id": 1, "on": "1"})
ok(val("SELECT value FROM app_settings WHERE key='two_step:1'") == "1", "owner switches on two-step approval")
post(fin, "/m/transactions", {"branch_id": 1, "account_id": acc, "date": T, "direction": "out", "category": "office_expense", "amount": "321", "mode": "cash", "party_name": "Test Stationers", "description": "two-step test"})
tx = one("SELECT * FROM transactions WHERE amount=321 AND description='two-step test'")
post(mgr, f"/transactions/{tx['id']}/approve")
ok(val("SELECT status FROM transactions WHERE id=?", tx["id"]) == "draft", "manager cannot approve before the office check")
post(owner, f"/transactions/{tx['id']}/approve")
ok(val("SELECT status FROM transactions WHERE id=?", tx["id"]) == "draft", "even the MD cannot approve before the office check")
post(mgr, f"/transactions/{tx['id']}/check")
ok(val("SELECT office_checked_by FROM transactions WHERE id=?", tx["id"]), "office check by another person")
post(mgr, f"/transactions/{tx['id']}/approve")
ok(val("SELECT status FROM transactions WHERE id=?", tx["id"]) == "draft", "office staff cannot give the final approval")
post(owner, f"/transactions/{tx['id']}/approve")
ok(val("SELECT status FROM transactions WHERE id=?", tx["id"]) == "approved", "MD approves → posted")
ok("Two-step approval is on" in fin.get(BASE + "/finance/approvals").text, "approvals page shows the rule")
post(owner, "/finance/controls", {"entity_id": 1, "on": "0"})

print("\n4. Bank & cash reconciliation")
bal = val("SELECT opening_balance FROM accounts WHERE id=?", acc)
post(fin, f"/reconcile/{acc}", {"as_of": T, "actual": "1234567", "evidence": "cash count"})
rc = one("SELECT * FROM account_reconciliations WHERE account_id=? ORDER BY id DESC LIMIT 1", acc)
ok(rc and rc["actual_balance"] == 1234567 and abs(rc["difference"] - (1234567 - rc["book_balance"])) < 0.01, "actual vs book balance saved with the difference")
ok("difference" in fin.get(BASE + "/reconcile").text and val("SELECT COUNT(*) FROM alerts WHERE type='reconcile'") >= 1, "difference shown and alerted")

print("\n5. Commission & GST, management dashboard")
cm = owner.get(BASE + f"/reports/commission?from={d(-60)}&to={T}").text
ok("Commission" in cm and du["duty_code"] in cm and "GST on commission" in cm, "commission report separates collections, staff payable and commission")
mg = owner.get(BASE + "/management").text
ok(all(k in mg for k in ["Client collections", "Commission", "Office expenses", "Client payments pending", "Recruitment", "By business"]), "management dashboard")
ok(mgr.get(BASE + "/management", allow_redirects=False).status_code in (302, 403), "management dashboard is owner / MD only")

print("\n6. Agreements")
post(mgr, f"/duties/{du['id']}/agreement", {"kind": "client"})
ag = one("SELECT * FROM agreements WHERE assignment_id=? AND kind='client'", du["id"])
ok(ag and ag["status"] == "sent" and "₹28,000" in ag["body"] and "day 29" in ag["body"], "personalised client agreement created")
pg = pub.get(BASE + f"/a/{ag['token']}")
ok(pg.status_code == 200 and "Accept agreement" in pg.text and "noindex" in pg.headers.get("X-Robots-Tag", ""), "client opens the link")
pub.post(BASE + f"/a/{ag['token']}", data={"name": "Test Family Member"}, headers=H)
ok(val("SELECT status FROM agreements WHERE id=?", ag["id"]) == "sent", "acceptance needs the tick box")
pub.post(BASE + f"/a/{ag['token']}", data={"agree": "1", "name": "Test Family Member"}, headers=H)
a2 = one("SELECT * FROM agreements WHERE id=?", ag["id"])
ok(a2["status"] == "accepted" and a2["signed_name"] == "Test Family Member" and a2["signed_at"], "accepted online with name, time and IP kept")
ok("Accepted online" in mgr.get(BASE + f"/agreements/{ag['id']}").text and "Print" in mgr.get(BASE + f"/agreements/{ag['id']}").text, "signed copy kept, printable as PDF")
post(mgr, f"/duties/{du['id']}/agreement", {"kind": "staff"})
sa = one("SELECT * FROM agreements WHERE assignment_id=? AND kind='staff'", du["id"])
ok(sa and "₹750 per day" in sa["body"], "staff placement agreement with pay")

print("\n7. Staff biodata")
bp = mgr.get(BASE + f"/staff/{st['id']}/biodata").text
tk = val("SELECT bio_token FROM staff_members WHERE id=?", st["id"])
ok(tk and "WhatsApp" in bp and st["name"] in bp, "office makes a shareable biodata link")
b = pub.get(BASE + f"/bio/{tk}")
ok(b.status_code == 200 and st["name"] in b.text and (st["phone"] or "NOPHONE") not in b.text, "public biodata shows the profile, not the phone number")
post(mgr, f"/staff/{st['id']}/biodata/new-link")
ok(pub.get(BASE + f"/bio/{tk}").status_code == 404, "old link stops after a new one is made")

print("\n8. Client's own page")
from urllib.parse import urlparse
mgr.get(BASE + f"/clients/{cl['id']}/statement")
ctk = val("SELECT statement_token FROM clients WHERE id=?", cl["id"])
cp = pub.get(BASE + f"/s/{ctk}").text
ok("Your care" in cp and st["name"] in cp and "accepted" in cp and "Outstanding" in cp, "client sees own care, staff, agreement and account")
other = one("SELECT name FROM clients WHERE entity_id=1 AND id != ? ORDER BY id LIMIT 1", cl["id"])
ok(other["name"] not in cp, "no other client's data")

print("\n9. Migration workbook (synthetic)")
import openpyxl
wb = openpyxl.Workbook(); wb.remove(wb.active)
ws = wb.create_sheet("Office duties"); ws.append([]); ws.append(["", "Office duties"]); ws.append([])
ws.append(["", "Client", "Staff", "Old staff reg.", "Old client reg.", "Client locality", "Client phone", "Staff phone", "Client start", "Client end", "Client day 29", "Staff start", "Staff end", "Staff salary day 29", "Repeat (source)", "Service", "Shift", "Basis", "Client charge ₹", "Staff pay ₹", "Commission ₹", "Advance (source) ₹", "Received (source) ₹", "Balance (source) ₹", "Source duty status", "Existing duty code", "Client code", "Staff code", "Date follow-up", "Match notes", "Payment note", "Phone check", "Source row", "Migration action"])
ws.append(["", "Migr Client One", "Migr Staff One", "99001", "88001", "Testplace", "9000077001", "9000077002", d(-20), d(7), d(8), d(-10), d(17), d(18), "No", "Home Nursing", "24h live-in", "Per cycle", 24000, 21000, 3000, 500, 0, 24000, "Pending profile review", "", "", "", "", "Check", "", "No match", "1", "Check"])
ws.append(["", "Migr Client Two", "Migr Staff Two", "99002", "88002", "Testplace", "9000077003", "", d(-5), d(22), d(23), d(-5), d(22), d(23), "No", "Home Maid / Housekeeping", "24h live-in", "Per cycle", 23000, 20000, 3000, 0, 0, 23000, "Pending profile review", "", "", "", "", "", "", "Office staff phone missing", "2", "Check"])
tx = wb.create_sheet("Transactions"); tx.append([]); tx.append(["", "Transactions"]); tx.append([])
heads = ["Date", "Migration action", "Entity for review", "Daybook state", "Entry kind", "Payment type", "Registered client / staff / party", "Payment name", "Related client / staff field", "Old staff reg.", "Old client reg.", "Amount (₹)", "Mode", "Bank", "Payment reference", "Recorded period start", "Recorded period end", "Duty status (source)", "Duty type", "Hours", "Staff category", "Client location", "Related staff name", "Beneficiary", "Notes", "V1 transfer status", "V1 reference", "Profile/duty link", "Transfer reason", "Cross-approved by", "Prepared by", "Contra from", "Contra to", "Daybook record ID"]
tx.append([""] + heads)
row = lambda **k: [""] + [k.get(h, "") for h in heads]
tx.append(row(**{"Date": d(-3), "Entity for review": "Tata Home Nursing", "Daybook state": "final", "Entry kind": "Client Receipt", "Payment type": "Service payment", "Registered client / staff / party": "Migr Client One", "Old client reg.": "88001", "Amount (₹)": 24000, "Mode": "UPI", "Bank": "IOB", "Payment reference": "UTR-MIG-1", "Daybook record ID": "mig-test-1"}))
tx.append(row(**{"Date": d(-3), "Entity for review": "Tata Home Nursing", "Daybook state": "final", "Entry kind": "Staff Payment", "Payment type": "Salary advance", "Registered client / staff / party": "Migr Staff One", "Old staff reg.": "99001", "Amount (₹)": 500, "Mode": "Office cash", "Daybook record ID": "mig-test-2"}))
tx.append(row(**{"Date": d(-2), "Entity for review": "Tata Home Nursing", "Daybook state": "draft", "Entry kind": "Office Expense", "Registered client / staff / party": "Test Shop", "Amount (₹)": 99, "Mode": "Office cash", "Daybook record ID": "mig-test-3"}))
tx.append(row(**{"Date": d(-2), "Entity for review": "Entity to verify", "Daybook state": "final", "Entry kind": "Contra", "Payment type": "Account transfer", "Registered client / staff / party": "IOB → SIB", "Amount (₹)": 1500, "Mode": "Bank transfer", "Bank": "Contra", "Contra from": "IOB Bank", "Contra to": "SIB Bank", "Daybook record ID": "mig-test-4"}))
tx.append(row(**{"Date": d(-1), "Entity for review": "Personal (owner only)", "Daybook state": "final", "Entry kind": "Personal Expense", "Registered client / staff / party": "Owner", "Amount (₹)": 777, "Mode": "UPI", "Daybook record ID": "mig-test-5"}))
buf = io.BytesIO(); wb.save(buf)
def upload(mode):
    r = owner.post(BASE + "/import", data={"branch_id": 1, "mode": mode}, files={"file": ("migration.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}, headers=H, allow_redirects=False)
    import re as _re
    job = _re.search(r"job=([a-f0-9-]+)", r.headers.get("Location", "")).group(1)
    return owner.post(BASE + "/import/chunk", data={"job": job, "offset": 0, "mode": mode}, headers=H).json()
pv = upload("preview")
ok(pv["label"].startswith("Migration register") and pv["duties"] == 2 and pv["entries"] == 4, "workbook recognised: 2 office duties, 4 Daybook entries (receipt, advance, contra out + in)")
ok(val("SELECT COUNT(*) FROM clients WHERE legacy_id='88001'") == 0, "preview writes nothing")
res = upload("import")
mig = q("SELECT a.status, a.bill_start_date, a.start_date, a.plan_amount, a.billing_mode FROM assignments a JOIN clients c ON c.id=a.client_id WHERE c.legacy_id IN ('88001','88002') ORDER BY c.legacy_id")
ok(len(mig) == 2 and all(x["status"] == "hold" for x in mig), "office duties come in ON HOLD for verification")
ok(mig[0]["bill_start_date"] == d(-20) and mig[0]["start_date"] == d(-10) and mig[1]["bill_start_date"] is None, "client start kept as the billing date when it differs from the staff start")
ok(val("SELECT status FROM transactions WHERE legacy_ref='DB:mig-test-1'") == "approved" and val("SELECT party_id FROM transactions WHERE legacy_ref='DB:mig-test-1'"), "final receipt loaded and linked to the client by old reg. no.")
ok(val("SELECT COUNT(*) FROM transactions WHERE legacy_ref='DB:mig-test-3'") == 0 and val("SELECT COUNT(*) FROM transactions WHERE legacy_ref='DB:mig-test-5'") == 0, "draft and personal rows not loaded")
ok(val("SELECT COUNT(*) FROM transactions WHERE legacy_ref LIKE 'DB:mig-test-4:%' AND status='draft'") == 2, "contra saved as two drafts (out + in) for approval")
adv = val("SELECT COUNT(*) FROM advances WHERE payee_name='Migr Staff One'")
ok(adv == 1, "advance from the duty sheet and the Daybook payment counted once")
again = upload("import")
ok(again["created"] == 0, "re-importing the same workbook adds nothing")
ok(any("Office staff phone missing" in e or "no staff phone" in e for e in res["errors"]), "missing data reported (no staff phone)")
summary()
