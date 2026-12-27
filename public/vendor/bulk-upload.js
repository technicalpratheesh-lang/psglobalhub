/* Many photos/videos: sends them one at a time, shrinking large photos first, and shows what happened to each. */
(function () {
  var form = document.querySelector('form[data-bulk]');
  if (!form || !window.fetch || !window.FormData) return;
  var list = form.querySelector('[data-bulk-list]'), input = form.querySelector('input[type=file]'), btn = form.querySelector('button');

  function shrink(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1500000 || !window.createImageBitmap) return Promise.resolve(file);
    return createImageBitmap(file, { imageOrientation: 'from-image' }).then(function (img) {
      var s = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      return new Promise(function (ok) { c.toBlob(function (b) { ok(b && b.size < file.size ? new File([b], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }) : file); }, 'image/jpeg', 0.85); });
    }).catch(function () { return file; });
  }

  form.addEventListener('submit', function (ev) {
    ev.preventDefault(); ev.stopImmediatePropagation();
    var files = Array.prototype.slice.call(input.files || []), done = 0, bad = 0;
    if (!files.length) return;
    btn.disabled = true; list.textContent = '';
    var rows = files.map(function (f) { var li = document.createElement('li'); li.textContent = '… ' + f.name; list.appendChild(li); return li; });
    function next(i) {
      if (i >= files.length) {
        btn.disabled = false; btn.textContent = done + ' ✓' + (bad ? '  ·  ' + bad + ' ✗' : '');
        if (!bad) input.value = '';
        return;
      }
      btn.textContent = (i + 1) + ' / ' + files.length;
      var isVideo = /^video\//.test(files[i].type);
      Promise.all([shrink(files[i]), isVideo && window.PSGVideoCover ? PSGVideoCover.frame(files[i]) : null]).then(function (got) {
        var f = got[0];
        var d = new FormData(); d.append('files', f, f.name); d.append('album', form.elements.album.value);
        if (got[1]) d.append('thumb', got[1], got[1].name);
        return fetch(form.action, { method: 'POST', body: d, headers: { Accept: 'application/json' }, credentials: 'same-origin' });
      }).then(function (r) { return r.json(); }).then(function (j) {
        if (!j.ok) throw new Error(j.error);
        done++; rows[i].textContent = '✓ ' + files[i].name; rows[i].style.color = '#047857';
      }).catch(function (e) {
        bad++; rows[i].textContent = '✗ ' + files[i].name + ' — ' + (e && e.message && e.message.indexOf('JSON') < 0 ? e.message : 'not uploaded, try again'); rows[i].style.color = '#be123c';
      }).then(function () { next(i + 1); });
    }
    next(0);
  }, true);
})();
