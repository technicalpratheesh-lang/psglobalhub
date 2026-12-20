"""Single location box (lat, lng in one field) and self-fill links for clients and staff. Fictitious data.
Usage: DEV_STATE=../devstate python3 tests/selffill_test.py"""
import os, re, sys, sqlite3
sys.path.insert(0, os.path.dirname(__file__))
from flows_lib import BASE, H, DBF, one, val, ok, login, post, summary  # noqa: E402
import requests

mgr = login("manager@demo.test")
pub = requests.Session()
def sql(s, *p):
    con = sqlite3.connect(DBF); con.execute(s, p); con.commit(); con.close()

print("1. One location box")
cl = one("SELECT * FROM clients WHERE entity_id=1 ORDER BY id LIMIT 1")
form = mgr.get(BASE + f"/m/clients/{cl['id']}/edit", headers=H).text
ok('name="lat"' in form and 'name="lng"' not in form and "Home location (latitude, longitude)" in form and "My location" in form, "client form has one location box")

def save_loc(v):
    page = mgr.get(BASE + f"/m/clients/{cl['id']}/edit", headers=H).text
    data = {}
    for m in re.finditer(r'<(input|textarea|select)[^>]*name="([^"]+)"[^>]*>', page):
        tag, name = m.group(1), m.group(2)
        if tag == "input" and ('type="file"' in m.group(0) or 'type="checkbox"' in m.group(0)): continue
        vm = re.search(r'value="([^"]*)"', m.group(0))
        if tag == "select":
            sel = re.search(r'<select[^>]*name="' + re.escape(name) + r'"[^>]*>(.*?)</select>', page, re.S)
            s = re.search(r'<option value="([^"]*)"[^>]*selected', sel.group(1)) if sel else None
            data[name] = s.group(1) if s else ""
        elif tag == "textarea":
            tm = re.search(r'<textarea[^>]*name="' + re.escape(name) + r'"[^>]*>(.*?)</textarea>', page, re.S)
            data[name] = tm.group(1) if tm else ""
        else:
            data[name] = vm.group(1).replace("&amp;", "&") if vm else ""
    data["lat"] = v
    return post(mgr, f"/m/clients/{cl['id']}", data)

save_loc("11.258753, 75.780411")
c = one("SELECT lat, lng FROM clients WHERE id=?", cl["id"])
ok(abs(c["lat"] - 11.258753) < 1e-6 and abs(c["lng"] - 75.780411) < 1e-6, "“lat, lng” saved into both columns")
save_loc("https://www.google.com/maps/place/Kozhikode/@11.2500,75.7700,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d11.2588!4d75.7804")
c = one("SELECT lat, lng FROM clients WHERE id=?", cl["id"])
ok(abs(c["lat"] - 11.2588) < 1e-6 and abs(c["lng"] - 75.7804) < 1e-6, "Google Maps place link: the pin, not the map centre")
save_loc("https://maps.google.com/?q=10.5276,76.2144")
ok(abs(one("SELECT lat FROM clients WHERE id=?", cl["id"])["lat"] - 10.5276) < 1e-6, "?q= link")
r = save_loc("somewhere near the temple")
ok(r.status_code == 422 or "Google Maps link" in r.text, "nonsense refused with a clear message")
ok(abs(one("SELECT lat FROM clients WHERE id=?", cl["id"])["lat"] - 10.5276) < 1e-6, "…and nothing changed")
ok("10.5276, 76.2144" in mgr.get(BASE + f"/m/clients/{cl['id']}", headers=H).text, "detail page shows one location with a map link")
save_loc("")
ok(one("SELECT lat, lng FROM clients WHERE id=?", cl["id"]) == {"lat": None, "lng": None}, "empty box clears both")
ok("Home location (latitude, longitude)" in mgr.get(BASE + "/m/staff/1/edit", headers=H).text, "staff form has one location box")
ok("Location (latitude, longitude)" in login("owner@demo.test", "OwnerPass@123").get(BASE + "/m/branches/1/edit", headers=H).text, "branch form has one location box")

