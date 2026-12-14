/* Veto browser extension: content script (top frame of every page, isolated world).
   1. waits until the page is idle and visible,
   2. snapshots document.body with Veto.sensor.snapshot (the same sensor as the showcase),
   3. tags commit moments (pay / sign up / cancel) so the core can apply its checkout rules,
   4. runs Veto.analyze (the same core as the showcase, the agent guard and the CLI),
   5. marks up the page with Veto.sensor.mount only when something is found, and stays quiet otherwise,
   6. re-checks on real DOM changes: debounced, at most once every 2 s, never while the tab is hidden.
   It sends nothing anywhere and stores nothing (but the opt-in feedback log, lib/feedback.js); the toolbar popup asks it for a summary over runtime messaging. */
(function () {
  'use strict';
  var G = globalThis;
  if (G.top !== G.self) return;                 // top frame only (manifest also says all_frames: false)
  if (G.__vetoExtension) return;                // injected twice (extension reload): keep the first
  G.__vetoExtension = true;                     // isolated world: the page cannot see this flag

  var api = (G.browser && G.browser.runtime) ? G.browser : G.chrome;
  var V = G.Veto || {};
  var X = V.ext || {};
  var S = X.settings;
  if (!api || !api.runtime || !S || !X.t) return;

  var CORE_OK = typeof V.analyze === 'function' && !!V.sensor &&
    typeof V.sensor.snapshot === 'function' && typeof V.sensor.mount === 'function';

  var MIN_GAP = 2000;        // ms between two analyses, at least
  var DEBOUNCE = 400;        // ms of quiet after a change before we look
  var SLOW_MS = 400;         // one analysis slower than this: stop auto re-checks on this page
  var PAUSE_HOLD = 180000;   // while a pause screen is up, do not touch it (max 3 min)

  var st = {
    settings: S.normalize({}),
    report: null, commit: null, error: null,
    ms: 0, snapMs: 0, runs: 0, lastRun: -Infinity, gap: MIN_GAP, auto: true,
    textLen: 0, elCount: 0,
    mount: null, mountSig: '', pauseActive: false, pauseSince: 0,
    pauseDone: new Set(), closed: new Set(), forceCard: new Set(), pillClosed: new Set(),
    pill: null, timer: 0, pendingHidden: false, started: false,
    visitOk: new Set()   // "I checked, it's safe here" on a scam sign: this page, this visit, never saved
  };
  var own = new WeakSet();   // nodes Veto itself put in the page: their mutations are not page changes
  var mo = null;

  // Veto's own home: its website, and a local dev server (loopback). Only there does a page's own data-veto-ignore /
  // data-veto-overlay hide anything from the sensor (the showcase marks its own interface that way). On every other site a
  // page could wrap its checkout in the attribute and Veto would never see it. This is not a detection list.
  var VETO_HOME = { origin: 'https://samimshafayiucll.github.io', path: '/veto-231/' };
  function pageMarksFor(loc) {
    if (!loc) return false;
    var host = String(loc.hostname || '').toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1') return true;
    return loc.origin === VETO_HOME.origin && String(loc.pathname || '').indexOf(VETO_HOME.path) === 0;
  }
  var PAGE_MARKS = pageMarksFor(location);
  function sensorOwns(n) { return !!(V.sensor && typeof V.sensor.owned === 'function' && V.sensor.owned(n)); }
  function claim(el) { if (V.sensor && typeof V.sensor.claim === 'function') V.sensor.claim(el); own.add(el); return el; }

  function pageKey() { return location.origin + location.pathname; }
  function sitePaused() { return S.isPaused(st.settings, location.hostname); }
  function active() {
    return CORE_OK && st.settings.enabled && !sitePaused() && !!document.body &&
      document.body.nodeName === 'BODY';
  }
  function now() { return performance.now(); }

  // ---------- own DOM operations: remember what we add, swallow the mutations we cause ----------
  // By identity only (what we added, or a host the sensor made), never by an attribute a page could write itself.
  function isOwn(n) {
    for (var x = n; x; x = x.parentNode || x.host) if (own.has(x) || sensorOwns(x)) return true;
    return false;
  }
  function ownOp(fn) {
    if (mo) { var pre = mo.takeRecords(); if (pre.length && meaningful(pre)) schedule('dom'); }
    try { return fn(); } finally {
      if (mo) {
        mo.takeRecords().forEach(function (r) {
          if (r.type === 'childList') for (var i = 0; i < r.addedNodes.length; i++) own.add(r.addedNodes[i]);
        });
      }
    }
  }

  // ---------- change detection ----------
  var digits = /[0-9]/g;
  function sameButDigits(a, b) { return String(a || '').replace(digits, '') === String(b || '').replace(digits, ''); }
  function textOf(list) {
    var s = '';
    for (var i = 0; i < list.length; i++) { if (list[i].nodeType !== 3) return null; s += list[i].data; }
    return s;
  }
  // A countdown that ticks is not a new page. But a total that goes from 10 to 90 is: a digits-only change counts as noise only
  // when the same text node (a replaced text node: its slot, see slotKey) already changed digits-only in the last few seconds. A clock is therefore
  // looked at on its first tick and ignored after that; a one-off price change triggers a re-check.
  var DIGIT_NOISE_MS = 5000;
  var digitTick = new WeakMap();   // text node or element -> time of its last digits-only change
  function digitsNoise(keys, t) {
    var seen = false, i, last;
    for (i = 0; i < keys.length; i++) {
      if (!keys[i]) continue;
      last = digitTick.get(keys[i]);
      if (last !== undefined && t - last < DIGIT_NOISE_MS) seen = true;
    }
    for (i = 0; i < keys.length; i++) if (keys[i]) digitTick.set(keys[i], t);   // a clock that keeps ticking keeps being noise
    return seen;
  }
  // A replaced text node has no identity of its own, so it is keyed by its slot: the stable neighbour (previous sibling, else next
  // sibling, else the parent). Two text nodes under one parent (a countdown and a price) then do not mask each other.
  function slotKey(r) { return r.previousSibling || r.nextSibling || r.target; }
  function meaningful(records, at) {
    var t = typeof at === 'number' ? at : now(), hit = false;
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (isOwn(r.target)) continue;
      if (r.type === 'characterData') {
        if (!sameButDigits(r.oldValue, r.target.data)) hit = true;
        else if (!digitsNoise([r.target], t)) hit = true;
        continue;
      }
      if (r.type === 'attributes') { hit = true; continue; }
      var added = textOf(r.addedNodes), removed = textOf(r.removedNodes);
      if (added !== null && removed !== null) {
        if (!sameButDigits(added, removed)) hit = true;
        else if (!digitsNoise([slotKey(r)], t)) hit = true;
        continue;
      }
      if (hit) continue;   // already decided; only the digit-only records above still need to be noted
      var lists = [r.addedNodes, r.removedNodes];
      for (var l = 0; l < 2 && !hit; l++) {
        for (var j = 0; j < lists[l].length; j++) {
          var n = lists[l][j];
          if (own.has(n)) continue;
          if (n.nodeType === 1 && !/^(SCRIPT|STYLE|LINK|META|NOSCRIPT|TEMPLATE)$/.test(n.nodeName)) { hit = true; break; }
          if (n.nodeType === 3 && n.data.trim()) { hit = true; break; }
        }
      }
    }
    return hit;
  }

  // The observer only watches while Veto is on and checking by itself: paused, switched off or slow pages cost nothing.
  var moOn = false;
  function syncObserver() {
    if (!mo) return;
    var want = active() && st.auto;
    if (want && !moOn) {
      mo.observe(document.documentElement, {
        childList: true, subtree: true, characterData: true, characterDataOldValue: true, attributes: true,
        attributeFilter: ['hidden', 'open', 'checked', 'selected', 'disabled', 'aria-checked', 'aria-hidden', 'aria-expanded']
      });
      moOn = true;
    } else if (!want && moOn) {
      mo.disconnect();
      moOn = false;
    }
  }

  function observe() {
    if (mo || typeof MutationObserver !== 'function') return;
    mo = new MutationObserver(function (records) {
      if (!active() || !st.auto) return;
      if (meaningful(records)) schedule('dom');
    });
    syncObserver();
    // Ticking a checkbox changes a property, not an attribute: listen for it directly.
    document.addEventListener('change', function (e) {
      var path = typeof e.composedPath === 'function' ? e.composedPath() : [e.target];
      for (var i = 0; i < path.length; i++) if (own.has(path[i])) return;
      if (active()) schedule('input');
    }, true);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && st.pendingHidden) { st.pendingHidden = false; schedule('visible'); }
    });
  }

  function schedule(why) {
    if (!active()) return;
    if (document.hidden) { st.pendingHidden = true; return; }
    if (st.timer) return;
    var wait = Math.max(DEBOUNCE, st.lastRun + st.gap - now());
    st.timer = setTimeout(function () { st.timer = 0; run(why); }, wait);
  }

  function hasPaymentField() {
    try {
      return !!document.querySelector(
        'input[autocomplete^="cc-"],input[name*="cardnumber" i],input[name*="card_number" i],input[id*="cardnumber" i],' +
        'input[name*="iban" i],iframe[title*="card" i],iframe[name*="card" i],iframe[title*="payment" i]');
    } catch (e) { return false; }
  }

  function hasPasswordField() {
    try { return !!document.querySelector('input[type="password"]:not([disabled])'); } catch (e) { return false; }
  }

  // ---------- the analysis ----------
  function run(why) {
    if (!active()) { teardown(); return; }
    if (document.hidden && why !== 'popup') { st.pendingHidden = true; return; }
    if (st.timer) { clearTimeout(st.timer); st.timer = 0; }
    var t0 = now();
    try {
      var snap = V.sensor.snapshot(document.body, { url: location.href, title: document.title, pageMarks: PAGE_MARKS });
      var t1 = now();
      // example regions (a quoted scam SMS, a mock-up, a lesson) are not the page's own controls: the commit moment is read without them
      var split = typeof V.splitExamples === 'function' ? V.splitExamples(snap) : null;
      var outerSnap = split ? split.outer : snap;
      var commit = X.commit ? X.commit.detect(outerSnap, { url: location.href, paymentField: hasPaymentField() }) : null;
      if (commit && commit.kind) X.commit.tag(outerSnap, commit);
      var report = quietGate(dropNotTricks(V.analyze(snap, { useTiny: true, context: { minor: st.settings.minor, agent: false, country: st.settings.country === 'auto' ? undefined : st.settings.country } })), snap, commit);
      st.snapMs = t1 - t0;
      st.report = report;
      st.commit = commit;
      // "teaches": the page shows examples of tricks and nothing on it asks the person to pay or log in
      st.teaches = !!(report && report.examples && report.kind === 'teaches' && !(commit && commit.kind) && !hasPaymentField() && !hasPasswordField());
      st.textLen = (snap.text || '').length;
      st.elCount = (snap.elements || []).length;
      st.error = null;
      st.runs++;
      st.ms = now() - t0;
      render();
    } catch (e) {
      st.error = String((e && e.message) || e).slice(0, 200);
    }
    st.lastRun = now();
    // The first pass pays for compiling the engine and the page's first layout, so it does not count.
    // After that, a heavier page gets looked at less often, and two slow passes in a row stop auto re-checks.
    var cost = st.lastRun - t0;
    if (st.runs > 1) {
      st.gap = Math.max(MIN_GAP, Math.round(cost * 40));
      st.slow = cost > SLOW_MS ? (st.slow || 0) + 1 : 0;
      if (st.slow >= 2) { st.auto = false; syncObserver(); }
    }
  }

  // What the person gets to see: their settings applied on top of the engine's decision.
  // Findings the person marked "not a trick" on this site are left out (the count stays visible in the popup).
  function dropNotTricks(r) {
    st.hiddenCount = 0;
    if (!r || (!st.settings.notTricks.length && !st.visitOk.size)) return r;
    var host = location.hostname, key = pageKey();
    var keep = (r.findings || []).filter(function (f) {
      if (st.visitOk.has(key + '|' + f.code)) return false;
      return f.stake === 'safety' || !S.isNotTrick(st.settings, host, f.code);   // a scam sign is never hidden for a whole site
    });
    st.hiddenCount = (r.findings || []).length - keep.length;
    return st.hiddenCount ? Object.assign({}, r, { findings: keep }) : r;
  }

  // Auto-quiet. A calendar, a school portal or a mail box says "deadline", "last day" or "only 3 places left" all
  // the time, and none of it is a sales trick: there is nothing to buy. So the money tricks (hurry, extras, fees,
  // hard to leave) only count on a page with something at stake: a price, a payment field, a buy, sign-up or cancel
  // step, or game money. Cookie and data choices, scam signs and attention traps count everywhere. No site lists.
  var RE_MONEY = /(?:€|\$|£|\bEUR\b|\bUSD\b|\bGBP\b|\bCHF\b)\s?\d|\d(?:[.,']\d{1,3})*(?:[.,]\d{1,2})?\s?(?:€|\bEUR\b|euro\b|\bCHF\b)|\b(?:per|a|\/)\s?(?:month|maand|mois|year|jaar|an)\b|\b(?:pro|je)\s(?:monat|jahr)\b|\bmonatlich\b|\bj\u00e4hrlich\b|\bp\/m\b/i;
  function hasStakes(snap, commit, findings) {
    if (commit && commit.kind) return true;
    if (hasPaymentField()) return true;
    if (findings.some(function (f) { return f.stake === 'safety' || f.code === 'virtual_currency' || f.code === 'odd_bundles'; })) return true;
    return RE_MONEY.test(String(snap.text || '').slice(0, 200000));
  }
  function quietGate(r, snap, commit) {
    st.quietCount = 0;
    if (!r || !st.settings.quiet || st.forceCard.has(pageKey())) return r;
    var all = r.findings || [];
    if (hasStakes(snap, commit, all)) return r;
    var keep = all.filter(function (f) { return f.stake !== 'money'; });
    st.quietCount = all.length - keep.length + (r.truthGaps || []).length;
    if (!st.quietCount) return r;
    var d = r.decision || {};
    // what is left (data, attention) never pauses a page that asks for nothing
    var dec = Object.assign({}, d, { action: keep.length ? (d.action === 'allow' ? 'allow' : 'flag') : 'allow', pauseSeconds: 0 });
    return Object.assign({}, r, { findings: keep, truthGaps: [], decision: dec });
  }

  function effective(r) {
    var d = r.decision || { action: 'allow', pauseSeconds: 0, reasons: [], help: [] };
    var action = d.action === 'block' ? 'pause' : d.action;   // people are never blocked; agents are
    var secs = d.pauseSeconds || 0;
    // Already paused once on this page and the person chose: do not pause them again (also across remounts).
    // With the pause switched off the decision stays 'pause' and the sensor shows its short "pause skipped" note.
    if (action === 'pause' && st.pauseDone.has(pageKey())) { action = 'flag'; secs = 0; }
    if (action === 'pause' && !secs) secs = 30;
    return Object.assign({}, r, { decision: Object.assign({}, d, { action: action, pauseSeconds: secs }) });
  }

  function foundSomething(r) {
    return !!r && ((r.findings || []).length + (r.truthGaps || []).length) > 0;
  }

  function modeFor(eff) {
    var m = st.settings.mode;
    if (m !== 'auto') return m;
    // The card opens whenever something is found (the person asked for one place to see it); Hide closes it for this page.
    return 'both';
  }

  // An offer with a catch: an intro price, a minimum term, or a price that changes after a first period.
  function hasCatch(r) {
    var c = (r && r.commitment) || {};
    return !!(c.minTerm || c.trialEnds || (c.price && c.price.value && c.price.value.period === 'firstYear'));
  }
  function render() {
    var r = st.report;
    if (!r) return;
    var key = pageKey();
    if (foundSomething(r) && !st.closed.has(key)) {
      hidePill();
      mountOrUpdate(effective(r));
    } else {
      unmount();
      var kind = st.commit && (st.commit.kind || (st.commit.cart && hasCatch(r) ? 'pay' : null));
      if (!foundSomething(r) && kind && !st.pillClosed.has(key)) showPill(r, kind);
      else hidePill();
    }
  }

  function mountOrUpdate(eff) {
    var s = st.settings;
    var mode = modeFor(eff);
    var sig = [mode, s.lang, s.minor, s.pauseScreen, s.dock, s.motion].join('|');
    var capped = false;
    if (st.mount && st.mountSig === sig) {
      // Updates are frozen only while the sensor's pause sheet is actually OPEN. An armed pause (decision 'pause', waiting for the
      // pay click) freezes nothing: the sheet opens on the click, and until then the card may update like any other.
      if (pauseOpen()) {
        if (!st.pauseActive) { st.pauseActive = true; st.pauseSince = now(); }
        if (now() - st.pauseSince < PAUSE_HOLD) return;   // let the open pause run its course
        capped = true;   // safety cap, for an open sheet only: it has been up long enough, never restart it
        st.pauseActive = false; st.pauseDone.add(pageKey());
        eff = effective(st.report);
      } else if (st.pauseActive) {
        // the sheet was open and is closed now, without a choice reported to us: the person has seen it
        st.pauseActive = false; st.pauseDone.add(pageKey());
        eff = effective(st.report);
      }
      try { ownOp(function () { st.mount.update(eff); }); } catch (e) { st.error = String(e && e.message || e); }
    } else {
      unmount();
      try {
        st.mount = ownOp(function () {
          return V.sensor.mount(document.body, eff, {
            lang: s.lang, mode: mode, minor: s.minor, float: true, dismiss: true, corner: s.dock, calm: !s.motion, pageMarks: PAGE_MARKS,
            closedShadow: true,   // host.shadowRoot is null: a page script cannot relabel the card's buttons (also on Veto's own site; harmless there)
            skipPause: !s.pauseScreen, commit: st.commit && st.commit.kind, onAction: onAction
          });
        });
        st.mountSig = sig;
      } catch (e) { st.mount = null; st.error = String(e && e.message || e); return; }
    }
    // A sheet that opened by itself (pauseOn: 'load', or an update that opened it) starts the hold from now.
    if (!capped && !st.pauseActive && pauseOpen()) { st.pauseActive = true; st.pauseSince = now(); }
  }
  // Is the sensor's pause sheet open right now? (An armed pause is not: it opens on the pay click.)
  function pauseOpen() {
    try { return !!(st.mount && typeof st.mount.pauseState === 'function' && st.mount.pauseState().open); } catch (e) { return false; }
  }

  // The sensor tells us what the person chose. Accept a string or { type } / { action }.
  function onAction(a) {
    var type = String(typeof a === 'string' ? a : (a && (a.type || a.action || a.id)) || '').toLowerCase();
    var key = pageKey();
    if (type === 'checked-safe') {
      var cc = a && typeof a.code === 'string' && /^[a-z_]{2,40}$/.test(a.code) ? a.code : '';
      if (cc) { st.visitOk.add(key + '|' + cc); st.pauseActive = false; st.pauseDone.add(key); run('popup'); }
      return;
    }
    if (type === 'not-a-trick') {
      var code = a && typeof a.code === 'string' && /^[a-z_]{2,40}$/.test(a.code) ? a.code : '';
      if (code) {
        logFalseAlarm(code);   // only when the person switched the feedback log on; the log itself checks
        S.save(S.withNotTrick(st.settings, location.hostname, code, true));   // the storage listener re-checks the page
      }
      return;
    }
    if (/continue|proceed|anyway|skip|back|leave|done|resume/.test(type)) {
      st.pauseActive = false; st.pauseDone.add(key);
    }
    if (/close|dismiss|hide/.test(type)) {
      st.pauseActive = false; st.pauseDone.add(key); st.closed.add(key);
      setTimeout(unmount, 0);
    }
  }

  // Opt-in feedback log: "Not a trick here" on the card. The log writes nothing unless the setting is on.
  function logFalseAlarm(code) {
    if (!X.feedback || !st.settings.feedbackLog || !st.report) return;
    var f = (st.report.findings || []).filter(function (x) { return x.code === code; })[0];
    if (!f) return;
    var ev = (f.evidence || [])[0];
    X.feedback.add({ type: 'false_alarm', host: location.hostname, code: f.code, pattern: f.pattern, quote: ev ? ev.quote : '',
      severity: f.severity, stake: f.stake, lang: st.report.lang || st.settings.lang });
  }

  function unmount() {
    if (!st.mount) return;
    var m = st.mount;
    st.mount = null; st.mountSig = ''; st.pauseActive = false;
    try { ownOp(function () { m.destroy(); }); } catch (e) { /* already gone */ }
    // Whatever happened inside destroy(), the card must leave the page now.
    try { ownOp(function () { if (m.host && m.host.parentNode) m.host.parentNode.removeChild(m.host); }); } catch (e) { /* ignore */ }
  }
  // Leftover overlays (a remount that lost track of an old one): when Veto is off here, nothing of it may stay on the page.
  // Only hosts the sensor made are removed; an element a page marked with data-veto-overlay is the page's own.
  function sweep() {
    try {
      ownOp(function () {
        var left = document.querySelectorAll('[data-veto-overlay]');
        for (var i = 0; i < left.length; i++) if (sensorOwns(left[i]) && left[i].parentNode) left[i].parentNode.removeChild(left[i]);
      });
    } catch (e) { /* ignore */ }
  }

  function teardown() {
    if (st.timer) { clearTimeout(st.timer); st.timer = 0; }
    unmount();
    hidePill();
    sweep();
    st.report = null; st.commit = null;
  }

  // ---------- the commit-moment note (only when the page is clean but money or a contract is at stake) ----------
  var PILL_CSS = [
    ':host{all:initial;position:fixed;inset-block-end:16px;inset-inline-end:16px;z-index:2147483646;',
    'font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;',
    '--bg:#fff;--sub:#f6f6f4;--ink:#1b1b1b;--mute:#575757;--rule:#dcdcd8;--edge:#8a8a86;--act:#2233c4;--find:#a4262c;--ok:#1e6b47;color-scheme:light}',
    '@media (prefers-color-scheme:dark){:host{--bg:#161616;--sub:#1e1e1e;--ink:#ececea;--mute:#a9a9a6;--rule:#343434;--edge:#77777a;--act:#a9b4ff;--find:#f0938d;--ok:#8fd3ad;color-scheme:dark}}',
    '*{box-sizing:border-box}',
    '.box{width:min(360px,calc(100vw - 24px));background:var(--bg);color:var(--ink);border:1px solid var(--edge);border-radius:4px;overflow:hidden}',
    '.bar{display:flex;align-items:stretch}',
    'button{font:inherit;color:inherit;cursor:pointer}',
    '.toggle{flex:1;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:0;min-height:48px;padding:8px 14px;background:transparent;border:0;text-align:start}',
    '.toggle .k{font-weight:600}',
    '.toggle .s{color:var(--mute);font-size:14px}',
    '.x{flex:none;width:48px;min-height:48px;background:transparent;border:0;border-inline-start:1px solid var(--rule);display:grid;place-items:center;color:var(--mute)}',
    'button:focus-visible{outline:3px solid var(--act);outline-offset:-3px}',
    '.d{border-top:1px solid var(--rule);padding:10px 14px 12px}',
    '.d[hidden]{display:none}',
    '.d p{margin:0 0 8px}',
    'ul{list-style:none;margin:0 0 10px;padding:0}',
    'li{padding:7px 0;border-bottom:1px solid var(--rule)}',
    'li .top{display:flex;justify-content:space-between;gap:10px}',
    'li .l{color:var(--mute)}',
    'li .v{font-weight:600;text-align:end;font-variant-numeric:tabular-nums}',
    'li.nf .v{color:var(--find)}',
    '.q{display:block;margin-top:3px;font-style:italic;font-size:14px;color:var(--ink)}',
    '.q::before{content:"\\201C"}.q::after{content:"\\201D"}',
    '.tip{background:var(--sub);padding:8px 10px}',
    '.btn{display:inline-flex;align-items:center;min-height:44px;padding:0;border:0;background:none;color:var(--act);font-weight:600;text-decoration:underline;text-underline-offset:3px}',
    '.priv{margin:6px 0 0 !important;color:var(--mute);font-size:14px}',
    '.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}',
    '.ring{position:fixed;pointer-events:none;border:2px solid var(--act);outline:2px solid #fff;border-radius:3px;z-index:2147483647}',
    '@media (max-width:480px){:host{inset-inline:8px;inset-block-end:8px}.box{width:100%}}'
  ].join('');

  function adoptCss(shadow, doc) {
    try {
      var sheet = new CSSStyleSheet();
      sheet.replaceSync(PILL_CSS);
      shadow.adoptedStyleSheets = [sheet];   // not subject to the page's style-src policy
      return;
    } catch (e) { /* Firefox content scripts may refuse a sheet from the isolated world */ }
    var tag = doc.createElement('style');
    tag.textContent = PILL_CSS;
    shadow.appendChild(tag);
  }

  function xrayRows(r, kind) {
    var c = r.commitment || {};
    var nf = Array.isArray(c.notFound) ? c.notFound : [];
    var recurring = !!c.recurring;
    var fields;
    if (kind === 'cancel') fields = ['cancelPath', 'humanContact', 'minTerm'];
    else if (kind === 'signup') fields = ['price', 'recurring', 'minTerm', 'cancelPath'];
    else fields = recurring || c.minTerm ? ['price', 'recurring', 'minTerm', 'cancelPath'] : ['price'];
    // the trial end and the fee to leave show only when the page states them (never as "not stated")
    if (kind !== 'cancel') fields = fields.concat(['trialEnds', 'exitFee'].filter(function (f) { return !!c[f]; }));
    else if (c.exitFee) fields = fields.concat(['exitFee']);
    return fields.map(function (f) {
      var v = c[f];
      if (f === 'price' && !v && c.priceVaries) return { field: f, found: true, value: X.t('x.priceVaries', st.settings.lang), quote: c.priceVaries.quote, missing: false };
      return { field: f, found: !!v, value: v ? X.fmtEntry(f, v, st.settings.lang) : '', quote: v && v.quote,
        missing: !v && (nf.indexOf(f) >= 0 || !(f in c)) };
    }).filter(function (row) { return row.found || row.missing; });
  }

  function showPill(r, kind) {
    var lang = st.settings.lang, h = X.h, doc = document;
    var rows = xrayRows(r, kind);
    var toCheck = rows.filter(function (x) { return !x.found; }).length;
    var sub = X.t('commitQuiet', lang) + (toCheck ? ' ' + X.tn('commitCheck', toCheck, lang) : '');
    var sig = [kind, lang, sub, rows.map(function (x) { return x.field + x.found + x.value; }).join(',')].join('|');
    if (st.pill && st.pill.sig === sig) return;
    var wasOpen = !!(st.pill && st.pill.open);
    hidePill();

    var host = doc.createElement('veto-note');
    host.setAttribute('data-veto-ignore', '');
    claim(host);   // the sensor never reads Veto's own UI (by identity: the attribute alone counts only where pageMarks is on)
    var shadow = host.attachShadow({ mode: 'closed' });
    adoptCss(shadow, doc);
    var details, toggle;
    var lead = kind === 'cancel' ? 'beforeCancel' : kind === 'signup' ? 'beforeSignup' : 'beforePay';

    toggle = h('button', { doc: doc, class: 'toggle', type: 'button', 'aria-expanded': String(wasOpen), on: { click: function () {
      var open = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(open));
      details.hidden = !open;
      if (st.pill) st.pill.open = open;
    } } },
      h('span', { doc: doc, class: 'k', text: 'Veto: ' + X.t('commit.' + kind, lang) }),
      h('span', { doc: doc, class: 's', text: sub }));

    var list = h('ul', { doc: doc }, rows.map(function (row) {
      return h('li', { doc: doc, class: row.found ? 'ok' : 'nf' },
        h('div', { doc: doc, class: 'top' },
          h('span', { doc: doc, class: 'l', text: X.t('x.' + row.field, lang) }),
          row.found ? h('span', { doc: doc, class: 'v', text: row.value || X.t('yes', lang) })
            : h('span', { doc: doc, class: 'v', text: X.t('notFound', lang) })),
        row.quote ? h('span', { doc: doc, class: 'q', text: X.clip(row.quote, 160) }) : null);
    }));

    details = h('div', { doc: doc, class: 'd', hidden: !wasOpen },
      rows.length ? h('p', { doc: doc, text: X.t(lead, lang) }) : null,
      rows.length ? list : null,
      kind === 'cancel' ? h('p', { doc: doc, class: 'tip', text: X.t('cancelTip', lang) }) : null,
      commitButton(kind) ? h('button', { doc: doc, class: 'btn', type: 'button', on: { click: function () { pointAt(kind, shadow); } } },
        X.t('showButton', lang)) : null,
      h('p', { doc: doc, class: 'priv', text: X.t('privacyLine', lang) }));

    var box = h('div', { doc: doc, class: 'box', role: 'region', 'aria-label': 'Veto: ' + X.t('commit.' + kind, lang), lang: lang },
      h('div', { doc: doc, class: 'bar' }, toggle,
        h('button', { doc: doc, class: 'x', type: 'button', 'aria-label': X.t('close', lang), on: { click: function () {
          st.pillClosed.add(pageKey()); hidePill();
        } } }, X.icon('x', { doc: doc, size: 18 }))),
      details);
    shadow.appendChild(box);
    // A polite announcement for screen readers, once per note.
    var live = h('div', { doc: doc, class: 'sr', 'aria-live': 'polite' });
    shadow.appendChild(live);
    ownOp(function () { (doc.body || doc.documentElement).appendChild(host); });
    own.add(host);
    setTimeout(function () { live.textContent = 'Veto. ' + X.t('commit.' + kind, lang) + '. ' + sub; }, 250);
    st.pill = { host: host, sig: sig, open: wasOpen };
  }

  function hidePill() {
    if (!st.pill) return;
    var host = st.pill.host;
    st.pill = null;
    ownOp(function () { if (host.parentNode) host.parentNode.removeChild(host); });
  }

  // Scroll the commit button into view and ring it for a moment. Never focuses or clicks it.
  function commitButton(kind) {
    var sel = 'button,[role="button"],input[type="submit"],input[type="button"],a[href]';
    var list = document.querySelectorAll(sel);
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (isOwn(el)) continue;
      var label = el.getAttribute('aria-label') || el.value || el.textContent || '';
      if (!X.commit.matchButton(label, kind)) continue;
      var b = el.getBoundingClientRect();
      if (b.width > 0 && b.height > 0) return el;
    }
    return null;
  }

  function pointAt(kind, shadow) {
    var target = commitButton(kind);
    if (!target) return;
    var reduce = G.matchMedia && G.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    var old = shadow.querySelector('.ring');
    if (old) old.parentNode.removeChild(old);
    var ring = document.createElement('div');
    ring.className = 'ring';
    var place = function () {
      var b = target.getBoundingClientRect();
      ring.style.left = (b.left - 6) + 'px'; ring.style.top = (b.top - 6) + 'px';
      ring.style.width = (b.width + 12) + 'px'; ring.style.height = (b.height + 12) + 'px';
    };
    // Wait for the smooth scroll to settle (or 1.2 s), then ring the button; the ring follows any later scroll.
    var t0 = now(), last = null, still = 0;
    (function tick() {
      var top = target.getBoundingClientRect().top;
      still = last !== null && Math.abs(top - last) < 0.5 ? still + 1 : 0;
      last = top;
      if (still < 3 && now() - t0 < 1200) { G.requestAnimationFrame(tick); return; }
      place();
      shadow.appendChild(ring);
      G.addEventListener('scroll', place, { capture: true, passive: true });
      setTimeout(function () {
        G.removeEventListener('scroll', place, true);
        if (ring.parentNode) ring.parentNode.removeChild(ring);
      }, 2600);
    })();
  }

  // "Show the examples": outline the parts of the page Veto treats as examples, in the ink colour (red is for real findings).
  function showExamples() {
    var list = [];
    try { list = V.sensor && typeof V.sensor.examples === 'function' ? V.sensor.examples(document.body, { pageMarks: PAGE_MARKS }) : []; } catch (e) { list = []; }
    list = list.filter(function (el) { var b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 && !isOwn(el); }).slice(0, 12);
    if (!list.length) return 0;
    var doc = document;
    var host = doc.createElement('veto-note');
    host.setAttribute('data-veto-ignore', '');
    claim(host);
    var shadow = host.attachShadow({ mode: 'closed' });
    var css = '.ex{position:fixed;pointer-events:none;border:2px dashed #1b1b1b;outline:2px solid #fff;border-radius:3px;z-index:2147483647}';
    try { var sheet = new CSSStyleSheet(); sheet.replaceSync(css); shadow.adoptedStyleSheets = [sheet]; }
    catch (e) { var tag = doc.createElement('style'); tag.textContent = css; shadow.appendChild(tag); }
    var rings = list.map(function (el) { var d = doc.createElement('div'); d.className = 'ex'; shadow.appendChild(d); return { el: el, d: d }; });
    var place = function () {
      rings.forEach(function (r) {
        var b = r.el.getBoundingClientRect();
        r.d.style.left = (b.left - 4) + 'px'; r.d.style.top = (b.top - 4) + 'px';
        r.d.style.width = (b.width + 8) + 'px'; r.d.style.height = (b.height + 8) + 'px';
        r.d.style.display = b.bottom < 0 || b.top > G.innerHeight ? 'none' : '';
      });
    };
    ownOp(function () { (doc.body || doc.documentElement).appendChild(host); });
    own.add(host);
    var reduce = G.matchMedia && G.matchMedia('(prefers-reduced-motion: reduce)').matches;
    try { list[0].scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' }); } catch (e) { /* ignore */ }
    place();
    G.addEventListener('scroll', place, { capture: true, passive: true });
    setTimeout(function () {
      G.removeEventListener('scroll', place, true);
      ownOp(function () { if (host.parentNode) host.parentNode.removeChild(host); });
    }, 6000);
    return list.length;
  }

  // ---------- what the popup gets ----------
  function compact(r) {
    if (!r) return null;
    var e = effective(r);
    return {
      engine: e.engine, lang: e.lang, quotesVerified: e.quotesVerified,
      findings: (e.findings || []).map(function (f) {
        var ev = (f.evidence || [])[0];
        return { pattern: f.pattern, code: f.code, stake: f.stake, severity: f.severity,
          title: f.title, explain: f.explain, ask: f.ask, todo: f.todo || null,
          quote: ev ? X.clip(ev.quote, 240) : '', source: ev ? ev.source : '' };
      }),
      truthGaps: (e.truthGaps || []).map(function (g) {
        return { kind: g.kind, claim: g.claim ? X.clip(g.claim.quote, 200) : '',
          fact: g.fact ? X.clip(g.fact.quote, 280) : '', explain: g.explain };
      }),
      commitment: e.commitment || null,
      pressure: e.pressure || null,
      decision: e.decision || null,
      pauseSkipped: !!(e.decision && e.decision.action === 'pause' && !st.settings.pauseScreen),
      trueCost: e.trueCost || null,
      examples: e.examples ? { count: e.examples.count, codes: (e.examples.codes || []).slice(0, 12), teaches: !!st.teaches } : null
    };
  }

  function summary() {
    var state = !CORE_OK ? 'nocore' : !st.settings.enabled ? 'off' : sitePaused() ? 'paused'
      : st.report ? 'ok' : st.error ? 'error' : 'pending';
    return {
      v: 1, state: state, host: location.hostname, title: String(document.title || '').slice(0, 120),
      error: st.error, ms: Math.round(st.ms * 10) / 10, snapMs: Math.round(st.snapMs * 10) / 10,
      runs: st.runs, auto: st.auto, gap: st.gap, textLen: st.textLen, elCount: st.elCount,
      commit: st.commit && st.commit.kind || null,
      shown: !!st.mount, closed: st.closed.has(pageKey()), hidden: st.hiddenCount || 0, quiet: st.quietCount || 0,
      report: state === 'ok' ? compact(st.report) : null
    };
  }

  function reloadSettings() {
    return S.load().then(function (s) { st.settings = s; return s; });
  }

  api.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || typeof msg.type !== 'string' || msg.type.indexOf('veto:') !== 0) return false;
    if (sender && sender.id && sender.id !== api.runtime.id) return false;
    var key = pageKey();
    if (msg.type === 'veto:selection') {
      // The popup's "Check a message" box: the text the user selected on this page, nothing else.
      var sel = '';
      try { sel = String(document.getSelection ? document.getSelection() : '').trim().slice(0, 5000); } catch (e) { sel = ''; }
      sendResponse({ v: 1, text: sel });
      return false;
    }
    if (msg.type === 'veto:miss') {
      // "Veto missed a trick": the selected words, plus the codes Veto found here. Never text from a form field.
      var picked = '', inField = false;
      try {
        var gs = document.getSelection ? document.getSelection() : null;
        var ae = document.activeElement;
        var fieldSel = 'input,textarea,select,[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"],[role="textbox"]';
        var near = function (n) {
          var el = n && (n.nodeType === 1 ? n : n.parentElement);
          return !!(el && (el.isContentEditable || (el.closest && el.closest(fieldSel))));   // isContentEditable also covers "plaintext-only"
        };
        inField = !!(ae && ((ae.matches && ae.matches(fieldSel)) || ae.isContentEditable)) || !!(gs && (near(gs.anchorNode) || near(gs.focusNode)));
        // a drag that starts and ends outside a field can still sweep across one: any input, textarea or editable node in the range
        if (!inField && gs && gs.rangeCount) {
          var fields = document.querySelectorAll(fieldSel);
          for (var ri = 0; ri < gs.rangeCount && !inField; ri++) {
            var rg = gs.getRangeAt(ri);
            if (near(rg.commonAncestorContainer)) { inField = true; break; }
            for (var fi = 0; fi < fields.length; fi++) { if (rg.intersectsNode(fields[fi])) { inField = true; break; } }
          }
        }
        if (!inField && gs) picked = String(gs).trim().slice(0, 2000);
      } catch (e) { picked = ''; }
      var codes = st.report ? (st.report.findings || []).map(function (f) { return f.code; }) : [];
      sendResponse({ v: 1, text: picked, inField: inField, found: codes, lang: (st.report && st.report.lang) || '', host: location.hostname });
      return false;
    }
    if (msg.type === 'veto:examples') {
      sendResponse({ v: 1, shown: showExamples() });
      return false;
    }
    if (msg.type === 'veto:get') {
      if (!st.report && active()) run('popup');   // asked before the first idle pass: do it now
      sendResponse(summary());
      return false;
    }
    if (msg.type === 'veto:rerun' || msg.type === 'veto:show') {
      reloadSettings().then(function () {
        syncObserver();
        if (msg.type === 'veto:show') { st.closed.delete(key); st.forceCard.add(key); unmount(); }
        if (active()) run('popup'); else teardown();
        sendResponse(summary());
      }, function () { sendResponse(summary()); });
      return true;   // async response
    }
    return false;
  });

  if (api.storage && api.storage.onChanged) {
    api.storage.onChanged.addListener(function (changes, area) {
      if (area !== 'local' || !changes[S.KEY]) return;
      var prev = st.settings;
      st.settings = S.normalize(changes[S.KEY].newValue);
      syncObserver();
      if (!active()) { teardown(); return; }
      var s = st.settings;
      if (prev.lang !== s.lang || prev.minor !== s.minor || prev.country !== s.country || prev.quiet !== s.quiet || prev.pauseScreen !== s.pauseScreen || prev.mode !== s.mode || prev.dock !== s.dock || prev.motion !== s.motion || String(prev.notTricks) !== String(s.notTricks) || !st.report) {
        unmount(); hidePill();
        st.lastRun = -Infinity;
        schedule('settings');
      }
    });
  }

  // Test hook: only when a test page set G.__vetoTest before this file ran (a web page cannot reach this isolated world).
  if (G.__vetoTest && Object.prototype.toString.call(G.__vetoTest) === '[object Object]' && Object.getPrototypeOf(G.__vetoTest) === Object.prototype) {
    G.__vetoTest.content = { pageMarksFor: pageMarksFor, meaningful: meaningful, sweep: sweep, isOwn: isOwn, claim: claim, state: st, pageMarks: PAGE_MARKS,
      mountOrUpdate: mountOrUpdate, onAction: onAction, effective: effective, unmount: unmount };
  }

  // ---------- start: after load, when the main thread is idle, and only once the tab is visible ----------
  function start() {
    if (st.started) return;
    st.started = true;
    observe();
    run('load');
  }
  reloadSettings().then(function () {
    if (!active()) { observe(); return; }
    var go = function () {
      if (document.hidden) {
        var onVis = function () {
          if (document.hidden) return;
          document.removeEventListener('visibilitychange', onVis);
          start();
        };
        document.addEventListener('visibilitychange', onVis);
        return;
      }
      start();
    };
    if (typeof G.requestIdleCallback === 'function') G.requestIdleCallback(go, { timeout: 1500 });
    else setTimeout(go, 200);
  });
})();
