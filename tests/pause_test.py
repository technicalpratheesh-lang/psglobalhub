"""Duty break: family takes care for a while — the cycle closes before the break, nothing is billed or paid during it,
and the duty starts again by itself with a fresh cycle. Fictitious data. Usage: DEV_STATE=../devstate python3 tests/pause_test.py"""
import os, sys, sqlite3, time
sys.path.insert(0, os.path.dirname(__file__))
from flows_lib import BASE, H, DBF, one, val, ok, login, post, today, summary  # noqa: E402
import requests
from datetime import date, timedelta

T = today()
d = lambda n: (date.fromisoformat(T) + timedelta(days=n)).isoformat()
mgr, fin = login("manager@demo.test"), login("finance@demo.test")
def sql(s, *p):
    con = sqlite3.connect(DBF); con.execute(s, p); con.commit(); con.close()
def cron():
    requests.get(BASE + "/__scheduled?cron=0+2+*+*+*"); time.sleep(3)


def fresh_duty(k, start, mode="per_day"):
    cl = one("SELECT * FROM clients WHERE entity_id=1 ORDER BY id LIMIT 1 OFFSET ?", k)
    st = one("SELECT * FROM staff_members WHERE entity_id=1 AND branch_id=? AND approval='approved' AND staff_type='nurse' ORDER BY id LIMIT 1 OFFSET ?", cl["branch_id"], k)
    sql("UPDATE assignments SET status='completed', end_date=? WHERE (client_id=? OR staff_member_id=?) AND status IN ('active','hold')", d(-90), cl["id"], st["id"])
    sql("UPDATE staff_members SET status='available' WHERE id=?", st["id"])
    post(mgr, "/m/duties", {"client_id": cl["id"], "staff_member_id": st["id"], "shift": "24h", "start_date": start, "cycle_days": "28", "client_rate": "1000", "staff_rate": "700",
                            "billing_mode": mode, "plan_amount": "28000" if mode == "fixed" else "", "status": "active", "auto_renew": "1", "branch_id": cl["branch_id"]})
    du = one("SELECT * FROM assignments WHERE client_id=? AND staff_member_id=? ORDER BY id DESC LIMIT 1", cl["id"], st["id"])
    mgr.get(BASE + f"/m/duties/{du['id']}")  # marks present by default
    return du


print("1. Break that is already over: the duty restarts by itself with a new cycle")
du = fresh_duty(0, d(-20))
page = mgr.get(BASE + f"/m/duties/{du['id']}").text
ok("Break — family will take care for a while" in page and "Family care break" in page, "duty page offers a family-care break")
post(mgr, f"/duties/{du['id']}/pause", {"from": d(-10), "days": "0"})
ok(val("SELECT COUNT(*) FROM assignments WHERE paused_from_id=?", du["id"]) == 0, "0 days refused")
r = post(mgr, f"/duties/{du['id']}/pause", {"from": d(-10), "days": "5", "reason": "Staff on leave, family taking care", "staff_leave": "1"})
old = one("SELECT * FROM assignments WHERE id=?", du["id"])
new = one("SELECT * FROM assignments WHERE paused_from_id=?", du["id"])
ok(old["end_date"] == d(-11) and old["auto_renew"] == 0 and "Break" in (old["stop_reason"] or ""), "running duty stops the day before the break")
ok(new and new["status"] == "hold" and new["start_date"] == d(-5) and new["client_rate"] == 1000 and new["staff_member_id"] == du["staff_member_id"], "continuation on hold from the resume date, same staff and rates")
ok(val("SELECT COUNT(*) FROM attendances WHERE assignment_id=? AND date >= ?", du["id"], d(-10)) == 0, "no attendance left on the break days")
ok("Starts again by itself on" in mgr.get(BASE + f"/m/duties/{new['id']}").text, "continuation page explains the break")
ok("it continues as" in mgr.get(BASE + f"/m/duties/{du['id']}").text, "old duty links to the continuation")
post(mgr, f"/duties/{du['id']}/pause", {"from": d(-10), "days": "5"})
ok(val("SELECT COUNT(*) FROM assignments WHERE paused_from_id=?", du["id"]) == 1, "a second break on the same duty refused")
cron()
old = one("SELECT * FROM assignments WHERE id=?", du["id"])
new = one("SELECT * FROM assignments WHERE id=?", new["id"])
ok(old["status"] == "completed", "old duty closed by the morning job")
inv = one("SELECT * FROM invoices WHERE assignment_id=? AND status != 'cancelled' ORDER BY id DESC LIMIT 1", du["id"])
ok(inv and inv["period_end"] <= d(-11) and abs(inv["amount"] - 10 * 1000) < 1, f"short cycle billed up to the day before the break (10 days, got {inv and inv['amount']})")
sal = one("SELECT * FROM salaries WHERE assignment_id=? AND status != 'cancelled' ORDER BY id DESC LIMIT 1", du["id"])
ok(sal is not None, "short cycle salary made")
ok(new["status"] == "active", "continuation started again on its own")
ok(val("SELECT MIN(date) FROM attendances WHERE assignment_id=?", new["id"]) == d(-5), "attendance from the restart date only")
ok(val("SELECT COUNT(*) FROM attendances WHERE assignment_id IN (?,?) AND date BETWEEN ? AND ?", du["id"], new["id"], d(-10), d(-6)) == 0 and val("SELECT COUNT(*) FROM invoices WHERE assignment_id IN (?,?) AND status!='cancelled' AND period_end >= ? AND period_start <= ?", du["id"], new["id"], d(-10), d(-6)) == 0, "nothing billed or paid for the break days")
ok(one("SELECT status FROM staff_members WHERE id=?", du["staff_member_id"])["status"] == "on_duty", "staff back on duty")
ok(val("SELECT COUNT(*) FROM alerts WHERE type='duty_resumed'") >= 1, "office alerted that it restarted")

