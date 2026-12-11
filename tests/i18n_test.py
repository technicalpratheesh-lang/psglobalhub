"""Language checks: switcher, per-user setting, translated menus/forms/messages/field app, dark-mode cookie.
Usage: DEV_STATE=… python3 tests/i18n_test.py   (dashboard on :8787 with demo data)"""
import glob, os, re, sqlite3, requests

B = os.environ.get("BASE", "http://127.0.0.1:8787"); H = {"Origin": B}
DBF = glob.glob(os.environ["DEV_STATE"] + "/v3/d1/miniflare-D1DatabaseObject/*.sqlite")[0]
passed = failed = 0
def ok(c, label):
    global passed, failed
    if c: passed += 1; print("  ✔", label)
    else: failed += 1; print("  ✘", label)
def val(sql, *p):
    c = sqlite3.connect(DBF); r = c.execute(sql, p).fetchone(); c.close(); return r[0] if r else None
def login(who, pw="Demo@1234"):
    s = requests.Session()
    assert s.post(B + "/login", data={"login": who, "password": pw}, headers=H, allow_redirects=False).status_code == 302
    return s
ML = re.compile("[ഀ-ൿ]"); TA = re.compile("[஀-௿]")

print("\n1. Signed out")
anon = requests.Session()
r = anon.get(B + "/login")
ok('action="/lang"' in r.text and "മലയാളം" in r.text and "தமிழ்" in r.text, "login page has the language switcher")
anon.post(B + "/lang", data={"lang": "ta"}, headers={**H, "Referer": B + "/login"})
r = anon.get(B + "/login")
ok('lang="ta"' in r.text and "உள்நுழை" in r.text and "மீண்டும் வருக" in r.text, "login page in Tamil after choosing தமிழ்")
r = anon.post(B + "/login", data={"login": "x@y.z", "password": "bad"}, headers=H)
ok("கடவுச்சொல் தவறு" in r.text, "wrong-password message in Tamil")

print("\n2. Owner switches to Malayalam")
owner = login("owner@demo.test", "OwnerPass@123")
owner.post(B + "/lang", data={"lang": "ml"}, headers={**H, "Referer": B + "/"})
oid = val("SELECT id FROM users WHERE email='owner@demo.test'")
ok(val("SELECT lang FROM users WHERE id=?", oid) == "ml", "choice saved on the user")
home = owner.get(B + "/").text
ok('lang="ml"' in home and "ഡാഷ്ബോർഡ്" in home and "ക്ലയന്റുകൾ" in home and "ഡ്യൂട്ടികൾ" in home, "sidebar menu in Malayalam")
ok("നടക്കുന്ന ഡ്യൂട്ടികൾ" in home and ("സുപ്രഭാതം" in home or "ശുഭ ഉച്ച" in home or "ശുഭ സന്ധ്യ" in home), "dashboard tiles and greeting in Malayalam")
lst = owner.get(B + "/m/clients").text
ok("ക്ലയന്റുകൾ" in lst and "ഫിൽട്ടറുകൾ" in lst and "രേഖകൾ" in lst, "list page (title, filters, count) in Malayalam")
ok("സജീവം" in owner.get(B + "/m/duties").text, "status badges translated (Active → സജീവം)")
form = owner.get(B + "/m/clients/new").text
ok("ബ്രാഞ്ച്" in form and "സേവ് ചെയ്യുക" in form and "റദ്ദാക്കുക" in form, "form labels and buttons in Malayalam")
r = owner.post(B + "/m/clients", data={"branch_id": "1", "name": "", "kind": "family", "status": "active"}, headers=H)
ok(r.status_code == 422 and "നിർബന്ധമാണ്" in r.text, "validation message in Malayalam")
ok("ശമ്പള വിതരണം" in owner.get(B + "/payroll").text, "untouched page (payroll) translated by the safety net")
ok(owner.get(B + "/m/clients?export=csv").status_code == 200, "CSV export still works")

print("\n3. Nurse field app in Tamil")
nurse_uid = val("SELECT id FROM users WHERE role='nurse' LIMIT 1")
phone = val("SELECT phone FROM users WHERE id=?", nurse_uid)
nurse = login(phone)
nurse.post(B + "/lang", data={"lang": "ta"}, headers={**H, "Referer": B + "/field"})
f = nurse.get(B + "/field").text
ok("செக் இன்" in f or "உங்களுக்குப் பணி" in f, "check-in / duty text in Tamil")
ok("SOS — அலுவலகத்திற்குத் தெரிவி" in f and "இருப்பிடப் பகிர்வு முடக்கத்தில்" in f, "SOS button and GPS status in Tamil")
ok("var T=" in f and "அனுப்ப முடியவில்லை" in f, "GPS script messages in Tamil")

print("\n4. Every screen works in Malayalam and Tamil")
import subprocess
for lang in ("ml", "ta"):
    c = sqlite3.connect(DBF); c.execute("UPDATE users SET lang=?", (lang,)); c.commit(); c.close()
    out = subprocess.run(["python3", os.path.join(os.path.dirname(__file__), "smoke.py")], capture_output=True, text=True).stdout.strip().splitlines()[-1]
    ok(out.endswith(" 0 failures"), f"smoke test in {lang}: {out}")
c = sqlite3.connect(DBF); c.execute("UPDATE users SET lang=NULL"); c.commit(); c.close()

print("\n5. Dark mode")
owner.cookies.set("ch_theme", "dark")
ok('class="h-full bg-slate-50 dark"' in owner.get(B + "/").text, "dark theme cookie renders the dark layout")
print(f"\n{passed} passed, {failed} failed")
