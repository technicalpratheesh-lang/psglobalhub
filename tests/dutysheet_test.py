"""Start fresh (wipe one business) + Tata duty-sheet import. Fictitious names and 90000xxxxx numbers only."""
import io, re, datetime
from openpyxl import Workbook
from flows_lib import *

HEAD = ['Sl. No.', 'Client / payer', 'Client locality', 'Client phone', 'Assigned staff', 'Old Staff Registration No. (required)', 'Staff phone',
        'Staff Aadhaar (last 4)', 'Client Duty Start', 'Client Duty End (auto)', 'Staff Duty Start', 'Staff Duty End (auto)', 'Repeat both cycles',
        'Staff last worked date', 'Pool status', 'Office Attention', 'Service', 'Shift', 'Branch / district', 'Basis', 'Client charge (₹)', 'Staff pay (₹)',
        'Commission (₹)', 'Staff advance for this duty (₹)', 'Client received for this duty (₹)', 'Client balance (₹)', 'Client payment status',
        'PSGlobalHub duty code', 'PSGlobalHub client ID', 'PSGlobalHub staff ID', 'Old Client Registration No.', 'Client Aadhaar (last 4)',
        'Client cycle days (if other than 28)', 'Staff cycle days (if other than 28)', 'Notes / payment reference']
def row(**k):
    base = dict(zip(HEAD, [None] * len(HEAD)))
    base.update({'Pool status': 'Active', 'Office Attention': 'Verified', 'Service': 'Home Nursing', 'Shift': '24h live-in', 'Branch / district': 'Kozhikode',
                 'Basis': 'Per cycle', 'Repeat both cycles': 'No', 'Client charge (₹)': 24000, 'Staff pay (₹)': 21000, 'Commission (₹)': 3000})
    base.update({HEAD[[h.split(' (')[0].lower() for h in HEAD].index(a.replace('_', ' '))] if a.replace('_', ' ') in [h.split(' (')[0].lower() for h in HEAD] else a: v for a, v in k.items()})
    return base
def sheet(rows):
    wb = Workbook(); ws = wb.active; ws.title = 'Duty Entry'
    ws['B2'] = 'Tata Home Nursing Duty Intake'; ws['B5'] = 'View date'; ws['C5'] = datetime.datetime(2026, 12, 17)
    for i, h in enumerate(HEAD): ws.cell(row=7, column=2 + i, value=h)
    for n, r in enumerate(rows):
        for i, h in enumerate(HEAD): ws.cell(row=8 + n, column=2 + i, value=r.get(h))
    wb.create_sheet('Office Guide')['B2'] = 'Duty Entry Guide'
    b = io.BytesIO(); wb.save(b); return b.getvalue()

R = [
    row(**{'Sl. No.': 1, 'Client / payer': 'Testfam Alpha', 'Client locality': 'Testnagar', 'Client phone': '09000055501', 'Assigned staff': 'nurse testone',
           'Old Staff Registration No. (required)': '7001', 'Staff phone': '9000055601', 'Staff Aadhaar (last 4)': '4321', 'Client Duty Start': '12/12/2026',
           'Staff Duty Start': '12/12/2026', 'Staff advance for this duty (₹)': 2000, 'Old Client Registration No.': '9901'}),
    # same client, replacement staff; staff start typed as a real Excel date that Excel read month-first (2 Dec → 12 Feb)
    row(**{'Sl. No.': 2, 'Client / payer': 'Testfam Alpha', 'Client phone': '9000055501', 'Assigned staff': 'Nurse Testtwo', 'Old Staff Registration No. (required)': '7002',
           'Staff phone': '9000055602', 'Client Duty Start': '12/12/2026', 'Staff Duty Start': datetime.datetime(2026, 2, 12), 'Old Client Registration No.': '9901'}),
    # the same person as row 1 under another old number (same phone, same name)
    row(**{'Sl. No.': 3, 'Client / payer': 'Testfam Beta', 'Client phone': '+971 500000001', 'Assigned staff': 'Nurse Testone', 'Old Staff Registration No. (required)': '7010',
           'Staff phone': '9000055601', 'Client Duty Start': '01-12-2026', 'Staff Duty Start': '15/12/2026', 'Service': 'Home Maid / Housekeeping',
           'Branch / district': 'Nowhereland', 'Old Client Registration No.': '9902', 'Repeat both cycles': 'Yes'}),
    # missing staff name → not imported
    row(**{'Sl. No.': 4, 'Client / payer': 'Testfam Gamma', 'Client phone': '9000055503', 'Old Staff Registration No. (required)': '7003', 'Client Duty Start': '12/12/2026',
           'Staff Duty Start': '12/12/2026', 'Old Client Registration No.': '9903'}),
    # full 12-digit Aadhaar typed by mistake → only last 4 kept; 11-digit phone kept and flagged
    row(**{'Sl. No.': 5, 'Client / payer': 'Testfam Delta', 'Client phone': '90000555044', 'Assigned staff': 'Nurse Testfive', 'Old Staff Registration No. (required)': '7005',
           'Staff phone': '9000055605', 'Staff Aadhaar (last 4)': '1111 2222 9876', 'Client Duty Start': '10/12/2026', 'Staff Duty Start': '10/12/2026', 'Old Client Registration No.': '9905'}),
]