print("2. Break planned ahead, then cancelled")
du2 = fresh_duty(1, d(-6))
post(mgr, f"/duties/{du2['id']}/pause", {"from": d(3), "days": "30", "reason": "Family visiting"})
n2 = one("SELECT * FROM assignments WHERE paused_from_id=?", du2["id"])
ok(n2["start_date"] == d(33) and one("SELECT status FROM assignments WHERE id=?", du2["id"])["status"] == "active", "duty keeps running until the break; restart after 30 days")
ok(one("SELECT status FROM staff_members WHERE id=?", du2["staff_member_id"])["status"] == "on_duty", "staff not put on leave before the break starts")
post(mgr, f"/duties/{n2['id']}/cancel-pause")
o2 = one("SELECT * FROM assignments WHERE id=?", du2["id"])
ok(o2["end_date"] is None and o2["auto_renew"] == 1 and o2["stop_reason"] is None, "cancel restores the running duty")
ok(one("SELECT status FROM assignments WHERE id=?", n2["id"])["status"] == "cancelled", "continuation cancelled")

print("3. Break from today; family needs the staff back early")
du3 = fresh_duty(2, d(-8), "fixed")
post(mgr, f"/duties/{du3['id']}/pause", {"from": T, "days": "30", "staff_leave": "1"})
n3 = one("SELECT * FROM assignments WHERE paused_from_id=?", du3["id"])
ok(n3["start_date"] == d(30) and one("SELECT status FROM staff_members WHERE id=?", du3["staff_member_id"])["status"] == "leave", "staff on leave during the break")
ok(n3["duty_code"] in mgr.get(BASE + "/m/duties?view=hold").text, "listed under On hold")
post(mgr, f"/duties/{n3['id']}/resume-date", {"date": d(-3)})
ok(one("SELECT status FROM assignments WHERE id=?", n3["id"])["status"] == "hold", "restart date before the duty stopped refused")
post(mgr, f"/duties/{n3['id']}/resume-date", {"date": d(12)})
n3 = one("SELECT * FROM assignments WHERE id=?", n3["id"])
ok(n3["start_date"] == d(12) and n3["status"] == "hold", "restart date moved")
post(mgr, f"/duties/{n3['id']}/resume-date", {"date": T})
n3 = one("SELECT * FROM assignments WHERE id=?", n3["id"])
ok(n3["status"] == "active" and n3["start_date"] == T, "started again today with a new cycle")
ok(one("SELECT status FROM staff_members WHERE id=?", du3["staff_member_id"])["status"] == "on_duty", "staff on duty again")

post(mgr, f"/duties/{du3['id']}/pause", {"from": T, "days": "10"})
ok(val("SELECT COUNT(*) FROM assignments WHERE paused_from_id=? AND status='hold'", du3["id"]) == 0, "restarted duty is closed, no new break on it")

print("3b. Break from today, cancelled the same day")
du5 = fresh_duty(4, d(-5))
post(mgr, f"/duties/{du5['id']}/pause", {"from": T, "days": "30", "staff_leave": "1"})
n5 = one("SELECT * FROM assignments WHERE paused_from_id=?", du5["id"])
ok("Cancel break" in mgr.get(BASE + f"/m/duties/{n5['id']}").text, "cancel offered until the morning job closes the old duty")
post(mgr, f"/duties/{n5['id']}/cancel-pause")
o5 = one("SELECT * FROM assignments WHERE id=?", du5["id"])
ok(o5["end_date"] is None and val("SELECT COUNT(*) FROM attendances WHERE assignment_id=? AND date=?", du5["id"], T) == 1, "duty runs on with today marked present")
ok(one("SELECT status FROM staff_members WHERE id=?", du5["staff_member_id"])["status"] == "on_duty", "staff back on duty")

print("4. Guards")
du4 = fresh_duty(3, d(-40))
sql("UPDATE assignments SET renewed_cycles=1 WHERE id=?", du4["id"])
post(mgr, f"/duties/{du4['id']}/pause", {"from": d(-20), "days": "10"})
ok(val("SELECT COUNT(*) FROM assignments WHERE paused_from_id=?", du4["id"]) == 0, "break inside an already billed cycle refused")
ok(login("field@demo.test").post(BASE + f"/duties/{du4['id']}/pause", data={"from": T, "days": "5"}, headers=H, allow_redirects=False).status_code in (302, 403), "field staff cannot pause duties")

summary()
