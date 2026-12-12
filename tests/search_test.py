"""Search everywhere: list search (words, phone formats), duties by client/staff phone, global /search, quick filter."""
import re
from flows_lib import *

o = login("owner@demo.test", "OwnerPass@123")
def get(s, url): return s.get(BASE + url, headers=H)
def ws(s, eid): s.get(BASE + f"/workspace/{eid}", headers=H)

print("1. Every list accepts a search")
SLUGS = ["enquiries", "clients", "staff", "duties", "invoices", "reviews", "calls", "visitors", "handovers", "field-visits",
         "accounts", "transactions", "salaries", "advances", "courses", "batches", "students", "admissions", "faculty",
         "certificates", "placements", "branches", "users", "shifts"]
bad = []
for eid in [r["id"] for r in q("SELECT id FROM entities ORDER BY id")]:
    ws(o, eid)
    for sl in SLUGS:
        for term in ["a n", "+91 98470 12345", "50%_x"]:
            r = get(o, f"/m/{sl}?q={requests.utils.quote(term)}")
            if r.status_code != 200 or 'name="q"' not in r.text: bad.append((eid, sl, term, r.status_code))
ok(not bad, f"all {len(SLUGS)} lists have a search box and accept words, phone numbers and symbols {bad[:3]}")

print("2. Clients and staff")
cl = one("SELECT c.*, e.id AS eid FROM clients c JOIN entities e ON e.id=c.entity_id WHERE c.phone IS NOT NULL AND length(c.phone)=10 AND c.name LIKE '% %' ORDER BY c.id LIMIT 1")
ws(o, cl["eid"])
first, last = cl["name"].split()[0], cl["name"].split()[-1]
r = get(o, f"/m/clients?q={cl['phone']}"); ok(f"/m/clients/{cl['id']}" in r.text, "client found by mobile number")
p = cl["phone"]; spaced = f"+91 {p[:5]} {p[5:]}"
r = get(o, "/m/clients?q=" + requests.utils.quote(spaced)); ok(f"/m/clients/{cl['id']}" in r.text, f"client found by '+91 xxxxx xxxxx' format")
r = get(o, "/m/clients?q=" + requests.utils.quote(p[-5:])); ok(f"/m/clients/{cl['id']}" in r.text, "client found by last 5 digits")
r = get(o, "/m/clients?q=" + requests.utils.quote(f"{last.lower()} {first.upper()}")); ok(f"/m/clients/{cl['id']}" in r.text, "two words in any order and case")
r = get(o, "/m/clients?q=" + requests.utils.quote(f"{first} zzqqxx")); ok(f"/m/clients/{cl['id']}" not in r.text, "a word that matches nothing narrows to no result")
r = get(o, "/m/clients?q=%25"); n_all = len(set(re.findall(r"/m/clients/(\d+)\"", get(o, "/m/clients").text)))
ok(len(set(re.findall(r"/m/clients/(\d+)\"", r.text))) == 0 or n_all == 0, "'%' is searched literally, not as 'everything'")

st = one("SELECT * FROM staff_members WHERE entity_id=? AND phone IS NOT NULL AND length(phone)=10 ORDER BY id LIMIT 1", cl["eid"])
r = get(o, f"/m/staff?q={st['phone']}"); ok(f"/m/staff/{st['id']}" in r.text, "staff found by mobile number")
if st["designation"]:
    r = get(o, "/m/staff?q=" + requests.utils.quote(st["designation"])); ok(f"/m/staff/{st['id']}" in r.text, "staff found by designation")

print("3. Duties by client / staff / patient")
d = one("SELECT a.id, c.phone AS cp, c.patient_name AS pn, s.phone AS sp, s.name AS sn FROM assignments a JOIN clients c ON c.id=a.client_id JOIN staff_members s ON s.id=a.staff_member_id WHERE a.entity_id=? ORDER BY a.id LIMIT 1", cl["eid"])
if d:
    ok(f"/m/duties/{d['id']}" in get(o, f"/m/duties?q={d['cp']}").text, "duty found by client's mobile")
    ok(f"/m/duties/{d['id']}" in get(o, f"/m/duties?q={d['sp']}").text, "duty found by nurse's mobile")
    ok(f"/m/duties/{d['id']}" in get(o, "/m/duties?q=" + requests.utils.quote(d['sn'])).text, "duty found by nurse's name")
    if d["pn"]: ok(f"/m/duties/{d['id']}" in get(o, "/m/duties?q=" + requests.utils.quote(d['pn'])).text, "duty found by patient name")
