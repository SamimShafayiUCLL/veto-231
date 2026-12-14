/* Veto sensor: reads a live page and marks what it found: a thin red outline and a numbered marker per finding,
   plus the 'Before you continue' card and, when pressure stacks up at the pay click, a short pause (DESIGN.md).
   Browser only at run time (safe to require() in Node: no DOM access at load).

   Veto.sensor.snapshot(rootEl, { url, title, lang, pageMarks }) -> Snapshot (see CONTRACT.md)
     pageMarks (default true): honour data-veto-ignore / data-veto-overlay set by the page. false: only Veto's own hosts are skipped
     (a website can otherwise hide its checkout from Veto). Veto.sensor.owned(el) says whether el is one of Veto's own hosts.
   Veto.sensor.mount(rootEl, report, { lang, mode, minor, skipPause, calm, bigText, onAction,
                                       pauseOn: 'commit'|'load', pocketMoney, url, voiceRate, sheet })
       -> { update(report, opts?), relayout(), destroy(), pauseNow(), pauseState(), host }
       pauseOn 'commit' (default): marks and card show at once; the pause sheet appears only when the reader
         activates a pay/commit control (click, Enter, Space or form submit) on a page whose decision is 'pause'.
         The action is held; 'Continue anyway' (after the countdown) replays it once, 'Take me back' drops it.
       pauseOn 'load': the pause sheet opens as soon as the report says 'pause' (wave-1 behaviour).
       pocketMoney: euros a week; when set, the true cost is also shown in weeks of pocket money.
       sheet: false = the host shows its own panel: no floating bottom sheet when the frame is narrow (marks and
         numbered markers stay; a side sheet on a wide frame still shows). Change it later with update(r, { sheet }).
       A promise contradicted by a binding term in its fine print (minimum term, renewal, fee to leave, trial that
         turns paid) also pauses, at the sign-up for that offer only, even when the engine's decision is 'flag'.
       Pause length: the engine's pauseSeconds (30 s money, 60 s safety), 30 s for fine print alone, 20 s under 16.
       pageMarks: as for snapshot (default true). trustSynthetic (default false, tests only): without it the card and pause sheet
         ignore script-made events (isTrusted false), so a page script cannot press "Not a trick here" or "Continue anyway".
       closedShadow (default false): attach the card's shadow root closed, so host.shadowRoot is null and a page script cannot relabel
         or restyle the card's buttons. The root is then only on the returned handle (root), which only the caller holds.
       onAction({ type: 'back'|'continue'|'show'|'held'|'speak'|'ask', report, replayed? })
   Veto.sensor.watch(rootEl, cb, { delay }) -> stop()   (cb({ reasons, root }) after DOM or input changes, debounced 150 ms)
   Veto.sensor.parsePrice(text) -> { amount, currency } | undefined

   Everything Veto draws lives in one shadow root on a host element placed over rootEl. Nothing leaves the device. */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Veto = root.Veto || {}; Object.assign(root.Veto, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const VERSION = 'veto-sensor@1.0.0';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const HTML_NS = 'http://www.w3.org/1999/xhtml';

  let nodeI18n = null;
  if (typeof module === 'object' && module.exports && typeof require === 'function') {
    try { nodeI18n = require('./veto-i18n.js').i18n; } catch (e) { nodeI18n = null; }
  }
  const FALLBACK_I18N = {
    t: function (k) { return String(k); },
    pick: function (o) { return o == null ? '' : (typeof o === 'object' ? String(o.en || '') : String(o)); },
    money: function (a) { return '€' + Number(a).toFixed(2); },
    num: function (n) { return String(n); },
    has: function () { return false; }
  };
  function I() { return (root.Veto && root.Veto.i18n) || nodeI18n || FALLBACK_I18N; }

  // ---------------------------------------------------------------------------------------------
  // small utilities
  // ---------------------------------------------------------------------------------------------
  function now() { return (root.performance && root.performance.now) ? root.performance.now() : Date.now(); }
  // private-use glyphs (U+E000-U+F8FF) are icon-font pictures: boxes to a reader, never words; they stand in for a gap
  function clean(s) { return String(s == null ? '' : s).replace(/[\uE000-\uF8FF]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function r1(n) { return Math.round(n * 10) / 10; }
  function cssStr(s) { return String(s).replace(/["\\]/g, '\\$&'); }
  function normLang(l) { l = String(l || '').slice(0, 2).toLowerCase(); return (l === 'nl' || l === 'fr' || l === 'de') ? l : 'en'; }

  // ---------------------------------------------------------------------------------------------
  // prices and timers in text
  // ---------------------------------------------------------------------------------------------
  const NUM = '(\\d{1,3}(?:[.,\\u00a0\\u202f ]\\d{3})+(?:[.,]\\d{1,2})?(?!\\d)|\\d+(?:[.,]\\d{1,2})?)';
  const PRICE_PRE = new RegExp('(€|\\bEUR\\b|\\bCHF\\b|\\$|£)\\s?([+-]?)' + NUM, 'i');
  const PRICE_POST = new RegExp(NUM + '\\s?(€|\\bEUR\\b|\\bCHF\\b|\\beuros?\\b|\\bfranken\\b)', 'i');
  const PRICE_HINT = /(€|\bEUR\b|\bCHF\b|\beuros?\b|\bfranken\b|\$|£)/i;
  const CLOCK_RE = /\b\d{1,2}:\d{2}(?::\d{2})?\b/;
  const TIMER_CUE = /\b(ends?|ending|left|remaining|expires?|hurry|countdown|nog|eindigt|loopt af|resterend|resterende|binnen|plus que|reste|restant|expire|termine|encore|within|noch|endet|läuft ab|verbleibend|nur noch|innerhalb|bleiben|restzeit|angebot endet)\b/i;

  function parseAmount(s) {
    s = String(s).replace(/[\s\u00a0\u202f]/g, '');
    const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
    if (lc >= 0 && ld >= 0) {
      const dec = lc > ld ? ',' : '.', th = dec === ',' ? '.' : ',';
      s = s.split(th).join('').replace(dec, '.');
    } else if (lc >= 0 || ld >= 0) {
      const c = lc >= 0 ? ',' : '.';
      const parts = s.split(c);
      if (parts.length > 2 || (parts[1] && parts[1].length === 3)) s = parts.join('');
      else s = parts.join('.');
    }
    const v = parseFloat(s);
    return isFinite(v) ? v : NaN;
  }
  function currencyOf(sym) {
    const c = String(sym).toLowerCase();
    if (c === '$') return 'USD';
    if (c === '£') return 'GBP';
    if (c === 'chf' || c === 'franken') return 'CHF';
    return 'EUR';
  }
  /** First money amount in a piece of text, e.g. '+€9.90' -> { amount: 9.9, currency: 'EUR' }. */
  function parsePrice(text) {
    const s = String(text || '');
    if (!PRICE_HINT.test(s)) return undefined;
    const a = PRICE_PRE.exec(s), b = PRICE_POST.exec(s);
    let m = null;
    if (a && (!b || a.index <= b.index)) m = { amount: parseAmount(a[3]), currency: currencyOf(a[1]) };
    else if (b) m = { amount: parseAmount(b[1]), currency: currencyOf(b[2]) };
    if (!m || !isFinite(m.amount)) return undefined;
    m.amount = Math.round(m.amount * 100) / 100;
    return m;
  }

  // ---------------------------------------------------------------------------------------------
  // text in reading order
  // ---------------------------------------------------------------------------------------------
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'TITLE', 'META', 'LINK', 'IFRAME', 'OBJECT', 'EMBED']);
  const INLINE = new Set(['A', 'ABBR', 'B', 'BDI', 'BDO', 'CITE', 'CODE', 'DATA', 'DEL', 'DFN', 'EM', 'FONT', 'I', 'INS', 'KBD', 'LABEL',
    'MARK', 'Q', 'S', 'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U', 'VAR', 'WBR', 'OUTPUT', 'IMG', 'ABBR']);
  const BTN_TYPES = new Set(['submit', 'button', 'reset']);

  let EXSKIP = null;   // Map of example nodes while the page text is read: their text is not the page's own
  let DISP = null; // { win, cache } while a snapshot runs: computed display of inline tags
  function blockDisplay(el) {
    let v = DISP.cache.get(el);
    if (v === undefined) {
      v = /^(block|flex|grid|table|list-item|flow-root)/.test(DISP.win.getComputedStyle(el).display);
      DISP.cache.set(el, v);
    }
    return v;
  }
  // "Veto's own UI" is a set of hosts, by identity: the ones mount() created (and the ones the extension claims for its
  // own notes). An attribute alone never makes something Veto's: a web page can write any attribute on its checkout.
  const OWN_HOSTS = new WeakSet();
  // Whether a page-set data-veto-ignore / data-veto-overlay hides an element. Set by snapshot() / examples() / mount() for the
  // time they run; true is the showcase's own use (its interface marks itself), false is what the extension uses on real sites.
  let PAGE_MARKS = true;
  function isOverlay(el) {
    if (el.nodeType !== 1) return false;
    if (OWN_HOSTS.has(el)) return true;
    return PAGE_MARKS && (el.hasAttribute('data-veto-overlay') || el.hasAttribute('data-veto-ignore'));
  }
  function owned(el) { return !!el && OWN_HOSTS.has(el); }
  // The data-veto-* attributes that steer the sensor (role, layer, group, prominence, terms, id, url, title) are the showcase's own
  // scene markup. A real page can write any of them, so they are read only while PAGE_MARKS is on; off, each reads as absent and
  // everything is derived from generic signals.
  function markAttr(el, name) { return PAGE_MARKS && el ? el.getAttribute(name) : null; }
  function markClosest(el, name) { return PAGE_MARKS && el ? el.closest('[' + name + ']') : null; }
  function markGroup(el, rootEl) {
    const g = markClosest(el, 'data-veto-group');
    return g && (g === rootEl || rootEl.contains(g)) ? String(g.getAttribute('data-veto-group') || '') : '';
  }
  /** claim(el): a host the caller put in the page for Veto's own UI (the extension's notes). Returns el. */
  function claim(el) { if (el && el.nodeType === 1) OWN_HOSTS.add(el); return el; }
  // What other visitors wrote (a live chat, a comment thread) is not the site speaking: a chat line saying "autoplay is on"
  // or "last chance lol" must not become a finding about the page. A one-to-one chat with the app itself stays in.
  const UGC_RE = /(?:^|[\s_-])(?:chat-(?:scrollable|room|line|list)|live-?chat|comments?(?:-(?:section|list|thread|area))?|disqus_thread)(?=$|[\s_-])/i;
  function isOthers(el) {
    if (el.getAttribute('role') === 'log') return true;
    const tag = el.tagName;
    if (tag === 'YTD-COMMENTS' || tag === 'YT-LIVE-CHAT-RENDERER') return true;
    const cls = typeof el.className === 'string' ? el.className : '';
    return (!!cls && UGC_RE.test(cls)) || (!!el.id && UGC_RE.test(el.id));
  }
  function skipped(el) { return isOverlay(el) || isOthers(el); }
  function visit(c, out) {
    const nt = c.nodeType;
    if (nt === 3) { out.push(c.data); return; }
    if (nt !== 1) return;
    const tag = c.tagName.toUpperCase();
    if (SKIP.has(tag) || skipped(c)) return;
    if (EXSKIP && EXSKIP.has(c)) return;   // an example region is read apart (see exampleMap)
    if (tag === 'BR') { out.push(' '); return; }
    if (tag === 'INPUT') {
      const ty = (c.getAttribute('type') || '').toLowerCase();
      if (BTN_TYPES.has(ty) && c.value) out.push(' ', c.value, ' ');
      return;
    }
    if (tag === 'SLOT' && c.assignedNodes) {
      const nodes = c.assignedNodes({ flatten: true });
      if (nodes.length) { for (let i = 0; i < nodes.length; i++) visit(nodes[i], out); return; }
    }
    let block = c.namespaceURI === HTML_NS && !INLINE.has(tag);
    // a <span> styled as a block or flex box reads as its own line: keep words from gluing together
    if (!block && DISP && c.namespaceURI === HTML_NS) block = blockDisplay(c);
    if (block) out.push(' ');
    collect(c.shadowRoot || c, out);
    if (block) out.push(' ');
  }
  function collect(node, out) {
    for (let c = node.firstChild; c; c = c.nextSibling) visit(c, out);
  }
  function textOf(el) {
    if (!el) return '';
    const out = [];
    collect(el.shadowRoot || el, out);
    return clean(out.join(''));
  }
  function directText(el) {
    let s = '';
    for (let c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 3) s += c.data;
    return s;
  }

  // ---------------------------------------------------------------------------------------------
  // colour and contrast (for prominence)
  // ---------------------------------------------------------------------------------------------
  function parseColor(s) {
    if (!s) return null;
    s = String(s).trim();
    if (s === 'transparent') return [0, 0, 0, 0];
    let m = /^rgba?\(([^)]+)\)/i.exec(s);
    if (m) {
      const p = m[1].split(/[\s,/]+/).filter(Boolean);
      const v = p.map(parseFloat);
      if (v.length < 3 || isNaN(v[0]) || isNaN(v[1]) || isNaN(v[2])) return null;
      const a = v.length > 3 ? (/%$/.test(p[3]) ? v[3] / 100 : v[3]) : 1;
      return [v[0], v[1], v[2], isNaN(a) ? 1 : a];
    }
    m = /^color\(srgb\s+([^)]+)\)/i.exec(s);
    if (m) {
      const p = m[1].split(/[\s/]+/).filter(Boolean).map(parseFloat);
      if (p.length < 3) return null;
      return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1];
    }
    return null;
  }
  function lum(c) {
    const f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }
  function contrast(a, b) {
    const x = lum(a), y = lum(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  function effBg(el, win, cache) {
    const chain = [];
    let e = el, res = null;
    while (e && e.nodeType === 1) {
      if (cache.has(e)) { res = cache.get(e); break; }
      chain.push(e);
      const c = parseColor(win.getComputedStyle(e).backgroundColor);
      if (c && c[3] > 0.5) { res = c; break; }
      e = e.parentElement;
    }
    if (!res) res = [255, 255, 255, 1];
    for (let i = 0; i < chain.length; i++) cache.set(chain[i], res);
    return res;
  }
  function weigh(el, rect, win, cache) {
    const cs = win.getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') return 0;
    const area = rect.width * rect.height;
    if (!(area > 0)) return 0;
    const under = effBg(el.parentElement, win, cache);
    const own = parseColor(cs.backgroundColor);
    let filled = false, pop = 1;
    if (own && own[3] > 0.5) { const c = contrast(own, under); if (c > 1.15) { filled = true; pop = Math.max(c, 1.6); } }
    if (!filled && cs.backgroundImage && cs.backgroundImage !== 'none' && /gradient/.test(cs.backgroundImage)) { filled = true; pop = 3; }
    if (!filled) pop = contrast(parseColor(cs.color) || [17, 19, 23, 1], under);
    const bw = parseFloat(cs.borderTopWidth) || 0;
    const bc = parseColor(cs.borderTopColor);
    const bordered = !filled && bw >= 1 && bc && bc[3] > 0.5 && contrast(bc, under) > 2;
    const c = clamp(Math.log(pop) / Math.log(21), 0, 1);
    const fw = parseInt(cs.fontWeight, 10) || 400;
    const op = parseFloat(cs.opacity);
    return Math.sqrt(area) * (0.3 + 0.7 * c) * (filled ? 1 : bordered ? 0.7 : 0.45) * (fw >= 600 ? 1 : 0.88) * (isFinite(op) ? op : 1);
  }
  function hintProminence(el) {
    const cls = ' ' + String(el.getAttribute('class') || '').toLowerCase() + ' ';
    if (/(primary|cta|accept|big)/.test(cls)) return 0.9;
    if (/(link|secondary|ghost|small|muted)/.test(cls)) return 0.2;
    return 0.5;
  }

  // ---------------------------------------------------------------------------------------------
  // elements: which ones, their role, name, layer
  // ---------------------------------------------------------------------------------------------
  const ROLES = new Set(['button', 'link', 'checkbox', 'radio', 'switch', 'option', 'input', 'text', 'price', 'timer']);
  const CONTROL_ROLES = new Set(['button', 'link', 'checkbox', 'radio', 'switch', 'option', 'input']);
  const INSIDE_SEL = 'button,a[href],label,summary,select,[role=button],[role=link],[role=checkbox],[role=switch],[role=radio],[role=option]';
  const INSIDE_SEL_MARKED = INSIDE_SEL + ',[data-veto-id]';
  const MAX_SCAN = 6000, MAX_ELEMENTS = 400, MAX_AUTO = 80, MAX_TAIL_BUTTONS = 40, MAX_TAIL_LINKS = 20;
  // Form fields decide what you agree to (pre-ticked boxes, opt-outs). On long pages they often sit at the very end
  // (a newsletter form in the footer), past MAX_SCAN, so they are collected from the whole page in a second pass.
  const FORM_SEL = 'input[type=checkbox],input[type=radio],select,[role=checkbox],[role=switch],[role=radio]', MAX_FORM = 200;

  function controlRole(el, tag) {
    const dr = markAttr(el, 'data-veto-role');
    if (dr && ROLES.has(dr)) return dr;
    const ar = (el.getAttribute('role') || '').toLowerCase();
    if (ar) {
      if (ar === 'button' || ar === 'menuitem' || ar === 'tab') return 'button';
      if (ar === 'link') return 'link';
      if (ar === 'checkbox' || ar === 'menuitemcheckbox') return 'checkbox';
      if (ar === 'radio' || ar === 'menuitemradio') return 'radio';
      if (ar === 'switch') return 'switch';
      if (ar === 'option') return 'option';
      if (ar === 'timer') return 'timer';
      if (ar === 'textbox' || ar === 'combobox' || ar === 'searchbox' || ar === 'spinbutton') return 'input';
    }
    switch (tag) {
      case 'BUTTON': case 'SUMMARY': return 'button';
      case 'A': return el.hasAttribute('href') ? 'link' : null;
      case 'INPUT': {
        const ty = (el.getAttribute('type') || 'text').toLowerCase();
        if (ty === 'hidden') return null;
        if (ty === 'checkbox') return 'checkbox';
        if (ty === 'radio') return 'radio';
        if (BTN_TYPES.has(ty) || ty === 'image') return 'button';
        return 'input';
      }
      case 'SELECT': case 'TEXTAREA': return 'input';
      case 'OPTION': return 'option';
    }
    return null;
  }
  function hasTimerCue(el) {
    if ((el.getAttribute('role') || '') === 'timer') return true;
    // The cue word must sit next to the clock ("ends in 09:59", "nog 04:12"), not just somewhere in the same
    // block: a departure time "07:15" two lines above "Nog 2 plaatsen" is a timetable, not a countdown.
    const near = function (t) {
      const re = new RegExp(CLOCK_RE.source, 'g');
      let m;
      while ((m = re.exec(t))) {
        const win = t.slice(Math.max(0, m.index - 40), m.index) + ' ' + t.slice(m.index + m[0].length, m.index + m[0].length + 25);
        if (TIMER_CUE.test(win.replace(new RegExp(CLOCK_RE.source, 'g'), ' '))) return true;
      }
      return false;
    };
    let p = el;
    for (let k = 0; k < 3 && p; k++, p = p.parentElement) {
      const t = textOf(p);
      if (t.length > 200) break;
      if (near(t)) return true;
    }
    return false;
  }
  function guessRole(el) {
    const ar = (el.getAttribute('role') || '').toLowerCase();
    if (ar === 'timer') return 'timer';
    const t = textOf(el);
    if (t.length <= 200 && CLOCK_RE.test(t) && hasTimerCue(el)) return 'timer';
    if (t.length <= 120 && parsePrice(t)) return 'price';
    return 'text';
  }
  function labelText(el) {
    const parts = [];
    if (el.labels && el.labels.length) for (let i = 0; i < el.labels.length; i++) parts.push(textOf(el.labels[i]));
    else { const l = el.closest && el.closest('label'); if (l) parts.push(textOf(l)); }
    return clean(parts.join(' '));
  }
  function labelledBy(el) {
    const ids = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
    if (!ids.length) return '';
    const doc = el.ownerDocument, rn = el.getRootNode ? el.getRootNode() : doc;
    return clean(ids.map(function (id) { const n = (rn.getElementById ? rn.getElementById(id) : null) || doc.getElementById(id); return n ? textOf(n) : ''; }).join(' '));
  }
  function nameOf(el, tag, role) {
    if (tag === 'INPUT') {
      const ty = (el.getAttribute('type') || '').toLowerCase();
      if (BTN_TYPES.has(ty)) return clean(el.value || el.getAttribute('aria-label') || '');
      return labelText(el) || labelledBy(el) || clean(el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title') || '');
    }
    if (tag === 'SELECT' || tag === 'TEXTAREA') {
      return labelText(el) || labelledBy(el) || clean(el.getAttribute('aria-label') || el.getAttribute('title') || '');
    }
    const own = textOf(el);
    if (own) return own.length > 500 ? own.slice(0, 500).trim() : own;
    return labelledBy(el) || clean(el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('alt') || '');
  }
  function checkedOf(el, tag, role) {
    if (tag === 'INPUT' && (role === 'checkbox' || role === 'radio' || role === 'switch')) return !!el.checked;
    if (tag === 'OPTION') return !!el.selected;
    const ac = el.getAttribute('aria-checked');
    if (ac != null) return ac === 'true' || ac === 'mixed';
    if (role === 'switch') { const ap = el.getAttribute('aria-pressed'); if (ap != null) return ap === 'true'; }
    return undefined;
  }
  // Was this box already ticked when the page loaded, or did the person tick it? Native inputs keep the page's own
  // default (defaultChecked); for custom switches the first state Veto saw counts.
  const FIRST_SEEN = new WeakMap();
  const BOX_SEL = 'input[type=checkbox],[role=checkbox],[role=switch]';
  // Boxes the person toggled themselves (trusted change/click events, seen from the first moment the sensor loads).
  const USER_SET = new WeakSet();
  const WATCHED = new WeakSet();
  function watchUser(doc) {
    if (!doc || WATCHED.has(doc) || typeof doc.addEventListener !== 'function') return;
    WATCHED.add(doc);
    const note = function (e) {
      if (!e || !e.isTrusted || !e.target || typeof e.target.closest !== 'function') return;
      let b = e.target.closest(BOX_SEL);
      if (!b) { const lab = e.target.closest('label'); if (lab && lab.control && lab.control.matches && lab.control.matches(BOX_SEL)) b = lab.control; }
      if (b) USER_SET.add(b);
    };
    doc.addEventListener('change', note, true);
    doc.addEventListener('click', note, true);
  }
  // A form that posted back to itself and re-rendered (same origin and path as the referrer): the boxes it shows as
  // `checked` are the person's own earlier choices coming back, not the site's. Trade-off: a site that pre-ticks on a
  // re-displayed form is rare; a false "switched on for you" on the person's own choice is worse.
  function postedBack(doc) {
    try {
      const ref = doc.referrer, loc = doc.location;
      if (!ref || !loc) return false;
      const r = new URL(ref);
      return r.origin === loc.origin && r.pathname === loc.pathname;
    } catch (e) { return false; }
  }
  try { if (typeof document !== 'undefined') watchUser(document); } catch (e) { /* no document */ }
  function presetOf(el, tag, ch) {
    if (el.ownerDocument) watchUser(el.ownerDocument);
    if (USER_SET.has(el)) return false;
    if (tag === 'INPUT' && el.defaultChecked === true) return !postedBack(el.ownerDocument);
    // Not ticked in the page's own markup: ticked later by a script of the site counts as the site's, by the person as theirs (USER_SET).
    if (!FIRST_SEEN.has(el)) FIRST_SEEN.set(el, !!ch);
    return FIRST_SEEN.get(el);
  }
  // A long list of boxes that are mostly empty is a filter or a choice list ("Parking 70", "Free WiFi 173"):
  // what the person ticks there is their own search, not something the site switched on.
  function facetOf(el, cache) {
    let p = el.parentElement;
    for (let up = 0; up < 5 && p; up++, p = p.parentElement) {
      if (cache.has(p)) { if (cache.get(p) !== null) return cache.get(p); continue; }
      const boxes = p.querySelectorAll(BOX_SEL);
      if (boxes.length >= 5) {
        let on = 0;
        for (let i = 0; i < boxes.length; i++) { const b = boxes[i]; if (b.tagName === 'INPUT' ? b.defaultChecked : b.getAttribute('aria-checked') === 'true') on++; }
        const facet = on * 2 < boxes.length;
        cache.set(p, facet);
        return facet;
      }
      cache.set(p, null);
    }
    return false;
  }
  // A button inside a sign-up form ("form"), read from the box's own words: a newsletter "Ok" and a cookie "Ok" look
  // the same on their own. Cookie boxes are left to the engine.
  const RE_BOX_CONSENT = /cookie|tracking|toestemming|consent|traceurs|témoins|privacy-?instellingen|privacy settings/i;
  const RE_BOX_FORM = /nieuwsbrief|newsletter|e-?mail ?ad|infolettre|inschrijven|subscribe|abonne[rz]|sign up|meld je aan/i;
  function groupFromBox(el) {
    let p = el.parentElement;
    const own = (el.textContent || '').length;
    for (let up = 0; up < 6 && p && p.nodeName !== 'BODY'; up++, p = p.parentElement) {
      const t = p.textContent || '';
      if (t.length > 2000) break;
      if (t.length < own + 15) continue;
      if (RE_BOX_CONSENT.test(t)) return '';   // cookie boxes keep the engine's own pairing
      if (RE_BOX_FORM.test(t)) return 'form';
    }
    return '';
  }
  function zeroRect(r) { return !r || !(r.width > 0 || r.height > 0); }
  function layerOf(el, rootEl, win, isZero) {
    const lv = markClosest(el, 'data-veto-layer');
    if (lv && (lv === rootEl || rootEl.contains(lv))) {
      const n = parseInt(lv.getAttribute('data-veto-layer'), 10);
      if (n >= 1) return n;
    }
    let n = 1, steps = 0;
    for (let p = el; p && p !== rootEl && steps < 40; p = p.parentElement, steps++) {
      if (p.hasAttribute('hidden')) { n++; continue; }
      if (p.tagName === 'DETAILS' && !p.open) {
        const s = el.closest('summary');
        if (!(s && s.parentElement === p)) { n++; continue; }
      }
      if (isZero && win.getComputedStyle(p).display === 'none') n++;
    }
    return n;
  }


  // ---------------------------------------------------------------------------------------------
  // regions the person cannot see: the text stays in `text`, but snapshot.hidden lists it so a quote is never taken from it
  // ---------------------------------------------------------------------------------------------
  // A tab panel of another tab, a hidden or display:none block, a collapsed <details> body, an aria-hidden panel that takes no room.
  // Element rows carry `layer` for this; plain text has no row, so the region's own text is listed (outermost regions only, in page order).
  const MAX_HIDDEN = 60, MAX_HIDDEN_CHARS = 4000;
  function unseenNode(el, win, laidOut) {
    if (el.hasAttribute('hidden')) return true;
    let r = null;
    try { r = el.getBoundingClientRect(); } catch (e) { r = null; }
    if (zeroRect(r) && win.getComputedStyle(el).display === 'none') return true;
    const role = (el.getAttribute('role') || '').toLowerCase();
    const ah = el.getAttribute('aria-hidden') === 'true';
    if (role !== 'tabpanel' && !ah) return false;
    const cs = win.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return true;
    const empty = laidOut && !!r && !(r.width * r.height > 0);
    if (role === 'tabpanel') {
      if (ah || empty) return true;
      const ids = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
      for (let i = 0; i < ids.length; i++) {
        const rn = el.getRootNode ? el.getRootNode() : el.ownerDocument;
        const tab = (rn && rn.getElementById ? rn.getElementById(ids[i]) : null) || el.ownerDocument.getElementById(ids[i]);
        if (tab && tab.getAttribute('aria-selected') === 'false') return true;
      }
      return false;
    }
    return empty;   // aria-hidden that takes no room; an aria-hidden block that is on screen is decoration or a page behind a dialog
  }
  function hiddenRegions(rootEl, win, laidOut) {
    const out = [];
    let seen = 0, chars = 0;
    const take = function (node) {
      const t = textOf(node);
      if (t.length >= 8 && out.length < MAX_HIDDEN && chars < MAX_HIDDEN_CHARS * 5) { out.push(t.length > MAX_HIDDEN_CHARS ? t.slice(0, MAX_HIDDEN_CHARS).trim() : t); chars += t.length; }
    };
    (function walk(node) {
      for (let c = node.firstElementChild; c && seen < MAX_SCAN; c = c.nextElementSibling) {
        seen++;
        const tag = c.tagName.toUpperCase();
        if (SKIP.has(tag) || skipped(c)) continue;
        if (c !== rootEl && unseenNode(c, win, laidOut)) { take(c); continue; }
        if (tag === 'DETAILS' && !c.open) {
          for (let k = c.firstElementChild; k; k = k.nextElementSibling) { if (k.tagName.toUpperCase() === 'SUMMARY') walk(k); else if (!skipped(k)) take(k); }
          continue;
        }
        walk(c.shadowRoot || c);
      }
    })(rootEl);
    return out;
  }

  // ---------------------------------------------------------------------------------------------
  // example regions: parts of a page that TEACH about tricks (a quoted scam SMS, a mock-up of a countdown, a lesson)
  // ---------------------------------------------------------------------------------------------
  // A quote, a figure, a code or sample block, role=img/figure, an element that says it is an example (data-veto-example, an
  // aria-label or a heading/caption naming an example, sample, demo, screenshot or "how to recognise ..."; the data-veto-example
  // attribute counts (either value) only while PAGE_MARKS is on: a shop could wrap its countdown in it), or a decorative
  // (aria-hidden) mock-up that is named like one, holds text ABOUT a trick, not the page doing it. The text of such a region
  // goes to snapshot.examples (and not to snapshot.text); its controls carry `example`. A region that ASKS for money or data is
  // never an example: a card, password, IBAN, PIN or code field, or a live pay / sign-in button, makes it ordinary again.
  const EX_GENERIC = 'blockquote,q,figure,pre,code,samp,[role="img"],[role="figure"]';
  const EX_MORE = ',[aria-label],[aria-labelledby],[aria-hidden="true"],h1,h2,h3,h4,h5,h6,figcaption,caption';
  const EX_SEL_MARKED = EX_GENERIC + ',[data-veto-example]';
  const EX_LABELLED_MARKED = EX_SEL_MARKED + EX_MORE;
  const EX_LABELLED_GENERIC = EX_GENERIC + EX_MORE;
  const RE_EX_LABEL = /(?:^|[^a-zà-ÿ])(?:examples?|sample|demo|illustrations?|screenshots?|mock-?ups?|voorbeeld(?:en)?|schermafbeelding|illustratie|exemples?|capture d.écran|beispiel(?:e)?|abbildung|how to (?:spot|recogni[sz]e|identify|detect)|(?:spot|recogni[sz]e|identify) (?:an? |the |these |such )?(?:scams?|fraud|phishing|fakes?|tricks?|dark patterns?)|zo herken je|hoe herken je|herken (?:een |de |het )?(?:oplichting|fraude|phishing|vals\w*|trucs?|valse)|comment (?:reconnaître|repérer|identifier)|reconnaître (?:une |l.|la |les )?(?:arnaque|fraude|tentative|hameçonnage|phishing)|so erkennen sie|so erkennst du|erkennen sie (?:betrug|phishing|fälschungen|abzocke)|erkenne (?:betrug|phishing))(?![a-zà-ÿ])/i;
  const RE_EX_CLASS = /(?:^|[\s_-])(?:mock-?up|screenshot|illustration|example|sample|demo)(?=$|[\s_-])/i;
  const RE_ASK_FIELD = /(?:^|[^a-z])(?:card[\s_-]?(?:number|no|num|holder)|cc[\s_-]?(?:number|num|csc|exp|name)|(?:credit|debit|bank)[\s_-]?(?:card|code|pin)|cvc|cvv|csc|iban|bic|pass(?:word|wort|code|phrase)|wachtwoord|mot de passe|passwort|kennwort|pin(?:code)?|code pin|geheimzahl|one[\s_-]?time|otp|(?:security|verification|sms|bank) code|kaart(?:nummer|nr)?|bankkaart|carte|numéro de carte|kartennummer|kreditkarte|secret|seed|recovery|herstelzin)(?![a-z])/i;
  const RE_PAY_BTN = /(?:^|[^a-z])(?:pay|buy|purchase|order|checkout|check out|subscribe|donate|confirm|log ?in|sign ?in|betaal|betalen|bestel|bestellen|koop|kopen|afrekenen|bevestig|abonneer|inloggen|aanmelden|payer|acheter|achat|commander|valider|confirmer|s.abonner|connexion|se connecter|bezahlen|kaufen|zahlungspflichtig|abonnieren|bestätigen|anmelden|einloggen)/i;
  const NOT_TEXT_INPUT = new Set(['hidden', 'checkbox', 'radio', 'submit', 'button', 'reset', 'image', 'range', 'color', 'file']);
  function asksDom(n) {
    const list = [n];
    const found = n.querySelectorAll ? n.querySelectorAll('input,textarea,select,button,[role="button"],a') : [];
    for (let i = 0; i < found.length && i < 300; i++) list.push(found[i]);
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.nodeType !== 1 || isOverlay(e) || e.disabled || (e.closest && e.closest('[inert]'))) continue;   // a disabled or inert control asks nothing
      const tag = e.tagName.toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        const ty = (e.getAttribute('type') || 'text').toLowerCase();
        if (ty === 'password' || /^(?:cc-|one-time-code)/i.test(e.getAttribute('autocomplete') || '')) return true;
        if (!NOT_TEXT_INPUT.has(ty)) {
          const t = [labelText(e), labelledBy(e), e.getAttribute('placeholder'), e.getAttribute('aria-label'), e.getAttribute('name'), e.id, e.getAttribute('autocomplete'), e.getAttribute('title')].filter(Boolean).join(' ');
          if (RE_ASK_FIELD.test(t)) return true;
        } else if ((ty === 'submit' || ty === 'button') && RE_PAY_BTN.test(e.value || e.getAttribute('aria-label') || '')) return true;
      } else if (tag === 'A' && /^https?:/i.test(e.getAttribute('href') || '') && textOf(e).length <= 40 && RE_PAY_BTN.test(textOf(e))) {
        return true;   // a live link worded "Pay here" is an ask, not a quoted message
      } else if (tag === 'BUTTON' || (e.getAttribute('role') || '').toLowerCase() === 'button' || (tag === 'A' && /(?:^|[\s_-])(?:btn|button)(?=$|[\s_-])/i.test(typeof e.className === 'string' ? e.className : ''))) {
        if (RE_PAY_BTN.test(textOf(e) || e.getAttribute('aria-label') || '')) return true;
      }
    }
    return false;
  }
  const RANK = /^H([1-6])$/;
  /** exampleMap(rootEl) -> { map: Map(node -> unit), units: [unit] }  (units that ask nothing; unit = { id, nodes }) */
  function exampleMap(rootEl) {
    const out = { map: new Map(), units: [] };
    // data-veto-example (either value) is the page's own say-so: honoured only where page marks are (the showcase), never on a real site
    const EX_SEL = PAGE_MARKS ? EX_SEL_MARKED : EX_GENERIC;
    let list;
    try { list = rootEl.querySelectorAll(PAGE_MARKS ? EX_LABELLED_MARKED : EX_LABELLED_GENERIC); } catch (e) { return out; }
    const units = [];
    const take = new Set();
    for (let i = 0; i < list.length && i < 4000; i++) {
      const el = list[i];
      if (isOverlay(el)) continue;
      const tag = el.tagName.toUpperCase();
      if (tag === 'INPUT' || tag === 'BUTTON' || tag === 'A' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'LABEL' || tag === 'SVG') continue;
      if (PAGE_MARKS) {
        const exAttr = el.getAttribute('data-veto-example');
        if (exAttr !== null && exAttr.toLowerCase() === 'false') continue;
      }
      const hm = RANK.exec(tag);
      if (hm) {
        const lt = textOf(el);
        if (lt.length <= 90 && RE_EX_LABEL.test(lt)) {
          const nodes = [el], rank = Number(hm[1]);
          for (let sib = el.nextElementSibling; sib; sib = sib.nextElementSibling) {
            const sm = RANK.exec(sib.tagName.toUpperCase());
            if (sm && Number(sm[1]) <= rank) break;
            if (!isOverlay(sib)) nodes.push(sib);
          }
          units.push({ id: 0, nodes: nodes });
        }
        if (!el.matches(EX_SEL)) continue;
      }
      if (tag === 'FIGCAPTION' || tag === 'CAPTION') {
        const lt = textOf(el);
        if (el.parentElement && lt.length <= 120 && RE_EX_LABEL.test(lt) && !take.has(el.parentElement)) { take.add(el.parentElement); units.push({ id: 0, nodes: [el.parentElement] }); }
        continue;
      }
      let yes = el.matches(EX_SEL);
      if (!yes) {
        const lab = clean(el.getAttribute('aria-label')) || labelledBy(el);
        yes = lab.length > 0 && lab.length <= 90 && RE_EX_LABEL.test(lab);
      }
      if (!yes && el.getAttribute('aria-hidden') === 'true') {
        const cls = typeof el.className === 'string' ? el.className : '';
        yes = RE_EX_CLASS.test(cls) && textOf(el).length >= 12;   // a decorative mock-up named like one; not any hidden wrapper
      }
      if (yes && !take.has(el)) { take.add(el); units.push({ id: 0, nodes: [el] }); }
    }
    let n = 0;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.nodes.some(asksDom)) continue;
      u.id = ++n;
      out.units.push(u);
      for (let k = 0; k < u.nodes.length; k++) if (!out.map.has(u.nodes[k])) out.map.set(u.nodes[k], u);
    }
    return out;
  }
  /** the outermost example unit an element sits in (or null) */
  function exampleOf(el, rootEl, ex) {
    if (!ex.map.size) return null;
    let found = null;
    for (let p = el, k = 0; p && k < 80; p = p.parentElement, k++) {
      const u = ex.map.get(p);
      if (u) found = u;
      if (p === rootEl) break;
    }
    return found;
  }
  function exampleOuter(node, rootEl, ex) {
    for (let p = node.parentElement, k = 0; p && k < 80; p = p.parentElement, k++) { if (ex.map.has(p)) return false; if (p === rootEl) break; }
    return true;
  }
  /** examples(rootEl) -> the page elements Veto treats as examples (for "show the examples") */
  function examples(rootEl, opts) {
    if (!rootEl || rootEl.nodeType !== 1) return [];
    const prevMarks = PAGE_MARKS;
    PAGE_MARKS = !(opts && opts.pageMarks === false);
    try {
      const ex = exampleMap(rootEl), out = [];
      ex.map.forEach(function (u, node) { if (exampleOuter(node, rootEl, ex)) out.push(node); });
      return out;
    } finally { PAGE_MARKS = prevMarks; }
  }

  /** scan(): one pass over the DOM in document order; returns the elements Veto will describe, with stable ids. */
  function scan(rootEl) {
    const all = rootEl.querySelectorAll('*');
    const n = Math.min(all.length, MAX_SCAN);
    const list = [], ids = new Set(), map = new Map(), ignored = [];
    let auto = 0;
    const counters = {};
    let i = 0;
    for (; i < n && list.length < MAX_ELEMENTS; i++) {
      const el = all[i];
      const tag = el.tagName.toUpperCase();
      if (SKIP.has(tag)) continue;
      if (skipped(el)) { ignored.push(el); continue; }
      if (ignored.length && ignored.some(function (g) { return g.contains(el); })) continue;
      let role = controlRole(el, tag);
      const explicit = markAttr(el, 'data-veto-id');
      if (role === 'option') {
        const sel = el.closest('select');
        if (sel && sel.options && sel.options.length > 12) continue;
      }
      if (!role && explicit) role = guessRole(el);
      if (!role && auto < MAX_AUTO) {
        const dt = directText(el);
        if (/\d/.test(dt)) {
          const inside = el.parentElement && el.parentElement.closest(PAGE_MARKS ? INSIDE_SEL_MARKED : INSIDE_SEL);
          const insideRoot = inside && (inside === rootEl || rootEl.contains(inside));
          if (!insideRoot) {
            const tx = PRICE_HINT.test(dt) ? textOf(el) : '';
            if (tx && tx.length <= 120 && parsePrice(tx)) { role = 'price'; auto++; }
            else if (CLOCK_RE.test(dt) && hasTimerCue(el)) { role = 'timer'; auto++; }
          }
        }
      }
      if (!role) continue;
      let id = explicit || '';
      if (!id || ids.has(id)) {
        if (!explicit && el.id && !ids.has(el.id)) id = el.id;
        else {
          counters[role] = (counters[role] || 0) + 1;
          id = role + '-' + counters[role];
          while (ids.has(id)) { counters[role]++; id = role + '-' + counters[role]; }
        }
      }
      ids.add(id);
      map.set(id, el);
      list.push({ el: el, tag: tag, role: role, id: id });
    }
    if (n < all.length || list.length >= MAX_ELEMENTS) {
      const have = new Set(list.map(function (it) { return it.el; }));
      const forms = rootEl.querySelectorAll(FORM_SEL);
      let added = 0;
      for (let i = 0; i < forms.length && added < MAX_FORM; i++) {
        const el = forms[i];
        if (have.has(el)) continue;
        let skip = false;
        for (let p = el, k = 0; p && k < 60; p = p.parentElement, k++) { if (p.nodeType === 1 && skipped(p)) { skip = true; break; } if (p === rootEl) break; }
        if (skip) continue;
        const tag = el.tagName.toUpperCase();
        const role = controlRole(el, tag);
        if (!role) continue;
        let id = markAttr(el, 'data-veto-id') || (el.id && !ids.has(el.id) ? el.id : '');
        if (!id || ids.has(id)) { counters[role] = (counters[role] || 0) + 1; id = role + '-' + counters[role]; while (ids.has(id)) { counters[role]++; id = role + '-' + counters[role]; } }
        ids.add(id); map.set(id, el); have.add(el); added++;
        list.push({ el: el, tag: tag, role: role, id: id });
      }
      // A cookie banner is usually appended at the very end of the page, past the cap on a long page. The last buttons and links of the page are taken too,
      // so the choice the person is asked to make is read even when the page above it is long.
      const taken = { button: 0, link: 0 };
      for (let k = all.length - 1; k >= i && (taken.button < MAX_TAIL_BUTTONS || taken.link < MAX_TAIL_LINKS); k--) {
        const el = all[k];
        if (have.has(el)) continue;
        const tag = el.tagName.toUpperCase();
        if (SKIP.has(tag)) continue;
        const role = controlRole(el, tag);
        if (role !== 'button' && role !== 'link') continue;
        if (taken[role] >= (role === 'button' ? MAX_TAIL_BUTTONS : MAX_TAIL_LINKS)) continue;
        let skip = false;
        for (let p = el, q = 0; p && q < 60; p = p.parentElement, q++) { if (p.nodeType === 1 && skipped(p)) { skip = true; break; } if (p === rootEl) break; }
        if (skip) continue;
        let id = markAttr(el, 'data-veto-id') || (el.id && !ids.has(el.id) ? el.id : '');
        if (!id || ids.has(id)) { counters[role] = (counters[role] || 0) + 1; id = role + '-' + counters[role]; while (ids.has(id)) { counters[role]++; id = role + '-' + counters[role]; } }
        ids.add(id); map.set(id, el); have.add(el); taken[role]++; added++;
        list.push({ el: el, tag: tag, role: role, id: id });
      }
      // keep document order: the engine reads controls in the order a person meets them
      if (added) list.sort(function (a, b) { return a.el === b.el ? 0 : (a.el.compareDocumentPosition(b.el) & 4 ? -1 : 1); });
    }
    return { list: list, map: map, scanned: n };
  }

  const idMaps = new WeakMap(); // rootEl -> Map(id -> element), from the last snapshot or scan

  function detectLang(rootEl, opts) {
    const ok = function (l) { l = String(l || '').slice(0, 2).toLowerCase(); return (l === 'en' || l === 'nl' || l === 'fr' || l === 'de') ? l : undefined; };
    if (opts && opts.lang) return ok(opts.lang);
    const own = rootEl.getAttribute('lang') || (rootEl.firstElementChild && rootEl.firstElementChild.getAttribute('lang'));
    if (own) return ok(own);
    const doc = rootEl.ownerDocument;
    if (rootEl === doc.body || rootEl === doc.documentElement) return ok(doc.documentElement.getAttribute('lang'));
    const inner = rootEl.querySelector('[lang]');
    return inner ? ok(inner.getAttribute('lang')) : undefined;
  }

  /* The title of the section a control sits in: the nearest heading above it (h1-h6, role=heading, legend), or a
     title-only block (a few words, no control) just before its list, as dashboards often draw "Settings" in a div. */
  const H_SEL = 'h1,h2,h3,h4,h5,h6,[role="heading"],legend';
  const H_CTRL = 'input,button,select,textarea,a,[role="switch"],[role="checkbox"],[role="button"],[role="link"]';
  function headingOf(el, rootEl) {
    const clean = function (n) { const t = String(n.textContent || '').replace(/\s+/g, ' ').trim(); return t && t.length <= 80 ? t : ''; };
    let node = el;
    for (let depth = 0; node && node !== rootEl && depth < 10; depth++) {
      let sib = node.previousElementSibling, n = 0;
      while (sib && n++ < 15) {
        if (sib.matches(H_SEL)) return clean(sib);
        const hs = sib.querySelectorAll(H_SEL);
        if (hs.length) return clean(hs[hs.length - 1]);
        if (depth > 0 && !sib.querySelector(H_CTRL) && !sib.matches(H_CTRL)) {
          const t = clean(sib);
          if (t && t.length <= 40 && t.split(' ').length <= 4) return t;
        }
        sib = sib.previousElementSibling;
      }
      node = node.parentElement;
    }
    return '';
  }

  /** snapshot(rootEl, { url, title, lang }) -> Snapshot. Reads the live DOM; does not change it. */
  function snapshot(rootEl, opts) {
    opts = opts || {};
    const t0 = now();
    const out = { url: String(opts.url || ''), title: String(opts.title || ''), lang: undefined, text: '', elements: [], terms: [] };
    if (!rootEl || rootEl.nodeType !== 1 || !rootEl.ownerDocument) return out;
    const doc = rootEl.ownerDocument;
    const win = doc.defaultView || root;
    const first = rootEl.firstElementChild;
    const prevMarks = PAGE_MARKS;
    PAGE_MARKS = opts.pageMarks !== false;
    try {
      out.url = out.url || markAttr(rootEl, 'data-veto-url') || markAttr(first, 'data-veto-url') || (win.location ? String(win.location.href) : '');
      out.title = out.title || markAttr(rootEl, 'data-veto-title') || markAttr(first, 'data-veto-title') || doc.title || '';
      out.lang = detectLang(rootEl, opts);
      DISP = { win: win, cache: new WeakMap() };
      return fill(out, rootEl, doc, win, t0);
    } finally { DISP = null; PAGE_MARKS = prevMarks; }
  }
  function fill(out, rootEl, doc, win, t0) {
    const ex = exampleMap(rootEl);
    EXSKIP = ex.map.size ? ex.map : null;
    try { out.text = textOf(rootEl); } finally { EXSKIP = null; }

    const sc = scan(rootEl);
    idMaps.set(rootEl, sc.map);
    const bgCache = new Map();
    const facetCache = new Map();
    const rows = [];
    let laidOut = false;
    for (let i = 0; i < sc.list.length; i++) {
      const it = sc.list[i];
      const el = it.el;
      const rect = el.getBoundingClientRect();
      const isZero = zeroRect(rect);
      if (!isZero) laidOut = true;
      const layer = layerOf(el, rootEl, win, isZero);
      let raw = 0;
      if (!isZero && layer === 1) { try { raw = weigh(el, rect, win, bgCache); } catch (e) { raw = 0; } }
      const text = nameOf(el, it.tag, it.role);
      const row = { id: it.id, role: it.role, text: text };
      const ch = checkedOf(el, it.tag, it.role);
      if (ch !== undefined) row.checked = ch;
      if (it.role === 'input' && it.tag === 'INPUT') {
        const ty = (el.getAttribute('type') || '').toLowerCase(), ac = (el.getAttribute('autocomplete') || '').toLowerCase();
        if (ty === 'password') row.secret = 'password';
        else if (/^cc-(?:number|csc|exp)/.test(ac)) row.secret = 'card';
        else if (ac === 'one-time-code') row.secret = 'code';
      }
      if (ch !== undefined && (it.role === 'checkbox' || it.role === 'switch')) {
        row.preset = presetOf(el, it.tag, ch);
        if (facetOf(el, facetCache)) row.facet = true;
      }
      row.prominence = 0;
      row.layer = layer;
      const g = markClosest(el, 'data-veto-group');
      if (g && (g === rootEl || rootEl.contains(g))) row.group = g.getAttribute('data-veto-group');
      else if (it.role === 'button' || it.role === 'link') { const ig = groupFromBox(el); if (ig) row.group = ig; }
      const pr = parsePrice(text);
      if (pr) row.price = pr;
      if (CONTROL_ROLES.has(it.role) || pr) { const hd = headingOf(el, rootEl); if (hd) row.heading = hd; }
      const eu = exampleOf(el, rootEl, ex);
      if (eu) row.example = eu.id;
      rows.push({ row: row, raw: raw, el: el });
    }
    // prominence: 1 = the most visually dominant control
    let max = 0;
    for (const r of rows) if (CONTROL_ROLES.has(r.row.role) && r.raw > max) max = r.raw;
    if (!max) for (const r of rows) if (r.raw > max) max = r.raw;
    for (const r of rows) {
      const fixed = PAGE_MARKS ? parseFloat(r.el.getAttribute('data-veto-prominence')) : NaN;
      if (isFinite(fixed)) r.row.prominence = clamp(fixed, 0, 1);
      else if (!laidOut) r.row.prominence = r.row.layer > 1 ? 0 : hintProminence(r.el);
      else r.row.prominence = max ? Math.round(clamp(r.raw / max, 0, 1) * 100) / 100 : 0;
      out.elements.push(r.row);
    }
    // text the person cannot see (another tab's panel, a hidden block, a closed <details> body)
    try {
      EXSKIP = ex.map.size ? ex.map : null;
      const hid = hiddenRegions(rootEl, win, laidOut);
      if (hid.length) out.hidden = hid;
    } catch (e) { /* unreadable regions: nothing is marked */ } finally { EXSKIP = null; }
    // fine print
    const termEls = PAGE_MARKS ? Array.prototype.slice.call(rootEl.querySelectorAll('[data-veto-terms]')) : [];
    if (PAGE_MARKS && rootEl.hasAttribute('data-veto-terms')) termEls.unshift(rootEl);
    for (const te of termEls) {
      if (exampleOf(te, rootEl, ex)) continue;
      const outer = te.parentElement && te.parentElement.closest('[data-veto-terms]');
      if (outer && te !== rootEl && (outer === rootEl || rootEl.contains(outer))) continue;
      const src = (te.getAttribute('data-veto-terms') || '').toLowerCase();
      const text = textOf(te);
      if (text) out.terms.push({ source: (src === 'faq' || src === 'footnote' || src === 'chat') ? src : 'terms', text: text });
    }
    if (ex.units.length) {
      const regions = [];
      ex.units.forEach(function (u) {
        const parts = [];
        u.nodes.forEach(function (n) { if (exampleOuter(n, rootEl, ex)) { const t = textOf(n); if (t) parts.push(t); } });
        if (parts.length) regions.push({ id: u.id, text: parts.join(' ') });
      });
      if (regions.length || out.elements.some(function (e) { return e.example; })) out.examples = regions;
    }
    out.sensor = { version: VERSION, ms: Math.round((now() - t0) * 100) / 100, scanned: sc.scanned };
    return out;
  }

  // ---------------------------------------------------------------------------------------------
  // watch: tell the caller when the page changed enough to read it again
  // ---------------------------------------------------------------------------------------------
  const WATCH_ATTRS = ['hidden', 'open', 'checked', 'selected', 'class', 'style', 'aria-checked', 'aria-pressed', 'aria-expanded', 'aria-hidden', 'value', 'disabled', 'data-veto-layer', 'data-veto-group', 'data-veto-id'];
  // inside one of Veto's own hosts (by identity, not by attribute: see OWN_HOSTS)
  function overlayOf(node) {
    for (let el = node && (node.nodeType === 1 ? node : node.parentElement); el; el = el.parentElement) if (OWN_HOSTS.has(el)) return true;
    return false;
  }
  function recordIsOurs(r) {
    if (overlayOf(r.target)) return true;
    if (r.type === 'childList') {
      const nodes = Array.prototype.slice.call(r.addedNodes).concat(Array.prototype.slice.call(r.removedNodes));
      return nodes.length > 0 && nodes.every(function (n) { return n.nodeType === 1 && OWN_HOSTS.has(n); });
    }
    return false;
  }
  function watch(rootEl, cb, opts) {
    const noop = function () {};
    noop.stop = noop; noop.disconnect = noop;
    if (!rootEl || typeof cb !== 'function' || typeof root.MutationObserver !== 'function') return noop;
    const delay = (opts && opts.delay) || 150, maxWait = Math.max(delay * 4, 600);
    let timer = 0, first = 0, stopped = false;
    const reasons = new Set();
    function flush() {
      timer = 0; first = 0;
      if (stopped) return;
      const r = Array.from(reasons); reasons.clear();
      try { cb({ reasons: r, root: rootEl }); } catch (e) { if (root.console) root.console.error('[veto-sensor] watch callback failed', e); }
    }
    function fire(reason) {
      if (stopped) return;
      reasons.add(reason);
      const t = Date.now();
      if (!first) first = t;
      clearTimeout(timer);
      timer = setTimeout(flush, (t - first) >= maxWait ? 0 : delay);
    }
    const mo = new root.MutationObserver(function (recs) {
      for (let i = 0; i < recs.length; i++) if (!recordIsOurs(recs[i])) { fire('mutation'); return; }
    });
    mo.observe(rootEl, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: WATCH_ATTRS });
    const onEvt = function (e) { if (!overlayOf(e.target)) fire(e.type); };
    rootEl.addEventListener('change', onEvt, true);
    rootEl.addEventListener('input', onEvt, true);
    rootEl.addEventListener('toggle', onEvt, true);
    const stop = function () {
      if (stopped) return;
      stopped = true;
      clearTimeout(timer);
      mo.disconnect();
      rootEl.removeEventListener('change', onEvt, true);
      rootEl.removeEventListener('input', onEvt, true);
      rootEl.removeEventListener('toggle', onEvt, true);
    };
    stop.stop = stop; stop.disconnect = stop;
    return stop;
  }

  // ---------------------------------------------------------------------------------------------
  // marks: a thin outline and a numbered marker per finding (see mount)
  // ---------------------------------------------------------------------------------------------

  // codes where the flagged element itself costs you something
  const COST_CODES = new Set(['preticked_addon', 'drip_pricing', 'hidden_fee', 'virtual_currency', 'odd_bundles', 'payment_pressure', 'data_grab']);
  const PRICE_NOTE_CODES = new Set(['preticked_addon', 'drip_pricing', 'hidden_fee']);
  const FIELDS = ['price', 'recurring', 'minTerm', 'trialEnds', 'exitFee', 'cancelPath', 'humanContact'];
  const DEFAULT_HELP = {
    // Europe-wide stand-ins, used only if an older engine gives no help routed to the person's country
    childfocus: { id: 'child116111', name: 'Child helpline 116 111 (most European countries)', contact: '116 111', url: 'https://digital-strategy.ec.europa.eu/en/policies/116-helplines' },
    safeonweb: { id: 'csirt', name: 'Your national cybersecurity centre (EU list)', contact: 'csirtsnetwork.eu', url: 'https://csirtsnetwork.eu/' }
  };

  const REPORT_URL = 'https://www.eccnet.eu';
  const NOT_COMMIT_GROUPS = new Set(['consent', 'nav', 'cancel', 'addon', 'plan']);
  // used only if the engine's own commit words are not loaded
  const COMMIT_FALLBACK = /\b(?:buy|pay|purchase|order|checkout|subscribe|book|confirm|koop|betaal|betalen|bestel|afrekenen|boek|bevestig|acheter|payer|commander|réserver|confirmer)\b/i;
  const DECLINE_FALLBACK = /^(?:no|nee|non|not now|maybe later|later|nu niet|plus tard|pas maintenant|skip|cancel|annuleren|annuler)\b/i;

  // Calm v2 (DESIGN.md, "The Veto overlay"): the same tokens as assets/veto.css. One red (--find) for what Veto
  // found, one ultramarine for actions, thin rules, no pills, no highlighter, no shadows except the pause sheet.
  // Font: a shadow tree uses the document's @font-face rules, so on the showcase the self-hosted Atkinson
  // Hyperlegible Next from assets/veto.css is used; on any other page (the extension) it falls back to system-ui.
  const CSS = [
    ':host{all:initial}',
    '.vt{--bg:#ffffff;--sub:#f6f6f4;--ink:#1b1b1b;--mute:#575757;--rule:#dcdcd8;--brand:#2233c4;--act:#2233c4;--find:#a4262c;--find-bg:#fbefef;--ok:#1e6b47;',
    '--font:"Atkinson",system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;',
    'position:absolute;inset:0;pointer-events:none;font:16px/1.5 var(--font);color:var(--ink);text-align:start;letter-spacing:normal;word-spacing:normal;text-transform:none;font-style:normal;font-weight:400;-webkit-text-size-adjust:100%;color-scheme:light}',
    '.vt.dark{--bg:#161616;--sub:#1e1e1e;--ink:#ececea;--mute:#a9a9a6;--rule:#343434;--act:#a9b4ff;--find:#f0938d;--find-bg:#2b1d1d;--ok:#8fd3ad;color-scheme:dark}',
    '.vt.big{font-size:19px}',
    '.vt *,.vt *::before,.vt *::after{box-sizing:border-box}',
    '.sr{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;margin:-1px;padding:0;border:0}',
    '.vt :focus-visible{outline:3px solid var(--act);outline-offset:2px}',
    // bare element selectors: shadow styles are scoped already, and these must lose to every class rule below
    'button{font:inherit;color:inherit;-webkit-tap-highlight-color:transparent}',
    'a{color:var(--act);text-decoration-thickness:1px;text-underline-offset:3px}',
    'p{margin:0}',
    'h2,h3{margin:0;font-weight:600;line-height:1.25}',
    // marks on the page: a thin red outline, 4px out, 3px corners. On a dark page the lighter red keeps 3:1.
    '.ink{position:absolute;left:0;top:0;pointer-events:none;z-index:2147483000;overflow:visible}',
    // a 1px halo on each side of the red line (white on a light page, near-black on a dark one) keeps it apart
    // from a shop's own coloured borders and glows
    '.mk rect{fill:none}',
    '.mk .h{stroke:#ffffff;stroke-width:4}',
    '.mk .ln{stroke:#a4262c;stroke-width:2}',
    '.mk.on-dark .h{stroke:#161616}',
    '.mk.on-dark .ln{stroke:#f0938d}',
    '.mk.deep rect{stroke-dasharray:5 4}',
    '.mk.flash .h{stroke-width:6}',
    '.mk.flash .ln{stroke-width:4}',
    // numbered markers at the top-left outside corner of each mark (44px touch area around a 20px circle)
    '.pins{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:2147483001}',
    '.pin{position:absolute;left:0;top:0;width:20px;height:20px;border-radius:50%;border:1.5px solid #ffffff;background:#a4262c;color:#ffffff;font:700 12px/17px var(--font);text-align:center;display:none;padding:0;cursor:pointer;pointer-events:auto}',
    '.pin.on-dark{background:#f0938d;color:#1b1b1b;border-color:#161616}',
    '.pin::before{content:"";position:absolute;inset:-12px}',
    '.pin.on{display:block}',
    // first appearance only: marks and their numbers fade in one after another, in reading order
    '@keyframes vt-in{from{opacity:0}to{opacity:1}}',
    '.mk.in,.pin.in{animation:vt-in .4s ease-out both}',
    // the X-ray pass: one thin line sweeps down the page once; each mark appears as the line reaches it
    '.scan{position:absolute;left:0;top:0;width:100%;height:2px;background:var(--act);opacity:0;pointer-events:none;animation:vt-scan 1.5s linear .1s both}',
    '@keyframes vt-scan{0%{opacity:0;transform:translateY(0)}6%{opacity:.85}90%{opacity:.85}100%{opacity:0;transform:translateY(var(--vt-h,0px))}}',
    '@media (prefers-reduced-motion:reduce){.mk.in,.pin.in,.scan{animation:none;display:none}}',
    '.pin[aria-expanded=true]{outline:2px solid var(--act);outline-offset:2px}',
    // marks-only mode: a marker opens one plain line under it (never shown by itself)
    '.notes{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:2147483001}',
    '.note{position:absolute;left:0;top:0;max-width:var(--note-max,240px);background:var(--bg);color:var(--ink);border:1px solid var(--rule);padding:6px 10px;font-size:14px;line-height:1.35;visibility:hidden}',
    '.note.on{visibility:visible}',
    '.note .n{color:var(--find);font-weight:700;margin-inline-end:6px}',
    '.note .x{display:block;color:var(--mute)}',
    // dock: a side sheet flush with the frame's edge (desktop), a bottom sheet with a handle (narrow). The card and the
    // pause take the top layers: cookie banners use them too, and a phone's banner would otherwise cover the sheet.
    '.dock{position:sticky;top:var(--vt-top,0px);margin:0 0 0 auto;width:min(360px,100%);pointer-events:auto;z-index:2147483646}',
    '.dl .dock{margin:0 auto 0 0}',
    '.vt.sheet{display:flex;flex-direction:column;justify-content:flex-end}',
    '.sheet .dock{top:auto;bottom:0;margin:0;width:auto}',
    '.m-markup .dock,.m-card .ink,.m-card .notes,.m-card .pins{display:none}',
    // the host shows its own panel ({ sheet: false }): no bottom sheet; a side sheet on a wide page stays
    '.nosheet.sheet .dock{display:none}',
    '.js .dock{position:absolute;top:0;bottom:auto;right:0;margin:0}',
    '.js.dl .dock{right:auto;left:0}',
    '.js.sheet .dock{left:0;right:0;bottom:auto;width:auto}',
    '.js .pzbox{position:absolute;top:0;left:0;right:0;margin:0 auto}',
    // floating ({ float: true }): on a real website the card sits in a corner of the window, clear of the site header
    '.vt.fx .dock{position:fixed;top:auto;bottom:16px;right:16px;left:auto;margin:0;width:min(380px,calc(100vw - 32px))}',
    '.vt.fx.dl .dock{right:auto;left:16px}',
    '.vt.fx.ct:not(.sheet) .dock{top:16px;bottom:auto}',
    '.vt.fx.sheet .dock{left:0;right:0;bottom:0;width:auto}',
    '.vt.fx:not(.sheet) .card{border:1px solid var(--rule);border-radius:6px;overflow:hidden}',
    '.vt.fx:not(.sheet) .body{max-height:min(var(--vt-max,60vh),calc(100vh - 180px))}',
    '.card{display:flex;flex-direction:column;background:var(--bg);color:var(--ink);border:0;border-inline-start:1px solid var(--rule);border-bottom:1px solid var(--rule)}',
    '.dl .card{border-inline-start:0;border-inline-end:1px solid var(--rule)}',
    '.sheet .card{border:0;border-top:1px solid var(--rule)}',
    '.handle{display:none}',
    '.sheet .handle{display:block;width:40px;height:4px;border-radius:2px;background:var(--rule);margin:8px auto 0}',
    '.hd{display:flex;align-items:center;gap:12px;padding:12px 20px 4px}',
    '.sheet .hd{padding:2px 16px}',
    '.collapsed .hd{padding-bottom:2px}',
    '.hd h2{flex:1;font-size:19px}',
    '.h-min{display:none;font-size:16px}',
    '.collapsed .h-open{display:none}',
    '.collapsed .h-min{display:inline}',
    '.tg{flex:none;background:none;border:0;padding:0 2px;min-height:44px;min-width:44px;color:var(--act);font-weight:600;text-decoration:underline;text-underline-offset:3px;cursor:pointer}',
    '.body{flex:1 1 auto;min-height:0;max-height:var(--vt-max,60vh);overflow:auto;overscroll-behavior:contain;padding:4px 20px 16px}',
    '.sheet .body{padding:4px 16px 14px}',
    '.collapsed .body{display:none}',
    '.lede{color:var(--mute);font-size:15px;margin:0 0 12px}',
    '.sec{margin-top:16px;padding-top:14px;border-top:1px solid var(--rule)}',
    '.sec:focus{outline:none}',
    '.sec.hot,.sec:focus-visible{outline:2px solid var(--act);outline-offset:4px}',
    '.sec h3{font-size:16px;margin-bottom:8px}',
    '.star{color:var(--find);font-weight:700}',
    // what Veto found: an ordered list with red numbers that match the markers on the page
    '.found{margin:0;padding-inline-start:1.6em}',
    '.found>li{margin:0 0 14px;padding-inline-start:2px}',
    '.found>li:last-child{margin-bottom:0}',
    '.found>li::marker{color:var(--find);font-weight:700}',
    '.trick:focus{outline:none}',
    '.trick.hot,.trick:focus-visible{outline:2px solid var(--act);outline-offset:4px}',
    '.tt{font-weight:600}',
    '.tt .x{font-weight:400;color:var(--mute)}',
    '.ex{margin-top:2px}',
    '.ask{font-style:italic;margin-top:4px}',
    '.do{margin-top:6px}',
    '.lnks{display:flex;flex-wrap:wrap;gap:0 16px}',
    '.note .lnk{display:block;pointer-events:auto;min-height:32px;font-size:14px}',
    '.lnk{background:none;border:0;padding:0;min-height:36px;color:var(--act);text-decoration:underline;text-underline-offset:3px;cursor:pointer;font-size:15px}',
    // claim vs fine print: two quotes, a red rule on the left
    '.q{font-style:italic}',
    '.q::before{content:"\\201C"}.q::after{content:"\\201D"}',
    '.cvf{border-inline-start:3px solid var(--find);padding:2px 0 2px 14px;margin:0 0 14px}',
    '.cvf:last-child{margin-bottom:0}',
    '.cvf .lbl{display:block;font-size:14px;color:var(--mute)}',
    '.cvf .q{display:block}',
    '.cvf .q+.lbl{margin-top:8px}',
    // what you agree to, and the true total
    '.xr{display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 16px;margin:0}',
    '.xr dt{color:var(--mute)}',
    '.xr dd{margin:0;font-weight:600;text-align:end;font-variant-numeric:tabular-nums}',
    '.nf{font-size:15px;color:var(--mute);margin-top:8px}',
    '.tot{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:3px 0;font-variant-numeric:tabular-nums}',
    '.tot>span{flex:1 1 auto;min-width:0}',
    '.tot b{flex:0 0 auto;max-width:62%;font-weight:600;text-align:end;overflow-wrap:break-word}',
    '.tot.main b{white-space:nowrap}',
    '.calc{display:grid;gap:4px;margin:2px 0 8px}',
    '.calc label{font-weight:600}',
    '.calc .row{display:flex;align-items:center;gap:8px}',
    '.calc input{width:9ch;font:inherit;font-variant-numeric:tabular-nums;padding:5px 8px;border:1px solid var(--mute);border-radius:6px;background:var(--bg);color:var(--ink)}',
    '.calc input:focus-visible{outline:3px solid var(--act);outline-offset:1px}',
    '.calc .hint{font-size:14px;color:var(--mute)}',
    '.tot.main{font-size:17px}',
    '.tot.main b{font-weight:700}',
    '.tot .sub{display:block;font-size:14px;color:var(--mute)}',
    '.pm{font-size:15px;margin-top:6px}',
    '.pm b{font-weight:700}',
    // help contacts: text lines
    '.help{list-style:none;margin:0;padding:0}',
    '.help li{margin:0 0 8px}',
    '.help li:last-child{margin-bottom:0}',
    '.help .who{font-weight:600}',
    '.help .nt{display:block;font-size:15px;color:var(--mute)}',
    '.help .ct{font-variant-numeric:tabular-nums;font-weight:600;overflow-wrap:anywhere}',
    '.help.compact li{margin:0 0 4px;font-size:15px}',
    // quiet footer
    '.ft{margin-top:16px;padding-top:6px;border-top:1px solid var(--rule)}',
    '.tools{display:flex;flex-wrap:wrap;gap:0 20px}',
    '.tool{display:inline-flex;align-items:center;background:none;border:0;padding:0;min-height:44px;color:var(--act);text-decoration:underline;text-underline-offset:3px;cursor:pointer;font-size:15px}',
    '.tool[aria-pressed=true]{font-weight:600}',
    '.tstat{font-size:14px;color:var(--mute)}',
    '.tstat:empty{display:none}',
    '.askbox{display:block;margin:6px 0 0}',
    '.askbox .lbl{display:block;font-size:14px;font-weight:600}',
    '.askbox textarea{display:block;width:100%;min-height:104px;margin-top:4px;font:inherit;font-size:15px;line-height:1.4;color:var(--ink);background:var(--bg);border:1px solid var(--mute);border-radius:4px;padding:8px 10px;resize:vertical}',
    '.stamp{font-size:14px;color:var(--mute);margin-top:2px}',
    '.okl{color:var(--ok);font-weight:600;padding:12px 20px}',
    '.sheet .okl{padding:8px 16px 12px}',
    '.okl.plain{color:var(--mute);font-weight:400}',
    // pause: a plain sheet, a large number, one question, two buttons. Never red, no ring.
    // the backdrop dims the whole page, and the marks step back while the pause is up (they would peek round its edges)
    '.pz{position:absolute;inset:0;pointer-events:auto;z-index:2147483647;background:rgba(16,16,16,.6)}',
    '.pz[hidden]{display:none}',
    '.paused .ink,.paused .pins,.paused .notes{visibility:hidden}',
    '.pzbox{position:sticky;top:calc(var(--vt-top,0px) + 16px);margin:16px auto;width:min(480px,calc(100% - 24px));max-height:var(--vt-vh,90vh);overflow:auto;overscroll-behavior:contain;background:var(--bg);color:var(--ink);border-radius:6px;padding:clamp(18px,4vw,28px);box-shadow:0 16px 48px -16px rgba(0,0,0,.5)}', // lint-allow: shadow (the pause sheet)
    // a white sheet in both themes (DESIGN.md), so it never melts into a dark shop
    '.pzbox{--bg:#ffffff;--sub:#f6f6f4;--ink:#1b1b1b;--mute:#575757;--rule:#dcdcd8;--brand:#2233c4;--act:#2233c4;--find:#a4262c;--ok:#1e6b47;color-scheme:light}',
    '.pzbox h2{font-size:24px;margin:0 0 10px}',
    '.pzbox h2:focus{outline:none}',
    '.timer{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 14px;margin:0 0 14px}',
    '.secs{font-size:56px;font-weight:700;line-height:1;font-variant-numeric:tabular-nums}',
    '.wait{color:var(--mute)}',
    '.wait.ready{color:var(--ink);font-weight:600}',
    '.lead2{margin:0 0 12px}',
    '.held{font-size:15px;color:var(--mute);margin:0 0 12px;overflow-wrap:anywhere}',
    '.qq{font-size:20px;line-height:1.35;margin:2px 0 14px}',
    '.qq i{font-style:italic}',
    '.qq+.qa{margin-top:-6px}',
    '.qa{margin:0 0 14px}',
    '.qa b{font-weight:700;white-space:nowrap}',
    'details.why{border-top:1px solid var(--rule);padding:4px 0}',
    'details.why summary{cursor:pointer;font-weight:600;padding:9px 0}',
    'details.why ul{margin:0 0 8px;padding-inline-start:1.2em}',
    'details.why li+li{margin-top:4px}',
    '.hlp{border-top:1px solid var(--rule);padding-top:10px}',
    '.hlp .lbl{font-weight:600;margin-bottom:6px}',
    '.hlp>p{font-size:15px;color:var(--mute);margin-bottom:8px}',
    '.pz .tools{margin-top:6px}',
    '.acts{display:flex;flex-wrap:wrap;gap:12px;margin-top:18px}',
    '.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:10px 20px;border-radius:4px;border:2px solid var(--brand);background:var(--brand);color:#ffffff;font-weight:600;cursor:pointer}',
    '.btn.secondary{background:transparent;color:var(--act);border-color:currentColor}',
    '.btn[aria-disabled=true]{opacity:.45;cursor:not-allowed}',
    '.narrow .acts .btn{flex:1 1 100%}',
    '.choice{margin-top:12px;font-size:14px;color:var(--mute)}',
    '@media (forced-colors:active){.card,.pzbox,.note{border:1px solid CanvasText}.mk .ln{stroke:Highlight}.mk .h{stroke:Canvas}.pin{border:2px solid CanvasText}}'
  ].join('\n');

  const sheetCache = new WeakMap(); // document -> CSSStyleSheet
  function adoptStyles(sr, doc, win) {
    try {
      if ('adoptedStyleSheets' in sr && win.CSSStyleSheet && win.CSSStyleSheet.prototype.replaceSync) {
        let sh = sheetCache.get(doc);
        if (!sh) { sh = new win.CSSStyleSheet(); sh.replaceSync(CSS); sheetCache.set(doc, sh); }
        sr.adoptedStyleSheets = [sh];
        return;
      }
    } catch (e) { /* fall back to a <style> element */ }
    const s = doc.createElement('style');
    s.textContent = CSS;
    sr.appendChild(s);
  }
  function activeDeep(doc) {
    let a = doc.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    return a;
  }
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || '')) ? String(u) : ''; }
  function shortUrl(u) { return String(u).replace(/^https?:\/\//i, '').replace(/\/$/, ''); }

  // ---------------------------------------------------------------------------------------------
  // mount: the overlay
  // ---------------------------------------------------------------------------------------------
  function mount(rootEl, report, opts) {
    opts = Object.assign({}, opts || {});
    const dead = { update: function () {}, relayout: function () {}, destroy: function () {}, host: null };
    if (!rootEl || rootEl.nodeType !== 1 || !rootEl.ownerDocument) return dead;
    const doc = rootEl.ownerDocument;
    const win = doc.defaultView || root;
    const docRoot = rootEl === doc.body || rootEl === doc.documentElement;
    // Called as methods of the window: a detached call ("const f = win.requestAnimationFrame; f(cb)") throws in a
    // Firefox extension's content script, and the overlay would never lay itself out.
    const raf = function (f) { f = scoped(f); return win.requestAnimationFrame ? win.requestAnimationFrame(f) : setTimeout(f, 16); };
    const caf = function (id) { if (win.cancelAnimationFrame) win.cancelAnimationFrame(id); else clearTimeout(id); };

    const st = {
      born: Date.now(),
      report: null, lang: 'en', mode: 'both', minor: false, skipPause: false,
      collapsed: null, pinOpen: -1, W: 0, H: 0, narrow: false, sheet: false, dark: false, still: false, big: false,
      defs: [], gdefs: [], vclip: [], js: false, raf2: 0, dockLeft: false, floating: false, rescanned: false, marks: new Map(), notes: new Map(), pins: new Map(), clippers: new WeakMap(),
      cardSig: '', lastLive: '', pause: null, dismissedKey: null, raf: 0, timers: new Set(), destroyed: false, revealAt: 0,
      inerted: [], cleanups: [], prevPosition: null, reattached: 0, gaveUp: false,
      // wave 2: pause at the commit moment, read aloud, ask someone, pocket money
      pauseOn: 'commit', passed: null, served: {}, bypass: false, pocketMoney: null, url: '',
      speakingIn: '', toolMsg: { card: '', pause: '' }, askText: { card: '', pause: '' },
      corner: 'auto', // with float: 'auto' (the side with fewer marks, bottom) or 'br' | 'bl' | 'tr' | 'tl'
      dismiss: false, // { dismiss: true }: each finding gets "Not a trick here"; the host remembers it (onAction 'not-a-trick')
      float: false,   // { float: true }: a card fixed in a corner of the window, for real websites (the extension)
      noSheet: false, // { sheet: false }: the host shows its own panel, so no floating bottom sheet
      pageMarks: opts.pageMarks !== false,   // { pageMarks: false }: a page's own data-veto-ignore / data-veto-overlay hide nothing from Veto (the extension)
      trustSynthetic: opts.trustSynthetic === true   // tests only: let script-made clicks and keys drive Veto's own card
    };
    // Everything that runs later (frames, timers, events, the public methods) reads the page under this mount's page-mark rule.
    function scoped(fn) {
      return function () {
        const prev = PAGE_MARKS;
        PAGE_MARKS = st.pageMarks;
        try { return fn.apply(this, arguments); } finally { PAGE_MARKS = prev; }
      };
    }
    // French: 'tu' for someone under 16, 'vous' otherwise (one register per screen)
    function tr(k, v) { return I().t(k, st.lang, v, st.minor ? 'tu' : undefined); }
    function pk(o) { return I().pick(o, st.lang); }
    function money(a, c) { const i = I(); return i.money ? i.money(a, c || 'EUR', st.lang) : '€' + Number(a).toFixed(2); }
    function num(n) { const i = I(); return i.num ? i.num(n, st.lang) : String(n); }
    function later(fn, ms) { const run = scoped(fn); const id = setTimeout(function () { st.timers.delete(id); run(); }, ms); st.timers.add(id); return id; }
    function listen(target, type, fn, o) {
      if (!target) return;
      const h = scoped(fn);
      target.addEventListener(type, h, o);
      st.cleanups.push(function () { target.removeEventListener(type, h, o); });
    }
    // Veto's own card and pause sheet answer only to the person. A script on the page can reach the open shadow root and call
    // .click() on "Not a trick here" (a lasting, site-wide silence) or on "Continue anyway"; such an event has isTrusted === false.
    // Listeners on the page itself (the held-action guard on window) are not gated: they must see script-made clicks to hold them.
    const USER_INPUT = /^(?:click|dblclick|auxclick|contextmenu|keydown|keyup|keypress|input|beforeinput|change|submit|pointerdown|pointerup|mousedown|mouseup|touchstart|touchend)$/;
    function listenOwn(target, type, fn, o) {
      listen(target, type, function (e) {
        if (e && e.isTrusted === false && !st.trustSynthetic && USER_INPUT.test(String(e.type))) return;
        return fn.apply(this, arguments);
      }, o);
    }

    // ------------------------------------------------------------------ building Veto's own UI
    // Text from the page (button labels, prices, quotes, fine print, finding titles) and from the report reaches the
    // screen only through these helpers. A string becomes a text node or an attribute value, so it can never be
    // parsed as markup: no string in this file is ever turned into HTML (no HTML-string setter, no parser).
    // Tag and attribute names are always literals in the code below; the two attributes that can carry code or a
    // destination are checked anyway (no on* handler, no style, and href only to http(s), tel: or mailto:).
    const SAFE_HREF = /^(?:https?:\/\/|tel:|mailto:)/i;
    function mk(tag, attrs, kids) {
      const el = doc.createElement(tag);
      if (attrs) {
        Object.keys(attrs).forEach(function (k) {
          const v = attrs[k];
          if (v == null || /^on/i.test(k) || k === 'style' || k === 'srcdoc') return;
          const s = String(v);
          if ((k === 'href' || k === 'src' || k === 'action' || k === 'formaction') && !(k === 'href' && SAFE_HREF.test(s))) return;
          el.setAttribute(k, s);
        });
      }
      if (kids) addKids(el, kids);
      return el;
    }
    // kids: a string (text node), a node, or a nested array of them; null, false and '' are skipped
    function addKids(el, kids) {
      if (kids == null || kids === false || kids === '') return;
      if (Array.isArray(kids)) { kids.forEach(function (k) { addKids(el, k); }); return; }
      el.appendChild(typeof kids === 'object' && kids.nodeType ? kids : doc.createTextNode(String(kids)));
    }
    function setKids(el, kids) { while (el.firstChild) el.removeChild(el.firstChild); addKids(el, kids); }
    // text with one slot, marked \u0001 in what the i18n string was given; the slot becomes a node (a bold number, a timing)
    function withSlot(s, node) {
      s = String(s);
      const at = s.indexOf('\u0001');
      return at < 0 ? [s] : [s.slice(0, at), node, s.slice(at + 1)];
    }
    // text where numbers are set in bold: \u0001 opens and \u0002 closes a bold run
    function boldRuns(s) {
      const out = [];
      let bold = false;
      String(s).split(/([\u0001\u0002])/).forEach(function (part) {
        if (part === '\u0001') bold = true;
        else if (part === '\u0002') bold = false;
        else if (part) out.push(bold ? mk('b', null, [part]) : part);
      });
      return out;
    }
    // page-derived text never carries the bold markers
    function noMarks(s) { return String(s == null ? '' : s).replace(/[\u0001\u0002]/g, ''); }

    // host + shadow root
    const host = doc.createElement('div');
    OWN_HOSTS.add(host);
    host.setAttribute('data-veto-overlay', '');
    host.setAttribute('data-veto-ignore', '');
    const hs = host.style;
    hs.setProperty('position', 'absolute', 'important');
    hs.setProperty('left', '0px', 'important');
    hs.setProperty('top', '0px', 'important');
    hs.setProperty('display', 'block', 'important');
    hs.setProperty('margin', '0', 'important');
    hs.setProperty('padding', '0', 'important');
    hs.setProperty('border', '0', 'important');
    hs.setProperty('pointer-events', 'none', 'important');
    hs.setProperty('width', '0px');
    hs.setProperty('height', '0px');
    // The host is a plain element in the page's DOM, so page CSS can reach it (display:none, opacity:0, a transform that moves fixed
    // children, contain/clip-path/filter that clips them). An inline !important declaration beats every page stylesheet rule, so these
    // are written inline and re-checked on each layout. (A page's own script can still edit the element: that is not a CSS matter.)
    const PIN = [['display', 'block'], ['visibility', 'visible'], ['opacity', '1'], ['position', 'absolute'], ['z-index', '2147483647'],
      ['pointer-events', 'none'], ['transform', 'none'], ['translate', 'none'], ['rotate', 'none'], ['scale', 'none'], ['clip-path', 'none'],
      ['clip', 'auto'], ['filter', 'none'], ['backdrop-filter', 'none'], ['mask', 'none'], ['contain', 'none'], ['content-visibility', 'visible'],
      ['float', 'none'], ['max-width', 'none'], ['max-height', 'none']];
    function pinHost() {
      for (let i = 0; i < PIN.length; i++) {
        const p = PIN[i][0], v = PIN[i][1];
        if (hs.getPropertyValue(p) !== v || hs.getPropertyPriority(p) !== 'important') hs.setProperty(p, v, 'important');
      }
    }
    pinHost();
    const CLIP = (win.CSS && win.CSS.supports && win.CSS.supports('overflow', 'clip')) ? 'clip' : 'visible';
    // { closedShadow: true } (the extension): host.shadowRoot is null, so a script on the page cannot reach the card's buttons
    // to relabel or restyle them (a person's own real click on a button that reads "Continue" but is "Not a trick here"). The
    // root lives only in this closure (`sr`) and on the handle mount() returns; nothing inside reads host.shadowRoot.
    // A page that patches Element.prototype.attachShadow cannot interfere: a content script's isolated world has its own
    // prototypes, so this call never goes through the page's patched function.
    const sr = host.attachShadow ? host.attachShadow({ mode: opts.closedShadow === true ? 'closed' : 'open' }) : host;
    adoptStyles(sr, doc, win);
    const wrap = doc.createElement('div');
    wrap.className = 'vt';
    // no part="...": a part would let page CSS reach the card through ::part()
    const inkSvg = doc.createElementNS(SVG_NS, 'svg');
    [['class', 'ink'], ['aria-hidden', 'true'], ['focusable', 'false'], ['width', '0'], ['height', '0']].forEach(function (a) { inkSvg.setAttribute(a[0], a[1]); });
    setKids(wrap, [
      inkSvg,
      mk('div', { class: 'notes', 'aria-hidden': 'true' }),
      mk('div', { class: 'pins' }),
      mk('div', { class: 'dock' }),
      mk('div', { class: 'pz', hidden: '' }),
      mk('div', { class: 'sr srlist' }),
      mk('div', { class: 'sr live', 'aria-live': 'polite', 'aria-atomic': 'true' })
    ]);
    sr.appendChild(wrap);
    const ink = wrap.querySelector('.ink');
    const notesEl = wrap.querySelector('.notes');
    const pinsEl = wrap.querySelector('.pins');
    const dock = wrap.querySelector('.dock');
    const pz = wrap.querySelector('.pz');
    const srList = wrap.querySelector('.srlist');
    const live = wrap.querySelector('.live');

    function attach() {
      if (docRoot) { (doc.body || doc.documentElement).appendChild(host); return; }
      if (st.prevPosition === null) {
        const pos = win.getComputedStyle(rootEl).position;
        if (pos === 'static') { st.prevPosition = rootEl.style.position || ''; rootEl.style.position = 'relative'; }
        else st.prevPosition = false;
      }
      rootEl.appendChild(host);
    }
    attach();
    // If the page takes the host out of the document, put it back: once per removal, and at most MAX_REATTACH times per mount.
    // After that the page keeps removing it, so Veto stops fighting (no endless loop) and leaves st.gaveUp for the caller.
    const MAX_REATTACH = 5;
    let parentMo = null;
    function watchParent() {
      if (!win.MutationObserver) return;
      if (parentMo) parentMo.disconnect();
      const p = host.parentNode;
      if (!p) return;
      if (!parentMo) parentMo = new win.MutationObserver(scoped(function () { ensureAttached(); }));
      parentMo.observe(p, { childList: true });
    }
    function ensureAttached() {
      if (st.destroyed || host.isConnected || !rootEl.isConnected) return;
      if (st.reattached >= MAX_REATTACH) { st.gaveUp = true; return; }
      st.reattached++;
      attach();
      watchParent();
    }
    st.cleanups.push(function () { if (parentMo) { parentMo.disconnect(); parentMo = null; } });
    watchParent();

    // environment: theme, calm, big text
    const mqDark = win.matchMedia ? win.matchMedia('(prefers-color-scheme: dark)') : null;
    const mqMotion = win.matchMedia ? win.matchMedia('(prefers-reduced-motion: reduce)') : null;
    function syncEnv() {
      const de = doc.documentElement;
      const theme = de.getAttribute('data-theme');
      st.dark = theme === 'dark' || (theme !== 'light' && !!(mqDark && mqDark.matches));
      st.still = !!(opts.calm || de.classList.contains('calm') || (mqMotion && mqMotion.matches));
      st.big = !!(opts.bigText || de.classList.contains('big-text'));
    }
    function applyClasses() {
      const c = ['vt', 'm-' + st.mode];
      if (st.dark) c.push('dark');
      if (st.still) c.push('still');
      if (st.big) c.push('big');
      if (st.narrow) c.push('narrow');
      if (st.sheet) c.push('sheet');
      if (st.dockLeft && !st.sheet) c.push('dl');
      if (st.js) c.push('js');
      if (st.float) c.push('fx');
      if (st.float && st.corner.charAt(0) === 't') c.push('ct');
      if (st.noSheet) c.push('nosheet');
      if (st.pause) c.push('paused');
      const s = c.join(' ');
      if (wrap.className !== s) wrap.className = s;
    }
    function onEnv() { syncEnv(); applyClasses(); schedule(); }
    [mqDark, mqMotion].forEach(function (mq) {
      if (!mq) return;
      if (mq.addEventListener) listen(mq, 'change', onEnv);
      else if (mq.addListener) { mq.addListener(onEnv); st.cleanups.push(function () { mq.removeListener(onEnv); }); }
    });
    if (win.MutationObserver) {
      const envMo = new win.MutationObserver(onEnv);
      envMo.observe(doc.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });
      st.cleanups.push(function () { envMo.disconnect(); });
    }

    // ------------------------------------------------------------------ element resolution
    function resolve(id) {
      if (id == null) return null;
      id = String(id);
      const map = idMaps.get(rootEl);
      let el = map && map.get(id);
      if (el && el.isConnected && rootEl.contains(el)) return el;
      el = (PAGE_MARKS ? rootEl.querySelector('[data-veto-id="' + cssStr(id) + '"]') : null) || rootEl.querySelector('[id="' + cssStr(id) + '"]');
      return el || null;
    }
    function resolveAll(ids) {
      let els = ids.map(resolve);
      if (els.some(function (e) { return !e; }) && ids.length && !st.rescanned) {
        st.rescanned = true; // at most one rescan per render, even if an id is simply not on the page
        idMaps.set(rootEl, scan(rootEl).map); // the page changed since the last snapshot
        els = ids.map(resolve);
      }
      return els;
    }
    function hasBox(el) { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }
    function deepTarget(el) {
      const R = rootEl.getBoundingClientRect();
      for (let p = el.parentElement, k = 0; p && p !== rootEl && k < 40 && rootEl.contains(p); p = p.parentElement, k++) {
        if (p.id) {
          const ctl = rootEl.querySelector('[aria-controls~="' + cssStr(p.id) + '"]');
          if (ctl && hasBox(ctl)) return ctl;
        }
        if (p.tagName === 'DETAILS') {
          const s = p.querySelector('summary');
          if (s && s.parentElement === p && hasBox(s)) return s;
        }
        if (hasBox(p)) {
          // the nearest visible box around it, but only if it is small and specific; a dashed loop round half
          // the page says nothing (the card still lists the finding, with how many clicks deep it is)
          const r = p.getBoundingClientRect();
          return (r.width * r.height < 0.15 * R.width * R.height && r.height <= 240) ? p : null;
        }
      }
      return null;
    }
    function clippersOf(el) {
      let list = st.clippers.get(el);
      if (list) return list;
      list = [];
      for (let p = el.parentElement, k = 0; p && p !== rootEl && p !== doc.body && k < 40; p = p.parentElement, k++) {
        const cs = win.getComputedStyle(p);
        if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') list.push(p);
      }
      st.clippers.set(el, list);
      return list;
    }
    function boxOf(el, hr, withLabel) {
      let r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) return null;
      let x0 = r.left, y0 = r.top, x1 = r.right, y1 = r.bottom;
      if (withLabel && r.width < 34 && r.height < 34) {
        const lab = (el.labels && el.labels[0]) || (el.closest && el.closest('label'));
        if (lab && rootEl.contains(lab)) {
          const lr = lab.getBoundingClientRect();
          if (lr.width > 0 && lr.height > 0 && lr.width < 900) { x0 = Math.min(x0, lr.left); y0 = Math.min(y0, lr.top); x1 = Math.max(x1, lr.right); y1 = Math.max(y1, lr.bottom); }
        }
      }
      const cl = clippersOf(el);
      for (let i = 0; i < cl.length; i++) {
        const c = cl[i].getBoundingClientRect();
        x0 = Math.max(x0, c.left); y0 = Math.max(y0, c.top); x1 = Math.min(x1, c.right); y1 = Math.min(y1, c.bottom);
        if (x1 - x0 < 2 || y1 - y0 < 2) return null;
      }
      return { x: x0 - hr.left, y: y0 - hr.top, w: x1 - x0, h: y1 - y0 };
    }

    // ------------------------------------------------------------------ defs from the report
    function normReport(R) {
      if (!R || typeof R !== 'object') return null;
      return {
        engine: R.engine || '', ms: R.ms, lang: R.lang,
        findings: Array.isArray(R.findings) ? R.findings.filter(Boolean) : [],
        truthGaps: Array.isArray(R.truthGaps) ? R.truthGaps.filter(Boolean) : [],
        trueCost: R.trueCost || null,
        gameMoney: R.gameMoney || null,
        commitment: R.commitment || null,
        pressure: R.pressure || null,
        decision: R.decision || { action: 'allow', pauseSeconds: 0, reasons: [], help: [] },
        quotesVerified: R.quotesVerified,
        counts: R.counts && typeof R.counts === 'object' ? R.counts : null,
        saferAction: R.saferAction || (R.decision && R.decision.saferAction) || null
      };
    }
    // The smallest visible element whose own text holds the quote (first visible one in reading order).
    const quoteCache = new Map();
    function findByQuote(q) {
      q = clean(String(q || '')).toLowerCase();
      if (q.length < 4 || q.length > 200) return null;
      if (quoteCache.has(q)) { const c = quoteCache.get(q); if (!c || c.isConnected) return c; }
      let found = null, fallback = null;
      const tw = doc.createTreeWalker(rootEl, 4, null);
      for (let n = tw.nextNode(), k = 0; n && k < 20000; n = tw.nextNode(), k++) {
        const v = n.nodeValue;
        if (!v || v.length < 2) continue;
        let el = n.parentElement;
        if (!el) continue;
        // short quotes sit in one text node; longer ones may span a few inline children, so climb at most 3 levels
        for (let up = 0; up < 3 && el && el !== rootEl; up++) {
          const t = clean(el.textContent || '').toLowerCase();
          if (t.length > q.length * 4 + 40) break;
          if (t.indexOf(q) >= 0) {
            let skip = false;
            for (let p = el, d = 0; p && d < 60; p = p.parentElement, d++) { if (skipped(p)) { skip = true; break; } if (p === rootEl) break; }
            if (!skip) { if (hasBox(el)) found = el; else if (!fallback) fallback = el; }
            break;
          }
          el = el.parentElement;
        }
        if (found) break;
      }
      const res = found || fallback;
      quoteCache.set(q, res);
      return res;
    }
    // A finding with no element to outline: say so, and show the words it was read from, so the card never highlights nothing in silence.
    function noPlaceQuote(f) {
      const ev = (f.evidence || []).filter(function (e) { return e && e.quote && e.source === 'page'; })[0];
      if (!ev) return '';
      const q = String(ev.quote).replace(/\s+/g, ' ').trim();
      return q.length > 140 ? q.slice(0, 137) + '...' : q;
    }
    function buildDefs() {
      const R = st.report;
      if (!R) return [];
      const defs = R.findings.map(function (f, i) {
        const ids = Array.isArray(f.elementIds) ? f.elementIds.filter(function (x) { return x != null; }).map(String) : [];
        const els = resolveAll(ids);
        const red = COST_CODES.has(f.code);
        const items = [];
        for (let k = 0; k < ids.length; k++) {
          const el = els[k];
          if (!el) continue;
          const tag = el.tagName.toUpperCase();
          const r = el.getBoundingClientRect();
          const layer = layerOf(el, rootEl, win, zeroRect(r));
          items.push({ id: ids[k], el: el, tag: tag, layer: layer, small: CONTROL_ROLES.has(controlRole(el, tag) || '') });
        }
        // A finding read from the page text ("Tijdelijke Deal" on a badge) has no element id: find the words on the page,
        // so it still gets an outline and "Show on page" has somewhere to go.
        if (!items.length) {
          const ev = (f.evidence || []).filter(function (e) { return e && e.source === 'page' && e.quote; })[0];
          const qel = ev ? findByQuote(ev.quote) : null;
          if (qel) items.push({ id: 'q-' + i, el: qel, tag: qel.tagName.toUpperCase(), layer: layerOf(qel, rootEl, win, zeroRect(qel.getBoundingClientRect())), small: false });
        }
        let extra = '';
        if (PRICE_NOTE_CODES.has(f.code) && items.length) {
          const pr = parsePrice(nameOf(items[0].el, items[0].tag, ''));
          if (pr) extra = '+' + money(pr.amount, pr.currency);
        }
        const deep = items.length && items.every(function (x) { return x.layer > 1; }) ? Math.max.apply(null, items.map(function (x) { return x.layer; })) - 1 : 0;
        // does it get a marker on the page? (its element, or the visible door to a hidden one, has a box)
        const shown = items.some(function (x) { return hasBox(x.el) || !!deepTarget(x.el); });
        return { i: i, no: i + 1, f: f, red: red, items: items, extra: extra, deep: deep, shown: shown, key: (f.code || 'f') + '|' + ids.join(',') + '|' + i };
      });
      // numbers run 1, 2, 3 over the markers the reader can see; findings without a marker come last in the card
      defs.slice().sort(function (a, b) { return (a.shown ? 0 : 1) - (b.shown ? 0 : 1) || a.i - b.i; })
        .forEach(function (d, k) { d.no = k + 1; });
      return defs;
    }
    // the findings in the order of their numbers (card list, screen-reader list)
    // "Not a trick here" hides a finding on the whole site, for good. A scam sign must not go away that easily:
    // it gets "I checked, it's safe here", which hides it for this visit only.
    function dismissBtn(f) {
      const safe = f.stake === 'safety';
      return mk('button', { type: 'button', class: 'lnk', 'data-act': safe ? 'checked' : 'nottrick', 'data-code': f.code == null ? '' : f.code },
        [tr(safe ? 'card.checkedSafe' : 'card.notTrick')]);
    }
    function listDefs() { return st.defs.slice().sort(function (a, b) { return a.no - b.no; }); }
    // claims contradicted by the fine print are marked too, one marker per claim element (numbered '*', like the asterisk they hide behind)
    function buildGapDefs() {
      const R = st.report;
      if (!R || !R.truthGaps.length) return [];
      const byRef = new Map();
      R.truthGaps.forEach(function (g) {
        const ref = g && g.claim && g.claim.ref;
        if (ref == null) return;
        const k = String(ref);
        if (!byRef.has(k)) byRef.set(k, []);
        byRef.get(k).push(g);
      });
      const out = [];
      byRef.forEach(function (gaps, ref) {
        const el = resolveAll([ref])[0];
        if (!el) return;
        const tag = el.tagName.toUpperCase();
        const layer = layerOf(el, rootEl, win, zeroRect(el.getBoundingClientRect()));
        const kinds = [];
        gaps.forEach(function (g) {
          const k = g.kind && I().has && I().has('gap.' + g.kind) ? tr('gap.' + g.kind) : '';
          if (k && kinds.indexOf(k) < 0) kinds.push(k);
        });
        const extra = kinds.slice(0, 2).join(', ') + (kinds.length > 2 ? ' +' + (kinds.length - 2) : '');
        const n = out.length;
        out.push({ i: 'g' + n, gap: true, f: null, red: true, extra: extra, deep: layer > 1 ? layer - 1 : 0,
          items: [{ id: ref, el: el, tag: tag, layer: layer, small: CONTROL_ROLES.has(controlRole(el, tag) || '') }],
          key: 'gap|' + ref });
      });
      return out;
    }
    function allDefs() { return st.defs.concat(st.gdefs); }
    function noteNo(d) { return d.gap ? '*' : String(d.no); }

    // ------------------------------------------------------------------ markers, notes, marks (DOM kept across renders)
    // Every finding gets a numbered marker (a small red circle) at the top-left outside corner of its first mark.
    // The numbers match the card's list. In marks-only mode a marker opens one plain line under it.
    function renderNotesAndPins() {
      const keep = new Set();
      allDefs().forEach(function (d) {
        if (!d.items.length) return;
        keep.add(d.key);
        const title = d.gap ? tr('note.gap') : (pk(d.f.title) || String(d.f.code || ''));
        const extra = [d.extra, d.deep ? tr('card.deep', { n: d.deep }) : ''].filter(Boolean).join(', ');
        let n = st.notes.get(d.key);
        const withBtn = st.dismiss && !d.gap && d.f.code;
        const sig = JSON.stringify([noteNo(d), title, extra, withBtn ? [d.f.stake === 'safety', d.f.code, st.lang, st.minor] : 0]);
        if (!n) {
          n = doc.createElement('div');
          n.className = 'note';
          notesEl.appendChild(n);
          st.notes.set(d.key, n);
        }
        if (n._sig !== sig) {
          setKids(n, [mk('span', { class: 'n' }, [noteNo(d)]), mk('span', { class: 'tt2' }, [title]), extra ? mk('span', { class: 'x' }, [extra]) : null, withBtn ? dismissBtn(d.f) : null]);
          n._sig = sig;
        }
        let p = st.pins.get(d.key);
        if (!p) {
          p = doc.createElement('button');
          p.type = 'button';
          p.className = 'pin';
          p.setAttribute('data-act', 'pin');
          if (revealWindow()) p.classList.add('pend');
          pinsEl.appendChild(p);
          st.pins.set(d.key, p);
        }
        p.setAttribute('data-i', String(d.i));
        p.textContent = noteNo(d);
        p.setAttribute('aria-label', d.gap ? title + (d.extra ? ': ' + d.extra : '') : tr('pin.label', { n: d.no, title: title }));
        if (!hasCard()) p.setAttribute('aria-expanded', String(st.pinOpen === d.i)); else p.removeAttribute('aria-expanded');
      });
      [st.notes, st.pins].forEach(function (m) { m.forEach(function (el, k) { if (!keep.has(k)) { el.remove(); m.delete(k); } }); });
    }
    function markDefs() {
      // one outline per element, however many findings point at it
      const out = [], seen = new Map();
      allDefs().forEach(function (d) {
        d.items.forEach(function (it) {
          const key = it.id + '|mark';
          const m = seen.get(key);
          if (m) { if (m.is.indexOf(d.i) < 0) m.is.push(d.i); return; }
          const spec = { key: key, it: it, is: [d.i] };
          seen.set(key, spec);
          out.push(spec);
        });
      });
      return out;
    }
    // is the page dark around this element? Then the lighter red keeps the outline and marker at 3:1 or more.
    // The nearest opaque background colour decides; a background image (a gradient, a photo) before it means
    // the text colour is the better clue (light text sits on a dark picture).
    function onDark(el) {
      try {
        const start = el.parentElement || el;
        for (let e = start, k = 0; e && e.nodeType === 1 && k < 40; e = e.parentElement, k++) {
          const cs = win.getComputedStyle(e);
          const c = parseColor(cs.backgroundColor);
          if (c && c[3] > 0.5) return lum(c) < 0.18;
          if (cs.backgroundImage && cs.backgroundImage !== 'none') {
            const t = parseColor(win.getComputedStyle(start).color);
            return !!(t && lum(t) > 0.45);
          }
        }
      } catch (e) { /* ignore */ }
      return false;
    }
    // Reveal order for the first second after mounting. Off when the person asked for less motion or calm mode.
    // The X-ray pass plays once per overlay: it starts when the first marker appears (not when the overlay was made,
    // which on a slow page could be seconds earlier) and lasts 1.2 s. It is skipped in calm mode, with reduced motion
    // and in a hidden tab.
    function revealWindow() {
      if (st.still) return false;
      try {
        if (doc.hidden) return false;
        if (win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
        if (doc.documentElement.classList.contains('calm')) return false;
      } catch (e) { return false; }
      if (!st.revealAt) st.revealAt = Date.now();
      return Date.now() - st.revealAt <= 1200;
    }
    function revealDelay(y, H) {
      if (!revealWindow()) return -1;
      // On a whole page the sweep crosses what is on screen, not the full page height (on a long page that went by unseen).
      let top = 0, span = H || 1;
      if (docRoot) { top = win.scrollY || win.pageYOffset || 0; span = win.innerHeight || span; }
      const rel = ((+y || 0) - top) / Math.max(1, span);
      if (rel < -0.05 || rel > 1.05) return -1;   // off screen: simply there when the person scrolls to it
      if (!st.scanEl && pinsEl) {   // the sweep runs once per overlay, in step with the delays below
        st.scanEl = doc.createElement('div');
        st.scanEl.className = 'scan';
        st.scanEl.setAttribute('aria-hidden', 'true');
        st.scanEl.style.top = Math.round(top) + 'px';
        st.scanEl.style.setProperty('--vt-h', Math.max(0, Math.round(span)) + 'px');
        st.scanEl.addEventListener('animationend', function () { st.scanEl.remove(); }, { once: true });
        pinsEl.appendChild(st.scanEl);
      }
      return Math.round(100 + 1500 * Math.min(Math.max(rel, 0), 1));
    }
    function reveal(el, d) {
      if (d < 0) return;
      el.classList.add('in');
      el.style.animationDelay = d + 'ms';
      el.addEventListener('animationend', function () { el.classList.remove('in'); el.style.animationDelay = ''; }, { once: true });
    }
    function createMark(spec) {
      const g = doc.createElementNS(SVG_NS, 'g');
      g.setAttribute('class', 'mk');
      const rects = ['h', 'ln'].map(function (cls) {
        const r = doc.createElementNS(SVG_NS, 'rect');
        r.setAttribute('class', cls);
        r.setAttribute('rx', '3');
        r.setAttribute('ry', '3');
        g.appendChild(r);
        return r;
      });
      ink.appendChild(g);
      return { g: g, rects: rects, w: -1, h: -1, deep: null, dark: null, is: spec.is };
    }
    // the outline sits 4px outside the element; the 2px stroke is centred on that line
    function shapeMark(m, w, h, deep, dark) {
      m.w = w; m.h = h; m.deep = deep; m.dark = dark;
      m.rects.forEach(function (r) {
        r.setAttribute('x', '-4');
        r.setAttribute('y', '-4');
        r.setAttribute('width', String(Math.max(2, w + 8)));
        r.setAttribute('height', String(Math.max(2, h + 8)));
      });
      m.g.classList.toggle('deep', !!deep);
      m.g.classList.toggle('on-dark', !!dark);
    }
    function placeMark(m, box) { m.g.setAttribute('transform', 'translate(' + r1(box.x) + ' ' + r1(box.y) + ')'); }
    function showMark(m, on) { if (on) m.g.removeAttribute('display'); else m.g.setAttribute('display', 'none'); }
    function dropMark(m) { m.g.remove(); }

    // ------------------------------------------------------------------ layout (reads, then writes; rAF-batched)
    function schedule() {
      if (st.destroyed || st.raf) return;
      st.raf = raf(function () { st.raf = 0; layout(); });
    }
    function measure() {
      hs.setProperty('overflow', 'hidden', 'important');
      hs.setProperty('width', '0px', 'important');
      hs.setProperty('height', '0px', 'important');
      let W, H;
      if (docRoot) {
        const de = doc.documentElement;
        W = Math.max(de.scrollWidth, de.clientWidth);
        H = Math.max(de.scrollHeight, de.clientHeight, doc.body ? doc.body.scrollHeight : 0);
      } else {
        W = Math.max(rootEl.scrollWidth, rootEl.clientWidth);
        H = Math.max(rootEl.scrollHeight, rootEl.clientHeight);
      }
      hs.setProperty('width', W + 'px', 'important');
      hs.setProperty('height', H + 'px', 'important');
      hs.setProperty('overflow', CLIP, 'important');
      st.W = W; st.H = H;
      // CSS sticky only works if the nearest clipping ancestor really scrolls. A frame with overflow:hidden
      // (like .browser) traps it, so then the card and the pause box are placed by script instead.
      st.vclip = [];
      let trap = null, found = false;
      for (let p = host.parentElement, k = 0; p && p !== doc.documentElement && k < 60; p = p.parentElement, k++) {
        if (p === doc.body && docRoot) break;
        const cs = win.getComputedStyle(p);
        const ox = cs.overflowX, oy = cs.overflowY;
        if (ox === 'visible' && oy === 'visible') continue;
        st.vclip.push(p);
        if (!found && ox !== 'clip' && oy !== 'clip') {
          found = true;
          const scrolls = (oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight + 1;
          if (!scrolls) trap = p;
        }
      }
      const js = !!trap;
      if (js !== st.js) { st.js = js; applyClasses(); }
    }
    // a fixed or sticky bar across the top of the window (a site header) hides what is under it
    function stickyTop() {
      try {
        const vh = win.innerHeight || 800;
        let el = doc.elementFromPoint(Math.round((win.innerWidth || 800) / 2), 2);
        for (let k = 0; el && el !== doc.body && el !== doc.documentElement && k < 30; el = el.parentElement, k++) {
          if (el === host) return 0;
          const pos = win.getComputedStyle(el).position;
          if (pos === 'fixed' || pos === 'sticky') {
            const r = el.getBoundingClientRect();
            return (r.top <= 2 && r.bottom > 0 && r.bottom < vh / 3) ? r.bottom : 0;
          }
        }
      } catch (e) { /* ignore */ }
      return 0;
    }
    // the part of the host the reader can see now, in host coordinates
    function visible() {
      const hr = host.getBoundingClientRect();
      let top = stickyTop(), bottom = win.innerHeight || 800;
      for (let i = 0; i < st.vclip.length; i++) {
        const r = st.vclip[i].getBoundingClientRect();
        if (r.top > top) top = r.top;
        if (r.bottom < bottom) bottom = r.bottom;
      }
      return { y0: top - hr.top, y1: bottom - hr.top };
    }
    function place() {
      st.raf2 = 0;
      if (st.destroyed || !st.js) return;
      const v = visible();
      const H = st.H;
      const dh = (hasCard() && dock.firstChild) ? dock.offsetHeight : 0;
      const box = st.pause ? pz.firstChild : null;
      const bh = box ? box.offsetHeight : 0;
      if (dh && !st.float) {
        // bottom sheet: on the bottom edge of what the reader sees; side sheet: flush with the top edge
        const y = st.sheet ? clamp(v.y1 - dh, 0, Math.max(0, H - dh)) : clamp(v.y0, 0, Math.max(0, H - dh));
        dock.style.top = r1(y) + 'px';
      }
      // the pause sheet: centred in what the reader sees, so a sticky site header cannot hide its top
      if (box) box.style.top = r1(clamp(v.y0 + Math.max(16, (v.y1 - v.y0 - bh) / 2), 16, Math.max(16, H - bh - 16))) + 'px';
    }
    function schedulePlace() {
      if (st.destroyed || st.raf2 || st.raf) return;
      st.raf2 = raf(place);
    }
    // the card shows unless the reader chose marks only, or the host hides the bottom sheet ({ sheet: false })
    function hasCard() { return st.mode !== 'markup' && !(st.noSheet && st.sheet); }
    function isCollapsed() { return st.collapsed != null ? st.collapsed : st.sheet; }
    function layout() {
      if (st.destroyed) return;
      ensureAttached();
      pinHost();
      if (!rootEl.isConnected) return;
      if (allDefs().some(function (d) { return d.items.some(function (it) { return !it.el.isConnected; }); })) {
        st.clippers = new WeakMap();
        st.rescanned = false;
        st.defs = buildDefs();
        st.gdefs = buildGapDefs();
        renderNotesAndPins();
        renderCard();
        observeAnchors();
      }
      measure();
      const W = st.W, H = st.H;
      const visW = docRoot ? win.innerWidth : rootEl.clientWidth || W;
      // a side sheet needs room next to the page; below that, a bottom sheet that starts as one line
      const narrow = visW < 480, sheet = visW < 760;
      if (narrow !== st.narrow || sheet !== st.sheet) {
        st.narrow = narrow; st.sheet = sheet;
        applyClasses();
        if (st.noSheet) { renderCard(); renderSrList(); }
        updateCollapse();
        renderNotesAndPins();
      }
      const vh = win.innerHeight || 800;
      const inset = stickyTop();
      wrap.style.setProperty('--vt-top', Math.round(inset) + 'px');
      let visH = docRoot ? vh - inset : Math.min(rootEl.clientHeight || H, vh - inset);
      st.vclip.forEach(function (c) { if (c.clientHeight > 0) visH = Math.min(visH, c.clientHeight); });
      wrap.style.setProperty('--vt-max', Math.round(sheet ? clamp(Math.min(vh * 0.62, visH * 0.72) - 60, 140, 2000) : clamp(Math.min(vh, visH) - 64, 160, 2000)) + 'px');
      wrap.style.setProperty('--vt-vh', Math.round(Math.max(200, visH - 32)) + 'px');
      wrap.style.setProperty('--note-max', Math.round(clamp(W - 16, 120, 240)) + 'px');
      ink.setAttribute('width', String(W)); ink.setAttribute('height', String(H));

      const hr = host.getBoundingClientRect();
      // 1) boxes: where each finding points
      const anchors = {}; // finding index -> first box
      const deepUsed = new Set(); // several hidden elements can share one visible door: draw it once
      const specs = markDefs().map(function (s) {
        const it = s.it;
        let el = it.el;
        let box = boxOf(el, hr, it.small);
        let deep = false;
        if (!box) {
          const alt = deepTarget(it.el);
          if (alt) {
            box = boxOf(alt, hr, false);
            deep = !!box;
            el = alt;
            if (box && deepUsed.has(alt)) { s.is.forEach(function (i) { if (!anchors[i]) anchors[i] = box; }); box = null; }
            else if (box) deepUsed.add(alt);
          }
        }
        if (box) {
          box.x = clamp(box.x, -4, W); box.y = clamp(box.y, -4, H);
          box.dark = onDark(el);
          s.is.forEach(function (i) { if (!anchors[i]) anchors[i] = box; });
        }
        return { key: s.key, box: box, deep: deep, is: s.is };
      });
      // 2) outlines
      const seen = new Set();
      specs.forEach(function (s) {
        seen.add(s.key);
        let m = st.marks.get(s.key);
        if (!m) { m = createMark(s); st.marks.set(s.key, m); if (s.box) reveal(m.g, revealDelay(s.box.y, H)); }
        m.is = s.is;
        if (!s.box) { showMark(m, false); return; }
        showMark(m, true);
        const w = Math.round(s.box.w), h = Math.round(s.box.h);
        if (Math.abs(w - m.w) > 1 || Math.abs(h - m.h) > 1 || m.deep !== s.deep || m.dark !== s.box.dark) shapeMark(m, w, h, s.deep, s.box.dark);
        placeMark(m, s.box);
      });
      st.marks.forEach(function (m, k) { if (!seen.has(k)) { dropMark(m); st.marks.delete(k); } });

      // 3) the side the side sheet docks to: the one with fewer marks under it (ties keep the current side)
      const reserve = (!sheet && hasCard() && dock.firstChild) ? dock.offsetWidth : 0;
      if (reserve && !(st.float && st.corner !== 'auto')) {
        let l = 0, r = 0;
        Object.keys(anchors).forEach(function (k) { const a = anchors[k]; if (a.x + a.w > W - reserve) r++; if (a.x < reserve) l++; });
        const left = l < r ? true : (r < l ? false : st.dockLeft);
        if (left !== st.dockLeft) { st.dockLeft = left; applyClasses(); }
      }

      // 4) numbered markers at the top-left outside corner of each finding's first mark
      const showPins = st.mode !== 'card';
      const pinPos = {};
      const placed = [];
      allDefs().forEach(function (d) {
        const p = st.pins.get(d.key);
        if (!p) return;
        const a = anchors[d.i];
        if (!showPins || !a) { p.classList.remove('on'); return; }
        let x = clamp(a.x - 20, 2, Math.max(2, W - 22)), y = clamp(a.y - 20, 2, Math.max(2, H - 22));
        for (let guard = 0; guard < 30 && placed.some(function (q) { return Math.abs(q.x - x) < 22 && Math.abs(q.y - y) < 22; }); guard++) {
          x += 24;
          if (x > W - 22) { x = clamp(a.x - 20, 2, Math.max(2, W - 22)); y += 24; }
        }
        placed.push({ x: x, y: y });
        pinPos[d.i] = { x: x, y: y };
        p.classList.toggle('on-dark', !!a.dark);
        p.classList.add('on');
        if (p.classList.contains('pend')) { p.classList.remove('pend'); reveal(p, revealDelay(a.y, H)); }
        p.style.left = r1(x) + 'px'; p.style.top = r1(y) + 'px';
      });

      // 5) marks-only mode: the open marker's one line, just under it
      allDefs().forEach(function (d) {
        const n = st.notes.get(d.key);
        if (!n) return;
        const pp = pinPos[d.i];
        if (hasCard() || st.pinOpen !== d.i || !pp) { n.classList.remove('on'); return; }
        const w = n.offsetWidth;
        n.style.left = r1(clamp(pp.x, 4, Math.max(4, W - w - 4))) + 'px';
        n.style.top = r1(pp.y + 26) + 'px';
        n.classList.add('on');
      });
      place();
    }

    // ------------------------------------------------------------------ the card
    function valueText(v) {
      if (v == null) return '';
      if (typeof v === 'boolean') return tr(v ? 'yes' : 'no');
      if (typeof v === 'number') return num(v);
      if (typeof v === 'object') {
        if (typeof v.amount === 'number') return money(v.amount, v.currency) + (v.period ? ' / ' + pk(v.period) : '');
        if (v.en || v.nl || v.fr) return pk(v);
        if (v.text) return String(v.text);
        return '';
      }
      return String(v);
    }
    function hasKey(k) { const i = I(); return !!(i.has && i.has(k)); }
    function fieldText(k, fld) {
      const v = fld.value;
      if (v == null) return '';
      if (k === 'minTerm' && typeof v === 'number' && fld.prepaid && (!fld.unit || fld.unit === 'months')) return fld.billed && typeof fld.billed.amount === 'number' ? tr('val.upfrontAmt', { n: v, amount: money(fld.billed.amount, fld.billed.currency) }) : tr('val.upfront', { n: v });
      if (k === 'minTerm' && typeof v === 'number') return (!fld.unit || fld.unit === 'months') ? tr('val.months', { n: v }) : num(v) + ' ' + fld.unit;
      if (v && typeof v === 'object' && typeof v.amount === 'number') {
        return money(v.amount, v.currency) + (v.period ? (hasKey('per.' + v.period) ? ' ' + tr('per.' + v.period) : ' / ' + v.period) : '') +
          (v.today && typeof v.today.amount === 'number' ? ' (' + tr('val.today', { amount: money(v.today.amount, v.today.currency) }) + ')' : '');
      }
      if (typeof v === 'string') {
        const pre = k === 'recurring' ? 'every.' : (k === 'cancelPath' || k === 'humanContact') ? 'via.' : '';
        if (pre && hasKey(pre + v)) return tr(pre + v) + (k === 'recurring' && fld.upfront && hasKey('val.paidUpfront') ? ' (' + tr('val.paidUpfront') + ')' : '');
      }
      return valueText(v);
    }
    function unitWord(unit, one) {
      const key = (one ? 'unit1.' : 'unit.') + unit;
      const i = I();
      return (i.has && i.has(key)) ? tr(key) : String(unit || '');
    }
    function helpItems() {
      const R = st.report;
      const list = [];
      const seen = new Set();
      const add = function (h) { if (h && !seen.has(h.id || h.name)) { seen.add(h.id || h.name); list.push(h); } };
      const fromEngine = (R && R.decision && Array.isArray(R.decision.help)) ? R.decision.help : [];
      const safety = !!(R && R.findings.some(function (f) { return f.stake === 'safety'; }));
      // The engine picks the help for the person's country; the Europe-wide defaults only stand in for an older engine.
      const routed = fromEngine.some(function (h) { return !!h.role; });
      if (!routed && st.minor && R && R.findings.length) add(fromEngine.find(function (h) { return h.id === 'childfocus'; }) || DEFAULT_HELP.childfocus);
      fromEngine.forEach(add);
      if (!routed && safety) add(fromEngine.find(function (h) { return h.id === 'safeonweb'; }) || DEFAULT_HELP.safeonweb);
      return list;
    }
    // help contacts as text lines; compact (the pause sheet): one line each, the name and one way to reach them.
    // Names, numbers and links come from the engine's own tables (veto-core.js HELP, EU_HELP ...), never from the page;
    // a link is only ever http(s), and the phone and mail forms are checked by pattern before they are used.
    function helpList(items, compact) {
      return mk('ul', { class: 'help' + (compact ? ' compact' : '') }, items.map(function (it) {
        const contact = String(it.contact || '');
        let ct = null, bare = null;
        if (/^[\d\s+]{3,}$/.test(contact)) { bare = mk('a', { class: 'ct', href: 'tel:' + contact.replace(/\s/g, '') }, [contact]); ct = [tr('help.call') + ' ', bare]; }
        else if (/^[^@\s]+@[^@\s]+$/.test(contact)) { bare = mk('a', { class: 'ct', href: 'mailto:' + contact }, [contact]); ct = [tr('help.write') + ' ', bare]; }
        const url = safeUrl(it.url);
        if (!ct && contact && !(url && shortUrl(contact).toLowerCase() === shortUrl(url).toLowerCase())) { bare = mk('span', { class: 'ct' }, [contact]); ct = [bare]; }
        const link = url ? mk('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, [shortUrl(url)]) : null;
        if (compact) return mk('li', null, [mk('span', { class: 'who' }, [it.name || it.id || '']), ': ', bare || link]);
        const note = it.note ? pk(it.note) : it.id && I().has && I().has('help.' + it.id) ? tr('help.' + it.id) : '';
        return mk('li', null, [mk('span', { class: 'who' }, [it.name || it.id || '']), note ? mk('span', { class: 'nt' }, [note]) : null,
          ct ? mk('div', null, ct) : null, link]);
      }));
    }
    // ------------------------------------------------------------------ wave 2 helpers
    function hasSafety() { const R = st.report; return !!(R && R.findings.some(function (f) { return f.stake === 'safety'; })); }
    function engineWanted() { const R = st.report; return !!(R && R.decision && R.decision.action === 'pause' && !st.skipPause); }
    // A promise contradicted by a term that binds you (a minimum term, a renewal, a fee to leave, a trial that turns
    // paid): the pause also comes when the reader signs up for exactly that offer, even if the engine only flags it.
    const BIND_GAPS = ['min_term', 'auto_renew', 'cancel_fee', 'free_trial_converts'];
    function bindingGaps() {
      const R = st.report;
      if (!R || st.skipPause) return [];
      return R.truthGaps.filter(function (g) { return g && BIND_GAPS.indexOf(g.kind) >= 0; });
    }
    function gapOnly() { return !engineWanted() && st.pauseOn === 'commit' && bindingGaps().length > 0; }
    function pauseWanted() { return engineWanted() || gapOnly(); }
    // 'armed': the pause waits for the commit moment; 'passed': the reader chose to continue; '' otherwise
    function commitState() {
      if (st.pauseOn !== 'commit' || !pauseWanted()) return '';
      if (st.passed && !(hasSafety() && !st.passed.safety)) return 'passed';
      return 'armed';
    }
    function priceText(p) {
      return money(p.amount, p.currency) + (p.period && hasKey('per.' + p.period) ? ' ' + tr('per.' + p.period) : '');
    }
    function armedText() {
      if (gapOnly()) {
        const C = st.report.commitment, p = C && C.price && C.price.value;
        if (p && typeof p.amount === 'number') return tr('commit.armedGap', { v: priceText(p) });
      }
      return tr(st.minor ? 'commit.armedMinor' : 'commit.armed');
    }
    // how long the pause lasts: the engine's own wait (30 s for money, 60 s when safety is at stake); a pause for
    // fine print alone gets 30 s; under 16 the engine already reports 20 s (core decision.pauseSeconds), so a teenager
    // is not kept waiting long enough to give up on Veto. A fine-print-only pause has no engine number: 20 s under 16.
    const GAP_SECS = 30, GAP_SECS_MINOR = 20;
    function pauseSecs() {
      const R = st.report;
      const own = R && R.decision && R.decision.action === 'pause' ? Math.round(Number(R.decision.pauseSeconds) || 0) : 0;
      const s = own || (bindingGaps().length ? (st.minor ? GAP_SECS_MINOR : GAP_SECS) : 0);
      return clamp(s, 0, 600);
    }
    function commitBanner() {
      const c = commitState();
      if (!c) return null;
      return mk('p', { class: 'lede armed' + (c === 'passed' ? ' done' : '') }, [c === 'passed' ? tr('commit.passed') : armedText()]);
    }
    function voiceApi() { const v = root.Veto && root.Veto.voice; return v && typeof v.speak === 'function' ? v : null; }
    // quiet text links: Read aloud, Ask someone (and, in the card, Report it). Returns a list of nodes.
    function toolsNodes(where, extra) {
      const v = voiceApi();
      const on = st.speakingIn === where;
      const msg = st.toolMsg[where] || '';
      const ask = st.askText[where] || '';
      return [
        mk('div', { class: 'tools', role: 'group', 'aria-label': 'Veto' }, [
          v ? mk('button', { type: 'button', class: 'tool', 'data-act': 'speak', 'data-where': where, 'aria-pressed': String(on) }, [mk('span', { class: 'tl' }, [tr(on ? 'voice.stop' : 'voice.read')])]) : null,
          mk('button', { type: 'button', class: 'tool', 'data-act': 'askp', 'data-where': where, 'aria-describedby': 'vt-askd-' + where }, [tr('askp.button')]),
          extra || null,
          mk('span', { class: 'sr', id: 'vt-askd-' + where }, [tr('askp.label')])
        ]),
        mk('p', { class: 'tstat', 'data-tstat': where }, [msg]),
        ask ? mk('label', { class: 'askbox' }, [mk('span', { class: 'lbl' }, [tr('askp.field')]), mk('textarea', { readonly: '', rows: '4', 'data-askbox': where }, [ask])]) : null
      ];
    }
    // weeks of pocket money for an amount in euros; { n, nodes, text } or null
    function pocket(amount, currency) {
      const pm = st.pocketMoney, a = Number(amount);
      if (!(pm > 0) || !(a > 0) || (currency && currency !== 'EUR')) return null;
      const w = a / pm, pmTxt = money(pm, 'EUR');
      if (w < 1) { const s = tr('pocket.less', { pm: pmTxt }); return { n: w, text: s, nodes: [s] }; }
      const r = Math.round(w * 10) / 10;
      const s = tr('pocket.weeks', { n: r, w: '\u0001', pm: pmTxt });
      return { n: r, text: s.replace('\u0001', num(r)), nodes: withSlot(s, mk('b', null, [num(r)])) };
    }
    function payAmount() {
      const R = st.report;
      if (!R) return null;
      if (R.trueCost && R.trueCost.spend && typeof R.trueCost.spend.amount === 'number') return { amount: R.trueCost.spend.amount, currency: R.trueCost.spend.currency || 'EUR' };
      const p = R.commitment && R.commitment.price && R.commitment.price.value;
      if (p && typeof p.amount === 'number') return { amount: p.amount, currency: p.currency || 'EUR', period: p.period };
      return null;
    }
    function reportLink() {
      const R = st.report;
      if (!R || !R.findings.some(function (f) { return f.stake === 'money' || f.stake === 'data'; })) return null;
      // where to report an unfair practice: the engine picks it for the person's country; Belgium stays the fallback
      const to = R.decision && R.decision.report && safeUrl(R.decision.report.url) ? R.decision.report : null;
      if (!to && R.decision && 'report' in R.decision) return null;   // the engine knows the country and has no service for it
      const url = to ? safeUrl(to.url) : REPORT_URL;
      const full = tr('report.lead') + ' ' + (to ? tr('report.to', { name: to.name }) : tr('report.link')) + ' (' + shortUrl(url) + ')';
      return mk('a', { class: 'tool rep', href: url, target: '_blank', rel: 'noopener noreferrer', title: full, 'aria-label': full }, [tr('report.short')]);
    }
    function sentence(s) { s = clean(s); return s && !/[.!?…:]$/.test(s) ? s + '.' : s; }
    function verdictText() {
      const R = st.report;
      if (!R) return tr('card.noReport');
      const act = (R.decision && R.decision.action) || (R.findings.length ? 'flag' : 'allow');
      return tr('card.verdict.' + (['allow', 'flag', 'pause', 'block'].indexOf(act) >= 0 ? act : 'flag'));
    }
    function payLine() {
      const p = payAmount();
      if (!p) return '';
      const amt = money(p.amount, p.currency) + (p.period && hasKey('per.' + p.period) ? ' ' + tr('per.' + p.period) : '');
      const pk2 = pocket(p.amount, p.currency);
      return tr('voice.you.pay', { v: amt }) + (pk2 ? ' ' + pk2.text : '');
    }
    /** Plain text of what Veto says, for reading aloud: the card, or the pause sheet. */
    function plainSummary(where) {
      const R = st.report;
      if (!R) return tr('card.noReport');
      const out = [];
      if (where === 'pause' && st.pause) {
        const P0 = st.pause;
        out.push(tr('live.paused'), sentence(pauseTitle(P0)), pauseLead(P0));
        if (P0.pending && P0.pending.label) out.push(sentence(tr('pause.heldWhat', { what: P0.pending.label })));
        const q = criticalAsk();
        if (q) out.push(tr('card.ask') + ' ' + sentence(q));
        const ans = pauseAnswer(P0);
        if (ans) out.push(ans.text);
        (R.decision.reasons || []).map(pk).filter(Boolean).forEach(function (r) { out.push(sentence(r)); });
        const pl = payLine(); if (pl) out.push(pl);
        out.push(P0.ready ? tr('pause.ready') : sentence(tr('pause.wait', { s: Math.max(0, Math.ceil((P0.end - Date.now()) / 1000)) })));
        out.push(tr('pause.choice'));
        return out.join(' ');
      }
      out.push(sentence(tr('voice.verdict', { v: verdictText() })));
      out.push(summaryLive());
      const c = commitState();
      if (c) out.push(c === 'passed' ? tr('commit.passed') : armedText());
      const defs = st.defs.slice().sort(function (a, b) { return (Number(b.f.severity) || 0) - (Number(a.f.severity) || 0); });
      defs.slice(0, 4).forEach(function (d, k) {
        out.push((k + 1) + '. ' + sentence(pk(d.f.title) || d.f.code) + ' ' + sentence(pk(d.f.explain)));
      });
      if (defs.length > 4) out.push(tr('voice.more', { n: defs.length - 4 }));
      if (R.truthGaps.length) out.push(tr('voice.gaps', { n: R.truthGaps.length }));
      const pl = payLine(); if (pl) out.push(pl);
      const q = criticalAsk();
      if (q) out.push(tr('card.ask') + ' ' + sentence(q));
      return out.filter(Boolean).join(' ');
    }
    /** The short message a reader can send to someone they trust. */
    function askMessage() {
      const R = st.report;
      const bits = [sentence(verdictText())];
      if (R && R.findings.length) {
        const titles = st.defs.slice().sort(function (a, b) { return (Number(b.f.severity) || 0) - (Number(a.f.severity) || 0); })
          .slice(0, 3).map(function (d) { return pk(d.f.title) || d.f.code; }).filter(Boolean);
        bits.push(sentence(tr('card.count', { n: R.findings.length }) + ': ' + titles.join('; ') + (R.findings.length > 3 ? '; …' : '')));
      }
      const pl = payLine(); if (pl) bits.push(pl);
      const q = criticalAsk(); if (q) bits.push(sentence(q));
      let msg = tr('askp.msg', { summary: bits.join(' ') });
      const u = safeUrl(st.url);
      if (u) msg += '\n' + tr('askp.page', { url: shortUrl(u) });
      return msg;
    }
    function setToolMsg(where, msg) {
      st.toolMsg[where] = msg || '';
      const box = where === 'pause' ? pz : dock;
      const el = box.querySelector('[data-tstat="' + where + '"]');
      if (el) el.textContent = st.toolMsg[where];
      if (msg) { st.lastLive = ''; announce(msg); }
    }
    function syncSpeakButtons() {
      Array.prototype.forEach.call(wrap.querySelectorAll('[data-act="speak"]'), function (b) {
        const on = st.speakingIn === b.getAttribute('data-where');
        b.setAttribute('aria-pressed', String(on));
        const tl = b.querySelector('.tl'); if (tl) tl.textContent = tr(on ? 'voice.stop' : 'voice.read');
      });
    }
    function stopSpeaking() {
      if (!st.speakingIn) return;
      st.speakingIn = '';
      const v = voiceApi();
      if (v) { try { v.stop(); } catch (e) { /* ignore */ } }
      syncSpeakButtons();
    }
    function toggleSpeak(where) {
      const v = voiceApi();
      if (!v) return;
      if (st.speakingIn === where) { stopSpeaking(); setToolMsg(where, ''); return; }
      stopSpeaking();
      if (typeof v.available === 'function' && !v.available(st.lang)) { setToolMsg(where, tr('voice.unavailable')); return; }
      let res = null;
      try {
        res = v.speak(plainSummary(where), st.lang, {
          rate: opts.voiceRate,
          onend: function () { if (st.destroyed || st.speakingIn !== where) return; st.speakingIn = ''; syncSpeakButtons(); }
        });
      } catch (e) { res = { ok: false, reason: 'error' }; }
      if (!res || !res.ok) { setToolMsg(where, res && res.reason === 'no-local-voice' ? tr('voice.noVoice') : tr('voice.unavailable')); return; }
      st.speakingIn = where;
      syncSpeakButtons();
      setToolMsg(where, res.matched === false ? tr('voice.noVoice') : tr('voice.reading'));
      emit({ type: 'speak', where: where });
    }
    function askSomeone(where, btn) {
      const msg = askMessage();
      const box = where === 'pause' ? pz : dock;
      const fallback = function () {
        st.askText[where] = msg;
        let ta = box.querySelector('[data-askbox="' + where + '"]');
        if (!ta) {
          const stat = box.querySelector('[data-tstat="' + where + '"]');
          const lab = mk('label', { class: 'askbox' }, [mk('span', { class: 'lbl' }, [tr('askp.field')]), mk('textarea', { readonly: '', rows: '4', 'data-askbox': where })]);
          if (stat && stat.parentNode) stat.parentNode.insertBefore(lab, stat.nextSibling); else box.appendChild(lab);
          ta = lab.querySelector('textarea');
        }
        ta.value = msg;
        setToolMsg(where, tr('askp.manual'));
        try { ta.focus({ preventScroll: false }); ta.select(); } catch (e) { /* ignore */ }
      };
      emit({ type: 'ask', where: where, text: msg });
      let p = null;
      try {
        const cb = win.navigator && win.navigator.clipboard;
        if (cb && typeof cb.writeText === 'function') p = cb.writeText(msg);
      } catch (e) { p = null; }
      if (!p || typeof p.then !== 'function') { fallback(); return; }
      p.then(function () {
        if (st.destroyed) return;
        st.askText[where] = '';
        const old = box.querySelector('[data-askbox="' + where + '"]');
        if (old && old.parentNode && old.parentNode.parentNode) old.parentNode.parentNode.removeChild(old.parentNode);
        setToolMsg(where, tr('askp.copied'));
        if (btn && btn.isConnected) btn.focus({ preventScroll: true });
      }, function () { if (!st.destroyed) fallback(); });
    }
    function emit(a) {
      if (typeof opts.onAction !== 'function') return;
      a.report = st.report;
      try { opts.onAction(a); } catch (e) { if (root.console) root.console.error('[veto-sensor] onAction failed', e); }
    }

    // One count everywhere (card heading, bottom sheet, live announcement), the same as a host's side panel:
    // the tricks plus the gaps between the page and its fine print. The engine's own report.counts wins if it has one.
    function counts() {
      const R = st.report;
      if (!R) return { tricks: 0, gaps: 0, total: 0 };
      const c = R.counts;
      const tricks = c && typeof c.tricks === 'number' ? c.tricks : R.findings.length;
      const gaps = c && typeof c.gaps === 'number' ? c.gaps : R.truthGaps.length;
      return { tricks: tricks, gaps: gaps, total: c && typeof c.total === 'number' ? c.total : tricks + gaps };
    }
    function foundCount() { return counts().total; }
    // every money amount written on the page (to check a computed total against what the page itself shows)
    function pagePrices(el) {
      const text = textOf(el || rootEl), out = [];
      [[new RegExp(PRICE_PRE.source, 'gi'), 3], [new RegExp(PRICE_POST.source, 'gi'), 1]].forEach(function (p) {
        let m, k = 0;
        while ((m = p[0].exec(text)) && k++ < 400) { const v = parseAmount(m[p[1]]); if (isFinite(v)) out.push(Math.round(v * 100) / 100); }
      });
      return out;
    }
    // extras ticked for you: the total without them, shown only when the page itself shows that amount too
    function withoutExtras() {
      const R = st.report;
      const p = R && R.commitment && R.commitment.price && R.commitment.price.value;
      if (!p || typeof p.amount !== 'number' || p.period) return null;
      const cur = p.currency || 'EUR';
      let sum = 0, n = 0;
      const seen = new Set();
      st.defs.forEach(function (d) {
        if (!d.f || d.f.code !== 'preticked_addon') return;
        d.items.forEach(function (it) {
          if (seen.has(it.id) || it.layer > 1) return; // an extra hidden in a later step is not in this total
          seen.add(it.id);
          const pr = parsePrice(nameOf(it.el, it.tag, ''));
          if (pr && pr.amount > 0 && (pr.currency || 'EUR') === cur) { sum += pr.amount; n++; }
        });
      });
      const rest = Math.round((p.amount - sum) * 100) / 100;
      if (!n || !(rest > 0)) return null;
      if (!pagePrices().some(function (v) { return Math.abs(v - rest) < 0.005; })) return null;
      return { total: p.amount, rest: rest, currency: cur };
    }
    function totLine(label, value, cls, sub) {
      return mk('p', { class: 'tot' + (cls ? ' ' + cls : '') }, [mk('span', null, [label, sub ? mk('span', { class: 'sub' }, [sub]) : null]), mk('b', null, [value])]);
    }
    function cardNode() {
      const R = st.report;
      const head = function (count) {
        const c = isCollapsed();
        return [mk('div', { class: 'handle', 'aria-hidden': 'true' }),
          mk('header', { class: 'hd' }, [
            mk('h2', null, [mk('span', { class: 'h-open' }, [tr('card.title')]), mk('span', { class: 'h-min' }, [count])]),
            mk('button', { type: 'button', class: 'tg', 'data-act': 'toggle', 'aria-expanded': String(!c), 'aria-controls': 'vt-body', 'aria-label': tr(c ? 'card.showLabel' : 'card.hideLabel') },
              [mk('span', { class: 'tgt' }, [tr(c ? 'card.show' : 'card.hide')])])
          ])];
      };
      if (!R) {
        return mk('section', { class: 'card', 'aria-label': tr('card.label') }, [mk('p', { class: 'okl plain' }, [tr('card.noReport')])]);
      }
      const F = R.findings, n = F.length;
      const total = foundCount();
      const act = (R.decision && R.decision.action) || (n ? 'flag' : 'allow');
      const ms = typeof R.ms === 'number' ? (Math.round(R.ms * 100) / 100) : null;
      const stamp = ms != null ? mk('p', { class: 'stamp' }, withSlot(tr('card.checked', { ms: '\u0001' }), mk('span', { class: 'ms' }, [num(ms) + ' ms']))) : null;
      // nothing found: one line, in green
      if (!total) {
        return mk('section', { class: 'card quiet', 'aria-label': tr('card.label') }, [mk('p', { class: 'okl' }, [tr('card.nothing')])]);
      }
      const body = [];
      if (act === 'pause' && st.skipPause) {
        const q = criticalAsk();
        body.push(mk('p', { class: 'lede' }, [tr('card.skipped') + (q ? ' ' : ''), q ? mk('i', null, [q]) : null]));
      }
      body.push(commitBanner());
      // 1. what Veto found, numbered like the markers on the page
      if (n) {
        body.push(mk('ol', { class: 'found' }, listDefs().map(function (d) {
          const f = d.f;
          const extra = [d.extra, d.deep ? tr('card.deep', { n: d.deep }) : ''].filter(Boolean).join(', ');
          return mk('li', { class: 'trick', id: 'vt-t-' + d.i, tabindex: '-1' }, [
            mk('p', { class: 'tt' }, [(pk(f.title) || f.code || '') + (extra ? ' ' : ''), extra ? mk('span', { class: 'x' }, [extra]) : null]),
            f.explain ? mk('p', { class: 'ex' }, [pk(f.explain)]) : null,
            f.ask ? mk('p', { class: 'ask' }, [pk(f.ask)]) : null,
            f.todo ? mk('p', { class: 'do' }, [mk('b', null, [tr('card.do')]), ' ' + pk(f.todo)]) : null,
            !d.items.length && noPlaceQuote(f) ? mk('p', { class: 'ask' }, [tr('card.noPlace', { q: noPlaceQuote(f) })]) : null,
            mk('div', { class: 'lnks' }, [
              d.items.length ? mk('button', { type: 'button', class: 'lnk', 'data-act': 'show', 'data-i': d.i }, [tr('card.showOnPage')]) : null,
              st.dismiss && f.code ? dismissBtn(f) : null
            ])
          ]);
        })));
      }
      // 2. claim vs fine print: each promise once, then every line of fine print that contradicts it
      if (R.truthGaps.length) {
        const groups = [], byClaim = new Map();
        R.truthGaps.forEach(function (g) {
          const cq = clean((g.claim && g.claim.quote) || '');
          let gr = byClaim.get(cq);
          if (!gr) { gr = { claim: cq, facts: [], seen: new Set() }; byClaim.set(cq, gr); groups.push(gr); }
          const fq = clean((g.fact && g.fact.quote) || '');
          if (fq && !gr.seen.has(fq)) { gr.seen.add(fq); gr.facts.push({ q: fq, kind: g.kind && I().has && I().has('gap.' + g.kind) ? tr('gap.' + g.kind) : '' }); }
        });
        body.push(mk('section', { class: 'sec', id: 'vt-gaps', tabindex: '-1' }, [
          mk('h3', null, [st.gdefs.length && st.mode !== 'card' ? mk('span', { class: 'star', 'aria-hidden': 'true' }, ['* ']) : null, tr('card.claimVsFine')]),
          groups.map(function (gr) {
            return mk('div', { class: 'cvf' }, [
              gr.claim ? [mk('span', { class: 'lbl' }, [tr('card.pageSays')]), mk('span', { class: 'q' }, [gr.claim])] : null,
              gr.facts.map(function (f) {
                return [mk('span', { class: 'lbl' }, [tr('card.fineSays') + (f.kind ? ' (' + f.kind.charAt(0).toLowerCase() + f.kind.slice(1) + ')' : '')]), mk('span', { class: 'q' }, [f.q])];
              })
            ]);
          })
        ]));
      }
      // 3. what you actually agree to (only when the page sells something that recurs or binds you)
      const C = R.commitment;
      if (C && ((C.recurring && C.recurring.value != null) || (C.minTerm && C.minTerm.value != null))) {
        const rows = FIELDS.filter(function (k) { return C[k] && C[k].value != null; });
        const nf = Array.isArray(C.notFound) ? C.notFound.filter(function (k) { return typeof k === 'string'; }) : [];
        body.push(mk('section', { class: 'sec' }, [
          mk('h3', null, [tr('card.agree')]),
          mk('dl', { class: 'xr' }, rows.map(function (k) { return [mk('dt', null, [tr('field.' + k)]), mk('dd', null, [fieldText(k, C[k])])]; })),
          nf.length ? mk('p', { class: 'nf' }, [tr('card.notFound') + ': ' + nf.map(function (k) { return I().has && I().has('field.' + k) ? tr('field.' + k).toLowerCase() : k; }).join(', ') + '.']) : null
        ]));
      }
      // 4. the true total. Game money: what the item costs in real money, and a box to try another amount.
      const T = R.trueCost;
      const GM = R.gameMoney;
      const wx = withoutExtras();
      if ((T && T.spend) || (GM && GM.bundles && GM.bundles.length)) {
        const cur = (T && T.spend && T.spend.currency) || (GM && GM.bundles[0].currency) || 'EUR';
        const unitKey = (T && T.unit) || (GM && GM.unit) || 'units';
        const U = unitWord(unitKey, false);
        const item = (T && T.item) || {};
        const linesFor = function (C, units) {
          const out = [];
          if (units != null) out.push(totLine(tr('card.want'), num(units) + ' ' + U));
          if (!C) { out.push(mk('p', { class: 'nf' }, [tr('card.calcNone')])); return out; }
          if (Array.isArray(C.plan) && C.plan.length) {
            out.push(totLine(tr('card.plan'), C.plan.map(function (p) {
              return (p.count > 1 ? p.count + ' × ' : '') + num(p.units) + ' ' + U;
            }).join(' + ')));
          }
          out.push(totLine(tr('card.youPay'), money(C.spend.amount, C.spend.currency || cur), 'main'));
          if (C.leftoverUnits != null && C.leftoverUnits > 0) {
            const lv = C.leftoverValue && typeof C.leftoverValue.amount === 'number' ? ', ' + tr('card.worth', { v: money(C.leftoverValue.amount, C.leftoverValue.currency || cur) }) : '';
            out.push(totLine(tr('card.leftover', { unit: U }), num(C.leftoverUnits) + lv, '', tr('card.leftoverNote')));
          }
          const pk4 = pocket(C.spend.amount, C.spend.currency || cur);
          if (pk4) out.push(mk('p', { class: 'pm' }, pk4.nodes));
          return out;
        };
        const outEl = mk('div', { class: 'calc-out', 'aria-live': 'polite' }, []);
        const Ut = root.Veto && root.Veto.util;
        const canCalc = !!(GM && GM.bundles && GM.bundles.length && Ut && typeof Ut.trueCostFor === 'function');
        const calcKey = canCalc ? JSON.stringify([GM.unit, GM.bundles]) : '';
        const typed = canCalc && st.calc && st.calc.key === calcKey ? st.calc.units : null;
        const show = function (units) {
          let C = null;
          if (T && T.spend && item.units != null && units === item.units) C = T;
          else if (units > 0 && canCalc) C = Ut.trueCostFor(GM.bundles, units, GM.balance || 0);
          setKids(outEl, units > 0 ? linesFor(C, units) : null);
        };
        const kids = [mk('h3', null, [tr('card.trueCost')])];
        if (canCalc) {
          const inp = mk('input', { type: 'number', id: 'vt-calc', inputmode: 'numeric', min: '1', step: '1', 'data-act': 'calc',
            value: String(typed != null ? typed : (item.units != null ? item.units : '')) });
          inp.addEventListener('input', function () {
            const n = Math.round(Number(inp.value));
            st.calc = { key: calcKey, units: n > 0 ? n : null };
            show(n > 0 ? n : 0);
          });
          // The page must not see the keys typed here (a game may use them as shortcuts).
          ['keydown', 'keyup', 'keypress'].forEach(function (t) { inp.addEventListener(t, function (e) { e.stopPropagation(); }); });
          kids.push(mk('div', { class: 'calc' }, [
            mk('label', { for: 'vt-calc' }, [tr('card.calcAsk', { unit: U })]),
            mk('div', { class: 'row' }, [inp, mk('span', null, [U])]),
            mk('span', { class: 'hint' }, [tr('card.calcHint', { unit: U })])
          ]));
        }
        kids.push(outEl);
        show(typed != null ? typed : (item.units != null ? item.units : 0));
        body.push(mk('section', { class: 'sec' }, kids));
      } else if (wx) {
        const pk5 = pocket(wx.total, wx.currency);
        body.push(mk('section', { class: 'sec' }, [mk('h3', null, [tr('card.trueCost')]),
          totLine(tr('card.total'), money(wx.total, wx.currency)),
          totLine(tr('card.withoutExtras'), money(wx.rest, wx.currency), 'main'),
          pk5 ? mk('p', { class: 'pm' }, pk5.nodes) : null]));
      } else {
        const pv = C && C.price && C.price.value;
        const pk3 = pv && typeof pv.amount === 'number' ? pocket(pv.amount, pv.currency) : null;
        if (pk3) body.push(mk('p', { class: 'pm sec' }, pk3.nodes));
      }
      // 5. people to talk to
      const help = helpItems();
      if (help.length) body.push(mk('section', { class: 'sec' }, [mk('h3', null, [tr('card.help')]), helpList(help)]));
      // 6. a quiet footer: text links, then how and where Veto checked, once
      body.push(mk('div', { class: 'ft' }, [toolsNodes('card', reportLink()), stamp,
        R.quotesVerified === false ? mk('p', { class: 'stamp' }, [tr('card.unverified')]) : null]));
      return mk('section', { class: 'card' + (isCollapsed() ? ' collapsed' : ''), 'aria-label': tr('card.label') }, [
        head(tr('card.found', { n: total })),
        mk('div', { class: 'body', id: 'vt-body' }, body)
      ]);
    }
    function renderCard() {
      if (!hasCard()) { if (dock.firstChild) setKids(dock, null); st.cardSig = ''; return; }
      const R = st.report;
      const sig = JSON.stringify([st.lang, st.mode, st.minor, st.skipPause, commitState(), st.pocketMoney, !!voiceApi(), R &&[R.engine, R.findings, R.truthGaps, R.trueCost, R.gameMoney, R.commitment, R.pressure, R.decision, R.quotesVerified],
        allDefs().map(function (d) { return [d.key, d.items.length, d.deep, d.extra, d.no]; })]);
      if (sig === st.cardSig && dock.firstChild) {
        const msEl = dock.querySelector('.ms');
        if (msEl && R && typeof R.ms === 'number') msEl.textContent = num(Math.round(R.ms * 100) / 100) + ' ms';
        return;
      }
      st.cardSig = sig;
      const body = dock.querySelector('.body');
      const scroll = body ? body.scrollTop : 0;
      const a = sr.activeElement;
      const focusSel = a && dock.contains(a) ? (a.getAttribute('data-act') ? '[data-act="' + a.getAttribute('data-act') + '"]' + (a.getAttribute('data-i') ? '[data-i="' + a.getAttribute('data-i') + '"]' : '') : (a.id ? '#' + a.id : null)) : null;
      setKids(dock, cardNode());
      dock.classList.toggle('min', isCollapsed());
      const nb = dock.querySelector('.body');
      if (nb && scroll) nb.scrollTop = scroll;
      if (focusSel) { const f = dock.querySelector(focusSel); if (f) f.focus({ preventScroll: true }); }
    }
    function updateCollapse() {
      const card = dock.querySelector('.card');
      if (!card) return;
      const c = isCollapsed();
      card.classList.toggle('collapsed', c);
      dock.classList.toggle('min', c);
      const b = card.querySelector('.tg');
      if (b) {
        b.setAttribute('aria-expanded', String(!c));
        b.setAttribute('aria-label', tr(c ? 'card.showLabel' : 'card.hideLabel'));
        const tt = b.querySelector('.tgt');
        if (tt) tt.textContent = tr(c ? 'card.show' : 'card.hide');
      }
    }
    function renderSrList() {
      // without the card (marks only, or the host hides the sheet): keep a text equivalent of every mark for screen readers
      if (hasCard() || !st.report || !st.report.findings.length) { setKids(srList, null); return; }
      const cs = commitState();
      setKids(srList, [
        mk('h2', null, ['Veto: ' + tr('card.tricks')]),
        cs ? mk('p', null, [cs === 'passed' ? tr('commit.passed') : armedText()]) : null,
        mk('ol', null, listDefs().map(function (d) {
          return mk('li', null, [pk(d.f.title) + '. ' + pk(d.f.explain) + (d.f.ask ? ' ' + tr('card.ask') + ' ' + pk(d.f.ask) : '')]);
        }))
      ]);
    }

    // ------------------------------------------------------------------ announcements
    function announce(msg) {
      if (!msg || msg === st.lastLive) return;
      st.lastLive = msg;
      live.textContent = '';
      later(function () { live.textContent = msg; }, 80);
    }
    function summaryLive() {
      const R = st.report;
      if (!R) return '';
      const n = foundCount();
      return n ? tr('live.found', { n: n }) : tr('live.none');
    }
    function summaryLiveFull() {
      const s = summaryLive();
      return commitState() === 'armed' ? s + ' ' + armedText() : s;
    }

    // ------------------------------------------------------------------ pause screen
    function criticalAsk() {
      const R = st.report;
      if (!R) return '';
      const rank = function (f) { return (f.stake === 'safety' ? 10 : 0) + (Number(f.severity) || 0); };
      const best = R.findings.filter(function (f) { return f.ask; }).sort(function (a, b) { return rank(b) - rank(a); })[0];
      return best ? pk(best.ask) : (bindingGaps().length ? tr('pause.askGap') : '');
    }
    // One answer under the question, only from numbers Veto computed on this page (never a guess):
    // the cheapest way to the item and what stays unused, or the least a binding term makes you pay in total.
    // Returns { text, nodes } or null. \u0001 and \u0002 mark the numbers that are set in bold (the page cannot add them: noMarks).
    function pauseAnswer(P0) {
      const R = st.report;
      if (!R) return null;
      const B = function (v) { return '\u0001' + v + '\u0002'; };
      const out = function (s) {
        return { text: s.replace(/[\u0001\u0002]/g, ''), nodes: boldRuns(s) };
      };
      const T = R.trueCost;
      if (T && T.spend && typeof T.spend.amount === 'number' && Array.isArray(T.plan) && T.plan.length) {
        const cur = T.spend.currency || 'EUR';
        const U = noMarks(unitWord(T.unit || 'units', false));
        const plan = T.plan.map(function (p) { return (p.count > 1 ? p.count + ' × ' : '') + num(p.units); }).join(' + ') + ' ' + U;
        let s = tr('pause.answerCost', { plan: plan, v: B(money(T.spend.amount, cur)) });
        // the pack behind the button the reader pressed, if its price is on the button and matches one pack
        const item = T.item || {};
        const pr = P0 && P0.pending && P0.pending.label ? parsePrice(P0.pending.label) : null;
        const packs = pr && Array.isArray(T.bundles) ? T.bundles.filter(function (b) { return b && typeof b.price === 'number' && Math.abs(b.price - pr.amount) < 0.005; }) : [];
        const left = packs.length === 1 && typeof item.units === 'number' ? packs[0].units + (Number(T.balance) || 0) - item.units : null;
        if (left != null && left >= 0 && !(Math.abs(packs[0].price - T.spend.amount) < 0.005)) {
          if (left > 0) s += ' ' + tr('pause.answerChosen', { n: B(num(left)), unit: U });
        } else if (T.leftoverUnits > 0) {
          const lv = T.leftoverValue && typeof T.leftoverValue.amount === 'number' ? money(T.leftoverValue.amount, T.leftoverValue.currency || cur) : '';
          if (lv) s += ' ' + tr('pause.answerLeft', { n: B(num(T.leftoverUnits)), unit: U, v: lv });
        }
        return out(s);
      }
      const C = R.commitment;
      const mt = C && C.minTerm && C.minTerm.value;
      const months = typeof mt === 'number' && (!C.minTerm.unit || C.minTerm.unit === 'months') ? mt : null;
      if (months && months > 1) {
        // the engine's own minimum total if it gives one, else the monthly price times the minimum term
        const mtot = (R.minimumCost && R.minimumCost.total) || C.minTotal || C.minimumTotal || (R.trueCost && R.trueCost.minTotal) || null;
        const mv = mtot && typeof mtot === 'object' ? (typeof mtot.amount === 'number' ? mtot : (mtot.value && typeof mtot.value.amount === 'number' ? mtot.value : null)) : null;
        const p = C.price && C.price.value;
        let total = mv ? { amount: mv.amount, currency: mv.currency || 'EUR' } : null;
        if (!total && p && typeof p.amount === 'number' && p.period === 'month') total = { amount: Math.round(p.amount * months * 100) / 100, currency: p.currency || 'EUR' };
        if (total) return out(tr('pause.answerMin', { n: B(num(months)), v: B(money(total.amount, total.currency)) }));
      }
      const sa = R.saferAction;
      if (sa && sa.why) { const w = noMarks(sentence(pk(sa.why))); if (w) return out(w); }
      return null;
    }
    function pauseKey(R) {
      return (R.findings || []).map(function (f) { return f.code + ':' + (f.elementIds || []).join(','); }).sort().join('|') || 'pause';
    }
    function pauseNode() {
      const R = st.report, P0 = st.pause;
      const minor = st.minor;
      const reasons = (R.decision.reasons || []).map(pk).filter(Boolean);
      const help = helpItems();
      const q = criticalAsk();
      const ans = pauseAnswer(P0);
      const left = P0.ready ? 0 : Math.max(0, P0.end - Date.now());
      const rem = Math.ceil(left / 1000);
      const helpBlock = help.length ? mk('div', { class: 'hlp' }, [mk('p', { class: 'lbl' }, [tr(minor ? 'pause.helpMinor' : 'pause.help')]),
        minor ? mk('p', null, [tr('pause.helpMinorNote')]) : null, helpList(help, true)]) : null;
      return mk('div', { class: 'pzbox', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'vt-pz-h', 'aria-describedby': 'vt-pz-lead' }, [
        mk('h2', { id: 'vt-pz-h', tabindex: '-1' }, [mk('span', { class: 'sr' }, ['Veto: ']), pauseTitle(P0)]),
        // a large plain number; the sentence for screen readers is in .wait (no ring, no animation)
        P0.total > 0 ? [
          mk('div', { class: 'timer', 'aria-hidden': 'true' }, [mk('span', { class: 'secs' }, [String(rem)]), mk('span', { class: 'wl' }, [P0.ready ? tr('pause.ready') : tr('pause.secondsLeft')])]),
          mk('p', { class: 'wait sr' + (P0.ready ? ' ready' : ''), id: 'vt-pz-wait' }, [P0.ready ? tr('pause.ready') : tr('pause.wait', { s: rem })])
        ] : null,
        mk('p', { class: 'lead2', id: 'vt-pz-lead' }, [pauseLead(P0)]),
        P0.pending && P0.pending.label ? mk('p', { class: 'held' }, [tr('pause.heldWhat', { what: P0.pending.label })]) : null,
        q ? mk('p', { class: 'qq' }, [tr('card.ask') + ' ', mk('i', null, [q])]) : null,
        ans ? mk('p', { class: 'qa' }, ans.nodes) : null,
        mk('div', { class: 'acts' }, [
          mk('button', { type: 'button', class: 'btn', 'data-act': 'back' }, [tr('pause.back')]),
          mk('button', { type: 'button', class: 'btn secondary', 'data-act': 'continue', 'aria-disabled': String(!P0.ready), 'aria-describedby': P0.total > 0 ? 'vt-pz-wait' : null },
            [P0.pending && P0.pending.label ? tr('pause.continueDo', { what: P0.pending.label }) : tr('pause.continue')])
        ]),
        mk('p', { class: 'choice' }, [tr('pause.choice')]),
        minor ? helpBlock : null,
        reasons.length ? mk('details', { class: 'why' }, [mk('summary', null, [tr('pause.why')]), mk('ul', null, reasons.map(function (r) { return mk('li', null, [r]); }))]) : null,
        minor ? null : helpBlock,
        toolsNodes('pause')
      ]);
    }
    function pauseLead(P0) {
      if (P0 && P0.gap) return tr('pause.leadGap');
      return tr(st.minor ? 'pause.leadMinor' : hasSafety() ? 'pause.leadSafety' : (P0 && P0.pending) ? 'pause.leadCommit' : 'pause.lead');
    }
    // the title follows the timer: 'Take 30 seconds' (20 under 16, 60 when safety is at stake)
    function pauseTitle(P0) { return P0 && P0.total > 0 ? tr('pause.titleSecs', { s: P0.total }) : tr('pause.titleNow'); }
    function refreshPause() {
      const focusIn = pz.contains(sr.activeElement);
      const fa = focusIn && sr.activeElement.getAttribute ? sr.activeElement.getAttribute('data-act') : null;
      setKids(pz, pauseNode());
      if (focusIn) {
        const f = fa ? pz.querySelector('[data-act="' + fa + '"]') : null;
        if (f) f.focus({ preventScroll: true }); else focusHeading();
      }
    }
    function maybePause() {
      const R = st.report;
      const want = pauseWanted();
      if (!want) { if (st.pause && !st.pause.manual) closePause(null, true); else if (st.pause) refreshPause(); return; }
      if (st.pauseOn === 'commit') { // the pause waits for the commit moment; if it is open, keep its countdown
        if (st.pause) refreshPause();
        return;
      }
      if (!engineWanted()) return;
      const key = pauseKey(R);
      if (st.pause && st.pause.key === key) { // same moment: keep the countdown, refresh the words
        refreshPause();
        return;
      }
      if (st.pause) closePause(null, true);
      if (key === st.dismissedKey) return;
      openPause(key);
    }
    function focusHeading() { const h = pz.querySelector('#vt-pz-h'); if (h) h.focus({ preventScroll: true }); }
    function setInert(on) {
      if (on) {
        const parent = host.parentNode;
        const sibs = parent ? Array.prototype.slice.call(parent.children) : [];
        sibs.concat([dock, pinsEl]).forEach(function (el) {
          if (el === host || el.hasAttribute('inert')) return;
          el.setAttribute('inert', '');
          st.inerted.push(el);
        });
      } else {
        st.inerted.forEach(function (el) { el.removeAttribute('inert'); });
        st.inerted = [];
      }
    }
    function openPause(key, pending, manual) {
      const secs = pauseSecs();
      // the wait is served once per moment: after 'Take me back', a second press resumes the same countdown
      let end = Date.now() + secs * 1000;
      if (st.served[key] != null) end = Math.min(end, st.served[key]); else st.served[key] = end;
      const ready = secs === 0 || end <= Date.now();
      let focused = activeDeep(doc);
      if (focused === host && sr !== host) focused = sr.activeElement || focused;   // focus inside our own (maybe closed) root
      const prev = pending && pending.el && pending.el.isConnected ? pending.el : focused;
      st.pause = { key: key, total: secs, end: end, ready: ready, prev: prev, iv: 0, pending: pending || null, manual: !!manual, gap: gapOnly() };
      setKids(pz, pauseNode());
      pz.hidden = false;
      applyClasses();
      setInert(true);
      measure();
      place();
      revealPause();
      const h = pz.querySelector('#vt-pz-h');
      if (h) {
        // move focus to the pause; scroll only if it is not already where the reader is looking
        const r = h.getBoundingClientRect();
        const inView = r.top >= 0 && r.bottom <= (win.innerHeight || 800);
        try { h.focus({ preventScroll: inView }); } catch (e) { /* ignore */ }
      }
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      st.lastLive = '';
      announce(!ready ? tr('pause.waitLive', { s: left }) : tr('live.paused') + ' ' + tr('pause.ready'));
      if (!ready) st.pause.iv = setInterval(tick, 250);
      if (pending) emit({ type: 'held', label: pending.label || '' });
      schedule();
    }
    // if the frame cannot show the whole sheet below a sticky site header, scroll the window just enough
    function revealPause() {
      const box = pz.firstChild;
      if (!box || !win.scrollBy) return;
      const br = box.getBoundingClientRect(), top0 = stickyTop() + 8, vh = win.innerHeight || 800;
      let dy = 0;
      if (br.top < top0) dy = br.top - top0;
      else if (br.bottom > vh - 8 && br.height < vh - top0) dy = br.bottom - (vh - 8);
      if (!dy) return;
      try { win.scrollBy(0, dy); } catch (e) { return; }
      measure();
      place();
    }
    function tick() {
      const P0 = st.pause;
      if (!P0 || st.destroyed) return;
      const left = P0.end - Date.now();
      const rem = Math.max(0, Math.ceil(left / 1000));
      const s = pz.querySelector('.secs');
      if (s && s.textContent !== String(rem)) s.textContent = String(rem);
      const w = pz.querySelector('.wait');
      if (rem > 0) { if (w) w.textContent = tr('pause.wait', { s: rem }); return; }
      P0.ready = true;
      clearInterval(P0.iv); P0.iv = 0;
      if (w) { w.textContent = tr('pause.ready'); w.classList.add('ready'); }
      const wl = pz.querySelector('.wl');
      if (wl) wl.textContent = tr('pause.ready');
      const c = pz.querySelector('[data-act="continue"]');
      if (c) c.setAttribute('aria-disabled', 'false');
      announce(tr('pause.ready'));
    }
    function closePause(type, silent) {
      const P0 = st.pause;
      if (!P0) return;
      if (P0.iv) clearInterval(P0.iv);
      st.pause = null;
      if (st.speakingIn === 'pause') stopSpeaking();
      st.toolMsg.pause = ''; st.askText.pause = '';
      // only the reader's own choice silences this pause; if the page merely changed, the same pressure may pause again
      if (st.pauseOn === 'load' && (type === 'back' || type === 'continue')) st.dismissedKey = P0.key;
      pz.hidden = true;
      setKids(pz, null);
      applyClasses();
      setInert(false);
      const pending = P0.pending;
      const letThrough = type === 'continue' && !!pending;
      // the reader chose: do not pause again on this page unless a new safety risk appears
      if (letThrough) { st.passed = { safety: hasSafety() }; renderCard(); renderSrList(); }
      if (!silent) {
        const prev = P0.prev;
        if (prev && prev.isConnected && typeof prev.focus === 'function' && prev !== doc.body) { try { prev.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
        else { const tg = dock.querySelector('.tg'); if (tg) tg.focus({ preventScroll: true }); }
      }
      // then let the held action through, exactly once
      if (letThrough) { replay(pending); st.lastLive = ''; announce(tr('pause.continued')); }
      if (type && typeof opts.onAction === 'function') {
        try { opts.onAction({ type: type, report: st.report, replayed: !!(type === 'continue' && pending) }); } catch (e) { if (root.console) root.console.error('[veto-sensor] onAction failed', e); }
      }
    }

    // ------------------------------------------------------------------ the commit moment
    function controlIn(path) {
      for (let i = 0; i < path.length; i++) {
        const n = path[i];
        if (!n || n.nodeType !== 1) continue;
        if (n === rootEl || n === doc.body || n === doc.documentElement) return null;
        if (!rootEl.contains(n)) continue;
        const tag = n.tagName.toUpperCase();
        if (tag === 'BUTTON' || (tag === 'A' && n.hasAttribute('href'))) return n;
        if (tag === 'INPUT') { const ty = (n.getAttribute('type') || '').toLowerCase(); if (ty === 'submit' || ty === 'button' || ty === 'image') return n; return null; }
        const role = (n.getAttribute('role') || '').toLowerCase();
        if (role === 'button' || role === 'link' || role === 'menuitem') return n;
      }
      return null;
    }
    function commitIds() {
      const ids = new Set(), R = st.report;
      if (R) R.findings.forEach(function (f) { if (f.code === 'stacked_pressure' || f.code === 'payment_pressure') (f.elementIds || []).forEach(function (x) { ids.add(String(x)); }); });
      return ids;
    }
    function ctlLabel(el) {
      const tag = el.tagName.toUpperCase();
      let t = nameOf(el, tag, controlRole(el, tag) || 'button');
      if (t.length > 48) t = t.slice(0, 45).trim() + '…';
      return t;
    }
    function isCommitCtl(el) {
      if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
      const group = markGroup(el, rootEl).toLowerCase();
      if (NOT_COMMIT_GROUPS.has(group)) return false;
      const text = ctlLabel(el);
      const U = root.Veto && root.Veto.util;
      const declines = U && typeof U.isDecline === 'function' ? (U.isDecline(text) || (U.isReject && U.isReject(text))) : DECLINE_FALLBACK.test(text);
      if (declines) return false;
      if (group === 'pay' || group === 'cta') return true;
      const id = markAttr(el, 'data-veto-id') || el.id;
      if (id && commitIds().has(id)) return true;
      if (text.length > 60) return false;
      return U && typeof U.isCommit === 'function' ? U.isCommit(text) : COMMIT_FALLBACK.test(text);
    }
    // A fine-print pause holds only the sign-up for the offer the fine print is about: a control next to the
    // contradicted promise, or one whose own box shows the offer's price (so 'Sans engagement' at another price passes).
    function tiedToGap(el) {
      if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
      const group = markGroup(el, rootEl).toLowerCase();
      if (group === 'consent' || group === 'nav' || group === 'cancel' || group === 'addon') return false;
      const text = ctlLabel(el);
      const U = root.Veto && root.Veto.util;
      if (U && typeof U.isDecline === 'function' ? (U.isDecline(text) || (U.isReject && U.isReject(text))) : DECLINE_FALLBACK.test(text)) return false;
      const R = st.report, C = R && R.commitment;
      const pv = C && C.price && C.price.value;
      const price = pv && typeof pv.amount === 'number' ? pv.amount : null;
      const claims = bindingGaps().map(function (x) { return x.claim && x.claim.ref != null ? resolve(x.claim.ref) : null; }).filter(Boolean);
      for (let p = el, k = 0; p && k < 6 && p !== rootEl && p !== doc.body && rootEl.contains(p); p = p.parentElement, k++) {
        if (claims.some(function (c) { return p.contains(c); })) return true;
        if (textOf(p).length > 600) break;
        const prices = pagePrices(p);
        if (prices.length) return price != null && prices.some(function (v) { return Math.abs(v - price) < 0.005; });
      }
      return false;
    }
    function pausesAt(ctl) {
      if (gapOnly()) return tiedToGap(ctl);
      return isCommitCtl(ctl) || (bindingGaps().length > 0 && tiedToGap(ctl));
    }
    function onActivate(e) {
      if (st.bypass || st.destroyed || st.pause || commitState() !== 'armed') return;
      const path = e.composedPath ? e.composedPath() : [e.target];
      if (path.indexOf(host) >= 0) return;
      let kind = 'click', ctl = null, form = null, submitter = null;
      if (e.type === 'submit') {
        kind = 'submit'; form = e.target;
        if (!form || form.nodeType !== 1 || !rootEl.contains(form)) return;
        submitter = e.submitter || null;
        ctl = submitter && rootEl.contains(submitter) ? submitter : form.querySelector('button:not([type]),button[type=submit],input[type=submit],input[type=image]');
        if (!ctl) {
          const g = PAGE_MARKS ? (form.closest('[data-veto-group]') || form.querySelector('[data-veto-group="pay"]')) : null;
          if (!(g && String(g.getAttribute('data-veto-group')).toLowerCase() === 'pay')) return;
          if (gapOnly()) return;
          ctl = form;
        } else if (!pausesAt(ctl)) return;
      } else {
        ctl = controlIn(path);
        if (!ctl) return;
        if (e.type === 'keydown') {
          if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
          const tag = ctl.tagName.toUpperCase();
          if (tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || tag === 'SUMMARY') return; // native controls fire a click
          kind = 'key';
        }
        if (!pausesAt(ctl)) return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      openPause(pauseKey(st.report), { el: ctl, kind: kind, key: e.key, code: e.code, form: form, submitter: submitter, label: ctl === form ? '' : ctlLabel(ctl) });
    }
    function replay(p) {
      const el = p.el;
      if (!el || !el.isConnected) return false;
      st.bypass = true;
      try {
        if (p.kind === 'submit' && p.form) {
          if (typeof p.form.requestSubmit === 'function') {
            try { p.form.requestSubmit(p.submitter && p.submitter.isConnected ? p.submitter : undefined); } catch (e) { p.form.requestSubmit(); }
          } else p.form.submit();
        } else if (p.kind === 'key') {
          el.dispatchEvent(new win.KeyboardEvent('keydown', { key: p.key, code: p.code, bubbles: true, cancelable: true, composed: true }));
        } else if (typeof el.click === 'function') el.click();
        else el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        return true;
      } catch (e) {
        if (root.console) root.console.error('[veto-sensor] could not replay the held action', e);
        return false;
      } finally { st.bypass = false; }
    }
    listen(win, 'click', onActivate, true);
    listen(win, 'keydown', onActivate, true);
    listen(win, 'submit', onActivate, true);

    // ------------------------------------------------------------------ interaction (one delegated listener)
    function flash(i) {
      st.marks.forEach(function (m) {
        if (m.is.indexOf(i) < 0) return;
        m.g.classList.add('flash');
        later(function () { m.g.classList.remove('flash'); }, 1600);
      });
    }
    function showFinding(i) {
      const d = st.defs[i];
      if (!d || !d.items.length) return;
      const it = d.items.find(function (x) { return hasBox(x.el); }) || d.items[0];
      const target = hasBox(it.el) ? it.el : deepTarget(it.el);
      if (target && target.scrollIntoView) {
        try { target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: st.still ? 'auto' : 'smooth' }); } catch (e) { target.scrollIntoView(); }
      }
      if (st.sheet) { st.collapsed = true; updateCollapse(); const tg = dock.querySelector('.tg'); if (tg) tg.focus({ preventScroll: true }); }
      flash(i);
      schedule();
      if (typeof opts.onAction === 'function') { try { opts.onAction({ type: 'show', index: i, report: st.report }); } catch (e) { /* ignore */ } }
    }
    function openItem(i) {
      st.collapsed = false;
      updateCollapse();
      schedule();
      const sel = typeof i === 'string' ? 'vt-gaps' : 'vt-t-' + i;
      const li = sr.getElementById ? sr.getElementById(sel) : dock.querySelector('#' + sel);
      if (li) {
        li.focus({ preventScroll: true });
        if (li.scrollIntoView) { try { li.scrollIntoView({ block: 'nearest', behavior: st.still ? 'auto' : 'smooth' }); } catch (e) { /* ignore */ } }
        li.classList.add('hot');
        later(function () { li.classList.remove('hot'); }, 1600);
      }
      flash(i);
    }
    listenOwn(wrap, 'click', function (e) {
      const b = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
      if (!b) return;
      const act = b.getAttribute('data-act');
      const rawI = b.getAttribute('data-i') || '';
      const i = rawI.charAt(0) === 'g' ? rawI : parseInt(rawI, 10);
      if (act === 'toggle') { st.collapsed = !isCollapsed(); updateCollapse(); schedule(); }
      else if (act === 'show') showFinding(i);
      else if (act === 'nottrick') emit({ type: 'not-a-trick', code: b.getAttribute('data-code') || '' });
      else if (act === 'checked') emit({ type: 'checked-safe', code: b.getAttribute('data-code') || '' });
      else if (act === 'pin') {
        if (hasCard()) openItem(i);
        else { st.pinOpen = st.pinOpen === i ? -1 : i; renderNotesAndPins(); schedule(); }
      }
      else if (act === 'speak') toggleSpeak(b.getAttribute('data-where') === 'pause' ? 'pause' : 'card');
      else if (act === 'askp') askSomeone(b.getAttribute('data-where') === 'pause' ? 'pause' : 'card', b);
      else if (act === 'back') closePause('back');
      else if (act === 'continue') {
        if (st.pause && !st.pause.ready) { const w = pz.querySelector('.wait'); announce(w ? w.textContent : tr('pause.wait', { s: st.pause.total })); st.lastLive = ''; return; }
        closePause('continue');
      }
    });
    listenOwn(wrap, 'keydown', function (e) {
      if (st.pause && e.key === 'Tab') {
        const f = Array.prototype.slice.call(pz.querySelectorAll('button,a[href],summary,textarea'));
        if (!f.length) return;
        const a = sr.activeElement, first = f[0], last = f[f.length - 1];
        if (e.shiftKey && (a === first || !pz.contains(a) || a === pz.querySelector('#vt-pz-h'))) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && (a === last || !pz.contains(a))) { e.preventDefault(); first.focus(); }
        return;
      }
      if (!st.pause && e.key === 'Escape' && st.sheet && !isCollapsed() && dock.contains(sr.activeElement)) {
        e.preventDefault();
        st.collapsed = true; updateCollapse(); schedule();
        const tg = dock.querySelector('.tg'); if (tg) tg.focus();
      }
      if (!st.pause && e.key === 'Escape' && st.pinOpen >= 0) { st.pinOpen = -1; renderNotesAndPins(); schedule(); }
    });
    listenOwn(doc, 'keydown', function (e) {
      if (st.pause && (e.key === 'Escape' || e.key === 'Esc') && !e.defaultPrevented) { e.preventDefault(); closePause('back'); }
    });

    // ------------------------------------------------------------------ keep marks on their elements
    let ro = null;
    if (win.ResizeObserver) {
      ro = new win.ResizeObserver(function () { schedule(); });
      st.cleanups.push(function () { ro.disconnect(); });
    }
    function observeAnchors() {
      st.floating = false;
      let k = 0;
      allDefs().forEach(function (d) {
        d.items.forEach(function (it) {
          if (k++ >= 40) return;
          if (!st.floating && !docRoot) {
            for (let p = it.el, j = 0; p && p !== rootEl && j < 30; p = p.parentElement, j++) {
              const pos = win.getComputedStyle(p).position;
              if (pos === 'fixed' || pos === 'sticky') { st.floating = true; break; }
            }
          }
        });
      });
      if (!ro) return;
      ro.disconnect();
      ro.observe(rootEl);
      k = 0;
      allDefs().forEach(function (d) { d.items.forEach(function (it) { if (k++ < 40) ro.observe(it.el); }); });
    }
    if (win.MutationObserver) {
      const mo = new win.MutationObserver(function (recs) {
        for (let i = 0; i < recs.length; i++) if (!recordIsOurs(recs[i])) { st.clippers = new WeakMap(); schedule(); return; }
      });
      mo.observe(rootEl, { subtree: true, childList: true, characterData: true, attributes: true });
      st.cleanups.push(function () { mo.disconnect(); });
    }
    listen(win, 'resize', schedule);
    // rootEl's own scroll moves the host with the content, so only nested scrollers need a relayout
    listen(rootEl, 'scroll', function (e) { if (e.target !== rootEl) schedule(); }, { capture: true, passive: true });
    // marked elements inside position:fixed/sticky boxes move against the host when the window scrolls
    listen(doc, 'scroll', function () { if (st.floating) schedule(); else if (st.js) schedulePlace(); }, { capture: true, passive: true });
    listen(rootEl, 'toggle', schedule, true);
    listen(rootEl, 'transitionend', schedule);
    listen(rootEl, 'animationend', function (e) { if (!overlayOf(e.target)) schedule(); });
    if (doc.fonts && doc.fonts.ready && doc.fonts.ready.then) doc.fonts.ready.then(function () { schedule(); }, function () {});

    // ------------------------------------------------------------------ render
    function setOptions(o) {
      if (!o) return;
      if (o.lang != null) st.lang = normLang(o.lang);
      if (o.mode != null) st.mode = (o.mode === 'markup' || o.mode === 'card') ? o.mode : 'both';
      if (o.minor != null) st.minor = !!o.minor;
      if (o.skipPause != null) st.skipPause = !!o.skipPause;
      if (o.calm != null) opts.calm = !!o.calm;
      if (o.bigText != null) opts.bigText = !!o.bigText;
      if (typeof o.onAction === 'function') opts.onAction = o.onAction;
      if (o.pauseOn != null) st.pauseOn = o.pauseOn === 'load' ? 'load' : 'commit';
      if (o.pocketMoney !== undefined) { const pm = Number(o.pocketMoney); st.pocketMoney = (o.pocketMoney !== null && o.pocketMoney !== '' && isFinite(pm) && pm > 0) ? Math.round(pm * 100) / 100 : null; }
      if (o.url != null) st.url = String(o.url);
      if (o.voiceRate != null) opts.voiceRate = o.voiceRate;
      if (o.sheet != null) st.noSheet = o.sheet === false;
      if (o.float != null) st.float = !!o.float;
      if (o.dismiss != null) st.dismiss = !!o.dismiss;
      if (o.corner != null) { st.corner = /^(?:br|bl|tr|tl)$/.test(o.corner) ? o.corner : 'auto'; if (st.corner !== 'auto') st.dockLeft = st.corner.charAt(1) === 'l'; }
    }
    function defaultUrl() {
      if (docRoot && win.location) return String(win.location.href || '');
      if (!st.pageMarks) return '';
      const a = rootEl.getAttribute('data-veto-url') || (rootEl.firstElementChild && rootEl.firstElementChild.getAttribute('data-veto-url'));
      return a || '';
    }
    function render() {
      if (st.destroyed) return;
      ensureAttached();
      pinHost();
      syncEnv();
      applyClasses();
      st.clippers = new WeakMap();
      st.rescanned = false;
      st.defs = buildDefs();
      st.gdefs = buildGapDefs();
      const keepMarks = new Set(markDefs().map(function (m) { return m.key; }));
      st.marks.forEach(function (m, k) { if (!keepMarks.has(k)) { dropMark(m); st.marks.delete(k); } });
      renderNotesAndPins();
      renderCard();
      renderSrList();
      observeAnchors();
      maybePause();
      if (!st.pause) announce(summaryLiveFull());
      schedule();
    }

    setOptions({ lang: opts.lang || (report && report.lang), mode: opts.mode, minor: opts.minor, skipPause: opts.skipPause, sheet: opts.sheet, float: opts.float, corner: opts.corner, dismiss: opts.dismiss,
      pauseOn: opts.pauseOn || 'commit', pocketMoney: opts.pocketMoney, url: opts.url || defaultUrl() });
    st.report = normReport(report);
    scoped(render)();

    return {
      host: host,
      root: sr,
      update: scoped(function (next, o) {
        if (st.destroyed) return;
        if (o) setOptions(o);
        st.report = normReport(next);
        if (!st.report) { st.dismissedKey = null; st.passed = null; st.served = {}; }
        render();
      }),
      relayout: schedule,
      /** { attached, reattached, gaveUp }: whether the host is in the document, and how often Veto put it back after the page removed it */
      hostState: function () { return { attached: host.isConnected, reattached: st.reattached, gaveUp: st.gaveUp }; },
      /** Open the pause sheet now (for demos): uses the report's own wait; no action is held. */
      pauseNow: scoped(function () {
        if (st.destroyed || !st.report) return false;
        if (st.pause) return true;
        if (!st.report.findings.length && !pauseWanted()) return false;
        openPause(pauseKey(st.report), null, true);
        return true;
      }),
      /** { armed, passed, open, ready, held } for tests and demos */
      pauseState: function () {
        const c = commitState();
        return { pauseOn: st.pauseOn, armed: c === 'armed', passed: c === 'passed', open: !!st.pause,
          ready: !!(st.pause && st.pause.ready), held: st.pause && st.pause.pending ? (st.pause.pending.label || 'form') : '' };
      },
      destroy: function () {
        if (st.destroyed) return;
        try { stopSpeaking(); } catch (e) { /* ignore */ }
        try { if (st.pause) closePause(null); } catch (e) { /* hands focus back to where it was before the pause */ }
        st.destroyed = true;
        if (st.raf) { caf(st.raf); st.raf = 0; }
        if (st.raf2) { caf(st.raf2); st.raf2 = 0; }
        st.timers.forEach(function (id) { clearTimeout(id); });
        st.timers.clear();
        st.cleanups.forEach(function (fn) { try { fn(); } catch (e) { /* ignore */ } });
        st.cleanups = [];
        try { setInert(false); } catch (e) { /* ignore */ }
        if (host.parentNode) host.parentNode.removeChild(host);
        if (typeof st.prevPosition === 'string') rootEl.style.position = st.prevPosition;
        st.marks.clear(); st.notes.clear(); st.pins.clear(); st.defs = []; st.gdefs = [];
      }
    };
  }

  return {
    sensor: {
      version: VERSION,
      snapshot: snapshot,
      examples: examples,
      owned: owned,
      claim: claim,
      mount: mount,
      watch: watch,
      parsePrice: parsePrice,
      textOf: textOf
    }
  };
});
