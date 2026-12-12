"""Excel template import: required fields, last-4-digits only, updates by mobile number, both sheets.
Usage: DEV_STATE=../devstate python3 tests/excel_import_test.py"""
import io, os, re, sqlite3, sys
sys.path.insert(0, os.path.dirname(__file__))
from openpyxl import load_workbook
from flows_lib import BASE, H, DBF, q, one, val, ok, login, post, summary  # noqa: E402

TPL = os.path.join(os.path.dirname(__file__), "..", "public", "templates", "psglobalhub-import-template.xlsx")
owner = login("owner@demo.test", "OwnerPass@123")
owner.post(BASE + "/scope", data={"entity_id": "1", "branch_id": ""}, headers=H, allow_redirects=False)
branch = val("SELECT id FROM branches WHERE entity_id = 1 ORDER BY id LIMIT 1")
existing = one("SELECT id, phone, name FROM staff_members WHERE entity_id = 1 AND phone IS NOT NULL ORDER BY id LIMIT 1")

print("\n1. Template download")
r = owner.get(BASE + "/templates/psglobalhub-import-template.xlsx")
ok(r.status_code == 200 and r.content[:2] == b"PK", "template downloads from the import page")
ok("Download Excel template" in owner.get(BASE + "/import").text, "import page offers the template")

wb = load_workbook(TPL)
st, cl = wb["Staff"], wb["Clients"]
def put(ws, row, values):
    for i, v in enumerate(values, start=1):
        ws.cell(row=row, column=i, value=v)
# Staff: name, mobile, id type, last4, gender, dob, designation, service, employment, pay, exp, languages, skills, address, area, district, state, joined, bank, notes
put(st, 3, ["Xl Test Nurse One", "9000006601", "Aadhaar card", "123412349876", "Female", "15/06/1990", "", "Home Nursing", "Permanent", 850, 6, "Malayalam", "Ryles tube", "Addr", "Feroke", "Kozhikode", "Kerala", "01/04/2025", "", ""])
put(st, 4, ["Xl Test Nurse Two", "9000006602", "Voter ID", "0042", "Male"])
put(st, 5, ["Xl Missing Phone", "", "Aadhaar card", "1111"])
put(st, 6, ["Xl Missing Id", "9000006604", "", ""])
put(st, 7, ["Xl Same Phone", "9000006601", "Aadhaar card", "2222"])
put(st, 8, [existing["name"], existing["phone"], "Aadhaar card", "5555", None, None, None, None, None, 999])
# Clients: name, mobile, id type, last4, alt, email, patient, age, pgender, condition, service, address, area, lat, lng, notes
put(cl, 3, ["Xl Test Family", "9000006701", "Aadhaar card", "XXXX XXXX 7302", "", "", "Xl Patient", 81, "Female", "Bedridden", "Elderly Care", "Addr", "Nadakkavu", 11.2671, 75.7739, ""])
put(cl, 4, ["Xl Family No Id", "9000006702", "Aadhaar card", "12"])
buf = io.BytesIO(); wb.save(buf); data = buf.getvalue()

def run(mode):
    r = owner.post(BASE + "/import", data={"branch_id": branch, "type": "", "mode": mode},
                   files={"file": ("active-people.xlsx", data, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}, headers=H, allow_redirects=False)
    job = re.search(r"job=([a-f0-9-]+)", r.headers.get("location", "")).group(1)
    tot = {"created": 0, "updated": 0, "skipped": 0, "errors": []}; off = 0
    while True:
        d = owner.post(BASE + "/import/chunk", data={"job": job, "offset": off, "mode": mode}, headers=H).json()
        for k in ("created", "updated", "skipped"): tot[k] += d[k]
        tot["errors"] += d["errors"]; off = d["next"]
        if off >= d["total"]: return tot, d.get("label")

print("\n2. Preview")
p, label = run("preview")
ok(label == "Excel template (staff & clients)", "recognised as the Excel template")
ok(p["created"] == 3 and p["updated"] == 1 and p["skipped"] == 4, f"3 new, 1 update, 4 rejected ({p['created']}/{p['updated']}/{p['skipped']})")
errs = " | ".join(p["errors"])
ok("Staff sheet, row 5: missing a valid 10-digit mobile number" in errs, "row 5 reported: no mobile number")
ok("Staff sheet, row 6: missing ID proof type, last 4 digits of the ID number" in errs, "row 6 reported: no ID proof")
ok("Staff sheet, row 7: mobile number 9000006601 is already used by an earlier row" in errs, "row 7 reported: same mobile as row 3")
ok("Clients sheet, row 4: missing last 4 digits" in errs, "clients row 4 reported: ID digits too short")
ok("EXAMPLE" not in errs and not q("SELECT id FROM staff_members WHERE name LIKE 'Xl %'"), "example row skipped; preview saved nothing")

print("\n3. Import")
i, _ = run("import")
ok(i["created"] == 3 and i["updated"] == 1, "imported 3 new people and updated 1")
n1 = one("SELECT * FROM staff_members WHERE phone = '9000006601'")
ok(n1["id_proof_type"] == "aadhaar" and n1["id_proof_last4"] == "9876", "full Aadhaar number pasted → only last 4 digits (9876) kept")
ok(n1["status"] == "available" and n1["employment"] == "permanent" and n1["dob"] == "1990-06-15" and n1["daily_rate"] == 850 and n1["service_type"] == "home_nursing", "staff details, dates and lists read correctly")
ok(one("SELECT id_proof_last4 FROM staff_members WHERE phone = '9000006602'")["id_proof_last4"] == "0042", "leading zero kept (0042)")
up = one("SELECT * FROM staff_members WHERE id = ?", existing["id"])
ok(up["id_proof_last4"] == "5555" and up["daily_rate"] == 999 and up["name"] == existing["name"], "existing staff (same mobile) updated with ID proof, not duplicated")
c = one("SELECT * FROM clients WHERE phone = '9000006701'")
ok(c["status"] == "active" and c["id_proof_last4"] == "7302" and c["patient_age"] == 81 and c["service_type"] == "elderly_care" and abs(c["lat"] - 11.2671) < 1e-6, "client imported as active with ID proof and details")
ok(not q("SELECT id FROM staff_members WHERE phone IN ('9000006604')") and not q("SELECT id FROM clients WHERE phone = '9000006702'"), "rows without ID proof were not imported")
con = sqlite3.connect(DBF)
hits = sum(con.execute(f"SELECT COUNT(*) FROM {t} WHERE " + " OR ".join(f"CAST({c} AS TEXT) LIKE '%123412349876%'" for c in cols)).fetchone()[0]
           for t, cols in [("staff_members", ["id_proof_last4", "notes", "address"]), ("clients", ["id_proof_last4", "notes"])])
ok(hits == 0, "the full Aadhaar number is stored nowhere")
i2, _ = run("import")
ok(i2["created"] == 0 and val("SELECT COUNT(*) FROM staff_members WHERE phone = '9000006601'") == 1, "importing the same file again creates no duplicates")

print("\n4. Forms keep only the last 4 digits too")
sid = n1["id"]
r = post(owner, f"/m/staff/{sid}", {"branch_id": n1["branch_id"], "name": n1["name"], "phone": n1["phone"], "employment": "permanent", "status": "available", "verification": "pending", "id_proof_type": "aadhaar", "id_proof_last4": "5678 1234 4321"})
ok(val("SELECT id_proof_last4 FROM staff_members WHERE id = ?", sid) == "4321", "typing a full number in the staff form keeps 4321")
summary()
