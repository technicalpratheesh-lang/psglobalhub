/* PSGlobalHub dialogs: SweetAlert2 for every confirmation, alert and saved/error message.
 * Mark anything that needs a confirmation with data-confirm="Question?" — on a <form>, or on the button that submits it.
 * Add data-danger to the form/button (or use btn-d) for a red confirm button.
 * Without JavaScript or SweetAlert, the browser's own confirm()/alert() and the in-page messages still work. */
(function () {
  var T = window.CH_T || { yes: 'Yes', cancel: 'Cancel', ok: 'OK', sure: 'Are you sure?' };
  var dark = function () { return document.documentElement.classList.contains('dark'); };
  var base = function () {
    return {
      buttonsStyling: false, reverseButtons: true, focusCancel: false,
      customClass: { popup: 'ch-swal', confirmButton: 'btn btn-p', cancelButton: 'btn btn-g', denyButton: 'btn btn-d', actions: 'ch-swal-actions' },
      background: dark() ? '#111a2b' : '#fff', color: dark() ? '#e2e8f0' : '#1e293b',
    };
  };
  var merge = function (a, b) { for (var k in b) a[k] = b[k]; return a; };

  window.chConfirm = function (text, opt) {
    opt = opt || {};
    if (!window.Swal) return Promise.resolve(window.confirm(text));
    var o = merge(base(), {
      title: opt.title || text, text: opt.title ? text : undefined, icon: opt.danger ? 'warning' : 'question',
      showCancelButton: true, confirmButtonText: opt.yes || T.yes, cancelButtonText: T.cancel,
    });
    if (opt.danger) o.customClass = merge(o.customClass, { confirmButton: 'btn btn-d' });
    return Swal.fire(o).then(function (r) { return !!r.isConfirmed; });
  };

  window.chAlert = function (text, icon, title) {
    if (!window.Swal) { window.__nativeAlert(text); return Promise.resolve(); }
    return Swal.fire(merge(base(), { title: title || '', text: String(text), icon: icon || 'info', confirmButtonText: T.ok }));
  };

  window.chToast = function (text, icon, ms) {
    if (!window.Swal) return;
    Swal.fire(merge(base(), {
      toast: true, position: 'top-end', icon: icon || 'success', title: String(text), showConfirmButton: false,
      timer: ms || 3500, timerProgressBar: true, customClass: { popup: 'ch-swal ch-toast' },
      didOpen: function (el) { el.addEventListener('mouseenter', Swal.stopTimer); el.addEventListener('mouseleave', Swal.resumeTimer); },
    }));
  };

  // window.alert() anywhere in the app becomes a SweetAlert
  window.__nativeAlert = window.alert.bind(window);
  window.alert = function (m) { window.chAlert(m); };

  var isDanger = function (el) { return !!el && (el.hasAttribute('data-danger') || /\bbtn-d\b/.test(el.className || '')); };

  // forms: <form data-confirm> or <button data-confirm> inside a form (runs before any other submit handler)
  document.addEventListener('submit', function (e) {
    var f = e.target, b = e.submitter;
    var msg = (b && b.getAttribute('data-confirm')) || f.getAttribute('data-confirm');
    if (!msg || f.__chConfirmed) return;
    e.preventDefault(); e.stopImmediatePropagation();
    window.chConfirm(msg, { danger: isDanger(b) || isDanger(f) }).then(function (ok) {
      if (!ok) return;
      f.__chConfirmed = true;
      try { if (f.requestSubmit) f.requestSubmit(b && b.form === f ? b : undefined); else f.submit(); } finally { f.__chConfirmed = false; }
    });
  }, true);

  // links and plain buttons outside forms: <a data-confirm href=…>
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-confirm], button[data-confirm]:not([type=submit]):not(form button)');
    if (!a || a.__chConfirmed) return;
    e.preventDefault(); e.stopImmediatePropagation();
    window.chConfirm(a.getAttribute('data-confirm'), { danger: isDanger(a) }).then(function (ok) {
      if (!ok) return;
      a.__chConfirmed = true; a.click(); a.__chConfirmed = false;
    });
  }, true);

  // messages after saving: success → toast, warning → toast (long ones as a dialog), errors → dialog
  function showFlash() {
    var f = window.CH_FLASH;
    if (!f || !window.Swal) return;
    var box = document.getElementById('ch-flash');
    if (box) box.style.display = 'none';
    if (f.errors && f.errors.length) {
      var ul = document.createElement('ul');
      ul.style.cssText = 'text-align:left;list-style:disc;padding-left:1.2rem;margin:0';
      f.errors.forEach(function (x) { var li = document.createElement('li'); li.textContent = x; ul.appendChild(li); });
      Swal.fire(merge(base(), { icon: 'error', html: ul, confirmButtonText: T.ok }));
    } else if (f.warn) {
      if (f.warn.length > 110) Swal.fire(merge(base(), { icon: 'warning', text: f.warn, confirmButtonText: T.ok }));
      else window.chToast(f.warn, 'warning', 7000);
    } else if (f.ok) window.chToast(f.ok, 'success');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', showFlash); else showFlash();
})();

