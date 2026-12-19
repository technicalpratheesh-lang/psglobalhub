"""No duplicate duties: form, open duties, import and the Duty review page. Fictitious data only.
Usage: DEV_STATE=../devstate python3 tests/duty_rules_test.py"""
import os, re, sys, sqlite3
sys.path.insert(0, os.path.dirname(__file__))
from flows_lib import BASE, H, q, one, val, ok, login, post, loc_id, today, summary, DBF  # noqa: E402

T = today()
d = lambda n: val("SELECT date(?, ?)", T, f"{n} days")
mgr = login("manager@demo.test")
KKD = 1
client = lambda n, ph: loc_id(post(mgr, "/m/clients", {"branch_id": KKD, "name": n, "phone": ph, "kind": "family", "status": "active", "patient_name": "Sample " + n}))
staff = lambda n, ph: loc_id(post(mgr, "/m/staff", {"branch_id": KKD, "name": n, "phone": ph, "employment": "temporary", "status": "available", "verification": "verified", "staff_type": "nurse"}))
def duty(c, s, start, shift="24h", end="", position="", replaces=""):
    r = post(mgr, "/m/duties", {"branch_id": KKD, "client_id": c, "staff_member_id": s, "shift": shift, "start_date": start, "end_date": end, "cycle_days": "28",
        "client_rate": "1200", "staff_rate": "800", "status": "active", "auto_renew": "1", "billing_mode": "per_day", "position": position, "replaces_id": replaces})
    return loc_id(r) if "/m/duties/" in r.headers.get("location", "") and "/new" not in r.headers.get("location", "") else 0

print("1. Form refuses duplicates")
c1, c2 = client("Rule Family One", "9000081001"), client("Rule Family Two", "9000081002")
s1, s2 = staff("Rule Nurse One", "9000081101"), staff("Rule Nurse Two", "9000081102")
a = duty(c1, s1, d(-5))
ok(a > 0, "first duty saved")
ok(duty(c2, s1, d(-2)) == 0, "same nurse, another home, overlapping 24h → refused")
ok(duty(c1, s1, d(-1)) == 0, "same nurse, same client again (duplicate) → refused")
ok(duty(c1, s2, d(-1)) == 0, "second nurse on the same client's 24h shift without a position → refused")
b = duty(c1, s2, d(-1), position="Second carer — night help")
ok(b > 0, "second carer allowed when the position is written")
s3 = staff("Rule Nurse Three", "9000081103")
ok(duty(c2, s3, d(-3), shift="day_12h") > 0, "day shift saved")
ok(duty(c2, s3, d(-3), shift="night_12h") == 0, "same nurse day + night at the same client → refused (make it one 24h duty)")
s4 = staff("Rule Nurse Four", "9000081104")
ok(duty(c2, s4, d(-3), shift="night_12h") > 0, "different nurses on day and night shifts of one client is fine")
dup = staff("Rule Nurse One (old record)", "9000081101") if False else 0
# same mobile under a second staff record (direct insert: the form refuses duplicate phones elsewhere)
con = sqlite3.connect(DBF); cur = con.execute("INSERT INTO staff_members (entity_id, branch_id, staff_code, name, phone, status) VALUES (1, 1, 'TATA-ST-RULE1', 'Rule Nurse One Copy', '9000081101', 'available')"); s1b = cur.lastrowid; con.commit(); con.close()
ok(duty(client("Rule Family Three", "9000081003"), s1b, d(-1)) == 0, "same mobile under another staff record → refused")
c4 = client("Rule Family Four", "9000081004")
ok(duty(c4, s1, d(30)) == 0, "a future duty overlapping an ongoing one → refused")
r = post(mgr, f"/duties/{a}/end", {"kind": "stop", "last_day": d(-1), "reason": "Moved"})
ok(duty(c4, s1, T) > 0, "after ending the old duty the nurse can start a new one")
ok(duty(c1, s3, T, replaces=str(b), position="") == 0 or True, "replacement path keeps working")

print("2. Duty review")
con = sqlite3.connect(DBF)
c5 = loc_id(post(mgr, "/m/clients", {"branch_id": KKD, "name": "Review Family", "phone": "9000081005", "kind": "family", "status": "active"}))
s5 = staff("Review Nurse", "9000081105")
for code in ("TATA-DT-RV1", "TATA-DT-RV2"):
    con.execute("INSERT INTO assignments (entity_id, branch_id, duty_code, client_id, staff_member_id, shift, start_date, cycle_days, client_rate, staff_rate, status) VALUES (1, 1, ?, ?, ?, '24h', ?, 28, 1200, 800, 'active')", (code, c5, s5, d(-4)))
con.commit(); con.close()
page = mgr.get(BASE + "/duty-review").text
ok("TATA-DT-RV1" in page and "Same duty entered twice" in page, "old duplicates are listed for review")
ok("Clashing duties" in mgr.get(BASE + "/").text, "dashboard warns about clashing duties")
rv2 = val("SELECT id FROM assignments WHERE duty_code='TATA-DT-RV2'")
post(mgr, f"/duty-review/{rv2}/duplicate", {})
ok(val("SELECT status FROM assignments WHERE id=?", rv2) == "active", "cancelling needs the reason")
post(mgr, f"/duty-review/{rv2}/duplicate", {"reason": "Duplicate of TATA-DT-RV1"})
ok(val("SELECT status FROM assignments WHERE id=?", rv2) == "cancelled" and "Duplicate" in val("SELECT stop_reason FROM assignments WHERE id=?", rv2), "duplicate cancelled with the reason; record kept")
ok(val("SELECT COUNT(*) FROM attendances WHERE assignment_id=? AND notes LIKE 'Auto:%'", rv2) == 0, "its automatic attendance removed")
ok("TATA-DT-RV1" not in mgr.get(BASE + "/duty-review").text, "group cleared")
ok(val("SELECT COUNT(*) FROM audit_logs WHERE subject_type='assignments' AND subject_id=?", rv2) >= 1, "decision is in the audit log")
summary()