o = login("owner@demo.test", "OwnerPass@123")
post(o, "/test-users/create")
E = 1
dcs = {t: val(f"SELECT COUNT(*) FROM {t} WHERE entity_id=2") for t in ['clients', 'staff_members', 'assignments', 'users', 'transactions']}
acad = {t: val(f"SELECT COUNT(*) FROM {t} WHERE entity_id=3") for t in ['students', 'admissions', 'users', 'batches']}
tata_users = [u['email'] for u in q("SELECT email FROM users WHERE entity_id=1 AND role<>'owner'")]

print("1. Start fresh")
r = o.get(BASE + f"/entities/{E}/reset", headers=H); ok(r.status_code == 200 and "Type TATA" in r.text, "owner sees the start-fresh page with counts")
n = login("reception@demo.test") if val("SELECT 1 FROM users WHERE email='reception@demo.test'") else None
if n: ok(n.get(BASE + f"/entities/{E}/reset", headers=H).status_code in (302, 403), "non-owner cannot open it")
ok("/entities/1/reset" in o.get(BASE + "/m/entities/1", headers=H).text, "'Start fresh…' action on the business page")
post(o, f"/entities/{E}/reset", {"confirm": "nope"})
ok(val("SELECT COUNT(*) FROM clients WHERE entity_id=1") > 0, "wrong confirmation word deletes nothing")
backups_before = len(re.findall(r"manual\.sql\.gz", o.get(BASE + "/backups", headers=H).text))
ok("Take a backup first" in o.get(BASE + f"/entities/{E}/reset", headers=H).text, "step 1 asks for a backup")
post(o, f"/entities/{E}/reset", {"confirm": "tata"})
ok(val("SELECT COUNT(*) FROM clients WHERE entity_id=1") > 0, "without a fresh backup nothing is deleted")
r = post(o, "/backups/run", {"to": f"/entities/{E}/reset"})
ok(r.headers.get("location", "").endswith(f"/entities/{E}/reset"), "backup button returns to the start-fresh page")
ok("Backup saved" in o.get(BASE + f"/entities/{E}/reset", headers=H).text, "page shows the backup is done")
r = post(o, f"/entities/{E}/reset", {"confirm": "tata"})
ok(r.status_code == 302 and "/import" in r.headers.get("location", ""), "reset finishes and goes to Data import")
left = {t: val(f"SELECT COUNT(*) FROM {t} WHERE entity_id=1") for t in ['clients', 'staff_members', 'assignments', 'transactions', 'salaries', 'advances', 'invoices', 'enquiries', 'alerts', 'visitors', 'call_logs']}
ok(not any(left.values()), f"every Tata record is gone {left}")
ok(val("SELECT COUNT(*) FROM users WHERE entity_id=1 AND role<>'owner' AND is_active=1") == 0, f"Tata logins removed ({len(tata_users)} before)")
ok(tata_users and val("SELECT COUNT(*) FROM users WHERE email=?", tata_users[0]) == 0, "…deleted, not just switched off")
ok({t: val(f"SELECT COUNT(*) FROM {t} WHERE entity_id=2") for t in dcs} == dcs, "DearCare Services untouched")
ok({t: val(f"SELECT COUNT(*) FROM {t} WHERE entity_id=3") for t in acad} == acad, "DearCare Academy untouched")
ok(val("SELECT COUNT(*) FROM branches WHERE entity_id=1") > 0 and val("SELECT COUNT(*) FROM accounts WHERE entity_id=1") > 0, "branches and account names kept")
ok(val("SELECT COUNT(*) FROM sequences WHERE key LIKE 'TATA-%'") == 0, "Tata numbering restarts")
ok(len(re.findall(r"manual\.sql\.gz", o.get(BASE + "/backups", headers=H).text)) == backups_before + 1, "the backup is listed under Backups")
o = login("owner@demo.test", "OwnerPass@123"); ok(o.get(BASE + "/", headers=H).status_code == 200, "owner still signs in")

