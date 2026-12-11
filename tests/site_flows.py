"""Website CMS end-to-end: dashboard edits show on the academy website; website forms land in the dashboard.
Needs both workers running on one local DB (see README → Local testing). Usage: DEV_STATE=… python3 tests/site_flows.py"""
import glob, io, os, re, sqlite3, time, requests

BASE = os.environ.get("BASE", "http://127.0.0.1:8787")
SITE = os.environ.get("SITE", "http://127.0.0.1:8788")
STATE = os.environ.get("DEV_STATE", os.path.join(os.path.dirname(__file__), "..", ".wrangler", "state"))
DBF = glob.glob(STATE + "/v3/d1/miniflare-D1DatabaseObject/*.sqlite")[0]
passed = failed = 0

def q(sql, *p):
    con = sqlite3.connect(DBF); con.row_factory = sqlite3.Row
    r = [dict(x) for x in con.execute(sql, p).fetchall()]; con.close(); return r
def val(sql, *p):
    r = q(sql, *p); return list(r[0].values())[0] if r else None
def exe(sql, *p):
    con = sqlite3.connect(DBF); con.execute(sql, p); con.commit(); con.close()
def ok(c, label):
    global passed, failed
    if c: passed += 1; print("  ✔", label)
    else: failed += 1; print("  ✘", label)
def login(who, pw="Demo@1234"):
    s = requests.Session()
    r = s.post(BASE + "/login", data={"login": who, "password": pw}, headers={"Origin": BASE}, allow_redirects=False)
    assert r.status_code == 302, who
    return s
def dpost(s, url, data=None, files=None):
    return s.post(BASE + url, data=data or {}, files=files, headers={"Origin": BASE}, allow_redirects=False)
def spost(url, data, files=None, ip="10.0.0.1"):
    d = {"_t": str(int(time.time() * 1000) - 60000), "company_website": "", **data}
    return requests.post(SITE + url, data=d, files=files, headers={"Origin": SITE, "cf-connecting-ip": ip}, allow_redirects=False)
def sget(url):
    return requests.get(SITE + url, allow_redirects=False)
def png(n=200):
    return io.BytesIO(b"\x89PNG\r\n\x1a\n" + b"\0" * n)

exe("DELETE FROM site_form_hits")
# make the test re-runnable: remove what an earlier run created
for sql in ["DELETE FROM student_documents WHERE student_id IN (SELECT id FROM students WHERE phone LIKE '900000700%')",
            "DELETE FROM students WHERE phone LIKE '900000700%'", "DELETE FROM enquiries WHERE phone LIKE '90000070%' OR phone LIKE '90000071%'",
            "DELETE FROM site_videos WHERE title IN ('Campus tour','Uploaded clip','Bad link')", "DELETE FROM site_posts WHERE title IN ('New GDA batch from January','Draft only')",
            "DELETE FROM site_gallery WHERE title='Graduation day'", "DELETE FROM site_testimonials WHERE name='Anjali R.'", "DELETE FROM site_faqs WHERE question='Is hostel available?'",
            "DELETE FROM site_subscribers", "DELETE FROM alerts WHERE type='website'"]:
    exe(sql)
owner = login("owner@demo.test", "OwnerPass@123")
# the website and its courses belong to DearCare Academy: work in its workspace
dpost(owner, "/scope", {"entity_id": "3", "branch_id": ""})
mgr = login("manager@demo.test"); recep = login("reception@demo.test")

print("\n1. Branding & login")
r = requests.get(BASE + "/login")
ok("/brand/logo-full.webp" in r.text and "PSGLOBAL" in r.text and "PSGlobalHub" in r.text, "login page shows the PSGlobalHub logo")
ok('href="/verify"' not in r.text, "no certificate-verify link on the login page")
ok("/brand/logo-mark.webp" in owner.get(BASE + "/").text, "dashboard sidebar uses the logo mark")
r = requests.get(BASE + "/verify/ABC123", allow_redirects=False)
ok(r.status_code == 302 and r.headers["location"].startswith(SITE + "/verify/ABC123"), "old dashboard verify links forward to the website")

