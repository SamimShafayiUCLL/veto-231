/*
 * veto-html.js : HTML string -> Snapshot, without a DOM.
 *
 *   Veto.htmlToSnapshot(html, { url, title, lang }) -> Snapshot
 *
 * The same engine has to run where there is no browser: the CI scanner, the MCP server for agents, the tests.
 * This is a small forgiving tokenizer and tree builder, not a full HTML5 parser. It understands what matters for
 * reading a page the way a visitor does:
 *
 *   - visible text in reading order (scripts, styles, templates and SVG are skipped; entities are decoded)
 *   - controls and their accessible names (button, a, input + <label for>, wrapping <label>, select, ARIA roles)
 *   - how many clicks deep something is: hidden, closed <details>/<dialog>, display:none, or data-veto-layer
 *   - how loud a control is: data-veto-prominence, else class hints (primary/cta/... vs link/ghost/small/...)
 *   - fine print: [data-veto-terms], <small>, footnotes that start with an asterisk
 *   - example regions (a quote, a figure, a code block, data-veto-example ...): their text goes to snapshot.examples and their
 *     controls carry `example`, unless the region asks for money or data; { examples: false } reads everything as page
 *
 * Imported HTML is not trusted to describe itself. The authoring attributes (data-veto-prominence, -role, -id, -group, -layer,
 * -example, -terms, and data-veto-price / data-price) and the page's own `id` values only count with { trusted: true }, which is for
 * the test fixtures and the showcase scenes (pages we wrote). A page that was pasted, scanned or fetched is read from what a visitor
 * sees: its words, its semantic tags and ARIA roles, its classes. snapshot.url is the address the caller says the page came from;
 * the page's own canonical / og:url is reported apart (snapshot.declaredUrl) and never used as the analysed origin.
 *
 * Text that is not visible yet (layer >= 2) is not part of snapshot.text; it is kept as role:'text' elements with
 * their layer, so the engine can tell "the fee exists" from "the fee is shown now".
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Veto = root.Veto || {}; Object.assign(root.Veto, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const VOID = set('area base br col embed hr img input link meta param source track wbr');
  const RAW = set('script style textarea title');
  const SKIP = set('script style noscript template svg head iframe object canvas audio video map datalist');
  const INLINE = set('a abbr b bdi bdo cite code data dfn em i kbd mark q s samp small span strong sub sup time u var label font del ins strike');
  // Inline tags join their neighbours the way the browser's text does: no space of their own, so "<span>Bu</span>y $90" reads "Buy $90" and
  // "moment<sup>*</sup>" reads "moment*". A space is read at a block boundary, where the source has whitespace, and (util.boxGap, shared with the
  // live reader) only at a join that cannot sit inside a word or a number, as in "<b>Adulte</b><span>24 €</span>". Raised digits (<sup>) are read
  // as cents or a footnote mark (util.raisedText), never as more digits of the number before them.
  const CLOSES = {   // opening <key> implicitly closes an open <value>
    li: set('li'), option: set('option'), optgroup: set('option optgroup'), tr: set('tr td th'), td: set('td th'), th: set('td th'),
    dt: set('dt dd'), dd: set('dt dd'), thead: set('tr td th'), tbody: set('tr td th thead'), tfoot: set('tr td th tbody')
  };
  const P_CLOSERS = set('address article aside blockquote details div dl fieldset figure footer form h1 h2 h3 h4 h5 h6 header hr main nav ol p pre section table ul');
  const HIGH = set('primary cta accept big main solid filled hero strong');
  const LOW = set('link secondary ghost small muted text subtle tertiary outline outlined quiet tiny fine minor');
  const TERMS_CLASS = /(?:^|[\s_-])(?:fineprint|fine-print|footnote|footnotes|legal|disclaimer|smallprint|small-print)(?:$|[\s_-])/i;
  const TERM_SOURCES = set('terms faq footnote chat');

  function set(words) { const o = Object.create(null); words.split(' ').forEach(function (w) { o[w] = true; }); return o; }

  // ---- examples: regions that teach about tricks (see splitExamples in core/veto-core.js) ---------------------------
  // A quote, a figure, a code or sample block, a mock-up marked role=img/figure, an element that says it is an example
  // (data-veto-example, or a label or heading naming an example, sample, demo, screenshot or "how to recognise ...") holds
  // text ABOUT a trick, not the page doing it. Such a region is read apart: its text goes to snapshot.examples and its
  // controls carry `example`. A region that ASKS the person for money or data is never an example: a card, password, IBAN,
  // PIN or code field, or a live pay / sign-in button, makes it an ordinary part of the page again.
  const EX_TAGS = set('blockquote q figure pre code samp');
  const RE_EX_LABEL = /(?:^|[^a-zà-ÿ])(?:examples?|sample|demo|illustrations?|screenshots?|mock-?ups?|voorbeeld(?:en)?|schermafbeelding|illustratie|exemples?|capture d.écran|beispiel(?:e)?|abbildung|how to (?:spot|recogni[sz]e|identify|detect)|(?:spot|recogni[sz]e|identify) (?:an? |the |these |such )?(?:scams?|fraud|phishing|fakes?|tricks?|dark patterns?)|zo herken je|hoe herken je|herken (?:een |de |het )?(?:oplichting|fraude|phishing|vals\w*|trucs?|valse)|comment (?:reconnaître|repérer|identifier)|reconnaître (?:une |l.|la |les )?(?:arnaque|fraude|tentative|hameçonnage|phishing)|so erkennen sie|so erkennst du|erkennen sie (?:betrug|phishing|fälschungen|abzocke)|erkenne (?:betrug|phishing))(?![a-zà-ÿ])/i;
  const RE_EX_CLASS = /(?:^|[\s_-])(?:mock-?up|screenshot|illustration|example|sample|demo)(?=$|[\s_-])/i;
  const RE_ASK_FIELD = /(?:^|[^a-z])(?:card[\s_-]?(?:number|no|num|holder)|cc[\s_-]?(?:number|num|csc|exp|name)|(?:credit|debit|bank)[\s_-]?(?:card|code|pin)|cvc|cvv|csc|iban|bic|pass(?:word|wort|code|phrase)|wachtwoord|mot de passe|passwort|kennwort|pin(?:code)?|code pin|geheimzahl|one[\s_-]?time|otp|(?:security|verification|sms|bank) code|kaart(?:nummer|nr)?|bankkaart|carte|numéro de carte|kartennummer|kreditkarte|secret|seed|recovery|herstelzin)(?![a-z])/i;
  const RE_PAY_BTN = /(?:^|[^a-z])(?:pay|buy|purchase|order|checkout|check out|subscribe|donate|confirm|log ?in|sign ?in|betaal|betalen|bestel|bestellen|koop|kopen|afrekenen|bevestig|abonneer|inloggen|aanmelden|payer|acheter|achat|commander|valider|confirmer|s.abonner|connexion|se connecter|bezahlen|kaufen|(?:jetzt|nun|sofort|direkt)[^.!?\n]{0,40}?zahlen(?![a-z])(?!\s+(?:und|&)\s+(?:fakten|daten|statistik))|zahlungspflichtig|abonnieren|bestätigen|anmelden|einloggen)/i;
  const CONTROL_TAG = set('a button label select summary textarea');
  const MAX_DEPTH = 200;   // nesting deeper than this is flattened, so every recursive walk below is bounded
  const NOT_TEXT_INPUT = set('hidden checkbox radio submit button reset image range color file');

  const ENT = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', pound: '£', dollar: '$', cent: '¢', yen: '¥',
    copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
    laquo: '«', raquo: '»', times: '×', middot: '·', bull: '•', deg: '°', ast: '*', dagger: '†', sup1: '¹', sup2: '²', frac12: '½',
    eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', agrave: 'à', aacute: 'á', acirc: 'â', auml: 'ä', ccedil: 'ç', icirc: 'î', iuml: 'ï', iacute: 'í',
    ocirc: 'ô', ouml: 'ö', oacute: 'ó', ugrave: 'ù', ucirc: 'û', uuml: 'ü', uacute: 'ú', oelig: 'œ', szlig: 'ß', ntilde: 'ñ',
    Eacute: 'É', Egrave: 'È', Agrave: 'À', Ccedil: 'Ç', Ecirc: 'Ê', Ouml: 'Ö', Uuml: 'Ü', Auml: 'Ä',
    rarr: '→', larr: '←', check: '✓', thinsp: ' ', ensp: ' ', emsp: ' ', shy: '', zwj: '', zwnj: ''
  };
  function decode(s) {
    if (s.indexOf('&') < 0) return s;
    return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);?/gi, function (all, body) {
      if (body[0] === '#') {
        const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
        if (!(code > 0) || code > 0x10ffff) return all;
        if (code === 160 || code === 8239 || code === 8201 || code === 8194) return ' ';
        try { return String.fromCodePoint(code); } catch (e) { return all; }
      }
      return Object.prototype.hasOwnProperty.call(ENT, body) ? ENT[body] : all;
    });
  }
  // U+2002 is the box mark util.boxGap writes between two boxes whose digits are not one number, so it is the one space kept as it is.
  const collapse = function (s) { return s.replace(/[\uE000-\uF8FF]/g, ' ').replace(/[^\S\u2002]+/g, ' ').replace(/ ?\u2002[ \u2002]*/g, '\u2002').trim(); };
  const RE_HARD_SPACE = /&nbsp;|&thinsp;|&#(?:160|8239|8201);|&#x(?:a0|202f|2009);|[\u00a0\u202f\u2009]/i;
  /** A text node as words: entities decoded, and nothing in it that could pass for one of the reader's own marks. */
  function wordsOf(raw) { return decode(raw).replace(/[\u0002-\u0004\u2002]/g, ' '); }

  // ---- tokenizer + tree ------------------------------------------------------------------------------------------
  function parseAttrs(src) {
    const attrs = Object.create(null);
    const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let m;
    while ((m = re.exec(src))) {
      const name = m[1].toLowerCase();
      if (name in attrs) continue;
      const v = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : '';
      attrs[name] = decode(v);
    }
    return attrs;
  }

  /** End index of the tag that starts at `i` (the position of '>'), honouring quoted attribute values. */
  function tagEnd(html, i) {
    let q = '';
    for (let j = i + 1; j < html.length; j++) {
      const c = html[j];
      if (q) { if (c === q) q = ''; }
      else if (c === '"' || c === "'") q = c;
      else if (c === '>') return j;
    }
    return -1;
  }

  function parse(html) {
    const rootNode = { tag: '#root', attrs: Object.create(null), children: [], parent: null, depth: 0 };
    let cur = rootNode;
    let flattened = false;
    let i = 0;
    const n = html.length;
    const addText = function (t) { if (t) cur.children.push({ text: t, parent: cur }); };
    while (i < n) {
      const lt = html.indexOf('<', i);
      if (lt < 0) { addText(html.slice(i)); break; }
      if (lt > i) addText(html.slice(i, lt));
      if (html.startsWith('<!--', lt)) { const e = html.indexOf('-->', lt + 4); i = e < 0 ? n : e + 3; continue; }
      const next = html[lt + 1];
      if (next === '!' || next === '?') { const e = html.indexOf('>', lt); i = e < 0 ? n : e + 1; continue; }
      if (next === '/') {
        const e = html.indexOf('>', lt);
        if (e < 0) { i = n; break; }
        const name = html.slice(lt + 2, e).trim().toLowerCase();
        let node = cur;
        while (node && node.tag !== name) node = node.parent;
        if (node && node.parent) cur = node.parent;   // unmatched closing tags are ignored
        i = e + 1;
        continue;
      }
      if (!next || !/[a-z]/i.test(next)) { addText('<'); i = lt + 1; continue; }   // a bare "<" in text
      const e = tagEnd(html, lt);
      if (e < 0) { addText(html.slice(lt)); break; }
      let inner = html.slice(lt + 1, e);
      const selfClosing = /\/\s*$/.test(inner);
      if (selfClosing) inner = inner.replace(/\/\s*$/, '');
      const sp = inner.search(/[\s\/]/);
      const tag = (sp < 0 ? inner : inner.slice(0, sp)).toLowerCase();
      const attrs = sp < 0 ? Object.create(null) : parseAttrs(inner.slice(sp));
      // implied end tags
      if (CLOSES[tag]) { while (cur.parent && CLOSES[tag][cur.tag]) cur = cur.parent; }
      if (P_CLOSERS[tag] && cur.tag === 'p') cur = cur.parent;
      // Past MAX_DEPTH a tag is transparent (its words stay, as plain text of the parent); controls get 8 more levels so a button down there still counts.
      if (!VOID[tag] && !RAW[tag] && !selfClosing && cur.depth + 1 > MAX_DEPTH + (CONTROL_TAG[tag] ? 8 : 0)) { flattened = true; i = e + 1; continue; }
      const node = { tag: tag, attrs: attrs, children: [], parent: cur, depth: cur.depth + 1 };
      cur.children.push(node);
      i = e + 1;
      if (RAW[tag]) {
        const close = new RegExp('</' + tag + '\\s*>', 'ig');
        close.lastIndex = i;
        const cm = close.exec(html);
        const body = cm ? html.slice(i, cm.index) : html.slice(i);
        if (tag === 'textarea' || tag === 'title') node.children.push({ text: body, parent: node });
        i = cm ? cm.index + cm[0].length : n;
        continue;
      }
      if (!VOID[tag] && !selfClosing) cur = node;
    }
    rootNode.flattened = flattened;
    return rootNode;
  }

  // ---- reading the tree ------------------------------------------------------------------------------------------
  /** aria-hidden decoration (an avatar initial, an icon glyph): not read by a screen reader, not part of any quote.
      An aria-hidden panel or drawer is a hidden layer instead (see isHidden). */
  function decorative(node) {
    const a = node.attrs;
    if (a['aria-hidden'] !== 'true' || /(?:^|\s)(?:modal|drawer|panel|sheet|popup|collapse)/i.test(a.class || '')) return false;
    return !visuallyMeaningful(node);
  }
  /** aria-hidden only hides from a screen reader; the eye still sees it. A price, a total or a sentence under aria-hidden (the usual way to
      show "€9,99" while a screen-reader copy says "9 euros 99") is page content. An avatar initial or an icon glyph is not. */
  function visuallyMeaningful(node) {
    let letters = 0, money = false, digit = false, seen = 0;
    const stack = [node];
    while (stack.length && seen < 400) {
      const nd = stack.pop();
      seen++;
      if (nd.text !== undefined) {
        const t = nd.text.length > 200 ? nd.text.slice(0, 200) : nd.text;
        const m = t.match(/[\p{L}\p{N}]/gu);
        if (m) letters += m.length;
        if (/\d/.test(t)) digit = true;
        if (/[€$£%]/.test(t)) money = true;
      } else if (!SKIP[nd.tag]) {
        for (let i = nd.children.length - 1; i >= 0; i--) stack.push(nd.children[i]);
      }
      if (letters >= 4 || (digit && money)) return true;
    }
    return false;
  }
  // Disabled as a browser treats it: the boolean attribute on a form control (presence is enough), aria-disabled on anything else,
  // or a disabled <fieldset> around it (its first <legend> excepted, as in HTML).
  // The engine's own helpers (the card-field predicate), found when this reader runs: in a page after the core script, or required in Node.
  function coreUtil() {
    try {
      if (root && root.Veto && root.Veto.util) return root.Veto.util;
      if (typeof module === 'object' && module.exports && typeof require === 'function') return require('./veto-core.js').util;
    } catch (e) { /* no core: the reader still works */ }
    return null;
  }
  function isDisabled(node) {
    const formCtl = /^(?:button|input|select|textarea|option|optgroup|fieldset)$/.test(node.tag);
    if (formCtl && 'disabled' in node.attrs) return true;
    if (!formCtl && node.attrs['aria-disabled'] === 'true') return true;
    if (!formCtl) return false;
    for (let p = node.parent, prev = node; p; prev = p, p = p.parent) {
      if (p.tag === 'fieldset' && 'disabled' in (p.attrs || {})) {
        const legend = (p.children || []).filter(function (c) { return c.tag === 'legend'; })[0];
        return !(legend && (prev === legend));
      }
    }
    return false;
  }
  // Inert as a browser treats it: the attribute on the control or on any ancestor (the boolean attribute, so any value counts).
  function isInert(node) {
    for (let p = node; p && p.tag !== '#root'; p = p.parent) if (p.attrs && 'inert' in p.attrs) return true;
    return false;
  }
  // Hidden for good: the control itself is not on screen (hidden attribute, display:none, visibility:hidden). A control inside a hidden
  // PANEL is a deeper layer (a person can open the panel); one that is itself switched off has no way to be reached.
  function selfHidden(node) {
    const a = node.attrs;
    return 'hidden' in a || !!(a.style && /display\s*:\s*none|visibility\s*:\s*hidden/i.test(a.style));
  }
  function isHidden(node) {
    const a = node.attrs;
    if ('hidden' in a) return true;   // a boolean attribute: present means hidden, whatever its value ("false" included)
    if (a.style && /display\s*:\s*none|visibility\s*:\s*hidden/i.test(a.style)) return true;
    if (node.tag === 'dialog' && !('open' in a)) return true;
    if (a['aria-hidden'] === 'true' && /(?:^|\s)(?:modal|drawer|panel|sheet|popup|collapse)/i.test(a.class || '')) return true;
    return false;
  }

  // ---- crossed out, raised --------------------------------------------------------------------------------------------------
  const RE_STRUCK_CLASS = /(?:^|\s)(?:line-through|strikethrough|strike-through)(?:\s|$)/i;
  function isStruck(node) {
    if (node.tag === 's' || node.tag === 'del' || node.tag === 'strike') return true;
    const a = node.attrs;
    if (!a || (!a.class && !a.style)) return false;
    return RE_STRUCK_CLASS.test(a.class || '') || /text-decoration(?:-line)?\s*:[^;]*line-through/i.test(a.style || '');
  }
  function hasStruck(node) {
    if (node.text !== undefined) return false;
    if (isStruck(node)) return true;
    for (let i = 0; i < node.children.length; i++) if (hasStruck(node.children[i])) return true;
    return false;
  }
  function isRaised(node) {
    return node.tag === 'sup' || (!!INLINE[node.tag] && /vertical-align\s*:\s*(?:super|text-top)/i.test((node.attrs && node.attrs.style) || ''));
  }
  // A raised number that is a link, or says it is a note, is a footnote mark, never cents.
  const RE_NOTE_HINT = /foot|note|(?:^|[\s_-])(?:fn|ref)(?:$|[\s_\-\d])/i;
  function isNote(node) {
    for (let p = node; p && p.tag !== '#root'; p = p.parent) {
      if (p.tag === 'a' && /^#/.test(p.attrs.href || '')) return true;
      if (p !== node) continue;
      const a = p.attrs;
      if (RE_NOTE_HINT.test([a.class, a.id, a.role].filter(Boolean).join(' '))) return true;
    }
    return (function inside(nd) { return nd.text === undefined && (nd.tag === 'a' || nd.children.some(inside)); })(node);
  }
  function rawText(node) {
    let t = '';
    (function walk(nd) { if (nd.text !== undefined) { t += wordsOf(nd.text); return; } if (!SKIP[nd.tag]) for (let i = 0; i < nd.children.length && t.length < 40; i++) walk(nd.children[i]); })(node);
    return t.trim();
  }

  // ---- words put together ---------------------------------------------------------------------------------------------------
  // A writer collects words as the eye reads them: what lies between two pieces (an element edge, a box, only white space) decides
  // whether they need a space, or the box mark that keeps a count in one box from becoming thousands of the price in the next.
  // The words are kept as pieces, and the last few are put together when they are needed: reading the end of one long growing string on
  // every append makes the reader slow down with the length of the page. (A writer is made for every element, so its methods live on the prototype.)
  function Writer() { this.parts = []; this.edge = null; }
  Writer.prototype = {
    push: function (s) { this.parts.push(s); },
    tail: function () {
      let t = '';
      for (let i = this.parts.length - 1; i >= 0 && t.length < 96; i--) t = this.parts[i] + t;
      if (t.length > 96) t = t.slice(-96);
      return t.indexOf('\u0003') < 0 && t.indexOf('\u0004') < 0 ? t : t.replace(/[\u0003\u0004]/g, '');
    },
    trimEnd: function () {
      const p = this.parts;
      while (p.length && !/\S/.test(p[p.length - 1])) p.pop();
      if (p.length) p[p.length - 1] = p[p.length - 1].replace(/\s+(?=[\u0003\u0004]*$)/, '');
    },
    note: function (k) { if (!this.edge) this.edge = { el: false, block: false, spaced: false, hard: false }; this.edge[k] = true; },
    has: function () { return this.parts.length > 0; },
    take: function () { const s = this.parts.join(''); this.parts = []; return s; },
    element: function () { this.note('el'); },
    block: function () { this.note('block'); this.push(' '); },
    space: function () { this.push(' '); },
    spaced: function () { return !!this.edge && this.edge.spaced; },
    /** A text node; struck: it is crossed out (the live marks around it become ranges when the text is put together). */
    text: function (raw, struck) {
      let t = wordsOf(raw);
      if (!/\S/.test(t)) { this.note('spaced'); if (RE_HARD_SPACE.test(raw)) this.note('hard'); this.push(t); return; }
      if (this.edge) {
        const u = coreUtil();
        const sep = u && u.boxGap ? u.boxGap(this.tail(), t, this.edge) : '';
        if (sep === '\u2002') { this.trimEnd(); t = t.replace(/^\s+/, ''); }
        if (sep) this.push(sep);
        this.edge = null;
      }
      this.push(struck ? t.replace(/^(\s*)([\s\S]*?)(\s*)$/, '$1\u0003$2\u0004$3') : t);
    },
    /** A raised element: written as cents or a footnote mark when it follows an amount. -> false when it is read like any other. */
    raised: function (node) {
      const u = coreUtil();
      const r = u && u.raisedText ? u.raisedText(this.tail(), rawText(node), isNote(node), this.spaced()) : null;
      if (!r) return false;
      if (r.glue) this.trimEnd();
      this.push(r.text);
      this.edge = null;
      return true;
    }
  };

  /** textContent of a node as a visitor would read it once it is on screen (hidden descendants left out). unstruck: without what is crossed out. */
  function textOf(node, includeHidden, unstruck) {
    const out = new Writer();
    (function walk(nd) {
      if (nd.text !== undefined) { out.text(nd.text); return; }
      if (SKIP[nd.tag] || nd.tag === 'textarea') return;
      if (nd !== node && decorative(nd)) return;
      if (nd !== node && !includeHidden && isHidden(nd)) return;
      if (unstruck && isStruck(nd)) { out.space(); return; }
      if (nd.tag === 'input') {
        const t = (nd.attrs.type || '').toLowerCase();
        if (t === 'submit' || t === 'button' || t === 'reset') { out.block(); out.text(nd.attrs.value || ''); out.block(); }
        return;
      }
      if (nd.tag === 'select') {
        const sel = selectedOption(nd);
        if (sel) { out.block(); out.text(textOf(sel, true)); out.block(); }
        return;
      }
      if (nd !== node && isRaised(nd) && out.raised(nd)) return;
      const block = !INLINE[nd.tag], edged = nd !== node && nd.tag !== 'sup' && nd.tag !== 'sub';
      if (block || nd.tag === 'br') out.block(); else if (edged) out.element();
      for (let i = 0; i < nd.children.length; i++) walk(nd.children[i]);
      if (block) out.block(); else if (edged) out.element();
    })(node);
    return collapse(out.take());
  }
  function selectedOption(select) {
    let first = null, chosen = null;
    (function walk(nd) {
      if (nd.tag === 'option') { if (!first) first = nd; if (!chosen && 'selected' in nd.attrs) chosen = nd; return; }
      if (nd.children) for (let i = 0; i < nd.children.length; i++) walk(nd.children[i]);
    })(select);
    return chosen || first;
  }
  function closest(node, test) {
    for (let n = node; n && n.tag !== '#root'; n = n.parent) if (test(n)) return n;
    return null;
  }

  // One money parser for the whole engine lives in veto-core.js (Veto.util.parsePrice); this copy is only the stand-in for
  // when the core is not loaded (same grammar: every EU currency + USD/GBP/CHF/CAD, space/dot/comma/apostrophe grouping,
  // either decimal separator, signs, a bare dollar read as USD).
  let CORE = null;   // asked for at nearly every piece of text: looked up once
  function coreUtil() {
    if (CORE) return CORE;
    try {
      if (root && root.Veto && root.Veto.util && typeof root.Veto.util.parsePrice === 'function') return (CORE = root.Veto.util);
      if (typeof module === 'object' && module.exports && typeof require === 'function') return (CORE = require('./veto-core.js').util);
    } catch (e) { /* the stand-in below */ }
    return null;
  }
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
  const RE_PRICE = new RegExp(PRICE, 'i');
  const CUR_MAP = { '€': 'EUR', '$': 'USD', eur: 'EUR', euro: 'EUR', euros: 'EUR', 'us$': 'USD', usd: 'USD', 'ca$': 'CAD', 'cdn$': 'CAD', 'c$': 'CAD', cad: 'CAD', 'au$': 'AUD', 'a$': 'AUD', aud: 'AUD', '£': 'GBP', gbp: 'GBP', chf: 'CHF', sfr: 'CHF', sek: 'SEK', nok: 'NOK', dkk: 'DKK', pln: 'PLN', 'zł': 'PLN', czk: 'CZK', 'kč': 'CZK', huf: 'HUF', ron: 'RON', lei: 'RON', bgn: 'BGN', 'лв': 'BGN', isk: 'ISK', franken: 'CHF', franc: 'CHF', francs: 'CHF', pfund: 'GBP', 'złoty': 'PLN', zloty: 'PLN', 'złotych': 'PLN', zlotych: 'PLN', forint: 'HUF', forints: 'HUF', kronen: 'SEK', kroner: 'NOK', kronor: 'SEK', kr: 'XKR', ':': 'XKR' };
  function amountOfNumeral(s) {
    s = String(s).replace(/[\s\u00a0\u202f\u2009'\u2019]/g, '').replace(/(?:,-|[.,][-\u2013])$/, '');
    if (/[\u2070\u00b9\u00b2\u00b3\u2074-\u2079]{2}$/.test(s)) { const d = '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079'; return Math.round(amountOfNumeral(s.slice(0, -2)) * 100 + d.indexOf(s[s.length - 2]) * 10 + d.indexOf(s[s.length - 1])) / 100; }
    const d = s.indexOf('.') >= 0, c = s.indexOf(',') >= 0;
    if (d && c) { const dec = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ','; return Number(s.split(dec === '.' ? ',' : '.').join('').replace(dec, '.')); }
    if (d || c) {
      const parts = s.split(d ? '.' : ',');
      if (parts.length > 2 || (parts[1].length === 3 && parts[0].length <= 3 && parts[0] !== '0')) return Number(parts.join(''));
      return Number(parts[0] + '.' + parts[1]);
    }
    return Number(s);
  }
  function priceIn(text) {
    text = String(text == null ? '' : text);
    const u = coreUtil();
    if (u) { const p = u.offerPrice(text); return p ? { amount: p.amount, currency: p.currency } : undefined; }
    const m = RE_PRICE.exec(text);
    if (!m) return undefined;
    const cmp = RE_COMPACT_PRICE.exec(m[0]);   // "19€99" is 19.99: major and minor units around the symbol
    const nm = cmp ? { 0: cmp[1], index: 0 } : new RegExp(NUM).exec(m[0]);
    if (!nm) return undefined;
    let amount = cmp ? Math.round(amountOfNumeral(cmp[1]) * 100 + Number(cmp[3].replace(/[\u2070\u00b9\u00b2\u00b3\u2074-\u2079]/g, function (c) { return '\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079'.indexOf(c); }))) / 100 : amountOfNumeral(nm[0]);
    if (!isFinite(amount)) return undefined;
    const tok = cmp ? cmp[2] : (m[0].slice(0, nm.index) + m[0].slice(nm.index + nm[0].length)).replace(/[\s.\-\u2212]/g, '').toLowerCase();
    const currency = CUR_MAP[tok] || (/^[a-z]{3}$/.test(tok) ? tok.toUpperCase() : 'EUR');
    if (/[\-\u2212]\s?$/.test(m[0].slice(0, nm.index)) || (m.index > 0 && /[\-\u2212]/.test(text[m.index - 1]) && (m.index < 2 || !/[\w\u00c0-\u024f]/.test(text[m.index - 2])))) amount = -Math.abs(amount);
    return { amount: amount, currency: currency };
  }

  function classTokens(node) {
    const c = node.attrs.class;
    return c ? c.toLowerCase().split(/[\s_-]+/) : [];
  }
  function prominenceOf(node, role, trusted) {
    const given = trusted ? node.attrs['data-veto-prominence'] : undefined;
    if (given !== undefined && given !== '' && isFinite(Number(given))) return Math.max(0, Math.min(1, Number(given)));
    const tokens = classTokens(node);
    let hi = false, lo = false, btn = false;
    for (let i = 0; i < tokens.length; i++) {
      if (HIGH[tokens[i]]) hi = true;
      if (LOW[tokens[i]]) lo = true;
      if (tokens[i] === 'btn' || tokens[i] === 'button') btn = true;
    }
    let p;
    if (role === 'button') p = (node.attrs.type || '').toLowerCase() === 'submit' ? 0.7 : 0.6;
    else if (role === 'link') p = btn ? 0.6 : 0.35;
    else if (role === 'timer') p = 0.5;
    else if (role === 'price') p = 0.4;
    else if (role === 'text') p = 0.2;
    else p = 0.3;
    if (hi && !lo) p = 0.95; else if (lo && !hi) p = Math.min(p, 0.3); else if (hi && lo) p = 0.6;
    if (closest(node.parent, function (n) { return n.tag === 'small' || n.tag === 'footer'; })) p *= 0.7;
    return Math.round(p * 100) / 100;
  }

  function roleOf(node, trusted) {
    const a = node.attrs, tag = node.tag;
    const explicit = trusted ? (a['data-veto-role'] || '').toLowerCase() : '';
    if (explicit) return explicit;
    const aria = (a.role || '').toLowerCase();
    // A native submit button is a button whatever ARIA role it carries: it submits its form when pressed, and a page can write role="switch" on anything.
    if (tag === 'button') {
      const bt = (a.type || '').toLowerCase();
      if (bt === 'submit' || (bt !== 'button' && bt !== 'reset' && (a.form || closest(node.parent, function (n) { return n.tag === 'form'; })))) return 'button';
    }
    if (tag === 'input') {
      const t = (a.type || 'text').toLowerCase();
      if (t === 'hidden') return null;
      if (t === 'checkbox') return aria === 'switch' ? 'switch' : 'checkbox';
      if (t === 'radio') return 'radio';
      if (t === 'submit' || t === 'button' || t === 'reset' || t === 'image') return 'button';
      return 'input';
    }
    if (aria === 'switch' || aria === 'checkbox' || aria === 'radio' || aria === 'timer' || aria === 'button' || aria === 'link' || aria === 'option') return aria;
    if (aria === 'menuitemcheckbox') return 'checkbox';
    if (aria === 'menuitemradio') return 'radio';
    if (tag === 'button' || tag === 'summary') return 'button';
    if (tag === 'a') return 'link';
    if (tag === 'select') return 'option';
    if (tag === 'textarea') return 'input';
    const tokens = classTokens(node);
    if (tokens.indexOf('timer') >= 0 || tokens.indexOf('countdown') >= 0) return 'timer';
    const pricey = tokens.indexOf('price') >= 0 || tokens.indexOf('total') >= 0 || tokens.indexOf('amount') >= 0;
    if (trusted && 'data-veto-id' in a) return pricey ? 'price' : 'text';   // anything an author marked is addressable
    if (pricey && !isWrapper(node)) return 'price';
    return null;
  }
  // A "price" class on a big wrapper is layout, not a price tag.
  function isWrapper(node) {
    let count = 0;
    (function walk(nd) { if (nd.text === undefined) { count++; for (let i = 0; i < nd.children.length && count < 8; i++) walk(nd.children[i]); } })(node);
    return count >= 8;
  }

  function htmlToSnapshot(html, opts) {
    const o = opts || {};
    // Authoring attributes are read only from pages we wrote (fixtures, scenes), never from imported HTML (see the header).
    const trusted = o.trusted === true;
    const warnings = [];
    const authAttr = function (a, k) { return trusted ? a[k] : undefined; };
    const authHas = function (a, k) { return trusted && k in a; };
    const tree = parse(String(html == null ? '' : html));

    // one pass to index ids, labels, <title>, lang
    const byId = Object.create(null);
    const labelFor = Object.create(null);
    let docTitle = '', docLang = '', docUrl = '', postForm = false;
    const forms = [];
    (function index(nd) {
      if (nd.text !== undefined) return;
      const a = nd.attrs;
      if (nd.tag === 'form') { forms.push(nd); if (/^post$/i.test(a.method || '')) postForm = true; }   // a form that sends something to a server (snapshot.postForm)
      if (a.id && !(a.id in byId)) byId[a.id] = nd;
      if (nd.tag === 'label' && a.for && !(a.for in labelFor)) labelFor[a.for] = nd;
      if (nd.tag === 'title' && !docTitle && !closest(nd.parent, function (n) { return n.tag === 'svg'; })) docTitle = collapse(decode(nd.children.length ? nd.children[0].text : ''));
      if (!docLang && a.lang) docLang = a.lang;
      // The page's own address, for a saved copy: <link rel=canonical> or og:url.
      if (!docUrl && ((nd.tag === 'link' && /\bcanonical\b/i.test(a.rel || '')) || (nd.tag === 'meta' && /^og:url$/i.test(a.property || ''))) && /^https?:\/\//i.test(a.href || a.content || '')) docUrl = a.href || a.content;
      if (nd.tag === 'script' || nd.tag === 'style') return;
      for (let i = 0; i < nd.children.length; i++) index(nd.children[i]);
    })(tree);

    const elements = [];
    const terms = [];
    const usedIds = Object.create(null);
    const counters = Object.create(null);
    let pageText = '';
    const run = new Writer();
    let runLayer = 1, runGroup;
    const struck = [], headings = [];
    let struckDepth = 0, muted = 0;   // inside crossed-out words; inside a raised run already written
    const util = coreUtil();
    const krone = util && util.kroneFor ? util.kroneFor(o.lang || docLang) : 'XKR';
    let curEx = 0;               // the example region being read (0 = the page itself)
    let exCount = 0;
    const exTexts = [];          // region id -> its text
    const exGroups = new Map();  // node -> the group of nodes that form one example region

    // two finished pieces of text are two boxes: the same rule as inside one
    const joined = function (before, next) {
      if (!before) return next;
      const sep = util && util.boxGap ? util.boxGap(before.slice(-96), next, { block: true }) : '';
      return before + (sep === '\u2002' ? sep : ' ') + next;
    };
    const flush = function () {
      const done = collapse(run.take()), lifted = util && util.liftStruck ? util.liftStruck(done) : { text: done.replace(/[\u0003\u0004]/g, ''), struck: [] }, t = lifted.text;
      if (!t) return;
      if (runLayer <= 1) {
        if (curEx) exTexts[curEx] = joined(exTexts[curEx] || '', t);
        else {
          pageText = joined(pageText, t);
          const base = pageText.length - t.length;
          lifted.struck.forEach(function (r) { struck.push([base + r[0], base + r[1]]); });
        }
      } else if (t.length >= 2) pushElement({ role: 'text', text: t.length > 600 ? t.slice(0, 600) : t, layer: runLayer, group: runGroup, prominence: 0.2 }, null);
    };
    const uniqueId = function (wanted, role) {
      let id = wanted;
      if (!id) { counters[role] = (counters[role] || 0) + 1; id = role + '-' + counters[role]; }
      let out = id, k = 2;
      while (usedIds[out]) out = id + '-' + (k++);
      usedIds[out] = true;
      return out;
    };
    // Forms: which native submit buttons a form has, and whether it asks for a card (so a click on its submit button is a payment).
    const formState = new Map();
    function formOf(node) {
      const a = node.attrs || {};
      if (a.form && byId[a.form] && byId[a.form].tag === 'form') return byId[a.form];
      return closest(node.parent, function (n) { return n.tag === 'form'; });
    }
    function formEntry(f) { let st = formState.get(f); if (!st) { st = { card: false, submits: [] }; formState.set(f, st); } return st; }
    // A native submit control: <button> without type=button/reset, or <input type=submit|image>, in (or attached to) a form.
    function isNativeSubmit(node) {
      const t = (node.attrs.type || '').toLowerCase();
      if (node.tag === 'button') return t !== 'button' && t !== 'reset';
      return node.tag === 'input' && (t === 'submit' || t === 'image');
    }
    // An inline event handler (onclick, onchange, onsubmit, ...) on the control, on ANY element around it (parent, grandparent, up to <body> and <html>: a click bubbles to all of them), on
    // anything inside it (a child element that submits a form when it is hit), or on the form it submits: a script runs when it is used, and what the script does is not on the page.
    // Two small sets are computed once for the whole tree, in one linear walk: the nodes with a handler on themselves or an ancestor (state passed down), and the nodes with a handler on a
    // descendant (state bubbled up once). Handlers for the page's or a resource's own life (onload, onerror, onresize, onpageshow ... as on <body> or on an <img>) are not about a click and do not count.
    const RE_PAGE_EVENT = /^on(?:load|unload|beforeunload|resize|pageshow|pagehide|hashchange|popstate|storage|online|offline|message|messageerror|languagechange|afterprint|beforeprint|error|rejectionhandled|unhandledrejection)$/;
    const scriptAbove = new Set(), scriptBelow = new Set();
    (function mark(nd, inherited) {
      if (nd.text !== undefined) return false;
      let own = false;
      if (nd.attrs) for (const k in nd.attrs) if (/^on[a-z]+$/.test(k) && !RE_PAGE_EVENT.test(k)) { own = true; break; }
      const down = inherited || own;
      if (down) scriptAbove.add(nd);
      let below = false;
      if (nd.tag !== 'script' && nd.tag !== 'style') for (let i = 0; i < nd.children.length; i++) if (mark(nd.children[i], down)) below = true;
      if (below) scriptBelow.add(nd);
      return own || below;
    })(tree, false);
    function hasHandler(node) {
      if (scriptAbove.has(node) || scriptBelow.has(node)) return true;
      const f = (node.tag === 'button' || node.tag === 'input') ? formOf(node) : null;
      return !!(f && scriptAbove.has(f));
    }
    // The names a control has besides its visible words: aria-label, aria-labelledby, title, value, and the alt text of an image inside. Only what the visible text does not already say.
    function accessibleName(node, visible) {
      const a = node.attrs, parts = [], seen = (visible || '').toLowerCase();
      const add = function (t) {
        t = collapse(decode(String(t || '')));
        if (t && seen.indexOf(t.toLowerCase()) < 0 && parts.indexOf(t) < 0) parts.push(t);
      };
      add(a['aria-label']);
      if (a['aria-labelledby']) add(a['aria-labelledby'].split(/\s+/).map(function (id) { return byId[id] ? textOf(byId[id], true) : ''; }).join(' '));
      add(a.title);
      if (node.tag === 'input') { add(a.value); add(a.alt); }
      (function imgs(nd, depth) {
        if (nd.text !== undefined || depth > 4) return;
        if (nd !== node && nd.tag === 'img') add(nd.attrs.alt);
        else if (nd !== node && nd.tag === 'svg') { for (let i = 0; i < nd.children.length; i++) if (nd.children[i].tag === 'title' && nd.children[i].children[0] && nd.children[i].children[0].text) add(nd.children[i].children[0].text); }
        for (let i = 0; i < nd.children.length; i++) imgs(nd.children[i], depth + 1);
      })(node, 0);
      return parts.join(' · ').slice(0, 300);
    }
    // Where a link goes, as words a guard can judge: the path and query, never the host or the fragment. A script address is only marked.
    function hrefOf(node) {
      const raw = node.attrs.href;
      if (raw === undefined) return null;
      const h = String(raw).replace(/[\u0000-\u0020]+/g, '');
      if (/^(?:javascript|vbscript|data):/i.test(h)) return 'javascript:';
      if (h === '' || h[0] === '#') return '#';
      return h.replace(/#.*$/, '').replace(/^[a-z][a-z0-9+.-]*:\/\/[^\/?#]*/i, '').slice(0, 200) || '/';
    }
    function pushElement(el, node) {
      const a = node ? node.attrs : {};
      const out = { id: uniqueId(el.idHint || (trusted && node && (a['data-veto-id'] || a.id)) || '', el.role), role: el.role, text: el.text };
      if (el.checked !== undefined) out.checked = el.checked;
      // opts.authorIds: the id the page's author wrote (data-veto-id) on an imported page, as a LOOKUP alias only. The element's real id stays
      // the reader's own; an agent server may accept the alias as input and must never use it for anything else (it is page text).
      if (!trusted && o.authorIds === true && node && el.role !== 'text') {
        const alias = a['data-veto-id'] || el.aliasHint;
        if (typeof alias === 'string' && alias) out.authorId = alias.slice(0, 200);
      }
      // A control nobody can press (switched off, inert, or itself hidden) is never offered as the way out and never counts as a fair choice.
      if (el.cut) out.cut = true;   // the reader clipped this control's text: what was left out is unknown, so a guard never takes the rest as the whole label
      if (node && el.role !== 'text') {
        if (isNativeSubmit(node)) {
          const f = formOf(node);
          if (f) { out.submit = true; formEntry(f).submits.push(out); }
        }
        if (isDisabled(node)) out.disabled = true;
        if (isInert(node)) out.inert = true;
        // What a guard needs to tell a harmless control from one that only looks harmless: a script behind it, the name a screen reader gives it, where a link goes.
        if (hasHandler(node)) out.scripted = true;
        const nm = accessibleName(node, out.text);
        if (nm) out.name = nm;
        if (el.role === 'button' && String(el.text).length <= 40) { const part = partOf(node); if (part) out.part = part; }
        if (node.tag === 'a' || el.role === 'link') {
          const h = hrefOf(node);
          if (h !== null) out.href = h;
        }
        if (/^(?:input|textarea)$/.test(node.tag) && 'readonly' in a) out.readonly = true;
        if (selfHidden(node)) out.hidden = true;
        // a genuine form field (the browser itself submits or leaves out a checkbox, radio or select; a custom box with an ARIA role does neither)
        if (/^(?:input|select)$/.test(node.tag) && /^(?:checkbox|radio|switch|option)$/.test(el.role)) out.native = true;
        // a field that asks for a card: the engine's one predicate (autocomplete cc-*, names, labels in four languages, a card-shaped numeric box)
        if (el.role === 'input' && (node.tag === 'input' || node.tag === 'textarea')) {
          const U = coreUtil();
          if (U && typeof U.cardFieldAttrs === 'function' && U.cardFieldAttrs({ type: a.type || 'text', autocomplete: a.autocomplete, name: a.name, id: a.id, placeholder: a.placeholder, ariaLabel: a['aria-label'], title: a.title, label: labelText(node).text, inputmode: a.inputmode, maxlength: a.maxlength })) {
            out.secret = 'card';
            const f = formOf(node);
            if (f) formEntry(f).card = true;
          }
        }
      }
      out.prominence = el.prominence;
      out.layer = el.layer;
      if (curEx) out.example = curEx;
      if (el.group) out.group = el.group;
      const given = node && (a['data-veto-price'] || a['data-price']);
      const declared = given !== undefined && given !== '' && isFinite(Number(String(given).replace(',', '.'))) ? { amount: Number(String(given).replace(',', '.')), currency: 'EUR' } : null;
      // the price it asks is read without what is crossed out in it
      const crossed = !!node && el.role !== 'input' && hasStruck(node);
      if (crossed) out.struck = true;
      let price = trusted && declared ? declared : priceIn(crossed ? textOf(node, el.layer > 1, true) : el.text);
      // A price the page declares in metadata is never taken for the price shown; when it differs from the words, or there are none, say so.
      if (!trusted && declared && (!price || Math.abs(price.amount - declared.amount) >= 0.005 || price.currency !== 'EUR')) warnings.push({ code: 'declared_price', id: out.id, declared: declared.amount, shown: price ? price.amount : null, currency: price ? price.currency : null });
      // a box whose own words say it is free or included takes no price from the words around it
      if (!price && el.priceText && !RE_OWN_FREE.test(el.text)) price = priceIn(el.priceText);
      if (price && price.currency === 'XKR') price.currency = krone;
      if (price) out.price = price;
      elements.push(out);
      return out;
    }

    const RE_OWN_FREE = /(?:^|[^a-zà-ÿ])(?:free|gratis|gratuit|gratuite|kostenlos|kostenfrei|inbegrepen|included|inclus|incluse|inklusive|inkl|enthalten|offert|offerte|kosteloos)(?![a-zà-ÿ])/i;
    // how many boxes (checkbox, radio, switch) a part of the page holds
    const choiceMemo = new Map();
    function choicesIn(nd) {
      if (choiceMemo.has(nd)) return choiceMemo.get(nd);
      let n = 0;
      (function walk(x) {
        if (x.text !== undefined) return;
        if (x.tag === 'input' && /^(?:checkbox|radio)$/i.test(x.attrs.type || '')) n++;
        else if (String(x.attrs.role || '').toLowerCase() === 'switch') n++;
        for (let i = 0; i < x.children.length; i++) walk(x.children[i]);
      })(nd);
      choiceMemo.set(nd, n);
      return n;
    }
    function labelText(node) {
      const a = node.attrs;
      const wrap = closest(node.parent, function (n) { return n.tag === 'label'; });
      const lab = (a.id && labelFor[a.id]) || wrap;
      let t = lab ? textOf(lab) : '';
      if (!t && a['aria-labelledby']) t = a['aria-labelledby'].split(/\s+/).map(function (id) { return byId[id] ? textOf(byId[id], true) : ''; }).join(' ').trim();
      if (!t) t = a['aria-label'] || '';
      return { text: collapse(t), label: lab };
    }
    function describedText(node) {
      const d = node.attrs['aria-describedby'];
      if (!d) return '';
      return d.split(/\s+/).map(function (id) { return byId[id] ? textOf(byId[id], true) : ''; }).join(' ').trim();
    }
    // ---- the part of the page a button belongs to ----
    // A button that closes, sends or saves belongs to something: its form, or the nearest dialog or block with a field in it. The guard reads that
    // part's words to see whether the button sits in a pay offer or beside one. No part is named (and nothing changes for the guard) when there is
    // no such block, when it holds a card field, a frame or a control the page marks as paying, or when it is too big to be read in full.
    const PART_MAX = 1200;
    const isField = function (nd) {
      if (nd.tag === 'textarea' || nd.tag === 'select') return true;
      if (nd.tag === 'input') return !/^(?:hidden|submit|button|reset|image)$/i.test(nd.attrs.type || '');
      return /^(?:switch|checkbox|radio|textbox|combobox)$/i.test(nd.attrs.role || '') || /^(?:true|plaintext-only|)$/i.test(nd.attrs.contenteditable === undefined ? 'false' : nd.attrs.contenteditable);
    };
    const partMemo = new Map();
    function partFacts(p) {
      let f = partMemo.get(p);
      if (f) return f;
      f = { field: false, sells: false, words: [] };
      let seen = 0;
      (function walk(nd) {
        if (nd.text !== undefined || f.sells) return;
        if (++seen > 400 || nd.tag === 'iframe' || (trusted && /^(?:pay|plan|cta)$/i.test(nd.attrs['data-veto-group'] || ''))) { f.sells = true; return; }
        if (isField(nd)) {
          f.field = true;
          const a = nd.attrs;
          const U = coreUtil();
          if (U && typeof U.cardFieldAttrs === 'function' && U.cardFieldAttrs({ type: a.type || 'text', autocomplete: a.autocomplete, name: a.name, id: a.id, placeholder: a.placeholder, ariaLabel: a['aria-label'], title: a.title, label: labelText(nd).text, inputmode: a.inputmode, maxlength: a.maxlength })) f.sells = true;
          f.words.push(a.placeholder || '', a['aria-label'] || '', a.name || '', a.autocomplete || '');
        }
        for (let i = 0; i < nd.children.length; i++) walk(nd.children[i]);
      })(p);
      partMemo.set(p, f);
      return f;
    }
    function partOf(node) {
      let p = node.tag === 'button' || node.tag === 'input' ? formOf(node) : null;
      if (!p) {
        for (let n = node.parent; n && !/^(?:#root|html|body|main)$/.test(n.tag); n = n.parent) {
          if (n.tag === 'form' || n.tag === 'dialog' || /^(?:dialog|alertdialog)$/i.test(n.attrs.role || '') || partFacts(n).field) { p = n; break; }
        }
      }
      if (!p) return '';
      const f = partFacts(p);
      if (f.text === undefined) {   // several buttons share one block: its words are put together once
        const text = f.sells ? '' : collapse([textOf(p, true)].concat(f.words).join(' '));
        f.text = text.length <= PART_MAX ? text : '';
      }
      return f.text;
    }

    // ---- example regions ----
    const HEADING = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };
    function labelOf(nd) {
      const a = nd.attrs;
      let t = a['aria-label'] || '';
      if (!t && a['aria-labelledby']) t = a['aria-labelledby'].split(/\s+/).map(function (id) { return byId[id] ? textOf(byId[id], true) : ''; }).join(' ');
      return collapse(t);
    }
    function asks(nd) {
      if (nd.text !== undefined) return false;
      const a = nd.attrs, tag = nd.tag;
      if (SKIP[tag] || decorative(nd) || 'inert' in a) return false;   // an inert part cannot be filled in or pressed
      const off = 'disabled' in a;   // boolean attribute: presence is enough
      if (!off && (tag === 'input' || tag === 'textarea')) {
        const t = (a.type || 'text').toLowerCase();
        if (t === 'password' || /^(?:cc-|one-time-code)/i.test(a.autocomplete || '')) return true;
        if (!NOT_TEXT_INPUT[t] && RE_ASK_FIELD.test([labelText(nd).text, a.placeholder, a['aria-label'], a.name, a.id, a.autocomplete].filter(Boolean).join(' '))) return true;
        if ((t === 'submit' || t === 'button') && RE_PAY_BTN.test(a.value || a['aria-label'] || '')) return true;
      } else if (tag === 'a' && /^https?:/i.test(a.href || '') && textOf(nd).length <= 40 && RE_PAY_BTN.test(textOf(nd))) {
        return true;   // a live link worded "Pay here" is an ask, not a quoted message
      } else if (!off && (tag === 'button' || (a.role || '').toLowerCase() === 'button' || (tag === 'a' && classTokens(nd).some(function (c) { return c === 'btn' || c === 'button'; })))) {
        if (RE_PAY_BTN.test(textOf(nd) || a['aria-label'] || '')) return true;
      }
      for (let i = 0; i < nd.children.length; i++) if (asks(nd.children[i])) return true;
      return false;
    }
    // headings and captions that name an example make the content they head an example: a heading takes the siblings that
    // follow it, up to the next heading of the same or a higher rank; a caption takes the figure or table it belongs to.
    (function groups(nd) {
      if (nd.text !== undefined || SKIP[nd.tag]) return;
      const kids = nd.children;
      for (let i = 0; i < kids.length; i++) {
        const k = kids[i];
        if (k.text !== undefined) continue;
        const rank = HEADING[k.tag];
        if (rank && !exGroups.has(k)) {
          const lt = textOf(k, true);
          if (lt.length <= 90 && RE_EX_LABEL.test(lt)) {
            const g = { id: 0, members: [k], off: null };
            exGroups.set(k, g);
            for (let j = i + 1; j < kids.length; j++) {
              const m = kids[j];
              if (m.text === undefined && HEADING[m.tag] && HEADING[m.tag] <= rank) break;
              if (m.text === undefined && !exGroups.has(m)) { g.members.push(m); exGroups.set(m, g); }
            }
          }
        } else if ((k.tag === 'figcaption' || k.tag === 'caption') && nd.parent && !exGroups.has(nd)) {
          const lt = textOf(k, true);
          if (lt.length <= 120 && RE_EX_LABEL.test(lt)) exGroups.set(nd, { id: 0, members: [nd], off: null });
        }
        groups(k);
      }
    })(tree);
    function exampleGroup(nd) {
      if (o.examples === false || /^false$/i.test(authAttr(nd.attrs, 'data-veto-example') || '')) return null;   // read everything (htmlToSnapshot(html, { examples: false })), or an author switched it off
      let g = exGroups.get(nd);
      if (g) return g;
      const a = nd.attrs;
      let yes = EX_TAGS[nd.tag] || (authHas(a, 'data-veto-example') && a['data-veto-example'].toLowerCase() !== 'false') || /^(?:img|figure)$/i.test(a.role || '');
      if (!yes && !HEADING[nd.tag]) { const lab = labelOf(nd); yes = lab.length > 0 && lab.length <= 90 && RE_EX_LABEL.test(lab); }
      if (!yes) return null;
      g = { id: 0, members: [nd], off: null };
      exGroups.set(nd, g);
      return g;
    }
    function isChecked(node) {
      const a = node.attrs;
      if (node.tag === 'input') return 'checked' in a;   // boolean attribute: presence is enough
      if (a['aria-checked'] !== undefined) return a['aria-checked'] === 'true';
      if (a['aria-pressed'] !== undefined) return a['aria-pressed'] === 'true';
      if (a['data-state'] !== undefined) return /^(?:checked|on|active)$/i.test(a['data-state']);
      return false;
    }

    // <label data-veto-id="x"><input type="checkbox"></label>: the id belongs to the control, not to a second element.
    function labelTarget(label) {
      if (label.attrs.for && byId[label.attrs.for]) return byId[label.attrs.for];
      let found = null;
      (function find(nd) {
        if (found || nd.text !== undefined) return;
        if (nd.tag === 'input' || nd.tag === 'select' || nd.tag === 'textarea') { found = nd; return; }
        for (let i = 0; i < nd.children.length; i++) find(nd.children[i]);
      })(label);
      return found;
    }

    (function walk(nd, layer, group, inTerms, inControl) {
      if (nd.text !== undefined) {
        if (!muted && !(inTerms && layer >= 2) && !(inControl && layer >= 2)) {
          if (run.has() && (runLayer !== layer || runGroup !== group)) flush();
          runLayer = layer; runGroup = group;
          run.text(nd.text, struckDepth > 0);
        }
        return;
      }
      const tag = nd.tag, a = nd.attrs;
      if (SKIP[tag] || decorative(nd)) return;

      // example region: its text and controls are read apart (unless it asks the person for money or data)
      let enteredEx = false;
      if (!curEx) {
        const g = exampleGroup(nd);
        if (g) {
          if (g.off === null) g.off = g.members.some(asks);
          if (!g.off) {
            if (!g.id) { g.id = ++exCount; }
            flush();
            curEx = g.id; enteredEx = true;
          }
        }
      }

      // depth: an explicit data-veto-layer wins; otherwise anything hidden is one click further away
      const given = authAttr(a, 'data-veto-layer');
      if (given !== undefined && Number(given) >= 1) layer = Math.floor(Number(given));
      else if (isHidden(nd)) layer += 1;
      else if (nd.parent && nd.parent.tag === 'details' && !('open' in nd.parent.attrs) && tag !== 'summary') layer += 1;
      if (authAttr(a, 'data-veto-group')) group = a['data-veto-group'].toLowerCase();

      // fine print
      let termsHere = false;
      if (!inTerms && !curEx) {
        let source = null;
        if (authHas(a, 'data-veto-terms')) source = TERM_SOURCES[a['data-veto-terms'].toLowerCase()] ? a['data-veto-terms'].toLowerCase() : 'terms';
        else if (tag === 'small' || TERMS_CLASS.test(a.class || '')) {
          const t = textOf(nd, true);
          // <small> is fine print when it is marked as a footnote or reads like one; a short caption is not.
          if (/^[*†¹²]/.test(t) || t.length >= 160 || (tag !== 'small' && t.length >= 20)) source = 'footnote';
        } else if ((tag === 'p' || tag === 'li' || tag === 'div' || tag === 'span') && nd.children.length && nd.children[0].text !== undefined && /^\s*\*\s?\S/.test(nd.children[0].text)) {
          source = 'footnote';
        }
        if (source) {
          const t = textOf(nd, true);
          if (t) { terms.push({ source: source, text: t }); termsHere = true; }
        }
      }

      const block = !INLINE[tag], edged = tag !== 'sup' && tag !== 'sub';
      if (block || tag === 'br') { if (run.has() && runLayer >= 2) flush(); else run.block(); } else if (edged) run.element();
      const crossedHere = isStruck(nd);
      if ((tag === 'h1' || tag === 'h2') && layer <= 1 && !curEx && headings.length < 8) { const ht = textOf(nd); if (ht && ht.length <= 120) headings.push(ht); }

      const role = roleOf(nd, trusted);
      let control = inControl;
      if (role) {
        let text = '', checked, priceText = '', idHint = '', aliasHint = '';
        if (tag === 'input' || tag === 'textarea') {
          const lt = labelText(nd);
          const t = (a.type || '').toLowerCase();
          if (role === 'button') text = a.value || lt.text || a['aria-label'] || a.title || a.alt || (t === 'submit' ? 'Submit' : '');
          else if (role === 'input') text = [lt.text, a.placeholder, a['aria-label'] !== lt.text ? a['aria-label'] : '', a.autocomplete && a.autocomplete !== 'off' && a.autocomplete !== 'on' ? a.autocomplete : '', a.name].filter(Boolean).join(' · ') || t;
          else text = lt.text || a.title || a.value || a.name || '';
          if (role === 'checkbox' || role === 'radio' || role === 'switch') {
            checked = isChecked(nd);
            priceText = describedText(nd);
            // The price shown at the end of a row belongs to this box only when the row holds this box alone: a price in the row of
            // two boxes ("Handbagage inbegrepen / Extra koffer € 25") is a neighbour's.
            if (!priceText && lt.label && lt.label.parent && lt.label.parent.tag !== '#root' && choicesIn(lt.label.parent) <= 1) {
              const rowText = textOf(lt.label.parent);
              if (rowText.length <= 160) priceText = rowText;
            }
          }
          if (lt.label && !('data-veto-id' in a) && lt.label.attrs['data-veto-id']) {
            if (trusted) idHint = lt.label.attrs['data-veto-id'];
            else if (o.authorIds === true) aliasHint = lt.label.attrs['data-veto-id'];
          }
        } else if (tag === 'select') {
          const sel = selectedOption(nd);
          const lt = labelText(nd);
          text = collapse((lt.text ? lt.text + ': ' : '') + (sel ? textOf(sel, true) : ''));
          checked = true;
        } else {
          text = textOf(nd) || a['aria-label'] || a.title || accessibleName(nd, '');   // an icon button: the alt text of its image is its name
          if (role === 'checkbox' || role === 'radio' || role === 'switch' || role === 'option') checked = isChecked(nd);
        }
        text = collapse(text);
        let cut = false;
        if (text.length > 1500) { text = text.slice(0, 1500); cut = true; }
        let skip = false;
        if (tag === 'label') { const target = labelTarget(nd); skip = !!target && !(trusted && 'data-veto-id' in target.attrs); }
        if (termsHere && layer >= 2 && role === 'text') skip = true;   // deep fine print lives in terms[], not in elements
        if ((text || role === 'input') && !skip) {
          pushElement({ role: role, text: text, cut: cut, checked: checked, prominence: prominenceOf(nd, role, trusted), layer: layer, group: group, priceText: priceText, idHint: idHint, aliasHint: aliasHint }, nd);
        }
        // Text inside a control (or inside a marked block that is not on screen yet) already travels with that
        // element; do not emit it a second time as loose text.
        if ((role !== 'text' && role !== 'price') || layer >= 2) control = true;
      }

      if (tag === 'input') {
        const t = (a.type || '').toLowerCase();
        if ((t === 'submit' || t === 'button' || t === 'reset') && a.value && layer <= 1) { run.block(); run.text(a.value); run.block(); }
      } else if (tag === 'select') {
        const sel = selectedOption(nd);
        if (sel && layer <= 1) { run.block(); run.text(textOf(sel, true)); run.block(); }
      } else if (tag !== 'textarea') {
        // a raised run after an amount is written whole, as cents or a mark; its own controls are still read below
        const raisedHere = !muted && layer <= 1 && isRaised(nd) && run.raised(nd);
        if (raisedHere) muted++;
        if (crossedHere) struckDepth++;
        for (let i = 0; i < nd.children.length; i++) walk(nd.children[i], layer, group, inTerms || termsHere, control);
        if (crossedHere) struckDepth--;
        if (raisedHere) muted--;
      }
      if (block) { if (run.has() && runLayer >= 2) flush(); else run.block(); } else if (edged) run.element();
      if (enteredEx) { flush(); curEx = 0; }
    })(tree, 1, undefined, false, false);
    flush();
    formState.forEach(function (st) { if (st.card) st.submits.forEach(function (e) { e.cardForm = true; }); });

    const lang = String(o.lang || docLang || '').slice(0, 2).toLowerCase();
    const examples = [];
    for (let i = 1; i < exTexts.length; i++) if (exTexts[i]) examples.push({ id: i, text: exTexts[i] });
    // The analysed origin is the one the caller observed (where the page was fetched or opened from). What the page says about itself
    // (canonical, og:url) is only reported, as declaredUrl, and only when it is a different address.
    const snap = {
      url: o.url || '',
      title: o.title || docTitle || '',
      lang: /^(?:en|nl|fr|de)$/.test(lang) ? lang : undefined,
      text: pageText,
      elements: elements,
      terms: terms
    };
    if (struck.length) snap.struck = struck;
    if (headings.length) snap.headings = headings;
    if (krone !== 'XKR') snap.krone = krone;
    if (examples.length || elements.some(function (e) { return e.example; })) snap.examples = examples;
    if (docUrl && docUrl !== snap.url) snap.declaredUrl = docUrl;
    if (postForm) snap.postForm = true;   // some form posts: with a price on the page, that is a payment surface
    if (forms.some(function (f) { return !!priceIn(textOf(f, true)); })) snap.formPrice = true;   // some form shows a price or a total: a payment surface
    if (tree.flattened) warnings.push({ code: 'nesting_flattened', limit: MAX_DEPTH });
    if (warnings.length) snap.warnings = warnings.slice(0, 20);
    return snap;
  }

  return { htmlToSnapshot: htmlToSnapshot };
});
