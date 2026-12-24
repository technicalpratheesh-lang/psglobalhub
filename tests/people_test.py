"""Checklist part 2: client statement + email share, monthly feedback (public 5-star page, low-rating alert, reminders),
recruitment (quick registration, screening, interview, verification, stages, Academy referral, agreement), duty offers,
staff self-service (duties, pay, slips, reviews, availability), referral incentive, bonus, skills assessment, message
outbox, privacy. Fictitious data only. Usage: DEV_STATE=../devstate python3 tests/people_test.py"""
import os, re, sys, time
sys.path.insert(0, os.path.dirname(__file__))
from flows_lib import BASE, H, q, one, val, ok, login, post, today, summary  # noqa: E402
import requests

T = today()
owner = login("owner@demo.test", "OwnerPass@123")
mgr, fin, rec = login("manager@demo.test"), login("finance@demo.test"), login("reception@demo.test")
tata_bank = val("SELECT id FROM accounts WHERE entity_id=1 AND type='bank'")
duty = one("SELECT * FROM assignments WHERE status='active' AND entity_id=1 ORDER BY id LIMIT 1")
st1 = one("SELECT * FROM staff_members WHERE id=?", duty["staff_member_id"])
nurse = login(val("SELECT phone FROM users WHERE id=?", st1["user_id"]))
pub = requests.Session()

print("1. Client account statement")
post(mgr, f"/duties/{duty['id']}/fill-present", {"date": duty["start_date"]})
post(mgr, f"/duties/{duty['id']}/generate/invoice", {"start": duty["start_date"]})
inv = one("SELECT * FROM invoices WHERE assignment_id=?", duty["id"])
ok(inv and inv["amount"] > 0, "cycle invoice generated")
post(fin, f"/invoices/{inv['id']}/receive", {"amount": "1000", "account_id": tata_bank, "date": T, "mode": "upi", "reference": "UTR-PPL-1"})
tx = one("SELECT * FROM transactions WHERE link_type='invoice' AND link_id=?", inv["id"]); post(mgr, f"/transactions/{tx['id']}/approve")
page = mgr.get(BASE + f"/clients/{duty['client_id']}/statement").text
ok("Total billed" in page and "Outstanding" in page and inv["invoice_no"] in page, "statement shows totals and invoice history")
ok("mailto:" in page and "WhatsApp" in page, "statement can be sent by WhatsApp or email")
tk = val("SELECT statement_token FROM clients WHERE id=?", duty["client_id"])
r = pub.get(BASE + f"/s/{tk}")
ok(r.status_code == 200 and "Received" in r.text and "noindex" in r.headers.get("X-Robots-Tag", "") and "/m/invoices" not in r.text, "public statement link works, no office links, not indexed")
ok(pub.get(BASE + "/s/AAAAAAAAAAAAAAAAAAAAAAAA").status_code == 404, "wrong statement token → 404")
ok("Account statement" in mgr.get(BASE + f"/m/clients/{duty['client_id']}").text, "client page links to the statement")
ok("mailto:" in fin.get(BASE + f"/m/invoices/{inv['id']}").text, "invoice share has an Email button")
ok(nurse.get(BASE + f"/clients/{duty['client_id']}/statement").status_code in (302, 403), "nurse cannot open a client statement")