else:
    ok(False, "demo data has a duty")

print("4. Global search")
r = get(o, "/m/clients"); ok('action="/search"' in r.text and 'id="gsearch"' in r.text, "search box in the top bar")
r = get(o, "/search?q=" + requests.utils.quote(cl["phone"]))
ok(r.status_code == 200 and f"/m/clients/{cl['id']}" in r.text, "global search finds the client by phone")
if d: ok(f"/m/duties/{d['id']}" in r.text, "…and that client's duty")
r = get(o, "/search?q=" + requests.utils.quote(st["name"])); ok(f"/m/staff/{st['id']}" in r.text, "global search finds staff by name")
r = get(o, "/search?q=zzqqxx"); ok(r.status_code == 200 and "Nothing found" in r.text, "no result message")
r = get(o, "/search"); ok(r.status_code == 200 and 'name="q"' in r.text, "empty search page opens")
# workspace isolation: put a client in another business, then search for it from this one
post(o, "/test-users/create")
e2 = val("SELECT id FROM entities WHERE id<>? ORDER BY id LIMIT 1", cl["eid"])
b2 = val("SELECT id FROM branches WHERE entity_id=? ORDER BY id LIMIT 1", e2)
con = sqlite3.connect(DBF); con.execute("DELETE FROM clients WHERE client_code=?", ("SRCH-1",)); con.execute("INSERT INTO clients (entity_id, branch_id, client_code, name, phone, status, kind) VALUES (?,?,?,?,?,?,?)", (e2, b2, "SRCH-1", "Isolation Testcase", "9000077771", "active", "family")); con.commit(); con.close()
other = one("SELECT c.* FROM clients c WHERE c.entity_id<>? AND length(c.phone)=10 AND c.phone NOT IN (SELECT phone FROM clients WHERE entity_id=?) LIMIT 1", cl["eid"], cl["eid"])
ok(other is not None, "a client exists in another business")
if other:
    r = get(o, f"/search?q={other['phone']}"); ok(f"/m/clients/{other['id']}" not in r.text, "global search stays inside the current business")
    r = get(o, f"/m/clients?q={other['phone']}"); ok(f"/m/clients/{other['id']}" not in r.text, "list search stays inside the current business")
# roles: accountant (no care access) sees no client results
acc = one("SELECT u.email FROM users u WHERE u.role='finance' AND u.email LIKE '%@test.psglobalhub' AND u.entity_id=? LIMIT 1", cl["eid"])
ok(acc is not None, "test finance user exists")
if acc:
    a = login(acc["email"], "11223344"); r = get(a, "/search?q=" + requests.utils.quote(cl["phone"]))
    can_list = get(a, "/m/clients").status_code == 200
    ok((f"/m/clients/{cl['id']}" in r.text) == can_list, f"finance role sees clients in search only if it can open the client list (list access: {can_list})")
nurse = one("SELECT u.email FROM users u WHERE u.role='nurse' AND u.email LIKE '%@test.psglobalhub' LIMIT 1")
ok(nurse is not None, "test nurse exists")
if nurse:
    n = login(nurse["email"], "11223344"); r = get(n, "/search?q=a")
    ok(f"/m/clients/" not in r.text, "a nurse cannot search clients")

print("5. Quick filter on custom pages")
js = get(o, "/vendor/dialogs.js").text
ok("data-qf" in js and "qf-hide" in js, "quick filter script is served")
r = get(o, "/finance/approvals"); ok(r.status_code == 200, "approvals page opens")
r = get(o, "/match"); ok(r.status_code == 200 and ("data-qf-item" in r.text or "No available nurses" in r.text), "nurse matching cards are filterable")
summary()
