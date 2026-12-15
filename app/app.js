/* Veto showcase shell: router, nav (6 sections, DESIGN.md), section subnav, settings panel, footer. Loaded last (classic script, defer).
   Exposes Veto.app = { settings, onSettings(cb) -> unsubscribe, go(id), scenes, icon(name,label),
                        set(patch), motionOK(), route: { id, param }, views(), subnav(viewId) -> HTML string }.
   The shell renders the section's .subnav above every view by itself; views must not add it.
   Views register in Veto.views (see CONTRACT.md) and get mount(el, app); mount may return a cleanup fn.
   settings.pocketMoney (euros a week, or null) is passed to every Veto.sensor.mount() that does not set it
   itself, and live overlays are updated when it changes (see wrapSensor below).
   Boot: if a core file or a view did not load, a calm note with a Reload button sits above the view. If app.js
   itself never runs, index.html + veto.css show a reload note after 10 s without any script. */
(function (root) {
  'use strict';
  var V = root.Veto = root.Veto || {};
  var doc = root.document;
  if (!doc) return;

  var STORE_KEY = 'veto.settings';
  var LANGS = ['en', 'nl', 'fr', 'de'];
  var THEMES = ['auto', 'light', 'dark'];
  var DEFAULTS = { lang: 'en', bigText: false, calm: false, minor: false, theme: 'auto', pocketMoney: null, country: 'auto' };
  // Whose help lines Veto shows: 'auto' (read on this device by the engine) or a European country code.
  var COUNTRIES = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'NO', 'CH', 'GB'];
  function normCountry(v) { return COUNTRIES.indexOf(v) >= 0 ? v : 'auto'; }
  function countryName(c) {
    try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(c) || c; } catch (e) { return c; }
  }
  // The engine and the message check read this for every report: one place, so no view has to pass it along.
  function applyCountry() {
    var c = settings.country === 'auto' ? '' : settings.country;
    try { if (typeof V.setCountry === 'function') V.setCountry(c); } catch (e) { /* engine missing: boot note shows */ }
    try { if (V.msg && typeof V.msg.setCountry === 'function') V.msg.setCountry(c); } catch (e) { /* message check missing */ }
    applyFooterHelp(c);
  }
  // The footer's help line follows the country: Belgium keeps Child Focus, everywhere else the 116 111 child helpline.
  function applyFooterHelp(c) {
    var el = root.document && root.document.querySelector('.foot-help');
    if (!el) return;
    if (!c) { try { c = typeof V.deviceCountry === 'function' ? V.deviceCountry() : ''; } catch (e) { c = ''; } }
    el.innerHTML = (c === 'BE'
      ? 'If something online scares you: Child Focus <a href="tel:116000">116 000</a> (free, 24/7). '
      : c === 'AT' || c === 'CH'
        ? 'If something online scares you: call ' + (c === 'AT' ? 'Rat auf Draht' : '147 Pro Juventute') + ' <a href="tel:147">147</a> (free, 24/7), or 112 in an emergency. '
        : 'If something online scares you: call the child helpline <a href="tel:116111">116 111</a> (the EU-wide child helpline number, free in most European countries), or 112 in an emergency. These are general European numbers, not specific to your country. ') +
      '<a href="#messages">Check a message</a>';
  }
  // Pocket money in euros a week: a positive number up to 1000, rounded to cents; anything else means "not set".
  function normPocket(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(String(v).replace(',', '.'));
    return isFinite(n) && n > 0 && n <= 1000 ? Math.round(n * 100) / 100 : null;
  }
  // Every view the contract promises, so a missing file shows a note instead of silently vanishing.
  var KNOWN = {
    home: 'Home', playground: 'Playground', messages: 'Message check', lens: 'Screenshot check', agent: 'Agent shield',
    scan: 'Veto Scan', watch: 'Terms watch', lab: 'Lab', learn: 'Learn', audit: 'Our audit', ai: 'AI explainer',
    how: 'How it works', pitch: 'Pitch mode'
  };
  var KNOWN_ORDER = { home: 1, playground: 2, messages: 3, lens: 4, agent: 5, scan: 6, watch: 7, lab: 8, learn: 9,
    audit: 10, ai: 11, how: 12, pitch: 13 };
  // Information architecture (DESIGN.md): six sections in the top bar; a section with more than one view gets a
  // .subnav row above the view. The section link points to its first view. #pitch sits outside the sections
  // (footer link). Hash ids never change.
  var SECTIONS = [
    { key: 'overview', label: 'Overview', views: [['home', 'Overview']] },
    { key: 'try', label: 'Try it', views: [['playground', 'Websites'], ['lens', 'Screenshots'], ['learn', 'Spot the trick']] },
    { key: 'messages', label: 'Messages', views: [['messages', 'Messages']] },
    { key: 'agents', label: 'AI agents', views: [['agent', 'Agent shield'], ['ai', 'AI explainer']] },
    { key: 'business', label: 'Businesses', views: [['scan', 'Veto Scan'], ['watch', 'Terms watch']] },
    { key: 'evidence', label: 'Evidence', views: [['audit', 'Our audit'], ['lab', 'Measured live'], ['how', 'How it works']] }
  ];
  function sectionOf(id) {
    for (var i = 0; i < SECTIONS.length; i++) {
      for (var j = 0; j < SECTIONS[i].views.length; j++) if (SECTIONS[i].views[j][0] === id) return SECTIONS[i];
    }
    return null;
  }

  /* ---------------- shell CSS lives in assets/veto.css (shell block); only state glue here ---------------- */
  var css = [
    /* the view heading takes focus after navigation for screen readers; it is not a control, so no ring */
    '#view [data-view-heading]:focus,#view [data-view-heading]:focus-visible{outline:none}'
  ].join('\n');

  function injectCSS(id, text) {
    if (doc.getElementById(id)) return;
    var s = doc.createElement('style');
    s.id = id; s.textContent = text;
    doc.head.appendChild(s);
  }

  /* ---------------- settings ---------------- */
  function loadSettings() {
    var s = {};
    for (var k in DEFAULTS) s[k] = DEFAULTS[k];
    try {
      var raw = root.localStorage && root.localStorage.getItem(STORE_KEY);
      if (raw) {
        var o = JSON.parse(raw);
        if (o && typeof o === 'object') {
          if (LANGS.indexOf(o.lang) >= 0) s.lang = o.lang;
          if (THEMES.indexOf(o.theme) >= 0) s.theme = o.theme;
          ['bigText', 'calm', 'minor'].forEach(function (b) { if (typeof o[b] === 'boolean') s[b] = o[b]; });
          s.pocketMoney = normPocket(o.pocketMoney);
          s.country = normCountry(o.country);
        }
      }
    } catch (e) { /* storage blocked (opaque origin, private mode): defaults only */ }
    return s;
  }
  function saveSettings() {
    try { root.localStorage && root.localStorage.setItem(STORE_KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ }
  }

  var settings = loadSettings();
  var subs = [];
  applyCountry();

  function applyRoot() {
    var r = doc.documentElement;
    r.classList.toggle('big-text', !!settings.bigText);
    r.classList.toggle('calm', !!settings.calm);
    r.classList.toggle('minor', !!settings.minor);
    if (settings.theme === 'auto') r.removeAttribute('data-theme'); else r.setAttribute('data-theme', settings.theme);
    r.setAttribute('data-veto-lang', settings.lang);
    // Browser chrome colour follows a forced theme too (the metas only know the device preference).
    var metas = doc.querySelectorAll ? doc.querySelectorAll('meta[name="theme-color"]') : [];
    Array.prototype.forEach.call(metas, function (m) {
      if (!m.hasAttribute('data-auto')) m.setAttribute('data-auto', m.getAttribute('content') || '');
      var dark = /dark/.test(m.getAttribute('media') || '');
      var forced = settings.theme === 'light' ? '#2233c4' : settings.theme === 'dark' ? '#161616' : null;
      m.setAttribute('content', forced || m.getAttribute('data-auto') || (dark ? '#161616' : '#2233c4'));
    });
  }

  function setSettings(patch, fromStorage) {
    var changed = [];
    for (var k in patch) {
      if (!Object.prototype.hasOwnProperty.call(DEFAULTS, k)) continue;
      var v = patch[k];
      if (k === 'lang' && LANGS.indexOf(v) < 0) continue;
      if (k === 'theme' && THEMES.indexOf(v) < 0) continue;
      if (k === 'pocketMoney') v = normPocket(v);
      else if (k === 'country') v = normCountry(v);
      else if (k !== 'lang' && k !== 'theme') v = !!v;
      if (settings[k] !== v) { settings[k] = v; changed.push(k); }
    }
    if (!changed.length) return;
    applyRoot();
    if (changed.indexOf('country') >= 0) applyCountry();
    if (!fromStorage) saveSettings();
    syncSettingsUI();
    subs.slice().forEach(function (cb) {
      try { cb(settings, changed); } catch (e) { if (root.console) console.error('[veto] settings listener failed', e); }
    });
  }

  function onSettings(cb) {
    if (typeof cb !== 'function') return function () {};
    subs.push(cb);
    return function () { var i = subs.indexOf(cb); if (i >= 0) subs.splice(i, 1); };
  }

  function motionOK() {
    if (settings.calm) return false;
    try { return !(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return true; }
  }

  /* ---------------- views ---------------- */
  function views() {
    var seen = {}, out = [];
    (V.views || []).forEach(function (v) {
      if (!v || typeof v.id !== 'string' || typeof v.mount !== 'function' || seen[v.id]) return;
      seen[v.id] = 1; out.push(v);
    });
    return out.sort(function (a, b) {
      var oa = typeof a.order === 'number' ? a.order : (KNOWN_ORDER[a.id] || 99);
      var ob = typeof b.order === 'number' ? b.order : (KNOWN_ORDER[b.id] || 99);
      return oa - ob;
    });
  }
  function findView(id) {
    var list = views();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function parseHash() {
    var h = String(root.location.hash || '').replace(/^#\/?/, '');
    var m = h.match(/^([A-Za-z0-9_-]+)(?:[?&/:=](.*))?$/);
    var param = '';
    if (m && m[2]) { try { param = decodeURIComponent(m[2]); } catch (e) { param = m[2]; } }
    return { id: m ? m[1].toLowerCase() : '', param: param };
  }

  /* ---------------- the app object ---------------- */
  var app = {
    settings: settings,
    onSettings: onSettings,
    go: function (id, param) {
      var target = '#' + String(id || 'home') + (param ? ':' + encodeURIComponent(param) : '');
      if (root.location.hash === target) render(); else root.location.hash = target;
    },
    icon: function (name, label) { return V.icon ? V.icon(name, label) : ''; },
    set: function (patch) { setSettings(patch || {}); },
    motionOK: motionOK,
    route: { id: 'home', param: '' },
    views: views
  };
  Object.defineProperty(app, 'scenes', { enumerable: true, get: function () { return V.scenes || []; } });
  V.app = app;

  var viewEl, navEl, current = null, rendering = false, pending = false, firstRender = true;

  function scopedApp() {
    // Same settings object and helpers; subscriptions made by a view are dropped when it unmounts.
    var own = [];
    var a = Object.create(app);
    a.onSettings = function (cb) {
      var u = onSettings(cb);
      own.push(u);
      return u;
    };
    a._dispose = function () { own.forEach(function (u) { try { u(); } catch (e) {} }); own.length = 0; };
    return a;
  }

  function unmountCurrent() {
    if (!current) return;
    try { if (typeof current.cleanup === 'function') current.cleanup(); }
    catch (e) { if (root.console) console.error('[veto] cleanup failed for', current.id, e); }
    try { current.app._dispose(); } catch (e) {}
    current = null;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function noteHTML(title, body, showHome) {
    return '<div class="wrap page-head view-missing"><h1 data-view-heading tabindex="-1">' + esc(title) + '</h1>' +
      '<p class="lede">' + body + '</p>' +
      (showHome ? '<p><a class="btn secondary small" href="#home">Back to the overview</a></p>' : '') + '</div>';
  }

  // The .subnav row for the section that holds viewId; '' for single-view sections and views outside the sections.
  function subnav(viewId) {
    var sec = sectionOf(String(viewId || ''));
    if (!sec || sec.views.length < 2) return '';
    return '<nav class="subnav" aria-label="' + esc(sec.label) + '">' + sec.views.map(function (v) {
      return '<a href="#' + esc(v[0]) + '"' + (v[0] === viewId ? ' aria-current="page"' : '') + '>' + esc(v[1]) + '</a>';
    }).join('') + '</nav>';
  }
  app.subnav = subnav;

  function render() {
    if (rendering) { pending = true; return; }
    rendering = true;
    try { doRender(); } finally {
      rendering = false;
      if (pending) { pending = false; root.setTimeout(render, 0); }
    }
  }

  function doRender() {
    var r = parseHash();
    var view = findView(r.id);
    var missingKnown = !view && r.id && r.id !== 'home' && Object.prototype.hasOwnProperty.call(KNOWN, r.id);
    if (!view && !missingKnown) { view = findView('home'); r = { id: 'home', param: '' }; }

    unmountCurrent();
    app.route = { id: r.id || 'home', param: r.param };
    viewEl.innerHTML = '';
    // The section's subnav sits above the view, outside the view's own mount element, so views never render it.
    var sn = subnav(view ? view.id : r.id);
    if (sn) {
      var snWrap = doc.createElement('div');
      snWrap.className = 'wrap view-subnav';
      snWrap.innerHTML = sn;
      viewEl.appendChild(snWrap);
    }
    var host = doc.createElement('div');
    host.className = 'view view-' + (view ? view.id : r.id);
    viewEl.appendChild(host);

    var title;
    if (view) {
      var va = scopedApp();
      current = { id: view.id, app: va, cleanup: null };
      title = view.title || KNOWN[view.id] || view.id;
      try {
        var c = view.mount(host, va);
        current.cleanup = typeof c === 'function' ? c : (c && typeof c.destroy === 'function' ? function () { c.destroy(); } : null);
      } catch (e) {
        if (root.console) console.error('[veto] view failed to mount:', view.id, e);
        host.innerHTML = noteHTML(title + ' hit an error',
          'This part of the showcase stopped while loading (' + esc(e && e.message ? e.message : e) + '). The other parts still work.', true);
      }
    } else if (missingKnown) {
      title = KNOWN[r.id];
      host.innerHTML = noteHTML(title + ' is not loaded',
        'The file <code>app/' + esc(r.id) + '.js</code> is missing or failed to run, so this part is not available. The rest of the showcase still works.', true);
    } else {
      title = 'Veto';
      host.innerHTML = noteHTML('Nothing to show yet',
        'None of the showcase views loaded. Check that the <code>app/</code> folder sits next to <code>index.html</code>.', false);
    }

    doc.title = (r.id === 'home' || !title ? 'Veto: one firewall for you and your AI' : title + ' · Veto');
    updateNav(view ? view.id : r.id);

    if (!firstRender) {
      try { root.scrollTo({ top: 0, left: 0, behavior: 'instant' }); } catch (e) { root.scrollTo(0, 0); }
      var h = host.querySelector('[data-view-heading]') || host.querySelector('h1') || host.querySelector('h2');
      if (h) {
        if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
        h.setAttribute('data-view-heading', '');
        try { h.focus({ preventScroll: true }); } catch (e) { h.focus(); }
      } else {
        try { viewEl.focus({ preventScroll: true }); } catch (e) {}
      }
    } else {
      var h1 = host.querySelector('h1');
      if (h1 && !h1.hasAttribute('tabindex')) { h1.setAttribute('tabindex', '-1'); h1.setAttribute('data-view-heading', ''); }
    }
    firstRender = false;
  }

  /* ---------------- nav: six sections, one row; on phones it scrolls sideways ---------------- */
  var topEl = null;
  function firstView(sec) {
    for (var i = 0; i < sec.views.length; i++) if (findView(sec.views[i][0])) return sec.views[i][0];
    return sec.views[0][0];
  }
  function buildNav() {
    navEl.innerHTML = SECTIONS.map(function (sec) {
      return '<a href="#' + esc(firstView(sec)) + '" data-section="' + esc(sec.key) + '">' + esc(sec.label) + '</a>';
    }).join('');
  }
  function updateNav(id) {
    if (!navEl) return;
    var sec = sectionOf(id);
    var active = null;
    Array.prototype.forEach.call(navEl.querySelectorAll('a[data-section]'), function (a) {
      var on = !!sec && a.getAttribute('data-section') === sec.key;
      if (on) { a.setAttribute('aria-current', 'page'); active = a; } else a.removeAttribute('aria-current');
    });
    doc.documentElement.classList.toggle('in-pitch', id === 'pitch');
    // Overview: the bar sits on the ultramarine band and scrolls away with it; elsewhere it is white and sticky.
    if (topEl) topEl.classList.toggle('on-brand', id === 'home');
    closePanel(false);
    if (active && navEl.scrollWidth > navEl.clientWidth) {
      var nr = navEl.getBoundingClientRect(), ar = active.getBoundingClientRect();
      if (!(ar.left >= nr.left && ar.right <= nr.right)) navEl.scrollLeft = Math.max(0, navEl.scrollLeft + (ar.left - nr.left) - (nr.width - ar.width) / 2);
    }
    navFade();
  }
  // Fade the nav's right edge while more sections sit out of view to the right (phones), so it reads as scrollable.
  function navFade() {
    if (!navEl) return;
    navEl.classList.toggle('more', navEl.scrollWidth - navEl.clientWidth - navEl.scrollLeft > 4);
  }

  /* ---------------- settings: a plain text button that opens a panel under the bar ---------------- */
  var setBtn, panel;

  function buildSettings() {
    var tools = doc.getElementById('top-tools');
    if (!tools) {
      tools = doc.createElement('div'); tools.className = 'top-tools';
      var w = doc.querySelector('.top .top-in'); if (w) w.appendChild(tools); else return;
    }
    tools.innerHTML = '<button type="button" id="set-btn" aria-expanded="false" aria-controls="set-panel">Settings</button>';
    panel = doc.createElement('div');
    panel.className = 'set-panel'; panel.id = 'set-panel'; panel.setAttribute('data-veto-ignore', ''); panel.hidden = true;
    panel.setAttribute('role', 'region'); panel.setAttribute('aria-labelledby', 'set-title');
    panel.innerHTML =
      '<div class="wrap">' +
        '<h2 id="set-title" tabindex="-1">Settings</h2>' +
        '<div class="cols2">' +
          '<div>' +
            '<div class="group" role="group" aria-labelledby="set-lang-l"><span class="lbl" id="set-lang-l">Language of Veto’s notes</span>' +
              '<div class="choice">' +
                '<button type="button" data-lang="en" lang="en">English</button>' +
                '<button type="button" data-lang="nl" lang="nl">Nederlands</button>' +
                '<button type="button" data-lang="fr" lang="fr">Français</button>' +
                '<button type="button" data-lang="de" lang="de">Deutsch</button>' +
              '</div>' +
              '<p class="small">Changes what Veto tells you. The showcase itself stays in English.</p></div>' +
            '<div class="group" role="group" aria-labelledby="set-theme-l"><span class="lbl" id="set-theme-l">Colours</span>' +
              '<div class="choice">' +
                '<button type="button" data-theme="auto">Like my device</button>' +
                '<button type="button" data-theme="light">Light</button>' +
                '<button type="button" data-theme="dark">Dark</button>' +
              '</div></div>' +
          '</div>' +
          '<div>' +
            opt('bigText', 'Big text', '') +
            opt('calm', 'Calm motion', 'No animation. Timers on the fictional sites still count, so Veto can show they are fake.') +
            opt('minor', 'I am under 16', 'Veto pauses sooner when a page pushes you to pay, keeps that pause short, and shows help lines for young people.') +
            '<div class="field set-pocket"><label class="lbl" for="set-pocket">Your pocket money, in euro a week</label>' +
              '<input type="number" id="set-pocket" data-num="pocketMoney" inputmode="decimal" min="0" max="1000" step="0.5" placeholder="For example 10" aria-describedby="set-pocket-h">' +
              '<p class="small" id="set-pocket-h">Optional. When you fill it in, Veto also tells you how many weeks of pocket money a price is. Leave it empty to turn this off.</p></div>' +
            '<div class="field set-country"><label class="lbl" for="set-country">Help lines for</label>' +
              '<select id="set-country" data-sel="country" aria-describedby="set-country-h">' + countryOptions() + '</select>' +
              '<p class="small" id="set-country-h">When something looks like a scam or a threat, Veto shows who to report it to and who to call in this country. Automatic reads this device’s language and time zone; nothing is sent anywhere.</p></div>' +
          '</div>' +
        '</div>' +
        '<div class="set-end"><p class="small">These choices are stored only in this browser.</p>' +
          '<button type="button" class="link" id="set-reset">Reset to defaults</button>' +
          '<button type="button" class="btn small" id="set-done">Done</button></div>' +
      '</div>';
    var top = doc.querySelector('.top');
    if (top) top.appendChild(panel); else doc.body.appendChild(panel);

    function countryOptions() {
      var auto = '';
      try { auto = typeof V.deviceCountry === 'function' ? V.deviceCountry() : ''; } catch (e) { auto = ''; }
      var list = COUNTRIES.slice().sort(function (a, b) { return countryName(a).localeCompare(countryName(b), 'en'); });
      return '<option value="auto">Automatic' + (auto ? ': ' + countryName(auto) : '') + ' (from this device)</option>' +
        list.map(function (c) { return '<option value="' + c + '">' + countryName(c) + '</option>'; }).join('');
    }
    function opt(key, label, hint) {
      var id = 'set-' + key;
      return '<div><label class="check" for="' + id + '"><input type="checkbox" id="' + id + '" data-key="' + key + '"' +
        (hint ? ' aria-describedby="' + id + '-h"' : '') + '><span>' + label + '</span></label>' +
        (hint ? '<p class="small" id="' + id + '-h">' + hint + '</p>' : '') + '</div>';
    }

    setBtn = doc.getElementById('set-btn');
    setBtn.addEventListener('click', function () { if (panel.hidden) openPanel(); else closePanel(true); });
    doc.getElementById('set-done').addEventListener('click', function () { closePanel(true); });
    doc.getElementById('set-reset').addEventListener('click', function () {
      var p = {}; for (var k in DEFAULTS) p[k] = DEFAULTS[k];
      setSettings(p);
    });
    panel.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-lang],button[data-theme]') : null;
      if (!b) return;
      if (b.hasAttribute('data-lang')) setSettings({ lang: b.getAttribute('data-lang') });
      else setSettings({ theme: b.getAttribute('data-theme') });
    });
    panel.addEventListener('change', function (e) {
      var t = e.target, p = {};
      var k = t && t.getAttribute('data-key');
      if (k) { p[k] = t.checked; setSettings(p); return; }
      var nk = t && t.getAttribute('data-num');
      if (nk) { p[nk] = t.value; setSettings(p); syncSettingsUI(); return; }
      var sk = t && t.getAttribute('data-sel');
      if (sk) { p[sk] = t.value; setSettings(p); }
    });
    panel.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); closePanel(true); }
    });
    syncSettingsUI();
  }

  function openPanel() {
    panel.hidden = false;
    setBtn.setAttribute('aria-expanded', 'true');
    var on = panel.querySelector('button[data-lang][aria-pressed="true"]') || panel.querySelector('button');
    if (on) on.focus();
  }
  function closePanel(returnFocus) {
    if (!panel || panel.hidden) return;
    var had = panel.contains(doc.activeElement);
    panel.hidden = true;
    setBtn.setAttribute('aria-expanded', 'false');
    if (returnFocus || had) setBtn.focus();
  }

  function syncSettingsUI() {
    if (!panel) return;
    Array.prototype.forEach.call(panel.querySelectorAll('button[data-lang]'), function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-lang') === settings.lang));
    });
    Array.prototype.forEach.call(panel.querySelectorAll('button[data-theme]'), function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-theme') === settings.theme));
    });
    Array.prototype.forEach.call(panel.querySelectorAll('input[data-key]'), function (i) {
      i.checked = !!settings[i.getAttribute('data-key')];
    });
    Array.prototype.forEach.call(panel.querySelectorAll('select[data-sel]'), function (s) { s.value = settings[s.getAttribute('data-sel')]; });
    Array.prototype.forEach.call(panel.querySelectorAll('input[data-num]'), function (i) {
      var v = settings[i.getAttribute('data-num')];
      if (doc.activeElement !== i || v === null) i.value = v === null ? '' : String(v);
    });
  }

  /* ---------------- footer: the extension note ---------------- */
  function buildFooter() {
    var b = doc.getElementById('ext-btn'), n = doc.getElementById('ext-note');
    if (!b || !n) return;
    b.addEventListener('click', function () {
      n.hidden = !n.hidden;
      b.setAttribute('aria-expanded', String(!n.hidden));
    });
  }

  /* ---------------- pocket money reaches every overlay ----------------
     Veto.sensor.mount takes opts.pocketMoney; views that mount the sensor do not know about this setting, so the
     shell fills it in when a view leaves it out, and updates live overlays when the setting changes. */
  function wrapSensor() {
    var S = V.sensor;
    if (!S || typeof S.mount !== 'function' || S.__appPocket) return;
    var orig = S.mount, live = [];
    try {
      S.mount = function (el, report, opts) {
        var o = {}, own = !!(opts && opts.pocketMoney !== undefined);
        if (opts) for (var k in opts) o[k] = opts[k];
        if (!own) o.pocketMoney = settings.pocketMoney;
        var h = orig.call(this, el, report, o);
        if (!h || typeof h.update !== 'function') return h;
        var entry = { h: h, report: report, own: own }, up = h.update, de = h.destroy;
        h.update = function (r) { entry.report = r; return up.apply(h, arguments); };
        if (typeof de === 'function') h.destroy = function () { var i = live.indexOf(entry); if (i >= 0) live.splice(i, 1); return de.apply(h, arguments); };
        live.push(entry);
        return h;
      };
      S.__appPocket = true;
    } catch (e) { return; }   // a frozen sensor object: views pass pocketMoney themselves
    onSettings(function (s, changed) {
      if (changed.indexOf('pocketMoney') < 0) return;
      live.slice().forEach(function (e) {
        if (e.own) return;
        try { e.h.update(e.report, { pocketMoney: s.pocketMoney }); } catch (err) { /* overlay already gone */ }
      });
    });
  }

  /* ---------------- did everything load? ----------------
     All scripts are defer, so by the time app.js runs every earlier file has either run or failed. A file that
     failed (slow network, a blocked request) leaves its API or view missing: say so calmly and offer a reload. */
  var CORE_APIS = ['i18n', 'analyze', 'htmlToSnapshot', 'guard', 'sensor', 'checkMessage', 'explain'];
  function loadProblems() {
    var miss = [];
    CORE_APIS.forEach(function (k) { if (!V[k]) miss.push('Veto.' + k); });
    if (!(V.scenes && V.scenes.length)) miss.push('the sample sites');
    Object.keys(KNOWN).forEach(function (id) { if (!findView(id)) miss.push('app/' + id + '.js'); });
    return miss;
  }
  function showLoadNote(miss) {
    if (!miss.length || doc.getElementById('load-note')) return;
    if (root.console) console.warn('[veto] not loaded:', miss.join(', '));
    var n = doc.createElement('div');
    n.className = 'load-note'; n.id = 'load-note'; n.setAttribute('role', 'status');
    n.innerHTML = '<div class="wrap"><p>Part of the showcase did not load on this device, so some views may not work. Reloading usually fixes this.</p>' +
      '<button type="button" class="btn small secondary" id="load-reload">Reload</button></div>';
    var main = viewEl || doc.getElementById('view');
    if (main && main.parentNode) main.parentNode.insertBefore(n, main); else doc.body.insertBefore(n, doc.body.firstChild);
    doc.getElementById('load-reload').addEventListener('click', function () { root.location.reload(); });
  }

  /* ---------------- boot ---------------- */
  function boot() {
    injectCSS('veto-shell-css', css);
    applyRoot();
    viewEl = doc.getElementById('view');
    if (!viewEl) { viewEl = doc.createElement('main'); viewEl.id = 'view'; viewEl.tabIndex = -1; doc.body.appendChild(viewEl); }
    navEl = doc.getElementById('nav');
    if (!navEl) { navEl = doc.createElement('nav'); navEl.className = 'nav'; navEl.setAttribute('aria-label', 'Sections'); }
    topEl = doc.querySelector('.top');
    var boot = doc.getElementById('boot'); if (boot) boot.parentNode.removeChild(boot);

    wrapSensor();
    buildNav();
    buildSettings();
    buildFooter();
    navEl.addEventListener('scroll', navFade, { passive: true });
    // Phones: the sticky bar slides away while you scroll down and comes back when you scroll up,
    // so it does not take a sixth of the screen. --top-vis says how much of it shows, for sticky parts of views.
    var lastY = 0, ticking = false, phoneMq = root.matchMedia ? root.matchMedia('(max-width:640px)') : null;
    function barUpdate() {
      ticking = false;
      if (!topEl) return;
      var y = root.scrollY || 0, h = topEl.offsetHeight, brand = topEl.classList.contains('on-brand');
      var panelOpen = topEl.querySelector('[aria-expanded=true]');
      var away = topEl.classList.contains('away');
      if (!phoneMq || !phoneMq.matches || brand || panelOpen || y < h) away = false;
      else if (y > lastY + 6) away = true;
      else if (y < lastY - 6) away = false;
      lastY = y;
      topEl.classList.toggle('away', away);
      doc.documentElement.style.setProperty('--top-vis', (brand || away ? 0 : h) + 'px');
    }
    function barTick() { if (!ticking) { ticking = true; (root.requestAnimationFrame || setTimeout)(barUpdate); } }
    root.addEventListener('scroll', barTick, { passive: true });
    root.addEventListener('resize', barTick);
    root.addEventListener('hashchange', function () { if (topEl) topEl.classList.remove('away'); lastY = 0; barTick(); });
    if (topEl) topEl.addEventListener('focusin', function () { topEl.classList.remove('away'); barTick(); });
    barTick();
    root.addEventListener('resize', navFade);
    if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(navFade, function () {});

    // Skip link: hash routing owns #fragments, so move focus by hand instead of following the link.
    var skip = doc.getElementById('skip');
    if (skip) skip.addEventListener('click', function (e) {
      e.preventDefault();
      var h = viewEl.querySelector('[data-view-heading]') || viewEl.querySelector('h1');
      var t = h || viewEl;
      if (!t.hasAttribute('tabindex')) t.setAttribute('tabindex', '-1');
      t.focus();
    });

    root.addEventListener('hashchange', render);
    root.addEventListener('storage', function (e) {
      if (e.key !== STORE_KEY || !e.newValue) return;
      try { setSettings(JSON.parse(e.newValue) || {}, true); } catch (err) {}
    });
    render();
    showLoadNote(loadProblems());
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
  else boot();
})(typeof globalThis !== 'undefined' ? globalThis : this);
