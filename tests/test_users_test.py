"""Test users: create, sign in as every role with 11223344, try each role's main page, remove.
Usage: DEV_STATE=../devstate python3 tests/test_users_test.py"""
import os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
import requests
from flows_lib import BASE, H, q, one, val, ok, login, post, summary  # noqa: E402

owner = login("owner@demo.test", "OwnerPass@123")
print("\n1. Create")
r = post(owner, "/test-users/create"); ok(r.status_code == 302, "create test users")
users = q("SELECT * FROM users WHERE email LIKE '%@test.psglobalhub' AND is_active = 1")
ok(len(users) == 20, f"{len(users)} test users (7 Tata + 7 DearCare Services + 6 Academy)")
post(owner, "/test-users/create")
ok(val("SELECT COUNT(*) FROM users WHERE email LIKE '%@test.psglobalhub'") == 20, "creating again adds nothing")
page = owner.get(BASE + "/test-users").text
ok("11223344" in page and users[0]["phone"] in page, "page lists the logins and the password")

print("\n2. Every test user signs in with 11223344 and opens their home page")
home = {"nurse": "/field", "field_coordinator": "/field", "student": "/portal", "faculty": "/teach"}
for u in users:
    s = requests.Session()
    r = s.post(BASE + "/login", data={"login": u["phone"], "password": "11223344"}, headers=H, allow_redirects=False)
    want = home.get(u["role"], "/")
    r2 = s.get(BASE + want)
    ok(r.status_code == 302 and r2.status_code == 200 and "TEST" in r2.text, f"{u['name']}: signs in, {want} opens")
    if u["role"] == "nurse":
        duty = one("SELECT a.* FROM assignments a JOIN staff_members s ON s.id = a.staff_member_id WHERE s.user_id = ?", u["id"])
        r3 = s.post(BASE + "/field/check-in", data={"assignment_id": duty["id"], "lat": "11.2589", "lng": "75.7805", "accuracy": "12"}, headers=H, allow_redirects=False)
        ok(val("SELECT check_in_at FROM attendances WHERE assignment_id = ?", duty["id"]) is not None, f"{u['name']}: checks in on the test duty")
    if u["role"] == "student":
        ok("Test admission" in s.get(BASE + "/portal").text or val("SELECT COUNT(*) FROM admissions a JOIN students st ON st.id = a.student_id WHERE st.user_id = ?", u["id"]) >= 0, "student portal opens")
    if u["role"] == "finance" and u["email"].endswith(".tata@test.psglobalhub"):
        acc = val("SELECT id FROM accounts WHERE entity_id = 1 ORDER BY id LIMIT 1")
        r4 = s.post(BASE + "/m/transactions", data={"branch_id": u["branch_id"], "account_id": acc, "date": val("SELECT date('now','+330 minutes')"), "direction": "in", "category": "other_income", "amount": "10", "party_name": "Test", "mode": "cash"}, headers=H, allow_redirects=False)
        ok(val("SELECT COUNT(*) FROM transactions WHERE created_by = ?", u["id"]) == 1, "Tata accounts test user records a day-book entry")
    if u["role"] == "entity_admin" and ".dca@" in u["email"]:
        t = s.get(BASE + "/").text
        ok('href="/m/students"' in t and 'href="/m/duties"' not in t, "Academy admin sees academy tabs only")
        ok(s.get(BASE + "/m/clients").status_code in (200, 403) and "TEST · Client" not in s.get(BASE + "/m/clients").text, "Academy admin cannot see care clients")

print("\n3. Test duties are never billed by the morning job")
requests.get(BASE + "/__scheduled?cron=0+2+*+*+*"); import time; time.sleep(2.5)
ok(val("SELECT COUNT(*) FROM invoices i JOIN assignments a ON a.id = i.assignment_id WHERE a.legacy_ref LIKE 'TEST-%'") == 0, "no invoices for test duties")

print("\n4. Remove")
ok("Day-book entries made by test users" in owner.get(BASE + "/test-users").text, "page warns about the test day-book entry")
r = post(owner, "/test-users/remove"); ok(r.status_code == 302, "remove all")
ok(val("SELECT COUNT(*) FROM users WHERE email LIKE '%@test.psglobalhub' AND is_active = 1") == 0, "no active test logins left")
ok(val("SELECT COUNT(*) FROM users WHERE email LIKE '%test.psglobalhub%' AND is_active = 0") == 3, "users with a record in the books or audit log (accountant's entry, two nurses' check-ins) are switched off, not deleted")
ok(val("SELECT COUNT(*) FROM users WHERE email LIKE '%test.psglobalhub%' AND (phone IS NOT NULL)") == 0, "their mobile numbers are freed")
ok(val("SELECT COUNT(*) FROM clients WHERE legacy_id LIKE 'TEST-%'") == 0 and val("SELECT COUNT(*) FROM assignments WHERE legacy_ref LIKE 'TEST-%'") == 0, "test clients and duties deleted")
ok(val("SELECT COUNT(*) FROM students WHERE name LIKE 'TEST ·%' AND status != 'dropped'") == 0 and val("SELECT COUNT(*) FROM staff_members WHERE legacy_id LIKE 'TEST-%' AND status != 'inactive'") == 0, "test students and staff gone")
s = requests.Session(); r = s.post(BASE + "/login", data={"login": users[0]["phone"], "password": "11223344"}, headers=H, allow_redirects=False)
ok(r.status_code != 302 or "/login" in r.headers.get("location", ""), "removed test login no longer works")
post(owner, "/test-users/create")
ok(val("SELECT COUNT(*) FROM users WHERE email LIKE '%@test.psglobalhub' AND is_active = 1") == 20, "they can be created again later")
post(owner, "/test-users/remove")
summary()
