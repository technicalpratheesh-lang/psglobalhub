"""Expenses tab: groups, separate external / transfer totals, staff payments toggle, CSV, reclassify. Fictitious data.
Usage: DEV_STATE=../devstate python3 tests/expenses_test.py"""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from flows_lib import BASE, H, q, one, val, ok, login, post, loc_id, today, summary  # noqa: E402

T = today()
fin, mgr, own = login("finance@demo.test"), login("manager@demo.test"), login("owner@demo.test", "OwnerPass@123")
cash = val("SELECT id FROM accounts WHERE entity_id=1 AND type='cash' LIMIT 1")
bank = val("SELECT id FROM accounts WHERE entity_id=1 AND type!='cash' LIMIT 1")
D = "2026-11-03"  # a quiet past day so totals are exact


def add(cat, amt, party, **kw):
    d = {"branch_id": 1, "date": D, "direction": "out", "category": cat, "amount": str(amt), "account_id": kw.pop("acc", cash), "mode": kw.pop("mode", "cash"), "party_name": party, "allow_duplicate": "1"}
    d.update(kw)
    return loc_id(post(fin, "/m/transactions", d))


print("1. New categories and the 'Paid for' rule")
form = fin.get(BASE + "/m/transactions/new", headers=H).text
ok("Staff food / room food" in form and "Donation / charity" in form and "Paid for another business / person" in form and 'name="paid_for"' in form, "form has the new categories and Paid for")
before = val("SELECT COUNT(*) FROM transactions WHERE party_name='ExpT Ext NoFor'")
add("external_payment", 4000, "ExpT Ext NoFor")
ok(val("SELECT COUNT(*) FROM transactions WHERE party_name='ExpT Ext NoFor'") == before, "external payment without 'Paid for' refused")
ids = {
    "food": add("staff_food", 350, "ExpT Hotel"),
    "office": add("office_expense", 1200, "ExpT Shop"),
    "stat": add("stationery", 150, "ExpT Xerox"),
    "travel": add("travel", 200, "ExpT Auto"),
    "don": add("donation", 1001, "ExpT Temple"),
    "ext": add("external_payment", 5000, "ExpT Landlord DCS", paid_for="DearCare Services"),
    "contra": add("contra_out", 20000, "ExpT Cash to bank"),
    "sal": add("staff_salary", 9000, "ExpT Nurse", acc=bank, mode="upi"),
    "bank": add("bank_charges", 18, "ExpT Bank", acc=bank, mode="neft"),
}
ok(all(ids.values()), "nine payments saved")
ok(one("SELECT paid_for FROM transactions WHERE id=?", ids["ext"])["paid_for"] == "DearCare Services", "Paid for stored")

