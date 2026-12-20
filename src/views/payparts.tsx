// Payment box with optional split: one row (account, mode, amount, reference) by default; "+ Split" adds rows so one
// payment can be part cash + part UPI etc. Posts repeated part_account / part_amount / part_mode / part_ref fields
// (read by Ledger.parseParts). With `total`, the rows must add up to it (e.g. a salary's net pay).
import { t } from '../i18n';

const MODES: [string, string][] = [['cash', 'Cash'], ['upi', 'UPI / GPay'], ['neft', 'NEFT / IMPS'], ['cheque', 'Cheque'], ['card', 'Card']];

export function PayParts(p: { accounts: Record<string, string>; total?: number | null; amount?: number | null; fixed?: boolean }) {
  const ids = Object.keys(p.accounts);
  const cashId = ids.find((k) => /cash/i.test(p.accounts[k])) ?? ids[0];
  const bankId = ids.find((k) => k !== cashId) ?? ids[0];
  const first = { amount: p.amount ?? p.total ?? '', account: cashId, mode: 'cash', ref: '' };
  const state = { rows: [first], fixed: !!p.fixed, total: p.total ?? null, cash: cashId, bank: bankId };
  const js = `{...${JSON.stringify(state)},
    sum(){return Math.round(this.rows.reduce((a,r)=>a+(parseFloat(r.amount)||0),0)*100)/100},
    left(){return this.total===null?0:Math.round((this.total-this.sum())*100)/100},
    add(){const l=this.total!==null?Math.max(0,this.left()):'';this.rows.push({amount:l||'',account:this.bank,mode:'upi',ref:''})},
    pick(r,e){const o=e.target.selectedOptions[0];if(o&&/cash/i.test(o.textContent))r.mode='cash';else if(r.mode==='cash')r.mode='upi'}}`;
  return (
    <div x-data={js} class="space-y-2">
      <template x-for="(r, i) in rows" {...{ ':key': 'i' }}>
        <div class="pay-row grid grid-cols-2 gap-2 rounded-xl border border-slate-200 p-2 sm:grid-cols-12">
          <label class="col-span-2 block sm:col-span-4"><span class="mb-0.5 block text-[11px] text-slate-500">{t('Account')}</span>
            <select name="part_account" class="inp" x-model="r.account" {...{ '@change': 'pick(r,$event)' }}>{ids.map((k) => <option value={k}>{p.accounts[k]}</option>)}</select></label>
          <label class="block sm:col-span-2"><span class="mb-0.5 block text-[11px] text-slate-500">{t('Mode')}</span>
            <select name="part_mode" class="inp" x-model="r.mode">{MODES.map(([k, v]) => <option value={k}>{t(v)}</option>)}</select></label>
          <label class="block sm:col-span-2"><span class="mb-0.5 block text-[11px] text-slate-500">{t('Amount (₹)')}</span>
            <input name="part_amount" type="number" step="0.01" min="0" inputmode="decimal" class="inp" x-model="r.amount" required /></label>
          <label class="block sm:col-span-3"><span class="mb-0.5 block text-[11px] text-slate-500">{t('Reference / UTR')}</span>
            <input name="part_ref" class="inp" x-model="r.ref" /></label>
          <div class="flex items-end justify-end sm:col-span-1">
            <button type="button" class="btn btn-g !px-2" x-show="rows.length>1" {...{ '@click': 'rows.splice(i,1)' }} title={t('Remove')}><i data-lucide="x"></i></button></div>
        </div>
      </template>
      <label class="block text-sm"><span class="mb-0.5 block text-[11px] text-slate-500">{t('Payment sent by / GPay name (as shown in the bank or UPI app)')}</span>
        <input name="counterparty_name" class="inp" maxlength={100} placeholder={t('e.g. the son who paid, or the account holder who received it')} /></label>
      <div class="flex flex-wrap items-center gap-3 text-sm">
        <button type="button" class="btn btn-g" {...{ '@click': 'add()' }} x-show="rows.length<5"><i data-lucide="split"></i>{t('Split (e.g. cash + UPI)')}</button>
        <span x-show="rows.length>1" class="text-slate-600">{t('Total')}: <b x-text={"'₹'+sum().toLocaleString('en-IN')"}></b></span>
        <span x-show="total!==null && rows.length>1 && left()!==0" class="text-rose-600" x-text={`(left()>0?'${t('Still to split')} ₹'+left().toLocaleString('en-IN'):'${t('Over by')} ₹'+(-left()).toLocaleString('en-IN'))`}></span>
      </div>
    </div>
  );
}