print("2. Duty sheet import")
o.get(BASE + "/workspace/1?to=/import", headers=H)
kkd = val("SELECT id FROM branches WHERE entity_id=1 ORDER BY id LIMIT 1")
def upload(mode):
    r = o.post(BASE + "/import", data={"branch_id": kkd, "mode": mode}, files={"file": ("TATA_DUTY.xlsx", sheet(R))}, headers=H, allow_redirects=False)
    job = re.search(r"job=([a-f0-9-]+)", r.headers.get("location", "")).group(1)
    return o.post(BASE + "/import/chunk", data={"job": job, "offset": 0, "mode": mode, "size": 20}, headers=H).json()
d = upload("preview")
ok(d["duties"] == 4 and d["clients"] == 3 and d["staff"] == 3 and val("SELECT COUNT(*) FROM assignments WHERE entity_id=1") == 0, f"preview: 4 duties, 3 clients, 3 staff, nothing saved ({d['duties']}/{d['clients']}/{d['staff']})")
errs = " | ".join(d["errors"])
ok("missing staff name" in errs, "row without staff name reported")
ok("swapped day and month" in errs and "7010" in errs and "Nowhereland" in errs and "not 10 digits" in errs, "warnings: swapped date, same person under two numbers, unknown branch, odd phone")
d = upload("import")
ok(d["created"] == 10 and val("SELECT COUNT(*) FROM assignments WHERE entity_id=1") == 4, f"import creates 3 clients + 3 staff + 4 duties ({d['created']})")
a1 = one("SELECT a.*, c.phone cp, s.id_proof_last4 l4 FROM assignments a JOIN clients c ON c.id=a.client_id JOIN staff_members s ON s.id=a.staff_member_id WHERE a.notes LIKE '%duty sheet row 8.%'")
ok(a1["duty_code"] == "TATA-DT-000001" and a1["start_date"] == "2026-12-12" and a1["end_date"] == "2027-01-08" and a1["auto_renew"] == 0, "duty 1: code, start, end after 28 days, no repeat")
ok(a1["billing_mode"] == "fixed" and a1["plan_amount"] == 24000 and a1["staff_rate"] == 750 and a1["cp"] == "9000055501" and a1["l4"] == "4321", "duty 1: ₹24,000 per cycle, staff ₹750/day, phone without leading 0, Aadhaar last 4")
ok(one("SELECT start_date FROM assignments WHERE notes LIKE '%duty sheet row 9.%'")["start_date"] == "2026-12-02", "Excel's month-first date turned back to 2 Dec")
a3 = one("SELECT a.auto_renew, a.end_date, s.legacy_id, s.notes, c.phone FROM assignments a JOIN staff_members s ON s.id=a.staff_member_id JOIN clients c ON c.id=a.client_id WHERE a.notes LIKE '%duty sheet row 10.%'")
ok(a3["legacy_id"] == "7001" and "7010" in (a3["notes"] or ""), "same phone + name under another old number → one staff member")
ok(a3["auto_renew"] == 1 and a3["end_date"] is None and a3["phone"] == "+971500000001", "'Yes' repeat keeps renewing; foreign number kept with +")
ok(val("SELECT COUNT(*) FROM clients WHERE entity_id=1 AND legacy_id='9901'") == 1, "client with two duties stored once")
ok(val("SELECT id_proof_last4 FROM staff_members WHERE legacy_id='7005'") == "9876", "full Aadhaar typed → only last 4 digits kept")
ok(val("SELECT COUNT(*) FROM advances WHERE entity_id=1 AND amount=2000 AND kind='advance'") == 1, "staff advance recorded (no Daybook entry)")
ok(val("SELECT COUNT(*) FROM assignments WHERE entity_id=1 AND status='active'") == 4, "all rows loaded as active")
d = upload("import")
ok(d["created"] == 0 and val("SELECT COUNT(*) FROM assignments WHERE entity_id=1") == 4 and val("SELECT COUNT(*) FROM advances WHERE entity_id=1") == 1, "importing the same sheet again duplicates nothing")
for u in ["/", "/m/duties", "/m/clients", "/m/staff", "/attendance-board", "/m/advances", "/payroll"]:
    ok(o.get(BASE + u, headers=H).status_code == 200, f"{u} opens")
summary()