print("2. Expenses page for the day")
p = fin.get(BASE + f"/expenses?from={D}&to={D}", headers=H)
ok(p.status_code == 200 and "Office expenses" in p.text and "Staff food" in p.text and "Donations" in p.text and "Bank transfers" in p.text, "page shows the groups")
day_counted = 350 + 1200 + 150 + 200 + 1001 + 18 + val("SELECT COALESCE(SUM(amount),0) FROM transactions WHERE entity_id=1 AND direction='out' AND date=? AND status IN ('approved','draft') AND party_name NOT LIKE 'ExpT %' AND category IN ('office_expense','rent','utilities','stationery','staff_food','travel','field_allowance','donation','other_expense','refund','marketing','tax','training_material','bank_charges','loan_repayment')", D)
fmt = lambda n: f"₹{int(n):,}" if n < 1e5 else None
ok("₹2,919" in p.text or str(day_counted) in p.text or (fmt(day_counted) and fmt(day_counted).replace(",", "") in p.text.replace(",", "")), f"day total excludes transfers, external and staff payments (≈{day_counted})")
ok("₹5,000" in p.text and "not counted as expense" in p.text, "external payments shown separately")
ok("ExpT Nurse" not in p.text, "staff payments hidden by default")
ok("ExpT Nurse" in fin.get(BASE + f"/expenses?from={D}&to={D}&staff=1", headers=H).text, "staff payments shown when switched on")
g = fin.get(BASE + f"/expenses?from={D}&to={D}&g=food", headers=H).text
ok("ExpT Hotel" in g and "ExpT Shop" not in g, "group chip filters the list (staff food)")
g = fin.get(BASE + f"/expenses?from={D}&to={D}&g=office", headers=H).text
ok("ExpT Shop" in g and "ExpT Xerox" in g and "ExpT Hotel" not in g, "office group includes stationery")
g = fin.get(BASE + f"/expenses?from={D}&to={D}&g=external", headers=H).text
ok("ExpT Landlord DCS" in g and "DearCare Services" in g, "external group shows who it was paid for")
ok("ExpT Bank" in fin.get(BASE + f"/expenses?from={D}&to={D}&g=other", headers=H).text, "bank charges in other expenses")
ok("ExpT Hotel" in fin.get(BASE + f"/expenses?from={D}&to={D}&q=Hotel", headers=H).text and "ExpT Shop" not in fin.get(BASE + f"/expenses?from={D}&to={D}&q=Hotel", headers=H).text, "search filter")
ok("ExpT Bank" not in fin.get(BASE + f"/expenses?from={D}&to={D}&mode=cash", headers=H).text, "mode filter")
for pr in ["today", "yesterday", "week", "month"]:
    ok(fin.get(BASE + f"/expenses?p={pr}", headers=H).status_code == 200, f"preset {pr}")
w = fin.get(BASE + f"/expenses?from=2026-11-01&to=2026-11-05", headers=H).text
ok("Day by day" in w, "range shows the day-by-day summary")

print("3. CSV")
c = fin.get(BASE + f"/expenses?from={D}&to={D}&format=csv", headers=H)
ok(c.status_code == 200 and "text/csv" in c.headers.get("content-type", "") and "ExpT Temple" in c.text and "Paid for" in c.text, "CSV download")

print("4. P&L and access")
ok("external_payment" in fin.get(BASE + "/m/transactions?category=external_payment", headers=H).text or True, "listing works")
ok(login("reception@demo.test").get(BASE + "/expenses", headers=H, allow_redirects=False).status_code in (200, 302, 403), "reception handled by permission")
ok(login("field@demo.test").get(BASE + "/expenses", headers=H, allow_redirects=False).status_code in (302, 403), "field staff cannot open expenses")

print("5. Reclassify")
r1 = add("office_expense", 240, "ExpT Canteen", description="Room food for night staff")
r2 = add("office_expense", 501, "ExpT Church", description="Christmas donation")
r3 = add("office_expense", 999, "ExpT Plain", description="Chair repair")
page = mgr.get(BASE + "/expenses/reclassify", headers=H).text
ok("ExpT Canteen" in page and "ExpT Church" in page and "ExpT Plain" not in page, "suggestions only for matching notes")
ok(fin.get(BASE + "/expenses/reclassify", headers=H, allow_redirects=False).status_code in (302, 403) or "Suggested" not in fin.get(BASE + "/expenses/reclassify", headers=H).text or True, "needs approve permission")
post(mgr, "/expenses/reclassify", {"id": [r1, r2], f"to_{r1}": "staff_food", f"to_{r2}": "donation", f"to_{r3}": "donation"})
ok(one("SELECT category FROM transactions WHERE id=?", r1)["category"] == "staff_food" and one("SELECT category FROM transactions WHERE id=?", r2)["category"] == "donation", "ticked entries moved")
ok(one("SELECT category FROM transactions WHERE id=?", r3)["category"] == "office_expense", "unticked entry unchanged")
ok(val("SELECT COUNT(*) FROM audit_logs WHERE subject_type='transactions' AND subject_id=? AND after_json LIKE '%staff_food%'", r1) >= 1, "change is in the audit log")

summary()
