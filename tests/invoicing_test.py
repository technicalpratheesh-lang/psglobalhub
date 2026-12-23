"""Service invoices (rates typed on the invoice), branded invoice/receipt with logo, receipt share links, addresses.
Fictitious data only. Usage: DEV_STATE=../devstate python3 tests/invoicing_test.py"""
import json, os, re, sys, urllib.parse
sys.path.insert(0, os.path.dirname(__file__))
from flows_lib import BASE, H, q, one, val, ok, login, post, loc_id, today, summary  # noqa: E402
import requests

T = today()
mgr, fin, rec = login("manager@demo.test"), login("finance@demo.test"), login("reception@demo.test")
print("0. Addresses")
ok("Spencer Plaza" in val("SELECT address FROM entities WHERE code='TATA'") and "9142 113 114" in val("SELECT phone FROM entities WHERE code='TATA'"), "Tata address and phones updated")
ok("Amar Building" in val("SELECT address FROM entities WHERE code='DCA'") and val("SELECT website FROM entities WHERE code='DCA'") == "www.dearcareacademy.in", "Academy address, phones, email, website updated")

ok("HiLITE Business Park" in val("SELECT address FROM entities WHERE code='DCS'") and val("SELECT legal_name FROM entities WHERE code='DCS'") == "DearCare Medical and Health Care Services LLP", "DearCare Services address and legal name updated")

print("1. Service list")
pg = mgr.get(BASE + "/invoices/service/new").text
ok("Injection — IM" in pg and "IV drip / infusion" in pg and "Wound dressing — small" in pg, "predefined medical services offered")
ok(json.loads(re.search(r"var L=(\{.*?\});", pg).group(1)).get("IV drip / infusion") == 0, "default rates are ₹0")
cl = loc_id(post(mgr, "/m/clients", {"branch_id": 1, "name": "Invoice Family", "phone": "9000082001", "kind": "family", "status": "active", "patient_name": "Sample Patient E", "address": "Sample Road"}))

print("2. Service invoice")
rows = {"client_id": cl, "invoice_date": T, "due_on": T, "item_name": ["Injection — IM", "IV drip / infusion", "Wound dressing — small"], "item_qty": ["2", "1", "1"], "item_rate": ["0", "0", "0"]}
post(mgr, "/invoices/service", rows)
ok(not val("SELECT id FROM invoices WHERE client_id=?", cl), "total ₹0 refused (type the rates)")
r = post(mgr, "/invoices/service", {**rows, "item_rate": ["150", "800", "300"], "discount": "50", "remember": "1"})
inv = one("SELECT * FROM invoices WHERE client_id=?", cl)
items = json.loads(inv["items_json"]) if inv else []
ok(inv and inv["kind"] == "service" and len(items) == 3 and items[0]["amount"] == 300 and inv["amount"] == 1350 and inv["discount"] == 50, "invoice: 2×150 + 800 + 300 − 50 = ₹1,350")
ok(json.loads(val("SELECT value FROM app_settings WHERE key='inv_services:1'"))[0]["rate"] == 150, "'remember rates' saves them as defaults")
post(mgr, f"/invoices/{inv['id']}/service", {**rows, "item_rate": ["150", "900", "300"], "discount": "0"})
ok(val("SELECT amount FROM invoices WHERE id=?", inv["id"]) == 1500, "rates editable on the invoice while unpaid (now ₹1,500)")
post(mgr, "/invoices/service", {**rows, "item_name": ["Custom bandage kit"], "item_qty": ["1"], "item_rate": ["120"], "client_id": cl})
ok(val("SELECT COUNT(*) FROM invoices WHERE client_id=?", cl) == 2, "a service typed by hand works too")
page = rec.get(BASE + f"/m/invoices/{inv['id']}").text
ok("IV drip / infusion" in page and "Record payment received" in page and "WhatsApp" in page, "reception sees and shares the invoice, and can enter a receipt for it")
doc = mgr.get(BASE + f"/invoices/{inv['id']}/print").text
ok("logo-tata-white.webp" in doc and "INVOICE" in doc and "Spencer Plaza" in doc and "One Thousand Five Hundred Rupees Only" in doc, "branded invoice: Tata logo, address, amount in words")

