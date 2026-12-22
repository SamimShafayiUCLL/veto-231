/* Veto settings page: every setting, the sites where Veto is off, the privacy statement, a live view of
   everything Veto stores, and an offline self-test of the engine. No network (CSP: connect-src 'none'). */
(function () {
  'use strict';
  var V = globalThis.Veto;
  var X = V.ext;
  var S = X.settings;
  var api = S.api();
  var h = X.h;

  var app = document.getElementById('app');
  var live = document.getElementById('live');
  var st = { settings: S.normalize({}), stored: null, eraseArmed: 0, engine: null, fb: [], fbAsk: false };

  function L() { return st.settings.lang; }
  function t(k, v) { return X.t(k, L(), v); }
  function say(msg) { live.textContent = ''; setTimeout(function () { live.textContent = msg; }, 30); }

  // A small fictional checkout with four classic tricks, used to prove the engine works here, offline.
  var SAMPLE_URL = 'https://rail.tidewell.example/checkout';
  var SAMPLE_TITLE = 'Tidewell Rail: confirm your trip';
  var SAMPLE = [
    '<main class="checkout">',
    '  <h1>Tidewell Rail: confirm your trip</h1>',
    '  <p class="timer" data-veto-id="timer">Offer ends in 09:59. Only 2 seats left at this price!</p>', // lint-allow: exclaim (fictional shop sample)
    '  <p class="price" data-veto-id="fare">Ghent to Liège, Saturday 08:12, 1 adult: €24.00</p>',
    '  <label><input type="checkbox" checked data-veto-id="protect" data-veto-group="addon"> Trip protection +€9.90</label>',
    '  <label><input type="checkbox" checked data-veto-id="flex" data-veto-group="addon"> Flex change +€6.50</label>',
    '  <button class="primary big" data-veto-id="pay" data-veto-group="pay">Pay €40.40</button>',
    '  <a href="#" class="link small" data-veto-id="no-extras" data-veto-group="pay">No thanks, I’ll travel unprotected</a>',
    '  <div data-veto-terms="footnote">Prices shown include VAT. A booking fee of €2.50 per passenger is added at payment.',
    '    Trip protection is an annual policy that renews automatically every year unless you cancel it in writing',
    '    at least 30 days before the renewal date. Flex changes are non-refundable once your trip has started.</div>',
    '</main>'
  ].join('\n');

  // ---------- storage ----------
  function readStored() {
    return Promise.resolve(api.storage.local.get(null)).then(function (all) {
      all = all || {};
      st.fb = Array.isArray(all[X.feedback.KEY]) ? all[X.feedback.KEY] : [];
      delete all[X.feedback.KEY];   // the feedback log has its own section; the raw view would repeat up to 2,000 notes
      st.stored = all;
    }, function () { st.stored = {}; st.fb = []; });
  }

  function save(patch) {
    return S.save(patch).then(function (next) {
      var langChanged = next.lang !== st.settings.lang;
      st.settings = next;
      return readStored().then(function () { render(); say(t('saved')); if (langChanged) document.title = t('optTitle'); });
    }, function () { render(); say(t('saveFailed')); });   // not saved: show what is really stored, and say so
  }

  // ---------- pieces (calm v2: sections under thin rules, checkboxes, words instead of badges) ----------
  function sw(key, label, checked, hint, onChange) {
    var id = 'o-' + key;
    var input = h('input', { type: 'checkbox', id: id, 'data-k': key, checked: !!checked,
      'aria-describedby': hint ? id + '-h' : null, on: { change: function () { onChange(input.checked); } } });
    return h('label', { class: 'check', for: id }, input,
      h('span', { class: 'lab', id: id + '-l', text: label }), hint ? h('span', { class: 'hint', id: id + '-h', text: hint }) : null);
  }

  function card(title, kids) {
    return h('section', { class: 'o-sec', 'aria-label': title }, h('h2', { text: title }), kids);
  }

  function header() {
    var seg = h('div', { class: 'choice', role: 'group', 'aria-label': t('language') }, X.LANGS.map(function (l) {
      return h('button', { type: 'button', lang: l, 'data-k': 'lang-' + l, 'aria-pressed': String(L() === l),
        on: { click: function () { save({ lang: l }); } } }, l.toUpperCase());
    }));
    return h('div', null,
      h('div', { class: 'o-head' }, h('h1', { text: t('optTitle') }), seg),
      h('p', { class: 'o-lead', text: t('tagline') + ' ' + t('privacyLine') }));
  }

  // Whose help lines Veto shows when something looks like a scam: read on this device, or chosen here.
  function countryPick(s) {
    var names = null;
    try { names = new Intl.DisplayNames([L()], { type: 'region' }); } catch (e) { names = null; }
    var nameOf = function (c) { try { return names ? names.of(c) : c; } catch (e) { return c; } };
    var list = S.COUNTRIES.slice().sort(function (a, b) { return nameOf(a).localeCompare(nameOf(b), L()); });
    var sel = h('select', { id: 'country', 'data-k': 'country', on: { change: function (e) { save({ country: e.target.value }); } } },
      [h('option', { value: 'auto', text: t('countryAuto') })].concat(list.map(function (c) { return h('option', { value: c, text: nameOf(c) }); })));
    sel.value = s.country || 'auto';
    return h('div', { class: 'field' }, h('label', { for: 'country', text: t('country') }), sel, h('p', { class: 'small', text: t('countryHint') }));
  }

  function settingsCard() {
    var s = st.settings;
    var modes = h('fieldset', { class: 'radios' }, h('legend', { text: t('modeHead') }), S.MODES.map(function (m) {
      var id = 'mode-' + m;
      return h('label', { for: id },
        h('input', { type: 'radio', name: 'mode', id: id, value: m, 'data-k': id, checked: s.mode === m,
          on: { change: function () { save({ mode: m }); } } }),
        h('span', { text: t('mode.' + m) }));
    }));
    var corners = h('fieldset', { class: 'radios' }, h('legend', { text: t('dockHead') }), S.CORNERS.map(function (c) {
      var id = 'dock-' + c;
      return h('label', { for: id },
        h('input', { type: 'radio', name: 'dock', id: id, value: c, 'data-k': id, checked: s.dock === c,
          on: { change: function () { save({ dock: c }); } } }),
        h('span', { text: t('dock.' + c) }));
    }));
    return card(t('settingsHead'), [
      sw('enabled', t('everywhere'), s.enabled, t('everywhereHint'), function (on) { save({ enabled: on }); }),
      sw('minor', t('minor'), s.minor, t('minorHint'), function (on) { save({ minor: on }); }),
      sw('pause', t('pauseScreen'), s.pauseScreen, t('pauseHint'), function (on) { save({ pauseScreen: on }); }),
      modes,
      corners,
      countryPick(s),
      sw('quiet', t('quiet'), s.quiet, t('quietHint'), function (on) { save({ quiet: on }); }),
      sw('motion', t('motion'), s.motion, t('motionHint'), function (on) { save({ motion: on }); }),
      h('p', { class: 'small mt', text: t('shortcutNote') })
    ]);
  }

  // ---------- opt-in feedback log: the switch, what is saved, export, delete ----------
  function feedbackCard() {
    var s = st.settings, n = st.fb.length;
    var kids = [
      sw('feedback', t('fbOn'), s.feedbackLog, t('fbOnHint'), function (on) { st.fbAsk = false; save({ feedbackLog: on }); }),
      h('p', { class: 'mt', text: t('fb.p1') }),
      h('p', { text: t('fb.p2') }),
      h('p', { text: t('fb.p3') }),
      h('p', { class: 'fb-count', role: 'status', 'data-k': 'fb-count', text: n ? X.tn('fbCount', n, L()) : t('fbNone') })
    ];
    if (st.fbAsk && n) {
      kids.push(h('div', { class: 'row mt', role: 'group', 'aria-label': t('fbDelete') },
        h('span', { class: 'warn', text: t('fbDeleteAsk', { n: n }) }),
        h('button', { class: 'btn small', type: 'button', 'data-k': 'fb-delete-yes', on: { click: onFbDelete } }, t('fbDeleteYes')),
        h('button', { class: 'btn secondary small', type: 'button', 'data-k': 'fb-cancel', on: { click: function () { st.fbAsk = false; render(); } } }, t('fbCancel'))));
    } else {
      kids.push(h('div', { class: 'row mt' },
        h('button', { class: 'btn small', type: 'button', 'data-k': 'fb-export', disabled: !n, on: { click: onFbExport } }, t('fbExport')),
        h('button', { class: 'btn secondary small', type: 'button', 'data-k': 'fb-delete', disabled: !n, on: { click: function () { st.fbAsk = true; render(); } } }, t('fbDelete'))));
    }
    if (n) {
      var shown = st.fb.slice(-50).reverse();
      kids.push(h('details', { class: 'mt' }, h('summary', { text: t('fbShow') }),
        h('p', { class: 'small', text: t('fbShowing', { n: shown.length }) }),
        h('pre', { tabindex: '0', 'aria-label': t('fbShow'), text: JSON.stringify(shown, null, 2) })));
    }
    return card(t('fbHead'), kids);
  }

  // A file made in this page (blob + link), so no "downloads" permission is needed. Nothing is sent anywhere.
  function onFbExport() {
    var doc = X.feedback.exportDoc(st.fb);
    var name = X.feedback.exportName(doc.exported);
    var url = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2) + '\n'], { type: 'application/json' }));
    var a = h('a', { href: url, download: name });
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 4000);
    say(t('fbExported', { file: name }));
  }
  function onFbDelete() {
    st.fbAsk = false;
    X.feedback.clear().then(function (ok) {
      return readStored().then(function () { render(); say(ok ? t('fbDeleted') : t('fbDeleteFail')); });
    });
  }

  function sitesCard() {
    var hosts = st.settings.pausedHosts;
    var body = hosts.length
      ? h('ul', { class: 'sites' }, hosts.map(function (host) {
        return h('li', null, h('code', { text: host }),
          h('button', { class: 'link', type: 'button', 'data-k': 'site-' + host,
            'aria-label': t('turnBackOn') + X.colon(L()) + host,
            on: { click: function () { save(S.withHost(st.settings, host, false)); } } }, t('turnBackOn')));
      }))
      : h('p', { class: 'empty', text: t('pausedSitesNone') });
    return card(t('pausedSitesHead'), body);
  }

  function notTricksCard() {
    var list = st.settings.notTricks;
    var body = list.length
      ? h('ul', { class: 'sites' }, list.map(function (id) {
        var p = id.split('|');
        return h('li', null, h('code', { text: p[0] }), ' ' + p[1].replace(/_/g, ' ') + ' ',
          h('button', { class: 'link', type: 'button', 'data-k': 'nt-' + id, 'aria-label': t('notTrickUndo') + X.colon(L()) + p[0] + ' ' + p[1],
            on: { click: function () { save(S.withNotTrick(st.settings, p[0], p[1], false)); } } }, t('notTrickUndo')));
      }))
      : h('p', { class: 'empty', text: t('notTricksNone') });
    return card(t('notTricksHead'), body);
  }

  function privacyCard() {
    return card(t('privacyHead'), h('div', { class: 'privacy' },
      ['privacy.p1', 'privacy.p2', 'privacy.p3', 'privacy.p4'].map(function (k) { return h('p', { text: t(k) }); }),
      h('p', { class: 'small' },
        h('a', { href: 'PRIVACY.md', target: '_blank', rel: 'noopener', text: 'PRIVACY.md' }), ' \u00b7 ',
        h('a', { href: 'https://samimshafayiucll.github.io/veto-231/privacy.html', target: '_blank', rel: 'noopener noreferrer', text: t('privacyWeb') }))));
  }

  function storedCard() {
    var all = st.stored || {};
    var text = Object.keys(all).length ? JSON.stringify(all, null, 2) : t('storedEmpty');
    var armed = Date.now() - st.eraseArmed < 5000;
    return card(t('storedHead'), [
      h('p', { class: 'small', text: t('storedSub') }),
      st.fb.length ? h('p', { class: 'small', text: t('fbStoredNote', { n: st.fb.length }) }) : null,
      h('pre', { 'aria-label': t('storedHead'), tabindex: '0', text: text }),
      h('div', { class: 'row mt' },
        h('button', { class: 'btn ' + (armed ? '' : 'secondary') + ' small', type: 'button', 'data-k': 'erase', on: { click: onErase } },
          t(armed ? 'eraseConfirm' : 'erase')))
    ]);
  }

  function onErase() {
    if (Date.now() - st.eraseArmed >= 5000) {
      st.eraseArmed = Date.now();
      render();
      setTimeout(function () { if (st.eraseArmed && Date.now() - st.eraseArmed >= 5000) render(); }, 5100);
      return;
    }
    st.eraseArmed = 0;
    S.withLock('settings', function () { return Promise.resolve(api.storage.local.remove(S.KEY)); }).then(function () {   // the feedback log is deleted on its own, in its own section
      return S.hidden.clear();
    }).then(function () {
      return S.load();
    }).then(function (s) {
      st.settings = s;
      return readStored();
    }).then(function () { render(); say(t('erased')); }, function () { render(); say(t('saveFailed')); });
  }

  function engineCard() {
    var ready = typeof V.analyze === 'function' && typeof V.htmlToSnapshot === 'function';
    var kids = [h('p', { text: t('engineSub') })];
    if (!ready) {
      kids.push(h('p', { class: 'warn', text: t('engineMissing') }));
      return card(t('engineHead'), kids);
    }
    var info = V.tiny && V.tiny.info;
    kids.push(h('p', { class: 'small' }, t('engineInfo') + X.colon(L()), h('code', { text: (st.engine && st.engine.report.engine) || 'veto-core' }), '. ',
      info && info.params ? t('modelInfo', { params: X.num(info.params, L()), kb: X.num(Math.round((info.bytes || 0) / 102.4) / 10, L()) }) : t('modelAbsent')));
    kids.push(h('button', { class: 'btn', type: 'button', 'data-k': 'engine', on: { click: runEngine } }, t('engineRun')));
    if (st.engine) kids.push(engineResult(st.engine));
    kids.push(h('div', { class: 'frame' },
      h('div', { class: 'frame-bar' }, h('span', { class: 'url', text: SAMPLE_URL }), h('span', { class: 'fict', text: t('fictional') })),
      h('pre', { tabindex: '0', 'aria-label': t('sampleNote'), text: SAMPLE })));
    return card(t('engineHead'), kids);
  }

  function runEngine() {
    try {
      var t0 = performance.now();
      var snap = V.htmlToSnapshot(SAMPLE, { trusted: true, url: SAMPLE_URL, title: SAMPLE_TITLE });
      var report = V.analyze(snap, { useTiny: true, context: { minor: st.settings.minor, agent: false } });
      var ms = performance.now() - t0;
      var vq = typeof V.verifyQuotes === 'function' ? V.verifyQuotes(report, snap) : { ok: report.quotesVerified === true };
      st.engine = { report: report, ms: ms, ok: !!(vq && vq.ok), error: null };
    } catch (e) {
      st.engine = { report: { engine: 'veto-core' }, error: String((e && e.message) || e) };
    }
    render();
    say(st.engine.error || t('engineResult', { n: (st.engine.report.findings || []).length, ms: X.num(Math.round(st.engine.ms * 10) / 10, L()), ok: t(st.engine.ok ? 'yes' : 'no') }));
  }

  function engineResult(e) {
    if (e.error) return h('p', { class: 'result warn', text: e.error });
    var r = e.report;
    var findings = r.findings || [], gaps = r.truthGaps || [];
    return h('div', { class: 'result', role: 'status' },
      h('p', null, h('b', { text: t('engineResult', { n: findings.length, ms: X.num(Math.round(e.ms * 10) / 10, L()), ok: t(e.ok ? 'yes' : 'no') }) })),
      findings.length ? h('ol', { class: 'found' }, findings.map(function (f) {
        var q = (f.evidence || [])[0];
        return h('li', null, h('p', { class: 'tt', text: X.pick(f.title, L()) + (f.stake ? ' (' + t('stake.' + f.stake).toLowerCase() + ')' : '') }),
          q ? h('span', { class: 'q', text: X.clip(q.quote, 160) }) : null);
      })) : null,
      gaps.length ? h('div', { class: 'mt' }, gaps.map(function (g) {
        return h('div', { class: 'cvf' }, h('span', { class: 'lbl', text: t('factLabel') }), h('span', { class: 'q', text: X.clip(g.fact && g.fact.quote, 200) }));
      })) : null,
      r.decision ? h('p', { class: 'small mt', text: t('decision.' + (r.decision.action === 'block' ? 'pause' : r.decision.action || 'allow')) }) : null);
  }

  // ---------- page ----------
  function render() {
    var focusKey = document.activeElement && document.activeElement.getAttribute('data-k');
    document.documentElement.lang = L();
    document.title = t('optTitle');
    X.clear(app);
    app.appendChild(header());
    if (st.settings && st.settings.loadError) app.appendChild(h('p', { class: 'small', role: 'alert', 'data-k': 'read-fail', text: t('settingsReadFail') }));
    app.appendChild(settingsCard());
    app.appendChild(feedbackCard());
    app.appendChild(sitesCard());
    app.appendChild(notTricksCard());
    app.appendChild(privacyCard());
    app.appendChild(storedCard());
    app.appendChild(engineCard());
    if (focusKey) {
      var f = app.querySelector('[data-k="' + focusKey.replace(/"/g, '') + '"]');
      if (f) f.focus();
    }
  }

  if (api.storage && api.storage.onChanged) {
    api.storage.onChanged.addListener(function (changes, area) {
      if (area !== 'local') return;
      // Another window (the popup) changed something: show it.
      S.load().then(function (s) { st.settings = s; return readStored(); }).then(render);
    });
  }

  S.load().then(function (s) { st.settings = s; return readStored(); }).then(render, render);
})();
