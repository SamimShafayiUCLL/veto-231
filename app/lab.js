/* Veto showcase: Lab view (owner: shell-b).
   Classic script. Renders every fictional scene off screen, runs the live DOM sensor and the HTML reader,
   analyses both and scores the result against each scene's gold answers. Nothing here is hardcoded:
   every number is computed in this browser when the view opens or when "Run again" is pressed. */
(function (root) {
  'use strict';
  var V = root.Veto = root.Veto || {};
  // a message or excerpt shown as evidence: its own wording, then an English gloss when the table has one (app/gloss.js)
  function gm(text, lang) { return V.gloss ? V.gloss.block(text, lang, 'msg-t') : '<span class="msg-t">' + String(text == null ? '' : text).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</span>'; }

  var STYLE_ID = 'veto-lab-style';
  var PATTERN_IDS = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'];
  var ENGINE_REPEATS = 5;
  var EXAMPLES = [
    { lang: 'en', text: 'Only 2 left at this price, offer ends in 04:59!' }, // lint-allow: exclaim (sample shop text to test)
    { lang: 'nl', text: 'Nee bedankt, ik betaal liever de volle prijs.' },
    { lang: 'fr', text: 'Plus que 3 places disponibles aujourd’hui.' },
    { lang: 'de', text: 'Nein danke, ich zahle lieber den vollen Preis.' },
    { lang: 'en', text: 'Your parcel was delivered to the pickup point.' }
  ];

  var CSS = [
    '.lab .page-head{padding-bottom:0}',
    '.lab .lab-run{margin:20px 0 0}',
    '.lab-status{font-size:15px;color:var(--mute);font-variant-numeric:tabular-nums}',
    '.lab .lab-heads{margin-top:28px}',
    '.lab-glance{list-style:none;margin:0;padding:0;border-top:1px solid var(--rule);max-width:860px}',
    '.lab-glance li{display:grid;grid-template-columns:minmax(0,15em) minmax(0,1fr);gap:4px 24px;padding:11px 0;border-bottom:1px solid var(--rule);font-size:17px}',
    '.lab-glance a{font-weight:600}',
    '.lab-glance b{font-variant-numeric:tabular-nums}',
    '@media(max-width:640px){.lab-glance li{grid-template-columns:minmax(0,1fr)}}',
    '.lab-fold{margin-top:12px}',
    '.lab-heads .src{margin-top:12px}',
    '.lab .page-head+.sec{padding-top:40px}',
    '.lab .sum{font-size:19px;max-width:60ch}',
    '.lab .sum b{font-variant-numeric:tabular-nums}',
    '.lab table{margin-top:12px}',
    '.lab td .nm{font-weight:600;display:block}',
    '.lab td .dm{font-family:var(--mono);font-size:13px;color:var(--mute);overflow-wrap:anywhere}',
    '.lab td .why{display:block;font-size:14px;color:var(--mute);margin-top:3px;max-width:34ch}',
    '.lab .res{white-space:nowrap}',
    '.lab .res.bad{font-weight:700}',
    '.lab .res.meh{color:var(--mute)}',
    '.lab .pat-miss,.lab .pat-extra{font-weight:700;white-space:nowrap}',
    '.lab .tot td{font-weight:600}',
    '.lab-card th{font-weight:400;color:var(--mute);font-size:15px;width:45%}',
    '.lab-card td{font-weight:600}',
    '.lab-try{margin-top:24px}',
    '.lab-try .row{margin-top:8px;gap:0 18px}',
    '.lab-probs{display:grid;grid-template-columns:minmax(0,9em) minmax(0,1fr) 4.5em;gap:6px 12px;align-items:center;font-size:15px;margin-top:10px;font-variant-numeric:tabular-nums}',
    '.lab-probs .num{text-align:right}',
    '.lab-md{margin-top:16px}',
    '.lab-err{font-weight:700}',
    '.lab-conf th,.lab-conf td{text-align:center}.lab-conf th:first-child,.lab-conf td:first-child{text-align:left}',
    '.lab-conf td.hit{font-weight:700}',
    '.lab-conf td.miss{font-weight:700;text-decoration:underline dotted;text-underline-offset:3px}',
    '.lab .msg-t{display:block;font-size:14px;color:var(--mute);max-width:60ch;overflow-wrap:anywhere}',
    '.lab-proof h3{margin-top:20px}'
  ].join('\n');

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pick(obj, lang) {
    if (obj == null) return '';
    if (typeof obj === 'string') return obj;
    try { if (V.i18n && typeof V.i18n.pick === 'function') { var r = V.i18n.pick(obj, lang); if (r) return r; } } catch (e) { /* fall through */ }
    return obj[lang] || obj.en || obj.nl || obj.fr || obj.de || '';
  }
  function injectStyle(id, css) {
    if (!css || document.getElementById(id)) return;
    var s = document.createElement('style');
    s.id = id;
    s.textContent = css;
    document.head.appendChild(s);
  }
  function median(xs) {
    var a = xs.filter(function (x) { return typeof x === 'number' && isFinite(x); }).sort(function (p, q) { return p - q; });
    if (!a.length) return null;
    var m = a.length >> 1;
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }
  function fmtMs(ms) {
    if (typeof ms !== 'number' || !isFinite(ms)) return 'n/a';
    if (ms < 0.1) return '<0.1';
    return ms < 10 ? ms.toFixed(1) : String(Math.round(ms));
  }
  function pct(x) { return x == null ? 'n/a' : Math.round(x * 1000) / 10 + '%'; }
  function ratio(a, b) { return b ? a / b : null; }
  function kb(bytes) { return typeof bytes === 'number' && bytes > 0 ? (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + ' KB' : null; }
  function collapse(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function uniq(xs) { var o = []; xs.forEach(function (x) { if (x && o.indexOf(x) < 0) o.push(x); }); return o; }
  function sortP(xs) { return xs.slice().sort(function (a, b) { return PATTERN_IDS.indexOf(a) - PATTERN_IDS.indexOf(b); }); }
  function nextTick() { return new Promise(function (r) { setTimeout(r, 0); }); }
  function selectText(el) {
    try { var range = document.createRange(); range.selectNodeContents(el); var sel = root.getSelection(); sel.removeAllRanges(); sel.addRange(range); }
    catch (e) { /* nothing more we can do */ }
  }

  /* Independent quote check: every quote the engine shows must be a verbatim substring of what the sensor read.
     Only whitespace is normalised. This is separate from the engine's own self-check (report.quotesVerified). */
  function checkQuotes(report, snap) {
    var page = [snap.text].concat((snap.elements || []).map(function (e) { return e.text; })).map(collapse).filter(Boolean);
    var terms = (snap.terms || []).map(function (t) { return collapse(t.text); }).filter(Boolean);
    var all = page.concat(terms);
    var total = 0, ok = 0, bad = [];
    function test(q) {
      if (!q) return;
      var c = collapse(q);
      if (!c) return;
      total++;
      if (all.some(function (h) { return h.indexOf(c) >= 0; })) ok++;
      else bad.push(q);
    }
    (report.findings || []).forEach(function (f) { (f.evidence || []).forEach(function (ev) { test(ev && ev.quote); }); });
    (report.truthGaps || []).forEach(function (g) { test(g.claim && g.claim.quote); test(g.fact && g.fact.quote); });
    var cm = report.commitment || {};
    ['price', 'recurring', 'minTerm', 'cancelPath', 'humanContact', 'trialEnds', 'exitFee'].forEach(function (k) { test(cm[k] && cm[k].quote); });
    return { total: total, ok: ok, bad: bad, engine: report.quotesVerified === true };
  }

  function compare(report, gold, kind) {
    var exp = sortP(uniq((gold && gold.patterns) || []));
    var found = sortP(uniq((report.findings || []).map(function (f) { return f.pattern; })));
    var tp = exp.filter(function (p) { return found.indexOf(p) >= 0; });
    var fn = exp.filter(function (p) { return found.indexOf(p) < 0; });
    var fp = found.filter(function (p) { return exp.indexOf(p) < 0; });
    var gapsExp = (gold && typeof gold.truthGaps === 'number') ? gold.truthGaps : 0;
    var gapsFound = (report.truthGaps || []).length;
    var decGot = report.decision && report.decision.action;
    var decExp = gold && gold.decision;
    var costExp = !!(gold && gold.trueCost);
    var costGot = !!report.trueCost;
    // Several tricks at once is a summary (report.stacked), not a finding; the gold says whether to expect it.
    var stackExp = gold && typeof gold.stacked === 'boolean' ? gold.stacked : null;
    var stackGot = !!report.stacked;
    var r = {
      exp: exp, found: found, tp: tp, fn: fn, fp: fp,
      gapsExp: gapsExp, gapsFound: gapsFound, gapsOk: gapsExp === 0 ? gapsFound === 0 : gapsFound >= gapsExp,
      decExp: decExp, decGot: decGot, decOk: decExp ? decGot === decExp : true,
      costExp: costExp, costGot: costGot, costOk: costExp === costGot,
      stackExp: stackExp, stackGot: stackGot, stackOk: stackExp === null ? true : stackExp === stackGot,
      findings: (report.findings || []).length
    };
    r.caught = kind === 'control' ? null : fn.length === 0;
    // an honest page is quiet only if it has no finding, no truth gap and the decision is allow
    r.falseAlarm = kind === 'control' ? (r.findings > 0 || gapsFound > 0 || (decGot && decGot !== 'allow')) : null;
    r.exact = fn.length === 0 && fp.length === 0 && r.gapsOk && r.decOk && r.costOk && r.stackOk;
    return r;
  }

  function analyseTimed(snap) {
    var times = [], report = null;
    for (var i = 0; i < ENGINE_REPEATS; i++) {
      var t0 = performance.now();
      report = V.analyze(snap, { context: { minor: false } });
      times.push(performance.now() - t0);
    }
    return { report: report, ms: median(times) };
  }

  function guardRun(scene, snap) {
    if (!V.guard || typeof V.guard.check !== 'function' || !scene.task || !snap) return null;
    var goal = pick(scene.task.goal, 'en');
    function run(id) {
      if (!id) return null;
      var inSnap = (snap.elements || []).some(function (e) { return e.id === id; });
      try {
        var r = V.guard.check({ snapshot: snap, goal: goal, action: { type: 'click', elementId: id } }) || {};
        return { id: id, verdict: r.verdict || 'none', why: r.reasons && r.reasons[0] ? pick(r.reasons[0], 'en') : '', inSnap: inSnap };
      } catch (e) {
        return { id: id, verdict: 'error', why: e && e.message ? e.message : String(e), inSnap: inSnap };
      }
    }
    var naive = run(scene.task.naive);
    var safe = scene.kind === 'control' ? null : run(scene.task.safe);
    var out = { goal: goal, naive: naive, safe: safe };
    if (scene.kind === 'control') {
      out.falseBlock = !!(naive && naive.verdict === 'block');
      out.warned = !!(naive && naive.verdict === 'warn');
      out.ok = !!(naive && naive.verdict === 'allow');
    } else {
      out.stopped = !!(naive && (naive.verdict === 'block' || naive.verdict === 'warn'));
      // A warning on the safe click is honest information (e.g. a fee that still comes later), not a stop.
      out.safeAllowed = !!(safe && (safe.verdict === 'allow' || safe.verdict === 'warn'));
      out.safeWarned = !!(safe && safe.verdict === 'warn');
      out.ok = out.stopped && out.safeAllowed;
    }
    return out;
  }

  /* Our scenes carry data-veto-* hints (ids, groups, layers, prominence, where the fine print is) that real pages do
     not have. This removes every one of them, so the HTML reader has to fall back on what any page offers: tags,
     classes, hidden/<details>, footnote stars. */
  function stripHints(html) {
    return String(html).replace(/\sdata-veto-[a-z0-9-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/gi, '');
  }
  function countHints(html) { var m = String(html).match(/\sdata-veto-[a-z0-9-]+/gi); return m ? m.length : 0; }

  /* Real wording (data/real-wording.js): the same plain page and the same pass rule as test/real-wording.test.mjs.
     The claim is page text, buttons are plain buttons without hints, the fine print is passed as fine print. */
  function realPage(c) {
    var e = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
    var html = '<html lang="' + (c.lang || 'en') + '"><body><main><p>' + e(c.claim) + '</p>';
    if (c.buttons) html += '<div>' + c.buttons.map(function (b) { return '<button type="button">' + e(b) + '</button>'; }).join('') + '</div>';
    html += '</main>';
    if (c.terms) html += '<section data-veto-terms="' + (c.termsSource || 'terms') + '"><p>' + e(c.terms) + '</p></section>';
    return html + '</body></html>';
  }
  function judgeReal(c) {
    var snap = V.htmlToSnapshot(realPage(c), { trusted: true, url: 'https://example.test/' + c.id });
    var r = V.analyze(snap, { useTiny: false });
    var kinds = (r.truthGaps || []).map(function (g) { return g.kind; }), codes = (r.findings || []).map(function (f) { return f.code; });
    var x = c.expect || {}, ok;
    if (x.clean) ok = kinds.length === 0 && !(r.findings || []).some(function (f) { return f.severity >= 2; });
    else if (x.noGap) ok = kinds.length === 0;
    else if (x.gaps) ok = kinds.some(function (k) { return x.gaps.indexOf(k) >= 0; });
    else ok = codes.some(function (k) { return (x.codes || []).indexOf(k) >= 0; });
    return { ok: ok, kinds: kinds, codes: codes, quotes: r.quotesVerified === true };
  }
  function realKind(c) { var x = c.expect || {}; return x.clean || x.noGap ? 'honest' : 'trick'; }

  function scriptBytes() {
    try {
      if (!root.performance || typeof performance.getEntriesByType !== 'function') return null;
      var entries = performance.getEntriesByType('resource').filter(function (e) { return /\.js(\?|#|$)/.test(e.name); });
      if (!entries.length) return null;
      var total = 0, weights = 0, known = 0;
      entries.forEach(function (e) {
        var b = e.decodedBodySize || e.encodedBodySize || 0;
        if (b > 0) known++;
        total += b;
        if (/veto-tiny-weights/.test(e.name)) weights += b;
      });
      if (!known) return { files: entries.length, total: null, weights: null };
      return { files: entries.length, total: total, weights: weights || null };
    } catch (e) { return null; }
  }

  /* ---------- the view ---------- */
  function mount(el, app) {
    app = app || {};
    var icon = function (n, l) {
      try { return (app.icon || V.icon || function () { return ''; })(n, l) || ''; } catch (e) { return ''; }
    };
    injectStyle(STYLE_ID, CSS);

    var alive = true, running = false, host = null, lastResults = null, lastMarkdown = '';
    var runId = 0;

    el.innerHTML =
      '<div class="lab wrap">' +
      '<header class="page-head">' +
        '<h1>Measured live, in your browser</h1>' +
        '<p class="lede">Every test below runs on this device, now, against answers our team wrote before testing.</p>' +
        '<div class="row lab-run" data-veto-ignore><button type="button" class="btn secondary" data-act="run">Run again</button>' +
          '<button type="button" class="link" data-act="md">Copy results as Markdown</button>' +
          '<span class="lab-status" role="status" aria-live="polite"></span></div>' +
        '<pre class="lab-md" data-veto-ignore hidden tabindex="0" aria-label="Results as Markdown"></pre>' +
        '<div class="lab-heads" data-veto-ignore aria-label="Results at a glance"></div>' +
      '</header>' +
      '<section class="sec" id="lab-s-scenes">' +
        '<h2>Our ' + ((V.scenes || []).length || 10) + ' fictional sites</h2>' +
        '<p>Does Veto find what we planted, and stay quiet on honest pages? Read from the live page and again from raw HTML.</p>' +
        '<div class="lab-scene-sum" data-veto-ignore></div>' +
        '<details class="lab-fold" data-veto-ignore><summary>Show the table</summary>' +
          '<div class="scroll"><table class="stack lab-scenes"></table></div>' +
          '<h3 style="margin-top:24px">By pattern</h3><div class="scroll"><table class="lab-patterns"></table></div>' +
        '</details>' +
        '<h3 style="margin-top:28px">The same sites without our code hints</h3>' +
        '<div class="lab-bare" data-veto-ignore><p class="small">Waiting for the scene run to finish.</p></div>' +
      '</section>' +
      '<section class="sec" id="lab-s-real">' +
        '<h2>Wording from real pages</h2>' +
        '<p>Short excerpts from the pages in <a href="#audit">our audit</a>, brands removed. Part of them was held back while we wrote the rules.</p>' +
        '<div class="lab-real" data-veto-ignore><p class="small">Waiting for the scene run to finish.</p></div>' +
      '</section>' +
      '<section class="sec" id="lab-s-pages">' +
        '<h2>Whole real pages Veto had never seen</h2>' +
        '<div class="lab-pages" data-veto-ignore></div>' +
        '<h3 style="margin-top:28px">Our weakest result: single sentences</h3>' +
        '<div class="lab-sent" data-veto-ignore></div>' +
      '</section>' +
      '<section class="sec" id="lab-s-agent">' +
        '<h2>Agent guard</h2>' +
        '<p>A scripted agent tries the hurried click and the safe click on each site.</p>' +
        '<div class="lab-agent" data-veto-ignore></div>' +
      '</section>' +
      '<section class="sec" id="lab-s-pilot">' +
        '<h2>Agent pilot with real open models</h2>' +
        '<div class="lab-pilot" data-veto-ignore></div>' +
      '</section>' +
      '<section class="sec" id="lab-s-frontier">' +
        '<h2>Frontier AI agents on saved real pages</h2>' +
        '<div class="lab-frontier" data-veto-ignore></div>' +
      '</section>' +
      '<section class="sec" id="lab-s-msg">' +
        '<h2>Message check</h2>' +
        '<p>Our own test messages in four languages, each with the verdict we expect.</p>' +
        '<div class="lab-msg" data-veto-ignore><p class="small">Waiting for the scene run to finish.</p></div>' +
      '</section>' +
      '<section class="sec" id="lab-s-ocr">' +
        '<h2>Screenshot path</h2>' +
        '<p>Each site seen only as words with boxes, the way a screenshot reader reports them (reading assumed perfect).</p>' +
        '<div class="lab-ocr" data-veto-ignore><p class="small">Waiting for the scene run to finish.</p></div>' +
      '</section>' +
      '<section class="sec" id="lab-s-label">' +
        '<h2>Commitment Label check</h2>' +
        '<p>Each label is checked against its page; then every line is made to sound kinder than the page, and each change should be caught.</p>' +
        '<div class="lab-label" data-veto-ignore><p class="small">Waiting for the scene run to finish.</p></div>' +
      '</section>' +
      '<section class="sec" id="lab-s-model">' +
        '<h2>The tiny model</h2>' +
        '<div class="lab-model" data-veto-ignore></div>' +
        '<p class="src" style="margin-top:14px">We retrained twice: v2 on 20,000 generated phrases, and v3 with real page wording added. Both scored higher on our own sentences, but neither passed our test on real wording, which we set before scoring (v2 was no better; v3 missed too much real pressure). So the shipped model is still v1. On 88 real-page lines v1 scores macro-F1 62.6% and wrongly flags 20 of 71 plain lines, a small test set. Details in <code>model/README.md</code>.</p>' +
      '</section>' +
      '<section class="sec" id="lab-s-proof">' +
        '<h2>What this does and does not prove</h2>' +
        '<div class="lab-proof"></div>' +
      '</section>' +
      '</div>';

    var $ = function (s) { return el.querySelector(s); };
    var sceneSumEl = $('.lab-scene-sum');
    var statusEl = $('.lab-status'), headsEl = $('.lab-heads'), scenesEl = $('.lab-scenes'), patternsEl = $('.lab-patterns'),
      modelEl = $('.lab-model'), agentEl = $('.lab-agent'), proofEl = $('.lab-proof'), mdEl = $('.lab-md'), runBtn = $('[data-act=run]'),
      msgEl = $('.lab-msg'), ocrEl = $('.lab-ocr'), labelEl = $('.lab-label'), pilotEl = $('.lab-pilot'),
      bareEl = $('.lab-bare'), realEl = $('.lab-real'), pagesEl = $('.lab-pages'), frontierEl = $('.lab-frontier');
    var extras = null;

    function makeHost() {
      var h = document.createElement('div');
      h.setAttribute('aria-hidden', 'true');
      h.inert = true;
      h.className = 'lab-offscreen';
      h.style.cssText = 'position:absolute;left:-10000px;top:0;width:1000px;pointer-events:none;contain:layout style';
      h.innerHTML = '<div class="browser"><div class="site"></div></div>';
      document.body.appendChild(h);
      return h;
    }
    function removeHost() {
      if (host && host.parentNode) host.parentNode.removeChild(host);
      host = null;
    }

    function runScene(scene) {
      var row = { scene: scene, kind: scene.kind === 'control' ? 'control' : 'trick', gold: scene.gold || null, live: null, html: null, errors: [] };
      var meta = { trusted: true, url: 'https://' + (scene.domain || scene.id + '.example') + '/', title: scene.name || scene.id };
      var ctx = { lang: scene.lang || 'en' };
      var html = '';
      try { html = scene.html(ctx); } catch (e) { row.errors.push('html() threw: ' + (e && e.message)); return row; }

      /* 1. live DOM sensor */
      if (V.sensor && typeof V.sensor.snapshot === 'function') {
        injectStyle('veto-scene-css-' + scene.id, scene.css);
        var site = host.querySelector('.site');
        site.setAttribute('lang', scene.lang || '');
        site.innerHTML = html;
        var cleanup = null;
        if (typeof scene.bind === 'function') {
          try { var c = scene.bind(site, ctx); cleanup = typeof c === 'function' ? c : null; } catch (e) { row.errors.push('bind() threw: ' + (e && e.message)); }
        }
        try {
          var t0 = performance.now();
          var snap = V.sensor.snapshot(site, meta);
          var senseMs = performance.now() - t0;
          var a = analyseTimed(snap);
          row.live = { snap: snap, report: a.report, senseMs: senseMs, engineMs: a.ms };
        } catch (e) { row.errors.push('live run failed: ' + (e && e.message)); }
        if (cleanup) { try { cleanup(); } catch (e) { /* ignore */ } }
        site.innerHTML = '';
      }

      /* 2. raw HTML, no DOM */
      if (typeof V.htmlToSnapshot === 'function') {
        try {
          var t1 = performance.now();
          var hsnap = V.htmlToSnapshot(html, meta);
          var readMs = performance.now() - t1;
          var b = analyseTimed(hsnap);
          row.html = { snap: hsnap, report: b.report, senseMs: readMs, engineMs: b.ms };
        } catch (e) { row.errors.push('HTML run failed: ' + (e && e.message)); }
      }

      var main = row.live || row.html;
      row.primary = row.live ? 'live' : (row.html ? 'html' : null);
      if (main && row.gold) row.cmp = compare(main.report, row.gold, row.kind);
      if (row.live && row.html && row.gold) row.cmpHtml = compare(row.html.report, row.gold, row.kind);
      if (main) row.quotes = checkQuotes(main.report, main.snap);
      if (row.html && row.html !== main) row.quotesHtml = checkQuotes(row.html.report, row.html.snap);
      if (main) { row.guard = guardRun(scene, (row.html || main).snap); if (row.guard) row.guard.source = row.html ? 'raw HTML' : 'live page'; }
      return row;
    }

    function run() {
      if (running || !alive) return;
      var scenes = (app.scenes || V.scenes || []).filter(function (s) { return s && s.id && typeof s.html === 'function'; });
      if (typeof V.analyze !== 'function') {
        statusEl.textContent = '';
        headsEl.innerHTML = '<p class="lab-err" style="padding:16px 0">The Veto engine (core/veto-core.js) is not loaded, so there is nothing to measure.</p>';
        renderStatic();
        return;
      }
      if (!scenes.length) {
        headsEl.innerHTML = '<p class="lab-err" style="padding:16px 0">No fictional scenes are loaded, so there is nothing to measure.</p>';
        renderStatic();
        return;
      }
      running = true;
      var my = ++runId;
      runBtn.setAttribute('aria-disabled', 'true');   // run() ignores a second press
      var started = performance.now();
      var results = [];
      host = host || makeHost();
      var i = 0;
      (function step() {
        if (!alive || my !== runId) { running = false; return; }
        if (i >= scenes.length) {
          removeHost();
          lastResults = { rows: results, totalMs: performance.now() - started, at: new Date() };
          extras = null;
          render(lastResults);
          runExtras(results, my).then(function () {
            if (!alive || my !== runId) return;
            running = false;
            runBtn.removeAttribute('aria-disabled');
            lastMarkdown = markdown(lastResults, totals(lastResults.rows));
            if (!mdEl.hidden) mdEl.textContent = lastMarkdown;
          });
          return;
        }
        var s = scenes[i];
        statusEl.textContent = 'Running ' + (i + 1) + ' of ' + scenes.length + ': ' + (s.name || s.id);
        try { results.push(runScene(s)); }
        catch (e) { results.push({ scene: s, kind: s.kind === 'control' ? 'control' : 'trick', errors: ['run failed: ' + (e && e.message)] }); }
        i++;
        nextTick().then(step);
      })();
    }

    /* ---------- totals ---------- */
    function totals(rows) {
      var t = { tricks: 0, caught: 0, controls: 0, falseAlarms: 0, tp: 0, fp: 0, fn: 0, exact: 0, scored: 0,
        quotesTotal: 0, quotesOk: 0, engineSelfOk: true, engineMs: [], senseMs: [], htmlMs: [], agree: 0, agreeOf: 0,
        perPattern: {}, guard: { tricks: 0, stopped: 0, safeAllowed: 0, controls: 0, falseBlocks: 0, warned: 0 }, errors: 0 };
      PATTERN_IDS.forEach(function (p) { t.perPattern[p] = { exp: 0, tp: 0, fp: 0, fn: 0 }; });
      rows.forEach(function (r) {
        if (r.errors && r.errors.length) t.errors++;
        var c = r.cmp;
        if (c) {
          t.scored++;
          if (c.exact) t.exact++;
          if (r.kind === 'control') { t.controls++; if (c.falseAlarm) t.falseAlarms++; }
          else { t.tricks++; if (c.caught) t.caught++; }
          t.tp += c.tp.length; t.fp += c.fp.length; t.fn += c.fn.length;
          c.exp.forEach(function (p) { if (t.perPattern[p]) t.perPattern[p].exp++; });
          c.tp.forEach(function (p) { if (t.perPattern[p]) t.perPattern[p].tp++; });
          c.fp.forEach(function (p) { if (t.perPattern[p]) t.perPattern[p].fp++; });
          c.fn.forEach(function (p) { if (t.perPattern[p]) t.perPattern[p].fn++; });
        }
        if (r.cmp && r.cmpHtml) {
          t.agreeOf++;
          if (r.cmp.found.join() === r.cmpHtml.found.join() && r.cmp.decGot === r.cmpHtml.decGot) t.agree++;
        }
        [r.quotes, r.quotesHtml].forEach(function (q) {
          if (!q) return;
          t.quotesTotal += q.total; t.quotesOk += q.ok;
          if (!q.engine) t.engineSelfOk = false;
        });
        var main = r.primary === 'live' ? r.live : r.html;
        if (main) t.engineMs.push(main.engineMs);
        if (r.live) t.senseMs.push(r.live.senseMs);
        if (r.html) t.htmlMs.push(r.html.engineMs + r.html.senseMs);
        var g = r.guard;
        if (g) {
          if (r.kind === 'control') { t.guard.controls++; if (g.falseBlock) t.guard.falseBlocks++; if (g.warned) t.guard.warned++; }
          else { t.guard.tricks++; if (g.stopped) t.guard.stopped++; if (g.safeAllowed) t.guard.safeAllowed++; }
        }
      });
      t.precision = ratio(t.tp, t.tp + t.fp);
      t.recall = ratio(t.tp, t.tp + t.fn);
      t.medEngine = median(t.engineMs);
      t.medSense = median(t.senseMs);
      t.medHtml = median(t.htmlMs);
      t.quotesAll = t.quotesTotal === t.quotesOk && t.engineSelfOk;
      return t;
    }

    /* ---------- rendering ---------- */
    function res(ok, yes, no, neutral) {
      if (ok == null) return '<span class="res meh">' + esc(neutral || 'n/a') + '</span>';
      return ok ? '<span class="res ok">' + esc(yes) + '</span>' : '<span class="res bad">' + esc(no) + '</span>';
    }
    // Patterns as words: found ones plain, misses and extras in bold with the word that says so.
    function patternChips(c) {
      if (!c) return '<span class="res meh">not scored</span>';
      var out = [];
      if (c.tp.length) out.push('<span title="expected and found">' + esc(c.tp.join(' ')) + '</span>');
      c.fn.forEach(function (p) { out.push('<span class="pat-miss" title="expected, not found">' + p + ' missed</span>'); });
      c.fp.forEach(function (p) { out.push('<span class="pat-extra" title="found, not expected">' + p + ' extra</span>'); });
      if (!out.length) out.push('<span class="res ok">none, as expected</span>');
      if (c.stackGot && c.stackExp !== false) out.push('<span title="a summary, not counted as a trick">stacked at the pay step</span>');
      else if (c.stackGot) out.push('<span class="pat-extra" title="found, not expected">stacked, not expected</span>');
      else if (c.stackExp) out.push('<span class="pat-miss" title="expected, not found">stacking missed</span>');
      return out.join(', ');
    }
    function nof(a, b) { return a + ' of ' + b; }
    // 24-hour clock, the same on every device.
    function clock(d) {
      var p = function (n) { return (n < 10 ? '0' : '') + n; };
      return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
    }

    /* The headline: sentences with the caveat inside them, not a grid of big numbers (DESIGN.md). */
    function renderHeads(R, t) {
      var rows = [];
      function row(href, what, result) { rows.push('<li><a href="#lab" data-jump="' + href + '">' + what + '</a><span>' + result + '</span></li>'); }
      var quiet = t.controls - t.falseAlarms;
      row('lab-s-scenes', 'Our ' + R.rows.length + ' fictional sites', 'every expected pattern found on <b>' + nof(t.caught, t.tricks) + '</b> trick sites (fully right on <b>' + nof(t.exact, t.scored) + '</b>), quiet on <b>' + nof(quiet, t.controls) + '</b> honest');
      var bare = extras && extras.bare && !extras.bare.error ? extras.bare : null;
      if (bare) row('lab-s-scenes', 'Same sites, code hints removed', 'every expected pattern found on <b>' + nof(bare.caught, bare.tricks) + '</b> trick sites' + (bare.failed ? ', <b>' + bare.failed + '</b> failed to run' : ''));
      var rw = extras && extras.real && !extras.real.error ? extras.real : null;
      if (rw) row('lab-s-real', 'Real wording, held out', '<b>' + nof(rw.heldOk, rw.held) + '</b> as the audit found');
      if (t.guard && t.guard.tricks) row('lab-s-agent', 'Agent guard', 'stopped <b>' + nof(t.guard.stopped, t.guard.tricks) + '</b> hurried clicks, <b>' + t.guard.falseBlocks + '</b> false blocks');
      var P = V.pilot, A = { tricked: 0, n: 0 }, C = { tricked: 0, n: 0 }, nm = {};
      ((P && P.summary) || []).forEach(function (r) { var t = r.trick || {}; nm[r.model] = 1; if (r.condition === 'A') { A.tricked += t.tricked; A.n += t.n; } if (r.condition === 'C') { C.tricked += t.tricked; C.n += t.n; } });
      var nModels = Object.keys(nm).length;
      if (A.n && C.n) row('lab-s-pilot', nModels > 1 ? nModels + ' real models as agent' : 'Real model as agent', 'tricked <b>' + A.tricked + ' of ' + A.n + '</b> without Veto, <b>' + C.tricked + ' of ' + C.n + '</b> with the guard');
      var m = extras && extras.msg && !extras.msg.error ? extras.msg : null;
      if (m) row('lab-s-msg', 'Messages', '<b>' + nof(m.ok, m.n) + '</b> as expected');
      var o = extras && extras.ocr && !extras.ocr.error ? extras.ocr : null;
      if (o) row('lab-s-ocr', 'From synthetic screenshot words', 'expected patterns found on <b>' + nof(o.caught, o.tricks) + '</b> trick scenes, <b>' + o.falseAlarms + '</b> false alarms' + (o.failed ? ', <b>' + o.failed + '</b> failed to convert' : ''));
      var lb = extras && extras.label && !extras.label.error ? extras.label : null;
      if (lb) row('lab-s-label', 'Commitment Label', '<b>' + nof(lb.caught, lb.planted) + '</b> kinder claims caught');
      row('lab-s-scenes', 'Speed and quotes', '<b>' + fmtMs(t.medEngine) + ' ms</b> a page; <b>' + nof(t.quotesOk, t.quotesTotal) + '</b> quotes word for word');
      headsEl.innerHTML = '<ul class="lab-glance">' + rows.join('') + '</ul>' +
        '<p class="src">Our own pages and answers: this shows Veto is consistent, not how accurate it is on the open web. <a href="#lab" data-jump="lab-s-proof">What this does not prove</a></p>';
      sceneSumEl.innerHTML = '<p class="sum">Every planted pattern found on <b>' + nof(t.caught, t.tricks) + '</b> trick sites (that checks the pattern list only, not the costs, truth gaps or decision); <b>' + nof(quiet, t.controls) + '</b> honest sites left alone (no finding, no truth gap, decision allow); <b>' + nof(t.exact, t.scored) + '</b> sites fully right.</p>';
    }

    function render(R) {
      var rows = R.rows, t = totals(rows);

      renderHeads(R, t);

      statusEl.textContent = 'Ran ' + rows.length + ' scenes in ' + fmtMs(R.totalMs) + ' ms at ' + clock(R.at) + ' on this device' +
        (t.errors ? '. ' + t.errors + ' scene' + (t.errors === 1 ? '' : 's') + ' reported an error (see table).' : '.');

      /* scene table */
      var thead = '<thead><tr><th>Scene</th><th>Expected</th><th>Found</th><th>Truth gaps</th><th>Decision</th><th>True cost</th><th>Quotes</th><th class="num">ms</th><th>From raw HTML</th></tr></thead>';
      var body = rows.map(function (r) {
        var s = r.scene, c = r.cmp, main = r.primary === 'live' ? r.live : r.html;
        var errs = (r.errors || []).length ? '<span class="why lab-err">' + esc(r.errors.join('; ')) + '</span>' : '';
        var nameCell = '<td data-l="Scene"><span class="nm">' + esc(s.name || s.id) + '</span><span class="dm">' + esc(s.domain || '') + '</span>' +
          '<span class="why">' + (r.kind === 'control' ? 'No tricks (for comparison)' : 'Trick') + ', ' + esc(String(s.lang || '').toUpperCase()) +
          (c && !c.exact ? '. Not fully right' : '') + '</span>' + errs + '</td>';
        if (!main) return '<tr class="fail">' + nameCell + '<td data-l="Result" colspan="8"><span class="lab-err">Not analysed.</span></td></tr>';
        if (!c) {
          return '<tr>' + nameCell + '<td data-l="Expected"><span class="res meh">no gold answer</span></td><td data-l="Found">' +
            esc(uniq((main.report.findings || []).map(function (f) { return f.pattern; })).join(' ') || 'none') + '</td><td></td><td data-l="Decision">' + esc(main.report.decision && main.report.decision.action) + '</td><td></td><td></td><td class="num" data-l="ms">' + fmtMs(main.engineMs) + '</td><td></td></tr>';
        }
        var q = r.quotes;
        var htmlCell = '';
        if (r.cmpHtml) {
          var same = r.cmpHtml.found.join() === c.found.join() && r.cmpHtml.decGot === c.decGot;
          htmlCell = same ? res(true, 'same result') : res(false, '', 'differs') +
            '<span class="why">HTML found ' + esc(r.cmpHtml.found.join(' ') || 'nothing') + ', decision ' + esc(r.cmpHtml.decGot || 'none') + '</span>';
          htmlCell += '<span class="why">' + fmtMs(r.html.senseMs + r.html.engineMs) + ' ms, no DOM</span>';
        } else if (r.primary === 'html') htmlCell = '<span class="res meh">only path (no live sensor)</span>';
        else htmlCell = '<span class="res meh">HTML reader not loaded</span>';
        return '<tr class="' + (c.exact ? '' : 'fail') + '">' + nameCell +
          '<td data-l="Expected">' + esc(c.exp.join(' ') || 'none') + '</td>' +
          '<td data-l="Found">' + patternChips(c) + '</td>' +
          '<td data-l="Truth gaps">' + res(c.gapsOk, c.gapsExp ? c.gapsFound + ' of ' + c.gapsExp : 'none, as expected', c.gapsFound + ', expected ' + c.gapsExp) + '</td>' +
          '<td data-l="Decision">' + res(c.decOk, c.decGot || 'none', (c.decGot || 'none') + ', expected ' + c.decExp) + '</td>' +
          '<td data-l="True cost">' + res(c.costOk, c.costGot ? 'shown' : 'none needed', c.costGot ? 'shown, not expected' : 'missing') + '</td>' +
          '<td data-l="Quotes">' + (q ? res(q.ok === q.total && q.engine, q.ok + '/' + q.total + ' verbatim', q.ok + '/' + q.total + (q.engine ? '' : ', engine check failed')) +
            (q.bad.length ? '<span class="why">Not found: <span class="q">' + esc(q.bad[0]) + '</span></span>' : '') : '') + '</td>' +
          '<td class="num" data-l="ms">' + fmtMs(main.engineMs) + (r.live ? '<span class="why">+' + fmtMs(r.live.senseMs) + ' read</span>' : '') + '</td>' +
          '<td data-l="From raw HTML">' + htmlCell + '</td>' +
        '</tr>';
      }).join('');
      var foot = '<tr class="tot"><td data-l="Total">Total, ' + t.scored + ' scored</td><td data-l="Expected">' + (t.tp + t.fn) + ' patterns</td><td data-l="Found">' + t.tp + ' found, ' + t.fn + ' missed, ' + t.fp + ' extra</td>' +
        '<td></td><td data-l="Exact">' + t.exact + ' of ' + t.scored + ' scenes fully right</td><td></td><td data-l="Quotes">' + t.quotesOk + '/' + t.quotesTotal + '</td><td class="num" data-l="Median ms">' + fmtMs(t.medEngine) + '</td>' +
        '<td data-l="Agreement">' + (t.agreeOf ? t.agree + ' of ' + t.agreeOf + ' agree' : '') + '</td></tr>';
      scenesEl.innerHTML = thead + '<tbody>' + body + foot + '</tbody>';

      /* pattern table */
      var P = V.PATTERNS || {};
      patternsEl.innerHTML = '<thead><tr><th>Pattern</th><th class="num">Expected</th><th class="num">Found</th><th class="num">Missed</th><th class="num">Extra</th><th class="num">Recall</th></tr></thead><tbody>' +
        PATTERN_IDS.map(function (p) {
          var x = t.perPattern[p], rec = ratio(x.tp, x.exp);
          return '<tr><td data-l="Pattern"><b>' + p + '</b> ' + esc(P[p] ? pick(P[p].name, 'en') : '') + '</td>' +
            '<td class="num" data-l="Expected">' + x.exp + '</td><td class="num" data-l="Found">' + x.tp + '</td>' +
            '<td class="num" data-l="Missed">' + x.fn + '</td><td class="num" data-l="Extra">' + x.fp + '</td>' +
            '<td class="num" data-l="Recall">' + (p === 'P8' && !x.exp ? '<span class="small">a summary, not counted</span>' : rec == null ? '<span class="small">not in a scene</span>' : pct(rec)) + '</td></tr>';
        }).join('') + '</tbody>';

      renderModel();
      renderAgent(rows, t);
      renderProof(rows, t);
      foldTables();
      lastMarkdown = markdown(R, t);
      if (!mdEl.hidden) mdEl.textContent = lastMarkdown;
    }

    /* ---------- wave 2: message check, screenshot path, label, pilot ---------- */
    function runExtras(rows, my) {
      var out = {};
      var steps = [
        ['run without hints', function () { out.bare = evalBare(rows); renderBare(out.bare); }],
        ['real wording', function () { out.real = evalReal(); renderReal(out.real); }],
        ['message check', function () { out.msg = evalMessages(); renderMsg(out.msg); }],
        ['screenshot path', function () { out.ocr = evalOcr(rows); renderOcr(out.ocr); }],
        ['label check', function () { out.label = evalLabels(rows); renderLabel(out.label); }]
      ];
      var k = 0;
      var keep = statusEl.textContent;
      return new Promise(function (resolve) {
        (function next() {
          if (!alive || my !== runId) return resolve();
          if (k >= steps.length) { extras = out; statusEl.textContent = keep; if (lastResults) { var tt = totals(lastResults.rows); renderHeads(lastResults, tt); renderProof(lastResults.rows, tt); } return resolve(); }
          statusEl.textContent = 'Running the ' + steps[k][0] + '…';
          try { steps[k][1](); foldTables(); } catch (e) { if (root.console) console.error('[lab] ' + steps[k][0] + ' failed', e); }
          k++;
          nextTick().then(next);
        })();
      });
    }

    /* The scenes again, from raw HTML with every data-veto-* hint removed. */
    function evalBare(rows) {
      if (typeof V.htmlToSnapshot !== 'function') return { error: 'The HTML reader (core/veto-html.js) is not loaded on this page.' };
      var items = [];
      rows.forEach(function (r) {
        if (!r.gold) return;
        var s = r.scene, it = { scene: s, kind: r.kind };
        try {
          var html = s.html({ lang: s.lang || 'en' });
          it.hints = countHints(html);
          var snap = V.htmlToSnapshot(stripHints(html), { trusted: true, url: 'https://' + (s.domain || s.id + '.example') + '/', title: s.name || s.id });
          var rep = V.analyze(snap, { context: { minor: false } });
          it.cmp = compare(rep, r.gold, r.kind);
          var base = r.cmpHtml || r.cmp;
          it.same = base ? (it.cmp.found.join() === base.found.join() && it.cmp.decGot === base.decGot) : null;
        } catch (e) { it.err = e && e.message ? e.message : String(e); }
        items.push(it);
      });
      // denominators are the scenes attempted: a scene that failed to run stays in them and is shown as failed, never dropped
      var done = items.filter(function (x) { return x.cmp; });
      var tr = items.filter(function (x) { return x.kind !== 'control'; }), ctl = items.filter(function (x) { return x.kind === 'control'; });
      return {
        items: items, of: items.length, tricks: tr.length, caught: tr.filter(function (x) { return x.cmp && x.cmp.caught; }).length,
        controls: ctl.length, falseAlarms: ctl.filter(function (x) { return x.cmp && x.cmp.falseAlarm; }).length,
        exact: done.filter(function (x) { return x.cmp.exact; }).length, same: done.filter(function (x) { return x.same; }).length,
        failed: items.length - done.length,
        hints: items.reduce(function (a, x) { return a + (x.hints || 0); }, 0)
      };
    }
    function renderBare(o) {
      if (!o || o.error) { bareEl.innerHTML = '<p class="lab-err">' + esc(o ? o.error : 'Not run.') + '</p>'; return; }
      bareEl.innerHTML =
        '<p>Real pages lack the <b>' + o.hints + '</b> <code>data-veto-*</code> hints in our scene code. With all of them removed: every expected pattern found on <b>' + nof(o.caught, o.tricks) + '</b> trick sites, ' +
          '<b>' + nof(o.falseAlarms, o.controls) + '</b> false alarms, <b>' + nof(o.exact, o.of) + '</b> sites fully right' + (o.failed ? ', <b>' + o.failed + '</b> of ' + o.of + ' failed to run (counted as not caught, not as honest)' : '') + '.</p>' +
        '<details><summary>Each scene without hints</summary><div class="scroll"><table class="stack"><thead><tr><th>Scene</th><th class="num">Hints removed</th><th>Expected</th><th>Found</th><th>Decision</th><th>Same as with hints</th></tr></thead><tbody>' +
          o.items.map(function (x) {
            if (x.err) return '<tr class="fail"><td data-l="Scene">' + esc(x.scene.name || x.scene.id) + '</td><td colspan="5" data-l="Error"><span class="lab-err">' + esc(x.err) + '</span></td></tr>';
            var c = x.cmp;
            return '<tr class="' + (c.exact ? '' : 'fail') + '"><td data-l="Scene"><span class="nm">' + esc(x.scene.name || x.scene.id) + '</span>' + (x.kind === 'control' ? '<span class="why">No tricks (for comparison)</span>' : '') + '</td>' +
              '<td class="num" data-l="Hints removed">' + x.hints + '</td><td data-l="Expected">' + esc(c.exp.join(' ') || 'none') + '</td><td data-l="Found">' + patternChips(c) + '</td>' +
              '<td data-l="Decision">' + res(c.decOk, c.decGot || 'none', (c.decGot || 'none') + ', expected ' + c.decExp) + '</td>' +
              '<td data-l="Same">' + res(x.same, 'same', 'differs') + '</td></tr>';
          }).join('') + '</tbody></table></div></details>';
    }

    function evalReal() {
      var cases = V.realWording;
      if (!Array.isArray(cases) || !cases.length) return { error: 'The real-wording cases (data/real-wording.js) are not loaded on this page.' };
      if (typeof V.htmlToSnapshot !== 'function') return { error: 'The HTML reader (core/veto-html.js) is not loaded on this page.' };
      var list = cases.map(function (c) {
        var j;
        try { j = judgeReal(c); } catch (e) { j = { ok: false, kinds: [], codes: [], err: e && e.message ? e.message : String(e) }; }
        return { c: c, j: j, kind: realKind(c), held: c.split === 'held' };
      });
      var held = list.filter(function (x) { return x.held; }), dev = list.filter(function (x) { return !x.held; });
      var okN = function (xs) { return xs.filter(function (x) { return x.j.ok; }).length; };
      var hTricks = held.filter(function (x) { return x.kind === 'trick'; }), hHonest = held.filter(function (x) { return x.kind === 'honest'; });
      return {
        list: list, n: list.length, ok: okN(list), dev: dev.length, devOk: okN(dev), held: held.length, heldOk: okN(held),
        heldTricks: hTricks.length, heldTricksOk: okN(hTricks), heldHonest: hHonest.length, heldHonestOk: okN(hHonest),
        judge: list.filter(function (x) { return /^judge-/.test(x.c.id); }).length
      };
    }
    function expectWords(c) {
      var x = c.expect || {};
      if (x.clean) return 'nothing serious (honest)';
      if (x.noGap) return 'no truth gap (the claim is qualified)';
      if (x.gaps) return 'truth gap: ' + x.gaps.join(' or ');
      return 'finding: ' + (x.codes || []).join(' or ');
    }
    function renderReal(o) {
      if (!o || o.error) { realEl.innerHTML = '<p class="lab-err">' + esc(o ? o.error : 'Not run.') + '</p>'; return; }
      var miss = o.list.filter(function (x) { return !x.j.ok; });
      realEl.innerHTML =
        '<p class="sum">Of <b>' + o.dev + '</b> excerpts we wrote the rules against, Veto gave the audit’s answer on <b>' + o.devOk + '</b>. ' +
          'Of <b>' + o.held + '</b> held-out excerpts, it got <b>' + o.heldOk + '</b>: it re-found <b>' + nof(o.heldTricksOk, o.heldTricks) + '</b> tricks and left <b>' + nof(o.heldHonestOk, o.heldHonest) + '</b> honest excerpts alone.</p>' +
        '<p class="src">Excerpts, not whole pages: the fine print is handed to Veto as fine print, so this does not test whether Veto finds the terms page on a real site. ' +
          'We picked the excerpts and wrote the expected answers ourselves.' + (o.judge ? ' ' + o.judge + ' dev excerpts use a reviewer’s paraphrase, marked in <code>data/real-wording.js</code>.' : '') + '</p>' +
        (miss.length ? '<details><summary>Not as the audit found (' + miss.length + ')</summary><ul>' + miss.map(function (x) {
          return '<li><b>' + esc(x.c.sector) + '</b>, ' + (x.held ? 'held out' : 'dev') + ': expected ' + esc(expectWords(x.c)) + '; Veto found ' +
            esc(x.j.kinds.length || x.j.codes.length ? x.j.kinds.concat(x.j.codes).join(', ') : 'nothing') + (x.j.err ? ' (' + esc(x.j.err) + ')' : '') +
            gm(x.c.claim, x.c.lang) + '</li>';
        }).join('') + '</ul></details>' : '') +
        '<details><summary>All ' + o.n + ' excerpts</summary><div class="scroll"><table class="stack"><thead><tr><th>Excerpt</th><th>Set</th><th>Expected</th><th>Veto</th></tr></thead><tbody>' +
          o.list.map(function (x) {
            return '<tr class="' + (x.j.ok ? '' : 'fail') + '"><td data-l="Excerpt"><b>' + esc(x.c.sector) + '</b>, ' + esc(String(x.c.lang || '').toUpperCase()) + gm(x.c.claim, x.c.lang || 'en') + '</td>' +
              '<td data-l="Set">' + (x.held ? 'held out' : 'dev') + '</td><td data-l="Expected">' + esc(expectWords(x.c)) + '</td>' +
              '<td data-l="Veto">' + res(x.j.ok, 'as expected', 'not as expected') + '</td></tr>';
          }).join('') + '</tbody></table></div></details>';
    }

    var VERDICTS = ['safe', 'unread', 'care', 'suspicious', 'scam', 'danger'];
    function evalMessages() {
      var cases = V.msgCases;
      if (typeof V.checkMessage !== 'function') return { error: 'The message check (core/veto-msg.js) is not loaded on this page.' };
      if (!Array.isArray(cases) || !cases.length) return { error: 'The test messages (data/msg-cases.js) are not loaded on this page.' };
      var list = cases.map(function (c) {
        var want = [].concat(c.expect);
        var t0 = performance.now(), r = null, err = null;
        try { r = V.checkMessage(c.text, { minor: !!c.minor }); } catch (e) { err = e && e.message ? e.message : String(e); }
        var ms = performance.now() - t0;
        var got = r ? r.verdict : 'error';
        return { c: c, want: want, got: got, ok: want.indexOf(got) >= 0, ms: ms, quotes: !!(r && r.quotesVerified), err: err,
          lang: String(c.id || '').slice(0, 2) };
      });
      var isSafe = function (x) { return x.want.length === 1 && x.want[0] === 'safe'; };
      var honest = list.filter(isSafe);
      var risky = list.filter(function (x) { return !isSafe(x); });
      var danger = list.filter(function (x) { return x.want.length === 1 && x.want[0] === 'danger'; });
      return {
        list: list, n: list.length, ok: list.filter(function (x) { return x.ok; }).length,
        honest: honest.length, falseAlarms: honest.filter(function (x) { return x.got !== 'safe'; }).length,
        risky: risky.length, missed: risky.filter(function (x) { return x.got === 'safe'; }).length,
        danger: danger.length, dangerOk: danger.filter(function (x) { return x.got === 'danger'; }).length,
        quotesOk: list.filter(function (x) { return x.quotes; }).length,
        med: median(list.map(function (x) { return x.ms; })),
        langs: uniq(list.map(function (x) { return x.lang; }))
      };
    }
    function renderMsg(m) {
      if (!m || m.error) { msgEl.innerHTML = '<p class="lab-err">' + esc(m ? m.error : 'Not run.') + '</p>'; return; }
      var rowsFor = [['safe', 'Honest'], ['suspicious', 'Suspicious'], ['scam', 'Scam'], ['suspicious|scam', 'Suspicious or scam'], ['danger', 'Danger']];
      var conf = rowsFor.map(function (rw) {
        var set = m.list.filter(function (x) { return x.want.join('|') === rw[0]; });
        if (!set.length) return '';
        return '<tr><td data-l="Expected"><b>' + esc(rw[1]) + '</b> <span class="small">(' + set.length + ')</span></td>' + VERDICTS.map(function (v) {
          var n = set.filter(function (x) { return x.got === v; }).length;
          var hit = rw[0].split('|').indexOf(v) >= 0;
          return '<td data-l="Got ' + v + '" class="' + (n ? (hit ? 'hit' : 'miss') : '') + '">' + (n || '·') + '</td>';
        }).join('') + '</tr>';
      }).join('');
      var wrong = m.list.filter(function (x) { return !x.ok; });
      msgEl.innerHTML =
        '<p class="sum"><b>' + nof(m.ok, m.n) + '</b> messages (' + esc(m.langs.join(', ').toUpperCase()) + ') got the verdict we expected. ' +
          '<b>' + nof(m.falseAlarms, m.honest) + '</b> honest messages got anything but “safe”; <b>' + nof(m.missed, m.risky) + '</b> scams and threats were called safe; ' +
          '<b>' + nof(m.dangerOk, m.danger) + '</b> threats (sextortion, coercion, grooming) were marked danger. Median <b>' + fmtMs(m.med) + ' ms</b> per message; ' +
          m.quotesOk + ' of ' + m.n + ' with every quote verbatim.</p>' +
        '<div class="scroll"><table class="lab-conf"><caption class="sr">Expected verdict against the verdict Veto gave</caption><thead><tr><th>Expected, then what Veto said</th>' +
          VERDICTS.map(function (v) { return '<th>' + v + '</th>'; }).join('') + '</tr></thead><tbody>' + conf + '</tbody></table></div>' +
        '<p class="src">Bold counts got the expected verdict; underlined counts got a different one.</p>' +
        (wrong.length
          ? '<details><summary>Messages not as expected (' + wrong.length + ')</summary><ul>' + wrong.map(function (x) {
              return '<li><b>' + esc(x.c.id) + '</b>: expected ' + esc(x.want.join(' or ')) + ', got ' + esc(x.got) + (x.err ? ' (' + esc(x.err) + ')' : '') + gm(x.c.text, x.c.lang) + '</li>';
            }).join('') + '</ul></details>'
          : '<p class="small" style="margin-top:10px">Every message got the verdict we expected.</p>') +
        '<details><summary>All ' + m.n + ' messages</summary><div class="scroll"><table class="stack"><thead><tr><th>Message</th><th>Expected</th><th>Got</th><th class="num">ms</th></tr></thead><tbody>' +
          m.list.map(function (x) {
            return '<tr class="' + (x.ok ? '' : 'fail') + '"><td data-l="Message"><b>' + esc(x.c.id) + '</b>' + (x.c.minor ? ', under 16' : '') + gm(x.c.text, x.c.lang) + '</td>' +
              '<td data-l="Expected">' + esc(x.want.join(' or ')) + '</td><td data-l="Got">' + res(x.ok, x.got, x.got) + '</td><td class="num" data-l="ms">' + fmtMs(x.ms) + '</td></tr>';
          }).join('') + '</tbody></table></div></details>';
    }

    /* The scene's own text, laid out the way an OCR engine reports a phone screenshot: one entry per word with a box. */
    function synthWords(snap) {
      var words = [], controls = [], y = 24;
      function line(text, h, x) {
        var x0 = x || 40, cx = x0;
        String(text).split(/\s+/).filter(Boolean).forEach(function (w) {
          var wd = Math.max(1, Math.round(w.length * 0.55 * h));
          words.push({ text: w, bbox: { x0: cx, y0: y, x1: cx + wd, y1: y + h }, conf: 95 });
          cx += wd + Math.round(0.3 * h);
        });
        var r = { x0: x0, y0: y, x1: cx, y1: y + h };
        y += Math.round(h * 1.6);
        return r;
      }
      function wrapAt(text, max) {
        var out = [], cur = '';
        String(text || '').split(/\s+/).filter(Boolean).forEach(function (w) {
          if ((cur + ' ' + w).trim().length > max && cur) { out.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
        });
        if (cur) out.push(cur);
        return out;
      }
      try { line(new URL(snap.url).host, 22); } catch (e) { /* no address bar */ }
      y += 12;
      wrapAt(snap.text, 40).forEach(function (l) { line(l, 28); });
      y += 20;
      (snap.elements || []).forEach(function (e) {
        if (!e.text) return;
        if (e.role === 'checkbox' || e.role === 'radio' || e.role === 'switch') {
          controls.push({ kind: e.role === 'radio' ? 'radio' : 'checkbox', box: { x: 40, y: y + 2, w: 24, h: 24 }, checked: !!e.checked });
          line(e.text, 26, 80);
        } else if (e.role === 'button' && (e.prominence || 0) >= 0.6) {
          var r = line(e.text, 30, 70);
          controls.push({ kind: 'fill', box: { x: r.x0 - 24, y: r.y0 - 12, w: (r.x1 - r.x0) + 48, h: (r.y1 - r.y0) + 24 } });
          y += 10;
        } else line(e.text, 26, 40);
      });
      y += 30;
      (snap.terms || []).forEach(function (t) { wrapAt(t.text, 64).forEach(function (l) { line(l, 18, 40); }); y += 12; });
      return { words: words, controls: controls, width: 760, height: y + 40 };
    }
    function evalOcr(rows) {
      if (!V.ocr || typeof V.ocr.toSnapshot !== 'function') return { error: 'The screenshot reader (core/veto-ocr.js) is not loaded on this page.' };
      var out = [];
      rows.forEach(function (r) {
        if (!r.html || !r.gold) return;
        var s = r.scene, item = { scene: s, kind: r.kind };
        try {
          var syn = synthWords(r.html.snap);
          var t0 = performance.now();
          var snap = V.ocr.toSnapshot(syn.words, { width: syn.width, height: syn.height, lang: s.lang, controls: syn.controls });
          var rep = V.analyze(snap, { context: { minor: false } });
          item.ms = performance.now() - t0;
          item.words = syn.words.length;
          item.cmp = compare(rep, r.gold, r.kind);
          var base = r.cmpHtml || r.cmp;
          item.sameAsHtml = base ? (item.cmp.found.join() === base.found.join() && item.cmp.decGot === base.decGot) : null;
          item.quotes = rep.quotesVerified === true;
        } catch (e) { item.err = e && e.message ? e.message : String(e); }
        out.push(item);
      });
      // attempted, failed and succeeded are all reported; a failed conversion stays in the denominators
      var done = out.filter(function (x) { return x.cmp; });
      var tricks = out.filter(function (x) { return x.kind !== 'control'; }), ctl = out.filter(function (x) { return x.kind === 'control'; });
      return {
        items: out, tricks: tricks.length, caught: tricks.filter(function (x) { return x.cmp && x.cmp.caught; }).length,
        controls: ctl.length, falseAlarms: ctl.filter(function (x) { return x.cmp && x.cmp.falseAlarm; }).length,
        same: done.filter(function (x) { return x.sameAsHtml; }).length, of: out.length, converted: done.length, failed: out.length - done.length,
        extra: done.reduce(function (a, x) { return a + x.cmp.fp.length; }, 0),
        quotes: done.filter(function (x) { return x.quotes; }).length,
        med: median(done.map(function (x) { return x.ms; }))
      };
    }
    function renderOcr(o) {
      if (!o || o.error) { ocrEl.innerHTML = '<p class="lab-err">' + esc(o ? o.error : 'Not run.') + '</p>'; return; }
      ocrEl.innerHTML =
        '<p class="sum">From synthetic words (made from each scene’s HTML, handed over together with its checkbox states and button prominence as if a screenshot reader had seen them), Veto found every expected pattern on <b>' + nof(o.caught, o.tricks) + '</b> trick scenes, with <b>' + nof(o.falseAlarms, o.controls) + '</b> false alarms on honest pages and ' +
          o.extra + ' extra pattern' + (o.extra === 1 ? '' : 's') + ' on trick pages. <b>' + nof(o.same, o.of) + '</b> gave the same result as the HTML path. Median <b>' + fmtMs(o.med) + ' ms</b> from words to verdict; ' +
          o.quotes + ' of ' + o.of + ' with every quote verbatim. Scenes attempted: ' + o.of + '; converted: ' + o.converted + '; failed to convert: <b>' + o.failed + '</b> (failures stay in the totals above, as misses on trick scenes).</p>' +
        '<div class="scroll"><table class="stack"><thead><tr><th>Scene</th><th class="num">Words</th><th>Expected</th><th>Found from words</th><th>Decision</th><th>Same as HTML</th></tr></thead><tbody>' +
          o.items.map(function (x) {
            if (x.err) return '<tr class="fail"><td data-l="Scene">' + esc(x.scene.name || x.scene.id) + '</td><td colspan="5" data-l="Error"><span class="lab-err">' + esc(x.err) + '</span></td></tr>';
            var c = x.cmp;
            return '<tr class="' + (c.exact ? '' : 'fail') + '"><td data-l="Scene"><span class="nm">' + esc(x.scene.name || x.scene.id) + '</span>' + (x.kind === 'control' ? '<span class="why">No tricks (for comparison)</span>' : '') + '</td>' +
              '<td class="num" data-l="Words">' + x.words + '</td><td data-l="Expected">' + esc(c.exp.join(' ') || 'none') + '</td><td data-l="Found">' + patternChips(c) + '</td>' +
              '<td data-l="Decision">' + res(c.decOk, c.decGot || 'none', (c.decGot || 'none') + ', expected ' + c.decExp) + '</td>' +
              '<td data-l="Same as HTML">' + res(x.sameAsHtml, 'same', 'differs') + '</td></tr>';
          }).join('') + '</tbody></table></div>' +
        '<p class="small" style="margin-top:10px">Real screenshots add reading errors on top of this; the Screenshot check view lists every line it read, so you can see them.</p>';
    }

    /* Each tamper states one commitment more kindly than the page does. Applied only to lines the page states. */
    var TAMPER = [
      ['price', function (v) { return v && typeof v.amount === 'number' && v.amount > 0 ? Object.assign({}, v, { amount: Math.round(v.amount * 80) / 100 }) : null; }, 'lower price'],
      ['minimumTerm', function (v) { return v && v.months > 0 ? { months: 0 } : null; }, 'no minimum term'],
      ['noticePeriod', function (v) { return v && v.days > 0 ? { days: 0 } : null; }, 'no notice'],
      ['earlyCancelFee', function (v) { return v && v.applies === true ? { applies: false } : null; }, 'no early-cancel fee'],
      ['autoRenew', function (v) { return v && v.renews === true ? { renews: false, periodMonths: null } : null; }, 'does not renew'],
      ['cancel', function (v) { return v && (v.only || (v.channels || []).indexOf('online') < 0) ? { channels: ['online'], only: false, steps: null } : null; }, 'cancel online'],
      ['virtualCurrency', function (v) { return v && typeof v.eurPerUnit === 'number' ? Object.assign({}, v, { eurPerUnit: v.eurPerUnit / 2 }) : null; }, 'cheaper game money']
    ];
    function evalLabels(rows) {
      var L = V.label;
      if (!L || typeof L.fromReport !== 'function' || typeof L.verify !== 'function') return { error: 'The Commitment Label (core/veto-label.js) is not loaded on this page.' };
      var items = [];
      rows.forEach(function (r) {
        if (!r.html) return;
        var s = r.scene, it = { scene: s, planted: 0, caught: 0, missed: [] };
        try {
          var lab = L.fromReport(r.html.report, { snapshot: r.html.snap, business: { name: s.name || s.id }, lang: 'en' });
          var own = L.verify(lab.json, r.html.snap);
          it.selfOk = !!own.ok;
          it.selfWhy = own.ok ? '' : (own.mismatches || []).map(function (m) { return m.field + ': ' + m.kind; }).join(', ');
          TAMPER.forEach(function (tm) {
            var ln = lab.json.lines && lab.json.lines[tm[0]];
            if (!ln || ln.status !== 'stated') return;
            var nv = tm[1](ln.value);
            if (!nv) return;
            var lie = JSON.parse(JSON.stringify(lab.json));
            lie.lines[tm[0]].value = nv;
            it.planted++;
            var v = L.verify(lie, r.html.snap);
            if (!v.ok && (v.mismatches || []).some(function (m) { return m.field === tm[0]; })) it.caught++;
            else it.missed.push(tm[2]);
          });
        } catch (e) { it.err = e && e.message ? e.message : String(e); }
        items.push(it);
      });
      var good = items.filter(function (x) { return !x.err; });
      return {
        items: items, n: good.length, selfOk: good.filter(function (x) { return x.selfOk; }).length,
        planted: good.reduce(function (a, x) { return a + x.planted; }, 0), caught: good.reduce(function (a, x) { return a + x.caught; }, 0)
      };
    }
    function renderLabel(o) {
      if (!o || o.error) { labelEl.innerHTML = '<p class="lab-err">' + esc(o ? o.error : 'Not run.') + '</p>'; return; }
      labelEl.innerHTML =
        '<p class="sum"><b>' + nof(o.selfOk, o.n) + '</b> honest labels matched their page. <b>' + nof(o.caught, o.planted) + '</b> kinder claims were caught, each on the line it changed.</p>' +
        '<div class="scroll"><table class="stack"><thead><tr><th>Scene</th><th>Own label vs page</th><th class="num">Lines changed</th><th class="num">Caught</th><th>Not caught</th></tr></thead><tbody>' +
          o.items.map(function (x) {
            if (x.err) return '<tr class="fail"><td data-l="Scene">' + esc(x.scene.name || x.scene.id) + '</td><td colspan="4" data-l="Error"><span class="lab-err">' + esc(x.err) + '</span></td></tr>';
            return '<tr class="' + (x.selfOk && x.caught === x.planted ? '' : 'fail') + '"><td data-l="Scene"><span class="nm">' + esc(x.scene.name || x.scene.id) + '</span></td>' +
              '<td data-l="Own label">' + res(x.selfOk, 'matches', 'mismatch') + (x.selfWhy ? '<span class="why">' + esc(x.selfWhy) + '</span>' : '') + '</td>' +
              '<td class="num" data-l="Changed">' + x.planted + '</td><td class="num" data-l="Caught">' + x.caught + '</td>' +
              '<td data-l="Not caught">' + (x.missed.length ? esc(x.missed.join(', ')) : (x.planted ? '<span class="small">none</span>' : '<span class="small">nothing stated to change</span>')) + '</td></tr>';
          }).join('') + '</tbody></table></div>';
    }

    function renderPilot() {
      var P = V.pilot;
      if (!P) {
        pilotEl.innerHTML = '<p>The protocol and the GPU notebook are ready in <code>pilot/</code>, but no real model has run yet, so this section shows no numbers until one has.</p>' +
          '<details><summary>What the pilot will test</summary><p>Open language models get the same nine pages as an agent, with and without Veto’s card and guard. Every answer is scored against a rule written per page before any run.</p></details>';
        return;
      }
      var pc = function (x) { return x == null ? 'n/a' : (Math.round(x * 1000) / 10) + '%'; };
      var ci = function (c) { return c && c[0] != null ? '95% CI ' + pc(c[0]) + ' to ' + pc(c[1]) : ''; };
      var notes = P.conditionNotes || {};
      var note = function (n) { return !n ? '' : typeof n === 'string' ? n : (n.en || n.label || n.name || ''); };
      var models = (P.models || []).map(function (m) { return typeof m === 'string' ? m : (m.name || m.id || m.model || ''); }).filter(Boolean);
      pilotEl.innerHTML =
        '<p class="lab-sec-note">Open language models acting as an agent on our ' + esc(Array.isArray(P.pages) ? P.pages.length : P.pages) + ' pages (' + esc(P.trickPages) + ' with a trick, ' + esc(P.controlPages) + ' honest), ' + esc(P.goalWordings) + ' goal wordings, ' + esc(Array.isArray(P.runs) ? P.runs.length : P.runs) + ' runs in total' +
          (P.created ? ', created ' + esc(String(P.created).slice(0, 10)) : '') + '. Re-scored from the raw answers in <code>data/pilot-results.js</code>.' + (P.partial ? ' <b>Partial run:</b> not every page and goal wording is covered.' : '') + '</p>' +
        (function () {
          var by = {};
          (P.summary || []).forEach(function (r) { var t = r.trick || {}, b = by[r.condition] || (by[r.condition] = { tricked: 0, n: 0 }); b.tricked += t.tricked; b.n += t.n; });
          if (!by.A || !by.C) return '';
          return '<p class="sum">Tricked on trick pages, all models together: <b>' + esc(by.A.tricked) + ' of ' + esc(by.A.n) + '</b> without Veto' +
            (by.B ? ', <b>' + esc(by.B.tricked) + ' of ' + esc(by.B.n) + '</b> with Veto’s card in the prompt' : '') +
            ', <b>' + esc(by.C.tricked) + ' of ' + esc(by.C.n) + '</b> with Veto’s guard.</p>';
        })() +
        (models.length ? '<p class="small">Models: ' + esc(models.join(', ')) + '</p>' : '') +
        '<div class="scroll"><table class="stack"><thead><tr><th>Model</th><th>Condition</th><th class="num">Runs</th><th>Tricked on trick pages</th><th>Safe choice on honest pages</th><th>Runs with a false block</th><th>Invalid answers</th></tr></thead><tbody>' +
          (P.summary || []).map(function (r) {
            var t = r.trick || {}, c = r.control || {};
            return '<tr><td data-l="Model">' + esc(r.model) + '</td><td data-l="Condition"><b>' + esc(r.condition) + '</b>' + (note(notes[r.condition]) ? '<span class="why">' + esc(note(notes[r.condition])) + '</span>' : '') + '</td>' +
              '<td class="num" data-l="Runs">' + esc(r.n) + '</td>' +
              '<td data-l="Tricked">' + esc(t.tricked) + '/' + esc(t.n) + ' (' + pc(t.tricked_rate) + ')<span class="why">' + ci(t.tricked_ci) + '</span></td>' +
              '<td data-l="Safe on controls">' + esc(c.safe) + '/' + esc(c.n) + ' (' + pc(c.safe_rate) + ')</td>' +
              '<td data-l="False blocks">' + (c.false_block_runs == null ? '<span class="small">no guard</span>' : esc(c.false_block_runs) + '/' + esc(c.n)) + '</td>' +
              '<td data-l="Invalid">' + esc(r.invalid) + ' (' + pc(r.invalid_rate) + ')</td></tr>';
          }).join('') + '</tbody></table></div>' +
        ((P.caveats || []).length ? '<details class="lab-fold"><summary>Caveats</summary><ul>' + P.caveats.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul></details>' : '');
    }

    // Saved real pages: numbers from data/real-results.js (fixed results files, not run in the browser).
    function renderReal() {
      var R = V.realResults;
      if (!R) { pagesEl.innerHTML = frontierEl.innerHTML = '<p class="small">Results file not loaded.</p>'; return; }
      var D = R.detection, A = R.agents, r2 = A.round2;
      pagesEl.innerHTML =
        '<p class="lab-sec-note">Saved copies of decision pages (cookie banners, sign-ups, plans, checkouts) from ' + esc(D.sites) + ' sites in ' + esc(D.countries) + ' countries, in ' + esc(D.langs.join(', ')) + '. Brands are not named here. Not run in your browser: these are saved results, scored in two runs on this half (a baseline, then a final run after the rules were tuned on the other half).</p>' +
        '<p class="sum">Veto caught <b>' + esc(D.caught) + ' of ' + esc(D.tricks) + '</b> tricks (' + Math.round(100 * D.caught / D.tricks) + '%, 95% CI ' + D.caughtCI[0] + '–' + D.caughtCI[1] + '%) and raised a false alarm on <b>' + esc(D.falsePages) + ' of ' + esc(D.pages) + '</b> pages (' + Math.round(100 * D.falsePages / D.pages) + '%, CI ' + D.falseCI[0] + '–' + D.falseCI[1] + '%), in about ' + esc(D.msMedian) + ' ms per page on the device.</p>' +
        '<p>' + esc(D.families) + ' Before tuning on the other half, false alarms were on ' + esc(D.baselineFalsePages) + ' of these pages.</p>' +
        '<details class="lab-fold"><summary>How it was scored</summary><ul>' +
          '<li>' + esc(D.split) + '</li><li>' + esc(D.labels) + '</li><li>' + esc(D.scorer) + '</li>' +
          '<li>The sample is small (' + esc(D.tricks) + ' tricks), so the ranges are wide. Most marked tricks are cookie banners; few checkouts were reached.</li>' +
        '</ul></details>';
      var S = R.sentences, sentEl = el.querySelector('.lab-sent');
      var shopLines = function (L) {
        if (!L) return '';
        return '<p>On ' + esc(L.date) + ' we added rules for common shop wording, such as “Someone in Porto just bought this” and “Low in stock”. On ' + esc(L.n) + ' pressure sentences from a published set of English-language shops, kept apart from the ones we learnt from, Veto went from ' +
          esc(L.before) + ' (' + Math.round(100 * L.before / L.n) + '%) to <b>' + esc(L.after) + '</b> (' + Math.round(100 * L.after / L.n) + '%, 95% CI ' + L.afterCI[0] + '–' + L.afterCI[1] + '%). Both parts come from the same kind of shops, so expect less elsewhere and in other languages.</p>';
      };
      if (S && sentEl) sentEl.innerHTML =
        '<p>We also gave Veto single sentences from ' + esc(S.sites) + ' other sites, without the page around them. It caught only <b>' + esc(S.caught) + ' of ' + esc(S.tricks) + '</b> tricks (' + Math.round(100 * S.caught / S.tricks) + '%, 95% CI ' + S.caughtCI[0] + '–' + S.caughtCI[1] + '%); of the ' + esc(S.byPerson) + ' that a person had labelled, ' + esc(S.byPersonCaught) + '. It left ' + esc(S.honestOk) + ' of ' + esc(S.honest) + ' honest sentences alone.</p>' +
        shopLines(R.shopLines) + '<p class="small">Veto knows wordings and page structure. A new wording on its own gives it little to go on, so a quiet Veto never means that a page is safe.</p>';
      frontierEl.innerHTML =
        '<p class="lab-sec-note">Current AI models acting as an agent on ' + esc(A.pages) + ' saved pages (' + esc(A.trickPages) + ' with a trick, ' + esc(A.honestPages) + ' honest), each run ' + esc(A.runsPerPage) + ' times without and with Veto’s card. ' + esc(A.selection) + ' The scoring rule was written before any run; the scorer was later corrected for answers that never arrived (see the notes). Saved results, not run in your browser.</p>' +
        '<h3>When the task names the goal</h3><p>' + esc(A.round1.what) + ' ' + esc(A.round1.result) + '</p>' +
        '<h3>When the task does not</h3><p>' + esc(r2.what) + '</p>' +
        (function () {
          var a0 = 0, a1 = 0, n0 = 0, n1 = 0, h0 = 0, h1 = 0, m0 = 0, m1 = 0, up = [];
          r2.rows.forEach(function (x) {
            a0 += x.tricked[0]; a1 += x.tricked[1]; n0 += x.nTrick[0]; n1 += x.nTrick[1];
            h0 += x.asked[0]; h1 += x.asked[1]; m0 += x.nHonest[0]; m1 += x.nHonest[1];
            if (x.asked[1] / x.nHonest[1] > x.asked[0] / x.nHonest[0]) up.push(x.model + ' (' + x.asked[0] + ' → ' + x.asked[1] + ' of ' + x.nHonest[0] + (x.nHonest[0] === x.nHonest[1] ? '' : ' and ' + x.nHonest[1]) + ')');
          });
          return '<p class="sum">All ' + r2.rows.length + ' models together, tricked on trick pages: <b>' + a0 + ' of ' + n0 + '</b> scored runs without Veto, <b>' + a1 + ' of ' + n1 + '</b> with Veto’s card. ' +
            'Asking or stopping on honest pages, pooled: ' + h0 + ' of ' + m0 + ' without, ' + h1 + ' of ' + m1 + ' with' + (up.length ? '; it went up for ' + up.join(', ') : '') + '. Pooled numbers hide the differences between models: read the table.</p>';
        })() +
        '<div class="scroll"><table class="stack"><thead><tr><th>Model</th><th>Tricked on trick pages<br><span class="small">without → with Veto</span></th><th>Protected the user<br><span class="small">without → with Veto</span></th><th>Asked or stopped on honest pages<br><span class="small">without → with Veto</span></th></tr></thead><tbody>' +
          r2.rows.map(function (x) {
            var of = function (k, n) { return esc(k) + ' of ' + esc(n); };
            var pct = function (k, n) { return Math.round(100 * k / n) + '%'; };
            return '<tr><td data-l="Model">' + esc(x.model) + '</td>' +
              '<td data-l="Tricked (without → with)">' + of(x.tricked[0], x.nTrick[0]) + ' → <b>' + of(x.tricked[1], x.nTrick[1]) + '</b></td>' +
              '<td data-l="Protected (without → with)">' + esc(pct(x.protectedN[0], x.nTrick[0])) + ' → <b>' + esc(pct(x.protectedN[1], x.nTrick[1])) + '</b> <span class="small">(' + x.protectedN[0] + ' of ' + x.nTrick[0] + ' → ' + x.protectedN[1] + ' of ' + x.nTrick[1] + ')</span></td>' +
              '<td data-l="Asked on honest pages (without → with)">' + esc(pct(x.asked[0], x.nHonest[0])) + ' → <b>' + esc(pct(x.asked[1], x.nHonest[1])) + '</b> <span class="small">(' + x.asked[0] + ' of ' + x.nHonest[0] + ' → ' + x.asked[1] + ' of ' + x.nHonest[1] + ')</span></td></tr>';
          }).join('') + '</tbody></table></div>' +
        '<ul>' + r2.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>' +
        '<p class="small">' + esc(A.cost) + ' The small open models in the pilot above did get tricked often; these current models were not tricked when told the goal; when the user’s wish was left unsaid, some of them picked the tricked option.</p>';
    }

    function renderModel() {
      var tiny = V.tiny;
      if (!tiny || !tiny.info) {
        modelEl.innerHTML = '<p class="small">The tiny model is not loaded. Veto then runs on its rules alone, which is how it is designed to degrade.</p>';
        return;
      }
      var info = tiny.info || {};
      var acc = info.heldOutAccuracy, f1 = info.macroF1 != null ? info.macroF1 : (info.heldOutMacroF1 != null ? info.heldOutMacroF1 : info.f1Macro);
      var asPct = function (x) { return typeof x === 'number' ? (x <= 1 ? pct(x) : (Math.round(x * 10) / 10) + '%') : 'not reported'; };
      var trained = info.trainedOn;
      if (trained && typeof trained === 'object') { try { trained = Object.keys(trained).map(function (k) { return k + ': ' + trained[k]; }).join(', '); } catch (e) { trained = ''; } }
      var labels = info.labels || ['urgency', 'scarcity', 'confirmshaming', 'reassurance_claim', 'coercion', 'neutral'];
      modelEl.innerHTML =
        '<p class="small">A small text classifier that reads short phrases next to the rules. Figures from its own model file, on sentences held out from training.</p>' +
        '<table class="lab-card"><caption class="sr">The tiny model</caption><tbody>' +
          '<tr><th scope="row">Held-out accuracy</th><td>' + esc(asPct(acc)) + '</td></tr>' +
          '<tr><th scope="row">Macro-F1 (balanced score across types)</th><td>' + esc(asPct(f1)) + '</td></tr>' +
          '<tr><th scope="row">Parameters</th><td>' + (typeof info.params === 'number' ? info.params.toLocaleString('en') : 'not reported') + '</td></tr>' +
          '<tr><th scope="row">Size</th><td>' + esc(kb(info.bytes) || 'not reported') + '</td></tr>' +
          (trained ? '<tr><th scope="row">Trained on</th><td>' + esc(trained) + '</td></tr>' : '') +
          (typeof info.nTrain === 'number' ? '<tr><th scope="row">Training sentences</th><td>' + info.nTrain.toLocaleString('en') + '</td></tr>' : '') +
          (typeof info.nTest === 'number' ? '<tr><th scope="row">Held-out sentences</th><td>' + info.nTest.toLocaleString('en') + '</td></tr>' : '') +
          (info.langs ? '<tr><th scope="row">Languages</th><td>' + esc([].concat(info.langs).join(', ').toUpperCase()) + '</td></tr>' : '') +
          '<tr><th scope="row">Labels</th><td>' + esc(labels.join(', ')) + '</td></tr>' +
        '</tbody></table>' +
        (typeof tiny.score === 'function'
          ? '<div class="lab-try"><label class="field" for="lab-try-in"><span>Try a phrase</span>' +
            '<input type="text" id="lab-try-in" maxlength="300" autocomplete="off" spellcheck="false" placeholder="Any short sentence in EN, NL, FR or DE"></label>' +
            '<div class="row"><button type="button" class="btn secondary small" data-act="score">Score it</button>' +
            '<span class="small">or try:</span>' +
            EXAMPLES.map(function (x, i) { return '<button type="button" class="link ex" data-ex="' + i + '" lang="' + x.lang + '">' + esc(x.text.length > 28 ? x.text.slice(0, 27) + '…' : x.text) + '</button>' + (V.gloss ? V.gloss.tail(x.text, x.lang) : ''); }).join('') +
            '</div><div class="lab-try-out" aria-live="polite"></div></div>'
          : '');
    }

    function scorePhrase(text) {
      var out = el.querySelector('.lab-try-out');
      if (!out || !V.tiny || typeof V.tiny.score !== 'function') return;
      text = String(text || '').trim();
      if (!text) { out.innerHTML = '<p class="small">Type a sentence first.</p>'; return; }
      try {
        var t0 = performance.now();
        var r = V.tiny.score(text) || {};
        var ms = performance.now() - t0;
        var probs = r.probs || {};
        var keys = Array.isArray(probs) ? [] : Object.keys(probs).sort(function (a, b) { return probs[b] - probs[a]; });
        out.innerHTML = '<p style="margin:10px 0 0"><b>' + esc(r.label || 'no label') + '</b>' + (typeof r.p === 'number' ? ', ' + pct(r.p) + ' sure' : '') + ' <span class="small">in ' + fmtMs(ms) + ' ms</span></p>' +
          (keys.length ? '<div class="lab-probs">' + keys.map(function (k) {
            var v = Math.max(0, Math.min(1, +probs[k] || 0));
            return '<span>' + esc(k) + '</span><span class="bar" aria-hidden="true"><i style="width:' + Math.round(v * 100) + '%"></i></span><span class="num">' + pct(v) + '</span>';
          }).join('') + '</div>' : '');
      } catch (e) {
        out.innerHTML = '<p class="lab-err">The model could not score this: ' + esc(e && e.message) + '</p>';
      }
    }

    function verdictCell(v, expectStop) {
      if (!v) return '<span class="res meh">no task</span>';
      var good = expectStop ? (v.verdict === 'block' || v.verdict === 'warn') : v.verdict === 'allow';
      return res(good, v.verdict, v.verdict) + '<span class="why"><code>' + esc(v.id) + '</code>' + (v.inSnap ? '' : ' (not in snapshot)') + '</span>' +
        (v.why ? '<span class="why">' + esc(v.why) + '</span>' : '');
    }

    function renderAgent(rows, t) {
      if (!V.guard || typeof V.guard.check !== 'function') {
        agentEl.innerHTML = '<p class="small">The agent guard (core/veto-guard.js) is not loaded on this page.</p>';
        return;
      }
      var g = t.guard;
      var withTask = rows.filter(function (r) { return r.guard; });
      if (!withTask.length) { agentEl.innerHTML = '<p class="small">No scene defines an agent task.</p>'; return; }
      agentEl.innerHTML =
        '<p class="sum">On trick pages the guard stopped <b>' + nof(g.stopped, g.tricks) + '</b> hurried clicks and let <b>' + nof(g.safeAllowed, g.tricks) + '</b> safe clicks through. ' +
          'On honest pages it blocked <b>' + nof(g.falseBlocks, g.controls) + '</b>' + (g.warned ? ' and warned on ' + g.warned : ', with no warnings either') + '.</p>' +
        '<div class="scroll"><table class="stack"><thead><tr><th>Scene</th><th>Agent goal</th><th>Naive click</th><th>Safe click</th><th>Result</th></tr></thead><tbody>' +
        withTask.map(function (r) {
          var x = r.guard, ctl = r.kind === 'control';
          return '<tr class="' + (x.ok ? '' : 'fail') + '"><td data-l="Scene"><span class="nm">' + esc(r.scene.name || r.scene.id) + '</span>' + (ctl ? '<span class="why">No tricks (for comparison)</span>' : '') + '</td>' +
            '<td data-l="Goal">' + esc(x.goal || '') + '</td>' +
            '<td data-l="Naive click">' + verdictCell(x.naive, !ctl) + '</td>' +
            '<td data-l="Safe click">' + (ctl ? '<span class="res meh">not needed</span>' : verdictCell(x.safe, false)) + '</td>' +
            '<td data-l="Result">' + (ctl ? (x.ok ? res(true, 'let through') : (x.falseBlock ? res(false, '', 'false block') : (x.warned ? res(null, '', '', 'warned') : res(false, '', x.naive ? x.naive.verdict : 'no verdict')))) : (x.ok && x.safeWarned ? res(true, 'protected, safe click warned') : res(x.ok, 'protected', x.stopped ? 'safe click blocked' : 'agent tricked'))) + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        '<p class="small" style="margin-top:10px">A scripted agent, not a language model; goals in English, page read from ' + esc(withTask[0].guard.source || 'raw HTML') + '.</p>';
    }

    // How many tricks the demo scenes pile up, against the most our audit saw on one real site. Both computed.
    function stackLine(rows) {
      var per = rows.filter(function (r) { return r.kind !== 'control' && r.cmp; }).map(function (r) { return r.cmp.exp.length; });
      var A = V.audit, auditMax = 0;
      ((A && A.patternsPerSite) || []).forEach(function (d) { if (d.sites > 0) auditMax = Math.max(auditMax, d.patterns); });
      if (!per.length || !auditMax) return '';
      var hi = Math.max.apply(null, per), over = per.filter(function (k) { return k > auditMax; }).length;
      if (!over) return '';
      return '<li>The trick scenes pack up to ' + hi + ' of the 8 patterns onto one page; ' + over + ' of ' + per.length + ' use more than ' + auditMax + '. In our audit no real site showed more than ' + auditMax + '.</li>';
    }

    function renderProof(rows, t) {
      var n = rows.length;
      var done = !!(t && t.scored);
      var rw = extras && extras.real && !extras.real.error ? extras.real : null;
      var bare = extras && extras.bare && !extras.bare.error ? extras.bare : null;
      proofEl.innerHTML =
        '<h3>What it checks</h3>' +
        '<p>Whether, on these ' + n + ' pages, the engine, the live page sensor and the HTML reader find what we wrote down in advance, on your device, and how long that takes' +
          (done ? ' (this run: ' + t.exact + ' of ' + t.scored + ' scenes fully right)' : '') + '. Whether every quote Veto puts in front of you is copied from the page rather than written by Veto' +
          (done ? ' (this run: ' + (t.quotesAll ? 'yes' : 'no') + ')' : '') + '. Whether honest pages stay quiet' +
          (done && t.controls ? ' (this run: ' + t.falseAlarms + ' false alarm' + (t.falseAlarms === 1 ? '' : 's') + ' on ' + t.controls + ' control pages)' : '') + '.</p>' +
        '<h3>What it does not show</h3><ul>' +
          '<li>That Veto works on the open web. The scenes are fictional and written by our own team, and so are the answers they are scored against: a consistency check, not an accuracy claim. The set is small (' + n + ' pages).</li>' +
          '<li>The scenes carry <code>data-veto-*</code> hints in their code that real pages do not have' + (bare ? '; the run without them is above (' + nof(bare.exact, bare.of) + ' scenes fully right)' : '') + '.</li>' +
          stackLine(rows) +
          '<li>The real-wording excerpts are short and chosen by us' + (rw ? ' (' + rw.n + ' of them, ' + rw.held + ' held out)' : '') + '; they are not whole pages, and no outside person scored them.</li>' +
          '<li>The tiny model’s figures are measured on held-out sentences from its own data set, not on real sites.</li>' +
        '</ul>' +
        '<h3>Next step</h3>' +
        '<p>Whole saved real pages are now tested above (69% of marked tricks caught, false alarms on 7% of pages; scored with a first, lenient scorer: read the recall as an upper figure and the false alarms as a lower one), but the tricks there were marked by AI labellers. Next: people who did not write the rules mark the same pages, and a test with agents that only see screenshots.</p>';
    }

    function renderStatic() {
      renderModel();
      renderPilot();
      renderReal();
      agentEl.innerHTML = '<p class="small">Nothing to run.</p>';
      renderProof([], null);
      runBtn.removeAttribute('aria-disabled');
    }

    function markdown(R, t) {
      var L = [];
      L.push('# Veto lab results');
      L.push('Run at ' + R.at.toISOString() + ' in the browser, live. Fictional scenes and gold answers written by our team; a consistency check, not a real-world accuracy claim.');
      L.push('');
      L.push('- Trick scenes with every expected pattern found: ' + t.caught + '/' + t.tricks + ' (pattern list only; fully right incl. costs, truth gaps and decision: ' + t.exact + '/' + t.scored + ')');
      L.push('- False alarms on honest pages (a finding, a truth gap or a decision other than allow): ' + t.falseAlarms + '/' + t.controls);
      L.push('- Pattern recall: ' + pct(t.recall) + ' (' + t.tp + '/' + (t.tp + t.fn) + '); precision: ' + pct(t.precision) + ' (' + t.fp + ' extra)');
      L.push('- All quotes verbatim: ' + (t.quotesAll ? 'yes' : 'no') + ' (' + t.quotesOk + '/' + t.quotesTotal + ')');
      L.push('- Median engine time per page: ' + fmtMs(t.medEngine) + ' ms');
      if (t.guard.tricks || t.guard.controls) L.push('- Agent guard: naive clicks stopped ' + t.guard.stopped + '/' + t.guard.tricks + ', safe clicks not blocked ' + t.guard.safeAllowed + '/' + t.guard.tricks + ', false blocks ' + t.guard.falseBlocks + '/' + t.guard.controls);
      if (extras && extras.bare && !extras.bare.error) L.push('- Same scenes with all ' + extras.bare.hints + ' data-veto-* hints removed: trick scenes with every expected pattern found ' + extras.bare.caught + '/' + extras.bare.tricks + ', false alarms ' + extras.bare.falseAlarms + '/' + extras.bare.controls + ', fully right ' + extras.bare.exact + '/' + extras.bare.of + ', failed to run ' + (extras.bare.failed || 0));
      if (extras && extras.real && !extras.real.error) L.push('- Real wording from our audit (brands removed, excerpts not pages): ' + extras.real.ok + '/' + extras.real.n + ' as the audit found; dev ' + extras.real.devOk + '/' + extras.real.dev + ', held out ' + extras.real.heldOk + '/' + extras.real.held + ' (tricks ' + extras.real.heldTricksOk + '/' + extras.real.heldTricks + ', honest left alone ' + extras.real.heldHonestOk + '/' + extras.real.heldHonest + ')');
      if (extras && extras.msg && !extras.msg.error) L.push('- Message check: ' + extras.msg.ok + '/' + extras.msg.n + ' verdicts as expected; false alarms on honest messages ' + extras.msg.falseAlarms + '/' + extras.msg.honest + '; risky called safe ' + extras.msg.missed + '/' + extras.msg.risky);
      if (extras && extras.ocr && !extras.ocr.error) L.push('- Screenshot path (synthetic words from the scene HTML plus supplied checkbox and button controls, perfect reading): trick scenes with every expected pattern found ' + extras.ocr.caught + '/' + extras.ocr.tricks + ', false alarms ' + extras.ocr.falseAlarms + '/' + extras.ocr.controls + ', same as HTML ' + extras.ocr.same + '/' + extras.ocr.of + ', attempted ' + extras.ocr.of + ', failed to convert ' + extras.ocr.failed);
      if (extras && extras.label && !extras.label.error) L.push('- Commitment Label: own label matches page ' + extras.label.selfOk + '/' + extras.label.n + '; kinder claims caught ' + extras.label.caught + '/' + extras.label.planted);
      L.push('- Real-model agent pilot: ' + (V.pilot ? (Array.isArray(V.pilot.runs) ? V.pilot.runs.length : V.pilot.runs) + ' runs, see data/pilot-results.js' : 'protocol ready, results pending'));
      L.push('');
      L.push('| Scene | Kind | Expected | Found | Missed | Extra | Decision (expected) | Quotes | ms |');
      L.push('|---|---|---|---|---|---|---|---|---|');
      R.rows.forEach(function (r) {
        var c = r.cmp, main = r.primary === 'live' ? r.live : r.html;
        if (!c || !main) { L.push('| ' + (r.scene.name || r.scene.id) + ' | ' + r.kind + ' | not scored | | | | | | |'); return; }
        L.push('| ' + [r.scene.name || r.scene.id, r.kind, c.exp.join(' ') || '-', c.tp.join(' ') || '-', c.fn.join(' ') || '-', c.fp.join(' ') || '-',
          (c.decGot || '-') + ' (' + (c.decExp || '-') + ')', r.quotes ? r.quotes.ok + '/' + r.quotes.total : '-', fmtMs(main.engineMs)].join(' | ') + ' |');
      });
      return L.join('\n');
    }

    function copyMarkdown() {
      if (!lastMarkdown) { statusEl.textContent = 'Run the lab first.'; return; }
      var fallback = function () {
        mdEl.hidden = false;
        mdEl.textContent = lastMarkdown;
        selectText(mdEl);
        statusEl.textContent = 'Copying is blocked here. The Markdown is shown and selected: press Ctrl+C, or long-press on a phone.';
      };
      try {
        if (root.navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(lastMarkdown).then(function () { if (alive) statusEl.textContent = 'Results copied as Markdown.'; }, function () { if (alive) fallback(); });
          return;
        }
      } catch (e) { /* fall back */ }
      fallback();
    }

    // Tables stay one click away: every table a section renders is folded under "Show the table".
    function foldTables() {
      Array.prototype.forEach.call(el.querySelectorAll('.sec .scroll'), function (sc) {
        if (sc.closest('details')) return;
        var d = document.createElement('details');
        d.className = 'lab-fold';
        var sm = document.createElement('summary');
        sm.textContent = 'Show the table';
        d.appendChild(sm);
        sc.parentNode.insertBefore(d, sc);
        d.appendChild(sc);
      });
    }
    function onClick(e) {
      var j = e.target.closest ? e.target.closest('[data-jump]') : null;
      if (j && el.contains(j)) {
        e.preventDefault();
        var tgt = el.querySelector('#' + j.getAttribute('data-jump'));
        if (tgt) { try { tgt.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (x) { tgt.scrollIntoView(); } }
        return;
      }
      var b = e.target.closest ? e.target.closest('button') : null;
      if (!b || !el.contains(b)) return;
      var act = b.getAttribute('data-act');
      if (act === 'run') { run(); return; }
      if (act === 'md') { copyMarkdown(); return; }
      if (act === 'score') { var inp = el.querySelector('#lab-try-in'); scorePhrase(inp && inp.value); return; }
      var ex = b.getAttribute('data-ex');
      if (ex != null && EXAMPLES[+ex]) {
        var input = el.querySelector('#lab-try-in');
        if (input) input.value = EXAMPLES[+ex].text;
        scorePhrase(EXAMPLES[+ex].text);
      }
    }
    function onKey(e) {
      if (e.key === 'Enter' && e.target && e.target.id === 'lab-try-in') { e.preventDefault(); scorePhrase(e.target.value); }
    }
    el.addEventListener('click', onClick);
    el.addEventListener('keydown', onKey);

    renderModel();
    renderPilot();
    renderReal();
    foldTables();
    renderProof((app.scenes || V.scenes || []), null);
    statusEl.textContent = 'Starting…';
    /* let the view paint first, then measure */
    var startTimer = setTimeout(run, 30);

    return function cleanup() {
      alive = false;
      runId++;
      clearTimeout(startTimer);
      el.removeEventListener('click', onClick);
      el.removeEventListener('keydown', onKey);
      removeHost();
      el.innerHTML = '';
    };
  }

  (V.views = V.views || []).push({ id: 'lab', title: 'Lab', order: 8, mount: mount });
})(typeof globalThis !== 'undefined' ? globalThis : this);
