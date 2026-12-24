/* Attachments: (1) preview a chosen or saved photo / PDF, (2) read reference number, amount, date, time and name from it
   and fill the empty boxes of a form marked data-scan. Everything is read inside this browser; nothing is sent anywhere. */
(function () {
  var T = window.DOC_T || {};
  function t(k) { return T[k] || k; }
  var OCR = '/vendor/ocr/';
  function el(tag, attrs, text) { var e = document.createElement(tag); for (var k in attrs || {}) e.setAttribute(k, attrs[k]); if (text) e.textContent = text; return e; }
  function script(src) { return new Promise(function (ok, no) { var s = el('script', { src: src }); s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }

  async function pdfDoc(data) {
    var lib = await import(OCR + 'pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc = OCR + 'pdf.worker.min.mjs';
    return lib.getDocument({ data: data }).promise;
  }
  async function pdfPage(doc, n, width) {
    var page = await doc.getPage(n), v = page.getViewport({ scale: 1 });
    v = page.getViewport({ scale: width / v.width });
    var c = el('canvas'); c.width = v.width; c.height = v.height;
    await page.render({ canvasContext: c.getContext('2d'), viewport: v }).promise;
    return c;
  }

  /* ---------- preview ---------- */
  function fill(box, url, isPdf, big) {
    box.textContent = '';
    if (!isPdf) { box.appendChild(el('img', { src: url, alt: t('Preview'), style: 'max-width:100%;border-radius:8px;' + (big ? '' : 'max-height:220px') })); return; }
    fetch(url).then(function (r) { return r.arrayBuffer(); }).then(pdfDoc).then(async function (doc) {
      for (var n = 1; n <= Math.min(doc.numPages, big ? 10 : 1); n++) {
        var c = await pdfPage(doc, n, big ? 1000 : 400); c.style.cssText = 'max-width:100%;border-radius:8px;border:1px solid #e2e8f0;margin-bottom:8px' + (big ? '' : ';max-height:220px');
        box.appendChild(c);
      }
    }).catch(function () { box.textContent = t('Preview not available.'); });
  }
  function modal(url, isPdf) {
    var back = el('div', { id: 'doc-preview', role: 'dialog', style: 'position:fixed;inset:0;z-index:10001;background:rgba(15,23,42,.8);display:flex;flex-direction:column;padding:10px' });
    var bar = el('div', { style: 'display:flex;gap:8px;justify-content:flex-end;margin-bottom:8px' });
    var open = el('a', { href: url, target: '_blank', class: 'btn btn-g' }, t('Open file'));
    var close = el('button', { type: 'button', class: 'btn btn-p' }, t('Close'));
    var body = el('div', { style: 'flex:1;overflow:auto;background:#fff;border-radius:12px;padding:10px;text-align:center' });
    close.onclick = function () { back.remove(); };
    back.onclick = function (e) { if (e.target === back) back.remove(); };
    bar.appendChild(open); bar.appendChild(close); back.appendChild(bar); back.appendChild(body); document.body.appendChild(back);
    fill(body, url, isPdf, true);
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-preview]');
    if (!a) return;
    e.preventDefault(); e.stopPropagation();
    modal(a.getAttribute('href'), a.getAttribute('data-preview') === 'pdf');
  }, true);

  /* ---------- read the details ---------- */
  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  function iso(y, m, d) { return y >= 2000 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0') : null; }
  function parse(text) {
    var out = {}, m;
    m = text.match(/(?:UPI\s*transaction\s*ID|UPI\s*Ref(?:erence)?\.?\s*(?:No\.?|ID|Number)?|UTR(?:\s*(?:No\.?|Number))?|Bank\s*Ref(?:erence)?\s*(?:No\.?|ID)?)\s*[:#.\-]?\s*([A-Z0-9]*\d[A-Z0-9]{7,21})/i)
      || text.match(/(?:Transaction\s*(?:ID|No\.?|Number)|Txn\.?\s*(?:ID|No\.?)|Ref(?:erence)?\.?\s*(?:No\.?|ID|Number))\s*[:#.\-]?\s*([A-Z0-9]*\d[A-Z0-9]{7,30})/i)
      || text.match(/(?:^|[^\d])(\d{12})(?!\d)/);
    if (m) out.reference = m[1];
    // only an amount marked as money is taken: a bare number could be anything
    m = text.match(/(?:₹|\bRs\.?|\bINR\b|\bAmount(?:\s*Paid)?\s*[:\-])\s*(?:₹|Rs\.?|INR)?\s*([\d,]+(?:\.\d{1,2})?)/i);
    // the big ₹ on a payment screen is often read as another symbol; a line that is just that symbol and a number is the amount
    if (!m) m = text.match(/^\s*[\]\[|{}<>=%?&*~€£¥ZF]\s?(\d{1,3}(?:,\d{2,3})*(?:\.\d{2})?)\s*$/m);
    if (m && Number(m[1].replace(/,/g, '')) > 0) out.amount = String(Number(m[1].replace(/,/g, '')));
    if ((m = text.match(/\b(\d{1,2})[ \-](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[ ,\-]+(\d{4})/i))) out.date = iso(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
    else if ((m = text.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* (\d{1,2}),? (\d{4})/i))) out.date = iso(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
    else if ((m = text.match(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})\b/))) out.date = iso(+m[3], +m[2], +m[1]);
    if (!out.date) delete out.date;
    if ((m = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\s*([ap]\.?m\.?)?/i))) {
      var h = +m[1]; if (m[3]) h = (h % 12) + (/p/i.test(m[3]) ? 12 : 0);
      out.paid_time = String(h).padStart(2, '0') + ':' + m[2];
    }
    if ((m = text.match(/^\s*(?:Paid\s+to|To|Banking\s+name|Beneficiary(?:\s+name)?|From|Received\s+from)\s*[:\-]?\s+([A-Za-z][A-Za-z .]{2,60})/im))) out.counterparty_name = m[1].trim();
    if (/UPI|G\s?Pay|Google\s*Pay|PhonePe|Paytm|BHIM/i.test(text)) out.mode = 'upi';
    else if (/\b(NEFT|IMPS|RTGS)\b/i.test(text)) out.mode = 'neft';
    else if (/\bcheque\b/i.test(text)) out.mode = 'cheque';
    return out;
  }
  window.parseDocText = parse;

  var worker;
  async function ocr(image) {
    if (!window.Tesseract) await script(OCR + 'tesseract.min.js');
    if (!worker) worker = await window.Tesseract.createWorker('eng', 1, { workerPath: OCR + 'worker.min.js', corePath: OCR.slice(0, -1), langPath: OCR.slice(0, -1) });
    return (await worker.recognize(image)).data.text;
  }
  async function readText(file) {
    if (file.type !== 'application/pdf') return ocr(file);
    var doc = await pdfDoc(await file.arrayBuffer()), text = '';
    for (var n = 1; n <= Math.min(doc.numPages, 3); n++) {
      var items = (await (await doc.getPage(n)).getTextContent()).items;
      text += items.map(function (i) { return i.str + (i.hasEOL ? '\n' : ' '); }).join('') + '\n';
    }
    return text.replace(/\s/g, '').length > 20 ? text : ocr(await pdfPage(doc, 1, 1600)); // a scanned PDF has no text of its own
  }

  var NAMES = { reference: 'Reference / UTR', amount: 'Amount (₹)', date: 'Date', paid_time: 'Actual payment time', counterparty_name: 'Payment sent by / GPay name', mode: 'Mode', pay_reference: 'Reference / UTR' };
  async function scan(form, file, note) {
    note.textContent = t('Reading the document… the first time takes a little longer.');
    try {
      var found = parse(await readText(file)), filled = [], differs = [];
      if (found.reference) found.pay_reference = found.reference;
      Object.keys(found).forEach(function (k) {
        var f = form.elements[k];
        if (!f || !f.tagName) return;
        var untouched = !f.value || f.getAttribute('data-scanned') === f.value || (f.tagName === 'INPUT' && f.type === 'date' && f.value === f.defaultValue);
        if (untouched) { f.value = found[k]; f.setAttribute('data-scanned', f.value); f.style.background = '#fef9c3'; f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('change', { bubbles: true })); filled.push(t(NAMES[k]) + ': ' + found[k]); }
        else if (f.value !== found[k]) differs.push(t(NAMES[k]) + ': ' + found[k]);
      });
      note.textContent = filled.length || differs.length
        ? (filled.length ? t('Filled from the document — please check before saving') + ' → ' + filled.join(' · ') : '') + (differs.length ? '  ' + t('The document shows something different from what you typed') + ' → ' + differs.join(' · ') : '')
        : t('No details could be read. Please type them.');
    } catch (e) { note.textContent = t('No details could be read. Please type them.'); }
  }

  document.addEventListener('change', function (e) {
    var input = e.target;
    if (!input || input.type !== 'file' || !/pdf|image/.test(input.accept || '')) return;
    var box = input.__preview;
    if (!box) {
      box = input.__preview = el('div', { class: 'doc-preview', style: 'margin-top:8px' });
      input.parentNode.insertBefore(box, input.nextSibling);
    }
    box.textContent = '';
    var file = input.files && input.files[0];
    if (!file) return;
    var url = URL.createObjectURL(file), pdf = file.type === 'application/pdf';
    var thumb = el('a', { href: url, 'data-preview': pdf ? 'pdf' : 'image', style: 'display:inline-block;cursor:zoom-in;max-width:100%' });
    var inner = el('span'); thumb.appendChild(inner); box.appendChild(thumb); fill(inner, url, pdf, false);
    if (input.form && input.hasAttribute('data-scan')) {
      var note = el('p', { class: 'doc-read', role: 'status', style: 'margin-top:6px;font-size:12px;color:#854d0e' });
      box.appendChild(note);
      scan(input.form, file, note);
    }
  });
})();