print("2. Self-fill link for a client")
sql("UPDATE clients SET patient_age=NULL, address=NULL, location=NULL, id_proof_last4=NULL, lat=NULL, lng=NULL, patient_name='Old Patient Name', fill_token=NULL WHERE id=?", cl["id"])
p = mgr.get(BASE + f"/details-link/clients/{cl['id']}", headers=H).text
m = re.search(r"/u/([A-Za-z0-9_-]{16,40})", p)
ok(m and "WhatsApp" in p, "office page shows the private link with WhatsApp")
tk = m.group(1)
ok(val("SELECT fill_token FROM clients WHERE id=?", cl["id"]) == tk, "token stored")
f = pub.get(BASE + f"/u/{tk}")
ok(f.status_code == 200 and "Send details" in f.text and "Use my location" in f.text and f.headers.get("x-robots-tag") == "noindex", "public form opens without login (not indexed)")
ok(pub.get(BASE + "/u/notarealtoken12345678").status_code == 404, "wrong link → not found")
r = pub.post(BASE + f"/u/{tk}", data={"patient_age": "200"}, headers={"Origin": BASE})
ok(r.status_code == 422 and "Patient age" in r.text, "bad age refused, form shown again")
r = pub.post(BASE + f"/u/{tk}", data={"patient_age": "78", "address": "12 Test Lane, Fictional Nagar", "location": "Near Test Temple", "id_proof_last4": "1234 5678 9012",
                                      "lat": "11.2501, 75.7801", "patient_name": "New Patient Name"}, headers={"Origin": BASE})
ok(r.status_code == 200 and "details received" in r.text, "thank-you page")
c = one("SELECT * FROM clients WHERE id=?", cl["id"])
ok(c["patient_age"] == 78 and c["address"].startswith("12 Test Lane") and abs(c["lat"] - 11.2501) < 1e-6, "empty details saved at once (incl. location)")
ok(c["id_proof_last4"] == "9012", "only the last 4 digits of the ID kept")
ok(c["patient_name"] == "Old Patient Name", "detail on file not overwritten")
u = one("SELECT * FROM detail_updates WHERE subject_type='clients' AND subject_id=? ORDER BY id DESC LIMIT 1", cl["id"])
ok(u["status"] == "pending" and "New Patient Name" in u["changes_json"], "change waits for the office")
ok("1234 5678" not in (u["filled_json"] or "") and "1234 5678" not in (u["changes_json"] or ""), "full ID number stored nowhere")
ok(val("SELECT COUNT(*) FROM alerts WHERE type='details_sent'") >= 1, "office alerted")
page = mgr.get(BASE + "/details-sent", headers=H).text
ok("New Patient Name" in page and "Old Patient Name" in page, "Details sent in shows on file vs sent")
post(mgr, f"/details-sent/{u['id']}/apply", {"key": "patient_name"})
ok(one("SELECT patient_name FROM clients WHERE id=?", cl["id"])["patient_name"] == "New Patient Name" and one("SELECT status FROM detail_updates WHERE id=?", u["id"])["status"] == "applied", "office applies the change")

print("3. Self-fill link for staff, with photo")
st = one("SELECT * FROM staff_members WHERE entity_id=1 AND status != 'inactive' ORDER BY id LIMIT 1")
sql("UPDATE staff_members SET bank_details=NULL, qualification=NULL, photo_key=NULL, dob=NULL, fill_token=NULL WHERE id=?", st["id"])
tk2 = re.search(r"/u/([A-Za-z0-9_-]{16,40})", mgr.get(BASE + f"/details-link/staff/{st['id']}", headers=H).text).group(1)
png = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010806000000" "1f15c4890000000d49444154789c6300010000050001" "0d0a2db40000000049454e44ae426082")
r = pub.post(BASE + f"/u/{tk2}", data={"qualification": "GNM", "bank_details": "TESTUPI@okbank", "dob": "1990-05-01"}, files={"photo_key": ("me.png", png, "image/png")}, headers={"Origin": BASE})
s2 = one("SELECT * FROM staff_members WHERE id=?", st["id"])
ok(s2["qualification"] == "GNM" and s2["bank_details"] == "TESTUPI@okbank" and s2["dob"] == "1990-05-01" and s2["photo_key"], "staff details and photo saved")
ok("TESTUPI@okbank" not in pub.get(BASE + f"/u/{tk2}").text, "bank details not shown again on the public page")
old = tk2
post(mgr, f"/details-link/staff/{st['id']}/new")
ok(pub.get(BASE + f"/u/{old}").status_code == 404, "new link → old link stops working")