print("\n2. Monthly client feedback")
post(mgr, "/feedback/run")
fr = one("SELECT * FROM feedback_requests WHERE assignment_id=?", duty["id"])
ok(fr and fr["status"] == "pending" and fr["period"] == T[:7], "monthly request created for the running duty")
ok(val("SELECT COUNT(*) FROM messages WHERE kind='feedback'") >= 1, "request queued in Messages")
n0 = val("SELECT COUNT(*) FROM feedback_requests"); post(mgr, "/feedback/run")
ok(val("SELECT COUNT(*) FROM feedback_requests") == n0, "running again does not duplicate")
f = pub.get(BASE + f"/f/{fr['token']}").text
ok(st1["name"] in f and st1["staff_code"] in f and "Punctuality" in f and "Hygiene" in f, "public page shows staff name, ID and the five criteria")
r = pub.post(BASE + f"/f/{fr['token']}", data={"care_score": "5"}, headers=H)
ok(r.status_code == 422 and val("SELECT status FROM feedback_requests WHERE id=?", fr["id"]) == "pending", "all five ratings required")
r = pub.post(BASE + f"/f/{fr['token']}", data={"care_score": "2", "punctuality_score": "2", "behaviour_score": "3", "hygiene_score": "2", "communication_score": "3", "complaint": "Came late twice", "suggestions": "Be on time"}, headers=H)
rv = one("SELECT * FROM client_reviews WHERE staff_member_id=? AND source='feedback_link'", st1["id"])
ok(r.status_code == 200 and "Thank you" in r.text and rv and rv["review_type"] == "complaint" and rv["status"] == "open" and rv["hygiene_score"] == 2, "feedback saved as an open complaint")
ok(val("SELECT COUNT(*) FROM alerts WHERE type='low_rating'") == 1, "low rating alerts supervisor & management")
r2 = pub.post(BASE + f"/f/{fr['token']}", data={k: "5" for k in ["care_score", "punctuality_score", "behaviour_score", "hygiene_score", "communication_score"]}, headers=H)
ok("Thank you" in r2.text and val("SELECT COUNT(*) FROM client_reviews WHERE staff_member_id=? AND source='feedback_link'", st1["id"]) == 1, "link can be answered only once (a second tap just says thank you)")
ok("Came late twice" in mgr.get(BASE + "/feedback?tab=low").text and st1["name"] in mgr.get(BASE + "/feedback?tab=staff").text, "low ratings and ratings-by-staff views")
post(mgr, f"/reviews/{rv['id']}/resolve", {"resolution": "Spoke to the nurse; supervisor visit done"})
ok(val("SELECT status FROM client_reviews WHERE id=?", rv["id"]) == "closed" and val("SELECT resolved_by FROM client_reviews WHERE id=?", rv["id"]), "complaint resolved with note")
other = one("SELECT * FROM feedback_requests WHERE status='pending' LIMIT 1")
q("UPDATE feedback_requests SET created_at=datetime('now','-6 days') WHERE id=?", other["id"]) if False else None
import sqlite3; from flows_lib import DBF
con = sqlite3.connect(DBF); con.execute("UPDATE feedback_requests SET created_at=datetime('now','-6 days') WHERE id=?", (other["id"],)); con.commit(); con.close()
requests.get(BASE + "/__scheduled?cron=0+2+*+*+*"); time.sleep(3)
ok(val("SELECT reminded_at FROM feedback_requests WHERE id=?", other["id"]) and val("SELECT COUNT(*) FROM messages WHERE kind='feedback_reminder'") == 1, "daily job reminds a client after 5 days, once")
rev = nurse.get(BASE + "/me/reviews").text
ok("Last 3 reviews" in rev and "Be on time" in rev and "Came late twice" not in rev, "nurse sees own last reviews (complaint text kept with the office)")
ok("Last 3 client reviews" in mgr.get(BASE + f"/m/staff/{st1['id']}").text, "staff record shows last 3 reviews")

print("\n3. Recruitment")
r = pub.post(BASE + "/join/quick", data={"entity_id": "1", "branch_id": "1", "name": "Quick Nurse One", "phone": "9000081001", "home_area": "Kallai", "src": "facebook"}, headers=H)
qn = one("SELECT * FROM staff_members WHERE phone='9000081001'")
ok(r.status_code == 200 and qn and qn["recruit_stage"] == "applied" and qn["source"] == "facebook" and not qn["user_id"], "quick registration with name + mobile (source tracked, no login)")
ok("Quick Nurse One" in mgr.get(BASE + "/recruitment").text and "/join?src=whatsapp" in mgr.get(BASE + "/recruitment").text, "candidate in the pipeline; recruitment links per channel")
post(mgr, f"/recruitment/{qn['id']}/stage", {"stage": "approved"})
ok(val("SELECT approval FROM staff_members WHERE id=?", qn["id"]) == "pending", "quick registration cannot be approved before full registration")
png = ("id.png", bytes.fromhex("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a2e5b1b90000000049454e44ae426082"), "image/png")
full = {"entity_id": "1", "branch_id": "1", "name": "Quick Nurse One", "phone": "9000081001", "gender": "female", "designation": "GNM Nurse", "address": "Test address", "home_area": "Kallai",
        "id_proof_type": "aadhaar", "id_proof_last4": "4321", "password": "NursePass1", "confirm": "NursePass1", "consent": "1", "ref_phone": st1["phone"]}
