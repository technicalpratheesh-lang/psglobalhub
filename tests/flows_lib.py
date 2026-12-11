"""Shared helpers for the HTTP tests (same as flows.py)."""
import glob, os, re, sqlite3, sys, requests

BASE = "http://127.0.0.1:8787"
H = {"Origin": BASE}
STATE = os.environ.get("DEV_STATE", os.path.join(os.path.dirname(__file__), "..", ".wrangler", "state"))
DBF = glob.glob(STATE + "/v3/d1/miniflare-D1DatabaseObject/*.sqlite")[0]
_c = {"passed": 0, "failed": 0}

def q(sql, *p):
    con = sqlite3.connect(DBF); con.row_factory = sqlite3.Row
    rows = [dict(r) for r in con.execute(sql, p).fetchall()]; con.close(); return rows
def one(sql, *p):
    r = q(sql, *p); return r[0] if r else None
def val(sql, *p):
    r = one(sql, *p); return list(r.values())[0] if r else None
def ok(cond, label):
    _c["passed" if cond else "failed"] += 1
    print("  ✔" if cond else "  ✘", label)
def login(who, pw="Demo@1234"):
    s = requests.Session()
    r = s.post(BASE + "/login", data={"login": who, "password": pw}, headers=H, allow_redirects=False)
    assert r.status_code == 302, (who, r.status_code)
    return s
def post(s, url, data=None, files=None):
    r = s.post(BASE + url, data=data or {}, files=files, headers=H, allow_redirects=False)
    if r.status_code >= 500: print("    !! 500", url, r.text[:200])
    return r
def loc_id(r):
    m = re.search(r"/m/[a-z-]+/(\d+)", r.headers.get("location", "")); return int(m.group(1)) if m else 0
def today():
    return val("SELECT date('now','+330 minutes')")
def summary():
    print(f"\n{_c['passed']} passed, {_c['failed']} failed")
    sys.exit(1 if _c["failed"] else 0)