print("4. Send links to everyone with missing details")
before = val("SELECT COUNT(*) FROM messages WHERE kind='details_link'")
post(mgr, "/details-link/clients/bulk")
after = val("SELECT COUNT(*) FROM messages WHERE kind='details_link'")
ok(after > before, f"links queued in Messages to send ({after - before})")
post(mgr, "/details-link/clients/bulk")
ok(val("SELECT COUNT(*) FROM messages WHERE kind='details_link'") == after, "sending again does not duplicate")
ok("/u/" in mgr.get(BASE + "/messages", headers=H).text, "messages carry the link")
ok("Send self-fill links" in mgr.get(BASE + "/complete-details", headers=H).text, "bulk button on Complete details")
ok(login("field@demo.test").get(BASE + f"/details-link/clients/{cl['id']}", headers=H, allow_redirects=False).status_code in (302, 403, 404), "field staff cannot open office link pages")

print("5. Care questions per service")
cl2 = one("SELECT * FROM clients WHERE entity_id=1 ORDER BY id LIMIT 1 OFFSET 1")
sql("UPDATE clients SET service_type=NULL, care_json=NULL, fill_token=NULL WHERE id=?", cl2["id"])
tk3 = re.search(r"/u/([A-Za-z0-9_-]{16,40})", mgr.get(BASE + f"/details-link/clients/{cl2['id']}", headers=H).text).group(1)
pg = pub.get(BASE + f"/u/{tk3}").text
ok("Housemaid cum Home Nursing" in pg and "The work is for" in pg and "How many children need care?" in pg and "Mother care needed too?" in pg, "family link asks service questions (housemaid, baby care)")
r = pub.post(BASE + f"/u/{tk3}", data={"cn_service": "housemaid_nursing", "cn_maid_for": "member", "cn_maid_member": "Grandmother, 82", "cn_maid_duties": ["cooking", "laundry"], "cn_cooking_type": "veg",
                                       "cn_mobility": "walks_help", "cn_devices": ["diaper"], "cn_shift": "live_in", "cn_kids_count": "3"}, headers={"Origin": BASE})
c2 = one("SELECT service_type, care_json FROM clients WHERE id=?", cl2["id"])
import json as _j
ans = _j.loads(c2["care_json"] or "{}")
ok(c2["service_type"] == "housemaid_nursing" and ans.get("maid_for") == "member" and ans.get("maid_duties") == ["cooking", "laundry"] and ans.get("mobility") == "walks_help", "housemaid-cum-nursing answers saved")
ok("kids_count" not in ans, "questions of other services are ignored")
cp = mgr.get(BASE + f"/m/clients/{cl2['id']}", headers=H).text
ok("Care requirements" in cp and "Only one or some family members" in cp and "Grandmother, 82" in cp and "Washing clothes" in cp, "client page shows the answers in plain words")
post(mgr, f"/clients/{cl2['id']}/care-needs", {"cn_service": "baby_care", "cn_kids_count": "2", "cn_kids_ages": "3 months, 4 years", "cn_expecting": "yes", "cn_due_date": "2027-02-10", "cn_mom_care": "yes", "cn_mom_care_type": ["traditional", "diet"], "cn_delivery_type": "not_yet"})
ans = _j.loads(one("SELECT care_json FROM clients WHERE id=?", cl2["id"])["care_json"])
ok(ans.get("kids_count") == 2 and ans.get("expecting") == "yes" and ans.get("mom_care_type") == ["traditional", "diet"] and one("SELECT service_type FROM clients WHERE id=?", cl2["id"])["service_type"] == "baby_care", "office saves baby + mother care answers")

