// Branded documents for customers: payment receipt (the DearCare receipt design: navy band, logo, coloured "RECEIPT No."
// tab, amount box, Acct./Paid/Due, payment mode, signatures) and invoice. Plain HTML with inline styles so they print
// the same everywhere and look right when opened from a WhatsApp link.
import { amountInWords } from '../services/invoicing';
import { dmy, inr, label, monthsDays } from '../lib/util';
import { ALL_CATEGORIES } from '../lib/config';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** navy = header band, accent = the second logo colour; ink / line / soft = headings, rules and tints in the same family (never another business's blue) */
type Brand = { navy: string; accent: string; ink: string; line: string; soft: string; logo: string; onWhite: boolean };
/** Logo and colours per business (code) — DearCare logos are the white ones from the printed receipt books */
export function brandOf(ent: any): Brand {
  const code = String(ent?.code ?? '').toUpperCase();
  if (code === 'DCS') return { navy: '#015962', accent: '#f7941d', ink: '#c46200', line: '#f2cfa3', soft: '#fff5e8', logo: '/brand/logo-dcs-white.webp', onWhite: false }; // new DearCare logos (Dec 2026): teal + orange / green
  if (code === 'DCA') return { navy: '#015962', accent: '#5fae2e', ink: '#2f7417', line: '#c4deb4', soft: '#f2f9ee', logo: '/brand/logo-dca-white.webp', onWhite: false };
  if (code === 'TATA') return { navy: '#173f6e', accent: '#0a7fe0', ink: '#173f6e', line: '#b8c4d6', soft: '#f3f6fa', logo: '/brand/logo-tata-white.webp', onWhite: false }; // Tata Home Nursing logo (20 Dec 2026): blue + green cross
  return { navy: '#24476b', accent: ent?.color ?? '#14a38b', ink: '#24476b', line: '#b8c4d6', soft: '#f3f6fa', logo: '/brand/logo-mark.webp', onWhite: true };
}

/** Square mark + full colour logo per business, for screens of staff and customers (who belong to one business). */
export function entLogos(ent: any): { mark: string; full: string; name: string; color: string } {
  const code = String(ent?.code ?? '').toUpperCase();
  const k = code === 'TATA' ? 'tata' : code === 'DCS' ? 'dcs' : code === 'DCA' ? 'dca' : null;
  return k ? { mark: `/brand/mark-${k}.webp`, full: `/brand/ent-${k}.webp`, name: ent.name, color: brandOf(ent).accent }
    : { mark: '/brand/logo-mark.webp', full: '/brand/logo-full.webp', name: ent?.name ?? 'PSGlobalHub', color: ent?.color ?? '#14a38b' };
}

const CSS = (b: Brand) => `<style>
*{box-sizing:border-box}body{margin:0;background:${b.soft};font:14px/1.45 "Segoe UI",Roboto,Arial,"Noto Sans Malayalam",sans-serif;color:#222}
.sheet{max-width:820px;margin:18px auto;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 8px 30px -12px rgba(15,23,42,.25)}
.hd{position:relative;display:flex;justify-content:space-between;gap:16px;background:${b.navy};color:#fff;padding:22px 26px;overflow:hidden;min-height:132px}
.hd .swoosh{position:absolute;right:-60px;top:-80px;width:330px;height:300px;border-radius:50%;background:${b.accent};opacity:.95}
.hd .left{position:relative;z-index:1;max-width:60%}.hd img{height:${b.onWhite ? '46px' : '54px'};${b.onWhite ? 'background:#fff;border-radius:10px;padding:6px 10px;' : ''}}
.hd .addr{margin-top:8px;font-size:11px;line-height:1.45;text-transform:uppercase;opacity:.95}
.hd .right{position:relative;z-index:1;display:flex;flex-direction:column;align-items:flex-end;justify-content:center;gap:6px;min-width:220px}
.tab{display:inline-flex;align-items:center;gap:10px;font-size:18px;letter-spacing:.5px}.tab b{background:${b.accent};color:#fff;font-weight:500;padding:6px 14px;border-radius:10px 10px 0 0;${b.onWhite ? '' : 'filter:brightness(.97);'}}
.tab span{color:#fff}.nobox{background:#fff;color:#222;border-radius:10px;min-width:220px;padding:10px 14px;font-weight:700;font-size:17px;text-align:right}
.bd{padding:22px 26px}.row{display:grid;grid-template-columns:1fr 1.4fr;gap:26px}
.f{display:flex;align-items:baseline;gap:10px;margin:12px 0}.f label{font-weight:700;font-size:12px;color:${b.ink};white-space:nowrap;min-width:52px}.f .v{flex:1;border-bottom:1px solid ${b.line};padding:0 2px 3px;min-height:22px}
.amt{display:flex;align-items:center;gap:10px;border:1.5px solid ${b.line};border-radius:12px;padding:8px 14px;font-size:22px;font-weight:700;margin-top:6px}.amt i{color:${b.accent};font-style:normal;font-size:24px}
.words{font-size:12px;color:#555;margin-top:6px}
.apd{display:grid;grid-template-columns:auto 1fr;gap:8px 8px;margin-top:16px}.apd .k{border:1px solid ${b.line};border-radius:6px;padding:5px 10px;font-weight:700;font-size:12px;color:${b.ink};text-align:center}
.sec{margin:0 26px 14px;border:1px solid ${b.line};border-radius:12px;overflow:hidden}.sec h4{margin:0;padding:7px 14px;background:${b.ink};color:#fff;font-size:11px;letter-spacing:.08em;text-transform:uppercase}.sec .g{display:grid;grid-template-columns:repeat(2,1fr)}.sec .c{padding:8px 14px;border-top:1px solid #eee;font-size:13px}.sec .c:nth-child(odd){border-right:1px solid #eee}.sec .c small{display:block;font-size:10.5px;font-weight:700;color:#6b6b6b;text-transform:uppercase;letter-spacing:.04em}.sec .c b.ok{color:#145c3c}.sec .c b.no{color:#795619}@media(max-width:560px){.sec .g{grid-template-columns:1fr}.sec .c:nth-child(odd){border-right:0}}
.apd .x{border:1px solid ${b.line};border-radius:6px;padding:5px 10px;text-align:right;font-weight:600}
.modes{display:grid;gap:8px;margin-top:16px}.mode{display:flex;align-items:center;gap:8px;font-size:13px}.mode .c{width:14px;height:14px;border-radius:50%;border:1.5px solid ${b.line};display:inline-block}.mode .c.on{background:${b.accent};border-color:${b.accent};box-shadow:inset 0 0 0 2px #fff}
.sig{display:grid;grid-template-columns:1fr 1fr;gap:30px;margin-top:44px;text-align:center;font-size:12px;color:${b.ink};font-weight:600}.sig{align-items:end}.sig div{border-top:1px solid ${b.line};padding-top:6px}.sig .n{font-weight:400;color:#555;display:block;margin-bottom:2px}
.foot{background:${b.soft};border-radius:12px;margin:0 26px 22px;padding:12px 16px;font-size:12px;color:#555}.foot b{color:${b.ink}}
.course{display:flex;flex-wrap:wrap;gap:14px;align-items:center;font-size:12px}.course .cb{display:inline-block;width:20px;height:12px;border:1.5px solid ${b.line};border-radius:6px;vertical-align:middle;margin-left:4px}.course .cb.on{background:${b.accent};border-color:${b.accent}}
table.it{width:100%;border-collapse:collapse;margin-top:14px}table.it th{background:${b.soft};color:${b.ink};font-size:11px;text-transform:uppercase;letter-spacing:.4px;text-align:left;padding:8px 10px;border-bottom:2px solid ${b.accent}}
table.it td{padding:8px 10px;border-bottom:1px solid #eee}table.it .r{text-align:right}table.it tfoot td{border:0;padding:5px 10px}table.it tfoot .tot td{font-size:16px;font-weight:700;border-top:2px solid ${b.ink}}
.stamp{display:inline-block;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:.4px}
.bar{max-width:820px;margin:12px auto 0;display:flex;gap:8px;justify-content:flex-end}.bar a,.bar button{font:inherit;cursor:pointer;border:0;border-radius:10px;padding:9px 14px;background:${b.accent};color:#fff;text-decoration:none}
.bar .g{background:#fff;color:${b.ink};border:1px solid ${b.line}}
@media (max-width:640px){.hd{flex-direction:column}.hd .left{max-width:100%}.hd .right{align-items:flex-start}.row{grid-template-columns:1fr}.nobox{min-width:0;width:100%;text-align:left}.sheet{margin:0;border-radius:0}}
@media screen and (max-width:640px){.bar{padding:0 12px;flex-wrap:wrap}table.it th:first-child{width:18px!important}table.it td{overflow-wrap:anywhere}table.it td.r{white-space:nowrap}table.it th,table.it td{padding-left:5px;padding-right:5px}table.it{font-size:12.5px}}
@media print{body{background:#fff}.sheet{box-shadow:none;margin:0;max-width:none;border-radius:0}.bar{display:none}@page{size:A4;margin:10mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style>`;

function header(ent: any, b: Brand, docTitle: string, no: string) {
  return `<div class="hd"><span class="swoosh"></span>
  <div class="left"><img src="${esc(b.logo)}" alt="${esc(ent.name)}"><div class="addr">${esc(ent.legal_name && ent.legal_name !== ent.name ? ent.legal_name + ' · ' : '')}${esc(ent.address ?? '')}${ent.phone ? '<br>Phone: ' + esc(ent.phone) : ''}${ent.email || ent.website ? '<br>' + [ent.email, ent.website].filter(Boolean).map(esc).join(' · ') : ''}${ent.gstin ? '<br>GSTIN ' + esc(ent.gstin) : ''}</div></div>
  <div class="right"><div class="tab"><b>${esc(docTitle)}</b><span>No.</span></div><div class="nobox">${esc(no)}</div></div></div>`;
}

const page = (title: string, b: Brand, body: string, bar: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>${CSS(b)}</head><body>${bar}<div class="sheet">${body}</div></body></html>`;

export function actionBar(opts: { back?: string; extra?: string } = {}) {
  return `<div class="bar">${opts.back ? `<a class="g" href="${esc(opts.back)}">← Back</a>` : ''}${opts.extra ?? ''}<button onclick="window.print()">Print / Save PDF</button></div>`;
}

/* ---------------- receipt ---------------- */
export type ReceiptData = {
  ent: any; tx: any; receivedBy: string | null;
  acct?: number | null; paid?: number | null; due?: number | null;   // the bill / invoice / fee this pays, when linked
  paymentFor: string; course?: string | null; status: string;
  total?: number; modes?: string[];     // a split payment (e.g. cash + UPI) shows as one receipt
  period?: string | null;               // the duty period the payment is for (from the linked invoice)
  customer?: boolean;                   // the customer's copy: "Received" (the office copy says pending until verified)
  clientId?: string | null; location?: string | null;
  sections?: DocSection[];              // Service details / Payment details / Office verification (empty rows are left out)
};
/** [title, [label, value][]] — a value starting with "✓ " or "… " is shown green / amber */
export type DocSection = [string, [string, string | number | null | undefined][]];
export function sectionsHtml(list: DocSection[] = []) {
  return list.map(([title, rows]) => {
    const r = rows.filter(([, v]) => v != null && String(v).trim() !== '' && String(v) !== '0');
    if (!r.length) return '';
    return `<div class="sec"><h4>${esc(title)}</h4><div class="g">${r.map(([k, v]) => {
      const s = String(v), cls = s.startsWith('✓ ') ? 'ok' : s.startsWith('… ') ? 'no' : '';
      return `<div class="c"><small>${esc(k)}</small><b class="${cls}">${esc(cls ? s.slice(2) : s)}</b></div>`;
    }).join('')}</div></div>`;
  }).join('');
}

export function receiptHtml(d: ReceiptData, bar = '') {
  const b = brandOf(d.ent), t = d.tx;
  const modes = (d.modes ?? [String(t.mode ?? '')]).map((x) => x.toLowerCase());
  const amount = d.total ?? Number(t.amount);
  const m = (k: string, l: string, on: boolean) => `<div class="mode"><span class="c ${on ? 'on' : ''}"></span>${l}</div>`;
  const courseRow = d.ent?.code === 'DCA' && d.course !== undefined
    ? `<div class="course"><b style="color:${b.ink}">COURSE</b>${['ANM', 'GDA', 'Care Giver'].map((c) => `<span>${c}<span class="cb ${d.course && new RegExp(c.replace(' ', '\\s*'), 'i').test(d.course) ? 'on' : ''}"></span></span>`).join('')}<span>Other<span class="cb ${d.course && !/anm|gda|care\s*giver/i.test(d.course) ? 'on' : ''}"></span></span>${d.course ? `<span style="color:#555">· ${esc(d.course)}</span>` : ''}</div>`
    : '';
  const cancelled = ['rejected', 'void'].includes(d.status);
  const stamp = cancelled ? `<span class="stamp" style="background:#fde8e8;color:#8a1c1c">CANCELLED — this receipt is not valid</span>`
    : d.status === 'approved' || d.customer ? `<span class="stamp" style="background:#e4f4ec;color:#145c3c">RECEIVED</span>${d.customer && modes.some((x) => ['cheque', 'upi', 'neft', 'card'].includes(x)) && d.status !== 'approved' ? ' <span style="font-size:11px">Subject to realisation.</span>' : ''}`
    : `<span class="stamp" style="background:#fff3d9;color:#795619">PENDING VERIFICATION — office copy</span>`;
  const body = `${header(d.ent, b, 'RECEIPT', t.voucher_no)}
  <div style="margin:16px 26px 0;padding-bottom:10px;border-bottom:2px solid ${b.accent}"><small style="font-size:11px;font-weight:700;color:#6b6b6b">PAYMENT PURPOSE / ഉദ്ദേശ്യം</small><div style="font-size:21px;font-weight:800">${esc(ALL_CATEGORIES[t.category] ?? label(t.category))}</div></div>
  <div class="bd"><div class="row">
    <div>
      <div class="f"><label>Date</label><div class="v">${esc(dmy(t.date))}</div></div>
      <div class="f"><label>From</label><div class="v">${esc(t.party_name ?? '')}</div></div>
      ${d.location ? `<div class="f"><label>Location</label><div class="v">${esc(d.location)}</div></div>` : ''}
      ${t.reference ? `<div class="f"><label>Ref.</label><div class="v">${esc(t.reference)}</div></div>` : ''}
      ${d.period && !d.sections?.length ? `<div class="f"><label>Period of work</label><div class="v">${esc(d.period)}</div></div>` : ''}
      ${(() => { // only the figures that mean something: no ₹0 "paid" or "due" boxes
        const cells = ([['Acct.', d.acct], ['Paid', d.paid], ['Due', d.due]] as [string, number | null | undefined][]).filter(([, v]) => v != null && Number(v) > 0);
        return cells.length ? `<div class="apd">${cells.map(([k, v]) => `<span class="k">${k}</span><span class="x">${esc(inr(Number(v)))}</span>`).join('')}</div>` : '';
      })()}
    </div>
    <div>
      <div class="f" style="margin:0"><label>Amount</label></div>
      <div class="amt"><i>₹</i>${esc(inr(amount, false))}</div>
      <div class="words">${esc(amountInWords(amount))}${d.modes && d.modes.length > 1 ? ' · paid in ' + d.modes.length + ' parts' : ''}</div>
      <div class="f"><label>Payment For:</label><div class="v">${esc(d.paymentFor)}</div></div>
      <div style="display:grid;grid-template-columns:1fr 1.3fr;gap:16px">
        <div class="modes">${m('cash', 'Cash', modes.includes('cash'))}${m('cheque', 'Cheque', modes.includes('cheque'))}${m('upi', 'UPI', modes.includes('upi'))}${m('card', 'Credit / Debit Card', modes.includes('card'))}${modes.includes('neft') ? m('neft', 'Bank transfer', true) : ''}</div>
        <div class="sig" style="grid-template-columns:1fr 1fr;gap:14px;margin-top:36px"><div><span class="n">${esc(d.receivedBy ?? '')}</span>Received by</div><div><span class="n">&nbsp;</span>Client</div></div>
      </div>
    </div>
  </div></div>
  ${sectionsHtml(d.sections)}
  <div class="foot">${courseRow}${courseRow ? '<div style="height:8px"></div>' : ''}${stamp} &nbsp; Computer-generated receipt · ${esc(d.ent.name)}${t.description ? ` · ${esc(t.description)}` : ''}</div>`;
  return page(`Receipt ${t.voucher_no}`, b, body, bar);
}

/* ---------------- payment voucher (salary and other money paid out) ---------------- */
export type VoucherData = {
  ent: any; tx: any; title: string; status: string; payee: string; staffTag: string | null; purpose: string; purposeMl: string; notes: string | null;
  fields: [string, string, string][];                 // [label, Malayalam label, value]
  steps: { done: boolean; text: string; sub: string }[];
  sections: DocSection[];
};
/** Screen: readable on a phone without zooming. Print: one A5 landscape page. */
const VOUCHER_CSS = (b: Brand) => `<style>
.vx .pur{display:flex;justify-content:space-between;align-items:center;gap:16px;margin:16px 26px 14px;padding-bottom:12px;border-bottom:2px solid ${b.accent}}
.vx .pur small,.vx .grid small{display:block;font-size:10.5px;font-weight:700;color:#6b6b6b;text-transform:uppercase;letter-spacing:.03em}
.vx .pur .p{font-size:25px;font-weight:800;line-height:1.2;margin-top:4px}.vx .pur .ml{color:#555}
.vx .amtbox{flex:none;min-width:240px;text-align:right;background:#fff4c2;border:2.5px solid ${b.navy};border-radius:12px;padding:8px 16px}
.vx .amtbox .a{font-size:36px;font-weight:800;color:${b.navy};line-height:1.15}.vx .amtbox .words{margin:0;color:#222;font-weight:600}
.vx .who{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;margin:0 26px 12px;padding:8px 14px;background:#fff4c2;border-left:6px solid ${b.accent};border-radius:8px}.vx .who small{font-size:10.5px;font-weight:700;color:#555;text-transform:uppercase}.vx .who b{font-size:22px;color:${b.navy}}.vx .who span{font-weight:700}
.vx .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px 14px;margin:0 26px 14px}.vx .grid b{font-size:14px;overflow-wrap:anywhere}.vx .grid small span{display:block;text-transform:none;font-weight:400}
.vx .sec{margin:0 26px 10px}.vx .sec .g{grid-template-columns:repeat(4,1fr)}.vx .sec .c:nth-child(odd){border-right:0}.vx .sec .c{overflow-wrap:anywhere}
.vx h4.h{margin:0 26px 4px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:${b.ink}}
.vx .wf{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:0 26px 10px;padding:0;list-style:none}
.vx .wf li{display:flex;gap:8px}.vx .wf i{flex:none;width:17px;height:17px;border-radius:50%;background:${b.line};font-style:normal;color:#fff;font-size:11px;text-align:center;line-height:17px}.vx .wf li.ok i{background:#16834f}.vx .wf small{display:block;color:#6b6b6b}
.vx .note{margin:0 26px 8px;font-size:12px;color:#555;overflow-wrap:anywhere}.vx .sig{margin:32px 26px 10px}.vx .sig .n{margin-bottom:2px}.vx .foot{margin:0 26px 16px}
@media screen and (max-width:640px){.vx .pur{flex-direction:column;align-items:stretch}.vx .amtbox{text-align:left}.vx .grid,.vx .sec .g{grid-template-columns:1fr 1fr}.vx .wf{grid-template-columns:1fr}}
@media print{
@page{size:A5 landscape;margin:5mm}
body{font-size:10px;line-height:1.25}.sheet.vx{border-radius:0}
.vx .hd{flex-direction:row;min-height:0;padding:7px 14px;gap:10px}.vx .hd .left{max-width:68%}.vx .hd img{height:30px}.vx .hd .addr{margin-top:3px;font-size:7.5px;line-height:1.3}
.vx .hd .swoosh{width:230px;height:200px;top:-70px;right:-50px}.vx .hd .right{min-width:190px;align-items:flex-end;gap:3px}.vx .tab{font-size:12px}.vx .tab b{padding:2px 10px}.vx .nobox{min-width:170px;width:auto;padding:4px 10px;font-size:13px;text-align:right}
.vx .pur{flex-direction:row;margin:6px 10px 6px;padding-bottom:5px}.vx .pur .p{font-size:17px;margin-top:1px}.vx .amtbox{min-width:200px;padding:3px 10px;text-align:right}.vx .amtbox .a{font-size:25px}.vx .words{font-size:9px}
.vx .pur small,.vx .grid small,.vx .sec .c small{font-size:7.5px}
.vx .who{margin:0 10px 5px;padding:3px 10px}.vx .who b{font-size:15px}.vx .who small{font-size:7.5px}
.vx .grid{grid-template-columns:repeat(4,1fr);gap:4px 10px;margin:0 10px 6px}.vx .grid b{font-size:10.5px}.vx .grid small span{display:inline;margin-left:4px}
.vx .sec{margin:0 10px 4px;border-radius:6px}.vx .sec h4{padding:2px 8px;font-size:8px}.vx .sec .g{grid-template-columns:repeat(6,1fr)}.vx .sec .c{padding:2px 6px;font-size:9.5px}
.vx h4.h{display:none}.vx .wf{grid-template-columns:repeat(3,1fr);margin:0 10px 4px;gap:8px;font-size:9.5px}.vx .wf i{width:12px;height:12px;line-height:12px;font-size:8px}
.vx .note{margin:0 10px 3px;font-size:9px;max-height:2.5em;overflow:hidden}.vx .sig{margin:22px 10px 4px;font-size:9px}.vx .sig .n{margin-bottom:1px}
.vx .foot{margin:0 10px;padding:3px 8px;font-size:8.5px;border-radius:6px}.vx .stamp{font-size:8.5px;padding:1px 8px}
}
</style>`;
export function voucherHtml(d: VoucherData, bar = '') {
  const b = brandOf(d.ent), t = d.tx, amount = Number(t.amount);
  const cancelled = ['rejected', 'void'].includes(d.status);
  const stamp = cancelled ? `<span class="stamp" style="background:#fde8e8;color:#8a1c1c">CANCELLED</span>`
    : d.status === 'approved' ? `<span class="stamp" style="background:#e4f4ec;color:#145c3c">PAID · FINAL</span>` : `<span class="stamp" style="background:#fff3d9;color:#795619">PENDING VERIFICATION</span>`;
  const body = `${header(d.ent, b, d.title, t.voucher_no)}
  <div class="pur"><div><small>Payment purpose / പണം നൽകിയതിന്റെ ഉദ്ദേശ്യം</small><div class="p">${esc(d.purpose)}</div>${d.purposeMl ? `<div class="ml">${esc(d.purposeMl)}</div>` : ''}</div>
  <div class="amtbox"><div class="a">₹ ${esc(inr(amount, false))}</div><div class="words">${esc(amountInWords(amount))}</div></div></div>
  ${d.staffTag !== null ? `<div class="who"><small>Staff name / സ്റ്റാഫിന്റെ പേര്</small><b>${esc(d.payee)}</b>${d.staffTag ? `<span>${esc(d.staffTag)}</span>` : ''}</div>` : ''}
  <div class="grid">${d.fields.map(([k, ml, v]) => `<div><small>${esc(k)}${ml ? `<span>${esc(ml)}</span>` : ''}</small><b>${esc(v)}</b></div>`).join('')}</div>
  ${sectionsHtml(d.sections)}
  ${cancelled ? '' : `<h4 class="h">Approval workflow</h4><ul class="wf">${d.steps.map((x) => `<li class="${x.done ? 'ok' : ''}"><i>${x.done ? '✓' : ''}</i><span>${esc(x.text)}${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</span></li>`).join('')}</ul>`}
  ${d.notes ? `<div class="note"><b>Notes:</b> ${esc(d.notes)}</div>` : ''}
  <div class="sig"><div><span class="n">${esc(d.ent.name)}</span>Paid by</div><div><span class="n">${esc(d.payee)}</span>Received by</div></div>
  <div class="foot">${stamp} &nbsp; Computer-generated voucher · ${esc(d.ent.name)}</div>`;
  return page(`${d.title} ${t.voucher_no}`, b, body, bar).replace('</head>', `${VOUCHER_CSS(b)}</head>`).replace('<div class="sheet">', '<div class="sheet vx">');
}

export const paymentForText = (t: any, extra: string | null) => [ALL_CATEGORIES[t.category] ?? label(t.category), extra].filter(Boolean).join(' — ');

/* ---------------- invoice ---------------- */
export type InvoiceData = { ent: any; inv: any; client: any; items: { name: string; qty: number; rate: number; amount: number }[]; upi?: string | null; upiId?: string | null; staff?: any; dutyCode?: string | null };

export function invoiceHtml(d: InvoiceData, bar = '') {
  const b = brandOf(d.ent), inv = d.inv;
  const bal = Math.max(0, Number(inv.amount) - Number(inv.paid_amount));
  const sub = d.items.reduce((a, x) => a + Number(x.amount), 0);
  const status = inv.status === 'cancelled' ? ['CANCELLED', '#f2f2f2', '#555'] : bal <= 0 ? ['PAID', '#e4f4ec', '#145c3c'] : Number(inv.paid_amount) > 0 ? ['PARTLY PAID', '#fff3d9', '#795619'] : ['DUE', '#fff3d9', '#795619'];
  const body = `${header(d.ent, b, 'INVOICE', inv.invoice_no)}
  <div class="bd"><div class="row">
    <div>
      <div class="f"><label>Bill to</label><div class="v"><b>${esc(d.client.name)}</b></div></div>
      ${d.client.client_code ? `<div class="f"><label>Client ID</label><div class="v">${esc(d.client.client_code)}</div></div>` : ''}
      ${d.client.patient_name ? `<div class="f"><label>Patient</label><div class="v">${esc(d.client.patient_name)}</div></div>` : ''}
      <div class="f"><label>Address</label><div class="v">${esc(d.client.address ?? d.client.location ?? '')}</div></div>
      <div class="f"><label>Phone</label><div class="v">${esc(d.client.phone ?? '')}</div></div>
    </div>
    <div>
      <div class="f"><label>Date</label><div class="v">${esc(dmy(inv.invoice_date ?? inv.created_at))}</div></div>
      ${inv.period_start ? `<div class="f"><label>Period of work</label><div class="v">${esc(dmy(inv.period_start))} to ${esc(dmy(inv.period_end))}${Number(inv.days) > 0 ? ` · ${esc(monthsDays(Number(inv.days)))}` : ''}</div></div>` : ''}
      ${d.staff ? `<div class="f"><label>Care staff</label><div class="v">${esc(d.staff.name)}<br><small>${esc([d.staff.designation, d.staff.staff_code].filter(Boolean).join(' · '))}</small></div></div>` : ''}
      ${d.dutyCode ? `<div class="f"><label>Duty no.</label><div class="v">${esc(d.dutyCode)}</div></div>` : ''}
      <div class="f"><label>Due on</label><div class="v">${esc(dmy(inv.due_on))}</div></div>
      <div style="margin-top:10px"><span class="stamp" style="background:${status[1]};color:${status[2]}">${status[0]}</span></div>
    </div>
  </div>
  <table class="it"><thead><tr><th style="width:44px">#</th><th>Service</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr></thead><tbody>
    ${d.items.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.name)}</td><td class="r">${esc(x.qty)}</td><td class="r">${esc(inr(x.rate))}</td><td class="r">${esc(inr(x.amount))}</td></tr>`).join('')}
  </tbody><tfoot>
    ${Number(inv.discount) > 0 ? `<tr><td colspan="4" class="r">Subtotal</td><td class="r">${esc(inr(sub))}</td></tr><tr><td colspan="4" class="r">Discount</td><td class="r">− ${esc(inr(inv.discount))}</td></tr>` : ''}
    <tr class="tot"><td colspan="4" class="r">Total</td><td class="r">${esc(inr(inv.amount))}</td></tr>
    ${Number(inv.paid_amount) > 0 ? `<tr><td colspan="4" class="r">Already paid</td><td class="r">${esc(inr(inv.paid_amount))}</td></tr>` : ''}
    ${bal > 0 && Number(inv.paid_amount) > 0 ? `<tr><td colspan="4" class="r"><b>Balance due</b></td><td class="r"><b>${esc(inr(bal))}</b></td></tr>` : ''}
  </tfoot></table>
  <div class="words" style="margin-top:8px">${esc(amountInWords(Number(inv.amount)))}</div>
  ${d.upi && bal > 0 && inv.status !== 'cancelled' ? `<p style="margin-top:14px"><a href="${esc(d.upi)}" style="display:inline-block;background:${b.accent};color:#fff;text-decoration:none;padding:10px 16px;border-radius:10px;font-weight:600">Pay ${esc(inr(bal))} by UPI</a> <span style="font-size:12px;color:#555">UPI ID: ${esc(d.upiId ?? '')} · quote ${esc(inv.invoice_no)}</span></p>` : ''}
  ${inv.notes ? `<p style="font-size:12px;color:#555;white-space:pre-line">${esc(inv.notes)}</p>` : ''}
  <div class="sig"><div><span class="n">&nbsp;</span>For ${esc(d.ent.name)}</div><div><span class="n">&nbsp;</span>Client</div></div></div>
  <div class="foot">Computer-generated invoice · Please quote <b>${esc(inv.invoice_no)}</b> with your payment.</div>`;
  return page(`Invoice ${inv.invoice_no}`, b, body, bar);
}

/** Items of an invoice: service invoices store them; duty-cycle invoices are one line */
export function invoiceItems(inv: any, serviceName: string) {
  if (inv.items_json) { try { return JSON.parse(inv.items_json); } catch { /* fall through */ } }
  const desc = `${serviceName}${inv.period_start ? ` (${dmy(inv.period_start)} to ${dmy(inv.period_end)})` : ''}`;
  return [{ name: desc, qty: inv.days || 1, rate: inv.days ? Number(inv.rate) : Number(inv.amount), amount: Number(inv.amount) }];
}