print("\n2. Access to the Website section")
ok(owner.get(BASE + "/website").status_code == 200, "owner opens Website overview")
ok(mgr.get(BASE + "/website", allow_redirects=False).status_code == 403, "Tata branch manager has no access to the academy website")
ok(recep.get(BASE + "/m/site-videos", allow_redirects=False).status_code == 403, "reception has no access to website content")

print("\n3. Settings → website")
cur = {x["key"]: x["value"] for x in q("SELECT key, value FROM site_settings")}
form = {**{k: v for k, v in cur.items() if k not in ("logo", "hero_image", "about_image")}, "hero_title": "Become a trusted healthcare professional", "phone": "+91 90000 00099", "announcement": "New batch starts soon", "map_embed": cur["map_embed"]}
r = dpost(owner, "/website/settings", form, files={"logo": ("logo.png", png(), "image/png")})
ok(r.status_code == 302 and val("SELECT value FROM site_settings WHERE key='hero_title'") == "Become a trusted healthcare professional", "settings saved")
home = sget("/").text
ok("Become a trusted" in home and "+91 90000 00099" in home and "New batch starts soon" in home, "home page shows the new title, phone and announcement")
logo = val("SELECT value FROM site_settings WHERE key='logo'")
ok(logo.startswith("site/settings/"), f"logo uploaded to the public website folder ({logo[:30]}…)")
m = sget("/media/" + logo)
ok(m.status_code == 200 and m.headers.get("content-type") == "image/png" and "immutable" in m.headers.get("cache-control", ""), "website serves the uploaded logo from R2")
ok(("/media/" + logo) in home, "header uses the new logo")
r = dpost(owner, "/website/settings", {**form, "facebook": "not-a-link"})
ok(val("SELECT value FROM site_settings WHERE key='facebook'") == "", "invalid social link rejected")

print("\n4. Courses on the website")
agda = q("SELECT * FROM courses WHERE code='AGDA'")[0]; anbc = q("SELECT * FROM courses WHERE code='ANBC'")[0]
ok(len(re.findall(r'href="/courses/[a-z0-9-]+"', sget("/courses").text)) >= 3, "3 seeded courses listed")
edit = {k: ("" if v is None else v) for k, v in agda.items() if k not in ("id", "created_at", "updated_at", "image_key")}
edit.update({"tagline": "Hospital-ready in 3 months", "show_on_website": "1", "active": "1", "featured": "1", "fee": "18500", "show_fee": "1"})
r = dpost(owner, f"/m/courses/{agda['id']}", edit, files={"image_key": ("c.png", png(), "image/png")})
c = sget(f"/courses/{agda['slug']}").text
ok("Hospital-ready in 3 months" in c and "₹18,500" in c and "/media/site/courses/" in c, "course page shows new tagline, fee and uploaded image")
ok(c.count("<details") >= 13, "curriculum shows all 13 modules")
e2 = {k: ("" if v is None else v) for k, v in anbc.items() if k not in ("id", "created_at", "updated_at", "image_key")}
e2["show_on_website"] = ""; e2["active"] = "1"
dpost(owner, f"/m/courses/{anbc['id']}", e2)
ok(sget(f"/courses/{anbc['slug']}").status_code == 404 and anbc["slug"] not in sget("/courses").text, "hiding a course removes it from the website")
e2["show_on_website"] = "1"; dpost(owner, f"/m/courses/{anbc['id']}", e2)
ok(sget(f"/courses/{anbc['slug']}").status_code == 200, "showing it again brings it back")
r = sget("/agda.html")
ok(r.status_code == 301 and r.headers["location"] == f"/courses/{agda['slug']}", "old agda.html link redirects to the new course page")

