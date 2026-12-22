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
         The action is held; 'Continue anyway' (after the countdown) replays it once, 'Take me back' (and Escape) drops it.
         The pause is a strong prompt, not a lock. It is bound to a transaction fingerprint (address with query and #hash, where the
         action goes, the label's letters, the amounts, the ticked options): a change while it is open restarts it, and a step that was
         continued passes only while that fingerprint is unchanged. Only a step a person started is replayed (isTrusted; a submit
         counts inside a user gesture); a script-made one is held and never repeated. A replay that cannot be reproduced exactly (the
         submitter is gone) sends nothing, onAction gets { type: 'replay-failed' }, and the step is held again next time. While a pause
         is open another step is held back. onAction also gets 'changed' and 'protection-lost' / 'protection-restored' (the page keeps
         removing the host). mode 'none': no marks and no card, the pause stays armed.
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
  if (root.Veto && root.Veto.skip) return;   // a frame too small to show anything (extension: lib/frame.js)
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
  // The engine's helpers (one money parser, the calculator), when the core is loaded; the sensor still runs without it.
  function coreUtil() {
    try {
      if (root && root.Veto && root.Veto.util) return root.Veto.util;
      if (typeof module === 'object' && module.exports && typeof require === 'function') return require('./veto-core.js').util;
    } catch (e) { /* the stand-ins in this file */ }
    return null;
  }

  // ---------------------------------------------------------------------------------------------
  // small utilities
  // ---------------------------------------------------------------------------------------------
  function now() { return (root.performance && root.performance.now) ? root.performance.now() : Date.now(); }
  // private-use glyphs (U+E000-U+F8FF) are icon-font pictures: boxes to a reader, never words; they stand in for a gap
  // Zero-width and bidirectional control characters are removed (not turned into a gap): "pre\u200Bticked" must read as one word for
  // the detectors, and a hidden RLO/LRI must not reorder the words around a quote shown to the reader.
  const INVISIBLE_RE = /[\u00AD\u034F\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/g;
  // U+2002 is the box mark util.boxGap writes between two boxes whose digits are not one number, so it is the one space kept as it is.
  function clean(s) { return String(s == null ? '' : s).replace(INVISIBLE_RE, '').replace(/[\uE000-\uF8FF]/g, ' ').replace(/[^\S\u2002]+/g, ' ').replace(/ ?\u2002[ \u2002]*/g, '\u2002').trim(); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function r1(n) { return Math.round(n * 10) / 10; }
  function cssStr(s) { return String(s).replace(/["\\]/g, '\\$&'); }
  function normLang(l) { l = String(l || '').slice(0, 2).toLowerCase(); return (l === 'nl' || l === 'fr' || l === 'de') ? l : 'en'; }

  // ---------------------------------------------------------------------------------------------
  // prices and timers in text
  // ---------------------------------------------------------------------------------------------
  // Money: the engine's one parser (Veto.util.parsePrice / findPrices, in veto-core.js) reads every price when the core is
  // loaded; the stand-in below follows the same grammar for when it is not (every EU currency + USD/GBP/CHF/CAD,
  // space/dot/comma/apostrophe grouping, either decimal separator, signs, a bare dollar read as USD).
  // money-grammar:begin (the same code lines as in veto-core.js; test/money-parse.test.mjs fails when a copy drifts)
  const SUP = '[\\u2070\\u00b9\\u00b2\\u00b3\\u2074-\\u2079]';
  const NUM = '(?<!\\d)(?<!\\d[.,\\x27\\u2019])(?:\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,2})?|\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d{1,3}(?:[\\u0020\\u00a0\\u202f\\u2009]\\d{3})+(?:[.,]\\d{1,2})?|\\d{1,3}(?:[\\x27\\u2019]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)(?:,-|[.,][-\\u2013]|(?<![.,]\\d{1,2})' + SUP + '{2}(?!' + SUP + '))?(?!\\d)';
  const CUR_SYM = '(?:€|US\\$|CA\\$|CDN\\$|AU\\$|(?<![a-z])C\\$|(?<![a-z])A\\$|\\$|£)';
  const CUR_CODE = '(?:EUR|euros?|USD|CAD|AUD|GBP|CHF|SFr\\.?|Franken|francs?|Pfund(?!\\s+(?!pro\\b|je\\b|im\\b|per\\b|monatlich|jährlich|täglich|wöchentlich|sterling|gesamt|inkl|zzgl|exkl|brutto|netto)[a-zà-ÿ])|SEK|NOK|DKK|Kronen|kroner|kronor|PLN|zł|z[łl]oty|z[łl]otych|CZK|Kč|HUF|forints?|RON|lei|BGN|лв\\.?|ISK|kr\\.(?=\\s?\\d)|kr(?![a-zà-ÿ]))';
  const CUR = '(?:' + CUR_SYM + '|' + CUR_CODE + ')';
  const MAJOR_INT = '(?:\\d{1,3}(?:[.,\\x27\\u2019\\u0020\\u00a0\\u202f\\u2009]\\d{3})+|\\d+)';
  const PRICE_COMPACT = '(?<!\\d)(?<!\\d[.,\\x27\\u2019])' + MAJOR_INT + '(?:[€£$]\\d{2}(?![\\d]|[.,]\\d)|[\\u0020\\u00a0\\u202f\\u2009]?[€£$]' + SUP + '{2}(?!' + SUP + '))';
  const PLAIN_INT = '\\d{1,3}(?!\\d|[.,\\x27\\u2019\\u0020\\u00a0\\u202f\\u2009]\\d)';
  const QTY_NOUN_AFTER = '(?:tickets?|kaartjes?|billets?|karten?|seats?|places?|plaatsen|plätze|persons?|people|personen|personnes?|adults?|children|kids?|guests?|nights?|nachten|nuits?|nächte|items?|pcs|pieces?|stuks?|stück|licen[cs]es?|users?|packs?|boxes|orders?|passes|rooms?|chambres?|zimmer|kamers?|units?|articles?|artikel|cards?|shirts?|bottles?|gifts?)(?![a-zà-ÿ])';
  const QTY_FORM = '(?:(?<=\\s' + CUR_SYM + ')[\\-\\u2212]?\\d|\\s?[\\-\\u2212]?' + NUM + '\\s?' + QTY_NOUN_AFTER +
    '|(?<=(?<![\\d.,\\x27\\u2019])(?:[1-9]|1\\d|20)\\s?' + CUR + ')\\s?[\\-\\u2212]?' + NUM + '(?=\\s*(?:$|[.,;:!?)\\]])))';
  const SPACE1 = '[\\u0020\\u00a0\\u202f\\u2009]';
  const PRICE_SPACED = '(?<!\\d)(?<!\\d[.,\\x27\\u2019])(?<!(?:€|£|\\$|EUR|CHF)' + SPACE1 + '?)' + MAJOR_INT + SPACE1 + '€' + SPACE1 +
    '(?:\\d[59]|00|50|90)(?![\\d]|[.,]\\d)(?!\\s?(?:€|£|\\$|%|EUR|CHF|[x×](?![a-z])|' + QTY_NOUN_AFTER +
    '|(?:[kmg]i?[bo]|mbit|std|stunden|h|uur|heures?|hours?|min(?:uten|utes)?|sec|dagen|days?|jours?|tage?n?|weeks?|weken|semaines?|wochen?|months?|maanden|mois|monate?n?|jaar|jaren|years?|ans?|jahre?n?|km|kg|g|l|cl|ml|m[²2]?|cm|mm)(?![a-zà-ÿ\'\u2019])))';
  const CUR_GAP = '[^\\S\\u2002]?';
  const PRICE_COLON = '(?<!\\d)(?<!\\d[.,\\x27\\u2019])' + MAJOR_INT + ':-(?![\\d:()\\[\\]\\-])';
  const PRICE = '(?:(?=\\d)(?:' + PRICE_COMPACT + '|' + PRICE_SPACED + '|' + PRICE_COLON + ')|' + CUR_SYM + CUR_GAP + '[\\-\\u2212]?' + NUM + '|(?<![a-z])' + CUR_CODE + CUR_GAP + NUM +
    '|(?=\\d)(?:(?<!\\d)(?<!\\d[.,\\x27\\u2019])' + PLAIN_INT + CUR_GAP + CUR + '(?![a-zà-ÿ\\d])(?!' + QTY_FORM + ')' +
    '|(?!' + PLAIN_INT + CUR_GAP + CUR + ')' + NUM + CUR_GAP + CUR + '(?![a-zà-ÿ\\d])))';
  // money-grammar:end
  const RE_COMPACT_PRICE = /^(\d{1,3}(?:[.,'’\u00a0\u202f\u2009 ]\d{3})+|\d+)[\u0020\u00a0\u202f\u2009]?([€£$])[\u0020\u00a0\u202f\u2009]?(\d{2}|[\u2070\u00b9\u00b2\u00b3\u2074-\u2079]{2})$/;
  const PRICE_RE = new RegExp(PRICE, 'i');
  const PRICE_HINT = /(€|\bEUR\b|\bCHF\b|\beuros?\b|\bfranken\b|\bfrancs?\b|\bpfund\b|\bkr(?:onen|oner|onor)\b|\bz[łl]oty|\bz[łl]otych\b|\bforints?\b|\$|£|\b(?:USD|CAD|AUD|GBP|SEK|NOK|DKK|PLN|CZK|HUF|RON|BGN|ISK)\b|zł|Kč|\blei\b|\bSFr)/i;
  const CLOCK_RE = /\b\d{1,2}:\d{2}(?::\d{2})?\b/;
  const TIMER_CUE = /\b(ends?|ending|left|remaining|expires?|hurry|countdown|nog|eindigt|loopt af|resterend|resterende|binnen|plus que|reste|restant|expire|termine|encore|within|noch|endet|läuft ab|verbleibend|nur noch|innerhalb|bleiben|restzeit|angebot endet)\b/i;

  function parseAmount(s) {
    s = String(s).replace(/[\s\u00a0\u202f\u2009'\u2019]/g, '').replace(/(?:,-|[.,][-\u2013])$/, '');
    if (/[\u2070\u00b9\u00b2\u00b3\u2074-\u2079]{2}$/.test(s)) { const d = '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079'; return Math.round(parseAmount(s.slice(0, -2)) * 100 + d.indexOf(s[s.length - 2]) * 10 + d.indexOf(s[s.length - 1])) / 100; }
    const d = s.indexOf('.') >= 0, c = s.indexOf(',') >= 0;
    if (d && c) { const dec = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ','; return Number(s.split(dec === '.' ? ',' : '.').join('').replace(dec, '.')); }
    if (d || c) {
      const parts = s.split(d ? '.' : ',');
      if (parts.length > 2 || (parts[1].length === 3 && parts[0].length <= 3 && parts[0] !== '0')) return Number(parts.join(''));
      return Number(parts[0] + '.' + parts[1]);
    }
    return Number(s);
  }
  const CUR_MAP = { '€': 'EUR', '$': 'USD', eur: 'EUR', euro: 'EUR', euros: 'EUR', 'us$': 'USD', usd: 'USD', 'ca$': 'CAD', 'cdn$': 'CAD', 'c$': 'CAD', cad: 'CAD', 'au$': 'AUD', 'a$': 'AUD', aud: 'AUD', '£': 'GBP', gbp: 'GBP', chf: 'CHF', sfr: 'CHF', sek: 'SEK', nok: 'NOK', dkk: 'DKK', pln: 'PLN', 'zł': 'PLN', czk: 'CZK', 'kč': 'CZK', huf: 'HUF', ron: 'RON', lei: 'RON', bgn: 'BGN', 'лв': 'BGN', isk: 'ISK', franken: 'CHF', franc: 'CHF', francs: 'CHF', pfund: 'GBP', 'złoty': 'PLN', zloty: 'PLN', 'złotych': 'PLN', zlotych: 'PLN', forint: 'HUF', forints: 'HUF', kronen: 'SEK', kroner: 'NOK', kronor: 'SEK', kr: 'XKR', ':': 'XKR' };
  function priceOfMatch(m, s) {
    const cmp = RE_COMPACT_PRICE.exec(m[0]);   // "19€99" is 19.99: major and minor units around the symbol
    const nm = cmp ? { 0: cmp[1], index: 0 } : new RegExp(NUM).exec(m[0]);
    if (!nm) return undefined;
    let amount = cmp ? Math.round(parseAmount(cmp[1]) * 100 + Number(cmp[3].replace(/[\u2070\u00b9\u00b2\u00b3\u2074-\u2079]/g, function (c) { return '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079'.indexOf(c); }))) / 100 : parseAmount(nm[0]);
    if (!isFinite(amount)) return undefined;
    const tok = cmp ? cmp[2] : (m[0].slice(0, nm.index) + m[0].slice(nm.index + nm[0].length)).replace(/[\s.\-\u2212]/g, '').toLowerCase();
    const out = { amount: Math.round(amount * 100) / 100, currency: CUR_MAP[tok] || (/^[a-z]{3}$/.test(tok) ? tok.toUpperCase() : 'EUR') };
    if (/[\-\u2212]\s?$/.test(m[0].slice(0, nm.index)) || (m.index > 0 && /[\-\u2212]/.test(s[m.index - 1]) && (m.index < 2 || !/[\w\u00c0-\u024f]/.test(s[m.index - 2])))) { out.amount = -Math.abs(out.amount); out.negative = true; }
    if (tok === '$' || tok === 'kronen' || tok === 'kroner' || tok === 'kronor' || tok === 'kr' || tok === ':') out.ambiguous = true;
    return out;
  }
  /** First money amount in a piece of text, e.g. '+€9.90' -> { amount: 9.9, currency: 'EUR' }; a credit ("-€5") is negative. */
  function parsePrice(text) {
    const s = String(text || '');
    if (!PRICE_HINT.test(s)) return undefined;
    const u = coreUtil();
    if (u && typeof u.parsePrice === 'function') {
      const p = u.parsePrice(s);
      if (!p) return undefined;
      const o = { amount: Math.round(p.amount * 100) / 100, currency: p.currency };
      if (p.ambiguous) o.ambiguous = true;
      if (p.negative) o.negative = true;
      return o;
    }
    const m = PRICE_RE.exec(s);
    return m ? priceOfMatch(m, s) : undefined;
  }
  /** Every money amount written in a text, in order: [{ amount, currency }]. */
  function findPrices(text) {
    const s = String(text || '');
    if (!PRICE_HINT.test(s)) return [];
    const u = coreUtil();
    if (u && typeof u.findPrices === 'function') return u.findPrices(s).map(function (p) { return { amount: Math.round(p.amount * 100) / 100, currency: p.currency }; });
    const re = new RegExp(PRICE_RE.source, 'gi'), out = [];
    let m, k = 0;
    while ((m = re.exec(s)) && k++ < 400) { const p = priceOfMatch(m, s); if (p) out.push({ amount: p.amount, currency: p.currency }); }
    return out;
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
  // For lists made with querySelectorAll, which also reach into a part the page marked: is there such a part between el and rootEl?
  function inMarked(el, rootEl) {
    if (!PAGE_MARKS) return false;
    const m = el.closest('[data-veto-overlay],[data-veto-ignore]');
    return !!m && m !== rootEl && rootEl.contains(m);
  }
  // The data-veto-* attributes that steer the sensor (role, layer, group, prominence, terms, id, url, title) are the showcase's own
  // scene markup. A real page can write any of them, so they are read only while PAGE_MARKS is on; off, each reads as absent and
  // everything is derived from generic signals.
  function markAttr(el, name) { return PAGE_MARKS && el ? el.getAttribute(name) : null; }
  function markClosest(el, name) { return PAGE_MARKS && el ? el.closest('[' + name + ']') : null; }
  function markGroup(el, rootEl) {
    const g = markClosest(el, 'data-veto-group');
    return g && (g === rootEl || containsComposed(rootEl, g)) ? String(g.getAttribute('data-veto-group') || '') : '';
  }
  /** claim(el): a host the caller put in the page for Veto's own UI (the extension's notes). Returns el. */
  function claim(el) { if (el && el.nodeType === 1) OWN_HOSTS.add(el); return el; }
  // What other visitors wrote (a live chat, a comment thread) is not the site speaking: a chat line saying "autoplay is on"
  // or "last chance lol" must not become a finding about the page. A one-to-one chat with the app itself stays in.
  // The class, id or role is only a hint, and a page writes those itself: a checkout inside <div class="comments"> must still be read.
  // So a region is "others'" only when it carries the hint AND asks for nothing (no password, card field or pay / subscribe button):
  // a comment thread or a chat has none, a payment step has. The answer is remembered per region for the read in progress.
  const UGC_RE = /(?:^|[\s_-])(?:chat-(?:scrollable|room|line|list)|live-?chat|comments?(?:-(?:section|list|thread|area))?|disqus_thread)(?=$|[\s_-])/i;
  const RE_TXN_WORD = /(?:^|[^a-z])(?:pay|buy|purchase|order|checkout|check out|subscribe|donate|betaal|betalen|bestel|bestellen|koop|kopen|afrekenen|abonneer|payer|acheter|commander|bezahlen|kaufen|(?:jetzt|nun|sofort|direkt)[^.!?\n]{0,40}?zahlen(?![a-z])(?!\s+(?:und|&)\s+(?:fakten|daten|statistik))|zahlungspflichtig|abonnieren)(?![a-z])/i;
  let UGC = new WeakMap();
  function ugcHint(el) {
    if (el.getAttribute('role') === 'log') return true;
    const tag = el.tagName;
    if (tag === 'YTD-COMMENTS' || tag === 'YT-LIVE-CHAT-RENDERER') return true;
    const cls = typeof el.className === 'string' ? el.className : '';
    return (!!cls && UGC_RE.test(cls)) || (!!el.id && UGC_RE.test(el.id));
  }
  function transactionIn(region) {
    let list;
    try { list = region.querySelectorAll('input,button,[role="button"],a[href]'); } catch (e) { return false; }
    for (let i = 0; i < list.length && i < 200; i++) {
      const e = list[i];
      if (e.disabled || isOverlay(e)) continue;
      const tag = e.tagName.toUpperCase();
      if (tag === 'INPUT') {
        const ty = (e.getAttribute('type') || 'text').toLowerCase();
        if (ty === 'password' || /^(?:cc-|one-time-code)/i.test(e.getAttribute('autocomplete') || '')) return true;
        if (ty === 'submit' || ty === 'button') { if (RE_TXN_WORD.test(e.value || e.getAttribute('aria-label') || '')) return true; }
        else if (!NOT_TEXT_INPUT.has(ty) && RE_ASK_FIELD.test([e.getAttribute('name'), e.id, e.getAttribute('placeholder'), e.getAttribute('aria-label')].filter(Boolean).join(' '))) return true;
      } else {
        const t = textOf(e) || clean(e.getAttribute('aria-label') || '');
        if (t.length <= 40 && RE_TXN_WORD.test(t)) return true;
      }
    }
    return false;
  }
  function isOthers(el) {
    if (!ugcHint(el)) return false;
    let v = UGC.get(el);
    if (v === undefined) { v = !transactionIn(el); UGC.set(el, v); }
    return v;
  }
  function skipped(el) { return isOverlay(el) || isOthers(el); }
  // What a person types (a form field, a text area, an editable region, a text box) is theirs, not the page's: it is never read,
  // not into the text, not into a control's name, and so never into a quote or a log. Placeholders and labels are the page's words.
  const EDITABLE_ROLES = new Set(['textbox', 'searchbox']);
  function editableAttr(c) {
    const ce = c.getAttribute('contenteditable');
    if (ce !== null && ce.toLowerCase() !== 'false') return true;
    return EDITABLE_ROLES.has((c.getAttribute('role') || '').toLowerCase());
  }
  // The one predicate every reader uses (text, names, labels, headings, terms, quotes). It walks the whole composed ancestry (shadow
  // hosts included) with no depth cap that fails open: an ancestry that cannot be followed to its end (an odd node, a runaway chain)
  // counts as editable, and so does anything the browser itself calls editable (isContentEditable: designMode, slotted content).
  // The answer for a chain is remembered only inside one explicit read (a snapshot or a textOf call): the memo is made at its start and
  // dropped at its end (no microtask lifetime), so an independent read, even in the same task, always asks the page afresh.
  const EDIT_MAX = 100000;
  let EDIT_MEMO = null;
  let READ_MEMO = null;   // short texts and small facts about elements that many others ask about (their parents, their siblings): read once per read
  function withEditMemo(fn) {
    if (EDIT_MEMO) return fn();   // nested in a read that already owns the memo
    EDIT_MEMO = new WeakMap();
    READ_MEMO = new Map();
    try { return fn(); } finally { EDIT_MEMO = null; READ_MEMO = null; }
  }
  // fact(el), asked once per element for the read in progress
  function memo(kind, el, fact) {
    let m = READ_MEMO.get(kind);
    if (!m) { m = new WeakMap(); READ_MEMO.set(kind, m); }
    let v = m.get(el);
    if (v === undefined) { v = fact(el); m.set(el, v); }
    return v;
  }
  function inEditable(el) {
    if (!el) return false;
    if (!EDIT_MEMO) return withEditMemo(function () { return inEditable(el); });
    const path = [];
    let res = false;
    try {
      for (let p = el; p; p = parentOf(p)) {
        if (p.nodeType !== 1) { res = true; break; }
        const m = EDIT_MEMO.get(p);
        if (m !== undefined) { res = m; break; }
        path.push(p);
        if (p.isContentEditable === true || editableAttr(p) || p.tagName === 'TEXTAREA') { res = true; break; }
        if (path.length > EDIT_MAX) { res = true; break; }
      }
    } catch (e) { res = true; }   // an ancestor that cannot be asked is read as editable
    for (let i = 0; i < path.length; i++) EDIT_MEMO.set(path[i], res);
    return res;
  }
  // Reading is iterative (a page can nest tens of thousands of elements deep) and bounded in nodes and characters; `textCut`
  // says that the budget ended a read, so the snapshot can report that its text is partial.
  const MAX_TEXT_NODES = 300000, MAX_TEXT_CHARS = 2500000, TEXT_POST = { post: true };
  let textCut = false;
  let LIGHT = false;   // snapshot({ light: true }): a bounded sample for a page that was too slow to read in full (fewer elements, less text)
  // ---- crossed out, raised: what a person sees of a number -------------------------------------------------------------------
  function styleOf(el) {
    const win = DISP ? DISP.win : el.ownerDocument && el.ownerDocument.defaultView;
    try { return win ? win.getComputedStyle(el) : null; } catch (e) { return null; }
  }
  function struckEl(el, tag) {
    if (tag === 'S' || tag === 'DEL' || tag === 'STRIKE') return true;
    const cs = styleOf(el);
    return !!cs && /line-through/.test(cs.textDecorationLine || cs.textDecoration || '');
  }
  const RE_RAISED_SHAPE = /^\s*(?:[€£]\s?\d{2}|[(\[]?\d{1,2}(?:\s?,\s?\d{1,2})*[)\]]?)\s*$/;
  const RE_NOTE_HINT = /foot|note|(?:^|[\s_-])(?:fn|ref)(?:$|[\s_\-\d])/i;
  /** The words of a tiny element (a raised "99", a footnote "1"), or null: never walks a big one. */
  function tinyText(el) {
    let t = '', n = 0;
    const stack = [el];
    while (stack.length) {
      const x = stack.pop();
      if (++n > 12) return null;
      if (x.nodeType === 3) { t += x.data; if (t.length > 16) return null; } else for (let k = x.lastChild; k; k = k.previousSibling) stack.push(k);
    }
    return t;
  }
  // A raised number that is a link, or says it is a note, is a footnote mark, never cents.
  function isNote(el) {
    return !!(el.closest('a[href^="#"]') || el.querySelector('a') ||
      RE_NOTE_HINT.test([el.getAttribute('class'), el.id, el.getAttribute('role')].filter(Boolean).join(' ')));
  }
  /** How a tiny run sits next to the words before it (prev: the last text node): raised (<sup>, vertical-align) or much smaller and on the same
      line, and whether a gap is seen between the two (null: nothing is laid out, so the source's white space has to say). null: neither. */
  function howRaised(el, tag, prev) {
    let raised = tag === 'SUP', cs = null;
    if (!raised) {
      cs = styleOf(el);
      if (!cs) return null;
      const v = cs.verticalAlign;
      raised = !/^table/.test(cs.display) && (v === 'super' || v === 'text-top' || parseFloat(v) > 0);
    }
    const holder = prev && prev.parentElement, ps = holder ? styleOf(holder) : null;
    const size = ps ? parseFloat(ps.fontSize) || 16 : 16;
    const small = !raised && !!ps && parseFloat(cs.fontSize) <= 0.75 * size;
    if (!raised && !small) return null;
    let gap = null, sameLine = false;
    const r = el.getBoundingClientRect();
    if (holder && r.width && r.height) {
      try {
        const range = el.ownerDocument.createRange(), end = prev.data.replace(/\s+$/, '').length;
        range.setStart(prev, Math.max(0, end - 1)); range.setEnd(prev, end);
        const p = range.getBoundingClientRect();
        if (p.width && p.height) { gap = r.left - p.right; sameLine = r.top < p.bottom && r.bottom > p.top && gap > -0.5 * size; }
      } catch (e) { /* no geometry */ }
    }
    if (small && !(sameLine && gap <= 0.6 * size)) return null;
    return { raised: raised, spaced: gap === null || !sameLine ? null : gap > 0.18 * size };
  }

  const EDGE_POST = { edge: true }, STRUCK_POST = { struck: true };
  // how.mark: crossed-out words are marked, for the page text; how.unstruck: they are left out, for the price an element asks.
  // `max` (optional): give up and return false as soon as the cleaned text is sure to be longer than that. Siblings are taken one at a
  // time, so a bounded read of a huge block costs no more than what it read.
  const MAX_SHORT_NODES = 4000;
  function collect(node, out, how, max) {
    const stack = [], chain = [];   // chain[i]: stack[i] was reached as a first child or a next sibling, so its own next sibling follows it
    const enter = function (n) { const f = n.firstChild; if (f) { stack.push(f); chain.push(true); } };
    const later = function (post) { stack.push(post); chain.push(false); };
    enter(node);
    let nodes = 0, chars = 0, struck = 0, sure = 0;
    const most = max ? MAX_SHORT_NODES : LIGHT ? 60000 : MAX_TEXT_NODES;
    const util = coreUtil();
    const mark = !!(how && how.mark) && !!(util && util.liftStruck), unstruck = !!(how && how.unstruck);
    // what lies between the last text and the next one (util.boxGap): an element edge, a box edge, only white space
    let edge = null, prev = null, tail = '';
    const note = function (k) { if (!edge) edge = { el: false, block: false, spaced: false, hard: false }; edge[k] = true; };
    const push = function (s) { out.push(s); tail = (tail + s).slice(-96); };
    const block = function () { note('block'); push(' '); };
    const trimEnd = function () {
      while (out.length && !/\S/.test(out[out.length - 1])) out.pop();
      if (out.length) out[out.length - 1] = out[out.length - 1].replace(/\s+(?=[\u0003\u0004]*$)/, '');
      tail = tail.replace(/\s+(?=[\u0003\u0004]*$)/, '');
    };
    const words = function (raw) {
      let t = /[\u0002-\u0004\u2002]/.test(raw) ? raw.replace(/[\u0002-\u0004\u2002]/g, ' ') : raw;
      if (!t.trim()) { note('spaced'); if (/[\u00a0\u202f\u2009]/.test(t)) note('hard'); push(t); return false; }
      if (edge) {
        const sep = util && util.boxGap ? util.boxGap(tail.replace(/[\u0003\u0004]/g, ''), t, edge) : '';
        if (sep === '\u2002') { trimEnd(); t = t.replace(/^\s+/, ''); }
        if (sep) push(sep);
        edge = null;
      }
      push(struck && mark ? t.replace(/^(\s*)([\s\S]*?)(\s*)$/, '$1\u0003$2\u0004$3') : t);
      return true;
    };
    while (stack.length) {
      const c = stack.pop(), follows = chain.pop();
      if (c === TEXT_POST) { block(); continue; }
      if (c === EDGE_POST) { note('el'); continue; }
      if (c === STRUCK_POST) { struck--; continue; }
      if (follows && c.nextSibling) { stack.push(c.nextSibling); chain.push(true); }
      if (++nodes > most) { if (max) return false; textCut = true; break; }
      const nt = c.nodeType;
      if (nt === 3) {
        if (max) { sure += clean(c.data).length; if (sure > max) return false; }   // a lower bound of the final length: never rejects a short text
        else { chars += c.data.length; if (chars > (LIGHT ? 400000 : MAX_TEXT_CHARS)) { textCut = true; break; } }
        if (words(c.data)) prev = c;
        continue;
      }
      if (nt !== 1) continue;
      const tag = c.tagName.toUpperCase();
      if (SKIP.has(tag) || skipped(c)) continue;
      if (EXSKIP && EXSKIP.has(c)) continue;   // an example region is read apart (see exampleMap)
      if (tag === 'BR') { block(); continue; }
      if (tag === 'INPUT') {
        const ty = (c.getAttribute('type') || '').toLowerCase();
        if (BTN_TYPES.has(ty) && c.value) {   // a button's value is its label; any other input's value is the person's
          if (max) { sure += clean(c.value).length; if (sure > max) return false; }
          block(); words(c.value); block();
        }
        continue;
      }
      if (tag === 'TEXTAREA' || editableAttr(c) || c.isContentEditable === true) continue;
      if (tag === 'SLOT' && c.assignedNodes) {
        const assigned = c.assignedNodes({ flatten: true });
        if (assigned.length) { for (let i = assigned.length - 1; i >= 0; i--) { stack.push(assigned[i]); chain.push(false); } continue; }
      }
      const html = c.namespaceURI === HTML_NS;
      // a raised or much smaller number right after an amount: cents, or a footnote mark, never more digits of that amount
      if (html && prev && util && util.raisedText && /[\d€£$\-–\u2070\u00b9\u00b2\u00b3\u2074-\u207e]\s*[\u0003\u0004]*\s*$/.test(tail)) {
        const t = tinyText(c);
        const sits = t !== null && RE_RAISED_SHAPE.test(t) ? howRaised(c, tag, prev) : null;
        if (sits) {
          const before = tail.replace(/[\u0003\u0004]/g, '').replace(/\s+$/, '');
          const spaced = sits.spaced !== null ? sits.spaced : !!(edge && edge.spaced);
          const r = util.raisedText(before, t.trim(), isNote(c), spaced);
          if (r && (sits.raised || r.glue)) {
            if (r.glue) trimEnd();
            push(r.text);
            edge = null;
            let last = c;
            while (last.lastChild) last = last.lastChild;
            if (last.nodeType === 3) prev = last;   // a note behind raised cents is measured from the cents
            continue;
          }
        }
      }
      const gone = (mark || unstruck) && html && struckEl(c, tag);
      if (gone && unstruck) { note('spaced'); push(' '); continue; }
      if (gone) { struck++; later(STRUCK_POST); }
      let boxed = html && !INLINE.has(tag);
      // a <span> styled as a block or flex box reads as its own line: keep words from gluing together
      if (!boxed && DISP && html) boxed = blockDisplay(c);
      if (boxed) { block(); later(TEXT_POST); }
      else if (tag !== 'SUP' && tag !== 'SUB') { note('el'); later(EDGE_POST); }
      enter(c.shadowRoot || c);
    }
    return true;
  }
  function textOf(el, how) {
    if (!el) return '';
    return withEditMemo(function () {
      if (el.nodeType === 1 && inEditable(el)) return '';
      if (how && how.unstruck && el.nodeType === 1 && struckEl(el, el.tagName.toUpperCase())) return '';
      const out = [];
      collect(el.shadowRoot || el, out, how);
      return clean(out.join(''));
    });
  }
  // textOf(el) when it is at most `max` characters, else null. For every question about a parent, a sibling or a referenced block:
  // the answer costs what a short block costs (never a whole list per row), and each block is read once. max Infinity: the whole text.
  function shortText(el, max) {
    if (!el) return '';
    return withEditMemo(function () {
      return memo('text' + max, el, function () {
        if (el.nodeType === 1 && inEditable(el)) return '';
        const out = [];
        if (!collect(el.shadowRoot || el, out, null, max === Infinity ? 0 : max)) return null;
        const t = clean(out.join(''));
        return t.length > max ? null : t;
      });
    });
  }
  // el.textContent, read only as far as needed: null once size() of its text nodes adds up to more than `max`.
  function contentUpTo(el, max, size) {
    const walker = el.ownerDocument.createTreeWalker(el, 4), out = [];
    let n = 0;
    for (let t = walker.nextNode(); t; t = walker.nextNode()) { n += size(t.data); if (n > max) return null; out.push(t.data); }
    return out.join('');
  }
  function rawLength(d) { return d.length; }
  function cleanLength(d) { return clean(d).length; }
  function directText(el) {
    let s = '';
    for (let c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 3) s += c.data;
    return s.replace(INVISIBLE_RE, '');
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
      e = parentOf(e);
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
    const under = effBg(parentOf(el), win, cache);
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
  const MAX_SCAN = 6000, MAX_ELEMENTS = 400, MAX_AUTO = 80, MAX_CLOCK_MISSES = 1000, MAX_TAIL_BUTTONS = 40, MAX_TAIL_LINKS = 20;
  // Form fields decide what you agree to (pre-ticked boxes, opt-outs). On long pages they often sit at the very end
  // (a newsletter form in the footer), past MAX_SCAN, so they are collected from the whole page in a second pass.
  const FORM_SEL = 'input[type=checkbox],input[type=radio],select,[role=checkbox],[role=switch],[role=radio]', MAX_FORM = 200;

  function controlRole(el, tag) {
    const dr = markAttr(el, 'data-veto-role');
    if (dr && ROLES.has(dr)) return dr;
    let ar = (el.getAttribute('role') || '').toLowerCase();
    // A declared ARIA role may add meaning, never take it away: what the browser itself treats as a secret field or a submit
    // control stays one, whatever role="..." says (a page can write it on anything: role="presentation" on a card field).
    if (ar) {
      const toggle = ar === 'switch' || ar === 'checkbox' || ar === 'radio' || ar === 'menuitemcheckbox' || ar === 'menuitemradio';
      if (tag === 'INPUT') {
        const ty = (el.getAttribute('type') || 'text').toLowerCase();
        if (ty === 'hidden') return null;
        if (ty === 'checkbox' || ty === 'radio') { if (!toggle) ar = ''; }
        else if (BTN_TYPES.has(ty) || ty === 'image') ar = '';
        else ar = '';   // password, card, code, text, e-mail ...: a data-entry field
      } else if (tag === 'SELECT' || tag === 'TEXTAREA') {
        ar = '';
      } else if (tag === 'BUTTON') {
        const bt = (el.getAttribute('type') || '').toLowerCase();
        if (bt === 'submit' || (!bt && el.form)) ar = '';   // a submit button stays a button, a toggle role included (role="switch" on a type=submit button still submits)
      }
    }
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
  // climb false: only the element's own words (used once a page has shown a great many clock times that are not timers)
  function hasTimerCue(el, climb) {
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
    for (let k = 0; k < (climb === false ? 1 : 3) && p; k++, p = p.parentElement) {
      const t = shortText(p, 200);
      if (t === null) break;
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
    if (el.labels && el.labels.length) for (let i = 0; i < el.labels.length; i++) parts.push(shortText(el.labels[i], Infinity));
    else { const l = el.closest && el.closest('label'); if (l) parts.push(shortText(l, Infinity)); }
    return clean(parts.join(' '));
  }
  function labelledBy(el) {
    const ids = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
    if (!ids.length) return '';
    const doc = el.ownerDocument, rn = el.getRootNode ? el.getRootNode() : doc;
    return clean(ids.map(function (id) { const n = (rn.getElementById ? rn.getElementById(id) : null) || doc.getElementById(id); return n ? shortText(n, Infinity) : ''; }).join(' '));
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
      // only a real person's event counts: a script's .click() or dispatched change (isTrusted false) is the page's own doing
      if (!e || !e.isTrusted) return;
      if (e.type === 'keydown' && e.key !== ' ' && e.key !== 'Enter') return;
      const path = typeof e.composedPath === 'function' ? e.composedPath() : [e.target];   // a box inside a shadow tree is retargeted to its host
      const t = path[0] && path[0].nodeType === 1 ? path[0] : e.target;
      if (!t || typeof t.closest !== 'function') return;
      // a space typed into a field is not a press on the one box that happens to stand near it
      if (e.type === 'keydown' && (t.isContentEditable || t.matches('textarea,input:not([type=checkbox]):not([type=radio])'))) return;
      let b = t.closest(BOX_SEL);
      if (!b) { const lab = t.closest('label'); if (lab && lab.control && lab.control.matches && lab.control.matches(BOX_SEL)) b = lab.control; }
      // a click on a row's own words ("Receive offers" next to a custom switch): the one box in the same small block
      for (let a = t.parentElement, up = 0; !b && a && up < 3 && a.nodeName !== 'BODY'; a = a.parentElement, up++) {
        let found = null;
        try { found = a.querySelectorAll(BOX_SEL); } catch (err) { found = null; }
        if (found && found.length === 1) b = found[0];
        else if (found && found.length > 1) break;
      }
      if (b) { USER_SET.add(b); touched(doc); }
    };
    // not 'change': the browser fires it (with isTrusted true) after a script's own .click() on a box, so it cannot tell a person from a page;
    // a real toggle always comes with a trusted click (mouse, label, touch) or key press, which are noted here
    doc.addEventListener('click', note, true);
    doc.addEventListener('keydown', note, true);
  }
  // A form that posts back to itself and re-renders (same origin and path as the referrer) shows the boxes the person ticked
  // as `checked`: their own earlier choices coming back, not the site's. But the same path as referrer also describes a fresh
  // checkout reached by a link, so that alone proves nothing: it counts only when Veto saw the person tick a box on this path
  // earlier in this tab (a marker in sessionStorage, written on a trusted event only), or the browser itself restored the form.
  const TOUCH_KEY = 'veto.touched:';
  function touched(doc) {
    try { const w = doc.defaultView; if (w && w.sessionStorage && w.location) w.sessionStorage.setItem(TOUCH_KEY + w.location.pathname, '1'); } catch (e) { /* storage blocked */ }
  }
  function postedBack(doc) {
    try {
      const ref = doc.referrer, loc = doc.location;
      if (!ref || !loc) return false;
      const r = new URL(ref);
      if (r.origin !== loc.origin || r.pathname !== loc.pathname) return false;
      const w = doc.defaultView;
      return !!(w && w.sessionStorage && w.sessionStorage.getItem(TOUCH_KEY + loc.pathname) === '1');
    } catch (e) { return false; }
  }
  // the browser put the form back as it was (back / forward / reload): a box that differs from the page's own markup is the person's
  function formRestored(doc) {
    try {
      const w = doc.defaultView, e = w && w.performance && w.performance.getEntriesByType ? w.performance.getEntriesByType('navigation')[0] : null;
      return !!e && (e.type === 'back_forward' || e.type === 'reload');
    } catch (err) { return false; }
  }
  try { if (typeof document !== 'undefined') watchUser(document); } catch (e) { /* no document */ }
  // Was a box that is ON now switched on by the site, or by the person? Only a trusted event of the person's own (USER_SET) or a
  // restored choice says the person; a script that ticks it later (no trusted event) is the site's doing, as is the page's own markup.
  function presetOf(el, tag, ch) {
    if (el.ownerDocument) watchUser(el.ownerDocument);
    if (!ch) return false;
    if (USER_SET.has(el)) return false;
    if (tag === 'INPUT' && el.defaultChecked === true) return !postedBack(el.ownerDocument);
    if (tag === 'INPUT' && formRestored(el.ownerDocument)) return false;   // ticked, not in the markup, the browser restored it
    if (!FIRST_SEEN.has(el)) FIRST_SEEN.set(el, true);
    return true;
  }
  // A long list of boxes that are mostly empty is a filter or a choice list ("Parking 70", "Free WiFi 173"):
  // what the person ticks there is their own search, not something the site switched on.
  function facetOf(el, cache) {
    let p = parentOf(el);
    for (let up = 0; up < 5 && p; up++, p = parentOf(p)) {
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
  // The words must belong to THIS control's own form: inside a <form> only that form's text counts (and the search stops at its
  // edge); outside a form the block must stay small and hold few controls, so a newsletter blurb elsewhere in a big ancestor
  // does not turn an unrelated button into a sign-up button.
  const GROUP_CTRL = 'button,input,select,textarea,a[href],[role="button"]';
  function groupFromBox(el) {
    const own = textOf(el).length;
    const form = el.closest ? el.closest('form') : null;
    let p = parentOf(el);
    for (let up = 0; up < 6 && p && p.nodeName !== 'BODY'; up++, p = parentOf(p)) {
      // a cheap native length first: a big ancestor is never walked (and never read to its end: textContent would do that)
      if (memo('big', p, function (x) { return contentUpTo(x, 2000, rawLength) === null; })) break;
      const t = shortText(p, Infinity);   // then the privacy-aware text: what a person typed in a box nearby never steers the group
      const atForm = form && p === form;
      if (!form && up > 0) { const n = memo('controls', p, function (x) { try { return x.querySelectorAll(GROUP_CTRL).length; } catch (e) { return 0; } }); if (n > 6) break; }
      if (t.length >= own + 15) {
        if (RE_BOX_CONSENT.test(t)) return '';   // cookie boxes keep the engine's own pairing
        if (RE_BOX_FORM.test(t)) return 'form';
      }
      if (atForm) break;
    }
    return '';
  }
  function zeroRect(r) { return !r || !(r.width > 0 || r.height > 0); }
  function layerOf(el, rootEl, win, isZero) {
    const lv = markClosest(el, 'data-veto-layer');
    if (lv && (lv === rootEl || containsComposed(rootEl, lv))) {
      const n = parseInt(lv.getAttribute('data-veto-layer'), 10);
      if (n >= 1) return n;
    }
    let n = 1, steps = 0, faded = false;
    for (let p = el; p && p !== rootEl && steps < 40; p = parentOf(p), steps++) {
      if (p.hasAttribute('hidden')) { n++; continue; }
      if (p.tagName === 'DETAILS' && !p.open) {
        const s = el.closest('summary');
        if (!(s && s.parentElement === p)) { n++; continue; }
      }
      if (isZero && win.getComputedStyle(p).display === 'none') n++;
      // laid out but not drawn: visibility:hidden on the control itself (it inherits, so the control's own value is what counts),
      // or opacity 0 on it or any ancestor (an invisible control still takes the click)
      if (!faded && !isZero && drawnNothing(p, p === el, win)) { faded = true; n++; }
    }
    return n;
  }
  // Inert as a browser treats it: the attribute on the control or on any ancestor, through shadow roots (closest() stops at a boundary).
  // The walk ends at the scanned root (rootEl itself still counts): what holds the page from OUTSIDE it (a host that keeps a rendered copy
  // off screen and inert, a frame, a dialog's backdrop) is not the page's own say, so a snapshot reads the same wherever the page sits.
  // Without a root (a form asked on its own) the walk goes to the top.
  function inertComposed(el, rootEl) {
    for (let p = el, k = 0; p && p.nodeType === 1; p = parentOf(p), k++) {
      if (p.hasAttribute('inert')) return true;
      if (p === rootEl) return false;
      if (k > 100000) return true;   // a chain that cannot be followed to its end is not trusted to be available
    }
    return false;
  }
  // The same walk for the two attributes that take a control out of use: inert, and aria-hidden="true" (a decorative copy).
  function blockedComposed(el, rootEl) {
    for (let p = el, k = 0; p && p.nodeType === 1; p = parentOf(p), k++) {
      if (p.hasAttribute('inert') || p.getAttribute('aria-hidden') === 'true') return true;
      if (p === rootEl) return false;
      if (k > 100000) return true;
    }
    return false;
  }
  // Unavailable for good: the control itself is not on screen (the hidden attribute while it still hides, display:none, visibility:hidden
  // computed on it, which also covers an ancestor's visibility:hidden). A control inside a hidden or closed PANEL (an ancestor with the
  // hidden attribute or display:none, a closed <details> or <dialog>) is only a deeper layer: it can be reached by opening the panel.
  function hiddenForGood(el, win) {
    const cs = win.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return true;
    return el.hasAttribute('hidden') && cs.display === '';   // a detached or unstyled page: the attribute is all there is
  }
  // Does a form ask for a card or a bank account? Read from the fields themselves (the autocomplete tokens cc-*, names, ids, labels,
  // placeholders in the four languages, a card-shaped numeric box), through open shadow roots, and through fields that belong to the
  // form from outside it (form.elements). A disabled or inert field asks nothing. Used for a submit that came without a submit button.
  const RE_CARD_FIELD = /(?:^|[^a-z])(?:card[\s_-]?(?:number|no|num|holder|exp\w*|cvc|cvv|csc)|cc[\s_-]?(?:number|num|csc|cvc|exp\w*|name)|(?:credit|debit|bank|payment)[\s_-]?card|cvc|cvv|csc|iban|kaart(?:nummer|nr)?|bankkaart|kredietkaart|creditcard|carte[\s_-]?(?:bancaire|bleue|de[\s_-]?cr[eé]dit)|num[eé]ro[\s_-]?de[\s_-]?carte|kartennummer|kreditkarte|karteninhaber|pr[uü]fnummer)(?![a-z])/i;
  function cardField(e) {
    if (!e || e.nodeType !== 1 || notSubmitted(e)) return false;
    const tag = e.tagName.toUpperCase();
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return false;
    const ty = (e.getAttribute('type') || 'text').toLowerCase();
    // a type=hidden field is submitted like any other, so its NAME counts (a hidden "cardnumber" posts a card); the layout hints (inputmode, maxlength) mean nothing on it
    const hid = tag === 'INPUT' && ty === 'hidden';
    if (tag === 'INPUT' && !hid && NOT_TEXT_INPUT.has(ty)) return false;
    // every name the browser gives the field: name, id, autocomplete, placeholder, title, aria-label, the associated <label>s and the resolved aria-labelledby text
    const words = fieldWords(e);
    // the engine's one card-field predicate (Veto.util.cardFieldAttrs), shared with the HTML reader and the agent guard; the lines below are the stand-in without a core
    const CU = coreUtil();
    if (CU && typeof CU.cardFieldAttrs === 'function') {
      return CU.cardFieldAttrs({ type: hid ? 'text' : ty, autocomplete: e.getAttribute('autocomplete'), name: e.getAttribute('name'), id: e.id, placeholder: e.getAttribute('placeholder'), ariaLabel: e.getAttribute('aria-label'), title: e.getAttribute('title'), label: words, inputmode: hid ? '' : e.getAttribute('inputmode'), maxlength: hid ? '' : e.getAttribute('maxlength') });
    }
    if ((e.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/).some(function (t) { return t.indexOf('cc-') === 0; })) return true;
    if (RE_CARD_FIELD.test([e.getAttribute('name'), e.id, e.getAttribute('placeholder'), e.getAttribute('aria-label'), e.getAttribute('title'), words].filter(Boolean).join(' '))) return true;
    if (/\d{4}[\s-]\d{4}[\s-]\d{4}/.test(e.getAttribute('placeholder') || '')) return true;
    if (hid) return false;
    const ml = parseInt(e.getAttribute('maxlength'), 10);
    return (e.getAttribute('inputmode') || '').toLowerCase() === 'numeric' && ml >= 13 && ml <= 23;
  }
  // The words a person (or a screen reader) gets for a field besides its own attributes: the visible label text, the text of the elements aria-labelledby
  // points at, and the same read raw (textContent), because a label or a labelledby target that is hidden still names the field. Capped; kept in memory only.
  function fieldWords(e) {
    const parts = [];
    try { parts.push(labelText(e), labelledBy(e)); } catch (er) { /* a field that cannot be asked has no label words */ }
    try {
      const raw = function (n) { return n ? String(n.textContent || '').slice(0, 300) + ' ' + String((n.getAttribute && n.getAttribute('aria-label')) || '') : ''; };
      if (e.labels && e.labels.length) for (let i = 0; i < e.labels.length && i < 10; i++) parts.push(raw(e.labels[i]));
      else { const l = e.closest && e.closest('label'); if (l) parts.push(raw(l)); }
      const ids = (e.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).slice(0, 10);
      if (ids.length) {
        const doc = e.ownerDocument, rn = e.getRootNode ? e.getRootNode() : doc;
        for (let i = 0; i < ids.length; i++) parts.push(raw((rn.getElementById ? rn.getElementById(ids[i]) : null) || doc.getElementById(ids[i])));
      }
    } catch (er) { /* as above */ }
    return parts.filter(Boolean).join(' ');
  }
  // Every element that belongs to a form as a person meets it: what stands under it in the page's tree and in each open shadow tree
  // (querySelector stops at a shadow boundary), and the controls that belong to it from outside (<button form="id">: form.elements).
  // The one place the composed form questions go through: card fields, search fields, submit buttons, commit controls.
  // `cut` is true when the walk or the form.elements scan stopped at its limit before it finished: the list is then NOT the whole form.
  const MAX_FORM_ELEMENTS = 20000;
  function formPartsInfo(form, limit) {
    let list = [], cut = false;
    try { const w = composedElements(form, limit || 500); list = w.list.slice(); cut = !!w.cut; } catch (e) { list = []; cut = true; }
    try {
      // form.elements is a cheap, live list of every control that belongs to the form: read all of it (up to a hard cap), never just the first few
      const fe = form.elements;
      if (fe) { const seen = new Set(list); for (let i = 0; i < fe.length && i < MAX_FORM_ELEMENTS; i++) if (!seen.has(fe[i])) list.push(fe[i]); if (fe.length > MAX_FORM_ELEMENTS) cut = true; }
    } catch (e) { /* ignore */ }
    return { list: list, cut: cut };
  }
  function formParts(form, limit) { return formPartsInfo(form, limit).list; }
  // A form whose fields could not all be read (the scan hit its limit) is treated as possibly asking for a card: holding is the safe side.
  // ROUND 8: the form is card-bearing when ANY field that takes part in its submission is a card field (by its words) or holds a card number
  // (by its value). Every participating field counts: inert, hidden by CSS, readonly, type=hidden, and the ones attached from outside with form="id".
  // Only a field that is not submitted does not count: a disabled one (itself or through a disabled fieldset), or one that belongs to another form.
  function notSubmitted(e) {
    if (!e) return true;
    if (e.disabled === true) return true;
    try { if (typeof e.matches === 'function' && e.matches(':disabled')) return true; } catch (er) { /* an engine without :disabled: the attribute above is all there is */ }
    return false;
  }
  function belongsToOtherForm(form, e) {
    try { return !!(e.form && e.form !== form); } catch (er) { return false; }   // null (a field in a shadow tree, or form= naming nothing) stays: holding is the safe side
  }
  // The checksum test on a field's VALUE, in memory, at the moment of the question (the page is being submitted): the engine's one
  // looksLikeCardNumber answers yes or no. The value is never stored, logged, sent or put in a report; nothing of it leaves this function.
  function luhnDigits(v) {
    if (typeof v !== 'string' || v.length < 13 || v.length > 40) return false;
    const d = v.replace(/[\s -]/g, '');
    if (d.length < 13 || d.length > 19 || !/^[0-9]+$/.test(d)) return false;
    let sum = 0, dbl = false;
    for (let i = d.length - 1; i >= 0; i--) { let n = d.charCodeAt(i) - 48; if (dbl) { n *= 2; if (n > 9) n -= 9; } sum += n; dbl = !dbl; }
    return sum % 10 === 0;
  }
  function holdsCardNumber(e) {
    if (!e || e.nodeType !== 1 || !e.tagName) return false;
    const tag = e.tagName.toUpperCase();
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return false;
    if (tag === 'INPUT') {
      const ty = (e.getAttribute('type') || 'text').toLowerCase();
      if (ty === 'submit' || ty === 'button' || ty === 'reset' || ty === 'image' || ty === 'file') return false;
      if ((ty === 'checkbox' || ty === 'radio') && !e.checked) return false;   // an unticked box submits nothing
    }
    try {
      // a multiple select submits EVERY selected option, not just the first one e.value reports
      if (tag === 'SELECT' && e.multiple && e.selectedOptions) {
        for (let i = 0; i < e.selectedOptions.length && i < 5000; i++) if (cardValue(e.selectedOptions[i].value)) return true;
        return false;
      }
      return cardValue(e.value);
    } catch (er) { return false; }
  }
  function cardValue(v) {
    const CU = coreUtil();
    try { return CU && typeof CU.looksLikeCardNumber === 'function' ? CU.looksLikeCardNumber(v) : luhnDigits(v); } catch (er) { return false; }
  }
  // The submission as the browser builds it: new FormData(form, submitter) (Chrome 112+, Firefox 111+, Safari 16.4+) lists every successful entry (hidden fields, every selected
  // option, form= attachments, a form-associated custom element's value, whatever a page's formdata handler adds, and the submitter's own name and value). Each
  // string value is checked in memory for a card number. Without FormData support (or if it throws) the walk over the form's fields in formAsksCard covers the same
  // ground by hand, and the submitter's own value is checked below. Nothing of any value is kept.
  let inFormData = false;
  function submissionHoldsCard(form, submitter) {
    try {
      // a submitter that is not a submit button of this form would make FormData throw: it then gets the plain form
      const isSub = !!submitter && submitter.nodeType === 1 && /^(?:button|input)$/i.test(submitter.tagName) && !/^(?:button|reset)$/i.test(submitter.type || submitter.getAttribute('type') || '');
      if (isSub && cardValue(submitter.value)) return true;   // the submitter's value, named or not (a button whose value is a card number is never honest)
      if (typeof FormData === 'function' && !inFormData) {
        let fd = null;
        inFormData = true;
        try {
          try { fd = isSub ? new FormData(form, submitter) : new FormData(form); } catch (er) { fd = new FormData(form); }
          let n = 0, hit = false;
          fd.forEach(function (v) { if (hit || ++n > 20000) return; if (typeof v === 'string' && cardValue(v)) hit = true; });
          if (hit) return true;
        } finally { inFormData = false; }
      }
    } catch (er) { /* an engine without the constructor, or a form it refuses: the field walk is the fallback */ }
    return false;
  }
  function formAsksCard(form, submitter) {
    const info = formPartsInfo(form, 5000), list = info.list;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || e.nodeType !== 1 || notSubmitted(e) || belongsToOtherForm(form, e)) continue;
      if (cardField(e) || holdsCardNumber(e)) return true;
    }
    if (submissionHoldsCard(form, submitter)) return true;
    return info.cut;
  }
  // A search or navigation form: it looks things up, it is not a purchase, whatever else is on the page.
  // The page's role="search" (on the form or around it) is metadata the page controls, so it proves nothing alone: a search is a form with a search
  // field of its own (type=search, role=searchbox, or a text field named for a query) and NO card field. Card evidence always wins.
  const RE_SEARCH_FIELD = /(?:^|[^a-z])(?:q|s|query|search\w*|terms?|keywords?|zoek\w*|recherche\w*|cherch\w*|such\w*|find|look[\s_-]?up)(?![a-z])/i;
  function searchField(e) {
    if (!e || !e.getAttribute || e.nodeType !== 1 || e.disabled === true) return false;
    if ((e.getAttribute('role') || '').toLowerCase() === 'searchbox') return true;
    if (e.tagName.toUpperCase() !== 'INPUT') return false;
    const ty = (e.getAttribute('type') || 'text').toLowerCase();
    if (ty === 'search') return true;
    return (ty === 'text' || ty === '') && RE_SEARCH_FIELD.test([e.getAttribute('name'), e.id, e.getAttribute('aria-label'), e.getAttribute('placeholder')].filter(Boolean).join(' '));
  }
  function isSearchForm(form) {
    if (formAsksCard(form)) return false;
    const list = formParts(form, 500);
    for (let i = 0; i < list.length; i++) if (searchField(list[i])) return true;
    return false;
  }
  function parentOf(n) { return n.parentElement || (n.parentNode && n.parentNode.host) || null; }
  // Is node inside rootEl, counting open shadow trees as part of their host? `rootEl.contains` stops at a shadow boundary, so a control
  // inside a web component reads as "not on the page". Every question of the kind "is this inside the page I am reading" goes through here
  // (scanning, highlighting, classifying a press, validating a held step), so the snapshot and what is done with it agree.
  function containsComposed(rootEl, node) {
    if (!rootEl || !node) return false;
    try {
      if (rootEl.contains(node)) return true;
      for (let r = node.getRootNode && node.getRootNode(), k = 0; r && r.host && k < 100; r = r.host.getRootNode(), k++) {
        if (r.host === rootEl || rootEl.contains(r.host)) return true;
      }
    } catch (e) { /* a node that cannot be asked is not inside */ }
    return false;
  }
  function drawnNothing(p, self, win) {
    let v = DISP && DISP.hide ? DISP.hide.get(p) : undefined;
    if (v === undefined) {
      let cs = null;
      try { cs = win.getComputedStyle(p); } catch (e) { cs = null; }
      v = cs ? { vis: cs.visibility === 'hidden' || cs.visibility === 'collapse', fade: parseFloat(cs.opacity) === 0 || cs.contentVisibility === 'hidden' } : { vis: false, fade: false };
      if (DISP && DISP.hide) DISP.hide.set(p, v);
    }
    return v.fade || (self && v.vis);
  }


  // ---------------------------------------------------------------------------------------------
  // regions the person cannot see: the text stays in `text`, but snapshot.hidden lists it so a quote is never taken from it
  // ---------------------------------------------------------------------------------------------
  // A tab panel of another tab, a hidden or display:none block, a collapsed <details> body, an aria-hidden panel that takes no room.
  // Element rows carry `layer` for this; plain text has no row, so the region's own text is listed (outermost regions only, in page order).
  const MAX_HIDDEN = 120, MAX_HIDDEN_CHARS = 4000, MAX_HIDDEN_TOTAL = 60000;
  function unseenNode(el, win, laidOut) {
    if (el.hasAttribute('hidden')) return true;
    let r = null;
    try { r = el.getBoundingClientRect(); } catch (e) { r = null; }
    if (zeroRect(r) && win.getComputedStyle(el).display === 'none') return true;
    if (!zeroRect(r) && laidOut && drawnNothing(el, true, win)) return true;   // takes room but draws nothing: opacity 0, visibility hidden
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
  // Returns the regions, and `cut: true` when a limit ended the walk early: some hidden text is then not listed, so the snapshot
  // says so (sensor.hiddenCut) and a reader must not treat "not listed as hidden" as "seen".
  function hiddenRegions(rootEl, win, laidOut) {
    const out = [];
    let seen = 0, chars = 0, cut = false;
    const take = function (node) {
      const t = textOf(node);
      if (t.length < 8) return;
      if (out.length >= MAX_HIDDEN || chars >= MAX_HIDDEN_TOTAL) { cut = true; return; }
      out.push(t.length > MAX_HIDDEN_CHARS ? t.slice(0, MAX_HIDDEN_CHARS).trim() : t); chars += t.length;
    };
    const stack = [];
    const kids = function (node) { for (let k = node.lastElementChild; k; k = k.previousElementSibling) stack.push(k); };
    kids(rootEl);
    while (stack.length) {
      const c = stack.pop();
      if (++seen > MAX_SCAN) { cut = true; break; }
      const tag = c.tagName.toUpperCase();
      if (SKIP.has(tag) || skipped(c)) continue;
      if (c !== rootEl && unseenNode(c, win, laidOut)) { take(c); continue; }
      if (tag === 'DETAILS' && !c.open) {
        for (let k = c.firstElementChild; k; k = k.nextElementSibling) { if (k.tagName.toUpperCase() === 'SUMMARY') kids(k); else if (!skipped(k)) take(k); }
        continue;
      }
      kids(c.shadowRoot || c);
    }
    out.cut = cut;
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
  const RE_PAY_BTN = /(?:^|[^a-z])(?:pay|buy|purchase|order|checkout|check out|subscribe|donate|confirm|log ?in|sign ?in|betaal|betalen|bestel|bestellen|koop|kopen|afrekenen|bevestig|abonneer|inloggen|aanmelden|payer|acheter|achat|commander|valider|confirmer|s.abonner|connexion|se connecter|bezahlen|kaufen|(?:jetzt|nun|sofort|direkt)[^.!?\n]{0,40}?zahlen(?![a-z])(?!\s+(?:und|&)\s+(?:fakten|daten|statistik))|zahlungspflichtig|abonnieren|bestätigen|anmelden|einloggen)/i;
  const NOT_TEXT_INPUT = new Set(['hidden', 'checkbox', 'radio', 'submit', 'button', 'reset', 'image', 'range', 'color', 'file']);
  // A region named an example by words the page wrote itself (a heading, a caption, an aria-label) is only believed when nothing in it
  // can be used: no enabled control the person could press or fill (decorative mock-ups, aria-hidden or inert, do not count).
  const LIVE_SEL = 'button,input:not([type="hidden"]),select,textarea,[role="button"],[role="checkbox"],[role="switch"],[role="radio"]';
  function liveControlIn(n) {
    let found;
    try { found = n.querySelectorAll ? n.querySelectorAll(LIVE_SEL) : []; } catch (e) { return false; }
    const test = function (e) {
      if (e.disabled || isOverlay(e)) return false;
      return !blockedComposed(e, EX_ROOT);
    };
    if (n.nodeType === 1 && n.matches && n.matches(LIVE_SEL) && test(n)) return true;
    for (let i = 0; i < found.length && i < 100; i++) if (test(found[i])) return true;
    return false;
  }
  let EX_ROOT = null;   // the root exampleMap() is reading: what sits above it does not decide whether a control in it is usable
  let ASK_BUDGET = 0;   // elements one exampleMap() may still look into (bounded work on a page full of "example" headings)
  function asksDom(n) {
    const list = [n];
    const found = n.querySelectorAll ? n.querySelectorAll('input,textarea,select,button,[role="button"],a') : [];
    ASK_BUDGET -= 1 + Math.min(found.length, 300);
    if (ASK_BUDGET < 0) return true;   // out of budget: treated as asking, so nothing is hidden from the analysis on a doubt
    for (let i = 0; i < found.length && i < 300; i++) list.push(found[i]);
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.nodeType !== 1 || isOverlay(e) || e.disabled || inertComposed(e, EX_ROOT)) continue;   // a disabled or inert control asks nothing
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
  const MAX_EX_UNITS = 300, MAX_EX_SIBLINGS = 150;
  /** exampleMap(rootEl) -> { map: Map(node -> unit), units: [unit] }  (units that ask nothing; unit = { id, nodes }) */
  function exampleMap(rootEl) {
    const out = { map: new Map(), units: [] };
    // data-veto-example (either value) is the page's own say-so: honoured only where page marks are (the showcase), never on a real site
    const EX_SEL = PAGE_MARKS ? EX_SEL_MARKED : EX_GENERIC;
    let list;
    try { list = rootEl.querySelectorAll(PAGE_MARKS ? EX_LABELLED_MARKED : EX_LABELLED_GENERIC); } catch (e) { return out; }
    const units = [];
    const take = new Set();
    const headed = new Set();   // siblings already part of an example heading's unit: a repeated heading adds nothing twice
    ASK_BUDGET = 20000;
    EX_ROOT = rootEl;
    for (let i = 0; i < list.length && i < 4000 && units.length < MAX_EX_UNITS; i++) {
      const el = list[i];
      if (isOverlay(el) || inMarked(el, rootEl)) continue;
      const tag = el.tagName.toUpperCase();
      if (tag === 'INPUT' || tag === 'BUTTON' || tag === 'A' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'LABEL' || tag === 'SVG') continue;
      if (PAGE_MARKS) {
        const exAttr = el.getAttribute('data-veto-example');
        if (exAttr !== null && exAttr.toLowerCase() === 'false') continue;
      }
      const hm = RANK.exec(tag);
      if (hm) {
        const lt = textOf(el);
        if (lt.length <= 90 && RE_EX_LABEL.test(lt) && !headed.has(el)) {
          const nodes = [el], rank = Number(hm[1]);
          headed.add(el);
          let sibs = 0;
          for (let sib = el.nextElementSibling; sib && sibs < MAX_EX_SIBLINGS; sib = sib.nextElementSibling, sibs++) {
            const sm = RANK.exec(sib.tagName.toUpperCase());
            if (sm && Number(sm[1]) <= rank) break;
            if (headed.has(sib)) continue;   // an inner example heading (or an earlier unit) already holds it
            if (!isOverlay(sib)) { nodes.push(sib); headed.add(sib); }
          }
          units.push({ id: 0, nodes: nodes, said: true });
        }
        if (!el.matches(EX_SEL)) continue;
      }
      if (tag === 'FIGCAPTION' || tag === 'CAPTION') {
        const lt = textOf(el);
        if (el.parentElement && lt.length <= 120 && RE_EX_LABEL.test(lt) && !take.has(el.parentElement)) { take.add(el.parentElement); units.push({ id: 0, nodes: [el.parentElement], said: true }); }
        continue;
      }
      let yes = el.matches(EX_SEL), said = false;
      if (!yes) {
        const lab = clean(el.getAttribute('aria-label')) || labelledBy(el);
        yes = lab.length > 0 && lab.length <= 90 && RE_EX_LABEL.test(lab);
        said = yes;
      }
      if (!yes && el.getAttribute('aria-hidden') === 'true') {
        const cls = typeof el.className === 'string' ? el.className : '';
        yes = RE_EX_CLASS.test(cls) && textOf(el).length >= 12;   // a decorative mock-up named like one; not any hidden wrapper
        said = yes;
      }
      if (yes && !take.has(el)) { take.add(el); units.push({ id: 0, nodes: [el], said: said }); }
    }
    let n = 0;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.said && u.nodes.some(liveControlIn)) continue;   // the page's own say-so is not enough for a region with live controls in it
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
    for (let p = el, k = 0; p && k < 80; p = parentOf(p), k++) {
      const u = ex.map.get(p);
      if (u) found = u;
      if (p === rootEl) break;
    }
    return found;
  }
  function exampleOuter(node, rootEl, ex) {
    for (let p = parentOf(node), k = 0; p && k < 80; p = parentOf(p), k++) { if (ex.map.has(p)) return false; if (p === rootEl) break; }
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
  // Every element under rootEl in reading order, as the person meets them: open shadow trees are entered (a host's shadow content
  // replaces its light children; slotted nodes are met at their <slot>), regions that are not the page's own (Veto's hosts, other
  // people's chat) are left out whole, and there is no recursion (a page can nest thousands deep). At most `limit` elements.
  const shadowMaps = new WeakMap();   // rootEl -> the open shadow roots its last scan met (mount() listens for submits on them)
  function composedElements(rootEl, limit) {
    const out = [], stack = [], shadows = [];
    const kids = function (node) { for (let k = node.lastElementChild; k; k = k.previousElementSibling) stack.push(k); };
    if (rootEl.shadowRoot) shadows.push(rootEl.shadowRoot);
    kids(rootEl.shadowRoot || rootEl);
    let cut = false;
    while (stack.length) {
      const el = stack.pop();
      const tag = el.tagName.toUpperCase();
      const skip = SKIP.has(tag);
      if (!skip && skipped(el)) continue;
      if (!skip) {
        if (out.length >= limit) { cut = true; break; }
        out.push(el);
      }
      if (tag === 'SLOT' && el.assignedElements) {
        const a = el.assignedElements({ flatten: true });
        if (a.length) { for (let k = a.length - 1; k >= 0; k--) stack.push(a[k]); continue; }
      }
      if (el.shadowRoot) shadows.push(el.shadowRoot);
      kids(el.shadowRoot || el);
    }
    return { list: out, cut: cut, shadows: shadows };
  }
  const MAX_COLLECT = 60000, MAX_PRIO_FIELDS = 80, MAX_PRIO_COMMIT = 80;

  function scan(rootEl) {
    const walked = composedElements(rootEl, MAX_COLLECT);
    const all = walked.list;
    const maxScan = LIGHT ? 2000 : MAX_SCAN, maxEl = LIGHT ? 150 : MAX_ELEMENTS;
    const n = Math.min(all.length, maxScan);
    const list = [], ids = new Set(), map = new Map();
    let auto = 0, misses = 0;
    const counters = {};
    let i = 0;
    for (; i < n && list.length < maxEl; i++) {
      const el = all[i];
      const tag = el.tagName.toUpperCase();
      let role = controlRole(el, tag);
      const explicit = markAttr(el, 'data-veto-id');
      if (role === 'option') {
        const sel = el.closest('select');
        if (sel && sel.options && sel.options.length > 12) continue;
      }
      if (!role && explicit) role = guessRole(el);
      if (!role && auto < MAX_AUTO) {
        const dt = directText(el);
        if (/\d/.test(dt) && !inEditable(el)) {   // what a person types into an editable region is not read
          const inside = el.parentElement && el.parentElement.closest(PAGE_MARKS ? INSIDE_SEL_MARKED : INSIDE_SEL);
          const insideRoot = inside && (inside === rootEl || containsComposed(rootEl, inside));
          if (!insideRoot) {
            const tx = PRICE_HINT.test(dt) ? textOf(el) : '';
            if (tx && tx.length <= 120 && parsePrice(tx)) { role = 'price'; auto++; }
            else if (CLOCK_RE.test(dt)) {
              // a timetable or a chat is full of times that are no timer: MAX_AUTO counts hits only, so the misses have their own limit
              if (hasTimerCue(el, misses < MAX_CLOCK_MISSES)) { role = 'timer'; auto++; } else misses++;
            }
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
      list.push({ el: el, tag: tag, role: role, id: id, ord: i });
    }
    // The cap ended the first pass early (or the page is longer than it reads). What is left is not simply dropped: the controls that
    // decide what you agree to or pay are taken from the whole rest of the page, in this order of importance:
    //   1. boxes, switches and choices (pre-ticked add-ons, opt-outs: they often sit in a footer form),
    //   2. secret and payment fields (password, card, one-time code) and the buttons worded as paying or subscribing,
    //   3. the last buttons and links of the page (a cookie banner is appended at the very end).
    // Whatever still does not fit is counted (`omitted`), so a report can say that it is incomplete.
    let capped = false, omitted = 0;
    if (n < all.length || list.length >= maxEl) {
      capped = true;
      const have = new Set(list.map(function (it) { return it.el; }));
      let added = 0, forms = 0, fields = 0, commits = 0;
      const addExtra = function (k, el, tag, role) {
        let id = markAttr(el, 'data-veto-id') || (el.id && !ids.has(el.id) ? el.id : '');
        if (!id || ids.has(id)) { counters[role] = (counters[role] || 0) + 1; id = role + '-' + counters[role]; while (ids.has(id)) { counters[role]++; id = role + '-' + counters[role]; } }
        ids.add(id); map.set(id, el); have.add(el); added++;
        list.push({ el: el, tag: tag, role: role, id: id, ord: k });
      };
      for (let k = i; k < all.length && (forms < MAX_FORM || fields < MAX_PRIO_FIELDS || commits < MAX_PRIO_COMMIT); k++) {
        const el = all[k];
        if (have.has(el)) continue;
        const tag = el.tagName.toUpperCase();
        const role = controlRole(el, tag);
        if (!role || role === 'link' || role === 'text') continue;
        if (forms < MAX_FORM && el.matches(FORM_SEL)) { forms++; addExtra(k, el, tag, role); continue; }
        if (fields < MAX_PRIO_FIELDS && tag === 'INPUT' && role === 'input') {
          const ty = (el.getAttribute('type') || 'text').toLowerCase();
          const hint = [el.getAttribute('name'), el.id, el.getAttribute('placeholder'), el.getAttribute('aria-label'), el.getAttribute('autocomplete')].filter(Boolean).join(' ');
          if (ty === 'password' || /^(?:cc-|one-time-code)/i.test(el.getAttribute('autocomplete') || '') || RE_ASK_FIELD.test(hint)) { fields++; addExtra(k, el, tag, role); continue; }
        }
        if (commits < MAX_PRIO_COMMIT && role === 'button') {
          const label = (tag === 'INPUT' ? clean(el.value || el.getAttribute('aria-label') || '') : (textOf(el) || clean(el.getAttribute('aria-label') || '')));
          if (label.length <= 40 && RE_TXN_WORD.test(label)) { commits++; addExtra(k, el, tag, role); continue; }
        }
      }
      const taken = { button: 0, link: 0 };
      for (let k = all.length - 1; k >= i && (taken.button < MAX_TAIL_BUTTONS || taken.link < MAX_TAIL_LINKS); k--) {
        const el = all[k];
        if (have.has(el)) continue;
        const tag = el.tagName.toUpperCase();
        const role = controlRole(el, tag);
        if (role !== 'button' && role !== 'link') continue;
        if (taken[role] >= (role === 'button' ? MAX_TAIL_BUTTONS : MAX_TAIL_LINKS)) continue;
        taken[role]++;
        addExtra(k, el, tag, role);
      }
      // keep document order: the engine reads controls in the order a person meets them
      if (added) list.sort(function (a, b) { return a.ord - b.ord; });
      // what is left unread: controls past the cap that no pass took
      for (let k = i; k < all.length && k < i + 20000; k++) {
        const el = all[k];
        if (have.has(el)) continue;
        const r = controlRole(el, el.tagName.toUpperCase());
        if (r && r !== 'option' && r !== 'text') omitted++;
      }
    }
    return { list: list, map: map, shadows: walked.shadows, scanned: n, total: all.length, walkCut: walked.cut, capped: capped, omitted: omitted };
  }

  const idMaps = new WeakMap(); // rootEl -> Map(id -> element), from the last snapshot or scan
  /** elementOf(rootEl, id): the live element behind a snapshot row's id (from the last snapshot of rootEl), or null once it left the page. */
  function elementOf(rootEl, id) { const m = rootEl && idMaps.get(rootEl); const el = m ? m.get(String(id)) : null; return el && el.isConnected ? el : null; }

  function detectLang(rootEl, opts) {
    const ok = function (l) { l = String(l || '').slice(0, 2).toLowerCase(); return (l === 'en' || l === 'nl' || l === 'fr' || l === 'de') ? l : undefined; };
    if (opts && opts.lang) return ok(opts.lang);
    const doc = rootEl.ownerDocument;
    // The document's own language wins: a banner or a widget in another language (lang on the first child) is not the page's language.
    if (rootEl === doc.body || rootEl === doc.documentElement) return ok(doc.documentElement.getAttribute('lang')) || ok(doc.body && doc.body.getAttribute('lang'));
    const own = rootEl.getAttribute('lang') || (rootEl.firstElementChild && rootEl.firstElementChild.getAttribute('lang'));
    if (own) return ok(own);
    const inner = rootEl.querySelector('[lang]');
    return inner ? ok(inner.getAttribute('lang')) : undefined;
  }

  // The declared language is corroborated by the words: common function words of the four languages, counted in the first part of the
  // text. A page that says lang="en" and is written in Dutch (or says nothing) gets the language of its words, but only on a clear margin.
  const STOP = {
    en: /\b(?:the|and|you|your|with|this|that|are|will|from|have|our)\b/g,
    nl: /\b(?:het|een|van|je|jouw|voor|niet|wij|bent|ook|naar|deze|wordt|uw|onze|zijn)\b/g,
    fr: /\b(?:les|des|une|vous|votre|pour|avec|dans|nous|pas|est|sur|sont|notre|ces)\b/g,
    de: /\b(?:der|und|ist|nicht|sie|mit|für|ein|eine|wir|auf|das|ihr|ihre|werden|sich)\b/g
  };
  function corroborateLang(declared, text) {
    const s = String(text || '').slice(0, 8000).toLowerCase();
    if (s.length < 80) return declared;
    const score = {};
    let best = '', second = 0;
    for (const l in STOP) {
      const m = s.match(STOP[l]);
      score[l] = m ? m.length : 0;
    }
    for (const l in score) if (!best || score[l] > score[best]) best = l;
    for (const l in score) if (l !== best && score[l] > second) second = score[l];
    if (score[best] < 8 || best === declared) return declared;
    if (!declared) return score[best] >= second * 2 ? best : declared;
    return score[declared] * 3 < score[best] && score[best] >= second * 2 ? best : declared;
  }

  /* The title of the section a control sits in: the nearest heading above it (h1-h6, role=heading, legend), or a
     title-only block (a few words, no control) just before its list, as dashboards often draw "Settings" in a div. */
  const H_SEL = 'h1,h2,h3,h4,h5,h6,[role="heading"],legend';
  const H_CTRL = 'input,button,select,textarea,a,[role="switch"],[role="checkbox"],[role="button"],[role="link"]';
  function headingOf(el, rootEl) {
    // the same privacy-aware reader as the main text: an editable or typed heading is the person's, never metadata
    const clean = function (n) { return shortText(n, 80) || ''; };
    // a list that stands before many controls is searched once, not once per control
    const lastHeading = function (x) { const hs = x.querySelectorAll(H_SEL); return hs.length ? hs[hs.length - 1] : null; };
    const hasControl = function (x) { return !!x.querySelector(H_CTRL); };
    let node = el;
    for (let depth = 0; node && node !== rootEl && depth < 10; depth++) {
      let sib = node.previousElementSibling, n = 0;
      while (sib && n++ < 15) {
        if (sib.matches(H_SEL)) return clean(sib);
        const h = memo('heading', sib, lastHeading);
        if (h) return clean(h);
        if (depth > 0 && !memo('hasControl', sib, hasControl) && !sib.matches(H_CTRL)) {
          const t = clean(sib);
          if (t && t.length <= 40 && t.split(' ').length <= 4) return t;
        }
        sib = sib.previousElementSibling;
      }
      node = parentOf(node);
    }
    return '';
  }

  /* The part of the page a button belongs to (see partOf in veto-html.js): its form, or the nearest dialog or block with a field in it, as text.
     Nothing is named when it holds a card field, a frame or a control the page marks as paying, or when it is too big to be read in full.
     Read with the privacy-aware reader: what a person typed is never in it. */
  const PART_FIELD = 'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]),textarea,select,' +
    '[role=switch],[role=checkbox],[role=radio],[role=textbox],[role=combobox],[contenteditable]:not([contenteditable=false])';
  const PART_MAX = 1200;
  function partOf(el, rootEl) {
    let p = el.form || (el.closest && el.closest('form')) || null;
    if (!p) {
      for (let n = parentOf(el), up = 0; n && up < 40 && !/^(?:HTML|BODY|MAIN)$/i.test(n.tagName); n = parentOf(n), up++) {
        if (n.matches('form,dialog,[role=dialog],[role=alertdialog]') || n.querySelector(PART_FIELD)) { p = n; break; }
        if (n === rootEl) break;
      }
    }
    if (!p || (p.textContent || '').length > 2 * PART_MAX) return '';
    if (p.querySelector('iframe') || (PAGE_MARKS && p.querySelector('[data-veto-group="pay"],[data-veto-group="plan"],[data-veto-group="cta"]'))) return '';
    const fields = Array.prototype.slice.call(p.querySelectorAll(PART_FIELD), 0, 40);
    if (fields.some(cardField)) return '';
    const words = fields.map(function (f) { return ['placeholder', 'aria-label', 'name', 'autocomplete'].map(function (a) { return f.getAttribute(a) || ''; }).join(' '); });
    const text = clean([textOf(p)].concat(words).join(' '));
    return text.length <= PART_MAX ? text : '';
  }

  /** snapshot(rootEl, { url, title, lang }) -> Snapshot. Reads the live DOM; does not change it. */
  function snapshot(rootEl, opts) {
    return withEditMemo(function () { return snapshotRead(rootEl, opts); });
  }
  function snapshotRead(rootEl, opts) {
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
      out.pageLang = String(opts.lang || rootEl.getAttribute('lang') || doc.documentElement.getAttribute('lang') || '');
      DISP = { win: win, cache: new WeakMap(), hide: new WeakMap() };
      UGC = new WeakMap();
      textCut = false;
      LIGHT = !!(opts && opts.light);
      const res = fill(out, rootEl, doc, win, t0, opts);
      if (!(opts && opts.lang)) res.lang = corroborateLang(res.lang, res.text);
      return res;
    } finally { DISP = null; LIGHT = false; PAGE_MARKS = prevMarks; }
  }
  function fill(out, rootEl, doc, win, t0, opts) {
    let hiddenCut = false;
    const ex = exampleMap(rootEl);
    EXSKIP = ex.map.size ? ex.map : null;
    let read = '';
    try { read = textOf(rootEl, { mark: true }); } finally { EXSKIP = null; }
    const util = coreUtil();
    const lifted = util && util.liftStruck ? util.liftStruck(read) : { text: read, struck: [] };
    out.text = lifted.text;
    if (lifted.struck.length) out.struck = lifted.struck;
    const krone = util && util.kroneFor ? util.kroneFor(out.pageLang) : 'XKR';
    delete out.pageLang;
    if (krone !== 'XKR') out.krone = krone;
    const headings = [];
    const heads = rootEl.querySelectorAll('h1,h2');
    for (let i = 0; i < heads.length && i < 24 && headings.length < 8; i++) {
      const h = heads[i];
      if (isOverlay(h) || inMarked(h, rootEl) || (ex.map.size && ex.map.has(h)) || layerOf(h, rootEl, win, zeroRect(h.getBoundingClientRect())) > 1) continue;
      const t = textOf(h);
      if (t && t.length <= 120 && out.text.indexOf(t) >= 0) headings.push(t);
    }
    if (headings.length) out.headings = headings;

    const sc = scan(rootEl);
    idMaps.set(rootEl, sc.map);
    shadowMaps.set(rootEl, sc.shadows);
    const bgCache = new Map();
    const facetCache = new Map();
    const rows = [];
    let laidOut = false;
    // Only the guard reads `part`, so a page that runs the sensor without it (the extension) does not pay for it.
    const parts = opts.parts !== undefined ? !!opts.parts : !!(root.Veto && root.Veto.guard);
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
      // a genuine form field: the browser submits it, or leaves it out when it is disabled (a custom box with an ARIA role is neither)
      if (it.tag === 'SELECT' || (it.tag === 'INPUT' && /^(?:checkbox|radio)$/i.test(el.getAttribute('type') || ''))) row.native = true;
      if (it.role === 'input' && it.tag === 'INPUT') {
        const ty = (el.getAttribute('type') || '').toLowerCase(), ac = (el.getAttribute('autocomplete') || '').toLowerCase();
        if (ty === 'password') row.secret = 'password';
        else if (/^cc-(?:number|csc|exp)/.test(ac) || cardField(el)) row.secret = 'card';
        else if (ac === 'one-time-code') row.secret = 'code';
      }
      if (ch !== undefined && (it.role === 'checkbox' || it.role === 'switch')) {
        row.preset = presetOf(el, it.tag, ch);
        if (facetOf(el, facetCache)) row.facet = true;
      }
      // availability, as the static reader (veto-html.js) reads it: switched off (native :disabled, or aria-disabled on a non-form control), or inert
      if (CONTROL_ROLES.has(it.role)) {
        try {
          if (el.matches(':disabled') || (el.getAttribute('aria-disabled') === 'true' && !/^(?:BUTTON|INPUT|SELECT|TEXTAREA|OPTION)$/.test(it.tag))) row.disabled = true;
          if (inertComposed(el, rootEl)) row.inert = true;
          if (hiddenForGood(el, win)) row.hidden = true;
        } catch (e) { /* an element that cannot be asked is read as available */ }
      }
      row.prominence = 0;
      row.layer = layer;
      const g = markClosest(el, 'data-veto-group');
      if (g && (g === rootEl || containsComposed(rootEl, g))) row.group = g.getAttribute('data-veto-group');
      else if (it.role === 'button' || it.role === 'link') { const ig = groupFromBox(el); if (ig) row.group = ig; }
      let pr = parsePrice(text);
      // the price it asks: without what is crossed out in it, and the lower of two that stand side by side
      if (pr) {
        // (empty when the whole element is crossed out: it then asks no price)
        const field = it.tag === 'INPUT' || it.tag === 'SELECT' || it.tag === 'TEXTAREA';
        const bare = field ? '' : textOf(el, { unstruck: true });
        const own = !field && bare !== textOf(el);
        if (own) row.struck = true;
        const util2 = coreUtil(), asked = util2 && util2.offerPrice ? util2.offerPrice(own ? bare : text) : null;
        if (asked) { const o = { amount: Math.round(asked.amount * 100) / 100, currency: asked.currency }; if (asked.ambiguous) o.ambiguous = true; if (asked.negative) o.negative = true; pr = o; }
        else if (own) pr = undefined;
        if (pr && pr.currency === 'XKR' && out.krone) pr.currency = out.krone;
      }
      if (pr) row.price = pr;
      if (parts && it.role === 'button' && text.length <= 40) { try { const part = partOf(el, rootEl); if (part) row.part = part; } catch (e) { /* no part: the guard judges the button as before */ } }
      if (CONTROL_ROLES.has(it.role) || pr) { const hd = headingOf(el, rootEl); if (hd) row.heading = hd; }
      const eu = exampleOf(el, rootEl, ex);
      if (eu) row.example = eu.id;
      rows.push({ row: row, raw: raw, el: el });
    }
    // prominence: 1 = the most visually dominant control
    // The reference is the largest control, but bounded: one unusually big element (a hero button, a banner link) must not squash
    // every other control towards 0. With five controls or more, the reference never exceeds 3 x the 75th-percentile
    // control (the big one still reads as 1, the rest keep their relative standing).
    let max = 0;
    const ctrl = [];
    for (const r of rows) if (CONTROL_ROLES.has(r.row.role) && r.raw > 0) { ctrl.push(r.raw); if (r.raw > max) max = r.raw; }
    if (!max) for (const r of rows) if (r.raw > max) max = r.raw;
    if (ctrl.length >= 5) {
      ctrl.sort(function (a, b) { return a - b; });
      const q75 = ctrl[Math.min(ctrl.length - 1, Math.floor(ctrl.length * 0.75))];
      if (q75 > 0) max = Math.min(max, q75 * 3);
    }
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
      hiddenCut = !!hid.cut;
    } catch (e) { hiddenCut = true; /* unreadable regions: nothing is marked, and the report says so */ } finally { EXSKIP = null; }
    // fine print
    const termEls = PAGE_MARKS ? Array.prototype.slice.call(rootEl.querySelectorAll('[data-veto-terms]')) : [];
    if (PAGE_MARKS && rootEl.hasAttribute('data-veto-terms')) termEls.unshift(rootEl);
    for (const te of termEls) {
      if (inMarked(te, rootEl) || exampleOf(te, rootEl, ex)) continue;
      const outer = te.parentElement && te.parentElement.closest('[data-veto-terms]');
      if (outer && te !== rootEl && (outer === rootEl || containsComposed(rootEl, outer))) continue;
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
    // Coverage: what the limits left out. `incomplete` is true when anything was cut, so a report built from this snapshot can say
    // that it is partial (text past the budget, controls past the cap, hidden text past the list, a page walk that stopped early).
    const cov = { light: LIGHT, total: sc.total, elements: out.elements.length, omitted: sc.omitted, capped: sc.capped, walkCut: sc.walkCut, textCut: textCut, hiddenCut: hiddenCut };
    out.sensor = { version: VERSION, ms: Math.round((now() - t0) * 100) / 100, scanned: sc.scanned, coverage: cov,
      incomplete: !!(sc.omitted > 0 || sc.walkCut || textCut || hiddenCut || cov.light) };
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
    childfocus: { id: 'findahelpline', name: 'Find a helpline for your country', contact: 'findahelpline.com', url: 'https://childhelplineinternational.org/helplines/116-111-eu/' },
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
    '.vt.sys{--font:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}',
    '.m-none .ink,.m-none .notes,.m-none .pins,.m-none .dock{display:none}',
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
    // the collapsed card can be put away altogether (the same x as on the small note)
    '.hd .x{flex:none;width:44px;min-height:44px;padding:0;background:transparent;border:0;display:none;place-items:center;color:var(--mute);cursor:pointer}',
    '.collapsed .hd .x{display:grid}',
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
    '.q,.pg{unicode-bidi:plaintext}',
    '.q{font-style:italic}',
    '.q::before{content:"\\201C"}.q::after{content:"\\201D"}',
    '.cvf{background:var(--find-bg);border-radius:4px;padding:8px 12px;margin:0 0 14px}',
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
    '.held q{font-style:italic;color:var(--ink);unicode-bidi:isolate}',
    '.note2{margin:0 0 12px;padding:8px 10px;border-radius:4px;background:var(--sub);font-size:15px}',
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
    '@media print{.vt{display:none!important}}',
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
  function originOnly(u) {
    try {
      const p = new URL(String(u || ''));
      return (p.protocol === 'http:' || p.protocol === 'https:') && p.hostname ? p.protocol + '//' + p.hostname : '';
    } catch (e) { return ''; }
  }
  function shortUrl(u) { return String(u).replace(/^https?:\/\//i, '').replace(/\/$/, ''); }

  // ---------------------------------------------------------------------------------------------
  // where Veto's own box can stand
  // ---------------------------------------------------------------------------------------------
  // A card or a note fixed in a corner must not cover what the person has to use: a fixed or sticky bar of the page (a buy bar, a
  // cookie bar, a chat button) or a button, link or field. The box's own area is sampled; only when Veto shows something, never per frame.
  const COVER_SEL = 'button,a[href],input:not([type="hidden"]),select,textarea,summary,[role="button"],[role="link"],[role="checkbox"],[role="radio"],[role="switch"]';
  // the page's topmost element at a point: Veto's own hosts are looked through, open shadow roots are entered
  function pageAt(doc, x, y) {
    const list = doc.elementsFromPoint(x, y);
    for (let i = 0; i < list.length; i++) {
      let el = list[i];
      if (OWN_HOSTS.has(el)) continue;
      for (let k = 0; el.shadowRoot && k < 20; k++) {
        const inner = el.shadowRoot.elementFromPoint(x, y);
        if (!inner || inner === el || inner.getRootNode() !== el.shadowRoot) break;
        el = inner;
      }
      return el;
    }
    return null;
  }
  // what at this element must stay usable: { rect, fixed } or null. A fixed or sticky box lower than half the window counts whole.
  function inTheWay(el, win, seen) {
    let v = seen.get(el);
    if (v !== undefined) return v;
    let control = null, pinned = null;
    for (let p = el, k = 0; p && p.nodeType === 1 && k < 60; p = parentOf(p), k++) {
      if (p === p.ownerDocument.body || p === p.ownerDocument.documentElement) break;
      if (!control && p.matches(COVER_SEL)) control = p;
      const pos = win.getComputedStyle(p).position;
      if (pos === 'fixed' || pos === 'sticky') pinned = p;
    }
    v = null;
    if (pinned) { const r = pinned.getBoundingClientRect(); if (r.height > 0 && r.height < (win.innerHeight || 800) * 0.5) v = { rect: r, fixed: true }; }
    if (!v && control) v = { rect: control.getBoundingClientRect(), fixed: false };
    seen.set(el, v);
    return v;
  }
  // the highest top and the lowest bottom of everything in the way under a rectangle, or null when it is free
  function blockedAt(win, x, y, w, h, barsOnly, seen) {
    const doc = win.document, vw = doc.documentElement.clientWidth || win.innerWidth, vh = win.innerHeight;
    const cols = Math.min(8, Math.max(3, Math.ceil(w / 60) + 1)), rows = Math.min(28, Math.max(2, Math.ceil(h / 22) + 1));
    let found = null;
    for (let i = 0; i < cols; i++) {
      const px = clamp(x + 3 + (w - 6) * i / (cols - 1), 0, vw - 1);
      for (let j = 0; j < rows; j++) {
        const py = clamp(y + 3 + (h - 6) * j / (rows - 1), 0, vh - 1);
        const el = pageAt(doc, px, py);
        const t = el && inTheWay(el, win, seen);
        if (!t || (barsOnly && !t.fixed)) continue;
        if (!found) found = { top: t.rect.top, bottom: t.rect.bottom };
        else { found.top = Math.min(found.top, t.rect.top); found.bottom = Math.max(found.bottom, t.rect.bottom); }
      }
    }
    return found;
  }
  // the lower edge of a fixed or sticky bar across the top of the window
  function topBar(win) {
    const t = pageAt(win.document, Math.round(win.innerWidth / 2), 2);
    const v = t && inTheWay(t, win, new Map());
    return v && v.fixed && v.rect.top <= 2 && v.rect.bottom < win.innerHeight / 3 ? Math.max(0, v.rect.bottom) : 0;
  }
  /** clearSpot(win, { width, height, corner: 'br'|'bl'|'tr'|'tl', side, base, current, barsOnly }) -> { v: 'b'|'t', h: 'r'|'l', off, home, fits }
      `off` is the distance from the bottom (v 'b') or the top (v 't'); side and base are the usual margins. The preferred corner at its
      usual place wins when it is free; else the current place while it stays free; else above what is in the way, then the other
      bottom corner, then the top ones. When nothing is free, only the page's fixed bars are still avoided. */
  function clearSpot(win, o) {
    const doc = win.document, vw = doc.documentElement.clientWidth || win.innerWidth, vh = win.innerHeight;
    const w = o.width, h = o.height, side = o.side == null ? 16 : o.side, base = o.base == null ? 16 : o.base;
    const pref = o.corner || 'br';
    const home = { v: pref.charAt(0) === 't' ? 't' : 'b', h: pref.charAt(1) === 'l' ? 'l' : 'r' };
    const seen = new Map();
    if (!doc.elementsFromPoint || !(w > 0 && h > 0)) return { v: home.v, h: home.h, off: base, home: true, fits: true };
    const minTop = Math.max(base, topBar(win) + (base ? 8 : 0));
    const leftOf = function (side_) { return side_ === 'l' ? side : vw - side - w; };
    const homeOff = home.v === 't' ? minTop : base;
    const blocked = function (p, off, barsOnly) { return blockedAt(win, leftOf(p.h), p.v === 't' ? off : vh - off - h, w, h, barsOnly, seen); };
    const onScreen = function (p, off) { return p.v === 't' ? off + h <= vh - 2 : vh - off - h >= Math.min(minTop, 8); };
    const spot = function (p, off, fits) { return { v: p.v, h: p.h, off: off, home: p.v === home.v && p.h === home.h && off === base, fits: fits }; };
    // from a corner's usual place, step over whatever is in the way
    const climb = function (p, barsOnly) {
      let off = p.v === 't' ? minTop : base;
      for (let n = 0; n < 5 && onScreen(p, off); n++) {
        const b = blocked(p, off, barsOnly);
        if (!b) return spot(p, off, true);
        off = Math.round(Math.max(off + 8, p.v === 't' ? b.bottom + 12 : vh - b.top + 12));
      }
      return null;
    };
    if (onScreen(home, homeOff) && !blocked(home, homeOff, !!o.barsOnly)) return spot(home, homeOff, true);
    const cur = o.current;
    if (cur && onScreen(cur, cur.off) && !blocked(cur, cur.off, !!o.barsOnly)) return spot(cur, cur.off, true);
    const other = home.h === 'r' ? 'l' : 'r';
    const corners = [home, { v: 'b', h: home.h }, { v: 'b', h: other }, { v: 't', h: home.h }, { v: 't', h: other }]
      .filter(function (p, i, all) { return all.findIndex(function (q) { return q.v === p.v && q.h === p.h; }) === i; });
    for (let pass = o.barsOnly ? 1 : 0; pass < 2; pass++) {
      for (let i = 0; i < corners.length; i++) { const s = climb(corners[i], pass === 1); if (s) return s; }
    }
    // no room at all (a tall box, a small window): as high as the bar under the home corner asks, and the caller may make it lower
    const low = blocked(home, homeOff, true);
    return spot(home, low && home.v === 'b' ? Math.round(vh - low.top + 12) : homeOff, false);
  }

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
      pauseOn: 'commit', passes: [], served: {}, bypass: false, probe: null, inertMap: new Map(), inertMo: null, lastBody: null, reattachAt: [], lostTold: false, nextRetry: 0, pocketMoney: null, url: '',
      speakingIn: '', toolMsg: { card: '', pause: '' }, askText: { card: '', pause: '' },
      corner: 'auto', // with float: 'auto' (the side with fewer marks, bottom) or 'br' | 'bl' | 'tr' | 'tl'
      dismiss: false, // { dismiss: true }: each finding gets "Not a trick here"; the host remembers it (onAction 'not-a-trick')
      closeLabel: '', // { closeLabel }: the collapsed floating card gets a close button with this name (onAction 'close')
      userSet: false, // the person opened or closed the card here: startCollapsed no longer decides
      spot: null, refit: '', fitAt: 0, fitTimer: 0, scrollTimer: 0,   // where the floating card stands (clearSpot)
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
    // French puts a non-breaking space before a colon: every "label: value" takes its colon from here
    function colon() { return st.lang === 'fr' ? '\u00a0: ' : ': '; }
    function money(a, c) { const i = I(); return i.money ? i.money(a, c || 'EUR', st.lang) : '€' + Number(a).toFixed(2); }
    function num(n) { const i = I(); return i.num ? i.num(n, st.lang) : String(n); }
    // Wording for the pause that the shared string table does not have (EN, NL, FR, DE). {name} slots only; page text never goes in here.
    const XS = {
      'card.youPayAbout': ['You pay about', 'Je betaalt ongeveer', 'Vous payez environ', 'Du zahlst etwa'],
      'card.approxNote': ['Veto did not check every mix of packs, so this is about the cheapest, not a promise.', 'Veto heeft niet elke combinatie van pakketten nagekeken, dus dit is ongeveer het goedkoopst, geen belofte.', 'Veto n’a pas vérifié toutes les combinaisons de packs : c’est à peu près le moins cher, pas une promesse.', 'Veto hat nicht jede Kombination von Paketen geprüft: Das ist ungefähr das Günstigste, kein Versprechen.'],
      'card.coveredBalance': ['Your balance already covers this: nothing to buy.', 'Je saldo dekt dit al: je hoeft niets te kopen.', 'Votre solde couvre déjà cela : rien à acheter.', 'Dein Guthaben deckt das bereits: Du musst nichts kaufen.'],
      'card.calcWhole': ['Type a whole number of {unit}.', 'Typ een geheel aantal {unit}.', 'Tapez un nombre entier de {unit}.', 'Gib eine ganze Zahl von {unit} ein.'],
      'pause.answerCostAbout': ['A way to get there: {plan} for about {v}. Veto did not check every mix, so a cheaper one may exist.', 'Een route: {plan} voor ongeveer {v}. Veto heeft niet elke combinatie nagekeken, dus een goedkopere kan bestaan.', 'Une option : {plan} pour environ {v}. Veto n’a pas vérifié toutes les combinaisons : il peut en exister une moins chère.', 'Ein Weg: {plan} für etwa {v}. Veto hat nicht jede Kombination geprüft, ein günstigerer kann existieren.'],
      'pause.notLock': ['This pause is a strong prompt, not a lock: a page can still act on its own.', 'Deze pauze is een sterk signaal, geen slot: een pagina kan nog altijd zelf iets doen.', 'Cette pause est un signal fort, pas un verrou' + ' ' + ': une page peut encore agir de son côté.', 'Diese Pause ist ein starker Hinweis, keine Sperre: Eine Seite kann trotzdem von selbst handeln.'],
      'pause.pressed': ['The page calls the button you pressed:', 'De pagina noemt de knop waarop je drukte:', 'La page appelle le bouton que vous avez pressé' + ' ' + ':', 'Die Seite nennt den Knopf, den du gedrückt hast:'],
      'pause.changed': ['The page changed (price, choices, address or what the button does). Look again before you continue.', 'De pagina veranderde (prijs, keuzes, adres of wat de knop doet). Kijk opnieuw voor je verdergaat.', 'La page a changé (prix, choix, adresse ou action du bouton). Regardez de nouveau avant de continuer.', 'Die Seite hat sich geändert (Preis, Auswahl, Adresse oder was der Knopf tut). Sieh noch einmal hin, bevor du weitermachst.'],
      'pause.busy': ['Another action was held back while this pause is open. Choose here first.', 'Een andere actie werd tegengehouden terwijl deze pauze openstaat. Kies eerst hier.', 'Une autre action a été retenue pendant cette pause. Choisissez d’abord ici.', 'Eine weitere Aktion wurde zurückgehalten, solange diese Pause offen ist. Entscheide zuerst hier.'],
      'pause.scriptHeld': ['A script on the page started this, not you. Veto will not repeat it. If you continue, press the button again yourself.', 'Een script op de pagina startte dit, niet jij. Veto herhaalt het niet. Ga je verder, druk dan zelf opnieuw op de knop.', 'Un script de la page a lancé ceci, pas vous. Veto ne le répétera pas. Si vous continuez, appuyez vous-même de nouveau sur le bouton.', 'Ein Skript der Seite hat das gestartet, nicht du. Veto wiederholt es nicht. Wenn du weitermachst, drücke den Knopf selbst noch einmal.'],
      'pause.replayFailed': ['Veto could not repeat your action exactly, so it did not send anything. Press the button again yourself. Veto still watches.', 'Veto kon je actie niet exact herhalen en stuurde dus niets door. Druk zelf opnieuw op de knop. Veto blijft meekijken.', 'Veto n’a pas pu répéter exactement votre action et n’a donc rien envoyé. Appuyez vous-même de nouveau sur le bouton. Veto reste attentif.', 'Veto konnte deine Aktion nicht genau wiederholen und hat deshalb nichts gesendet. Drücke den Knopf selbst noch einmal. Veto bleibt aufmerksam.'],
      'pause.pressAgain': ['Press the button again to go on. Veto will not pause for this same step again.', 'Druk opnieuw op de knop om verder te gaan. Veto pauzeert niet nog eens voor dezelfde stap.', 'Appuyez de nouveau sur le bouton pour continuer. Veto ne refera pas de pause pour cette même étape.', 'Drücke den Knopf noch einmal, um weiterzumachen. Veto pausiert für denselben Schritt nicht noch einmal.'],
      'commit.passed2': ['You chose to continue with this step. Veto asks again if the price, the choices, the address or the page change.', 'Je koos om met deze stap door te gaan. Veto vraagt het opnieuw als de prijs, de keuzes, het adres of de pagina verandert.', 'Vous avez choisi de continuer cette étape. Veto redemandera si le prix, les choix, l’adresse ou la page changent.', 'Du hast dich für diesen Schritt entschieden. Veto fragt erneut, wenn sich Preis, Auswahl, Adresse oder Seite ändern.'],
      'protect.lost': ['Veto lost its place on this page: the page keeps removing it. Veto cannot guard this page. Take care before you pay.', 'Veto verloor zijn plek op deze pagina: de pagina blijft het verwijderen. Veto kan deze pagina niet bewaken. Wees voorzichtig voor je betaalt.', 'Veto a perdu sa place sur cette page' + ' ' + ': la page le retire sans cesse. Veto ne peut pas surveiller cette page. Faites attention avant de payer.', 'Veto hat seinen Platz auf dieser Seite verloren: Die Seite entfernt es immer wieder. Veto kann diese Seite nicht bewachen. Sei vorsichtig, bevor du zahlst.']
    };
    function tx(k, v) {
      const e = XS[k];
      if (!e) return tr(k, v);
      let s = e[{ en: 0, nl: 1, fr: 2, de: 3 }[st.lang] || 0];
      if (v) Object.keys(v).forEach(function (n) { s = s.split('{' + n + '}').join(String(v[n])); });
      return s;
    }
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
      ['float', 'none'], ['max-width', 'none'], ['max-height', 'none'], ['mix-blend-mode', 'normal'], ['isolation', 'isolate'],
      ['direction', 'ltr'], ['writing-mode', 'horizontal-tb'], ['zoom', '1'], ['text-transform', 'none'], ['font-size', '16px']];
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

    // Where the host belongs: the document's CURRENT body (a page can swap its body for a new one), else the root element,
    // or, for a framed mount, the frame element itself.
    function expectedParent() {
      if (!docRoot) return rootEl;
      const b = doc.body;
      return b && b.nodeName === 'BODY' && b.isConnected ? b : doc.documentElement;
    }
    function attach() {
      if (docRoot) { expectedParent().appendChild(host); st.lastBody = doc.body || null; return; }
      if (st.prevPosition === null) {
        const pos = win.getComputedStyle(rootEl).position;
        if (pos === 'static') { st.prevPosition = rootEl.style.position || ''; rootEl.style.position = 'relative'; }
        else st.prevPosition = false;
      }
      rootEl.appendChild(host);
    }
    attach();
    // If the page takes the host out of the document, or moves it somewhere else (not under the expected parent), put it back.
    // At most MAX_REATTACH times inside a RETRY_MS window; after that the page keeps fighting, Veto stops for now, says so through
    // onAction ({ type: 'protection-lost' }) and tries once more after RETRY_MS (a render), so one bad moment is not for ever.
    const MAX_REATTACH = 5, RETRY_MS = 10000;
    let parentMo = null, bodyMo = null;
    function hostPlaced() { return host.isConnected && host.parentNode === expectedParent(); }
    function watchParent() {
      if (!win.MutationObserver) return;
      if (parentMo) parentMo.disconnect();
      if (!parentMo) parentMo = new win.MutationObserver(scoped(function () { ensureAttached(); }));
      const p = expectedParent();
      if (p) parentMo.observe(p, { childList: true });
      // a replaced <body> never shows up as a change of the old one: watch the root element's children as well
      if (docRoot && doc.documentElement) parentMo.observe(doc.documentElement, { childList: true });
    }
    function ensureAttached() {
      if (st.destroyed || !rootEl.isConnected && !docRoot) return;
      if (hostPlaced()) {
        if (st.gaveUp && st.lostTold) { st.gaveUp = false; st.lostTold = false; st.reattachAt = []; emit({ type: 'protection-restored' }); }
        return;
      }
      const t = Date.now();
      st.reattachAt = st.reattachAt.filter(function (x) { return t - x < RETRY_MS; });
      if (st.reattachAt.length >= MAX_REATTACH) {
        st.gaveUp = true;
        if (!st.lostTold) { st.lostTold = true; announce(tx('protect.lost')); emit({ type: 'protection-lost' }); }
        return;
      }
      st.reattachAt.push(t);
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
      // Only Veto's own site (page marks on) may steer the look from its own markup. On any other page the card follows the
      // person's browser preferences and Veto's settings alone: a page's theme attribute or class names must not restyle it.
      const own = st.pageMarks;
      const theme = own ? de.getAttribute('data-theme') : null;
      st.dark = theme === 'dark' || (theme !== 'light' && !!(mqDark && mqDark.matches));
      st.still = !!(opts.calm || (own && de.classList.contains('calm')) || (mqMotion && mqMotion.matches));
      st.big = !!(opts.bigText || (own && de.classList.contains('big-text')));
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
      if (!st.pageMarks) c.push('sys');   // a page's own @font-face (even one named like ours) never sets the card's type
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
      if (el && el.isConnected && containsComposed(rootEl, el)) return el;
      el = (PAGE_MARKS ? rootEl.querySelector('[data-veto-id="' + cssStr(id) + '"]') : null) || rootEl.querySelector('[id="' + cssStr(id) + '"]');
      return el || null;
    }
    function resolveAll(ids) {
      let els = ids.map(resolve);
      if (els.some(function (e) { return !e; }) && ids.length && !st.rescanned) {
        st.rescanned = true; // at most one rescan per render, even if an id is simply not on the page
        { const again = withEditMemo(function () { return scan(rootEl); }); idMaps.set(rootEl, again.map); shadowMaps.set(rootEl, again.shadows); hookShadows(); } // the page changed since the last snapshot
        els = ids.map(resolve);
      }
      return els;
    }
    function hasBox(el) { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }
    function deepTarget(el) {
      const R = rootEl.getBoundingClientRect();
      for (let p = parentOf(el), k = 0; p && p !== rootEl && k < 40 && containsComposed(rootEl, p); p = parentOf(p), k++) {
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
      for (let p = parentOf(el), k = 0; p && p !== rootEl && p !== doc.body && k < 40; p = parentOf(p), k++) {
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
        if (lab && containsComposed(rootEl, lab)) {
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
        minimumCost: R.minimumCost && typeof R.minimumCost === 'object' ? R.minimumCost : null,
        stacked: R.stacked && typeof R.stacked === 'object' ? R.stacked : null,
        saferAction: R.saferAction || (R.decision && R.decision.saferAction) || null
      };
    }
    // The smallest visible element whose own text holds the quote (first visible one in reading order).
    // Remembered only for one render() (cleared at its start): a miss is never kept, and a hit is used only while the element is still
    // in the page and still holds the words, so a page that changed its wording does not keep an outline on the old element.
    const quoteCache = new Map();
    function findByQuote(q) {
      q = clean(String(q || '')).toLowerCase();
      if (q.length < 4 || q.length > 200) return null;
      if (quoteCache.has(q)) {
        const c = quoteCache.get(q);
        if (c && c.isConnected && clean(c.textContent || '').toLowerCase().indexOf(q) >= 0) return c;
        quoteCache.delete(q);
      }
      let found = null, fallback = null;
      // the words of one tree: the page's own DOM, then each open shadow tree in it (a TreeWalker does not enter those)
      const walk = function (top) {
      const tw = doc.createTreeWalker(top, 4, null);
      for (let n = tw.nextNode(), k = 0; n && k < 20000; n = tw.nextNode(), k++) {
        const v = n.nodeValue;
        if (!v || v.length < 2) continue;
        let el = n.parentElement;
        if (!el) continue;
        // short quotes sit in one text node; longer ones may span a few inline children, so climb at most 3 levels
        for (let up = 0; up < 3 && el && el !== rootEl; up++) {
          const most = q.length * 4 + 40, raw = contentUpTo(el, most, cleanLength);
          const t = raw === null ? null : clean(raw).toLowerCase();
          if (t === null || t.length > most) break;
          if (t.indexOf(q) >= 0) {
            let skip = false;
            for (let p = el, d = 0; p && d < 60; p = parentOf(p), d++) { if (skipped(p)) { skip = true; break; } if (p === rootEl) break; }
            if (!skip) { if (hasBox(el)) found = el; else if (!fallback) fallback = el; }
            break;
          }
          el = el.parentElement;
        }
        if (found) break;
      }
      };
      walk(rootEl);
      if (!found) {
        let hosts = [];
        try { hosts = composedElements(rootEl, 20000).list.filter(function (e) { return e.shadowRoot; }); } catch (e) { hosts = []; }
        for (let hi = 0; hi < hosts.length && !found; hi++) walk(hosts[hi].shadowRoot);
      }
      const res = found || fallback;
      if (res) quoteCache.set(q, res);
      return res;
    }
    // A finding with no element to outline: say so, and show the words it was read from, so the card never highlights nothing in silence.
    function noPlaceQuote(f) {
      const ev = (f.evidence || []).filter(function (e) { return e && e.quote && e.source === 'page'; })[0];
      if (!ev) return '';
      const q = String(ev.quote).replace(/\s+/g, ' ').trim();
      // the page's words sit inside Veto's sentence: isolated (FSI ... PDI), so a right-to-left run cannot reorder what is around it
      return '\u2068' + (q.length > 140 ? q.slice(0, 137) + '...' : q) + '\u2069';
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
        p.setAttribute('aria-label', d.gap ? title + (d.extra ? colon() + d.extra : '') : tr('pin.label', { n: d.no, title: title }));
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
        const start = parentOf(el) || el;
        for (let e = start, k = 0; e && e.nodeType === 1 && k < 40; e = parentOf(e), k++) {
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
      for (let p = parentOf(host), k = 0; p && p !== doc.documentElement && k < 60; p = parentOf(p), k++) {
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
    function hasCard() { return st.mode !== 'markup' && st.mode !== 'none' && !(st.noSheet && st.sheet); }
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
      const showPins = st.mode !== 'card' && st.mode !== 'none';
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
      fitWhenDue();
    }

    // ------------------------------------------------------------------ the floating card keeps off the page's buttons
    // why: 'all' (look for a free corner), 'bars' (only keep off fixed bars and stay on screen)
    function refit(why) {
      if (!st.float || st.destroyed) return;
      if (why === 'all' || !st.refit) st.refit = why;
      schedule();
    }
    function fit(why) {
      st.fitAt = Date.now();
      st.refit = '';
      if (!st.float || st.destroyed || st.pause || !hasCard()) return;
      const card = dock.querySelector('.card'), body = dock.querySelector('.body');
      if (!card) return;
      if (body) body.style.maxHeight = '';
      const w = dock.offsetWidth, h = card.offsetHeight;
      if (!(w > 0 && h > 0)) return;
      // the bottom sheet of a narrow window spans its width and starts at the bottom, whatever corner was chosen
      const c = st.sheet ? 'br' : st.corner !== 'auto' ? st.corner : (st.dockLeft ? 'bl' : 'br');
      const side = st.sheet ? 0 : 16;
      const s = clearSpot(win, { width: w, height: h, corner: c, side: side, base: side, current: st.spot, barsOnly: why === 'bars' });
      st.spot = s;
      const d = dock.style;
      d.left = d.right = d.top = d.bottom = '';
      if (!s.home) {
        if (!st.sheet) { if (s.h === 'l') { d.left = side + 'px'; d.right = 'auto'; } else { d.right = side + 'px'; d.left = 'auto'; } }
        if (s.v === 't') { d.top = s.off + 'px'; d.bottom = 'auto'; } else { d.bottom = s.off + 'px'; d.top = 'auto'; }
      }
      // too tall to stand above the bar: the list scrolls inside a lower card
      if (!s.fits && body && s.v === 'b') {
        const room = (win.innerHeight || 800) - s.off - 8 - (h - body.offsetHeight);
        if (room >= 80 && room < body.offsetHeight) body.style.maxHeight = Math.round(room) + 'px';
      }
    }
    function fitWhenDue() {
      if (!st.float) return;
      if (st.refit) { fit(st.refit); return; }
      // the page changed (a bar slid in, a button appeared): look again, at most every 1.5 s
      if (Date.now() - st.fitAt >= 1500) fit('all');
      else if (!st.fitTimer) st.fitTimer = later(function () { st.fitTimer = 0; fit('all'); }, 1500);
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
      return passedHere() ? 'passed' : 'armed';
    }
    // A pass is for one step of one page state: the same address (path, query and hash), the same money on the page. Anything else
    // that changes (a price, a plan, another route) is armed again.
    function passedHere() {
      if (!st.passes.length) return false;
      const url = curUrl(), ms = moneySig(), safe = hasSafety();
      return st.passes.some(function (p) { return p.url === url && p.money === ms && (!safe || p.safety); });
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
      return mk('p', { class: 'lede armed' + (c === 'passed' ? ' done' : '') }, [c === 'passed' ? tx('commit.passed2') : armedText()]);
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
      const un = R.unread && !R.findings.length && !R.truthGaps.length && root.Veto && root.Veto.UNREAD && root.Veto.UNREAD[R.unread.why];
      if (un) return pk(un.title);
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
      if (c) out.push(c === 'passed' ? tx('commit.passed2') : armedText());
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
        bits.push(sentence(tr('card.count', { n: R.findings.length }) + colon() + titles.join('; ') + (R.findings.length > 3 ? '; …' : '')));
      }
      const pl = payLine(); if (pl) bits.push(pl);
      const q = criticalAsk(); if (q) bits.push(sentence(q));
      let msg = tr('askp.msg', { summary: bits.join(' ') });
      // A message that leaves the device carries only where the page is (scheme and host), never its path, query or fragment:
      // those can hold an order number, a session token or a name.
      const u = originOnly(st.url);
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
      return findPrices(textOf(el || rootEl));   // [{ amount, currency }]: an amount is compared only with the same currency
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
      if (!pagePrices().some(function (v) { return v.currency === cur && Math.abs(v.amount - rest) < 0.005; })) return null;
      if (pagePrices().some(function (v) { return v.currency === cur && Math.abs(v.amount - rest) < 0.005 && Math.abs(v.amount - p.amount) < 0.005; })) return null;
      return { total: p.amount, rest: rest, currency: cur };
    }
    function totLine(label, value, cls, sub) {
      return mk('p', { class: 'tot' + (cls ? ' ' + cls : '') }, [mk('span', null, [label, sub ? mk('span', { class: 'sub' }, [sub]) : null]), mk('b', null, [value])]);
    }
    function crossIcon() {
      const NS = 'http://www.w3.org/2000/svg', svg = doc.createElementNS(NS, 'svg');
      [['viewBox', '0 0 24 24'], ['width', '18'], ['height', '18'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.75'], ['stroke-linecap', 'round'], ['aria-hidden', 'true'], ['focusable', 'false']]
        .forEach(function (a) { svg.setAttribute(a[0], a[1]); });
      const path = doc.createElementNS(NS, 'path');
      path.setAttribute('d', 'M6.4 6.4l11.2 11.2M17.6 6.4L6.4 17.6');
      svg.appendChild(path);
      return svg;
    }
    function cardNode() {
      const R = st.report;
      const head = function (count) {
        const c = isCollapsed();
        return [mk('div', { class: 'handle', 'aria-hidden': 'true' }),
          mk('header', { class: 'hd' }, [
            mk('h2', null, [mk('span', { class: 'h-open' }, [tr('card.title')]), mk('span', { class: 'h-min' }, [count])]),
            mk('button', { type: 'button', class: 'tg', 'data-act': 'toggle', 'aria-expanded': String(!c), 'aria-controls': 'vt-body', 'aria-label': tr(c ? 'card.showLabel' : 'card.hideLabel') },
              [mk('span', { class: 'tgt' }, [tr(c ? 'card.show' : 'card.hide')])]),
            st.float && st.closeLabel ? mk('button', { type: 'button', class: 'x', 'data-act': 'close', 'aria-label': st.closeLabel }, [crossIcon()]) : null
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
          nf.length ? mk('p', { class: 'nf' }, [tr('card.notFound') + colon() + nf.map(function (k) { return I().has && I().has('field.' + k) ? tr('field.' + k).toLowerCase() : k; }).join(', ') + '.']) : null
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
          out.push(totLine(C.approx ? tx('card.youPayAbout') : tr('card.youPay'), money(C.spend.amount, C.spend.currency || cur), 'main'));
          if (C.covered) out.push(mk('p', { class: 'nf' }, [tx('card.coveredBalance')]));
          if (C.approx) out.push(mk('p', { class: 'nf' }, [tx('card.approxNote')]));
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
        // a typed amount belongs to this item on this page: another item with the same packs starts from its own amount
        const calcKey = canCalc ? JSON.stringify([GM.unit, GM.bundles, GM.balance || 0, item.name || '', item.elementId || '', item.units == null ? null : item.units, (doc.location && doc.location.href) || '']) : '';
        const typed = canCalc && st.calc && st.calc.key === calcKey ? st.calc.units : null;
        const show = function (units, fractional) {
          let C = null;
          if (fractional) { setKids(outEl, [mk('p', { class: 'nf' }, [tx('card.calcWhole', { unit: U })])]); return; }
          if (T && T.spend && item.units != null && units === item.units) C = T;
          else if (units > 0 && canCalc) C = Ut.trueCostFor(GM.bundles, units, GM.balance || 0, { currency: GM.currency });
          setKids(outEl, units > 0 ? linesFor(C, units) : null);
        };
        const kids = [mk('h3', null, [tr('card.trueCost')])];
        if (canCalc) {
          const inp = mk('input', { type: 'number', id: 'vt-calc', inputmode: 'numeric', min: '1', step: '1', 'data-act': 'calc',
            value: String(typed != null ? typed : (item.units != null ? item.units : '')) });
          inp.addEventListener('input', function () {
            // whole units only: 1.5 is not rounded into 2 (a different quantity), it is asked again
            const raw = Number(inp.value), n = Number.isInteger(raw) && raw > 0 ? raw : 0;
            st.calc = { key: calcKey, units: n > 0 ? n : null };
            show(n, inp.value !== '' && raw > 0 && !Number.isInteger(raw));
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
      // opened by the person: it stays where it is unless it would leave the window or cover a fixed bar
      refit(c ? 'all' : 'bars');
    }
    function renderSrList() {
      // without the card (marks only, or the host hides the sheet): keep a text equivalent of every mark for screen readers
      if (hasCard() || st.mode === 'none' || !st.report || !st.report.findings.length) { setKids(srList, null); return; }
      const cs = commitState();
      setKids(srList, [
        mk('h2', null, ['Veto' + colon() + tr('card.tricks')]),
        cs ? mk('p', null, [cs === 'passed' ? tx('commit.passed2') : armedText()]) : null,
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
        let s = T.approx ? tx('pause.answerCostAbout', { plan: plan, v: B(money(T.spend.amount, cur)) }) : tr('pause.answerCost', { plan: plan, v: B(money(T.spend.amount, cur)) });
        // the pack behind the button the reader pressed, if its price is on the button and matches one pack
        const item = T.item || {};
        const pr = P0 && P0.pending && P0.pending.label ? parsePrice(P0.pending.label) : null;
        let packs = pr && Array.isArray(T.bundles) ? T.bundles.filter(function (b) { return b && typeof b.price === 'number' && (b.currency || 'EUR') === pr.currency && Math.abs(b.price - pr.amount) < 0.005; }) : [];
        if (packs.length > 1 && P0.pending.el) {
          // the same price on two packs: the control the reader pressed is, or sits inside, one pack's element
          const ids = [];
          for (let q = P0.pending.el, k = 0; q && k < 6; q = parentOf(q), k++) { const v = markAttr(q, 'data-veto-id') || q.id; if (v) ids.push(String(v)); }
          packs = packs.filter(function (b) { return b.elementId != null && ids.indexOf(String(b.elementId)) >= 0; });
        }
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
        const mtot = (R.minimumCost && R.minimumCost.total) || C.minTotal || C.minimumTotal || (R.trueCost && R.trueCost.minTotal) || (C.minTerm.prepaid && C.minTerm.billed) || null;
        const mv = mtot && typeof mtot === 'object' ? (typeof mtot.amount === 'number' ? mtot : (mtot.value && typeof mtot.value.amount === 'number' ? mtot.value : null)) : null;
        const p = C.price && C.price.value;
        let total = mv ? { amount: mv.amount, currency: mv.currency || 'EUR' } : null;
        if (!total && !C.minTerm.prepaid && p && typeof p.amount === 'number' && p.period === 'month') total = { amount: Math.round(p.amount * months * 100) / 100, currency: p.currency || 'EUR' };
        if (total) return out(tr('pause.answerMin', { n: B(num(months)), v: B(money(total.amount, total.currency)) }));
      }
      const sa = R.saferAction;
      if (sa && sa.why) { const w = noMarks(sentence(pk(sa.why))); if (w) return out(w); }
      return null;
    }
    // The moment a pause is about: the tricks and where they sit, the promises that fail, and the price they are about. Two sign-ups
    // with different fine print or prices are not the same moment.
    function pauseKey(R) {
      const f = (R.findings || []).map(function (x) { return x.code + ':' + (x.elementIds || []).join(','); });
      const g = (R.truthGaps || []).map(function (x) { return 'gap:' + (x.kind || '') + ':' + (x.claim && x.claim.ref != null ? x.claim.ref : ''); });
      return f.concat(g).sort().join('|') + (f.length || g.length ? '|' : '') + 'm' + moneySig();
    }
    // ------------------------------------------------------------------ what a pause is bound to (the transaction fingerprint)
    // Not a secret and never stored: a short hash of the address (path, query and hash route), where the action goes, what the
    // control says in letters, the amounts on the control and in the report, and the options that are ticked or chosen. If any of
    // it changes between the press and "Continue", the person is asked again.
    function hash(str) {
      let a = 5381, b = 52711;
      for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); a = ((a * 33) ^ c) >>> 0; b = ((b * 31) + c) >>> 0; }
      return a.toString(36) + b.toString(36) + str.length.toString(36);
    }
    function curUrl() { try { return docRoot && win.location ? String(win.location.href) : String(st.url || ''); } catch (e) { return String(st.url || ''); } }
    function amountBits(o) { return o && typeof o.amount === 'number' ? o.amount.toFixed(2) + String(o.currency || '') + String(o.period || '') : ''; }
    function moneyBits() {
      const R = st.report, out = [];
      if (!R) return out;
      const C = R.commitment || {};
      if (C.price && C.price.value) out.push('p' + amountBits(C.price.value));
      if (C.minTerm && C.minTerm.value != null) out.push('t' + (typeof C.minTerm.value === 'object' ? JSON.stringify(C.minTerm.value) : C.minTerm.value) + String(C.minTerm.unit || ''));
      const T = R.trueCost;
      if (T && T.spend) out.push('s' + amountBits(T.spend));
      const M = R.minimumCost;
      if (M && M.total) out.push('m' + amountBits(M.total));
      return out;
    }
    function moneySig() { return hash(moneyBits().join('|')); }
    // form properties read from the prototype: a field named "action" or "submit" must not stand in for them
    function formGet(form, prop) {
      try {
        const d = win.HTMLFormElement && Object.getOwnPropertyDescriptor(win.HTMLFormElement.prototype, prop);
        return d && d.get ? String(d.get.call(form) || '') : '';
      } catch (e) { return ''; }
    }
    function targetBits(ctl, form, submitter) {
      const out = [ctl.tagName.toUpperCase()];
      try {
        if (form) {
          out.push((submitter && submitter.getAttribute && submitter.hasAttribute('formaction') ? String(submitter.formAction || '') : '') || formGet(form, 'action'));
          out.push(String((submitter && submitter.hasAttribute && submitter.hasAttribute('formmethod') ? submitter.formMethod : '') || formGet(form, 'method')).toLowerCase());
        } else if (ctl.tagName.toUpperCase() === 'A') out.push(String(ctl.href || ''));
      } catch (e) { /* ignore */ }
      return out;
    }
    // The options that decide what is bought, found the way payment detection finds a form's parts: through open shadow roots and
    // through controls that belong to the form from outside it (form="id"); a form-less scope is walked as the composed tree.
    // Only a validated number reaches the fingerprint: an input of type number or range, or a text field that NAMES a quantity (its name, id,
    // label or placeholder, camelCase and snake_case read alike: qty, orderQuantity, aantal, quantité, Menge, Anzahl) AND holds a plain number.
    // Never arbitrary text: what a person typed into a free field is not a choice, and must not become part of what is compared.
    const RE_QTY_WORD = /(?:^|[^a-z])(?:[a-z]{0,12}?)(?:qty|quantity|quantit[eé]|aantal|hoeveelheid|menge|anzahl|stuks|nombre)(?![a-z])/i;
    const RE_PLAIN_NUMBER = /^\s*\d{1,6}(?:[.,]\d{1,3})?\s*$/;
    function words(s) { return String(s == null ? '' : s).replace(/([a-z\u00e0-\u00ff])([A-Z])/g, '$1 $2').slice(0, 80); }
    function labelWords(e) {
      const out = [];
      try {
        const ls = e.labels;
        for (let i = 0; ls && i < ls.length && i < 3; i++) out.push(textOf(ls[i]).slice(0, 60));
      } catch (er) { /* ignore */ }
      try {
        const by = String(e.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
        for (let i = 0; i < by.length && i < 3; i++) { const n = resolveId(e, by[i]); if (n) out.push(textOf(n).slice(0, 60)); }
      } catch (er) { /* ignore */ }
      return out;
    }
    function resolveId(e, id) { const r = e.getRootNode && e.getRootNode(); return r && r.getElementById ? r.getElementById(id) : doc.getElementById(id); }
    function quantityNamed(e) {
      return RE_QTY_WORD.test([e.getAttribute('name'), e.id, e.getAttribute('aria-label'), e.getAttribute('placeholder'), e.getAttribute('title')].filter(Boolean).map(words).concat(labelWords(e)).join(' '));
    }
    function choiceControl(e) {
      if (!e || e.nodeType !== 1 || !e.tagName) return false;
      const tag = e.tagName.toUpperCase();
      if (tag === 'SELECT') return true;
      if (tag !== 'INPUT') return false;
      const ty = (e.getAttribute('type') || 'text').toLowerCase();
      if (ty === 'checkbox' || ty === 'radio' || ty === 'number' || ty === 'range') return true;
      return (ty === 'text' || ty === 'tel' || ty === '' || ty === 'search') && quantityNamed(e);
    }
    function choiceBits(scope) {
      const out = [];
      let list = [];
      try {
        const all = scope.tagName && scope.tagName.toUpperCase() === 'FORM' ? formParts(scope, 2000) : composedElements(scope, 5000).list;
        list = all.filter(choiceControl);
      } catch (e) { list = []; }
      for (let i = 0; i < list.length && i < 300; i++) {
        const el = list[i];
        if (overlayOf(el)) continue;
        const tag = el.tagName.toUpperCase();
        const nm = String(el.getAttribute('name') || el.id || i);
        if (tag === 'SELECT') {
          const sel = [];
          for (let k = 0; k < el.options.length; k++) if (el.options[k].selected) sel.push(el.options[k].value);
          out.push(nm + '=' + sel.join(','));
        } else if (el.type === 'checkbox' || el.type === 'radio') out.push(nm + '=' + (el.checked ? String(el.value) : '-'));
        else { const val = String(el.value); out.push(nm + '=' + (el.type === 'number' || el.type === 'range' || RE_PLAIN_NUMBER.test(val) ? val.trim() : '?')); }   // a number, or a mark that it is not one: no text
      }
      return out;
    }
    function fingerprint(ctl, form, submitter) {
      const full = ctl === form ? '' : ctlText(ctl);
      const pr = parsePrice(full);
      // the letters of the label only: a ticking clock or a changing count in the label is not a different action
      const word = full.toLowerCase().replace(/[\d\s.,:;€$£%()\[\]\/\\+\-_*!?'"“”‘’«»]+/g, ' ').trim();
      // a click on a submit button and the submit it causes are one step: the form is the button's own form either way
      const f = form || (ctl.form && ctl.form.nodeType === 1 && ctl !== form ? ctl.form : null);
      const sub = form ? submitter : (f ? ctl : null);
      return hash([curUrl(), targetBits(ctl, f, sub || (f ? ctl : null)).join('~'), word, pr ? amountBits(pr) : '', moneyBits().join('|'), choiceBits(f || rootEl).join('|')].join('\u241f'));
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
        // the page's own words for the button are quoted, apart from Veto's fixed text (they never become a label of a Veto control)
        P0.pending && P0.pending.label ? mk('p', { class: 'held' }, [tx('pause.pressed'), ' ', mk('q', { class: 'pg' }, [noMarks(P0.pending.label)])]) : null,
        P0.pending && P0.pending.replayable === false ? mk('p', { class: 'note2', role: 'status' }, [tx('pause.scriptHeld')]) : null,
        P0.changed ? mk('p', { class: 'note2', role: 'status' }, [tx('pause.changed')]) : null,
        P0.busy ? mk('p', { class: 'note2', role: 'status' }, [tx('pause.busy')]) : null,
        P0.failed ? mk('p', { class: 'note2', role: 'status' }, [tx('pause.replayFailed')]) : null,
        q ? mk('p', { class: 'qq' }, [tr('card.ask') + ' ', mk('i', null, [q])]) : null,
        ans ? mk('p', { class: 'qa' }, ans.nodes) : null,
        mk('div', { class: 'acts' }, [
          mk('button', { type: 'button', class: 'btn', 'data-act': 'back' }, [tr('pause.back')]),
          mk('button', { type: 'button', class: 'btn secondary', 'data-act': 'continue', 'aria-disabled': String(!P0.ready), 'aria-describedby': P0.total > 0 ? 'vt-pz-wait' : null },
            [tr('pause.continue')])
        ]),
        mk('p', { class: 'choice' }, [tr('pause.choice') + ' ' + tx('pause.notLock')]),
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
    // The pause is bound to a transaction fingerprint. If what it is about changed while it is open (the price, the options, the
    // address, what the button does), the wait starts again and the person is told: the old "Continue" does not carry over.
    function pendingFp(p) { try { return p && p.el && p.el.isConnected ? fingerprint(p.el, p.form, p.submitter) : ''; } catch (e) { return ''; } }
    function syncPause() {
      const P0 = st.pause;
      if (!P0 || !P0.pending) return;
      const fp = pendingFp(P0.pending);
      if (fp && fp !== P0.fp) restartPause(P0, fp);
    }
    function restartPause(P0, fp) {
      P0.fp = fp; P0.pending.fp = fp; P0.changed = true; P0.failed = false; P0.busy = false;
      const secs = pauseSecs();
      P0.total = secs; P0.end = Date.now() + secs * 1000; P0.ready = secs === 0;
      st.served[P0.key + '|' + fp] = P0.end;
      if (P0.iv) { clearInterval(P0.iv); P0.iv = 0; }
      if (!P0.ready) P0.iv = setInterval(tick, 250);
      st.lastLive = ''; announce(tx('pause.changed'));
      refreshPause();
      emit({ type: 'changed' });
    }
    function maybePause() {
      const R = st.report;
      const want = pauseWanted();
      if (!R) { if (st.pause) closePause(null, true); return; }
      if (!want) {
        // A pause that holds an action is never dropped without the person's choice: the new words are shown and it stays up.
        if (st.pause && !st.pause.manual && !st.pause.pending) closePause(null, true);
        else if (st.pause) { syncPause(); refreshPause(); }
        return;
      }
      if (st.pauseOn === 'commit') { // the pause waits for the commit moment; if it is open, keep its countdown
        if (st.pause) { syncPause(); refreshPause(); }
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
    // While the sheet is up everything else on the page is inert: the siblings of the host, also the ones the page inserts LATER (a
    // MutationObserver), and our own card and marks behind the sheet. Only what Veto itself made inert is undone afterwards: an
    // element the page already held inert stays as it was, and one the page set or cleared meanwhile keeps the page's last choice.
    function inertOne(el) {
      if (!el || el === host || el.nodeType !== 1 || st.inertMap.has(el)) return;
      if (el.hasAttribute('inert')) return;
      st.inertMap.set(el, { app: false });
      el.setAttribute('inert', '');
      if (st.inertMo) st.inertMo.takeRecords();   // our own write is not the page's
    }
    function setInert(on) {
      if (on) {
        const parent = host.parentNode;
        if (parent) Array.prototype.slice.call(parent.children).forEach(inertOne);
        [dock, pinsEl].forEach(function (el) { if (!el.hasAttribute('inert')) { el.setAttribute('inert', ''); st.inerted.push(el); } });
        if (parent && win.MutationObserver && !st.inertMo) {
          st.inertMo = new win.MutationObserver(scoped(function (recs) {
            if (!st.pause) return;
            recs.forEach(function (r) {
              if (r.type === 'childList' && r.target === parent) { for (let i = 0; i < r.addedNodes.length; i++) inertOne(r.addedNodes[i]); }
              else if (r.type === 'attributes' && r.target.parentNode === parent) {
                const m = st.inertMap.get(r.target);
                if (!m) return;
                if (r.target.hasAttribute('inert')) m.app = true;
                else { m.app = false; r.target.setAttribute('inert', ''); }   // a page cannot lift it while the sheet is up
              }
            });
            st.inertMo.takeRecords();
          }));
          st.inertMo.observe(parent, { childList: true, attributes: true, attributeFilter: ['inert'], subtree: true });
        }
      } else {
        if (st.inertMo) { st.inertMo.disconnect(); st.inertMo = null; }
        st.inertMap.forEach(function (m, el) { if (!m.app) el.removeAttribute('inert'); });
        st.inertMap.clear();
        st.inerted.forEach(function (el) { el.removeAttribute('inert'); });
        st.inerted = [];
      }
    }
    function openPause(key, pending, manual) {
      const secs = pauseSecs();
      // the wait is served once per moment and per step: after 'Take me back', a second press of the SAME step resumes the same
      // countdown; another step (other price, options, address, button) waits afresh
      const skey = key + '|' + (pending && pending.fp || '');
      let end = Date.now() + secs * 1000;
      if (st.served[skey] != null) end = Math.min(end, st.served[skey]); else st.served[skey] = end;
      const ready = secs === 0 || end <= Date.now();
      let focused = activeDeep(doc);
      if (focused === host && sr !== host) focused = sr.activeElement || focused;   // focus inside our own (maybe closed) root
      const prev = pending && pending.el && pending.el.isConnected ? pending.el : focused;
      st.pause = { key: key, total: secs, end: end, ready: ready, prev: prev, iv: 0, pending: pending || null, manual: !!manual, gap: gapOnly(), fp: pending ? pending.fp : '', changed: false, failed: false, busy: false };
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
      if (pending) emit({ type: 'held', label: pending.label || '', replayable: pending.replayable !== false });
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
    // "Continue anyway": check once more that the held step is still the step the person looked at.
    function confirmContinue() {
      const P0 = st.pause;
      if (!P0) return;
      if (!P0.ready) { const w = pz.querySelector('.wait'); announce(w ? w.textContent : tr('pause.wait', { s: P0.total })); st.lastLive = ''; return; }
      if (P0.pending) {
        const v = validatePending(P0.pending);
        if (v !== 'ok' && v !== 'gone') { restartPause(P0, v); return; }   // it changed: ask again, replay nothing
      }
      closePause('continue');
    }
    function addPass(P0) {
      st.passes.push({ fp: P0.fp, url: curUrl(), money: moneySig(), safety: hasSafety() });
      while (st.passes.length > 20) st.passes.shift();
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
      // 'Take me back', Escape and a pause that was only dismissed are a cancellation: nothing is let through, nothing is remembered.
      let outcome = '';
      if (type === 'continue' && pending) {
        if (pending.replayable === false) outcome = 'manual';          // a script started it: Veto will not repeat it
        else outcome = validatePending(pending) === 'ok' && replay(pending) ? 'replayed' : 'failed';
        // only a step that went through (or that the person will press again themselves) is passed, and only this step
        if (outcome === 'replayed' || outcome === 'manual') { addPass(P0); renderCard(); renderSrList(); }
      }
      if (!silent) {
        const prev = P0.prev;
        if (prev && prev.isConnected && typeof prev.focus === 'function' && prev !== doc.body) { try { prev.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
        else { const tg = dock.querySelector('.tg'); if (tg) tg.focus({ preventScroll: true }); }
      }
      st.lastLive = '';
      if (outcome === 'replayed') announce(tr('pause.continued'));
      else if (outcome === 'manual') announce(tx('pause.pressAgain'));
      if (outcome === 'failed') {
        // report it, keep protection on, and say so on a sheet the person can read (no pass was recorded)
        emit({ type: 'replay-failed' });
        openPause(P0.key, null, true);
        if (st.pause) { if (st.pause.iv) { clearInterval(st.pause.iv); st.pause.iv = 0; } st.pause.failed = true; st.pause.total = 0; st.pause.ready = true; refreshPause(); announce(tx('pause.replayFailed')); }
      }
      if (type && typeof opts.onAction === 'function') {
        try { opts.onAction({ type: type, report: st.report, replayed: outcome === 'replayed', outcome: outcome }); } catch (e) { if (root.console) root.console.error('[veto-sensor] onAction failed', e); }
      }
    }

    // ------------------------------------------------------------------ the commit moment
    function controlIn(path) {
      for (let i = 0; i < path.length; i++) {
        const n = path[i];
        if (!n || n.nodeType !== 1) continue;
        if (n === rootEl || n === doc.body || n === doc.documentElement) return null;
        if (!containsComposed(rootEl, n)) continue;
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
      if (!R) return ids;
      // the engine keeps the stacked-pressure summary apart from the findings (report.stacked); an older engine listed it as a finding
      if (R.stacked && Array.isArray(R.stacked.elementIds)) R.stacked.elementIds.forEach(function (x) { ids.add(String(x)); });
      R.findings.forEach(function (f) { if (f.code === 'stacked_pressure' || f.code === 'payment_pressure') (f.elementIds || []).forEach(function (x) { ids.add(String(x)); }); });
      return ids;
    }
    // A control that only refuses ("Reject all", "No thanks", "Not now") is no commit control. One that refuses AND pays or subscribes ("Reject all and pay €90") is a
    // purchase: a refusal word never cancels a pay verb. The same classifier as the agent guard (Veto.util.purchaseIntent) decides, so the two cannot disagree.
    function refusesOnly(text) {
      const U = root.Veto && root.Veto.util;
      const refuses = U && typeof U.isDecline === 'function' ? (U.isDecline(text) || (U.isReject && U.isReject(text))) : DECLINE_FALLBACK.test(text);
      if (!refuses) return false;
      return !(U && typeof U.purchaseIntent === 'function' && U.purchaseIntent(text).strong);
    }
    // The full words of a control: what decides whether it is a commit control (never the shortened display text).
    function ctlText(el) {
      const tag = el.tagName.toUpperCase();
      return nameOf(el, tag, controlRole(el, tag) || 'button');
    }
    function ctlLabel(el) {
      let t = ctlText(el);
      if (t.length > 48) t = t.slice(0, 45).trim() + '…';
      return t;
    }
    // A control the browser itself would not activate is not a commit control. A page's aria-disabled alone does not make a
    // working native button inert (a script can still act on it), so it only counts on controls that are not native ones.
    function nativeAction(el) {
      const tag = el.tagName.toUpperCase();
      if (tag === 'BUTTON' || tag === 'SUMMARY') return true;
      if (tag === 'A') return el.hasAttribute('href');
      if (tag === 'INPUT') { const ty = (el.getAttribute('type') || '').toLowerCase(); return ty === 'submit' || ty === 'button' || ty === 'image' || ty === 'reset'; }
      return false;
    }
    function operable(el) {
      if (!el) return false;
      try { if (el.matches && el.matches(':disabled')) return false; } catch (e) { /* ignore */ }
      return !(el.getAttribute('aria-disabled') === 'true' && !nativeAction(el));
    }
    function isCommitCtl(el) {
      if (!operable(el)) return false;
      const group = markGroup(el, rootEl).toLowerCase();
      if (NOT_COMMIT_GROUPS.has(group)) return false;
      const text = ctlText(el);
      const U = root.Veto && root.Veto.util;
      if (refusesOnly(text)) return false;
      if (group === 'pay' || group === 'cta') return true;
      const id = markAttr(el, 'data-veto-id') || el.id;
      if (id && commitIds().has(id)) return true;
      // The shared classifier decides before any length rule: a long label with a strong pay or buy verb is a purchase ("Reject all and pay €90 ..."),
      // and so is a long subscribe label that names a price. The length rule only keeps long prose (a clickable paragraph, a card, a long newsletter
      // sign-up line with no price) from counting as a commit control.
      if (text.length > 60) {
        const pi = U && typeof U.purchaseIntent === 'function' ? U.purchaseIntent(text) : null;
        if (!(pi && pi.strong && (pi.kind === 'pay' || (U.findPrices && U.findPrices(text).length > 0)))) return false;
      }
      return U && typeof U.isCommit === 'function' ? U.isCommit(text) : COMMIT_FALLBACK.test(text);
    }
    // A fine-print pause holds only the sign-up for the offer the fine print is about: a control next to the
    // contradicted promise, or one whose own box shows the offer's price (so 'Sans engagement' at another price passes).
    function tiedToGap(el) {
      if (!operable(el)) return false;
      const group = markGroup(el, rootEl).toLowerCase();
      if (group === 'consent' || group === 'nav' || group === 'cancel' || group === 'addon') return false;
      const text = ctlText(el);
      const U = root.Veto && root.Veto.util;
      if (refusesOnly(text)) return false;
      const R = st.report, C = R && R.commitment;
      const pv = C && C.price && C.price.value;
      const price = pv && typeof pv.amount === 'number' ? pv.amount : null;
      const priceCur = pv && pv.currency ? pv.currency : 'EUR';
      const claims = bindingGaps().map(function (x) { return x.claim && x.claim.ref != null ? resolve(x.claim.ref) : null; }).filter(Boolean);
      for (let p = el, k = 0; p && k < 6 && p !== rootEl && p !== doc.body && containsComposed(rootEl, p); p = parentOf(p), k++) {
        if (claims.some(function (c) { return containsComposed(p, c); })) return true;
        if (shortText(p, 600) === null) break;
        const prices = pagePrices(p);
        if (prices.length) return price != null && prices.some(function (v) { return v.currency === priceCur && Math.abs(v.amount - price) < 0.005; });
      }
      return false;
    }
    function pausesAt(ctl) {
      if (gapOnly()) return tiedToGap(ctl);
      return isCommitCtl(ctl) || (bindingGaps().length > 0 && tiedToGap(ctl));
    }
    // A form submitted without a submit button to judge it by. It is a payment when the page marked it so, when it asks for a card, or
    // when it holds a commit control of its own (the page's report already says a pause is wanted, which is the transaction evidence).
    // A search or navigation form is none of these, whatever else the page shows: a total elsewhere on the page does not make it one.
    // The form's own evidence that it takes a payment (marked by the page, or it asks for a card): the same whichever way it was submitted.
    function formPaysEvidence(form, submitter) {
      const g = PAGE_MARKS ? (markClosest(form, 'data-veto-group') || formParts(form, 500).filter(function (e) { return e.getAttribute && e.getAttribute('data-veto-group') === 'pay'; })[0]) : null;
      if (g && String(g.getAttribute('data-veto-group')).toLowerCase() === 'pay') return true;
      return formAsksCard(form, submitter);
    }
    // An operation that is plainly not a purchase, whatever form it sits in: applying a coupon or voucher code, a search or an address
    // look-up, a newsletter sign-up. Read from the control's own words (label, name, id) in the four languages; a word of buying or
    // paying in the same label cancels the exemption ("Buy voucher", "Pay and subscribe").
    const RE_BUYING = /(?<![a-z])(?:buy|pay|purchase|order|check ?out|book|subscribe|koop|koopt|kopen|betaal|betalen|bestel|bestellen|boek|boeken|acheter|payer|commander|r[eé]server|kaufen|bezahlen|buchen|abonnieren|zahlungspflichtig)(?![a-z])/i;
    const RE_NONPURCHASE_WORD = /(?<![a-z])(?:coupon|voucher|promo(?:tion(?:al)?)?[\s_-]?code|discount|korting\w*|code[\s_-]promo|r[eé]duction|gutschein\w*|rabatt\w*|aktionscode|search|find|look[\s_-]?up|zoek\w*|rechercher|chercher|suche\w*|finden|newsletter|nieuwsbrief|infolettre)(?![a-z])/i;
    const RE_BARE_VERB = /^\s*(?:apply|redeem|toepassen|inwisselen|appliquer|einl[oö]sen|anwenden)(?![a-z])/i;
    const RE_COUPON_FIELD = /(?<![a-z])(?:coupon|voucher|cadeaubon|waardebon|kortingsbon|promo(?:tion(?:al)?)?[\s_-]?code|discount|korting\w*|code[\s_-]promo|r[eé]duction|gutschein\w*|rabatt\w*|aktionscode)(?![a-z])/i;
    const RE_COUPON_ATTR = RE_COUPON_FIELD, RE_SEARCH_ATTR = /(?<![a-z])(?:search|find|look[\s_-]?up|zoek\w*|rechercher|chercher|suche\w*|finden)(?![a-z])/i, RE_NEWS_ATTR = /(?<![a-z])(?:newsletter|nieuwsbrief|infolettre)(?![a-z])/i;
    // a field a person can see and use: not inert, not type=hidden, taking up room on the page (display:none anywhere above it leaves no box)
    function shownField(e) {
      try {
        if ((e.getAttribute('type') || '').toLowerCase() === 'hidden' || e.hidden || inertComposed(e, rootEl)) return false;
        if (!e.getClientRects || e.getClientRects().length === 0) return false;
        const cs = win.getComputedStyle(e);
        return cs.visibility !== 'hidden' && cs.visibility !== 'collapse' && cs.display !== 'none';
      } catch (er) { return false; }
    }
    // The control's OWN visible words: its text, or the value of an input (never its name, id or aria-label, which the page sets unseen).
    function visibleLabel(el) {
      const tag = el.tagName.toUpperCase();
      return String(tag === 'INPUT' ? (el.value || el.getAttribute('value') || '') : (el.textContent || '')).replace(/\s+/g, ' ').trim().slice(0, 120);
    }
    function fieldWith(form, test) {
      const list = formParts(form, 500);
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e || e.nodeType !== 1 || !e.getAttribute || e.disabled === true || e.tagName.toUpperCase() !== 'INPUT' || !shownField(e)) continue;
        if (test(e, (e.getAttribute('type') || 'text').toLowerCase(), [e.getAttribute('name'), e.id, e.getAttribute('aria-label'), e.getAttribute('placeholder')].concat(labelWords(e)).filter(Boolean).join(' '))) return true;
      }
      return false;
    }
    // Is this control's operation plainly not a purchase? Its own visible words decide ("Apply coupon", "Find address", "Toepassen"; a word of
    // buying cancels it). Its name, id and aria-label are page metadata: they count only when the form holds a field that corroborates them (a coupon
    // or voucher code field, a search field, an e-mail field for a newsletter) and asks for no card.
    function nonPurchaseOp(ctl, form) {
      const label = ctlText(ctl);
      if (RE_BUYING.test(label)) return false;
      if (pureLeave(visibleLabel(ctl)) || RE_BARE_VERB.test(label) || RE_NONPURCHASE_WORD.test(label)) return true;
      if (!form || formAsksCard(form, ctl)) return false;
      const named = [ctl.getAttribute && ctl.getAttribute('name'), ctl.id, ctl.getAttribute && ctl.getAttribute('aria-label')].filter(Boolean).join(' ');
      if (!named) return false;
      if (RE_COUPON_ATTR.test(named) && fieldWith(form, function (e, ty, words) { return (ty === 'text' || ty === '') && RE_COUPON_FIELD.test(words); })) return true;
      if (RE_SEARCH_ATTR.test(named) && isSearchForm(form)) return true;
      if (RE_NEWS_ATTR.test(named) && fieldWith(form, function (e, ty) { return ty === 'email'; })) return true;
      return false;
    }
    // A submit button whose own label does not say "pay" ("Done", "Continue", "Weiter", "Doorgaan") but whose form takes card details is
    // still the payment step. A coupon, search or newsletter button, a refusal or a plain navigation control is not.
    function neutralSubmitPays(ctl, form) {
      if (!operable(ctl) || gapOnly()) return false;
      // A form that asks for a card is the payment step, whatever the page's metadata or the label claims (name, id, role="search", "No thanks"):
      // card evidence comes first, and no label exempts it (see cardFormHolds).
      if (formAsksCard(form, ctl)) return cardFormHolds(ctl, form);
      if (NOT_COMMIT_GROUPS.has(markGroup(ctl, rootEl).toLowerCase())) return false;   // off a card form the page's own not-commit mark still counts
      const text = ctlText(ctl);
      if (refusesOnly(text)) return false;
      if (nonPurchaseOp(ctl, form) || isSearchForm(form)) return false;
      return formPaysEvidence(form, ctl);
    }
    // A submission of a form that asks for a card (or whose fields could not all be read, or whose fields hold a card number) is HELD, whatever the
    // submitter says: the submit event is ground truth. "Cancel", "Back", "Apply coupon", "Done" and "No thanks" all post the card data to the page's
    // action when they submit it. An honest Cancel / Back / Apply control on a checkout is a type=button or a link, which never submits and never reaches
    // here. The navigation and coupon exemptions (pureLeave, a coupon field) apply OFF card-bearing forms only (nonPurchaseOp, pricedLeave).
    const RE_LEAVE_WORD = '(?:back|go back|cancel|previous|prev|terug|annuleren|vorige|retour|annuler|pr[eé]c[eé]dent|zur[uü]ck|abbrechen)';
    const RE_LEAVE_TAIL = '(?:\\s+(?:to|naar|au|zum|zur|vers)\\s+(?:(?:the|my|your|de|mijn|uw|het|le|mon|votre|dem|der|meinem|ihrem)\\s+)?(?:(?:shopping\\s+)?(?:cart|basket|bag)|winkelwagen|winkelwagentje|winkelmand|mandje|panier|warenkorb|einkaufswagen))?';
    const RE_PURE_LEAVE = new RegExp('^' + RE_LEAVE_WORD + RE_LEAVE_TAIL + '$', 'i');
    function pureLeave(label) {
      // arrows, chevrons, brackets and other marks around the word are decoration; letters and digits are words and amounts
      const t = String(label || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
      return t.length > 0 && t.length <= 40 && !/\p{N}/u.test(t) && RE_PURE_LEAVE.test(t);
    }
    // A control that opens with a navigation word but is not a pure leave control and carries an amount ("Back this project for $90",
    // "Back up for €5/month"): the navigation word is not what it does, the amount is. A submission of it is a commit, on any form.
    const RE_LEAVE_LEAD = new RegExp('^[^\\p{L}\\p{N}]*' + RE_LEAVE_WORD + '(?![\\p{L}])', 'iu');
    function pricedLeave(ctl) {
      if (!operable(ctl) || gapOnly() || NOT_COMMIT_GROUPS.has(markGroup(ctl, rootEl).toLowerCase())) return false;
      const label = visibleLabel(ctl);
      if (!label || pureLeave(label) || !RE_LEAVE_LEAD.test(label)) return false;
      const U = root.Veto && root.Veto.util;
      return U && typeof U.findPrices === 'function' ? U.findPrices(label).length > 0 : PRICE_RE.test(label);
    }
    function cardFormHolds(ctl, form) {
      // a page-supplied data-veto-group (consent, nav, cancel ...) is ignored here: the page sets it itself, and the card data goes with the submit either way
      return operable(ctl) && !gapOnly();
    }
    function paymentForm(form) {
      if (formPaysEvidence(form)) return true;
      if (isSearchForm(form)) return false;
      const list = formParts(form, 500).filter(function (e) { return e.matches && e.matches('button,input[type="button"],[role="button"],a[href]'); });
      for (let i = 0; i < list.length && i < 100; i++) if (list[i] !== host && isCommitCtl(list[i])) return true;
      return false;
    }
    // What this event is, if it is a step Veto holds: { kind, ctl, form, submitter } or null.
    function classify(e) {
      const path = e.composedPath ? e.composedPath() : [e.target];
      if (path.indexOf(host) >= 0) return null;
      let kind = 'click', ctl = null, form = null, submitter = null;
      if (e.type === 'submit') {
        kind = 'submit'; form = e.target;
        if (!form || form.nodeType !== 1 || !containsComposed(rootEl, form)) return null;
        submitter = e.submitter || null;
        if (submitter && containsComposed(rootEl, submitter)) {
          ctl = submitter;
          // the label alone does not decide: a form that asks for a card is a payment whatever its submit button says, and card evidence comes first
          if (!gapOnly() && formAsksCard(form, ctl)) { if (!cardFormHolds(ctl, form)) return null; }
          else if (!pausesAt(ctl) && !neutralSubmitPays(ctl, form) && !pricedLeave(ctl)) return null;
        } else {
          // No submitter (Enter in a field handled by a script, form.requestSubmit() with no argument, a form with no submit button at all).
          // The first submit button, if it is a commit control, is the step. Otherwise the form itself is the step when it is a payment
          // form: marked as one by the page, or asking for a card, or carrying a commit control or a total of its own.
          const first = formParts(form, 500).filter(function (e) { return e.matches && e.matches('button:not([type]),button[type=submit],input[type=submit],input[type=image]'); })[0];
          if (first && (pausesAt(first) || pricedLeave(first))) ctl = first;
          else {
            if (gapOnly() || !paymentForm(form)) return null;
            ctl = form;
          }
        }
      } else {
        ctl = controlIn(path);
        if (!ctl) return null;
        if (e.type === 'keydown') {
          if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return null;
          const tag = ctl.tagName.toUpperCase();
          if (tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || tag === 'SUMMARY') return null; // native controls fire a click
          kind = 'key';
        }
        if (!pausesAt(ctl)) return null;
      }
      return { kind: kind, ctl: ctl, form: form, submitter: submitter };
    }
    // Did a person start this? A script-made click or key is isTrusted:false. A submit event is made by the browser either way,
    // so it counts only inside a real gesture (the transient activation of the last key press or click).
    function startedByPerson(e) {
      if (st.trustSynthetic) return true;
      if (e.isTrusted === false) return false;
      if (e.type === 'submit') {
        const ua = win.navigator && win.navigator.userActivation;
        if (ua && typeof ua.isActive === 'boolean') return ua.isActive;
      }
      return true;
    }
    function onActivate(e) {
      if (st.destroyed) return;
      if (st.bypass) { if (st.probe && e.type === st.probe.type) st.probe.seen = true; return; }   // Veto's own replay
      if (st.pauseOn !== 'commit' || !(pauseWanted() || st.pause)) return;
      const c = classify(e);
      if (!c) return;
      // A pause is open: one decision at a time. Another step is held back, not queued and not let through.
      if (st.pause) {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!st.pause.busy) { st.pause.busy = true; refreshPause(); }
        st.lastLive = ''; announce(tx('pause.busy'));
        return;
      }
      if (!pauseWanted()) return;
      const person = startedByPerson(e);
      const fp = fingerprint(c.ctl, c.form, c.submitter);
      // a step the person already chose to continue, and nothing about it changed: not held again
      const safe = hasSafety();
      if (person && st.passes.some(function (p) { return p.fp === fp && (!safe || p.safety); })) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      openPause(pauseKey(st.report), { el: c.ctl, kind: c.kind, key: e.key, code: e.code, form: c.form, submitter: c.submitter,
        label: c.ctl === c.form ? '' : ctlLabel(c.ctl), fp: fp, replayable: person });
    }
    // The held step is still there and is still the same step? 'ok', 'gone', or the new fingerprint (it changed).
    function validatePending(p) {
      if (!p || !p.el || !p.el.isConnected || !containsComposed(rootEl, p.el)) return 'gone';
      if (p.kind === 'submit') {
        if (!p.form || !p.form.isConnected || !containsComposed(rootEl, p.form)) return 'gone';
        if (p.submitter && (!p.submitter.isConnected || !containsComposed(rootEl, p.submitter) || p.submitter.form !== p.form || !operable(p.submitter))) return 'gone';
      } else if (!operable(p.el)) return 'gone';
      const fp = fingerprint(p.el, p.form, p.submitter);
      return fp === p.fp ? 'ok' : fp;
    }
    // Let the held step through, exactly as it was: the same submit with the same submitter, the same key, the same click.
    // Returns true only if the page received it. If it cannot be reproduced exactly (no submit button to send it with, a form that
    // refuses it), nothing is sent: a submit is never retried without its submitter.
    function replay(p) {
      const probe = { type: p.kind === 'submit' ? 'submit' : p.kind === 'key' ? 'keydown' : 'click', seen: false };
      st.bypass = true; st.probe = probe;
      try {
        if (p.kind === 'submit' && p.form) {
          const FP = win.HTMLFormElement && win.HTMLFormElement.prototype;
          if (FP && typeof FP.requestSubmit === 'function') FP.requestSubmit.call(p.form, p.submitter || undefined);
          else if (FP && !p.submitter && typeof FP.submit === 'function') { FP.submit.call(p.form); probe.seen = true; }
          else return false;
        } else if (p.kind === 'key') {
          p.el.dispatchEvent(new win.KeyboardEvent('keydown', { key: p.key, code: p.code, bubbles: true, cancelable: true, composed: true }));
        } else if (typeof p.el.click === 'function') p.el.click();
        else p.el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        return probe.seen;
      } catch (e) {
        if (root.console) root.console.error('[veto-sensor] could not replay the held action', e);
        return false;
      } finally { st.bypass = false; st.probe = null; }
    }
    listen(win, 'click', onActivate, true);
    listen(win, 'keydown', onActivate, true);
    listen(win, 'submit', onActivate, true);
    // A 'submit' event is not composed: from a form inside an open shadow root it never reaches the window. So the same capture-phase handler
    // is also put on each open shadow root the scan met (once per root; a root that is gone just never gets an event). Clicks and keys are
    // composed and already arrive through the window, so they are not listened for twice. The replay of a held submit needs it too.
    const hooked = new WeakSet();
    function hookShadows() {
      let list = shadowMaps.get(rootEl);
      if (!list) { try { list = composedElements(rootEl, MAX_COLLECT).shadows; } catch (e) { list = []; } shadowMaps.set(rootEl, list); }
      for (let i = 0; i < list.length; i++) {
        const sr0 = list[i];
        if (!sr0 || hooked.has(sr0)) continue;
        hooked.add(sr0);
        listen(sr0, 'submit', onActivate, true);
      }
    }
    hookShadows();
    // a route change inside the page (back button, #hash) while a step is held: look again
    listen(win, 'hashchange', function () { if (st.pause) { syncPause(); } });
    listen(win, 'popstate', function () { if (st.pause) { syncPause(); } });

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
    function userCollapse(on) {
      st.userSet = true;
      st.collapsed = on;
      updateCollapse();
      schedule();
      if (st.float) emit({ type: 'collapse', collapsed: on });
    }
    listenOwn(wrap, 'click', function (e) {
      const b = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
      if (!b) return;
      const act = b.getAttribute('data-act');
      const rawI = b.getAttribute('data-i') || '';
      const i = rawI.charAt(0) === 'g' ? rawI : parseInt(rawI, 10);
      if (act === 'toggle') userCollapse(!isCollapsed());
      else if (act === 'close') emit({ type: 'close' });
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
      else if (act === 'continue') confirmContinue();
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
        userCollapse(true);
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
            for (let p = it.el, j = 0; p && p !== rootEl && j < 30; p = parentOf(p), j++) {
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
    listen(win, 'resize', function () { st.spot = null; refit('all'); schedule(); });
    if (st.float) {
      listen(doc, 'scroll', function () {   // once scrolling has stopped, not on every frame
        if (st.scrollTimer) { clearTimeout(st.scrollTimer); st.timers.delete(st.scrollTimer); }
        st.scrollTimer = later(function () { st.scrollTimer = 0; refit('all'); }, 200);
      }, { capture: true, passive: true });
    }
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
      if (o.mode != null) st.mode = (o.mode === 'markup' || o.mode === 'card' || o.mode === 'none') ? o.mode : 'both';   // 'none': no marks and no card, the pause stays armed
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
      if (o.closeLabel != null) st.closeLabel = String(o.closeLabel);
      if (o.startCollapsed != null && !st.userSet) { st.collapsed = o.startCollapsed ? true : null; updateCollapse(); }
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
      hookShadows();   // an open shadow root the last scan met gets its submit listener
      quoteCache.clear();   // the report or the page changed: no old answer survives a render
      UGC = new WeakMap();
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
      if (!st.pause && st.mode !== 'none') announce(summaryLiveFull());
      refit('all');
      schedule();
    }

    setOptions({ lang: opts.lang || (report && report.lang), mode: opts.mode, minor: opts.minor, skipPause: opts.skipPause, sheet: opts.sheet, float: opts.float, corner: opts.corner, dismiss: opts.dismiss, closeLabel: opts.closeLabel, startCollapsed: opts.startCollapsed,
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
        if (!st.report) { st.dismissedKey = null; st.passes = []; st.served = {}; }
        render();
      }),
      relayout: schedule,
      /** { attached, reattached, gaveUp }: whether the host is in the document, and how often Veto put it back after the page removed it */
      hostState: function () { return { attached: hostPlaced(), reattached: st.reattached, gaveUp: st.gaveUp }; },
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
          ready: !!(st.pause && st.pause.ready), held: st.pause && st.pause.pending ? (st.pause.pending.label || 'form') : '',
          replayable: !!(st.pause && st.pause.pending && st.pause.pending.replayable !== false), failed: !!(st.pause && st.pause.failed) };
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
      elementOf: elementOf,
      claim: claim,
      mount: mount,
      watch: watch,
      parsePrice: parsePrice,
      textOf: textOf,
      clearSpot: clearSpot,   // the extension's small note keeps off the page's buttons with the same rule as the card
      composedElements: composedElements,   // the one composed-tree walk (open shadow roots entered), shared with the extension's field checks
      parentOf: parentOf
    }
  };
});