ok("q_qualification" in pub.get(BASE + "/join").text, "screening questions are on the form (optional since Dec 2026)")
scr = {"q_qualification": "GNM", "q_experience": "1–3 years", "q_live_in": "Yes", "q_tasks": "Yes", "q_start": "Immediately", "q_travel": "No"}
cand = requests.Session()
r = cand.post(BASE + "/join", data={**full, **scr}, files={"id_file": png}, headers=H, allow_redirects=False)
qn = one("SELECT * FROM staff_members WHERE phone='9000081001'")
ok(r.status_code == 200 and not qn["user_id"] and qn["recruit_stage"] == "screening" and '"q_travel"' not in (qn["screening_json"] or "") and "No" in qn["screening_json"], "full form completes the quick record (one staff record)")
ok(val("SELECT COUNT(*) FROM staff_members WHERE phone='9000081001'") == 1 and qn["source"] == "facebook", "source kept from the first contact")
ok(qn["referred_by_staff_id"] == st1["id"] and val("SELECT status FROM incentives WHERE kind='referral' AND referred_staff_id=?", qn["id"]) == "tracking", f"referral by {st1['name']} tracked (₹1,000 after 90 days)")
import re  # the office makes the app login; the form itself only collects details
import base64, json  # noqa: E401
fc = post(mgr, f"/people/staff/{qn['id']}/login").cookies.get("ch_flash") or ""
pw = re.search(r"Temporary password: (\S+)", json.loads(base64.urlsafe_b64decode(fc + "=" * (-len(fc) % 4)).decode()).get("ok", "")).group(1)
cand = login("9000081001", pw)
post(mgr, f"/recruitment/{qn['id']}/interview", {"at": f"{T}T15:30", "mode": "video", "link": ""})
ok(not val("SELECT interview_at FROM staff_members WHERE id=?", qn["id"]), "video interview needs a link")
post(mgr, f"/recruitment/{qn['id']}/interview", {"at": f"{T}T15:30", "mode": "video", "link": "https://meet.example.test/abc"})
ok(val("SELECT recruit_stage FROM staff_members WHERE id=?", qn["id"]) == "interview" and "Join video call" in cand.get(BASE + "/field").text, "interview scheduled; candidate sees it with the call link")
ok(val("SELECT COUNT(*) FROM messages WHERE kind='interview' AND ref_id=?", qn["id"]) == 1, "interview message queued")
post(mgr, f"/recruitment/{qn['id']}/assess", {"score": "8", "remarks": "Good attitude"})
post(mgr, f"/recruitment/{qn['id']}/verify", {"identity": "1", "police": "1", "ref_name": "Previous Agency", "ref_phone": "9000081099", "ref_result": "Reliable"})
qn = one("SELECT * FROM staff_members WHERE id=?", qn["id"])
ok(qn["interview_score"] == 8 and qn["recruit_stage"] == "verification" and '"police"' in qn["verify_json"] and qn["ref_result"] == "Reliable", "assessment, verification checklist and reference saved")
post(mgr, f"/recruitment/{qn['id']}/stage", {"stage": "training", "note": "Needs catheter care training"})
ok(val("SELECT COUNT(*) FROM enquiries WHERE entity_id=3 AND phone='9000081001' AND interest='academy_course'") == 1, "Training required → DearCare Academy enquiry created")
post(mgr, f"/recruitment/{qn['id']}/stage", {"stage": "hold"})
ok(val("SELECT recruit_stage FROM staff_members WHERE id=?", qn["id"]) == "hold" and val("SELECT approval FROM staff_members WHERE id=?", qn["id"]) == "pending", "Hold keeps the candidate pending")
ok(post(nurse, f"/recruitment/{qn['id']}/stage", {"stage": "approved"}).status_code in (302, 403) and val("SELECT approval FROM staff_members WHERE id=?", qn["id"]) == "pending", "nurse cannot change recruitment")
post(mgr, f"/recruitment/{qn['id']}/stage", {"stage": "approved"})
ok(val("SELECT approval FROM staff_members WHERE id=?", qn["id"]) == "approved", "approved → in the staff pool")
ok("accept the staff agreement" in cand.get(BASE + "/field").text.lower(), "approved nurse is asked to accept the agreement")
r = post(cand, "/me/agreement", {"agree": "1", "name": "Someone Else"})
ok(not val("SELECT agreement_accepted_at FROM staff_members WHERE id=?", qn["id"]), "agreement needs the registered name as signature")
post(cand, "/me/agreement", {"agree": "1", "name": "quick nurse one"})
ok(val("SELECT joined_confirmed_at FROM staff_members WHERE id=?", qn["id"]) and val("SELECT COUNT(*) FROM alerts WHERE type='joining'") == 1, "agreement accepted digitally → joining confirmed, office told")

