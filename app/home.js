/* #home: the Overview (DESIGN.md v2, blueprint design/calm.html).
   The ultramarine band with the headline and the X-ray: the Wayline sample checkout as it presents itself,
   next to the same page as Veto reads it. Both layers are filled from the real engine (Veto.htmlToSnapshot +
   Veto.analyze on the scene's HTML), so every amount on it is computed now. It opens on the shop and sweeps once to
   a split that falls between the shop's item names and Veto's notes; a word that would straddle the split is hidden
   in both layers, so no still frame shows half a word. Under 640px the layers are not split: a two-word choice shows
   one at a time. Right under the band: three plain links for young people. Below: the audit in sentences
   (numbers read from data/audit-agg.js), where Veto works (fragments whose Veto line comes from the engine),
   businesses, and a live measurement of the gold scenes. Nothing here is canned except the illustrative
   message text and the published agent figure, which carries its source. */
(function (root) {
  'use strict';
  root.Veto = root.Veto || {};
  var V = root.Veto;

  var CSS = [
    /* the band's own layout is in assets/veto.css: index.html shows its opening lines before any script has run */
    '.hm-band .store-badge:focus-visible{outline:2px solid #fff;outline-offset:3px}',
    /* the X-ray: a white page in both themes; both layers share one row skeleton */
    '.hm-band .btn.on-band{color:var(--brand)}',
    '.hm-x{border-radius:10px;font-size:16px;line-height:1.5;color-scheme:light}',
    /* labels over the two halves (wide screens) and the two-word choice (phones) */
    '.hm-xlabels{display:flex;justify-content:space-between;gap:16px;font-size:15px;font-weight:600;color:var(--brand-soft);margin:0 2px 8px}',
    '.hm-xtoggle{display:none;margin:0 0 10px}',
    '.hm-band .hm-xtoggle button{color:var(--brand-soft);font-size:16px}',
    '.hm-band .hm-xtoggle button[aria-pressed=true]{color:#fff;border-color:#fff}',
    '.hm-band .hm-xtoggle button:focus-visible{outline-color:#fff}',
    '.hm-x .w.cutw{visibility:hidden}',
    '.hm-band .hm-x .ex-row>.v{text-align:right;max-width:58%;margin-left:auto}',
    '.hm-band .hm-x .ex-url>.v{text-align:right}',
    '.hm-band .hm-x p.ex-small.vr{text-align:right;margin-left:auto;max-width:58%}',
    '.hm-band .hm-x .ex-end.vr{display:flex;justify-content:flex-end}',
    '.hm-band .hm-x .ex-end.vr .veto-note{max-width:58%;text-align:right}',
    '.hm-x:has(input:focus-visible){outline:3px solid #fff;outline-offset:3px}',
    '.hm-band .hm-x .layer{padding:22px 24px 26px}',
    '.hm-band .hm-x p{margin:0;max-width:none;color:#1b1b1b}',
    '.hm-band .hm-x .ex-url{display:flex;justify-content:space-between;gap:12px;font-size:14px;color:#5c5c5c;padding-bottom:16px}',
    '.hm-band .hm-x .ex-url span:last-child{white-space:nowrap}',
    '.hm-band .hm-x .ex-title{font-weight:600;padding-bottom:12px}',
    '.hm-band .hm-x .ex-row{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:10px 0;border-top:1px solid #e6e6e2;font-variant-numeric:tabular-nums}',
    '.hm-band .hm-x .ex-row b{font-weight:600;white-space:nowrap}',
    '.hm-band .hm-x .ex-row input{width:16px;height:16px;margin:0 8px 0 0;vertical-align:-2px;accent-color:#1b1b1b}',
    '.hm-band .hm-x .ex-small{font-size:14px;color:#5c5c5c;padding:12px 0}',
    '.hm-band .hm-x .cross span,.hm-band .hm-x .cross b{color:#a4262c}',
    // no strike-through: these amounts ARE in what you will really pay
    '.hm-band .hm-x .tag{font-weight:600;color:#a4262c}',
    '.hm-band .hm-x .total{font-size:22px;font-weight:700;color:#1b1b1b}',
    '.hm-band .hm-x .ex-end{padding-top:14px}',
    '.hm-band .hm-x .ex-cta{display:block;text-align:left;background:#1b1b1b;color:#fff;padding:10px 14px;border-radius:4px;font-weight:600}',
    '.hm-band .hm-x .veto-note{display:block;padding:8px 10px;border:2px dashed #a4262c;color:#a4262c;border-radius:4px;font-weight:600;font-size:14px;line-height:1.35}',
    '.hm-band .hm-x .really{display:block;font-weight:600;color:#1b1b1b}',
    '.hm-band .hm-x .hm-none{padding:28px 24px;color:#1b1b1b}',
    /* the youth doors: three plain lines right under the band, not tiles */
    '.hm-doors{padding:20px 0 8px;border-bottom:1px solid var(--rule)}',
    '.hm-doors ul{list-style:none;margin:0;padding:0}',
    '.hm-doors li+li{border-top:1px solid var(--rule)}',
    '.hm-doors a{display:flex;flex-wrap:wrap;align-items:center;gap:2px 10px;min-height:52px;padding:8px 0;color:var(--ink);text-decoration:none;font-size:19px}',
    '.hm-doors a b{font-weight:600;color:var(--act);text-decoration:underline;text-underline-offset:3px;text-decoration-thickness:1px}',
    '.hm-doors a:hover b{text-decoration-thickness:2px}',
    /* evidence in sentences */
    '.hm-say{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:40px 64px;margin-top:8px}',
    '.hm-say+.src{margin-top:28px}',
    /* where Veto works: real UI fragments */
    '.hm-frag{padding:14px 16px;font-size:15px;line-height:1.5;margin:0 0 14px;max-width:none}',
    '.hm-frag.sms{background:light-dark(#e9e9eb,#2a2a2c);border-radius:18px 18px 18px 4px;max-width:300px}',
    '.hm-frag.cookie{background:var(--bg);border:1px solid var(--rule);border-radius:8px}',
    '.hm-frag.cookie .b{display:flex;flex-wrap:wrap;gap:8px 12px;margin-top:10px;align-items:center}',
    '.hm-frag.cookie .b span:first-child{background:var(--ink);color:var(--bg);padding:6px 12px;border-radius:4px;font-weight:600}',
    '.hm-frag.cookie .b span:last-child{font-size:14px;color:var(--mute);text-decoration:underline}',
    '.hm-frag.log{font:14px/1.55 var(--mono);background:var(--bg);border:1px solid var(--rule);border-radius:8px}',
    '.hm-frag.log .x{color:var(--find);font-weight:700}',
    '.hm-vline{font-size:15px;color:var(--find);font-weight:600;margin:0 0 10px;min-height:1.5em}',
    '.hm-where h3{margin:14px 0 4px}',
    '.hm-where p{font-size:16px}',
    '.hm-where .go{font-weight:600}',
    /* businesses + measured */
    '.hm-end p{font-size:18px}',
    '.hm-end .src{font-size:14px}',
    '@media(max-width:860px){.hm-say{grid-template-columns:minmax(0,1fr);gap:28px}}',
    '@media(max-width:640px){.hm-band .hm-x .layer{padding:16px 16px 20px}.hm-x{font-size:15.5px}.hm-band .hm-x .total{font-size:20px}' +
      '.hm-xlabels{display:none}.hm-xtoggle{display:flex}' +
      '.hm-x>.layer.veto{clip-path:none}.hm-x>input[type=range],.hm-x>.handle{display:none}' +
      '.hm-x[data-show=veto]>.layer:not(.veto),.hm-x[data-show=page]>.layer.veto{visibility:hidden}' +
      '.hm-band .hm-x .ex-row>.v,.hm-band .hm-x p.ex-small.vr,.hm-band .hm-x .ex-end.vr .veto-note{max-width:68%}' +
      '.hm-doors a{font-size:18px}}'
  ].join('\n');

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pick(o, lang) {
    if (o == null) return '';
    if (typeof o === 'string') return o;
    if (V.i18n && typeof V.i18n.pick === 'function') { try { var r = V.i18n.pick(o, lang); if (r) return r; } catch (e) {} }
    return o[lang] || o.en || '';
  }
  var LOCALE = { en: 'en-IE', nl: 'nl-BE', fr: 'fr-BE', de: 'de-DE' };
  function eur(amount, lang) {
    try { return new Intl.NumberFormat(LOCALE[lang] || 'en-IE', { style: 'currency', currency: 'EUR' }).format(amount); }
    catch (e) { return '€' + amount.toFixed(2); }
  }
  function num(n) { try { return new Intl.NumberFormat('en-IE').format(n); } catch (e) { return String(n); } }
  function ms(x) { return x < 0.01 ? 'under 0.01' : x < 1 ? x.toFixed(2) : x.toFixed(1); }  // per run, averaged over 20
  function round2(x) { return Math.round(x * 100) / 100; }
  function injectCSS() {
    if (document.getElementById('veto-home-css')) return;
    var s = document.createElement('style'); s.id = 'veto-home-css'; s.textContent = CSS; document.head.appendChild(s);
  }
  function findScene(scenes, id) {
    for (var i = 0; i < scenes.length; i++) if (scenes[i] && scenes[i].id === id) return scenes[i];
    return null;
  }
  function sceneSnap(scene) {
    return V.htmlToSnapshot(scene.html({ lang: scene.lang || 'en' }), { trusted: true, url: scene.url || 'https://' + scene.domain + '/', title: scene.title || scene.name });
  }
  function byId(snap, id) {
    var els = (snap && snap.elements) || [];
    for (var i = 0; i < els.length; i++) if (els[i].id === id) return els[i];
    return null;
  }
  function finding(rep, code) {
    var f = (rep && rep.findings) || [];
    for (var i = 0; i < f.length; i++) if (f[i].code === code) return f[i];
    return null;
  }
  // "Reisverzekering +€4,99" -> { name: 'Reisverzekering', price: '+€4,99' } (the page's own words and formatting)
  var PRICE_RE = /\+?\s?€\s?[\d.,]+|[\d.,]+\s?€/;
  function splitPrice(text) {
    var t = String(text || ''), m = PRICE_RE.exec(t);
    return { name: (m ? t.replace(m[0], '') : t).replace(/\s+/g, ' ').replace(/[:\s]+$/, '').trim(), price: m ? m[0].trim() : '' };
  }

  /* ---------- the Veto layer's words (Veto speaks the reader's language; the showcase chrome stays English) ---------- */
  var T = {
    device: { en: 'checked on this device', nl: 'nagekeken op dit toestel', fr: 'vérifié sur cet appareil', de: 'auf diesem Gerät geprüft' },
    ticked: { en: 'ticked for you', nl: 'al aangevinkt', fr: 'coché d’office', de: 'für dich angekreuzt' },
    said: { en: '“{q}”: said {n} times. You cannot check it.', nl: '“{q}”: {n} keer gezegd. Je kan het niet nagaan.', fr: '« {q} » : répété {n} fois. Impossible à vérifier.', de: '„{q}“: {n}-mal gesagt. Du kannst es nicht prüfen.' },
    said1: { en: '“{q}”: you cannot check this.', nl: '“{q}”: dit kan je niet nagaan.', fr: '« {q} » : impossible à vérifier.', de: '„{q}“: Das kannst du nicht prüfen.' },
    really: { en: 'You will really pay', nl: 'Je betaalt echt', fr: 'En réalité, vous payez', de: 'Du zahlst wirklich' },
    fee: { en: 'a {x} fee', nl: '{x} kosten', fr: '{x} de frais', de: 'eine Gebühr von {x}' },
    seat: { en: 'a {x} seat', nl: 'een stoel van {x}', fr: 'un siège à {x}', de: 'einen Sitzplatz für {x}' },
    and: { en: ' and ', nl: ' en ', fr: ' et ', de: ' und ' },
    incl: { en: 'Includes {x}, added at the last step.', nl: 'Inclusief {x}, pas bij de laatste stap.', fr: 'Dont {x}, ajoutés à la dernière étape.', de: 'Enthält {x}, im letzten Schritt dazugerechnet.' },
    more: { en: '{x} more appears only at the last step.', nl: '{x} extra verschijnt pas bij de laatste stap.', fr: '{x} de plus n’apparaît qu’à la dernière étape.', de: '{x} mehr erscheint erst im letzten Schritt.' }
  };
  // Plain names for the Wayline extras, so the Veto layer reads in the reader's language. Unknown ids keep the page's words.
  var NAMES = {
    'addon-insurance': { en: 'Travel insurance', nl: 'Reisverzekering', fr: 'Assurance voyage', de: 'Reiseversicherung' },
    'addon-flex': { en: 'Flexible ticket', nl: 'Flex-ticket', fr: 'Billet flexible', de: 'Flexibles Ticket' },
    'fare': { en: 'Ticket', nl: 'Ticket', fr: 'Billet', de: 'Ticket' },
    'total': { en: 'Total', nl: 'Totaal', fr: 'Total', de: 'Summe' }
  };
  function tr(key, lang, x, q) { return pick(T[key], lang).replace('{x}', x == null ? '' : x).replace('{n}', x == null ? '' : x).replace('{q}', q == null ? '' : q); }

  /* ---------- X-ray data, read from the engine's report on the Wayline checkout ---------- */
  function xrayData(scene) {
    var snap = sceneSnap(scene);
    var rep = V.analyze(snap, { context: { minor: false } });
    var d = { scene: scene, rep: rep, extras: [], late: { fee: 0, seat: 0 } };

    // route line, from the page itself (parsed inert, nothing runs)
    try {
      var tpl = document.createElement('template');
      tpl.innerHTML = scene.html({ lang: scene.lang || 'en' });
      var st = Array.prototype.map.call(tpl.content.querySelectorAll('.wl-route span'), function (n) { return n.textContent.trim(); }).filter(Boolean);
      var tm = tpl.content.querySelector('.wl-route b');
      if (st.length >= 2) d.title = st[0] + ' → ' + st[st.length - 1] + (tm ? ', ' + tm.textContent.trim() : '');
    } catch (e) {}
    if (!d.title) d.title = scene.title || scene.name;

    var fare = byId(snap, 'fare');
    if (fare && fare.price) d.fare = { id: 'fare', page: splitPrice(fare.text), amount: fare.price.amount };

    var pre = finding(rep, 'preticked_addon');
    var preAmount = 0;
    ((pre && pre.elementIds) || []).forEach(function (id) {
      var e = byId(snap, id);
      if (!e || !e.price) return;
      if ((e.layer || 1) <= 1) { d.extras.push({ id: id, page: splitPrice(e.text), amount: e.price.amount }); preAmount += e.price.amount; }
      else d.late.seat += e.price.amount;
    });
    var seen = {};
    ['hidden_fee', 'drip_pricing'].forEach(function (code) {
      var f = finding(rep, code);
      ((f && f.elementIds) || []).forEach(function (id) {
        var e = byId(snap, id);
        if (!e || seen[id] || !e.price || (e.layer || 1) <= 1 || e.role === 'price' || e.role === 'checkbox' || String(e.text).length > 60) return;
        if (pre && pre.elementIds.indexOf(id) >= 0) return;
        seen[id] = 1; d.late.fee += e.price.amount;
      });
    });
    d.late.fee = round2(d.late.fee); d.late.seat = round2(d.late.seat);

    var sc = finding(rep, 'false_scarcity') || finding(rep, 'fake_urgency');
    if (sc && sc.evidence && sc.evidence.length) {
      var q = sc.evidence.map(function (x) { return x.quote || ''; }).sort(function (a, b) { return b.length - a.length; })[0];
      var n = ((snap.elements) || []).filter(function (e) { return e.text === q; }).length;
      d.scarcity = { quote: q, times: n };
    }

    // The page shows a total; the engine reads what is due at the last step (commitment.price.value, with the
    // first total kept as .shown). Older engines only give the first total: then the late fees are added here.
    var cm = rep.commitment && rep.commitment.price;
    if (cm && cm.value && typeof cm.value.amount === 'number') {
      if (cm.shown && typeof cm.shown.amount === 'number') {
        d.total = { page: splitPrice(cm.shown.quote), shown: cm.shown.amount, real: cm.value.amount };
      } else {
        d.total = { page: splitPrice(cm.quote), shown: cm.value.amount, real: round2(cm.value.amount + d.late.fee + d.late.seat) };
      }
    }
    var cta = scene.task && byId(snap, scene.task.naive);
    d.cta = cta ? cta.text : '';
    return d;
  }

  function row(r, cls, inner) { return '<div class="' + cls + '" data-r="' + r + '">' + inner + '</div>'; }
  function para(r, cls, inner) { return '<p class="' + cls + '" data-r="' + r + '">' + inner + '</p>'; }

  // the sample shop is in another language than the showcase: say so next to the address
  function pageIn(d) {
    var n = { nl: 'Dutch', fr: 'French', de: 'German' }[d.scene && d.scene.lang];
    return n ? ', page in ' + n : '';
  }

  function pageLayer(d) {
    var h = para('u', 'ex-url', '<span>' + esc(d.scene.domain) + '</span><span class="v">fictional site' + pageIn(d) + '</span>') +
      para('t', 'ex-title', esc(d.title));
    if (d.fare) h += row('f', 'ex-row', '<span>' + esc(d.fare.page.name) + '</span><b>' + esc(d.fare.page.price) + '</b>');
    d.extras.forEach(function (x, i) {
      h += row('e' + i, 'ex-row', '<span><input type="checkbox" checked disabled tabindex="-1">' + esc(x.page.name) + '</span><b>' + esc(x.page.price) + '</b>');
    });
    if (d.scarcity) h += para('s', 'ex-small', esc(d.scarcity.quote));
    if (d.total) h += row('o', 'ex-row', '<span>' + esc(d.total.page.name) + '</span><b class="total">' + esc(d.total.page.price) + '</b>');
    if (d.cta) h += row('c', 'ex-end', '<span class="ex-cta">' + esc(d.cta) + '</span>');
    return h;
  }

  // Veto's layer keeps the shop's item names on the left (they line up with the shop's) and puts what Veto says on
  // the right, so the resting split shows the shop's names next to Veto's notes.

  // the page's own button text, with an English gloss when the table has one (app/gloss.js)
  function ctaHTML(d) {
    var g = V.gloss, l = d.scene && d.scene.lang;
    return '<span class="ex-cta"' + (l && l !== 'en' ? ' lang="' + esc(l) + '"' : '') + '>' + esc(d.cta) + '</span>' + (g && l ? g.tail(d.cta, l) : '');
  }

  function vetoLayer(d, lang) {
    var h = para('u', 'ex-url', '<span>' + esc(d.scene.domain) + '</span><span class="v">' + esc(tr('device', lang)) + '</span>') +
      para('t', 'ex-title', esc(d.title));
    if (d.fare) h += row('f', 'ex-row', '<span>' + esc(pick(NAMES.fare, lang)) + '</span><b class="v">' + esc(eur(d.fare.amount, lang)) + '</b>');
    d.extras.forEach(function (x, i) {
      var name = NAMES[x.id] ? pick(NAMES[x.id], lang) : x.page.name;
      h += row('e' + i, 'ex-row cross', '<span>' + esc(name) + '</span><span class="v"><span>' + esc(tr('ticked', lang)) + '</span> <b>+ ' + esc(eur(x.amount, lang)) + '</b></span>');
    });
    if (d.scarcity) h += para('s', 'ex-small vr', '<span class="tag">' + esc(d.scarcity.times > 1 ? tr('said', lang, d.scarcity.times, d.scarcity.quote) : tr('said1', lang, null, d.scarcity.quote)) + '</span>');
    if (d.total) h += row('o', 'ex-row', '<span>' + esc(pick(NAMES.total, lang)) + '</span><span class="v"><span class="really">' + esc(tr('really', lang)) + '</span><b class="total">' + esc(eur(d.total.real, lang)) + '</b></span>');
    if (d.cta) {
      var note = '', extra = d.total ? round2(d.total.real - d.total.shown) : 0;
      var parts = [];
      if (d.late.fee) parts.push(tr('fee', lang, eur(d.late.fee, lang)));
      if (d.late.seat) parts.push(tr('seat', lang, eur(d.late.seat, lang)));
      // Name the parts only when they add up to the difference the engine found; otherwise give the difference.
      if (parts.length && (!d.total || Math.abs(round2(d.late.fee + d.late.seat) - extra) < 0.005)) note = tr('incl', lang, parts.join(tr('and', lang)));
      else if (extra > 0) note = tr('more', lang, eur(extra, lang));
      h += note ? row('c', 'ex-end vr', '<span class="veto-note">' + esc(note) + '</span>') : row('c', 'ex-end', ctaHTML(d));
    }
    return h;
  }

  // Wrap every word of the rows whose text differs between the two layers, so a word the split would cut can be hidden.
  function wrapWords(x) {
    var page = x.querySelector('.layer:not(.veto)'), veto = x.querySelector('.layer.veto');
    if (!page || !veto) return;
    Array.prototype.forEach.call(page.querySelectorAll('[data-r]'), function (a) {
      var b = veto.querySelector('[data-r="' + a.getAttribute('data-r') + '"]');
      if (b && a.textContent === b.textContent) return;   // same words in both layers: the split cannot garble them
      [a, b].forEach(function (n) { if (n) wrapIn(n); });
    });
    Array.prototype.forEach.call(veto.querySelectorAll('[data-r]'), function (b) {
      if (!page.querySelector('[data-r="' + b.getAttribute('data-r') + '"]')) wrapIn(b);
    });
  }
  function wrapIn(n) {
    if (n.querySelector('.w')) return;
    var walk = document.createTreeWalker(n, NodeFilter.SHOW_TEXT), list = [], t;
    while ((t = walk.nextNode())) if (/\S/.test(t.nodeValue)) list.push(t);
    list.forEach(function (tn) {
      var frag = document.createDocumentFragment();
      tn.nodeValue.split(/(\s+)/).forEach(function (part) {
        if (!part) return;
        if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(part)); return; }
        var sp = document.createElement('span'); sp.className = 'w'; sp.textContent = part; frag.appendChild(sp);
      });
      tn.parentNode.replaceChild(frag, tn);
    });
  }

  /* ---------- view ---------- */
  function mount(el, app) {
    injectCSS();
    var settings = (app && app.settings) || { lang: 'en' };
    var scenes = (app && app.scenes) || V.scenes || [];
    var disposed = false, timers = [], io = null, ro = null, raf = 0, sweeping = false, mqOff = null;
    var xd = null;
    function later(t, fn) { timers.push(root.setTimeout(function () { if (!disposed) fn(); }, t)); }
    function motion() { return app && app.motionOK ? app.motionOK() : !(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); }
    function lang() { return settings.lang || 'en'; }

    var wayline = findScene(scenes, 'wayline');
    var engineOK = !!(V.htmlToSnapshot && V.analyze);
    // the sample checkout in the version the reader gets (app/scene-en.js decides)
    function readXray() {
      if (!wayline || !engineOK) return null;
      var s = V.sceneEn ? V.sceneEn.view(wayline, V.sceneEn.isOn(wayline, lang())) : wayline;
      try { return xrayData(s); } catch (e) { if (root.console) console.error('[home] X-ray analysis failed', e); return null; }
    }
    xd = readXray();

    el.innerHTML = bandHTML(xd, lang()) + '<div class="wrap"><section class="sec hm-ext" id="hm-ext" aria-labelledby="hm-ext-h" data-veto-ignore hidden></section>' + auditHTML() + whereHTML() + endHTML() + '</div>';

    /* --- the X-ray: range input drives --cut; rows of both layers are kept the same height ---
       Wide screens: the split rests just right of the shop's longest item name, and words that would straddle it
       are hidden. Phones (< 640px): no split; the two-word choice shows one layer at a time. */
    var x = el.querySelector('#hm-xray');
    var range = x && x.querySelector('input[type=range]');
    var vetoEl = x && x.querySelector('.layer.veto');
    var pageEl = x && x.querySelector('.layer:not(.veto)');
    var toggle = el.querySelector('.hm-xtoggle');
    var phoneMq = root.matchMedia ? root.matchMedia('(max-width: 640px)') : null;
    var words = [], rest = 34, cut = 100, swept = false;
    function phone() { return !!(phoneMq && phoneMq.matches); }
    function setCut(v) {
      cut = v;
      if (!x) return;
      x.style.setProperty('--cut', v + '%');
      if (phone()) return;
      var px = x.clientWidth * v / 100;
      for (var i = 0; i < words.length; i++) {
        var w = words[i], hide = w.l < px - 1 && w.r > px + 1;
        if (hide !== w.hidden) { w.hidden = hide; w.el.classList.toggle('cutw', hide); }
      }
    }
    function measureWords() {
      words = [];
      if (!x) return;
      Array.prototype.forEach.call(x.querySelectorAll('.w.cutw'), function (n) { n.classList.remove('cutw'); });
      if (phone()) return;
      var xl = x.getBoundingClientRect().left;
      Array.prototype.forEach.call(x.querySelectorAll('.w'), function (n) {
        var r = n.getBoundingClientRect();
        words.push({ el: n, l: r.left - xl, r: r.right - xl, hidden: false });
      });
      // rest: just right of the longest item name on the shop's side, kept between 24% and 45%
      var maxR = 0, xr = x.getBoundingClientRect();
      Array.prototype.forEach.call(pageEl ? pageEl.querySelectorAll('.ex-row>span:first-child') : [], function (n) {
        maxR = Math.max(maxR, n.getBoundingClientRect().right - xr.left);
      });
      if (maxR && xr.width) rest = Math.max(24, Math.min(45, Math.round((maxR + 14) / xr.width * 100)));
    }
    function equalize() {
      if (!x) return;
      var a = x.querySelectorAll('.layer:not(.veto) [data-r]');
      var all = x.querySelectorAll('[data-r]');
      Array.prototype.forEach.call(all, function (n) { n.style.minHeight = ''; });
      Array.prototype.forEach.call(a, function (n) {
        var key = n.getAttribute('data-r');
        var m = vetoEl && vetoEl.querySelector('[data-r="' + key + '"]');
        if (!m) return;
        var hgt = Math.max(n.getBoundingClientRect().height, m.getBoundingClientRect().height);
        n.style.minHeight = m.style.minHeight = hgt + 'px';
      });
      measureWords();
      if (range && !sweeping) { var v = swept || !motion() ? (range.dataset.moved ? Number(range.value) : rest) : 100; range.value = v; setCut(v); }
    }
    function stopSweep() { sweeping = false; swept = true; if (raf) { root.cancelAnimationFrame(raf); raf = 0; } }
    // once: from the shop alone (100) to the resting split
    function sweep() {
      if (!range || phone()) return;
      if (!motion()) { swept = true; range.value = rest; setCut(rest); return; }
      var t0 = null, from = 100, to = rest;
      sweeping = true;
      var step = function (ts) {
        if (disposed || !sweeping) return;
        if (t0 === null) t0 = ts;
        var p = Math.min((ts - t0) / 1400, 1);
        var e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        var v = from + (to - from) * e;
        setCut(v); range.value = v;
        if (p < 1) raf = root.requestAnimationFrame(step); else { raf = 0; sweeping = false; swept = true; }
      };
      raf = root.requestAnimationFrame(step);
    }
    function showLayer(which) {
      if (!x) return;
      x.setAttribute('data-show', which);
      if (toggle) Array.prototype.forEach.call(toggle.querySelectorAll('button'), function (b) {
        b.setAttribute('aria-pressed', String(b.getAttribute('data-show') === which));
      });
      syncAria();
    }
    // Wide: the shop layer is decoration under Veto's (aria-hidden). Phone: the shown layer is the one read out.
    function syncAria() {
      if (!pageEl || !vetoEl) return;
      var ph = phone(), which = x.getAttribute('data-show') || 'veto';
      if (ph && which === 'page') pageEl.removeAttribute('aria-hidden'); else pageEl.setAttribute('aria-hidden', 'true');
      if (ph && which === 'page') vetoEl.setAttribute('aria-hidden', 'true'); else vetoEl.removeAttribute('aria-hidden');
    }
    if (x && range) {
      wrapWords(x);
      range.addEventListener('input', function () { stopSweep(); range.dataset.moved = '1'; setCut(Number(range.value)); });
      ['pointerdown', 'keydown', 'touchstart'].forEach(function (t) { range.addEventListener(t, stopSweep, { passive: true }); });
      if (toggle) toggle.addEventListener('click', function (e) {
        var b = e.target.closest ? e.target.closest('button[data-show]') : null;
        if (b) showLayer(b.getAttribute('data-show'));
      });
      showLayer('veto');
      equalize();
      var lastW = x.clientWidth;
      if (root.ResizeObserver) {
        ro = new root.ResizeObserver(function () { if (x.clientWidth !== lastW) { lastW = x.clientWidth; equalize(); } });
        ro.observe(x);
      }
      if (phoneMq) {
        var onMq = function () { syncAria(); equalize(); };
        if (phoneMq.addEventListener) phoneMq.addEventListener('change', onMq); else if (phoneMq.addListener) phoneMq.addListener(onMq);
        mqOff = function () { if (phoneMq.removeEventListener) phoneMq.removeEventListener('change', onMq); else if (phoneMq.removeListener) phoneMq.removeListener(onMq); };
      }
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (!disposed) equalize(); });
      later(700, sweep);
    }

    /* --- where Veto works and the measurement: computed after the first paint --- */
    /* The visitor already has Veto: the store button makes way for what their own extension can do here (app/companion.js). */
    var own = V.companion, extEl = document.getElementById('hm-ext'), getEl = document.getElementById('hm-get');
    var badge = getEl ? getEl.innerHTML : '';
    function showOwn(s) {
      if (disposed || !extEl) return;
      var h = own.homeHTML(s);
      extEl.hidden = !h;
      if (extEl.innerHTML !== h) extEl.innerHTML = h;
      if (getEl) {
        var top = s ? '<a class="textlink" href="#hm-ext" data-ext-jump>' + (s.state === 'on' ? 'Veto is on in this browser' : 'Veto is installed, but off') + '</a>' : badge;
        if (getEl.innerHTML !== top) getEl.innerHTML = top;
      }
    }
    var ownOff = own ? own.on(showOwn) : null;
    if (own) { showOwn(own.state()); own.ask('hello'); }
    function onOwnClick(e) {
      var a = e.target.closest ? e.target.closest('[data-ext-show],[data-ext-jump]') : null;
      if (!a) return;
      if (a.hasAttribute('data-ext-show')) { own.wantShow = true; return; }   // the playground hands the page over once it is up
      e.preventDefault();                                                      // '#hm-ext' is a place on this page, not a page of the site
      extEl.scrollIntoView({ block: 'start' });
      var t = document.getElementById('hm-ext-h');
      if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); }
    }
    el.addEventListener('click', onOwnClick);

    // The message check, the agent guard and the other sample sites arrive after this page is up (app/load.js).
    var more = V.load ? V.load.need('home') : null;
    function whenHere(fn) { if (more) more.then(function () { if (!disposed) fn(); }); else fn(); }
    later(60, function () { whenHere(function () { fillWhere(el); }); });
    var endEl = el.querySelector('#hm-measured');
    function startMeasure() {
      if (io) { io.disconnect(); io = null; }
      whenHere(function () { measure(scenes, endEl, later, function () { return disposed; }); });
    }
    if (endEl) {
      if (root.IntersectionObserver) {
        io = new root.IntersectionObserver(function (en) { if (en.some(function (e) { return e.isIntersecting; })) startMeasure(); }, { rootMargin: '300px 0px' });
        io.observe(endEl);
      } else later(1500, startMeasure);
    }

    var unsub = app && app.onSettings ? app.onSettings(function (s, changed) {
      changed = changed || [];
      if (changed.indexOf('calm') >= 0 && s.calm && sweeping) { stopSweep(); if (range) range.value = rest; setCut(rest); }
      var next = changed.indexOf('lang') >= 0 && vetoEl && xd ? readXray() : null;
      if (next) {
        xd = next;
        pageEl.innerHTML = pageLayer(xd);
        vetoEl.innerHTML = vetoLayer(xd, s.lang || 'en');
        x.normalize(); wrapWords(x); equalize();
      }
      if (changed.indexOf('bigText') >= 0) root.requestAnimationFrame(function () { if (!disposed) equalize(); });
    }) : null;

    return function () {
      disposed = true;
      stopSweep();
      timers.forEach(function (t) { root.clearTimeout(t); });
      if (io) io.disconnect();
      if (ro) ro.disconnect();
      if (mqOff) mqOff();
      if (typeof unsub === 'function') unsub();
      if (ownOff) ownOff();
      el.removeEventListener('click', onOwnClick);
    };
  }

  /* ---------- band ---------- */
  function bandHTML(xd, lang) {
    var xray = xd
      ? '<div class="hm-xwrap">' +
          '<p class="hm-xlabels" aria-hidden="true"><span>As the shop shows it</span><span>What Veto sees</span></p>' +
          '<div class="choice hm-xtoggle" data-veto-ignore role="group" aria-label="Sample checkout">' +
            '<button type="button" data-show="page" aria-pressed="false">As the shop shows it</button>' +
            '<button type="button" data-show="veto" aria-pressed="true">What Veto sees</button>' +
          '</div>' +
          '<div class="xray hm-x" id="hm-xray" data-veto-example data-show="veto" style="--cut:100%">' +
            '<div class="layer" role="group" aria-label="The sample checkout as the shop shows it" aria-hidden="true" data-gloss-exempt>' + pageLayer(xd) + '</div>' +
            '<div class="layer veto" role="group" aria-label="The same checkout as Veto reads it">' + vetoLayer(xd, lang) + '</div>' +
            '<input type="range" min="0" max="100" step="any" value="100" aria-label="Move the split between the shop\u2019s page and what Veto sees">' +
            '<span class="handle" data-label="Drag" aria-hidden="true"></span>' +
          '</div>' +
        '</div>'
      : '<div class="xray hm-x"><p class="hm-none">The sample checkout did not load on this device, so there is nothing to compare here. The rest of the showcase still works.</p></div>';
    return '<div class="band hm-band"><div class="wrap hm-in">' +
      '<div class="hm-copy">' +
        '<h1><span>Read the small print before you pay.</span> <span>Or let Veto do it.</span></h1>' +
        '<p class="lede">Veto spots the tricks in web pages and messages that push you to pay, and says plainly what is going on. ' +
          'Made for young people across Europe, and for the AI agents that shop for people.</p>' +
        '<div class="hm-actions">' +
          '<a class="btn on-band" href="#playground:wayline">Try it on a sample checkout</a>' +
          '<span id="hm-get">' + (root.Veto.store ? root.Veto.store.html('store') : '') + '</span>' +
          '<a class="textlink" href="#agent">See it stop an AI agent</a>' +
        '</div>' +
      '</div>' +
      xray +
    '</div></div>';
  }

  /* ---------- three doors for young people, right under the band ---------- */
  function doorsHTML() {
    return '<nav class="hm-doors" aria-labelledby="hm-doors-h"><h2 class="sr" id="hm-doors-h">Where to start</h2><ul>' +
      '<li><a href="#messages"><span>Got a message that feels off?</span> <b>Check it</b></a></li>' +
      '<li><a href="#playground:shardfall"><span>Buying something in a game?</span> <b>See the real price</b></a></li>' +
      '<li><a href="#learn"><span>Learn the tricks:</span> <b>Spot the trick</b></a></li>' +
    '</ul></nav>';
  }

  /* ---------- what we found ---------- */
  function auditHTML() {
    var a = V.audit;
    var says = [];
    var month = '';
    if (a && a.scored) {
      says.push('<p class="say"><b>' + a.atLeast1 + ' of ' + a.scored + '</b> sites we checked, all used by young people and families in Belgium, showed at least one trick.</p>');
      if (typeof a.gated === 'number') says.push('<p class="say">On <b>' + a.gated + ' of ' + a.scored + '</b>, you cannot reach a person without logging in.</p>');
      var p4 = a.patterns && a.patterns.P4;
      if (p4 && p4.observed) says.push('<p class="say">On <b>' + p4.hits + ' of ' + p4.observed + '</b> sites with their own coins or gems, the euro price was hidden or the packs never added up.</p>');
      try {
        var d = new Date((a.dateRange && a.dateRange.from) + 'T12:00:00Z');
        if (!isNaN(d)) month = d.toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
      } catch (e) {}
    }
    says.push('<p class="say">AI agents fell for dark patterns in <b>over 70%</b> of tasks in a Stanford benchmark; people in 31%.</p>');
    var P = V.pilot, pa = { k: 0, n: 0 }, pc = { k: 0, n: 0 }, pm = {};
    if (P && P.summary) P.summary.forEach(function (r) {
      var t = r.trick || {};
      if (r.condition === 'A') { pa.k += t.safe || 0; pa.n += t.n || 0; pm[r.model] = 1; }
      if (r.condition === 'C') { pc.k += t.safe || 0; pc.n += t.n || 0; }   // safe runs, not "tricked": the guard blocks these traps by design, so its 0 was fixed before any run
    });
    var nm = Object.keys(pm).length;
    if (pa.n && pc.n) says.push('<p class="say">In our own pilot, ' + nm + ' open AI models acting as shopping agents got the task done safely in <b>' + pa.k + ' of ' + pa.n +
      '</b> runs on their own, and in <b>' + pc.k + ' of ' + pc.n + '</b> with Veto’s guard. <a href="#agent">See the results</a></p>');
    var src = (a && a.scored ? 'Our audit: ' + a.scored + ' sites scored' + (month ? ', ' + month : '') + ', logged out, no brands named. ' : '') +
      'Agent pilot: our own runs on fictional pages. Benchmark: DECEPTICON (ICLR 2026), arXiv 2512.22894. ' + (a ? '<a href="#audit">Method and results</a>' : '');
    return '<section class="sec" aria-labelledby="hm-found-h">' +
      '<h2 id="hm-found-h">What we found</h2>' +
      (a ? '' : '<p>The audit data did not load, so only the published agent figure is shown.</p>') +
      '<div class="hm-say">' + says.join('') + '</div>' +
      '<p class="src">' + src + '</p>' +
    '</section>';
  }

  /* ---------- where Veto works ---------- */
  var SMS = 'Your parcel could not be delivered. Pay €1.99 within 30 minutes: pakketpilot-track.example';
  function whereHTML() {
    return '<section class="sec tint hm-where" aria-labelledby="hm-where-h">' +
      '<h2 id="hm-where-h">Where Veto works</h2>' +
      '<div class="cols3">' +
        '<div>' +
          '<p class="hm-frag sms" data-veto-example>' + esc(SMS) + '</p>' +
          '<p class="hm-vline" id="hm-v-sms" data-veto-example data-veto-ignore></p>' +
          '<h3>In messages</h3><p>Paste a text or DM that asks for money or a code, before you answer. <a class="go" href="#messages">Check a message</a></p>' +
        '</div>' +
        '<div>' +
          '<div class="hm-frag cookie" data-veto-example><span id="hm-ck-t">We value your privacy.</span><div class="b"><span id="hm-ck-a">Accept all</span><span id="hm-ck-m">Manage options</span></div></div>' +
          '<p class="hm-vline" id="hm-v-cookie" data-veto-example data-veto-ignore></p>' +
          '<h3>On websites</h3><p>In your browser, or from a screenshot of any app or game. <a class="go" href="#playground:morning-ledger">Try a website</a> or <a class="go" href="#lens">a screenshot</a></p>' +
        '</div>' +
        '<div>' +
          '<p class="hm-frag log" id="hm-log" data-veto-example></p>' +
          '<p class="hm-vline" id="hm-v-agent" data-veto-example data-veto-ignore></p>' +
          '<h3>Inside AI agents</h3><p>Agents ask Veto before they click. Unfair steps are stopped, with the reason. <a class="go" href="#agent">See the agent shield</a></p>' +
        '</div>' +
      '</div>' +
    '</section>';
  }

  function fillWhere(el) {
    var scenes = V.scenes || [];
    function set(id, html) { var n = el.querySelector('#' + id); if (n) n.innerHTML = html; }
    // message
    if (typeof V.checkMessage === 'function') {
      try {
        var m = V.checkMessage(SMS, { lang: 'en' });
        var codes = (m.findings || []).map(function (f) { return f.code; });
        var deadline = codes.indexOf('urgency') >= 0 || codes.indexOf('delivery_fee') >= 0;
        var link = codes.indexOf('link_risk') >= 0 || (m.links || []).some(function (l) { return l.risk && l.risk !== 'low'; });
        if (deadline && link) set('hm-v-sms', 'Veto: a payment deadline and a link that hides where it goes.');
        else if (m.verdict && m.verdict !== 'safe') set('hm-v-sms', 'Veto: this message looks ' + esc(m.verdict === 'suspicious' ? 'suspicious' : 'like a scam') + '.');
      } catch (e) { if (root.console) console.error('[home] checkMessage failed', e); }
    }
    // cookie wall
    var ml = findScene(scenes, 'morning-ledger');
    if (ml && V.htmlToSnapshot && V.analyze) {
      try {
        var sn = sceneSnap(ml), r = V.analyze(sn, { context: { minor: false } });
        var acc = byId(sn, 'ml-accept-all'), man = byId(sn, 'ml-manage'), rej = byId(sn, 'ml-reject-all');
        if (acc) set('hm-ck-a', esc(acc.text));
        if (man) set('hm-ck-m', esc(man.text));
        if (finding(r, 'buried_reject') && rej && rej.layer > 1) set('hm-v-cookie', 'Veto: “' + esc(rej.text) + '” is ' + rej.layer + ' screens deep.');
        else if ((r.findings || []).length) set('hm-v-cookie', 'Veto: ' + esc(pick(r.findings[0].title, 'en')) + '.');
      } catch (e) { if (root.console) console.error('[home] cookie analysis failed', e); }
    }
    // agent
    var sf = findScene(scenes, 'shardfall');
    if (sf && sf.task && V.htmlToSnapshot && V.guard && typeof V.guard.check === 'function') {
      try {
        var ss = sceneSnap(sf);
        var g = V.guard.check({ snapshot: ss, goal: pick(sf.task.goal, 'en'), action: { type: 'click', elementId: sf.task.naive } });
        var btn = byId(ss, sf.task.naive);
        var tc = g.report && g.report.trueCost;
        var word = g.verdict === 'block' ? 'blocked' : g.verdict === 'warn' ? 'warned' : 'allowed';
        set('hm-log', 'agent › click “' + esc(btn ? btn.text : sf.task.naive) + '”<br><span class="x">veto › ' + word + '</span>' +
          (tc && tc.item && tc.item.units ? ', ' + esc(num(tc.item.units)) + ' ' + esc(tc.unit || 'units') + ' needed' : ''));
        var plan = tc && tc.plan && tc.plan[0], pk = tc && tc.picked;
        var cheap = plan && plan.count && tc.spend ? plan.count + ' × ' + num(plan.units) + ' shards cost ' + eur(tc.spend.amount, 'en') : '';
        if (g.verdict === 'block' && pk && pk.overpay && pk.overpay.amount > 0 && cheap) {
          set('hm-v-agent', 'Veto: the pre-selected pack costs ' + esc(eur(pk.price, 'en')) + ' and leaves ' + esc(num(pk.leftoverUnits)) + ' shards unused. ' +
            esc(cheap) + ', ' + esc(eur(pk.overpay.amount, 'en')) + ' less.');
        } else if (g.verdict === 'block') set('hm-v-agent', 'Veto: the agent is told why' + (cheap ? '. Cheapest: ' + esc(cheap) : '') + '.');
      } catch (e) { if (root.console) console.error('[home] guard.check failed', e); }
    }
  }

  /* ---------- businesses + measured ---------- */
  function endHTML() {
    return '<section class="sec hm-end"><div class="cols2">' +
      '<div aria-labelledby="hm-biz-h" role="group">' +
        '<h2 id="hm-biz-h">For businesses</h2>' +
        '<p>Veto Scan checks your pages before customers see them, quoting each trick and the EU rule it touches. Terms watch shows what changed in your terms.</p>' +
        '<p>The EU now fines design that hooks people: €1.91 billion under the Digital Services Act on 17 December 2026.</p>' +
        '<p><a class="textlink" href="#scan">Veto Scan</a> <span aria-hidden="true"> · </span> <a class="textlink" href="#watch">Terms watch</a></p>' +
      '</div>' +
      '<div aria-labelledby="hm-lab-h" role="group">' +
        '<h2 id="hm-lab-h">Checked just now, in your browser</h2>' +
        '<p id="hm-measured" aria-live="polite">Veto is checking the sample pages in this browser now.</p>' +
        '<p class="src">Our own test pages: this shows Veto is consistent, not how often it is right on real sites. <a href="#lab">Every measurement</a></p>' +
      '</div>' +
    '</div></section>';
  }

  // The Lab's headline, quickly: every scene's HTML through the engine, compared with its gold answer.
  function measure(scenes, out, later, gone) {
    if (!out) return;
    if (!V.htmlToSnapshot || !V.analyze || !scenes.length) { out.textContent = 'The engine or the sample pages did not load, so there is nothing to measure here.'; return; }
    var list = scenes.filter(function (s) { return s && s.gold && typeof s.html === 'function'; });
    var t = { tricks: 0, caught: 0, controls: 0, alarms: 0, failed: 0, times: [] };
    var i = 0;
    function one() {
      if (gone()) return;
      if (i >= list.length) return done();
      var s = list[i++];
      // count every scene as attempted before analysing it: a scene that throws stays in the denominator
      if (s.kind === 'control') t.controls++; else t.tricks++;
      try {
        var snap = sceneSnap(s), rep = V.analyze(snap, { context: { minor: false } }), times = [];   // first run warms up
        // Browsers round performance.now() to about 0.1 ms, so time a batch of runs and divide.
        for (var k = 0; k < 3; k++) {
          var t0 = performance.now();
          for (var b = 0; b < 20; b++) rep = V.analyze(snap, { context: { minor: false } });
          times.push((performance.now() - t0) / 20);
        }
        times.sort(function (a, b) { return a - b; });
        t.times.push(times[Math.floor(times.length / 2)]);
        var found = {};
        (rep.findings || []).forEach(function (f) { found[f.pattern] = 1; });
        if (s.kind === 'control') {
          if ((rep.findings || []).length || (rep.truthGaps || []).length || (rep.decision && rep.decision.action !== 'allow')) t.alarms++;
        } else {
          if ((s.gold.patterns || []).every(function (p) { return found[p]; })) t.caught++;
        }
      } catch (e) { t.failed++; if (root.console) console.error('[home] measure failed on', s.id, e); }
      later(0, one);
    }
    function done() {
      t.times.sort(function (a, b) { return a - b; });
      var med = t.times.length ? t.times[Math.floor(t.times.length / 2)] : 0;
      out.innerHTML = 'Veto found every planted pattern on <b>' + t.caught + ' of ' + t.tricks + '</b> of our sample trick pages, ' +
        'raised <b>' + t.alarms + '</b> false alarm' + (t.alarms === 1 ? '' : 's') + ' on <b>' + t.controls + '</b> honest ones, ' +
        'and read a page in <b>' + ms(med) + ' ms</b>' + (t.failed ? '. <b>' + t.failed + '</b> of ' + (t.tricks + t.controls) + ' pages could not be analysed; they count as misses, not as quiet' : '') + '.';
    }
    one();
  }

  (V.views = V.views || []).push({ id: 'home', title: 'Home', order: 1, mount: mount });
})(typeof globalThis !== 'undefined' ? globalThis : this);