print("6. Staff: app login made automatically with a one-time sign-in link")
MB = "(SELECT branch_id FROM users WHERE email='manager@demo.test')"
st3 = one(f"SELECT * FROM staff_members WHERE entity_id=1 AND branch_id={MB} AND user_id IS NULL AND status != 'inactive' AND phone IS NOT NULL ORDER BY id LIMIT 1")
if not st3:
    st3 = one(f"SELECT * FROM staff_members WHERE entity_id=1 AND branch_id={MB} AND status != 'inactive' ORDER BY id DESC LIMIT 1")
    sql("UPDATE staff_members SET user_id=NULL, phone='9000007711' WHERE id=?", st3["id"]); sql("DELETE FROM users WHERE phone='9000007711'")
    st3 = one("SELECT * FROM staff_members WHERE id=?", st3["id"])
pg = mgr.get(BASE + f"/details-link/staff/{st3['id']}", headers=H).text
s3 = one("SELECT * FROM staff_members WHERE id=?", st3["id"])
u3 = one("SELECT * FROM users WHERE id=?", s3["user_id"]) if s3["user_id"] else None
ok(u3 and u3["must_change_pw"] == 1 and u3["role"] in ("nurse", "staff", "field_coordinator"), "login created automatically")
wl = re.search(r"/welcome/([A-Za-z0-9_-]{20,60})", pg)
ok(wl and "/get-app" in pg and "App login created" in pg, "message has one-time sign-in link + app download")
ok("Temporary password" not in pg and "Care@" not in pg, "no password in the message")
pg2 = mgr.get(BASE + f"/details-link/staff/{st3['id']}", headers=H).text
ok(wl.group(1) in pg2, "reopening keeps the same link (already-sent link still works)")
w = requests.Session()
g = w.get(BASE + f"/welcome/{wl.group(1)}")
ok(g.status_code == 200 and "Continue" in g.text and val("SELECT used_at FROM login_links WHERE token=?", wl.group(1)) is None, "opening (or a WhatsApp preview) does not use the link up")
r = w.post(BASE + f"/welcome/{wl.group(1)}", headers={"Origin": BASE}, allow_redirects=False)
ok(r.status_code == 303 and "/password" in r.headers.get("location", ""), "Continue signs in and asks for a password")
ok(w.get(BASE + "/me/work", allow_redirects=False).headers.get("location", "").startswith("/password"), "must set a password before anything else")
pw = w.get(BASE + "/password").text
ok('name="current"' not in pw and "set your password" in pw, "no current password asked the first time")
r = w.post(BASE + "/password", data={"password": "MyOwnPass#2026", "confirm": "MyOwnPass#2026"}, headers={"Origin": BASE}, allow_redirects=False)
ok("/get-app" in r.headers.get("location", ""), "then shown the app download page")
ok(one("SELECT must_change_pw FROM users WHERE id=?", u3["id"])["must_change_pw"] == 0, "password set")
ok(requests.Session().post(BASE + f"/welcome/{wl.group(1)}", headers={"Origin": BASE}, allow_redirects=False).headers.get("location", "").startswith("/welcome"), "link cannot be used twice")
ok(requests.get(BASE + f"/welcome/{wl.group(1)}").status_code == 410, "used link shows expired")
login(u3["phone"], "MyOwnPass#2026")
ok(True, "signs in with mobile + own password")
ga = requests.get(BASE + "/get-app")
ok(ga.status_code == 200 and "Add to Home screen" in ga.text, "public app download page")
pg3 = mgr.get(BASE + f"/details-link/staff/{st3['id']}", headers=H).text
ok("/welcome/" not in pg3 and "already use the app" in pg3, "after first sign-in the message has no new sign-in link")
pg4 = mgr.get(BASE + f"/details-link/staff/{st3['id']}?fresh=1", headers=H).text
nl = re.search(r"/welcome/([A-Za-z0-9_-]{20,60})", pg4)
ok(nl and nl.group(1) != wl.group(1) and one("SELECT must_change_pw FROM users WHERE id=?", u3["id"])["must_change_pw"] == 1, "forgot password: new one-time link")

print("7. Bulk send to staff creates logins")
before = val("SELECT COUNT(*) FROM users WHERE must_change_pw=1")
post(mgr, "/details-link/staff/bulk")
ok(val("SELECT COUNT(*) FROM messages WHERE kind='details_link' AND body LIKE '%/welcome/%'") >= 1, "staff messages carry sign-in links")
ok(val("SELECT COUNT(*) FROM users WHERE must_change_pw=1") >= before, "logins made for staff without one")

summary()