print("\n5. Videos, gallery, news, testimonials, FAQs")
r = dpost(owner, "/m/site-videos", {"title": "Bad link", "youtube_url": "https://example.com/x", "sort": "0", "published": "1"})
ok(not val("SELECT id FROM site_videos WHERE title='Bad link'"), "non-YouTube link rejected")
dpost(owner, "/m/site-videos", {"title": "Campus tour", "youtube_url": "https://youtu.be/dQw4w9WgXcQ", "course_id": str(agda["id"]), "sort": "0", "published": "1"})
v = sget("/videos").text
ok('data-yt="dQw4w9WgXcQ"' in v, "YouTube video appears on the videos page")
ok('data-yt="dQw4w9WgXcQ"' in sget(f"/courses/{agda['slug']}").text, "…and on its course page")
mp4 = io.BytesIO(b"\0\0\0\x18ftypmp42" + b"\0" * 5000)
dpost(owner, "/m/site-videos", {"title": "Uploaded clip", "sort": "1", "published": "1"}, files={"file_key": ("c.mp4", mp4, "video/mp4")})
key = val("SELECT file_key FROM site_videos WHERE title='Uploaded clip'")
ok(key and key.startswith("site/site-videos/"), "video file uploaded to R2")
r = requests.get(SITE + "/media/" + key, headers={"Range": "bytes=0-99"})
ok(r.status_code == 206 and len(r.content) == 100 and r.headers.get("content-range", "").startswith("bytes 0-99/"), "video streams with range requests (seeking works)")
dpost(owner, "/m/site-gallery", {"title": "Graduation day", "category": "Events", "sort": "0", "published": "1"}, files={"image_key": ("g.png", png(), "image/png")})
ok("Graduation day" in sget("/videos").text, "gallery photo appears")
dpost(owner, "/m/site-posts", {"title": "New GDA batch from January", "published_on": "2026-12-11", "excerpt": "Admissions are open.", "body": "## Dates\n\nClasses start 5 January.\n\n- Limited seats\n- Hostel help", "published": "1"})
slug = val("SELECT slug FROM site_posts WHERE title='New GDA batch from January'")
p = sget(f"/news/{slug}").text
ok(slug == "new-gda-batch-from-january" and "<h2>Dates</h2>" in p and "<li>Limited seats</li>" in p, "published news post renders headings and bullet points")
dpost(owner, "/m/site-posts", {"title": "Draft only", "published": ""})
ok(sget("/news/" + val("SELECT slug FROM site_posts WHERE title='Draft only'")).status_code == 404, "draft posts stay hidden")
dpost(owner, "/m/site-testimonials", {"name": "Anjali R.", "role": "GDA 2026", "quote": "Got placed at a hospital within a month.", "rating": "5", "sort": "0", "published": "1"})
dpost(owner, "/m/site-faqs", {"question": "Is hostel available?", "answer": "We help students find hostels near the study centre.", "sort": "0", "published": "1"})
home = sget("/").text
ok("Got placed at a hospital" in home and "Is hostel available?" in home and "New GDA batch from January" in home, "testimonial, FAQ and news show on the home page")
sm = sget("/sitemap.xml").text
ok(f"/courses/{agda['slug']}" in sm and f"/news/{slug}" in sm and "Draft" not in sm, "sitemap lists courses and published posts")

print("\n6. Website forms → dashboard")
r = spost("/enquiry", {"name": "Web Test Student", "phone": "9000007001", "email": "w@test.in", "course": agda["slug"], "message": "Is there a weekend batch?"})
e = q("SELECT * FROM enquiries WHERE phone='9000007001'")
ok(r.status_code == 303 and len(e) == 1 and e[0]["entity_id"] == 3 and e[0]["source"] == "website" and e[0]["course_id"] == agda["id"] and e[0]["enquiry_code"].startswith("DCA-EQ-"), f"course enquiry saved in the dashboard ({e and e[0]['enquiry_code']})")
ok(val("SELECT COUNT(*) FROM alerts WHERE type='website' AND title LIKE '%Web Test Student%'") == 1, "office gets an alert")
spost("/enquiry", {"name": "Web Test Student", "phone": "9000007001", "course": agda["slug"], "message": "Also fees?"})
e = q("SELECT * FROM enquiries WHERE phone='9000007001'")
ok(len(e) == 1 and "Also fees?" in e[0]["notes"], "a repeat enquiry updates the same record (no duplicates)")
ok("Web Test Student" in owner.get(BASE + "/website").text, "it shows on the Website overview")
spost("/enquiry", {"name": "Bot", "phone": "9000007002", "course": agda["slug"], "company_website": "spam.com"})
ok(not q("SELECT id FROM enquiries WHERE phone='9000007002'"), "honeypot spam is dropped silently")
r = spost("/enquiry", {"name": "", "phone": "123", "course": agda["slug"]}, ip="10.0.0.9")
ok(r.status_code == 422 and "Please" in r.text, "invalid enquiry shows an error")
r = spost("/corporate", {"org_type": "Hospital", "org_name": "Sunrise Hospital", "name": "Dr Test", "designation": "HR", "phone": "9000007003", "email": "hr@sunrise.test", "staff_count": "6"})
ce = q("SELECT * FROM enquiries WHERE phone='9000007003'")
ok(ce and ce[0]["entity_id"] == 2 and "Staff needed: 6" in ce[0]["notes"], "staffing request goes to DearCare Services")

