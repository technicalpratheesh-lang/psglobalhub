"""Imports the real backup files through the Import screen (preview, then import, then re-import to prove no duplicates).
Usage: DEV_STATE=… BACKUPS=folder python3 tests/import_test.py   (files: nurse-review, client-master, duty-review, payment-history, DearCare_Daybook_*.tar.gz)"""
import glob, os, re, sqlite3, requests

B = os.environ.get("BASE", "http://127.0.0.1:8787"); H = {"Origin": B}
STATE = os.environ["DEV_STATE"]; DIR = os.environ["BACKUPS"]
DBF = glob.glob(STATE + "/v3/d1/miniflare-D1DatabaseObject/*.sqlite")[0]
def val(sql, *p):
    c = sqlite3.connect(DBF); r = c.execute(sql, p).fetchone(); c.close(); return r[0] if r else None

s = requests.Session()
assert s.post(B + "/login", data={"login": "owner@demo.test", "password": "OwnerPass@123"}, headers=H, allow_redirects=False).status_code == 302
TATA = val("SELECT id FROM branches WHERE entity_id = 1 AND code = 'KKD'")

def run(path, mode):
    with open(path, "rb") as fh:
        r = s.post(B + "/import", data={"branch_id": str(TATA), "type": "", "mode": mode}, files={"file": (os.path.basename(path), fh)}, headers=H, allow_redirects=False)
    assert r.status_code == 302, (path, r.status_code, r.text[:300])
    job = re.search(r"job=([a-f0-9-]+)", r.headers["location"]).group(1)
    tot = {"created": 0, "updated": 0, "skipped": 0, "errors": []}; off = 0
    while True:
        d = s.post(B + "/import/chunk", data={"job": job, "offset": off, "mode": mode}, headers=H)
        assert d.status_code == 200, (path, d.status_code, d.text[:400])
        d = d.json()
        for k in ("created", "updated", "skipped"): tot[k] += d[k]
        tot["errors"] += d["errors"]; off = d["next"]
        if off >= d["total"]: break
    print(f"  {mode:8} {os.path.basename(path)[:34]:34} {d.get('label',''):28} new {tot['created']:>6}  upd {tot['updated']:>4}  skip {tot['skipped']:>5}  errors {len(tot['errors'])}" + (f"  e.g. {tot['errors'][0]}" if tot["errors"] else ""))
    return tot

files = [glob.glob(DIR + "/nurse-review-*.json")[0], glob.glob(DIR + "/client-master-*.json")[0], glob.glob(DIR + "/duty-review-*.json")[0],
         glob.glob(DIR + "/payment-history-*.json")[0], sorted(glob.glob(DIR + "/DearCare_Daybook_2026-*.tar.gz"))[-1]]
print("Preview (nothing saved):")
for f in files: run(f, "preview")
assert val("SELECT COUNT(*) FROM staff_members") == 0, "preview must not save"
print("Import:")
for f in files: run(f, "import")
print("Import again (must not duplicate):")
for f in files: run(f, "import")

q = lambda sql: val(sql)
SUM_R = "SELECT SUM(amount) FROM transactions WHERE legacy_ref LIKE 'V1R:%'"
SUM_S = "SELECT SUM(net) FROM salaries WHERE status='history'"
print("\nIn the database now:")
print("  staff (Tata)          ", q("SELECT COUNT(*) FROM staff_members WHERE entity_id = 1"))
print("  clients (Tata)        ", q("SELECT COUNT(*) FROM clients WHERE entity_id = 1"), " of which created from duties:", q("SELECT COUNT(*) FROM clients WHERE source = 'V1 duty import'"))
print("  duties                ", q("SELECT COUNT(*) FROM assignments"), " active:", q("SELECT COUNT(*) FROM assignments WHERE status='active'"), " completed:", q("SELECT COUNT(*) FROM assignments WHERE status='completed'"), " with staff rate:", q("SELECT COUNT(*) FROM assignments WHERE staff_rate > 0"))
print("  V1 receipts           ", q("SELECT COUNT(*) FROM transactions WHERE legacy_ref LIKE 'V1R:%'"), " total ₹", f"{q(SUM_R):,.0f}", " linked to a client:", q("SELECT COUNT(*) FROM transactions WHERE legacy_ref LIKE 'V1R:%' AND party_id IS NOT NULL"))
print("  bank/cash accounts    ", q("SELECT GROUP_CONCAT(name, ', ') FROM accounts WHERE entity_id = 1"))
print("  salary history        ", q("SELECT COUNT(*) FROM salaries WHERE status='history'"), " ₹", f"{q(SUM_S):,.0f}", " staff with daily rate:", q("SELECT COUNT(*) FROM staff_members WHERE daily_rate > 0"))
print("  Daybook payments      ", q("SELECT COUNT(*) FROM transactions WHERE legacy_ref LIKE 'DB:%'"), " enquiries:", q("SELECT COUNT(*) FROM enquiries WHERE legacy_ref LIKE 'DB:%'"), " professionals:", q("SELECT COUNT(*) FROM staff_members WHERE legacy_id LIKE 'DB:%'"))
print("  salaries due (must be 0)", q("SELECT COUNT(*) FROM salaries WHERE status IN ('draft','approved')"))
for p in ["/", "/m/staff", "/m/clients", "/m/duties", "/m/transactions", "/m/salaries?status=history", "/reports/profit-loss?from=2026-03-01&to=2026-12-31", "/m/accounts", "/attendance-board", "/payroll"]:
    r = s.get(B + p); print(f"  GET {p:50} {r.status_code}")
    assert r.status_code == 200
