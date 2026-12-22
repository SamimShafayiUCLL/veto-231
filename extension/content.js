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
  if (G.Veto && G.Veto.skip) return;            // a frame too small to show anything (lib/frame.js)
  // Every frame runs its own copy (manifest: all_frames): a payment form inside an iframe is a transaction too, and a page cannot hide
  // one behind a frame. Each frame analyses ITS document only, shows its own card and holds its own pay click; frames never exchange
  // text (a cross-origin frame's words stay in that frame). The toolbar popup talks to the top frame only (see the message listener).
  var IS_TOP = G.top === G.self;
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

  // The sets below are keyed by page state (address + route), and a long single-page session visits thousands of them: each keeps
  // its newest MAX_KEYS entries and forgets the oldest (a dismissed card that old comes back, which is the safe direction).
  var MAX_KEYS = 300;
  function boundedSet(max) {
    var s = new Set(), add = s.add;
    s.add = function (v) { if (s.has(v)) s.delete(v); add.call(s, v); while (s.size > max) s.delete(s.values().next().value); return s; };
    return s;
  }
  function boundedMap(max) {
    var m = new Map(), put = m.set;
    m.set = function (k, v) { if (m.has(k)) m.delete(k); put.call(m, k, v); while (m.size > max) m.delete(m.keys().next().value); return m; };
    return m;
  }
  var st = {
    settings: S.normalize({}),
    report: null, commit: null, error: null,
    ms: 0, snapMs: 0, runs: 0, lastRun: -Infinity, gap: MIN_GAP, auto: true,
    textLen: 0, elCount: 0,
    mount: null, mountBody: null, closed: boundedSet(MAX_KEYS), forceCard: boundedMap(MAX_KEYS), pillClosed: boundedSet(MAX_KEYS),
    pill: null, pillTimer: 0, timer: 0, pendingHidden: false, started: false,
    protection: '', limitHit: false,   // 'lost': the page keeps removing Veto's note (the popup says so); a full "not a trick" list
    hidden: {},        // sites where "Hide" was pressed a short while ago (lib/settings.js)
    asks: true,        // a child frame: it asks for money or data itself (see speaks)
    href: '', incomplete: false, coverage: null, retryTimer: 0, retryMs: 0,
    visitOk: boundedSet(MAX_KEYS)   // "I checked, it's safe here" on one scam sign: this page state, this evidence, this visit, never saved
  };
  var own = new WeakSet();   // nodes Veto itself put in the page: their mutations are not page changes
  var mo = null;

  // Veto's own home: its website, and a local dev server (loopback). Only there does a page's own data-veto-ignore /
  // data-veto-overlay hide anything from the sensor (the showcase marks its own interface that way). On every other site a
  // page could wrap its checkout in the attribute and Veto would never see it. This is not a detection list.
  var VETO_HOME = { origin: 'https://samimshafayiucll.github.io', path: '/veto-231/' };
  // A loopback address is NOT Veto's home: any local application (a dashboard, a dev server of another project, a proxy page) runs
  // there, and it could write the suppression markers too. Loopback is trusted only in an explicit development setup: the test hook
  // that only a test page can set before this file runs (a web page cannot reach this isolated world; see the bottom of this file).
  var DEV_MARKS = !!(G.__vetoTest && Object.prototype.toString.call(G.__vetoTest) === '[object Object]' && Object.getPrototypeOf(G.__vetoTest) === Object.prototype);
  function pageMarksFor(loc, dev) {
    if (!loc) return false;
    var host = String(loc.hostname || '').toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1') return dev === undefined ? DEV_MARKS : !!dev;
    return loc.origin === VETO_HOME.origin && String(loc.pathname || '').indexOf(VETO_HOME.path) === 0;
  }
  var PAGE_MARKS = pageMarksFor(location);

  // ---------- Veto's own website ----------
  // The site explains Veto and marks its own example pages, so a second set of notes on top would only be in the way. There the
  // extension reads as usual but draws nothing, until the visitor asks it to take over an example. It tells that page (and no other)
  // that it is here; see app/companion.js for the other side. Loopback counts only with the test hook, like the marks above.
  var HOME = IS_TOP && (DEV_MARKS ? G.__vetoTest.home === true : pageMarksFor(location, false));
  var homeLive = false;    // the visitor asked the extension to act here as it does on any other site
  function resting() { return HOME && !homeLive; }
  function tellSite() {
    if (!HOME) return;
    var r = st.report, version = '';
    try { version = String(api.runtime.getManifest().version || ''); } catch (e) { /* an old copy after an update */ }
    var says = { v: 1, version: version, state: !st.settings.enabled ? 'off' : active() ? 'on' : 'paused', lang: st.settings.lang, live: homeLive,
      chars: r ? st.textLen : 0, controls: r ? st.elCount : 0, ms: r ? Math.max(1, Math.round(st.ms)) : 0,
      found: r ? (r.findings || []).map(function (f) { return f.code; }) : [], kind: r && st.commit && st.commit.kind || '',
      pause: !!r && effective(r).decision.action === 'pause' && st.settings.pauseScreen };
    try { document.dispatchEvent(new CustomEvent('veto:extension', { detail: JSON.stringify(says) })); } catch (e) { /* the page is going away */ }
  }
  function onSiteAsk(e) {
    var ask = '';
    try { var o = JSON.parse(String(e && e.detail).slice(0, 200)); if (o && o.v === 1) ask = o.ask; } catch (err) { return; }
    if (ask === 'show' || ask === 'quiet') setHomeLive(ask === 'show');
    else if (ask === 'hello') tellSite();
  }
  function setHomeLive(on) {
    homeLive = on;
    if (on) { st.closed.delete(pageKey()); st.pillClosed.delete(pageKey()); }
    if (!on) { unmount(); hidePill(); tellSite(); }
    else if (!active()) tellSite();
    else if (st.started) run('popup');   // look now: the page may have changed in the same moment (before the start: the first look does it)
  }
  function sensorOwns(n) { return !!(V.sensor && typeof V.sensor.owned === 'function' && V.sensor.owned(n)); }
  function claim(el) { if (V.sensor && typeof V.sensor.claim === 'function') V.sensor.claim(el); own.add(el); return el; }

  // One page state: address with its query and #hash route. A single-page checkout that changes route is another page here,
  // so a dismissal or a "checked" made on one order never carries over to the next.
  function pageKey() { return location.origin + location.pathname + location.search + location.hash; }
  function sitePaused() { return S.isPaused(st.settings, location.hostname); }
  // A frame too small to hold a card (an ad slot, a tracking pixel, a like button) is left alone: no work, no overlay.
  function frameOk() { return IS_TOP || (G.innerWidth >= 240 && G.innerHeight >= 120); }
  function active() {
    return CORE_OK && st.settings.enabled && !sitePaused() && !!document.body &&
      document.body.nodeName === 'BODY' && frameOk();
  }
  function now() { return performance.now(); }

  // ---------- own DOM operations: remember what we add, swallow the mutations we cause ----------
  // By identity only (what we added, or a host the sensor made), never by an attribute a page could write itself.
  function isOwn(n) {
    for (var x = n; x; x = x.parentNode || x.host) if (own.has(x) || sensorOwns(x)) return true;
    return false;
  }
  // A change made while fn runs is Veto's own only when it is about nodes Veto explicitly claimed (a host the sensor made, a note we
  // claimed) or happened inside one. Anything else that landed in the same moment (a page script reacting to our change, a node the
  // page added in the same turn) is the page's, and is looked at like every other change.
  function claimed(n) { return own.has(n) || sensorOwns(n); }
  function ownOp(fn) {
    if (mo) { var pre = mo.takeRecords(); if (pre.length && meaningful(pre)) schedule('dom'); }
    try { return fn(); } finally {
      if (mo) {
        var foreign = [];
        mo.takeRecords().forEach(function (r) {
          if (r.type === 'childList') {
            var nodes = [], i;
            for (i = 0; i < r.addedNodes.length; i++) nodes.push(r.addedNodes[i]);
            for (i = 0; i < r.removedNodes.length; i++) nodes.push(r.removedNodes[i]);
            if (nodes.length && nodes.every(claimed)) { for (i = 0; i < r.addedNodes.length; i++) own.add(r.addedNodes[i]); return; }
          }
          if (isOwn(r.target)) return;
          foreign.push(r);
        });
        if (foreign.length && meaningful(foreign)) schedule('dom');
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
  // A countdown that ticks is not a new page. But a total that goes from 10 to 90 is, and so is a stock count that goes from 5 to 4: a
  // digits-only change is noise ONLY when the text is positively a timer (a clock "09:58", a "2h 15m" countdown) and nothing but
  // timer digits moved. A price, a quantity or a count is never noise, however often it changes (the re-check rate and the slow-page
  // fallback bound the cost). A real timer is looked at on its first tick (same text node, or its slot: see slotKey) and ignored
  // after that, for as long as it keeps ticking.
  var TIMER_TOKEN = /\b\d{1,3}:\d{2}(?::\d{2})?\b|\b\d{1,3}\s?(?:d|h|m|s|min|mins|sec|secs|hrs?|hours?|minutes?|seconds?|days?|uur|uren|u|std|stunden?|minuten|sekunden|heures?|jours?|j)\b/gi;
  function stripTimers(s) { return String(s || '').replace(TIMER_TOKEN, '#'); }
  function timerOnly(a, b) {
    a = String(a || ''); b = String(b || '');
    if (a === b) return false;
    if (!/#/.test(stripTimers(a)) || !/#/.test(stripTimers(b))) return false;   // no timer token in it: not a timer
    return stripTimers(a) === stripTimers(b);                                    // and nothing outside the timer tokens changed
  }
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
  // A style attribute that only moves things around (a slider, a ticker, a spinner: transform, position offsets, transitions) does
  // not change what is shown or what can be pressed. Any other property (display, visibility, opacity, size, overflow, colour,
  // clip, position mode, z-index ...) is a change worth a look.
  var STYLE_MOVES = /^(?:-webkit-)?(?:transform|translate|rotate|scale|left|right|top|bottom|inset(?:-[a-z-]+)?|margin(?:-[a-z]+)?|background-position(?:-[xy])?|will-change|cursor|transition(?:-[a-z-]+)?|animation(?:-[a-z-]+)?|scroll-[a-z-]+|--[a-z0-9-]+)$/;
  function styleMap(s) {
    var m = {};
    String(s || '').split(';').forEach(function (d) {
      var i = d.indexOf(':');
      if (i > 0) m[d.slice(0, i).trim().toLowerCase()] = d.slice(i + 1).trim();
    });
    return m;
  }
  function styleOnlyMoves(oldV, newV) {
    if (oldV == null) return false;
    var a = styleMap(oldV), b = styleMap(newV), k;
    for (k in a) if (a[k] !== b[k] && !STYLE_MOVES.test(k)) return false;
    for (k in b) if (!(k in a) && !STYLE_MOVES.test(k)) return false;
    return true;   // nothing changed, or only things that move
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
        if (r.oldValue === r.target.data) continue;   // no net change
        if (!sameButDigits(r.oldValue, r.target.data)) hit = true;
        else if (!timerOnly(r.oldValue, r.target.data)) hit = true;   // digits moved in a price, a count, a quantity: a real change
        else if (!digitsNoise([r.target], t)) hit = true;
        continue;
      }
      if (r.type === 'attributes') {
        if (r.attributeName === 'style' && styleOnlyMoves(r.oldValue, r.target.getAttribute('style'))) continue;   // an animation frame, not a change of what is shown
        hit = true; continue;
      }
      var added = textOf(r.addedNodes), removed = textOf(r.removedNodes);
      if (added !== null && removed !== null) {
        if (added === removed) continue;
        if (!sameButDigits(added, removed)) hit = true;
        else if (!timerOnly(removed, added)) hit = true;
        else if (!digitsNoise([slotKey(r)], t)) hit = true;
        continue;
      }
      if (hit) continue;   // already decided; only the digit-only records above still need to be noted
      var lists = [r.addedNodes, r.removedNodes];
      for (var l = 0; l < 2 && !hit; l++) {
        for (var j = 0; j < lists[l].length; j++) {
          var n = lists[l][j];
          if (claimed(n)) continue;
          if (n.nodeType === 1 && !/^(SCRIPT|STYLE|LINK|META|NOSCRIPT|TEMPLATE)$/.test(n.nodeName)) { hit = true; break; }
          if (n.nodeType === 3 && n.data.trim()) { hit = true; break; }
        }
      }
    }
    return hit;
  }

  // The observer only watches while Veto is on and checking by itself: paused, switched off or slow pages cost nothing.
  // Everything the sensor reads or the engine weighs can change through an attribute: what is shown (class, style, hidden, open,
  // aria-hidden, inert), what a control IS (role, type, aria-*), what it says (aria-label, title, alt, placeholder, value) and what it
  // does now (checked, selected, disabled, aria-checked / -pressed / -selected / -expanded / -disabled).
  var WATCH_ATTRS = ['hidden', 'open', 'checked', 'selected', 'disabled', 'inert', 'class', 'style', 'role', 'type', 'value', 'title', 'alt', 'placeholder',
    'readonly', 'required', 'aria-checked', 'aria-pressed', 'aria-selected', 'aria-expanded', 'aria-hidden', 'aria-disabled', 'aria-current',
    'aria-label', 'aria-labelledby'].concat(HOME ? ['data-veto-ignore'] : []);   // our own site lifts its mark when it hands an example over
  var MO_OPTS = { childList: true, subtree: true, characterData: true, characterDataOldValue: true, attributes: true, attributeOldValue: true, attributeFilter: WATCH_ATTRS };
  var moOn = false;
  var observed = new WeakSet();   // the roots the observer watches: the document, and every open shadow root met so far
  var MAX_SHADOW_ROOTS = 300, MAX_SHADOW_WALK = 40000;
  function syncObserver() {
    if (!mo) return;
    var want = active() && st.auto;
    if (want && !moOn) {
      mo.observe(document.documentElement, MO_OPTS);
      observed = new WeakSet();
      moOn = true;
      observeShadows();
    } else if (!want && moOn) {
      mo.disconnect();
      moOn = false;
    }
  }
  // A MutationObserver does not look into shadow trees: each open root gets its own watch (and its own change listener, since a
  // 'change' event never leaves a shadow tree). New roots are found after every analysis, with a bounded walk of the page.
  function watchRoot(rt) {
    if (!mo || !moOn || !rt || observed.has(rt)) return false;
    observed.add(rt);
    try { mo.observe(rt, MO_OPTS); } catch (e) { return false; }
    try { rt.addEventListener('change', onChange, true); } catch (e) { /* ignore */ }
    return true;
  }
  function observeShadows() {
    if (!moOn || !document.body) return;
    var stack = [document.body], n = 0, roots = 0;
    while (stack.length && n < MAX_SHADOW_WALK && roots < MAX_SHADOW_ROOTS) {
      var node = stack.pop();
      n++;
      if (node.nodeType === 1) {
        var tag = node.nodeName;
        if (tag === 'SCRIPT' || tag === 'STYLE' || claimed(node)) continue;
        if (node.shadowRoot) { watchRoot(node.shadowRoot); roots++; stack.push(node.shadowRoot); }
      }
      var kids = node.children;
      if (kids) for (var i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
    }
  }

  // The change events of a person, and of a page script that dispatches them (a script that sets .checked fires none: the observer
  // and the activation check below catch those). No work once automatic checking is off (slow page): same policy as the observer.
  function onChange(e) {
    if (!active() || !st.auto) return;
    var path = typeof e.composedPath === 'function' ? e.composedPath() : [e.target];
    for (var i = 0; i < path.length; i++) if (own.has(path[i]) || sensorOwns(path[i])) return;
    schedule('input');
  }

  // A consequential activation (press, tap, Enter or Space on a control, a form being sent): whatever changed on the page and is
  // not looked at yet is looked at NOW, before the click does its work and before the sensor decides about a pause. This listener is
  // registered on the window in the capture phase, before the sensor's own hold on the pay click is, so it runs first.
  // Only a control that can commit to something gets that immediate look (the same controls the sensor can hold: a button, a link, a
  // form being sent). Every other press goes the normal, rate-limited way.
  var COMMIT_SEL = 'button,input[type="submit"],input[type="button"],input[type="image"],a[href],[role="button"],[role="link"],[role="menuitem"]';
  function actionable(e, path) {
    if (e.type === 'submit') return true;
    for (var i = 0; i < path.length && i < 40; i++) {
      var el = path[i];
      if (el && el.nodeType === 1 && el.matches && el.matches(COMMIT_SEL)) return true;
    }
    return false;
  }
  // Space and Enter in something a person writes in are typing, not pressing: an editable region (contenteditable, designMode), a text
  // area, a one-line field, a custom text box, open shadow roots included (the path starts at the real target). Enter in a one-line
  // field can still send its form: the browser then makes a click on the submit button and a submit event, and both are looked at.
  var NOT_TYPED = /^(?:button|submit|reset|image|checkbox|radio|range|color|file)$/;
  var TEXT_ROLES = /^(?:textbox|searchbox)$/;
  function typingIn(path) {
    var t = path[0];
    if (!t || t.nodeType !== 1) return false;
    if (t.isContentEditable || (t.ownerDocument && t.ownerDocument.designMode === 'on') || t.nodeName === 'TEXTAREA') return true;
    if (t.nodeName === 'INPUT') return !NOT_TYPED.test(String(t.getAttribute('type') || '').toLowerCase());
    for (var i = 0; i < path.length && i < 40; i++) {
      var el = path[i];
      if (el && el.nodeType === 1 && TEXT_ROLES.test(String(el.getAttribute('role') || '').toLowerCase())) return true;
    }
    return false;
  }
  function onActivate(e) {
    if (!active() || document.hidden) return;
    if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
    var path = typeof e.composedPath === 'function' ? e.composedPath() : [e.target];
    for (var i = 0; i < path.length; i++) if (own.has(path[i]) || sensorOwns(path[i])) return;
    if (e.type === 'keydown' && typingIn(path)) return;
    var moved = checkNav();
    var dirty = !!st.timer || moved;
    if (mo && moOn) { var pend = mo.takeRecords(); if (pend.length && meaningful(pend)) dirty = true; }
    var commits = actionable(e, path);
    // A slow page is not watched (see run): one look at a real press, at most every 5 s
    if (!st.auto && commits && now() - st.lastRun > 5000) dirty = true;
    if (!dirty) return;
    if (commits) run('activate');
    else schedule(moved ? 'nav' : 'dom');
  }

  // A single-page app changes route without loading a new document: the old report, the old card and the old commit moment are
  // about the page that is gone. A new address makes the next look due at once.
  function checkNav() {
    if (st.href === location.href) return false;
    st.href = location.href;
    st.lastRun = -Infinity;
    return true;
  }

  function observe() {
    if (mo || typeof MutationObserver !== 'function') return;
    mo = new MutationObserver(function (records) {
      if (!active() || !st.auto) return;
      var moved = checkNav();
      if (moved || meaningful(records)) schedule(moved ? 'nav' : 'dom');
    });
    syncObserver();
    // Ticking a checkbox changes a property, not an attribute: listen for it directly.
    document.addEventListener('change', onChange, true);
    G.addEventListener('click', onActivate, true);
    G.addEventListener('pointerdown', onActivate, true);
    G.addEventListener('keydown', onActivate, true);
    G.addEventListener('submit', onActivate, true);
    var nav = function () { if (active() && st.auto && checkNav()) schedule('nav'); };
    G.addEventListener('popstate', nav);
    G.addEventListener('hashchange', nav);
    if (G.navigation && typeof G.navigation.addEventListener === 'function') G.navigation.addEventListener('navigatesuccess', nav);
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

  // What the page asks for at the commit moment is read from fields a person can actually use: not a hidden, disabled or
  // zero-size field, not one behind an aria-hidden or inert wrapper (a decorative mock-up, a template left in the page).
  // A page's own tree and each open shadow tree in it are one page: the walks below go through the sensor's composed helpers
  // (querySelectorAll, closest and parentElement all stop at a shadow boundary, so a card field inside a web component was invisible).
  function upOf(n) { var sn = V.sensor; return sn && typeof sn.parentOf === 'function' ? sn.parentOf(n) : n.parentElement; }
  function usable(el) {
    if (!el || !el.isConnected || el.disabled || isOwn(el)) return false;
    try {
      for (var q = el, j = 0; q && q.nodeType === 1 && j < 1000; q = upOf(q), j++) {
        if (q.hasAttribute('hidden') || q.getAttribute('aria-hidden') === 'true' || q.hasAttribute('inert')) return false;
      }
      var b = el.getBoundingClientRect();
      if (!(b.width > 0 && b.height > 0)) return false;
      var cs = G.getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.visibility === 'collapse' || cs.display === 'none' || parseFloat(cs.opacity) === 0) return false;
      for (var p = upOf(el), k = 0; p && p.nodeType === 1 && k < 30; p = upOf(p), k++) if (parseFloat(G.getComputedStyle(p).opacity) === 0) return false;
      return true;
    } catch (e) { return false; }
  }
  function anyUsable(sel) {
    try {
      var list = document.querySelectorAll(sel);
      for (var i = 0; i < list.length && i < 40; i++) if (usable(list[i])) return true;
      // none in the page's own tree: look through the open shadow trees (a checkout built as a web component)
      var sn = V.sensor;
      if (sn && typeof sn.composedElements === 'function' && document.documentElement) {
        var all = sn.composedElements(document.documentElement, 20000).list, seen = 0;
        for (var n = 0; n < all.length && seen < 40; n++) {
          if (all[n].matches && all[n].matches(sel)) { seen++; if (usable(all[n])) return true; }
        }
      }
    } catch (e) { /* bad selector never throws here */ }
    return false;
  }
  function hasPaymentField() {
    return anyUsable('input[autocomplete^="cc-"],input[name*="cardnumber" i],input[name*="card_number" i],input[id*="cardnumber" i],' +
      'input[name*="iban" i],iframe[title*="card" i],iframe[name*="card" i],iframe[title*="payment" i]');
  }

  function hasPasswordField() {
    return anyUsable('input[type="password"]:not([disabled])');
  }

  // ---------- the analysis ----------
  function run(why) {
    if (!active()) { teardown(); return; }
    if (document.hidden && why !== 'popup') { st.pendingHidden = true; return; }
    if (st.timer) { clearTimeout(st.timer); st.timer = 0; }
    var t0 = now();
    st.href = location.href;
    try {
      // a page that was too slow to watch is read in a lighter way (fewer elements, less text) when it is looked at again
      var snap = V.sensor.snapshot(document.body, { url: location.href, title: document.title, pageMarks: PAGE_MARKS, light: !st.auto || why === 'retry' });
      var t1 = now();
      // example regions (a quoted scam SMS, a mock-up, a lesson) are not the page's own controls: the commit moment is read without them
      var split = typeof V.splitExamples === 'function' ? V.splitExamples(snap) : null;
      var outerSnap = split ? split.outer : snap;
      var commit = X.commit ? X.commit.detect(outerSnap, { url: location.href, paymentField: hasPaymentField() }) : null;
      if (commit && commit.kind) X.commit.tag(outerSnap, commit);
      var report = quietGate(dropNotTricks(V.analyze(snap, { useTiny: true, context: { minor: st.settings.minor, agent: false, lang: st.settings.lang || undefined, country: st.settings.country === 'auto' ? undefined : st.settings.country } })), snap, commit);
      st.snapMs = t1 - t0;
      st.report = report;
      st.commit = commit;
      st.asks = IS_TOP || asksHere();
      // "teaches": the page shows examples of tricks and nothing on it asks the person to pay or log in
      st.teaches = !!(report && report.examples && report.kind === 'teaches' && !(commit && commit.kind) && !hasPaymentField() && !hasPasswordField());
      st.textLen = (snap.text || '').length;
      st.elCount = (snap.elements || []).length;
      st.coverage = snap.sensor && snap.sensor.coverage ? snap.sensor.coverage : null;
      st.incomplete = !!(snap.sensor && snap.sensor.incomplete);
      st.error = null;
      st.runs++;
      st.ms = now() - t0;
      render();
      tellSite();
      observeShadows();   // shadow roots the page attached since the last look
    } catch (e) {
      // A failed look is not "nothing found" and not "the old answer still holds": the old report, the old card and the old commit moment
      // are dropped (an open pause stays up: its choice is the person's), and the error is what the popup shows.
      st.error = String((e && e.message) || e).slice(0, 200);
      st.report = null; st.commit = null; st.incomplete = false;
      if (!pauseOpen()) { try { unmount(); hidePill(); } catch (e2) { /* ignore */ } }
    }
    st.lastRun = now();
    // The first pass pays for compiling the engine and the page's first layout, so it does not count.
    // After that, a heavier page gets looked at less often. Two slow passes in a row stop the automatic re-checks, but not for good:
    // Veto looks again after a while (see retryLater), in a lighter way, and goes back to watching if the page has become cheap.
    var cost = st.lastRun - t0;
    if (st.runs > 1 || why === 'retry') {
      st.gap = Math.max(MIN_GAP, Math.round(cost * 40));
      st.slow = cost > SLOW_MS ? (st.slow || 0) + 1 : 0;
      if (why === 'retry') {
        if (cost > SLOW_MS) { st.auto = false; syncObserver(); retryLater(); }
        else { st.auto = true; st.slow = 0; st.retryMs = 0; syncObserver(); }
      } else if (st.slow >= 2 && st.auto) { st.auto = false; syncObserver(); retryLater(); }
    }
  }
  // A slow page is still looked at: later (30 s, then 60 s ... up to 10 min), one light pass; the popup says protection is reduced meanwhile.
  function retryLater() {
    if (st.retryTimer) return;
    st.retryMs = Math.min((st.retryMs || 15000) * 2, 600000);
    st.retryTimer = setTimeout(function () {
      st.retryTimer = 0;
      if (!active() || st.auto) return;
      if (document.hidden) { retryLater(); return; }
      st.auto = true; syncObserver();   // watching again for the duration of this look; run() decides whether it stays
      run('retry');
    }, st.retryMs);
  }

  // ---------- suppression: what is left is judged again ----------
  // Whenever findings are taken out (a site the person marked "not a trick", a scam sign they checked, the quiet mode on a page
  // with nothing at stake) the numbers that came from them must go too: the counts, the pressure, the reasons and the decision are
  // worked out again from what remains, with the engine's own rules (weights, stacking, the safety and under-16 rules). Nothing
  // derived from a removed finding is shown.
  var SEV_WEIGHT = [0, 10, 22, 34];
  var PRESSURE = { countdown: 1, fake_urgency: 1, false_scarcity: 1, social_pressure: 1, confirmshaming: 1, streak_pressure: 1, payment_pressure: 1 };
  var GAP_WEIGHT = 14, STACK_WEIGHT = 20;
  // the engine's reasons are {en,nl,fr,de} objects; they are found again by their English opening words
  var REASON_RE = {
    scam: /^This page looks like a scam/, safety: /^This page asks for money or card/, secrecy: /^You are asked to keep this secret/,
    stacked: /^Several pressure tricks/, minor: /^You said you are under 16/, gaps: /^The big promise/, flag: /^Veto marked things/
  };
  var REASON_FLAG = { en: 'Veto marked things worth a second look. The choice stays yours.', nl: 'Veto heeft dingen aangeduid die een tweede blik waard zijn. De keuze blijft van jou.',
    fr: 'Veto a marqué des points qui méritent un second regard. Le choix reste le vôtre.', de: 'Veto hat Dinge markiert, die einen zweiten Blick wert sind. Die Entscheidung bleibt bei dir.' };
  function rederive(r, findings, gaps) {
    var d = r.decision || {}, minor = !!st.settings.minor;
    var any = findings.length + gaps.length > 0;
    var byCode = {}, stakeSet = {}, points = 0, safety = false, secrecy = false;
    findings.forEach(function (f) {
      byCode[f.code] = f; stakeSet[f.stake] = true;
      points += (SEV_WEIGHT[f.severity] || 0) * (f.stake === 'safety' ? 1.5 : 1);
      if (f.stake === 'safety' && f.severity >= 2) safety = true;
      if (f.code === 'secrecy_request') secrecy = true;
    });
    var members = findings.filter(function (f) { return PRESSURE[f.code]; });
    var stacked = null, memberStakes = {};
    if (r.stacked && members.length >= 2) {
      members.forEach(function (m) { memberStakes[m.stake] = true; });
      stacked = Object.assign({}, r.stacked, { codes: members.map(function (m) { return m.code; }),
        stake: memberStakes.safety ? 'safety' : (memberStakes.money || Object.keys(memberStakes).length > 1) ? 'money' : members[0].stake });
    }
    points += gaps.length * GAP_WEIGHT + (stacked ? STACK_WEIGHT : 0);
    if (gaps.length) stakeSet.money = true;
    points = Math.round(points);
    var level = !any ? 'clear' : (safety || stacked || points >= 40) ? 'high' : 'caution';
    var stakes = ['money', 'data', 'safety', 'attention'].filter(function (x) { return stakeSet[x]; });
    var pressure = Object.assign({}, r.pressure, { score: Math.round(100 * (1 - Math.exp(-points / 150))), points: points, level: level, stacked: !!stacked, stakes: stakes });

    var reasons = [], action = 'allow', secs = 0;
    var reason = function (name) {
      return (d.reasons || []).filter(function (q) { return q && typeof q.en === 'string' && REASON_RE[name].test(q.en); })[0] || null;
    };
    var push = function (x) { if (x && reasons.indexOf(x) < 0) reasons.push(x); };
    if (any) {
      action = 'flag';
      if (safety) {
        action = 'pause'; secs = 60;
        var name = secrecy && !byCode.payment_pressure && !byCode.impersonation && !byCode.scam_signs ? 'secrecy'
          : byCode.scam_signs && !byCode.payment_pressure && !byCode.impersonation ? 'scam' : 'safety';
        var first = reason(name) || reason('safety') || reason('scam') || reason('secrecy');
        push(first);
        if (secrecy && first !== reason('secrecy')) push(reason('secrecy'));
      }
      if (stacked) {
        var moneyOnly = Object.keys(memberStakes).length === 1 && memberStakes.money;
        action = 'pause'; secs = Math.max(secs, moneyOnly && !minor ? 30 : 60);
        push(reason('stacked'));
      }
      // under 16, one pressure trick at a paying moment is enough; the paying moment is what the engine saw (a stack, a minor pause, a price)
      var moneyMoment = !!(r.stacked || reason('minor') || (r.commitment && r.commitment.price));
      if (minor && action !== 'pause' && moneyMoment) {
        var pressured = findings.some(function (f) { return PRESSURE[f.code] && f.severity >= 2; });
        if (pressured || byCode.odd_bundles || byCode.preticked_addon) { action = 'pause'; secs = 30; }
      }
      if (minor && action === 'pause') { push(reason('minor')); secs = Math.min(secs, 20); }
      if (gaps.length) push(reason('gaps'));
      if (!reasons.length) reasons.push(reason('flag') || REASON_FLAG);
    }
    var help = (d.help || []).filter(function (h) {
      if (!any) return false;
      if (!safety && !secrecy && h && (h.role === 'report' || h.role === 'child' || /^(?:report_|csirt|emergency)/.test(String(h.id || '')))) return false;
      if (!safety && !minor && h && (h.role === 'consumer' || /^ecc/.test(String(h.id || '')))) return false;
      return true;
    });
    var decision = Object.assign({}, d, { action: action, pauseSeconds: secs, reasons: reasons, help: help });
    if (!any) { delete decision.report; delete decision.country; }
    var out = Object.assign({}, r, { findings: findings, truthGaps: gaps, pressure: pressure, decision: decision, stacked: stacked,
      counts: { tricks: findings.length, gaps: gaps.length, total: findings.length + gaps.length } });
    if (!byCode.virtual_currency && !byCode.odd_bundles) { out.trueCost = null; out.gameMoney = null; }
    return out;
  }

  // Findings the person marked "not a trick" on this site are left out (the count stays visible in the popup). "Checked, it is safe"
  // on a scam sign is for that one sign, as worded now, on this page state, this visit.
  function evKey(f) { return String(((f.evidence || []).map(function (e) { return e && e.quote; }).join('~') || '').toLowerCase().replace(/\s+/g, ' ').slice(0, 300)); }
  function dropNotTricks(r) {
    st.hiddenCount = 0;
    if (!r || (!st.settings.notTricks.length && !st.visitOk.size)) return r;
    var host = location.hostname, key = pageKey();
    var keep = (r.findings || []).filter(function (f) {
      if (st.visitOk.has(key + '|' + f.code + '|' + evKey(f))) return false;
      return f.stake === 'safety' || !S.isNotTrick(st.settings, host, f.code);   // a scam sign is never hidden for a whole site
    });
    st.hiddenCount = (r.findings || []).length - keep.length;
    return st.hiddenCount ? rederive(r, keep, r.truthGaps || []) : r;
  }

  // Auto-quiet. A calendar, a school portal or a mail box says "deadline", "last day" or "only 3 places left" all
  // the time, and none of it is a sales trick: there is nothing to buy. So the money tricks (hurry, extras, fees,
  // hard to leave) only count on a page with something at stake: a price, a payment field, a buy, sign-up or cancel
  // step, or game money. Cookie and data choices, scam signs and attention traps count everywhere. No site lists.
  // A price is read by the engine (every EU currency and number format): its own price elements and facts first, then its parser on
  // the whole text. Recurring wording without an amount ("per month") is the only thing read here.
  var RE_RECURRING = /\b(?:per|a|\/)\s?(?:month|maand|mois|year|jaar|an)\b|\b(?:pro|je)\s(?:monat|jahr)\b|\bmonatlich\b|\bjährlich\b|\bp\/m\b/i;
  function hasStakes(snap, commit, findings, report) {
    if (commit && commit.kind) return true;
    if (hasPaymentField()) return true;
    if (findings.some(function (f) { return f.stake === 'safety' || f.code === 'virtual_currency' || f.code === 'odd_bundles'; })) return true;
    if (report && report.commitment && (report.commitment.price || report.commitment.priceVaries)) return true;
    if (report && report.trueCost) return true;
    if ((snap.elements || []).some(function (e) { return e && e.role === 'price'; })) return true;
    var text = String(snap.text || '');
    var U = V.util;
    if (U && typeof U.parsePrice === 'function') { try { if (U.parsePrice(text)) return true; } catch (e) { /* fall through */ } }
    return RE_RECURRING.test(text);
  }
  function findingsSig(r) { return (r.findings || []).map(function (f) { return f.code + ':' + evKey(f); }).sort().join('|'); }
  function quietGate(r, snap, commit) {
    st.quietCount = 0;
    if (!r || !st.settings.quiet) return r;
    // "Show warnings anyway" is for the findings that were on the page when the person asked, not for ever
    if (st.forceNext) { st.forceNext = false; st.forceCard.set(pageKey(), findingsSig(r)); return r; }
    var forced = st.forceCard.get(pageKey());
    if (forced !== undefined && forced === findingsSig(r)) return r;
    var all = r.findings || [];
    if (hasStakes(snap, commit, all, r)) return r;
    var keep = all.filter(function (f) { return f.stake !== 'money'; });
    st.quietCount = all.length - keep.length + (r.truthGaps || []).length;
    if (!st.quietCount) return r;
    var out = rederive(r, keep, []);
    // what is left (data, attention) never pauses a page that asks for nothing
    if (out.decision.action === 'pause') out.decision = Object.assign({}, out.decision, { action: 'flag', pauseSeconds: 0, reasons: [REASON_FLAG] });
    return out;
  }

  function effective(r) {
    var d = r.decision || { action: 'allow', pauseSeconds: 0, reasons: [], help: [] };
    var action = d.action === 'block' ? 'pause' : d.action;   // people are never blocked; agents are
    var secs = d.pauseSeconds || 0;
    // Whether a step is held again is the sensor's call, per step (see transaction fingerprint in veto-sensor.js): a choice made on
    // one step, one order or one sign never switches the pause off for the page.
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
    if (resting()) { unmount(); hidePill(); return; }
    var key = pageKey();
    // An open pause is never taken down by a rescan: it gets the new words (and starts over if the step changed), even when
    // the rescan found nothing any more. Only the person's choice, or switching Veto off, closes it.
    if (pauseOpen()) { hidePill(); mountOrUpdate(effective(r)); return; }
    if (!speaks(r)) { unmount(); hidePill(); return; }
    if (foundSomething(r)) {
      hidePill();
      mountOrUpdate(effective(r));   // a closed card stays in the sensor's quiet mode, so the pause still arms
    } else {
      unmount();
      var kind = st.commit && (st.commit.kind || (st.commit.cart && hasCatch(r) ? 'pay' : null));
      if (!foundSomething(r) && kind && !st.pillClosed.has(key)) showPill(r, kind);
      else hidePill();
    }
  }

  // ---------- embedded frames ----------
  // An advert or a widget in a frame is not the page: a child frame shows something only when it asks for money or data itself (a card
  // or account field, a password, a personal-data field, a pay, order or subscribe button in a form) or when it shows a scam sign.
  var DATA_FIELDS = 'input[type="password"],input[type="email"],input[type="tel"],input[autocomplete*="name"],input[autocomplete*="address"],' +
    'input[autocomplete*="email"],input[autocomplete^="tel"],input[autocomplete^="cc-"],input[autocomplete^="bday"],input[autocomplete="one-time-code"],' +
    'input[name*="mail" i],input[name*="phone" i],input[name*="iban" i],input[name*="address" i],input[name*="birth" i],input[name*="postcode" i]';
  var FORM_BUTTONS = 'form button,form input[type="submit"],form input[type="image"],form input[type="button"],form [role="button"],button[form],input[type="submit"][form]';
  var BUTTONS = 'button,input[type="submit"],input[type="image"],input[type="button"],[role="button"]';
  var CHOICES = 'input[type="radio"],input[type="checkbox"],input[type="number"],select';
  var RE_ORDER = /^(?:order|donate|doneer|bestel|commander|spenden)\b/;
  // A pay, order or subscribe button counts inside a form, or beside something to choose (a checkout without a form element);
  // a lone "buy now" with neither is what an advert looks like.
  function asksHere() {
    if (hasPaymentField() || anyUsable(DATA_FIELDS)) return true;
    var list = Array.prototype.slice.call(document.querySelectorAll(BUTTONS), 0, 100), sn = V.sensor, choices = null;
    if (!list.length && sn && typeof sn.composedElements === 'function' && document.documentElement) {
      list = sn.composedElements(document.documentElement, 5000).list.filter(function (e) { return e.matches(BUTTONS); }).slice(0, 100);
    }
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      var label = String((el.textContent || '').trim() || el.value || el.getAttribute('aria-label') || '').slice(0, 80);
      if (!X.commit || !(X.commit.matchButton(label, 'pay') || X.commit.matchButton(label, 'signup') || RE_ORDER.test(X.commit.norm(label))) || !usable(el)) continue;
      if (el.matches(FORM_BUTTONS)) return true;
      if (choices === null) choices = anyUsable(CHOICES);
      if (choices) return true;
    }
    return false;
  }
  function hasSafety(r) { return (r.findings || []).some(function (f) { return f.stake === 'safety'; }); }
  function speaks(r) { return IS_TOP || st.asks || hasSafety(r); }

  // "Hide" a moment ago on this site: the card starts closed up. A scam sign or an armed pause opens in full all the same.
  function startsCollapsed(eff) {
    if (HOME || !S.hidden || !S.hidden.has(st.hidden, location.hostname)) return false;
    return !hasSafety(eff) && !(eff.decision.action === 'pause' && st.settings.pauseScreen);
  }
  function remember(on) {
    if (!S.hidden || HOME) return;
    if (on) st.hidden[S.hostKey(location.hostname)] = Date.now(); else delete st.hidden[S.hostKey(location.hostname)];
    S.hidden.set(location.hostname, on);
  }

  function optionsFor(mode, eff) {
    var s = st.settings;
    // url: the address the card talks about follows the page (a single-page app changes it without a new document)
    return { lang: s.lang, mode: mode, minor: s.minor, skipPause: !s.pauseScreen, corner: s.dock, calm: !s.motion, onAction: onAction, url: location.href,
      closeLabel: X.t('close', s.lang), startCollapsed: startsCollapsed(eff) };
  }
  function mountOrUpdate(eff) {
    var s = st.settings;
    var mode = st.closed.has(pageKey()) ? 'none' : modeFor(eff);   // closing the card hides it; it does not switch the pause off
    // the page swapped its <body> (or Veto's note lost its place for good): the old mount is gone, start a fresh one
    if (st.mount && st.mountBody !== document.body) unmount();
    if (st.mount) {
      // every setting the sensor can change live goes through update(): a settings change never rebuilds (or loses) an open pause
      try { ownOp(function () { st.mount.update(eff, optionsFor(mode, eff)); }); } catch (e) { st.error = String(e && e.message || e); }
      return;
    }
    try {
      st.mount = ownOp(function () {
        return V.sensor.mount(document.body, eff, {
          lang: s.lang, mode: mode, minor: s.minor, float: true, dismiss: true, corner: s.dock, calm: !s.motion, pageMarks: PAGE_MARKS,
          closedShadow: true,   // host.shadowRoot is null: a page script cannot relabel the card's buttons (also on Veto's own site; harmless there)
          closeLabel: X.t('close', s.lang), startCollapsed: startsCollapsed(eff),
          skipPause: !s.pauseScreen, commit: st.commit && st.commit.kind, onAction: onAction
        });
      });
      st.mountBody = document.body;
    } catch (e) { st.mount = null; st.error = String(e && e.message || e); }
  }
  // Is the sensor's pause sheet open right now? (An armed pause is not: it opens on the pay click.)
  function pauseOpen() {
    try { return !!(st.mount && typeof st.mount.pauseState === 'function' && st.mount.pauseState().open); } catch (e) { return false; }
  }

  // The sensor tells us what the person chose. Accept a string or { type } / { action }.
  // A pause is the sensor's: it binds each choice to one step and asks again when the step changes. What is kept here is only
  // what is about the page as a whole, and never a "skip the pause" switch.
  function onAction(a) {
    var type = String(typeof a === 'string' ? a : (a && (a.type || a.action || a.id)) || '').toLowerCase();
    var key = pageKey();
    if (type === 'protection-lost') { st.protection = 'lost'; return; }
    if (type === 'protection-restored') { st.protection = ''; return; }
    if (type === 'checked-safe') {
      var cc = a && typeof a.code === 'string' && /^[a-z_]{2,40}$/.test(a.code) ? a.code : '';
      var cf = cc && st.report ? (st.report.findings || []).filter(function (f) { return f.code === cc; })[0] : null;
      if (cf) { st.visitOk.add(key + '|' + cc + '|' + evKey(cf)); run('popup'); }   // that sign only; everything else is judged again
      return;
    }
    if (type === 'not-a-trick') {
      var code = a && typeof a.code === 'string' && /^[a-z_]{2,40}$/.test(a.code) ? a.code : '';
      if (code) {
        logFalseAlarm(code);   // only when the person switched the feedback log on; the log itself checks
        var saved;
        try { saved = S.save(S.withNotTrick(st.settings, location.hostname, code, true)); } catch (e) { saved = Promise.reject(e); }   // the storage listener re-checks the page
        saved.then(function () { st.limitHit = false; }, function (err) { if (err && err.code === 'limit') st.limitHit = true; });
      }
      return;
    }
    if (type === 'collapse') { remember(!!(a && a.collapsed)); return; }   // "Hide" / "Show" on the card
    if (/^(?:close|dismiss|hide)$/.test(type)) {   // the card only: it goes quiet, the pause stays armed
      if (type === 'close') remember(true);
      st.closed.add(key);
      setTimeout(function () { if (st.report && active()) render(); }, 0);
    }
    // 'back', 'continue', 'held', 'changed', 'replay-failed': the sensor owns them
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
    st.mount = null; st.mountBody = null;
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
    if (st.retryTimer) { clearTimeout(st.retryTimer); st.retryTimer = 0; }
    unmount();
    hidePill();
    sweep();
    st.report = null; st.commit = null;
    tellSite();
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
    '@media (max-width:480px){.box{width:calc(100vw - 32px)}}',
    '@media print{.box,.sr,.ring{display:none!important}}'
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

  // The note's and the overlay's host is an ordinary <div>, never a custom element name: a page that registers its own element
  // (customElements.define) cannot take it over or break its creation. Inline !important styles beat every page stylesheet, and
  // they are written again whenever the note is looked at, so page CSS or a script cannot hide, move or squash it for long.
  var HOST_PINS = [['display', 'block'], ['visibility', 'visible'], ['opacity', '1'], ['transform', 'none'], ['translate', 'none'], ['rotate', 'none'],
    ['scale', 'none'], ['clip-path', 'none'], ['clip', 'auto'], ['filter', 'none'], ['backdrop-filter', 'none'], ['mask', 'none'], ['contain', 'none'],
    ['content-visibility', 'visible'], ['float', 'none'], ['mix-blend-mode', 'normal'], ['isolation', 'isolate'], ['margin', '0'], ['padding', '0'],
    ['border', '0'], ['max-width', 'none'], ['max-height', 'none'], ['direction', 'ltr'], ['writing-mode', 'horizontal-tb'], ['zoom', '1'], ['position', 'fixed']];
  function pinHost(host, extra) {
    var hs = host.style, all = HOST_PINS.concat(extra || []);
    for (var i = 0; i < all.length; i++) {
      if (hs.getPropertyValue(all[i][0]) !== all[i][1] || hs.getPropertyPriority(all[i][0]) !== 'important') hs.setProperty(all[i][0], all[i][1], 'important');
    }
  }
  var PILL_PINS = [['z-index', '2147483646'], ['width', 'auto'], ['height', 'auto'], ['pointer-events', 'auto']];
  // where the note stands: the person's corner (auto: bottom right), moved off a fixed bar or a control (sensor: clearSpot)
  function pillPins(spot) {
    var s = spot || { v: 'b', h: 'r', off: 16 };
    return PILL_PINS.concat([['bottom', s.v === 'b' ? s.off + 'px' : 'auto'], ['top', s.v === 't' ? s.off + 'px' : 'auto'],
      ['right', s.h === 'r' ? '16px' : 'auto'], ['left', s.h === 'l' ? '16px' : 'auto']]);
  }
  function fitPill(barsOnly) {
    var p = st.pill;
    if (!p || !V.sensor || typeof V.sensor.clearSpot !== 'function') return;
    var b = p.host.getBoundingClientRect();
    if (!(b.width > 0 && b.height > 0)) return;
    var corner = st.settings.dock === 'auto' ? 'br' : st.settings.dock;
    p.spot = V.sensor.clearSpot(G, { width: b.width, height: b.height, corner: corner, current: p.spot, barsOnly: barsOnly });
    ownOp(function () { pinHost(p.host, pillPins(p.spot)); });
  }
  var pillScroll = 0;
  function onPillScroll() {   // once scrolling has stopped, not on every frame
    if (pillScroll) clearTimeout(pillScroll);
    pillScroll = setTimeout(function () { pillScroll = 0; fitPill(); }, 200);
  }
  function onPillResize() { if (st.pill) { st.pill.spot = null; fitPill(); } }
  var EX_PINS = [['z-index', '2147483647'], ['top', '0px'], ['left', '0px'], ['width', '0px'], ['height', '0px'], ['pointer-events', 'none']];
  function plainHost(doc) {
    var host = doc.createElement('div');
    host.setAttribute('data-veto-ignore', '');
    claim(host);   // the sensor never reads Veto's own UI (by identity: the attribute alone counts only where pageMarks is on)
    return host;
  }
  function placeFor() { var b = document.body; return b && b.nodeName === 'BODY' && b.isConnected ? b : document.documentElement; }
  function hostIntact(host) {
    return !!host && host.isConnected && host.parentNode === placeFor();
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
    if (r.unread) rows = rows.filter(function (x) { return x.found; });   // "not stated" would be a guess on a page Veto could not read
    var toCheck = rows.filter(function (x) { return !x.found; }).length;
    var unread = r.unread && globalThis.Veto.UNREAD && globalThis.Veto.UNREAD[r.unread.why];
    var sub = (unread ? X.pick(unread.title, lang) + '.' : X.t('commitQuiet', lang)) + (toCheck && !unread ? ' ' + X.tn('commitCheck', toCheck, lang) : '');
    // everything the note draws: the rows with their values AND quotes, and which page control "Show me" points at
    var sig = [kind, lang, sub, rows.map(function (x) { return x.field + x.found + x.value + '\u0001' + (x.quote || ''); }).join('\u0002'), identOf(commitButton(kind))].join('|');
    // same note: unchanged words must not stop it from coming back when the page took it away or hid it
    if (st.pill && st.pill.sig === sig) { restorePill(); return; }
    var wasOpen = !!(st.pill && st.pill.open);
    hidePill();

    var host = plainHost(doc);
    pinHost(host, pillPins());
    var shadow = host.attachShadow({ mode: 'closed' });
    adoptCss(shadow, doc);
    var details, toggle;
    var lead = kind === 'cancel' ? 'beforeCancel' : kind === 'signup' ? 'beforeSignup' : 'beforePay';

    toggle = h('button', { doc: doc, class: 'toggle', type: 'button', 'aria-expanded': String(wasOpen), on: { click: function () {
      var open = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(open));
      details.hidden = !open;
      if (st.pill) { st.pill.open = open; fitPill(open); }   // opened by the person: it moves only if it must
    } } },
      h('span', { doc: doc, class: 'k', text: 'Veto' + X.colon(lang) + X.t('commit.' + kind, lang) }),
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

    var box = h('div', { doc: doc, class: 'box', role: 'region', 'aria-label': 'Veto' + X.colon(lang) + X.t('commit.' + kind, lang), lang: lang },
      h('div', { doc: doc, class: 'bar' }, toggle,
        h('button', { doc: doc, class: 'x', type: 'button', 'aria-label': X.t('close', lang), on: { click: function () {
          st.pillClosed.add(pageKey()); hidePill();
        } } }, X.icon('x', { doc: doc, size: 18 }))),
      details);
    shadow.appendChild(box);
    // A polite announcement for screen readers, once per note.
    var live = h('div', { doc: doc, class: 'sr', 'aria-live': 'polite' });
    shadow.appendChild(live);
    ownOp(function () { placeFor().appendChild(host); });
    own.add(host);
    setTimeout(function () { live.textContent = 'Veto. ' + X.t('commit.' + kind, lang) + '. ' + sub; }, 250);
    st.pill = { host: host, sig: sig, open: wasOpen, spot: null };
    fitPill();
    G.addEventListener('scroll', onPillScroll, { capture: true, passive: true });
    G.addEventListener('resize', onPillResize);
    if (!st.pillTimer) st.pillTimer = setInterval(restorePill, 2000);   // a page that removes or hides the note does not keep it away
  }
  // Put the note back where it belongs and make it visible again (page script or CSS may have moved, hidden or removed it).
  function restorePill() {
    var p = st.pill;
    if (!p) return;
    ownOp(function () {
      if (!hostIntact(p.host)) placeFor().appendChild(p.host);
      pinHost(p.host, pillPins(p.spot));
    });
    fitPill(p.open);   // a bar the page slid in later
  }

  function hidePill() {
    if (st.pillTimer) { clearInterval(st.pillTimer); st.pillTimer = 0; }
    if (!st.pill) return;
    var host = st.pill.host;
    st.pill = null;
    G.removeEventListener('scroll', onPillScroll, true);
    G.removeEventListener('resize', onPillResize);
    if (pillScroll) { clearTimeout(pillScroll); pillScroll = 0; }
    ownOp(function () { if (host.parentNode) host.parentNode.removeChild(host); });
  }

  // Scroll the commit button into view and ring it for a moment. Never focuses or clicks it.
  // The control the note points at is the one the analysis itself verified (the snapshot's own element for the commit moment), as long
  // as it is still in the page and usable. Only without one is the page searched again, by what the person SEES on the control (its
  // visible words first; its value or accessible name only when it shows no words), among controls that are really on screen.
  var identMap = new WeakMap(), identN = 0;
  function identOf(el) { if (!el) return '-'; var n = identMap.get(el); if (!n) { n = ++identN; identMap.set(el, n); } return String(n); }
  function commitButton(kind) {
    var ids = st.commit && st.commit.kind === kind && st.commit.elementIds || [];
    for (var k = 0; k < ids.length; k++) {
      var known = V.sensor && typeof V.sensor.elementOf === 'function' ? V.sensor.elementOf(document.body, ids[k]) : null;
      if (known && usable(known)) return known;
    }
    var sel = 'button,[role="button"],input[type="submit"],input[type="button"],a[href]';
    var list = document.querySelectorAll(sel);
    for (var i = 0; i < list.length && i < 2000; i++) {
      var el = list[i];
      if (isOwn(el) || !usable(el)) continue;
      var label = (el.textContent || '').replace(/\s+/g, ' ').trim() || el.value || el.getAttribute('aria-label') || '';
      if (!X.commit.matchButton(label, kind)) continue;
      return el;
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
    var host = plainHost(doc);
    pinHost(host, EX_PINS);
    var shadow = host.attachShadow({ mode: 'closed' });
    var css = '.ex{position:fixed;pointer-events:none;border:2px dashed #1b1b1b;outline:2px solid #fff;border-radius:3px;z-index:2147483647}@media print{.ex{display:none!important}}';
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
    ownOp(function () { placeFor().appendChild(host); });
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
      unread: e.unread || null,
      examples: e.examples ? { count: e.examples.count, codes: (e.examples.codes || []).slice(0, 12), teaches: !!st.teaches } : null
    };
  }

  function degradedNow() {
    var d = [];
    if (!st.auto) d.push('slow');
    if (st.incomplete) d.push('partial');
    if (st.report && foundSomething(st.report) && !st.mount && !resting()) d.push('render');
    return d;
  }
  // Changes the observer has seen (or would deliver in a moment) that no analysis has looked at yet, or a new address.
  function pendingChange() {
    var dirty = !!st.timer || checkNav();
    if (mo && moOn) { var pend = mo.takeRecords(); if (pend.length && meaningful(pend)) dirty = true; }
    return dirty;
  }
  // The words the person selected, never from a form field, a text area or an editable region (also not a drag that sweeps across one).
  function readSelection(max) {
    var picked = '', inField = false, total = 0;
    try {
      var gs = document.getSelection ? document.getSelection() : null;
      var ae = document.activeElement;
      var fieldSel = 'input,textarea,select,[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"],[role="textbox"],[role="searchbox"]';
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
      if (!inField && gs) { var whole = String(gs).trim(); total = whole.length; picked = whole.slice(0, max); }   // total: the real length, so the popup can say what was left out
    } catch (e) { picked = ''; total = 0; }
    return { text: picked, inField: inField, total: total };
  }

  function summary() {
    var state = !CORE_OK ? 'nocore' : !st.settings.enabled ? 'off' : sitePaused() ? 'paused'
      : st.report ? 'ok' : st.error ? 'error' : 'pending';
    return {
      v: 1, state: state, host: location.hostname, title: String(document.title || '').slice(0, 120),
      error: st.error, ms: Math.round(st.ms * 10) / 10, snapMs: Math.round(st.snapMs * 10) / 10,
      runs: st.runs, auto: st.auto, gap: st.gap, textLen: st.textLen, elCount: st.elCount,
      commit: st.commit && st.commit.kind || null,
      shown: !!st.mount && !st.closed.has(pageKey()), closed: st.closed.has(pageKey()), hidden: st.hiddenCount || 0, quiet: st.quietCount || 0,
      protection: (st.protection === 'lost' || (st.mount && typeof st.mount.hostState === 'function' && st.mount.hostState().gaveUp)) ? 'lost' : '', limitHit: !!st.limitHit,
      // Reduced protection, said plainly: 'slow' (the page is too heavy to watch for changes: it is looked at again from time to time and
      // when a button is pressed), 'partial' (a limit left part of the page unread), 'render' (a finding exists but its card could not be
      // drawn on the page: the pause cannot hold the pay click either).
      degraded: degradedNow(), rendered: !(state === 'ok' && foundSomething(st.report) && !st.mount && !resting()),
      omitted: st.coverage ? (st.coverage.omitted || 0) : 0, frame: IS_TOP ? 'top' : 'child', frames: framesSpeaking(),
      report: state === 'ok' ? compact(st.report) : null
    };
  }

  // Embedded frames that show something of their own. Frames never exchange text; when the popup asks, each such frame tells the top
  // frame only that it is there. A count for the popup, nothing else.
  var frameSeen = boundedMap(100);
  function framesSpeaking() {
    var n = 0;
    frameSeen.forEach(function (at) { if (now() - at < 3000) n++; });
    return n;
  }
  function tellTop() {
    if (!IS_TOP && (st.mount || st.pill) && foundSomething(st.report)) { try { G.top.postMessage({ veto: 'frame' }, '*'); } catch (e) { /* ignore */ } }
  }
  if (IS_TOP) G.addEventListener('message', function (e) {
    if (e && e.data && e.data.veto === 'frame' && e.source && e.source !== G) frameSeen.set(e.source, now());
  });
  // the answer for the popup: at once, or after the moment the frames need to speak up
  function answer(sendResponse) {
    if (!(G.length > 0)) { sendResponse(summary()); return false; }
    setTimeout(function () { sendResponse(summary()); }, 120);
    return true;
  }

  function reloadSettings() {
    return S.load().then(function (s) {
      st.settings = s;
      if (!S.hidden) return s;
      if (!s.enabled) return S.hidden.clear().then(function () { st.hidden = {}; return s; });
      return S.hidden.load().then(function (map) { st.hidden = map; return s; });
    });
  }

  api.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || typeof msg.type !== 'string' || msg.type.indexOf('veto:') !== 0) return false;
    if (sender && sender.id && sender.id !== api.runtime.id) return false;
    if (!IS_TOP) {   // the toolbar popup talks to the top frame; a frame keeps its own card and its own pause
      if (msg.type === 'veto:get') tellTop();
      return false;
    }
    var key = pageKey();
    if (msg.type === 'veto:selection') {
      // The popup's "Check a message" box. The page's text is read only when the person asks for it (explicit: true, from a button
      // they pressed), only while Veto is on for this page, and never from a field: opening the popup alone reads nothing.
      var sel = '', selTotal = 0;
      if (msg.explicit === true && active()) { var rs = readSelection(8000); sel = rs.inField ? '' : rs.text; selTotal = rs.inField ? 0 : Math.max(rs.total || 0, sel.length); }   // 8000 = the message checker's own limit
      sendResponse({ v: 1, text: sel, total: selTotal });
      return false;
    }
    if (msg.type === 'veto:miss') {
      // "Veto missed a trick": the selected words, plus the codes Veto found here. Never text from a form field.
      var rm = readSelection(2000), picked = rm.text, inField = rm.inField;
      var codes = st.report ? (st.report.findings || []).map(function (f) { return f.code; }) : [];
      sendResponse({ v: 1, text: picked, inField: inField, found: codes, lang: (st.report && st.report.lang) || '', host: location.hostname });
      return false;
    }
    if (msg.type === 'veto:examples') {
      sendResponse({ v: 1, shown: showExamples() });
      return false;
    }
    if (msg.type === 'veto:get') {
      // asked before the first idle pass, or with a change pending that the person would otherwise not see answered: look now
      if (active() && (!st.report || pendingChange())) run('popup');
      return answer(sendResponse);
    }
    if (msg.type === 'veto:rerun' || msg.type === 'veto:show') {
      reloadSettings().then(function () {
        syncObserver();
        if (msg.type === 'veto:show') { st.closed.delete(key); st.forceNext = true; if (HOME) homeLive = true; }
        if (active()) run('popup'); else teardown();
        sendResponse(summary());
      }, function () { sendResponse(summary()); });
      return true;   // async response
    }
    return false;
  });

  if (api.storage && api.storage.onChanged) {
    api.storage.onChanged.addListener(function (changes, area) {
      if (area === 'local' && S.hidden && changes[S.hidden.KEY]) st.hidden = changes[S.hidden.KEY].newValue || {};
      if (area !== 'local' || !changes[S.KEY]) return;
      var prev = st.settings;
      st.settings = S.normalize(changes[S.KEY].newValue);
      syncObserver();
      if (!active()) { teardown(); return; }
      if (!mo) return;   // not listening yet: a look now would mount before Veto's own listeners; start() reads the newest settings
      var s = st.settings;
      if (prev.lang !== s.lang || prev.minor !== s.minor || prev.country !== s.country || prev.quiet !== s.quiet || prev.pauseScreen !== s.pauseScreen || prev.mode !== s.mode || prev.dock !== s.dock || prev.motion !== s.motion || String(prev.notTricks) !== String(s.notTricks) || !st.report) {
        if (!pauseOpen()) { unmount(); hidePill(); }   // an open pause is never dropped for a settings change: it is updated in place
        st.lastRun = -Infinity;
        schedule('settings');
      }
    });
  }

  // Test hook: only when a test page set G.__vetoTest before this file ran (a web page cannot reach this isolated world).
  if (G.__vetoTest && Object.prototype.toString.call(G.__vetoTest) === '[object Object]' && Object.getPrototypeOf(G.__vetoTest) === Object.prototype) {
    G.__vetoTest.content = { pageMarksFor: pageMarksFor, meaningful: meaningful, sweep: sweep, isOwn: isOwn, claim: claim, state: st, pageMarks: PAGE_MARKS,
      mountOrUpdate: mountOrUpdate, onAction: onAction, effective: effective, unmount: unmount, render: render, rederive: rederive, pageKey: pageKey,
      dropNotTricks: dropNotTricks, quietGate: quietGate, showPill: showPill, hidePill: hidePill, showExamples: showExamples, pauseOpen: pauseOpen,
      run: run, summary: summary, ownOp: ownOp, observeShadows: observeShadows, hasPaymentField: hasPaymentField, hasPasswordField: hasPasswordField,
      commitButton: commitButton, pendingChange: pendingChange, readSelection: readSelection, boundedSet: boundedSet, timerOnly: timerOnly, active: active };
  }

  // ---------- start: after load, when the main thread is idle, and only once the tab is visible ----------
  function start() {
    if (st.started) return;
    st.started = true;
    observe();
    run('load');
  }
  reloadSettings().then(function () {
    if (HOME) { document.addEventListener('veto:site', onSiteAsk); tellSite(); }   // said before the first look: the site then opens its examples to it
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
