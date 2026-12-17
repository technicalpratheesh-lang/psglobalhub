"""Split payments: one payment as part cash + part UPI (Day book form, invoice receipt, salary payment). Fictitious data.
Usage: DEV_STATE=../devstate python3 tests/split_payment_test.py"""
import os, sqlite3, sys
sys.path.insert(0, os.path.dirname(__file__))
from flows_lib import BASE, H, DBF, q, one, val, ok, login, post, loc_id, today, summary  # noqa: E402

T = today()
fin, mgr = login("finance@demo.test"), login("manager@demo.test")
KKD = 1
cash = val("SELECT id FROM accounts WHERE entity_id=1 AND type='cash' LIMIT 1")
bank = val("SELECT id FROM accounts WHERE entity_id=1 AND type!='cash' LIMIT 1")
ok(cash and bank, "Tata has a cash and a bank account")
group = lambda tid: q("SELECT * FROM transactions WHERE split_group=(SELECT split_group FROM transactions WHERE id=?) ORDER BY id", tid)

print("1. Day book entry: cash + UPI")
form = fin.get(BASE + "/m/transactions/new", headers=H).text
ok("Split payment (optional)" in form and 'name="split_amount"' in form, "new-entry form has the split section")
r = post(fin, "/m/transactions", {"branch_id": KKD, "date": T, "direction": "in", "category": "client_receipt", "amount": "25000", "account_id": cash, "mode": "cash",
                                  "party_name": "Split Test Family", "split_account_id": cash, "split_amount": "10000", "split_mode": "upi"})
ok(val("SELECT COUNT(*) FROM transactions WHERE party_name='Split Test Family'") == 0, "both parts into the same account refused")
post(fin, "/m/transactions", {"branch_id": KKD, "date": T, "direction": "in", "category": "client_receipt", "amount": "25000", "account_id": cash, "mode": "cash",
                              "party_name": "Split Test Family", "split_account_id": bank, "split_amount": "30000", "split_mode": "upi"})
ok(val("SELECT COUNT(*) FROM transactions WHERE party_name='Split Test Family'") == 0, "second part bigger than the total refused")
t1 = loc_id(post(fin, "/m/transactions", {"branch_id": KKD, "date": T, "direction": "in", "category": "client_receipt", "amount": "25000", "account_id": cash, "mode": "cash",
                                          "party_name": "Split Test Family", "split_account_id": bank, "split_amount": "10000", "split_mode": "upi", "split_reference": "UPI123"}))
g = group(t1)
ok(len(g) == 2 and g[0]["amount"] == 15000 and g[0]["account_id"] == cash and g[1]["amount"] == 10000 and g[1]["account_id"] == bank and g[1]["mode"] == "upi" and g[1]["reference"] == "UPI123",
   "saved as ₹15,000 cash + ₹10,000 UPI (two linked entries)")
ok(all("Split" in x["description"] and "Cash ₹15,000" in x["description"] and "UPI ₹10,000" in x["description"] for x in g), "each part says how the payment was split")
ok(g[0]["voucher_no"] != g[1]["voucher_no"] and all(x["status"] == "draft" for x in g), "own voucher numbers, both drafts")
ok("Split payment" in mgr.get(BASE + "/finance/approvals", headers=H).text, "approvals card marks it as a split payment")
post(mgr, f"/transactions/{g[0]['id']}/approve")
ok(all(x["status"] == "approved" for x in group(t1)), "approving one part approves both")
post(mgr, f"/transactions/{g[1]['id']}/reject", {"reason": "test void"})
ok(all(x["status"] == "void" for x in group(t1)), "voiding one part voids both")
ok("Split payment" not in fin.get(BASE + f"/m/transactions/{t1}/edit", headers=H).text, "split fields only on new entries")

print("2. Invoice receipt split")
inv = one("SELECT * FROM invoices WHERE entity_id=1 AND status IN ('issued','partly_paid') AND amount - paid_amount > 1000 ORDER BY id LIMIT 1")
if not inv:
    con = sqlite3.connect(DBF); cid = con.execute("SELECT id FROM clients WHERE entity_id=1 LIMIT 1").fetchone()[0]
    con.execute("INSERT INTO invoices (entity_id, branch_id, client_id, invoice_no, period_start, period_end, days, rate, amount, paid_amount, due_on, status) VALUES (1,1,?, 'TST-INV-1', ?, ?, 20, 1000, 20000, 0, ?, 'issued')", (cid, T, T, T)); con.commit(); con.close()
    inv = one("SELECT * FROM invoices WHERE invoice_no='TST-INV-1'")
