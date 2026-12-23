"""Owner-editable role access, receipt / duty table columns, record timelines and assessments in the family app.
Fictitious data. Usage (fresh demo database): DEV_STATE=../devstate python3 tests/roles_timeline_test.py"""
import os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
from flows_lib import BASE, H, one, q, val, ok, login, post, today, summary  # noqa: E402
import requests

own = login("owner@demo.test", "OwnerPass@123")
mgr, fin, rec = login("manager@demo.test"), login("finance@demo.test"), login("reception@demo.test")
get = lambda s, u: s.get(BASE + u, allow_redirects=False)

def save_role(role, off=(), on=()):
    """Submit the editor as the form would: everything ticked as it is now, minus `off`, plus `on`."""
    html = own.get(BASE + f"/settings/roles?role={role}").text
    ticked = {m.group(1) for m in re.finditer(r'<input type="checkbox" name="([^"]+)" value="1" checked', html)}
    names = (ticked | set(on)) - set(off)
    return post(own, f"/settings/roles/{role}", {n: "1" for n in names})

print("1. Roles & access")
ok(get(own, "/settings/roles").status_code == 200, "owner opens the role editor")
ok(get(mgr, "/settings/roles").status_code == 403, "nobody else can")
ok(post(mgr, "/settings/roles/branch_manager", {}).status_code == 403, "nobody else can change roles")
ok(get(mgr, "/reports/profit-loss").status_code == 200, "manager sees profit and loss by default")
save_role("branch_manager", off=["f:pl", "f:money_rates"])
ok(get(mgr, "/reports/profit-loss").status_code == 403, "switched off: the report URL is closed")
ok('href="/reports/profit-loss"' not in mgr.get(BASE + "/").text, "and gone from the menu")
ok(get(mgr, "/reports/branches").status_code == 200, "other reports stay open")
duty = one("SELECT * FROM assignments WHERE status='active' AND entity_id=1 ORDER BY id LIMIT 1")
ok("Rates / day" not in mgr.get(BASE + "/m/duties").text, "duty list has no rates")
page = mgr.get(BASE + f"/m/duties/{duty['id']}").text
ok("Margin" not in page and "Client charge per day" not in page, "duty page has no rates or margin")
ok("Client charge per day" not in mgr.get(BASE + f"/m/duties/{duty['id']}/edit").text, "edit form hides the rates")
data = {k: duty[k] for k in ["client_id", "staff_member_id", "shift", "start_date", "cycle_days", "status", "branch_id", "billing_mode", "client_cycle_basis", "service_type"] if duty[k] is not None}
data["notes"] = "edited by manager"
post(mgr, f"/m/duties/{duty['id']}", data)
after = one("SELECT * FROM assignments WHERE id=?", duty["id"])
ok(after["notes"] == "edited by manager" and after["client_rate"] == duty["client_rate"] and after["staff_rate"] == duty["staff_rate"], "editing keeps the hidden rates")
ok(get(rec, "/reports/branches").status_code == 403, "reception has no money reports by default")
save_role("reception", on=["m:reports"])
ok(get(rec, "/reports/branches").status_code == 200, "owner can give reception money reports")
post(own, "/settings/roles/reception", {"reset": "1"})
ok(get(rec, "/reports/branches").status_code == 403, "reset puts the role back")
save_role("finance", off=["m:finance"])
ok(get(fin, "/m/transactions").status_code == 403, "a whole permission can be removed")
for r in ["finance", "branch_manager"]:
    post(own, f"/settings/roles/{r}", {"reset": "1"})
ok(get(fin, "/m/transactions").status_code == 200 and get(mgr, "/reports/profit-loss").status_code == 200, "both restored")

print("\n2. Receipts and duties tables, timeline")
cl = one("SELECT * FROM clients WHERE id=?", duty["client_id"])
nurse_name = val("SELECT name FROM staff_members WHERE id=?", duty["staff_member_id"])
post(mgr, f"/duties/{duty['id']}/generate/invoice", {"start": duty["start_date"]})
inv = one("SELECT * FROM invoices WHERE assignment_id=?", duty["id"])
acc = val("SELECT id FROM accounts WHERE entity_id=1 LIMIT 1")
post(mgr, f"/invoices/{inv['id']}/receive", {"date": today(), "account_id": acc, "amount": "500", "mode": "upi", "counterparty_name": "Demo Payer"})
tx = one("SELECT * FROM transactions WHERE link_type='invoice' AND link_id=?", inv["id"])
book = own.get(BASE + "/m/transactions?q=" + tx["voucher_no"]).text
ok(all(x in book for x in [tx["voucher_no"], "Demo Payer", cl["name"], nurse_name, "Entered / edited"]), "receipts table: number, payer, customer, staff, entered by")
duties = own.get(BASE + "/m/duties?q=" + duty["duty_code"]).text
ok(all(x in duties for x in [tx["voucher_no"], "Demo Payer", cl["name"], nurse_name]), "duties table: receipt number, payer, customer, staff")
ok(own.get(BASE + "/m/transactions?export=csv").text.count("Demo Payer") >= 1, "CSV has the payer too")
post(fin, f"/transactions/{tx['id']}/check")
post(own, f"/transactions/{tx['id']}/approve")
line = own.get(BASE + f"/m/transactions/{tx['id']}").text
line = line[line.index('id="timeline"'):]
ok(all(x in line for x in ["Entered", "Office checked", "Approved", "Demo Owner"]), "receipt timeline: entered, checked, approved, by whom")
post(mgr, f"/duties/{duty['id']}/attendance", {"date": today(), "status": "absent"})
post(mgr, f"/duties/{duty['id']}/leave-range", {"from": today(), "to": today(), "status": "leave", "reason": "Family function"})
line = own.get(BASE + f"/m/duties/{duty['id']}").text
line = line[line.index('id="timeline"'):]
ok(all(x in line for x in [tx["voucher_no"], inv["invoice_no"], "Marked a range of days", "Edited"]), "duty timeline: edits, attendance, invoice and receipt")

print("\n3. Assessment in the family app")
r = post(mgr, f"/care/assess?client_id={cl['id']}", {"assessor": "Demo Manager", "role": "Qualified nurse", "visit": today(), "mobility": "Uses walker"})
a = one("SELECT * FROM care_assessments WHERE client_id=? ORDER BY id DESC LIMIT 1", cl["id"])
ok(a, "assessment saved")
r = post(mgr, f"/people/client/{cl['id']}/login")
pw = re.search(r"Temporary password: (Care@\d{4})", r.text + mgr.get(BASE + "/").text)
uid = val("SELECT user_id FROM clients WHERE id=?", cl["id"])
fam = requests.Session()
fam.post(BASE + "/login", data={"login": val("SELECT phone FROM users WHERE id=?", uid), "password": pw.group(1) if pw else "x"}, headers=H)
home = fam.get(BASE + "/family").text
ok("Latest care assessment" in home and a["ref_no"] in home, "home screen shows the latest assessment")
view = get(fam, f"/family/reports/assessment/{a['id']}")
ok(view.status_code == 200 and "Uses walker" in view.text, "the family opens it")
ok(a["ref_no"] in fam.get(BASE + "/family/reports").text, "and it is listed under Reports")
summary()
