// Sign-in screens: show/hide password, Caps Lock hint, "last used" badge, busy buttons,
// 6-box code input (paste + auto-submit), backup-code switch, password strength and match.
(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var LAST = 'gw_last_login';
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  };

  // show / hide password
  $$('[data-eye]').forEach(function (b) {
    b.addEventListener('click', function () {
      var f = b.closest('.fld'), i = $('input', f), show = i.type === 'password';
      i.type = show ? 'text' : 'password'; f.classList.toggle('show', show);
      b.setAttribute('aria-label', show ? UT('Hide password') : UT('Show password')); i.focus();
    });
  });

  // Caps Lock
  var caps = $('[data-caps]');
  if (caps) document.addEventListener('keyup', function (e) { if (e.getModifierState) caps.hidden = !e.getModifierState('CapsLock'); });

  // busy state on submit (stops double clicks)
  $$('form').forEach(function (f) {
    f.addEventListener('submit', function (e) {
      if (f.hasAttribute('data-login') && !f.checkValidity()) { e.preventDefault(); f.reportValidity(); return; }
      var b = $('.go', f); if (b) b.classList.add('busy');
      if (f.hasAttribute('data-login')) store.set(LAST, 'password');
    });
  });
  window.addEventListener('pageshow', function () { $$('.go.busy').forEach(function (b) { b.classList.remove('busy'); }); });

  // Google / LINE / Microsoft: remember the choice, pass "keep me signed in", explain buttons that are off
  var sso = $('[data-sso]'), note = $('[data-sso-note]'), remember = $('[data-remember]');
  if (sso) {
    var last = store.get(LAST);
    $$('.sb', sso).forEach(function (a) {
      if (last && a.dataset.p === last && !a.hasAttribute('data-off')) {
        var t = document.createElement('em'); t.className = 'tag'; t.textContent = UT('Last used'); a.appendChild(t);
      }
      a.addEventListener('click', function (e) {
        if (a.hasAttribute('data-off')) {
          e.preventDefault();
          note.textContent = a.dataset.label + ' sign-in isn\u2019t switched on yet. An admin turns it on in Users \u2192 Sign-in options.';
          note.hidden = false; return;
        }
        store.set(LAST, a.dataset.p);
        if (remember && remember.checked) { e.preventDefault(); location.href = a.getAttribute('href') + '?remember=1'; }
      });
    });
  }

  // 6-digit code
  var otp = $('[data-otp]');
  if (otp) {
    var boxes = $$('input', otp), form = otp.closest('form');
    var fill = function () {
      boxes.forEach(function (b) { b.classList.toggle('fill', !!b.value); });
      var code = boxes.map(function (b) { return b.value; }).join('');
      if (/^\d{6}$/.test(code)) { var g = $('.go', form); if (g) g.classList.add('busy'); form.submit(); }
    };
    var spread = function (from, digits) {
      digits = String(digits).replace(/\D/g, '').slice(0, 6 - from);
      for (var k = 0; k < digits.length; k++) boxes[from + k].value = digits[k];
      boxes[Math.min(5, from + Math.max(0, digits.length))].focus(); fill();
    };
    boxes.forEach(function (b, i) {
      b.addEventListener('input', function () {
        otp.classList.remove('bad');
        if (b.value.length > 1) return spread(i, b.value); // autofill from SMS/app or fast typing
        b.value = b.value.replace(/\D/g, '');
        if (b.value && i < 5) boxes[i + 1].focus();
        fill();
      });
      b.addEventListener('keydown', function (e) {
        if (e.key === 'Backspace' && !b.value && i > 0) { boxes[i - 1].value = ''; boxes[i - 1].focus(); fill(); e.preventDefault(); }
        else if (e.key === 'ArrowLeft' && i > 0) boxes[i - 1].focus();
        else if (e.key === 'ArrowRight' && i < 5) boxes[i + 1].focus();
      });
      b.addEventListener('paste', function (e) {
        var t = (e.clipboardData || window.clipboardData).getData('text'); e.preventDefault(); spread(i, t);
      });
      b.addEventListener('focus', function () { b.select(); });
    });
    var bk = $('[data-mode=backup]'), bkIn = bk && $('input', bk), tgl = $('[data-mode-toggle]');
    if (bkIn) bkIn.disabled = true;
    if (tgl) tgl.addEventListener('click', function () {
      var app = $('[data-mode=app]'), toBackup = !app.hidden;
      app.hidden = toBackup; bk.hidden = !toBackup;
      boxes.forEach(function (b) { b.disabled = toBackup; });
      bkIn.disabled = !toBackup;
      tgl.textContent = toBackup ? UT('Use the 6-digit code instead') : UT('No phone? Use a backup code');
      (toBackup ? bkIn : boxes[0]).focus();
    });
  }

  // password strength + match
  var pw = $('[data-strength]'), meter = $('[data-meter]'), mtxt = $('[data-meter-txt]');
  if (pw && meter) {
    var WORDS = ['', UT('Too easy to guess'), UT('Could be stronger'), UT('Good password'), UT('Strong password')];
    var EMPTY = mtxt.textContent;
    pw.addEventListener('input', function () {
      var v = pw.value, s = 0;
      if (v.length >= 8) s++;
      if (v.length >= 12) s++;
      if ((/[a-z]/.test(v) && /[A-Z]/.test(v)) || /\s/.test(v)) s++;
      if ((/\d/.test(v) && /[^A-Za-z0-9\s]/.test(v)) || v.length >= 16) s++;
      if (v.length < 8 || /^(.)\1+$|password|qwerty|12345678|goodwin/i.test(v)) s = 1;
      meter.dataset.s = v ? Math.max(1, Math.min(4, s)) : 0;
      mtxt.textContent = !v ? EMPTY : v.length < 8 ? (8 - v.length) + ' more character(s) needed' : WORDS[meter.dataset.s];
    });
  }
  $$('[data-match]').forEach(function (b) {
    var a = document.getElementById(b.dataset.match), msg = $('[data-match-txt]');
    var check = function () {
      var bad = !!(b.value && a.value && b.value !== a.value);
      if (msg) msg.hidden = !bad;
      b.setCustomValidity(bad ? UT('The two passwords are different') : '');
    };
    b.addEventListener('input', check); a.addEventListener('input', check);
  });
})();