print("\n4. Duty offer")
cl = duty["client_id"]
r = post(mgr, "/open-duties", {"client_id": cl, "shift": "hourly", "start_date": T, "cycle_days": "28", "client_rate": "800", "staff_rate": "500", "service_type": "home_nursing"})
od = one("SELECT * FROM open_duties ORDER BY id DESC LIMIT 1")
ok(od and "Offer directly" in mgr.get(BASE + f"/open-duties/{od['id']}").text, "open duty page can offer to an available nurse")
post(mgr, f"/open-duties/{od['id']}/offer", {"staff_member_id": qn["id"]})
ok(val("SELECT status FROM duty_applications WHERE open_duty_id=? AND staff_member_id=?", od["id"], qn["id"]) == "offered", "offer sent")
w = cand.get(BASE + "/me/work").text
ok("Duty offered to you" in w and od["ref_no"] in w, "nurse sees the offer")
xid = val("SELECT id FROM duty_applications WHERE open_duty_id=? AND staff_member_id=?", od["id"], qn["id"])
ok(post(nurse, f"/me/offers/{xid}/accept").status_code == 404, "another nurse cannot answer the offer")
post(cand, f"/me/offers/{xid}/accept")
ok(val("SELECT status FROM duty_applications WHERE id=?", xid) == "applied", "accepted → waits for the office to give the duty")

print("\n5. Staff self-service")
post(mgr, f"/duties/{duty['id']}/generate/salary", {"start": duty["start_date"]})
sal = one("SELECT * FROM salaries WHERE assignment_id=?", duty["id"])
pay = nurse.get(BASE + "/me/pay").text
ok(sal and "Next salary" in pay and "Total salary earned" in pay and "Advance to recover" in pay and f"/me/pay/{sal['id']}" in pay, "My pay: totals, next salary date, slips")
ok(nurse.get(BASE + f"/me/pay/{sal['id']}").status_code == 200 and "Payslip" in nurse.get(BASE + f"/me/pay/{sal['id']}").text, "nurse opens own payslip")
ok(cand.get(BASE + f"/me/pay/{sal['id']}").status_code == 404, "another nurse cannot open it")
w = nurse.get(BASE + "/me/work").text
ok("This month" in w and duty["duty_code"] in w and "Leave" in w, "My duties: current/previous duties, attendance, leave")
me = nurse.get(BASE + "/me").text
ok("Availability" in me and "/me/pay" in me and "/me/reviews" in me, "profile links to pay, reviews, availability")
post(cand, "/me/availability", {"status": "leave"})
ok(val("SELECT status FROM staff_members WHERE id=?", qn["id"]) == "leave", "nurse marks herself on leave")
post(cand, "/me/availability", {"status": "available"})
post(nurse, "/me/availability", {"status": "leave"})
ok(val("SELECT status FROM staff_members WHERE id=?", st1["id"]) != "leave", "on-duty nurse cannot switch to leave herself")

con = sqlite3.connect(DBF); con.execute("UPDATE salaries SET due_on=date('now','+330 minutes','+1 day') WHERE id=?", (sal["id"],)); con.commit(); con.close()
requests.get(BASE + "/__scheduled?cron=0+2+*+*+*"); time.sleep(3)
ok(val("SELECT COUNT(*) FROM alerts WHERE type='salary' AND user_id=?", st1["user_id"]) == 1 and val("SELECT COUNT(*) FROM messages WHERE kind='salary' AND ref_id=?", sal["id"]) == 1, "salary reminder the day before it is due (app + message)")

