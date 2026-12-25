/* PSGlobalHub page feedback: animated loader while a page or company switch loads, and clear screens/banners
   for no network, server busy and server errors. No dependencies; works on every page (office, staff app, public). */
(function () {
  if (window.PSG && window.PSG.ux) return;
  var css = '' +
    '#psg-bar{position:fixed;left:0;top:0;height:3px;width:0;z-index:9999;background:linear-gradient(90deg,#14a38b,#38bdf8,#14a38b);background-size:200% 100%;box-shadow:0 0 8px rgba(20,163,139,.6);transition:width .4s ease,opacity .3s;opacity:0;animation:psgSlide 1.2s linear infinite}' +
    '@keyframes psgSlide{to{background-position:-200% 0}}' +
    '#psg-load{position:fixed;inset:0;z-index:9998;display:none;place-items:center;background:rgba(248,250,252,.72);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);opacity:0;transition:opacity .2s}' +
    'html.dark #psg-load{background:rgba(11,18,32,.75)}' +
    '#psg-load.on{display:grid;opacity:1}' +
    '.psg-box{text-align:center;padding:24px;font-family:system-ui,-apple-system,Segoe UI,sans-serif}' +
    '.psg-ring{position:relative;width:96px;height:96px;margin:0 auto}' +
    '.psg-ring:before{content:"";position:absolute;inset:0;border-radius:50%;background:conic-gradient(from 0deg,transparent 0 25%,var(--c,#14a38b) 75%,transparent);-webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 6px),#000 calc(100% - 5px));mask:radial-gradient(farthest-side,transparent calc(100% - 6px),#000 calc(100% - 5px));animation:psgSpin 1s linear infinite}' +
    '.psg-ring img{position:absolute;inset:16px;width:64px;height:64px;border-radius:16px;background:#fff;padding:6px;box-shadow:0 4px 14px rgba(15,23,42,.12);animation:psgPulse 1.6s ease-in-out infinite}' +
    '@keyframes psgSpin{to{transform:rotate(360deg)}}@keyframes psgPulse{50%{transform:scale(.92)}}' +
    '.psg-t{margin-top:16px;font-weight:600;font-size:16px;color:#0f172a}html.dark .psg-t{color:#e2e8f0}' +
    '.psg-s{margin-top:4px;font-size:13px;color:#64748b;min-height:18px}' +
    '.psg-dots{display:inline-flex;gap:4px;margin-left:6px;vertical-align:middle}.psg-dots i{width:6px;height:6px;border-radius:50%;background:var(--c,#14a38b);animation:psgDot 1s infinite}.psg-dots i:nth-child(2){animation-delay:.15s}.psg-dots i:nth-child(3){animation-delay:.3s}' +
    '@keyframes psgDot{0%,80%,100%{transform:scale(.5);opacity:.4}40%{transform:scale(1);opacity:1}}' +
    '.psg-x{margin-top:14px;display:none;border:0;background:#e2e8f0;color:#334155;border-radius:10px;padding:8px 14px;font-size:13px;cursor:pointer}' +
    '#psg-net{position:fixed;left:50%;bottom:calc(76px + env(safe-area-inset-bottom));transform:translate(-50%,20px);z-index:9997;display:flex;align-items:center;gap:10px;max-width:92vw;padding:10px 14px;border-radius:14px;font:500 14px system-ui,sans-serif;color:#fff;box-shadow:0 10px 30px rgba(15,23,42,.25);opacity:0;pointer-events:none;transition:all .25s}' +
    '#psg-net.on{opacity:1;transform:translate(-50%,0);pointer-events:auto}#psg-net svg{flex:none;width:22px;height:22px}#psg-net button{border:0;background:rgba(255,255,255,.2);color:#fff;border-radius:8px;padding:4px 10px;font-size:13px;cursor:pointer}' +
    '@media(min-width:1024px){#psg-net{bottom:24px}}' +
    '#psg-err{position:fixed;inset:0;z-index:10000;display:none;place-items:center;background:rgba(248,250,252,.92);backdrop-filter:blur(6px)}html.dark #psg-err{background:rgba(11,18,32,.92)}#psg-err.on{display:grid}' +
    '.psg-ico{width:120px;height:120px;margin:0 auto;display:grid;place-items:center;border-radius:36px;animation:psgFloat 3s ease-in-out infinite}.psg-ico svg{width:60px;height:60px}' +
    '@keyframes psgFloat{50%{transform:translateY(-8px)}}' +
    '.psg-btn{margin-top:18px;border:0;border-radius:12px;padding:10px 20px;font:600 14px system-ui,sans-serif;color:#fff;background:#0f766e;cursor:pointer}.psg-btn.g{background:#e2e8f0;color:#334155;margin-left:8px}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  var P = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"';
  var ICON = {
    offline: '<svg ' + P + '><path d="M12 20h.01"/><path d="M8.5 16.43a5 5 0 0 1 7 0"/><path d="M2 8.82a15 15 0 0 1 4.17-2.65"/><path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76"/><path d="M16.85 11.25a10 10 0 0 1 2.22 1.68"/><path d="M5 13a10 10 0 0 1 5.24-2.76"/><path d="m2 2 20 20"/></svg>',
    online: '<svg ' + P + '><path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.86a10 10 0 0 1 14 0"/><path d="M8.5 16.43a5 5 0 0 1 7 0"/></svg>',
    busy: '<svg ' + P + '><rect width="20" height="8" x="2" y="2" rx="2"/><rect width="20" height="8" x="2" y="14" rx="2"/><path d="M6 6h.01"/><path d="M6 18h.01"/><path d="M15 6h3"/><path d="M15 18h3"/></svg>',
    error: '<svg ' + P + '><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
    slow: '<svg ' + P + '><path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.17a2 2 0 0 0-.59-1.42L12 12l-4.41 4.41A2 2 0 0 0 7 17.83V22"/><path d="M7 2v4.17a2 2 0 0 0 .59 1.42L12 12l4.41-4.41A2 2 0 0 0 17 6.17V2"/></svg>',
  };
  var KIND = {
    offline: { bg: '#fee2e2', fg: '#dc2626', t: 'No internet connection', s: 'Check mobile data or Wi-Fi. Nothing was sent. · ഇന്റർനെറ്റ് ഇല്ല' },
    busy: { bg: '#fef3c7', fg: '#d97706', t: 'Server is busy', s: 'Too many requests right now. Please wait a moment and try again.' },
    error: { bg: '#ffe4e6', fg: '#e11d48', t: 'Something went wrong', s: 'The server could not finish this. Please try again.' },
    slow: { bg: '#e0f2fe', fg: '#0284c7', t: 'Taking longer than usual', s: 'The connection is slow. Keep this page open.' },
  };

  function el(id, html) { var d = document.getElementById(id); if (!d) { d = document.createElement('div'); d.id = id; d.innerHTML = html || ''; document.body.appendChild(d); } return d; }
  var bar, load, timers = [];
  function clear() { timers.forEach(clearTimeout); timers = []; }
  function logo() { return document.documentElement.getAttribute('data-logo') || '/brand/logo-mark.webp'; } // business logo for staff / customers

  function showLoader(title, color, now) {
    // remembered for the next page: a company switch keeps the loader up until that page's figures have arrived
    try { sessionStorage.setItem('psgLoad', JSON.stringify({ t: title || 'Loading', c: color || '', at: Date.now(), boot: !!now })); } catch (e) {}
    bar = el('psg-bar');
    load = el('psg-load', '<div class="psg-box"><div class="psg-ring"><img alt=""></div><div class="psg-t"></div><div class="psg-s"></div><button type="button" class="psg-x">Close</button></div>');
    load.querySelector('img').src = logo();
    load.querySelector('.psg-x').onclick = hide;
    clear();
    var c = color || '#14a38b';
    load.style.setProperty('--c', c);
    bar.style.opacity = '1'; bar.style.width = '0'; void bar.offsetWidth; bar.style.width = '35%';
    timers.push(setTimeout(function () { bar.style.width = '70%'; }, 700));
    timers.push(setTimeout(function () { bar.style.width = '88%'; }, 2500));
    var t = load.querySelector('.psg-t'), s = load.querySelector('.psg-s'), x = load.querySelector('.psg-x');
    t.innerHTML = (title || 'Loading') + '<span class="psg-dots"><i></i><i></i><i></i></span>'; s.textContent = ''; x.style.display = 'none';
    timers.push(setTimeout(function () { load.classList.add('on'); }, now ? 0 : 450));
    timers.push(setTimeout(function () { s.textContent = 'Getting the latest figures…'; }, 4000));
    timers.push(setTimeout(function () { s.textContent = 'Taking longer than usual — the connection or server may be slow.'; x.style.display = 'inline-block'; }, 12000));
    timers.push(setTimeout(hide, 45000)); // downloads and files never leave the page: never lock it
  }
  function hide() { clear(); try { sessionStorage.removeItem('psgLoad'); } catch (e) {} if (bar) { bar.style.width = '100%'; setTimeout(function () { bar.style.opacity = '0'; bar.style.width = '0'; }, 250); } if (load) load.classList.remove('on'); }

  function showError(kind, retry) {
    hide();
    var k = KIND[kind] || KIND.error;
    var d = el('psg-err');
    d.innerHTML = '<div class="psg-box"><div class="psg-ico" style="background:' + k.bg + ';color:' + k.fg + '">' + (ICON[kind] || ICON.error) + '</div><div class="psg-t" style="font-size:20px">' + k.t + '</div><div class="psg-s" style="max-width:340px;margin:6px auto 0">' + k.s + '</div>' +
      '<button type="button" class="psg-btn" data-r>Try again</button><button type="button" class="psg-btn g" data-c>Close</button></div>';
    d.classList.add('on');
    d.querySelector('[data-c]').onclick = function () { d.classList.remove('on'); };
    d.querySelector('[data-r]').onclick = function () { d.classList.remove('on'); if (retry) retry(); else location.reload(); };
  }

  var netTimer;
  function toast(kind, sticky) {
    var k = KIND[kind] || KIND.error, n = el('psg-net');
    var bg = kind === 'online' ? '#059669' : kind === 'offline' ? '#dc2626' : kind === 'busy' ? '#d97706' : '#e11d48';
    var text = kind === 'online' ? 'Back online' : k.t + (kind === 'offline' ? ' — changes will not save' : '');
    n.style.background = bg;
    n.innerHTML = (ICON[kind] || ICON.error) + '<span>' + text + '</span>' + (kind === 'online' ? '' : '<button type="button">' + (kind === 'offline' ? 'Retry' : 'OK') + '</button>');
    var b = n.querySelector('button'); if (b) b.onclick = function () { if (kind === 'offline') { if (navigator.onLine) location.reload(); } else n.classList.remove('on'); };
    n.classList.add('on'); clearTimeout(netTimer);
    if (!sticky) netTimer = setTimeout(function () { n.classList.remove('on'); }, kind === 'online' ? 2500 : 6000);
  }

  /* ---------- navigation ---------- */
  function skipLink(a) {
    if (!a || !a.href || a.target && a.target !== '_self' || a.hasAttribute('download') || a.dataset.noLoader !== undefined) return true;
    var h = a.getAttribute('href') || '';
    if (h.charAt(0) === '#' || /^(javascript|mailto|tel|sms|whatsapp|intent):/i.test(h)) return true;
    var u; try { u = new URL(a.href, location.href); } catch (e) { return true; }
    if (u.origin !== location.origin) return true;
    if (u.pathname === location.pathname && u.search === location.search && u.hash) return true;
    if (/[?&](export|download|format)=/.test(u.search) || /\/(print|slip|receipt|export|backup|download)(\/|$)/.test(u.pathname) || /\.(csv|xlsx|pdf|zip|apk)$/i.test(u.pathname)) return true;
    return false;
  }
  function entityLabel(form, sub) {
    var name = '', color = '';
    if (sub && sub.name === 'entity_id') { name = (sub.getAttribute('title') || sub.textContent || '').trim(); var m = /--ws:\s*([^;]+)/.exec(sub.getAttribute('style') || '') || /background:\s*([^;]+)/.exec(sub.getAttribute('style') || ''); if (m) color = m[1].trim(); }
    var sel = form.querySelector('select[name=entity_id]');
    if (!name && sel && sel.selectedOptions[0]) name = sel.selectedOptions[0].textContent.replace(/\s*\(\d+\)\s*$/, '').trim();
    if (!name && form.querySelector('select[name=branch_id]')) { var b = form.querySelector('select[name=branch_id]'); name = b.selectedOptions[0] ? b.selectedOptions[0].textContent.trim() : ''; return ['Switching to ' + (name || 'branch'), color]; }
    return ['Opening ' + (name || 'company'), color];
  }

  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest && e.target.closest('a'); if (skipLink(a)) return;
    if (!navigator.onLine) { e.preventDefault(); showError('offline', function () { location.href = a.href; }); return; }
    setTimeout(function () { // a confirm dialog or a script may have taken the click
      if (e.defaultPrevented) return;
      var ws = /\/workspace\/\d+/.test(a.pathname);
      showLoader(ws ? 'Opening ' + ((a.textContent || '').trim().slice(0, 40) || 'company') : 'Loading', '', ws);
    }, 0);
  });

  window.addEventListener('submit', function (e) {
    var f = e.target, sub = e.submitter;
    setTimeout(function () { // after other handlers (confirm dialogs) had their say
      if (e.defaultPrevented || f.target && f.target !== '_self' || f.dataset.noLoader !== undefined) return;
      var act = f.getAttribute('action') || '';
      if (/export|download|backup|print/.test(act)) return;
      if (!navigator.onLine) return; // handled below
      if (/\/scope$/.test(act)) { var l = entityLabel(f, sub); showLoader(l[0], l[1], true); }
      else showLoader(f.method && f.method.toLowerCase() === 'post' ? 'Saving' : 'Loading', '', false);
    }, 0);
  });
  // offline: stop the form before the browser shows its own error page
  document.addEventListener('submit', function (e) {
    if (!navigator.onLine) { e.preventDefault(); e.stopImmediatePropagation(); var f = e.target; showError('offline', function () { if (navigator.onLine) f.requestSubmit ? f.requestSubmit() : f.submit(); else showError('offline'); }); }
  }, true);
  // dialogs.js submits with form.submit() after "Yes": wrap it so the loader still shows
  var native = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function () {
    try { if (this.__dk && navigator.onLine) sessionStorage.setItem('psgSent', this.__dk); } catch (e) {}
    if (!navigator.onLine) { var f = this; showError('offline', function () { native.call(f); }); return; }
    var act = this.getAttribute('action') || '';
    if (this.target !== '_blank' && !/export|download|backup|print/.test(act)) { if (/\/scope$/.test(act)) { var l = entityLabel(this, null); showLoader(l[0], l[1], true); } else showLoader('Saving', '', false); }
    return native.call(this);
  };
  window.addEventListener('pageshow', hide);
  // this page has fully arrived (ux.js runs after the whole page is parsed): drop the boot loader
  (function () { var h = document.documentElement; if (h.classList.contains('psg-boot')) { h.classList.remove('psg-boot'); } try { sessionStorage.removeItem('psgLoad'); } catch (e) {} })();
  window.addEventListener('beforeunload', function () { if (bar) bar.style.opacity = '1'; });

  /* ---------- network state ---------- */
  window.addEventListener('offline', function () { toast('offline', true); });
  window.addEventListener('online', function () { toast('online'); var d = document.getElementById('psg-err'); if (d) d.classList.remove('on'); });
  if (!navigator.onLine) document.addEventListener('DOMContentLoaded', function () { toast('offline', true); });

  // background requests (live map, counters, GPS pings): tell the user when they fail, at most every 15 s
  var last = 0;
  function note(kind) { var n = Date.now(); if (n - last < 15000) return; last = n; toast(kind); }
  if (window.fetch) {
    var f0 = window.fetch;
    window.fetch = function (input, init) {
      return f0.apply(this, arguments).then(function (r) {
        if (r.status === 429 || r.status === 503) note('busy'); else if (r.status >= 500) note('error');
        return r;
      }, function (err) { if (!(err && err.name === 'AbortError')) note(navigator.onLine ? 'error' : 'offline'); throw err; });
    };
  }

  /* ---------- auto-save: every form keeps what was typed on this device until it is saved ---------- */
  // A dropped network, a closed tab or a phone call never loses an entry. Saving still needs the Save button.
  // Not kept: passwords, PINs / OTPs, bank or card numbers, files, hidden fields; forms marked data-no-draft.
  var SKIP = /pass|pin|otp|token|card|account|bank|cvv|_csrf/i, DAY = 864e5;
  function fields(f) { return Array.prototype.filter.call(f.elements, function (e) { return e.name && !e.disabled && !SKIP.test(e.name) && ['hidden', 'file', 'password', 'submit', 'button', 'reset'].indexOf(e.type) < 0; }); }
  function draftKey(f, i) { return 'draft:' + location.pathname + location.search + '|' + (f.getAttribute('action') || '') + '|' + i; }
  function read(f) { var o = {}; fields(f).forEach(function (e) { if (e.type === 'checkbox' || e.type === 'radio') { if (e.checked) (o[e.name] = o[e.name] || []).push(e.value); } else if (e.multiple) { o[e.name] = Array.prototype.filter.call(e.options, function (x) { return x.selected; }).map(function (x) { return x.value; }); } else o[e.name] = e.value; }); return o; }
  function write(f, o) { fields(f).forEach(function (e) { if (!(e.name in o) && e.type !== 'checkbox' && e.type !== 'radio') return; var v = o[e.name]; if (e.type === 'checkbox' || e.type === 'radio') e.checked = !!(v && v.indexOf(e.value) >= 0); else if (e.multiple) Array.prototype.forEach.call(e.options, function (x) { x.selected = v.indexOf(x.value) >= 0; }); else e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }); }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function setupDrafts() {
    var forms = Array.prototype.filter.call(document.querySelectorAll('form'), function (f) {
      var act = f.getAttribute('action') || '', m = (f.getAttribute('method') || 'get').toLowerCase();
      return m === 'post' && !f.hasAttribute('data-no-draft') && !/\/(login|logout|lang|password|scope|workspace)/.test(act) && !/^\/(login|password)/.test(location.pathname)
        && fields(f).some(function (e) { return /^(text|number|date|tel|email|textarea|select-one|search|time|datetime-local|url)$/.test(e.type); });
    });
    // a form sent from this page last time: it went through (a new page came back), so its draft is done
    try { var sent = JSON.parse(sessionStorage.getItem('psgSent') || 'null'); sessionStorage.removeItem('psgSent'); if (sent && !document.querySelector('.es-ico')) localStorage.removeItem(sent); } catch (e) {}
    forms.forEach(function (f, i) {
      var key = draftKey(f, i), start = read(f), timer;
      f.__dk = key;
      try {
        var d = JSON.parse(localStorage.getItem(key) || 'null');
        if (d && Date.now() - d.t < 7 * DAY && !same(d.v, start)) {
          write(f, d.v);
          var b = document.createElement('div');
          b.className = 'psg-draft';
          b.setAttribute('style', 'display:flex;gap:8px;align-items:center;margin:0 0 10px;padding:8px 12px;border-radius:10px;background:#fef3c7;color:#92400e;font-size:13px');
          b.innerHTML = '<span style="flex:1">' + (window.PSG_T && PSG_T.restored || 'Your unsaved entry was restored. Check it and tap Save.') + '</span><button type="button" style="border:0;background:#fff;border-radius:8px;padding:3px 10px;color:#92400e;cursor:pointer">' + (window.PSG_T && PSG_T.discard || 'Discard') + '</button>';
          b.querySelector('button').onclick = function () { localStorage.removeItem(key); write(f, start); b.remove(); };
          f.insertBefore(b, f.firstChild);
        }
      } catch (e) {}
      function save() { try { var v = read(f); if (same(v, start)) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify({ t: Date.now(), v: v })); } catch (e) {} }
      f.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(save, 400); });
      f.addEventListener('change', save);
      f.addEventListener('submit', function () { save(); try { if (navigator.onLine) sessionStorage.setItem('psgSent', key); } catch (e) {} });
    });
    // old drafts are cleaned once in a while
    try { for (var k = localStorage.length - 1; k >= 0; k--) { var n = localStorage.key(k); if (n && n.indexOf('draft:') === 0) { var x = JSON.parse(localStorage.getItem(n) || '{}'); if (!x.t || Date.now() - x.t > 7 * DAY) localStorage.removeItem(n); } } } catch (e) {}
  }
  /* ---------- form boxes shown only for a certain choice: <div data-when="party_type=client"> ---------- */
  function whenBoxes(changed) {
    document.querySelectorAll('[data-when]').forEach(function (box) {
      var p = box.getAttribute('data-when').split('='), form = box.closest('form'), ctl = form && form.elements[p[0]];
      if (!ctl || (changed && changed !== ctl)) return;
      var on = ctl.value === p[1];
      box.style.display = on ? '' : 'none';
      // switching away empties the hidden box, so nothing unseen is saved
      if (!on && changed) box.querySelectorAll('select,input,textarea').forEach(function (e) { e.value = ''; });
    });
  }
  document.addEventListener('change', function (ev) {
    var el = ev.target;
    if (!el || !el.name) return;
    whenBoxes(el);
    // picking a client fills "Received from / paid to" unless something else was typed there
    if (el.name !== 'client_party_id' || !el.form) return;
    var to = el.form.elements.party_name, opt = el.options[el.selectedIndex], name = el.value && opt ? opt.text.split(' · ')[0] : '';
    if (to && (!to.value.trim() || to.value === el.__filled)) { to.value = name; el.__filled = name; to.dispatchEvent(new Event('input', { bubbles: true })); }
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { whenBoxes(); }); else whenBoxes();

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupDrafts); else setupDrafts();

  /* ---------- phones: every data table becomes stacked cards, each value labelled with its column ---------- */
  function cards() {
    document.querySelectorAll('table.tbl').forEach(function (tb) {
      if (tb.hasAttribute('data-no-cards')) return;
      var headRow = tb.tHead && tb.tHead.rows.length ? tb.tHead.rows[tb.tHead.rows.length - 1] : null;
      // a table without a heading row is stacked only when it does not fit
      if (!headRow && tb.scrollWidth <= tb.parentElement.clientWidth + 1) return;
      var head = [];
      [].forEach.call(headRow ? headRow.cells : [], function (th) { for (var i = 0; i < th.colSpan; i++) head.push(th.textContent.trim()); });
      tb.classList.add('tbl-cards');
      [].forEach.call(tb.tBodies, function (body) {
        [].forEach.call(body.rows, function (tr) {
          var col = 0;
          [].forEach.call(tr.cells, function (td) {
            if (td.colSpan === 1 && head[col] && !td.hasAttribute('data-label')) td.setAttribute('data-label', head[col]);
            col += td.colSpan;
            // several pieces in one cell stay together, beside the label
            if (td.childNodes.length > 1 && !td.querySelector(':scope > .td-v')) {
              var box = document.createElement('div'); box.className = 'td-v';
              while (td.firstChild) box.appendChild(td.firstChild);
              td.appendChild(box);
            }
          });
        });
      });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', cards); else cards();

  window.PSG = window.PSG || {};
  window.PSG.ux = { load: showLoader, hide: hide, error: showError, toast: toast };
})();
