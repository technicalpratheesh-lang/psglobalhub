"""Customer / family app (role 'client'): office creates the login; the family sees only its own care, reports,
activity and payments; every office page and other families' data stays closed. Fictitious data.
Usage: DEV_STATE=../devstate python3 tests/customer_test.py"""
import os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
from flows_lib import BASE, H, one, q, val, ok, login, post, today, summary  # noqa: E402
import requests

mgr, fin = login("manager@demo.test"), login("finance@demo.test")
duty = one("SELECT * FROM assignments WHERE status='active' AND entity_id=1 ORDER BY id LIMIT 1")
cl = one("SELECT * FROM clients WHERE id=?", duty["client_id"])
other = one("SELECT * FROM clients WHERE entity_id=1 AND id != ? ORDER BY id LIMIT 1", cl["id"])

print("1. Office creates the customer login")
ok("Create customer app login" in mgr.get(BASE + f"/m/clients/{cl['id']}").text, "client page offers a customer app login")
r = post(mgr, f"/people/client/{cl['id']}/login")
page = mgr.get(BASE + "/").text + r.text
uid = val("SELECT user_id FROM clients WHERE id=?", cl["id"])
ok(uid and val("SELECT role FROM users WHERE id=?", uid) == "client", "login created with role Customer / family")
pw = re.search(r"Temporary password: (Care@\d{4})", r.text + page)
s = requests.Session()
phone = val("SELECT phone FROM users WHERE id=?", uid)
s.post(BASE + "/login", data={"login": phone, "password": pw.group(1) if pw else "x"}, headers=H)
home = s.get(BASE + "/family")
ok(home.status_code == 200 and "Your carer" in home.text and cl["name"] in home.text, "family signs in to the same app and lands on My care")

print("\n2. Reports, activity, payments")
# a patient visit and some money for this client
post(mgr, f"/duties/{duty['id']}/generate/invoice", {"start": duty["start_date"]})
inv = one("SELECT * FROM invoices WHERE assignment_id=?", duty["id"])
nurse = login(val("SELECT u.phone FROM users u JOIN staff_members s ON s.user_id=u.id WHERE s.id=?", duty["staff_member_id"]))
pid = val("SELECT id FROM patients WHERE client_id=? ORDER BY id LIMIT 1", cl["id"])
if pid:
    post(nurse, f"/care/patients/{pid}/visits", {"visit_type": "nurse", "visit_at": f"{today()}T09:00", "bp": "130/80", "sugar": "110", "complaint": "Mild cough", "lat": "11.2588", "lng": "75.7804", "accuracy": "12"})
rep = s.get(BASE + "/family/reports").text
vid = val("SELECT id FROM patient_visits WHERE client_id=? ORDER BY id DESC LIMIT 1", cl["id"])
ok(vid and "Visit reports" in rep and "BP 130/80" in rep, "care reports list with vitals")
if vid:
    vp = s.get(BASE + f"/family/reports/visit/{vid}")
    ok(vp.status_code == 200 and "Mild cough" in vp.text and "m from the client" not in vp.text, "visit report opens (no GPS details for the family)")
act = s.get(BASE + "/family/activity").text
ok("Day by day" in act and "Present" in act, "activity: attendance day by day")
pay = s.get(BASE + "/family/payments").text
ok(inv["invoice_no"] in pay and "Balance due" in pay and "/i/" in pay, "payments: bills with pay links, balance")

print("\n3. Privacy")
ovid = val("SELECT id FROM patient_visits WHERE client_id != ? ORDER BY id LIMIT 1", cl["id"])
if ovid: ok(s.get(BASE + f"/family/reports/visit/{ovid}").status_code == 404, "another family's visit report is not found")
ok(other["name"] not in pay + rep + act + home.text, "no other client's name anywhere")
for path in ["/", "/m/clients", "/m/duties", "/m/transactions", "/finance/approvals", "/management", f"/m/clients/{other['id']}", f"/clients/{other['id']}/statement", "/recruitment", "/me", "/messages"]:
    r = s.get(BASE + path, allow_redirects=False)
    ok(r.status_code in (302, 403, 404, 422) and other["name"] not in r.text, f"office page closed: {path}")
ok(mgr.get(BASE + "/family", allow_redirects=False).status_code in (302, 403), "office users do not get the family pages")
summary()