print("\n6. Performance & retention")
perf = mgr.get(BASE + "/performance").text
ok("Referral incentives" in perf and "Quick Nurse One" in perf and "Skills assessments" in perf, "performance page lists referral, bonus and assessments")
inc = one("SELECT * FROM incentives WHERE kind='referral' AND referred_staff_id=?", qn["id"])
post(mgr, f"/performance/incentive/{inc['id']}/approve")
ok(val("SELECT status FROM incentives WHERE id=?", inc["id"]) == "approved", "manager approves the referral incentive")
post(fin, f"/performance/incentive/{inc['id']}/paid", {"account_id": tata_bank})
t2 = one("SELECT * FROM transactions WHERE link_type='incentive' AND link_id=?", inc["id"])
ok(t2 and t2["amount"] == 1000 and t2["category"] == "staff_incentive" and t2["status"] == "draft", "payment recorded as a day book draft (maker-checker)")
post(mgr, "/performance/bonus", {"staff_member_id": st1["id"], "amount": "2000"})
ok(val("SELECT amount FROM incentives WHERE kind='performance_bonus' AND staff_member_id=?", st1["id"]) == 2000, "3-month bonus awarded")
ok(post(mgr, "/performance/bonus", {"staff_member_id": st1["id"], "amount": "2000"}).status_code == 422 or val("SELECT COUNT(*) FROM incentives WHERE kind='performance_bonus' AND staff_member_id=?", st1["id"]) == 1, "only one bonus per quarter")
post(mgr, f"/performance/assess/{st1['id']}", {"kind": "skills", "s0": "4", "s1": "5", "s2": "4", "remarks": "Refresher on documentation"})
a = one("SELECT * FROM staff_assessments WHERE staff_member_id=?", st1["id"])
ok(a and a["overall"] == 4 and a["next_due"] > T, "skills assessment saved, next due in six months")
ok("Assessments, incentives" in mgr.get(BASE + f"/m/staff/{st1['id']}").text, "staff record shows assessments and incentives")

print("\n7. Messages outbox")
m = one("SELECT * FROM messages WHERE status='pending' AND to_phone IS NOT NULL LIMIT 1")
page = mgr.get(BASE + "/messages").text
ok("wa.me/91" in page and m["body"][:20] in page, "pending messages with WhatsApp buttons")
post(mgr, f"/messages/{m['id']}", {"status": "failed", "channel": "whatsapp", "error": "Not on WhatsApp"})
ok(val("SELECT status FROM messages WHERE id=?", m["id"]) == "failed" and val("SELECT error FROM messages WHERE id=?", m["id"]) == "Not on WhatsApp", "failure recorded with the reason")
post(mgr, f"/messages/{m['id']}", {"status": "sent", "channel": "whatsapp"})
ok(val("SELECT status FROM messages WHERE id=?", m["id"]) == "sent" and val("SELECT sent_by FROM messages WHERE id=?", m["id"]), "sent recorded with who and when")
ok(nurse.get(BASE + "/messages", allow_redirects=False).status_code in (302, 403), "nurses cannot see the outbox")

print("\n8. Privacy & audit")
ok(nurse.get(BASE + "/recruitment", allow_redirects=False).status_code in (302, 403) and nurse.get(BASE + "/feedback", allow_redirects=False).status_code in (302, 403), "nurse blocked from office pages")
ok(rec.get(BASE + "/performance", allow_redirects=False).status_code in (302, 403), "reception cannot see performance & incentives")
ok(val("SELECT COUNT(*) FROM audit_logs WHERE subject_type='staff_members' AND subject_id=? AND action='updated'", qn["id"]) >= 3, "recruitment changes are in the audit trail")
print("\n10. Tentative cycle figures on duties")
pg = mgr.get(BASE + f"/m/duties/{duty['id']}").text
ok("Tentative — this cycle" in pg and "Full cycle" in pg and "Client balance due" in pg, "duty page shows tentative attendance, client and staff amounts")
lst = mgr.get(BASE + "/m/duties").text
ok("This cycle (so far)" in lst and " / 28 days" in lst, "duties list shows days this cycle with client and staff amounts")
ok("Full cycle" not in nurse.get(BASE + f"/m/duties/{duty['id']}").text, "nurses do not see duty money")

print("\n9. Loader and error screens")
r = mgr.get(BASE + "/no-such-page")
ok(r.status_code == 404 and "Page not found" in r.text and "es-ico" in r.text, "404 shows the illustrated error screen")
r = nurse.get(BASE + "/recruitment")
ok(r.status_code == 403 and "No access to this page" in r.text, "403 shows the no-access screen")
ok("/vendor/ux.js" in mgr.get(BASE + "/").text and "psg-boot" in mgr.get(BASE + "/").text, "every page loads the loader / network script")
ok(requests.get(BASE + "/vendor/ux.js").status_code == 200 and "No internet connection" in requests.get(BASE + "/offline.html").text, "loader script and offline page are served")
summary()