/* Navigation feedback: a thin progress bar while the next page loads; the chosen business tab lights up at once */
(function () {
  var bar;
  function start() {
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'ch-progress';
      bar.style.cssText = 'position:fixed;top:0;left:0;height:3px;width:0;z-index:9999;background:linear-gradient(90deg,#14b8a6,#3b82f6);box-shadow:0 0 8px rgba(20,184,166,.6);transition:width 8s cubic-bezier(.1,.8,.2,1),opacity .3s';
      document.body.appendChild(bar);
    }
    bar.style.opacity = '1'; bar.style.width = '0';
    void bar.offsetWidth; bar.style.width = '85%';
  }
  function stop() { if (bar) { bar.style.opacity = '0'; bar.style.width = '0'; } }
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a || a.target || a.hasAttribute('download')) return;
    var href = a.getAttribute('href');
    if (!href || href.charAt(0) === '#' || /^(mailto|tel|https?:\/\/wa\.me|javascript):/i.test(href)) return;
    if (a.origin && a.origin !== location.origin) return;
    start();
  });
  document.addEventListener('submit', function (e) {
    if (e.defaultPrevented || e.target.target) return;
    var f = e.target, b = e.submitter;
    if (f.classList && f.classList.contains('ws-tabs') && b) {
      // light up the chosen business immediately
      f.querySelectorAll('.ws-tab').forEach(function (x) { x.classList.remove('on'); x.style.background = ''; x.style.color = ''; });
      b.classList.add('on'); b.style.background = getComputedStyle(b).getPropertyValue('--ws') || '#0f766e'; b.style.color = '#fff';
    }
    if ((f.method || '').toLowerCase() === 'get' && f.querySelector('input[type=file]')) return;
    start();
  });
  window.addEventListener('pageshow', stop);
})();

/* Search helpers: "/" focuses search; pages with long lists (no server search) get a type-to-filter box. */
(function () {
  function words(v) {
    v = (v || '').toLowerCase().trim();
    var d = v.replace(/[\s()+-]/g, '');
    if (/^\d{4,}$/.test(d)) return [d.length === 12 && d.indexOf('91') === 0 ? d.slice(2) : d];
    return v.split(/\s+/).filter(Boolean);
  }
  function matches(el, ws) {
    var txt = (el.textContent || '').toLowerCase().replace(/\s+/g, ' ');
    var digits = null;
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i];
      if (txt.indexOf(w) !== -1) continue;
      if (/^\d+$/.test(w)) { if (digits === null) digits = txt.replace(/[^\d]/g, ''); if (digits.indexOf(w) !== -1) continue; }
      return false;
    }
    return true;
  }
  document.addEventListener('keydown', function (e) {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    var tag = (document.activeElement && document.activeElement.tagName) || '';
    if (/INPUT|TEXTAREA|SELECT/.test(tag) || (document.activeElement && document.activeElement.isContentEditable)) return;
    var list = [].slice.call(document.querySelectorAll('main input[name=q], main input[data-qf], #gsearch'));
    var box = list.filter(function (x) { return x.offsetParent !== null; })[0];
    if (box) { e.preventDefault(); box.focus(); box.select(); }
    else if (document.getElementById('gsearch')) { e.preventDefault(); location.href = '/search'; }
  });
  function setup() {
    var main = document.querySelector('main');
    if (!main || main.hasAttribute('data-no-qf') || location.pathname === '/') return;
    if (main.querySelector('form input[name=q]')) return; // page already has a real search
    var sel = 'table.tbl > tbody > tr, [data-qf-item]';
    var all = function () { return [].slice.call(main.querySelectorAll(sel)).filter(function (el) { return !el.closest('[data-no-qf]'); }); };
    var items = all();
    if (items.length < 6) return;
    if (!document.getElementById('qf-style')) {
      var st = document.createElement('style'); st.id = 'qf-style';
      st.textContent = '.qf-hide{display:none!important}';
      document.head.appendChild(st);
    }
    var T = window.CH_T || {};
    var wrap = document.createElement('div');
    wrap.className = 'card mb-4 flex items-center gap-2 p-3';
    wrap.innerHTML = '<div class="relative flex-1"><svg class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>' +
      '<input data-qf type="search" class="inp !pl-9" autocomplete="off"></div><span class="qf-count whitespace-nowrap text-xs text-slate-500"></span>';
    var input = wrap.querySelector('input'), count = wrap.querySelector('.qf-count');
    input.placeholder = T['Filter this list — name, phone, code…'] || 'Filter this list — name, phone, code…';
    input.setAttribute('aria-label', input.placeholder);
    // place it just above the list it filters
    var first = items[0], target = first.closest('.card') || first.closest('table') || first;
    if (target.parentElement && target.parentElement.closest('[data-qf-item]')) target = first;
    if (first.hasAttribute('data-qf-item')) target = first.parentElement;
    target.parentElement.insertBefore(wrap, target);
    var timer;
    function run() {
      var ws = words(input.value), shown = 0, total = 0;
      all().forEach(function (el) {
        if (el.querySelector('td[colspan]') && el.children.length === 1) return; // "nothing here" rows
        total++;
        var ok = !ws.length || matches(el, ws);
        el.classList.toggle('qf-hide', !ok);
        if (ok) shown++;
      });
      count.textContent = ws.length ? shown + ' / ' + total : '';
      try { sessionStorage.setItem('qf:' + location.pathname, input.value); } catch (e) {}
    }
    input.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(run, 120); });
    input.addEventListener('keydown', function (e) { if (e.key === 'Escape') { input.value = ''; run(); } });
    try { var saved = sessionStorage.getItem('qf:' + location.pathname); if (saved) { input.value = saved; run(); } } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup); else setup();
})();
