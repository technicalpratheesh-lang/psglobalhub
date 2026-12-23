"""Assigned approvers, entry-only day book access, invoice list details and service invoices.
Fictitious data. Usage (fresh demo database): DEV_STATE=../devstate python3 tests/approvals_invoices_test.py"""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from flows_lib import BASE, H, one, q, val, ok, login, post, today, summary  # noqa: E402

own = login("owner@demo.test", "OwnerPass@123")
mgr, fin, rec = login("manager@demo.test"), login("finance@demo.test"), login("reception@demo.test")
get = lambda s, u: s.get(BASE + u, allow_redirects=False)
acc = val("SELECT id FROM accounts WHERE entity_id=1 LIMIT 1")
branch = val("SELECT branch_id FROM users WHERE email='reception@demo.test'")

def entry(s, who, amount):
    post(s, "/m/transactions", {"date": today(), "direction": "in", "category": "other_income", "amount": str(amount), "account_id": acc, "branch_id": branch, "mode": "cash", "party_name": who})
    return one("SELECT * FROM transactions WHERE party_name=?", who)

print("1. Entry-only day book")
other = entry(fin, "Demo Payer Finance", 911)
mine = entry(rec, "Demo Payer Reception", 222)
ok(mine and mine["status"] == "draft", "reception can feed the day book")
book = rec.get(BASE + "/m/transactions").text
ok("Demo Payer Reception" in book and "Demo Payer Finance" not in book, "and sees only their own entries")
ok("Demo Payer Finance" not in rec.get(BASE + "/m/transactions?export=csv").text, "also in the CSV")
ok(get(rec, f"/m/transactions/{other['id']}").status_code == 404 and get(rec, f"/transactions/{other['id']}/receipt").status_code == 404, "not another person's entry or receipt")
ok(get(rec, f"/transactions/{mine['id']}/receipt").status_code == 200, "own receipt prints")
for u in ["/daybook-check", "/reports/profit-loss", "/m/accounts", "/finance/approvals"]:
    ok(get(rec, u).status_code == 403, f"reception cannot open {u}")
home = rec.get(BASE + "/").text
ok("Received today" not in home and "Cash & bank" not in home and "Client outstanding" not in home, "no totals on the reception dashboard")

print("\n2. Only assigned staff approve")
ok(get(own, "/finance/controls").status_code == 200 and get(mgr, "/finance/controls").status_code == 403, "only the owner assigns approvers")
fin_id = val("SELECT id FROM users WHERE email='finance@demo.test'")
post(own, "/finance/approvers", {"money": str(fin_id)})
ok(post(mgr, f"/transactions/{mine['id']}/approve").status_code == 403, "an unassigned manager cannot approve")
ok(post(mgr, f"/transactions/{mine['id']}/reject").status_code == 403, "or reject")
ok(post(mgr, "/staff-approvals/worklog/bulk").status_code == 403, "or decide staff requests once none are assigned")
ok(f'action="/transactions/{mine["id"]}/approve"' not in mgr.get(BASE + "/finance/approvals").text, "no approve button for them")
post(fin, f"/transactions/{mine['id']}/approve")
ok(val("SELECT status FROM transactions WHERE id=?", mine["id"]) == "approved", "the assigned accountant approves")
post(own, f"/transactions/{other['id']}/approve")
ok(val("SELECT status FROM transactions WHERE id=?", other["id"]) == "approved", "the owner can always approve")

print("\n3. Service invoices")
cl = one("SELECT * FROM clients WHERE entity_id=1 ORDER BY id LIMIT 1")
staff = one("SELECT * FROM staff_members WHERE entity_id=1 ORDER BY id LIMIT 1")
form = own.get(BASE + "/invoices/service/new").text
ok("<select" in form and 'value="Injection — IM"' in form and "Type a new service" in form, "listed services are a real dropdown, plus typing a new one")
post(own, "/invoices/service", {"client_id": cl["id"], "invoice_date": today(), "due_on": today(), "staff_member_id": staff["id"], "period_start": today(), "period_end": today(),
     "item_name": ["Injection — IM", "Demo Leg Massage"], "item_qty": ["2", "1"], "item_rate": ["150", "400"]})
inv = one("SELECT * FROM invoices WHERE kind='service' ORDER BY id DESC LIMIT 1")
ok(inv and inv["amount"] == 700 and inv["staff_member_id"] == staff["id"] and inv["period_start"] == today(), "listed and typed services are saved with staff and dates")
ok("Demo Leg Massage" in own.get(BASE + "/invoices/service/new").text, "the typed service joins the list")

print("\n4. Invoice table and printed invoice")
lst = own.get(BASE + "/m/invoices").text
ok(all(x in lst for x in ["Client details", "Staff details", "Period of work", cl["name"], cl["client_code"], cl["phone"], staff["name"], staff["staff_code"], "Demo Leg Massage"]), "list shows client, staff, work and period")
ok(staff["name"] in own.get(BASE + f"/m/invoices?q={staff['staff_code']}").text, "search by staff code")
doc = own.get(BASE + f"/invoices/{inv['id']}/print").text
ok(all(x in doc for x in ["Client ID", "Care staff", staff["name"], "Period of work"]), "printed invoice has client, staff and period")
summary()
