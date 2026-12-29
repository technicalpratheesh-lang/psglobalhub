// DearCare Academy website — small, dependency-free interactions.
(function () {
  var d = document;

  // header shadow on scroll
  var head = d.querySelector('.site-head');
  var onScroll = function () { if (head) head.classList.toggle('scrolled', window.scrollY > 8); };
  onScroll(); window.addEventListener('scroll', onScroll, { passive: true });

  // mobile menu
  var menu = d.getElementById('mnav');
  d.querySelectorAll('[data-menu]').forEach(function (b) {
    b.addEventListener('click', function () {
      var open = menu.classList.toggle('hidden') === false;
      d.body.classList.toggle('overflow-hidden', open);
      b.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  });

  // reveal on scroll (+ stagger children with data-stagger)
  d.querySelectorAll('[data-stagger]').forEach(function (g) {
    Array.prototype.forEach.call(g.children, function (c, i) { c.classList.add('reveal'); c.style.setProperty('--d', (i * 0.08) + 's'); });
  });
  var items = d.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    items.forEach(function (el) { io.observe(el); });
  } else items.forEach(function (el) { el.classList.add('in'); });

  // count-up numbers: <span data-count="45" data-suffix="+">
  var counters = d.querySelectorAll('[data-count]');
  var run = function (el) {
    var end = parseFloat(el.getAttribute('data-count')), suf = el.getAttribute('data-suffix') || '', t0 = null;
    var step = function (ts) { if (!t0) t0 = ts; var p = Math.min(1, (ts - t0) / 1400); var v = Math.round(end * (1 - Math.pow(1 - p, 3))); el.textContent = v.toLocaleString('en-IN') + suf; if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };
  if ('IntersectionObserver' in window) {
    var co = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { run(e.target); co.unobserve(e.target); } }); }, { threshold: 0.4 });
    counters.forEach(function (c) { co.observe(c); });
  }

  // lightbox for videos and photos
  var lb = d.getElementById('lb'), box = d.getElementById('lb-box');
  var close = function () { if (!lb) return; lb.classList.remove('open'); box.innerHTML = ''; d.body.classList.remove('overflow-hidden'); };
  d.addEventListener('click', function (e) {
    var t = e.target.closest('[data-video],[data-yt],[data-photo]');
    if (t && lb) {
      e.preventDefault();
      var html = '';
      if (t.dataset.yt) html = '<div class="aspect-video w-full overflow-hidden rounded-2xl bg-black"><iframe class="h-full w-full" src="https://www.youtube-nocookie.com/embed/' + t.dataset.yt + '?autoplay=1&rel=0" title="Video" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe></div>';
      else if (t.dataset.video) html = '<video class="max-h-[80vh] w-full rounded-2xl bg-black" src="' + t.dataset.video + '" controls autoplay playsinline></video>';
      else html = '<img class="max-h-[85vh] w-auto rounded-2xl" src="' + t.dataset.photo + '" alt="">';
      box.innerHTML = html; lb.classList.add('open'); d.body.classList.add('overflow-hidden');
      return;
    }
    if (e.target === lb || e.target.closest('[data-lb-close]')) close();
  });
  d.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });

  // forms: fill-time stamp + busy state
  d.querySelectorAll('form[data-site-form]').forEach(function (f) {
    var t = f.querySelector('input[name="_t"]'); if (t) t.value = String(Date.now());
    f.addEventListener('submit', function () {
      var b = f.querySelector('button[type="submit"]');
      if (b) { b.disabled = true; b.dataset.label = b.innerHTML; b.innerHTML = '<span class="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"></span> Sending…'; }
    });
  });

  // registration: copy current address to permanent
  var same = d.getElementById('same_addr');
  if (same) same.addEventListener('change', function () {
    var a = d.querySelector('[name="address"]'), p = d.querySelector('[name="pin"]'), pa = d.querySelector('[name="perm_address"]'), pp = d.querySelector('[name="perm_pin"]');
    if (same.checked) { pa.value = a.value; pp.value = p.value; } pa.readOnly = pp.readOnly = same.checked;
  });
  // age from date of birth
  var dob = d.querySelector('[name="dob"]'), age = d.querySelector('[name="age"]');
  if (dob && age) dob.addEventListener('change', function () { var b = new Date(dob.value); if (!isNaN(b)) { var n = new Date(), a = n.getFullYear() - b.getFullYear(); if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--; age.value = a; } });

  // course page section tabs highlight
  var tabs = d.querySelectorAll('[data-spy]');
  if (tabs.length && 'IntersectionObserver' in window) {
    var so = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) tabs.forEach(function (t) { t.classList.toggle('on', t.getAttribute('href') === '#' + e.target.id); }); });
    }, { rootMargin: '-45% 0px -50% 0px' });
    tabs.forEach(function (t) { var s = d.querySelector(t.getAttribute('href')); if (s) so.observe(s); });
  }

  // year
  d.querySelectorAll('[data-year]').forEach(function (y) { y.textContent = new Date().getFullYear(); });
})();