bal = inv["amount"] - inv["paid_amount"]
page = fin.get(BASE + f"/m/invoices/{inv['id']}", headers=H).text
ok('name="part_amount"' in page and "Split (e.g. cash + UPI)" in page, "invoice page has the split payment box")
a, b = round(bal / 2, 2), round(bal - round(bal / 2, 2), 2)
post(fin, f"/invoices/{inv['id']}/receive", {"date": T, "part_account": [str(cash), str(bank)], "part_amount": [str(a), str(b)], "part_mode": ["cash", "upi"], "part_ref": ["", "UTR9"]})
parts = q("SELECT * FROM transactions WHERE link_type='invoice' AND link_id=? AND status='draft' ORDER BY id", inv["id"])
ok(len(parts) == 2 and round(sum(x["amount"] for x in parts), 2) == round(bal, 2) and parts[0]["split_group"] == parts[1]["split_group"], "two linked receipts for the full balance")
post(mgr, f"/transactions/{parts[1]['id']}/approve")
inv2 = one("SELECT * FROM invoices WHERE id=?", inv["id"])
ok(inv2["status"] == "paid" and abs(inv2["paid_amount"] - inv["amount"]) < 0.01, "both parts approved → invoice fully paid")
post(fin, f"/invoices/{inv['id']}/receive", {"date": T, "part_account": [str(cash)], "part_amount": ["1"], "part_mode": ["cash"], "part_ref": [""]})
ok(val("SELECT COUNT(*) FROM transactions WHERE link_type='invoice' AND link_id=?", inv["id"]) == 2, "nothing more can be received on a paid invoice")

print("3. Salary paid part cash, part bank")
st = val("SELECT id FROM staff_members WHERE entity_id=1 ORDER BY id LIMIT 1")
con = sqlite3.connect(DBF)
con.execute("DELETE FROM salaries WHERE legacy_ref='TST-SAL'")
con.execute("INSERT INTO advances (entity_id, branch_id, payee_type, payee_id, payee_name, date, amount, recovered, kind, notes) VALUES (1,1,'staff',?, 'Adv Test', ?, 2000, 0, 'advance', 'TST-ADV')", (st, T))
con.execute("""INSERT INTO salaries (entity_id, branch_id, payee_type, payee_id, payee_name, period_start, period_end, units, unit_label, rate, gross, advance_deduction, net, status, due_on, legacy_ref)
               VALUES (1,1,'staff',?, 'Salary Split Nurse', ?, ?, 10, 'days', 1000, 10000, 2000, 8000, 'approved', ?, 'TST-SAL')""", (st, T, T, T))
con.commit(); sid = con.execute("SELECT id FROM salaries WHERE legacy_ref='TST-SAL'").fetchone()[0]; con.close()
rec_before = val("SELECT SUM(recovered) FROM advances WHERE payee_type='staff' AND payee_id=?", st) or 0
post(mgr, f"/salaries/{sid}/pay", {"date": T, "part_account": [str(cash), str(bank)], "part_amount": ["3000", "4000"], "part_mode": ["cash", "upi"], "part_ref": ["", ""]})
ok(val("SELECT COUNT(*) FROM transactions WHERE party_name='Salary Split Nurse'") == 0, "parts that do not add up to the net pay (₹8,000) refused")
post(mgr, f"/salaries/{sid}/pay", {"date": T, "part_account": [str(cash), str(bank)], "part_amount": ["3000", "5000"], "part_mode": ["cash", "upi"], "part_ref": ["", "NEFT1"]})
sp = q("SELECT * FROM transactions WHERE party_name='Salary Split Nurse' ORDER BY id")
ok(len(sp) == 2 and sp[0]["link_type"] == "salary" and sp[1]["link_type"] is None and sp[0]["split_group"] == sp[1]["split_group"], "₹3,000 cash + ₹5,000 bank; only the first part carries the salary link")
post(fin, f"/transactions/{sp[0]['id']}/approve")
ok(val("SELECT status FROM salaries WHERE id=?", sid) == "paid" and all(x["status"] == "approved" for x in q("SELECT status FROM transactions WHERE party_name='Salary Split Nurse'")), "approved together; salary marked paid")
rec_after = val("SELECT SUM(recovered) FROM advances WHERE payee_type='staff' AND payee_id=?", st) or 0
ok(round(rec_after - rec_before, 2) == 2000, f"advance recovered once (₹{rec_after - rec_before:,.0f}), not once per part")
summary()