reg = {"course": agda["slug"], "name": "Online Applicant", "dob": "2003-05-10", "age": "23", "gender": "Female", "phone": "9000007004", "email": "oa@test.in",
       "address": "House 1, Test Road", "pin": "673001", "district": "Kozhikode", "state": "Kerala", "sslc_school": "GHSS Test", "sslc_year": "2019", "sslc_score": "85",
       "guardian_name": "Parent", "guardian_relation": "Mother", "guardian_phone": "9000007005", "heard_from": "Instagram", "consent": "1"}
r = spost("/register", {k: v for k, v in reg.items()}, ip="10.0.0.2")
ok(r.status_code == 422 and "photo" in r.text, "registration without a photo is refused")
r = spost("/register", reg, files={"photo": ("p.png", png(), "image/png"), "documents": ("d.pdf", io.BytesIO(b"%PDF-1.4 test"), "application/pdf")}, ip="10.0.0.2")
st = q("SELECT * FROM students WHERE phone='9000007004'")
ok(r.status_code == 303 and st and st[0]["student_code"].startswith("DCA-SD-") and st[0]["course_id"] == agda["id"] and st[0]["source"] == "website", f"registration creates student {st and st[0]['student_code']}")
ok(st and r.headers["location"].endswith(st[0]["student_code"]), "applicant sees their registration number")
docs = q("SELECT * FROM student_documents WHERE student_id=?", st[0]["id"])
ok(len(docs) == 2 and all(not d["file_key"].startswith("site/") for d in docs), "photo and documents stored privately (not public)")
ok(sget("/media/" + docs[0]["file_key"]).status_code == 404, "private documents cannot be opened through the website")
sp = owner.get(BASE + f"/m/students/{st[0]['id']}").text
ok("Online registration form" in sp and "GHSS Test" in sp, "full form answers visible on the student page")
r = spost("/register", reg, files={"photo": ("p.png", png(), "image/png")}, ip="10.0.0.2")
ok(val("SELECT COUNT(*) FROM students WHERE phone='9000007004'") == 1, "double submission does not duplicate the student")
spost("/subscribe", {"email": "News@Test.in"})
ok(val("SELECT COUNT(*) FROM site_subscribers WHERE email='news@test.in'") == 1, "newsletter signup saved")
codes = [spost("/enquiry", {"name": f"Flood {i}", "phone": f"90000071{i:02d}", "course": agda["slug"]}, ip="10.9.9.9").status_code for i in range(8)]
ok(codes[:6] == [303] * 6 and codes[6] == 422, "more than 6 submissions an hour from one connection are blocked")
r = requests.post(SITE + "/enquiry", data={"name": "x", "phone": "9000007999"}, headers={"Origin": "https://evil.example"}, allow_redirects=False)
ok(r.status_code == 403, "cross-site form posts are refused")

print("\n7. Safety & SEO")
ok(sget("/media/student-photos/x.png").status_code == 404 and sget("/media/site/../student-docs/x").status_code == 404, "media route only serves the public folder")
h = requests.get(SITE + "/")
ok("content-security-policy" in {k.lower() for k in h.headers} and h.headers.get("x-frame-options") == "SAMEORIGIN", "security headers set")
ok('<link rel="canonical"' in h.text and 'application/ld+json' in h.text and 'og:image' in h.text, "canonical, Open Graph and structured data present")
ok("Disallow: /verify/" in sget("/robots.txt").text, "robots.txt keeps certificate pages out of Google")
ok(sget("/no-such-page").status_code == 404 and "Page not found" in sget("/no-such-page").text, "friendly 404 page")

print(f"\n{passed} passed, {failed} failed")