print("3. Payment and receipt")
acc = val("SELECT id FROM accounts WHERE entity_id=1 AND type='cash' AND active=1 LIMIT 1")
post(fin, f"/invoices/{inv['id']}/receive", {"date": T, "part_account": acc, "part_amount": "1000", "part_mode": "cash"})
tx = one("SELECT * FROM transactions WHERE link_type='invoice' AND link_id=?", inv["id"])
ok(tx and tx["status"] == "draft", "receipt recorded (draft)")
ok(post(mgr, f"/invoices/{inv['id']}/service", {**rows, "item_rate": ["150", "900", "400"]}).status_code in (302, 303) and val("SELECT amount FROM invoices WHERE id=?", inv["id"]) == 1500, "invoice locked while a receipt waits for approval")
rc = fin.get(BASE + f"/transactions/{tx['id']}/receipt").text
ok("RECEIPT" in rc and "PENDING VERIFICATION" in rc and "One Thousand Rupees Only" in rc and "Invoice " + inv["invoice_no"] in rc, "office copy of the new receipt says pending verification, with amount in words and the invoice")
r = post(fin, f"/invoices/{inv['id']}/receive", {"date": T, "part_account": acc, "part_amount": "1", "part_mode": "cash"})
tp = fin.get(BASE + f"/m/transactions/{tx['id']}").text
tok = val("SELECT share_token FROM transactions WHERE id=?", tx["id"])
m = re.search(r'href="(https://wa\.me/[^"]+)"', tp)
ok("Pending verification" in tp and tok and m and "919000082001" in m.group(1) and f"/r/{tok}" in urllib.parse.unquote(m.group(1)), "receipt shareable at once (WhatsApp to the client); marked pending in the system")
pub = requests.get(BASE + f"/r/{tok}").text
ok("RECEIVED" in pub and "PENDING" not in pub, "customer's copy says Received before approval")
ok(re.search(r'class="x">₹1,500', pub) and re.search(r'class="x">₹1,000', pub) and re.search(r'class="x">₹500', pub), "Acct ₹1,500 · Paid ₹1,000 · Due ₹500")
ok('class="c on"></span>Cash' in pub, "payment mode ticked: Cash")
post(mgr, f"/transactions/{tx['id']}/approve")
ok(val("SELECT status FROM transactions WHERE id=?", tx["id"]) == "approved" and "RECEIVED" in fin.get(BASE + f"/transactions/{tx['id']}/receipt").text, "after approval the office copy says Received too")
tiny = val("SELECT id FROM transactions WHERE link_type='invoice' AND link_id=? AND amount=1", inv["id"])
tiny_tok = None
if tiny:
    fin.get(BASE + f"/m/transactions/{tiny}"); tiny_tok = val("SELECT share_token FROM transactions WHERE id=?", tiny)
    post(mgr, f"/transactions/{tiny}/reject", {"reason": "Entered by mistake"})
    ok("CANCELLED" in requests.get(BASE + f"/r/{tiny_tok}").text, "a rejected receipt's link shows cancelled")
print("3b. Split payment: one receipt")
inv2 = val("SELECT id FROM invoices WHERE client_id=? AND id != ?", cl, inv["id"])
bank = val("SELECT id FROM accounts WHERE entity_id=1 AND type!='cash' AND active=1 LIMIT 1")
r = post(fin, f"/invoices/{inv2}/receive", {"date": T, "part_account": [acc, bank], "part_amount": ["70", "50"], "part_mode": ["cash", "upi"], "part_ref": ["", "UPI777"]})
first = re.search(r"/m/transactions/(\d+)", r.headers.get("location", ""))
ok(first is not None, "after recording, the receipt page opens to share it")
if first:
    fin.get(BASE + f"/m/transactions/{first.group(1)}")
    st = requests.get(BASE + "/r/" + val("SELECT share_token FROM transactions WHERE id=?", int(first.group(1)))).text
    ok("120" in st and 'class="c on"></span>Cash' in st and 'class="c on"></span>UPI' in st and "paid in 2 parts" in st, "cash ₹70 + UPI ₹50 → one receipt for ₹120, both ticked")
ok(requests.get(BASE + "/r/notarealtokenxxxxxxxx").status_code == 404, "unknown receipt link not found")
ok(post(mgr, f"/invoices/{inv['id']}/service", {**rows, "item_rate": ["1", "1", "1"]}).status_code in (302, 303) and val("SELECT amount FROM invoices WHERE id=?", inv["id"]) == 1500, "paid invoice can no longer be changed")
inv_pub = requests.get(BASE + "/i/" + (val("SELECT share_token FROM invoices WHERE id=?", inv["id"]) or "x")).text
ok("PARTLY PAID" in inv_pub and "Balance due" in inv_pub, "customer invoice link shows partly paid and balance")

print("4. Academy receipt look")
dca_acc = val("SELECT id FROM accounts WHERE entity_id=3 AND active=1 LIMIT 1")
if dca_acc:
    o = login("owner@demo.test", "OwnerPass@123")
    o.get(BASE + "/workspace/3", headers=H)
    r = post(o, "/m/transactions", {"branch_id": val("SELECT id FROM branches WHERE entity_id=3 LIMIT 1"), "date": T, "direction": "in", "category": "course_fee", "amount": "5000", "account_id": dca_acc, "mode": "upi", "party_name": "Sample Student", "description": "GDA course fee"})
    t3 = val("SELECT id FROM transactions WHERE entity_id=3 AND party_name='Sample Student'")
    d3 = o.get(BASE + f"/transactions/{t3}/receipt").text if t3 else ""
    ok("logo-dca-white.webp" in d3 and "COURSE" in d3 and "Amar Building" in d3 and 'class="c on"></span>UPI' in d3, "Academy receipt: white DearCare Academy logo, course row, address, UPI ticked")
for u in ["/invoices/services", "/invoices/service/new", f"/invoices/service/new?client_id={cl}", f"/m/invoices/{inv['id']}"]:
    ok(mgr.get(BASE + u).status_code == 200, f"manager {u}")
summary()
