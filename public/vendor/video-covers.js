/* Cover pictures taken from the video itself, in the browser:
   - on the Videos form, when a video file is chosen and no cover is picked
   - for videos already uploaded that still show the stand-in cover (<div data-cover-jobs>)
   bulk-upload.js uses PSGVideoCover.frame() too. A video the browser cannot read keeps the default cover. */
(function () {
  function frame(blob) {
    return new Promise(function (done) {
      var v = document.createElement('video'), url = URL.createObjectURL(blob), points = [], finished = false;
      function end(file) { if (finished) return; finished = true; clearTimeout(timer); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); done(file); }
      var timer = setTimeout(function () { end(null); }, 25000);
      function next() { if (points.length) v.currentTime = points.shift(); else end(null); }
      v.muted = true; v.playsInline = true; v.preload = 'auto';
      v.onerror = function () { end(null); };
      v.onloadeddata = function () {
        v.onloadeddata = null;
        var d = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
        points = d ? [Math.min(1.5, d * 0.2), d * 0.35, d * 0.6] : [0.1];
        next();
      };
      v.onseeked = function () {
        var w = v.videoWidth, h = v.videoHeight;
        if (!w || !h) return end(null);
        var s = Math.min(1, 1280 / Math.max(w, h)), c = document.createElement('canvas');
        c.width = Math.round(w * s); c.height = Math.round(h * s);
        var g = c.getContext('2d'); g.drawImage(v, 0, 0, c.width, c.height);
        // skip black frames (fade-ins) while there are other moments to try
        var px = g.getImageData(0, 0, c.width, c.height).data, sum = 0, n = 0;
        for (var i = 0; i < px.length; i += 4 * 97) { sum += px[i] + px[i + 1] + px[i + 2]; n++; }
        if (sum / (3 * n) < 18 && points.length) return next();
        c.toBlob(function (b) { end(b ? new File([b], 'cover.jpg', { type: 'image/jpeg' }) : null); }, 'image/jpeg', 0.85);
      };
      v.src = url; v.load();
    });
  }
  window.PSGVideoCover = { frame: frame };

  /* the single video form */
  var mark = document.querySelector('[data-video-form]');
  if (mark) {
    var form = mark.closest('form'), video = form && form.elements.file_key, cover = form && form.elements.thumb_key, auto = false;
    if (video && cover && window.DataTransfer) {
      cover.addEventListener('change', function () { auto = false; });
      video.addEventListener('change', function () {
        if (mark.hasAttribute('data-keep') || (cover.files.length && !auto) || !video.files[0]) return;
        var buttons = form.querySelectorAll('button:not([type=button])');
        buttons.forEach(function (b) { b.disabled = true; });
        frame(video.files[0]).then(function (f) {
          var d = new DataTransfer(); if (f) d.items.add(f);
          cover.files = d.files; auto = true;
          buttons.forEach(function (b) { b.disabled = false; });
        });
      });
    }
  }

  /* videos uploaded earlier: one at a time; each is downloaded once */
  var box = document.querySelector('[data-cover-jobs]');
  if (box) {
    var jobs = Array.prototype.slice.call(box.querySelectorAll('[data-id]')), status = box.querySelector('[data-status]'), made = 0;
    var failed = function (id, set) { try { if (set) localStorage.setItem('nocover:' + id, '1'); return localStorage.getItem('nocover:' + id); } catch (e) { return null; } };
    jobs = jobs.filter(function (j) { return !failed(j.getAttribute('data-id')); });
    var next = function (i) {
      if (i >= jobs.length) { if (made) location.reload(); else box.style.display = 'none'; return; }
      var id = jobs[i].getAttribute('data-id');
      box.style.display = ''; status.textContent = (i + 1) + ' / ' + jobs.length;
      fetch(jobs[i].getAttribute('data-url'), { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw 0; return r.blob(); }).then(frame).then(function (f) {
        if (!f) { failed(id, true); return; }
        var d = new FormData(); d.append('cover', f, f.name);
        return fetch('/website/video-cover/' + id, { method: 'POST', body: d, headers: { Accept: 'application/json' }, credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (j) { if (j.ok) made++; });
      }).catch(function () {}).then(function () { next(i + 1); });
    };
    if (jobs.length) next(0);
  }
})();
