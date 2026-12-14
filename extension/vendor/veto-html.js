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
 * Text that is not visible yet (layer >= 2) is not part of snapshot.text; it is kept as role:'text' elements with
 * their layer, so the engine can tell "the fee exists" from "the fee is shown now".
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Veto = root.Veto || {}; Object.assign(root.Veto, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VOID = set('area base br col embed hr img input link meta param source track wbr');
  const RAW = set('script style textarea title');
  const SKIP = set('script style noscript template svg head iframe object canvas audio video map datalist');
  const INLINE = set('a abbr b bdi bdo cite code data dfn em i kbd mark q s samp small span strong sub sup time u var label font del ins');
  // Typographic inline tags join their neighbours without a space ("moment<sup>*</sup>" reads "moment*"). Other
  // inline tags (span, a, label...) are usually laid out as separate boxes, so they read as separate words.
  const TIGHT = set('b i em strong u s sup sub mark abbr cite code q var kbd samp del ins font bdi bdo data dfn');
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
  const RE_PAY_BTN = /(?:^|[^a-z])(?:pay|buy|purchase|order|checkout|check out|subscribe|donate|confirm|log ?in|sign ?in|betaal|betalen|bestel|bestellen|koop|kopen|afrekenen|bevestig|abonneer|inloggen|aanmelden|payer|acheter|achat|commander|valider|confirmer|s.abonner|connexion|se connecter|bezahlen|kaufen|zahlungspflichtig|abonnieren|bestätigen|anmelden|einloggen)/i;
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
        if (code === 160 || code === 8239 || code === 8201) return ' ';
        try { return String.fromCodePoint(code); } catch (e) { return all; }
      }
      return Object.prototype.hasOwnProperty.call(ENT, body) ? ENT[body] : all;
    });
  }
  /** The separator between two inline boxes: a space, unless the join is inside a number ("9" + ",99"). */
  function joinGap(buf, next) {
    if (!buf || !next || /\s$/.test(buf) || /^\s/.test(next)) return '';
    if (/[\d.,€$£]$/.test(buf) && /^[\d.,]/.test(next)) return '';
    // "(<span>engagement de 12 mois</span>)." reads "(engagement de 12 mois).", not "( engagement de 12 mois )."
    if (/[(\[{“„‘]$/.test(buf) || /^[)\]},.;!?%”’]/.test(next)) return '';
    return ' ';
  }
  const collapse = function (s) { return s.replace(/[\uE000-\uF8FF]/g, ' ').replace(/[\s   ]+/g, ' ').trim(); };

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
    const rootNode = { tag: '#root', attrs: Object.create(null), children: [], parent: null };
    let cur = rootNode;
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
      const node = { tag: tag, attrs: attrs, children: [], parent: cur };
      cur.children.push(node);
      i = e + 1;
      if (RAW[tag]) {
        const close = new RegExp('</' + tag + '\\s*>', 'i');
        const rest = html.slice(i);
        const cm = close.exec(rest);
        const body = cm ? rest.slice(0, cm.index) : rest;
        if (tag === 'textarea' || tag === 'title') node.children.push({ text: body, parent: node });
        i = cm ? i + cm.index + cm[0].length : n;
        continue;
      }
      if (!VOID[tag] && !selfClosing) cur = node;
    }
    return rootNode;
  }

  // ---- reading the tree ------------------------------------------------------------------------------------------
  /** aria-hidden decoration (an avatar initial, an icon glyph): not read by a screen reader, not part of any quote.
      An aria-hidden panel or drawer is a hidden layer instead (see isHidden). */
  function decorative(node) {
    const a = node.attrs;
    return a['aria-hidden'] === 'true' && !/(?:^|\s)(?:modal|drawer|panel|sheet|popup|collapse)/i.test(a.class || '');
  }
  function isHidden(node) {
    const a = node.attrs;
    if ('hidden' in a && a.hidden !== 'false') return true;
    if (a.style && /display\s*:\s*none|visibility\s*:\s*hidden/i.test(a.style)) return true;
    if (node.tag === 'dialog' && !('open' in a)) return true;
    if (a['aria-hidden'] === 'true' && /(?:^|\s)(?:modal|drawer|panel|sheet|popup|collapse)/i.test(a.class || '')) return true;
    return false;
  }

  /** textContent of a node as a visitor would read it once it is on screen (hidden descendants left out). */
  function textOf(node, includeHidden) {
    let out = '', gap = false;
    (function walk(nd) {
      if (nd.text !== undefined) { if (gap) { out += joinGap(out, nd.text); gap = false; } out += nd.text; return; }
      if (SKIP[nd.tag] || nd.tag === 'textarea') return;
      if (nd !== node && decorative(nd)) return;
      if (nd !== node && !includeHidden && isHidden(nd)) return;
      if (nd.tag === 'input') {
        const t = (nd.attrs.type || '').toLowerCase();
        if (t === 'submit' || t === 'button' || t === 'reset') out += ' ' + (nd.attrs.value || '') + ' ';
        return;
      }
      if (nd.tag === 'select') {
        const sel = selectedOption(nd);
        if (sel) out += ' ' + textOf(sel, true) + ' ';
        return;
      }
      const block = !INLINE[nd.tag];
      const loose = !block && !TIGHT[nd.tag] && nd !== node;
      if (block || nd.tag === 'br') out += ' '; else if (loose) gap = true;
      for (let i = 0; i < nd.children.length; i++) walk(nd.children[i]);
      if (block) out += ' '; else if (loose) gap = true;
    })(node);
    return collapse(decode(out));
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

  const RE_PRICE = /(?:(?:€|EUR|euros?|\$|USD|£|GBP)[\s ]?(\d{1,3}(?:[.\s]\d{3})+(?:,\d{1,2})?|\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:[.,]\d{1,2})?)|(\d{1,3}(?:[.\s]\d{3})+(?:,\d{1,2})?|\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:[.,]\d{1,2})?)[\s ]?(?:€|EUR|euros?|\$|USD|£|GBP)(?![a-z]))/i;
  function priceIn(text) {
    const m = RE_PRICE.exec(text);
    if (!m) return undefined;
    let s = (m[1] || m[2]).replace(/\s/g, '');
    const dec = /[.,](\d{1,2})$/.exec(s);
    const amount = dec ? Number(s.slice(0, dec.index).replace(/[.,]/g, '') + '.' + dec[1]) : Number(s.replace(/[.,]/g, ''));
    if (!isFinite(amount)) return undefined;
    return { amount: amount, currency: /\$|USD/i.test(m[0]) ? 'USD' : /£|GBP/i.test(m[0]) ? 'GBP' : 'EUR' };
  }

  function classTokens(node) {
    const c = node.attrs.class;
    return c ? c.toLowerCase().split(/[\s_-]+/) : [];
  }
  function prominenceOf(node, role) {
    const given = node.attrs['data-veto-prominence'];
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

  function roleOf(node) {
    const a = node.attrs, tag = node.tag;
    const explicit = (a['data-veto-role'] || '').toLowerCase();
    if (explicit) return explicit;
    const aria = (a.role || '').toLowerCase();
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
    if ('data-veto-id' in a) return pricey ? 'price' : 'text';   // anything an author marked is addressable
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
    const tree = parse(String(html == null ? '' : html));

    // one pass to index ids, labels, <title>, lang
    const byId = Object.create(null);
    const labelFor = Object.create(null);
    let docTitle = '', docLang = '', docUrl = '';
    (function index(nd) {
      if (nd.text !== undefined) return;
      const a = nd.attrs;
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
    let run = '', runLayer = 1, runGroup, gap = false;
    let curEx = 0;               // the example region being read (0 = the page itself)
    let exCount = 0;
    const exTexts = [];          // region id -> its text
    const exGroups = new Map();  // node -> the group of nodes that form one example region

    const flush = function () {
      const t = collapse(decode(run));
      run = '';
      if (!t) return;
      if (runLayer <= 1) {
        if (curEx) exTexts[curEx] = (exTexts[curEx] ? exTexts[curEx] + ' ' : '') + t;
        else pageText += (pageText ? ' ' : '') + t;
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
    function pushElement(el, node) {
      const a = node ? node.attrs : {};
      const out = { id: uniqueId(el.idHint || (node && (a['data-veto-id'] || a.id)) || '', el.role), role: el.role, text: el.text };
      if (el.checked !== undefined) out.checked = el.checked;
      out.prominence = el.prominence;
      out.layer = el.layer;
      if (curEx) out.example = curEx;
      if (el.group) out.group = el.group;
      const given = node && (a['data-veto-price'] || a['data-price']);
      let price = given !== undefined && given !== '' && isFinite(Number(String(given).replace(',', '.'))) ? { amount: Number(String(given).replace(',', '.')), currency: 'EUR' } : priceIn(el.text);
      // a box whose own words say it is free or included takes no price from the words around it
      if (!price && el.priceText && !RE_OWN_FREE.test(el.text)) price = priceIn(el.priceText);
      if (price) out.price = price;
      elements.push(out);
      return out;
    }

    const RE_OWN_FREE = /(?:^|[^a-zà-ÿ])(?:free|gratis|gratuit|gratuite|kostenlos|kostenfrei|inbegrepen|included|inclus|incluse|inklusive|inkl|enthalten|offert|offerte|kosteloos)(?![a-zà-ÿ])/i;
    // how many boxes (checkbox, radio, switch) a part of the page holds
    function choicesIn(nd) {
      let n = 0;
      (function walk(x) {
        if (x.text !== undefined) return;
        if (x.tag === 'input' && /^(?:checkbox|radio)$/i.test(x.attrs.type || '')) n++;
        else if (String(x.attrs.role || '').toLowerCase() === 'switch') n++;
        for (let i = 0; i < x.children.length; i++) walk(x.children[i]);
      })(nd);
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
      const off = 'disabled' in a && a.disabled !== 'false';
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
      if (o.examples === false || /^false$/i.test(nd.attrs['data-veto-example'] || '')) return null;   // read everything (htmlToSnapshot(html, { examples: false })), or an author switched it off
      let g = exGroups.get(nd);
      if (g) return g;
      const a = nd.attrs;
      let yes = EX_TAGS[nd.tag] || ('data-veto-example' in a && a['data-veto-example'].toLowerCase() !== 'false') || /^(?:img|figure)$/i.test(a.role || '');
      if (!yes && !HEADING[nd.tag]) { const lab = labelOf(nd); yes = lab.length > 0 && lab.length <= 90 && RE_EX_LABEL.test(lab); }
      if (!yes) return null;
      g = { id: 0, members: [nd], off: null };
      exGroups.set(nd, g);
      return g;
    }
    function isChecked(node) {
      const a = node.attrs;
      if (node.tag === 'input') return 'checked' in a && a.checked !== 'false';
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
        if (!(inTerms && layer >= 2) && !(inControl && layer >= 2)) {
          if (run && (runLayer !== layer || runGroup !== group)) flush();
          runLayer = layer; runGroup = group;
          if (gap) { run += joinGap(run, nd.text); gap = false; }
          run += nd.text;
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
      const given = a['data-veto-layer'];
      if (given !== undefined && Number(given) >= 1) layer = Math.floor(Number(given));
      else if (isHidden(nd)) layer += 1;
      else if (nd.parent && nd.parent.tag === 'details' && !('open' in nd.parent.attrs) && tag !== 'summary') layer += 1;
      if (a['data-veto-group']) group = a['data-veto-group'].toLowerCase();

      // fine print
      let termsHere = false;
      if (!inTerms && !curEx) {
        let source = null;
        if ('data-veto-terms' in a) source = TERM_SOURCES[a['data-veto-terms'].toLowerCase()] ? a['data-veto-terms'].toLowerCase() : 'terms';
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

      const block = !INLINE[tag];
      const loose = !block && !TIGHT[tag];
      if (block || tag === 'br') { if (run && runLayer >= 2) flush(); else run += ' '; } else if (loose) gap = true;

      const role = roleOf(nd);
      let control = inControl;
      if (role) {
        let text = '', checked, priceText = '', idHint = '';
        if (tag === 'input' || tag === 'textarea') {
          const lt = labelText(nd);
          const t = (a.type || '').toLowerCase();
          if (role === 'button') text = a.value || lt.text || a['aria-label'] || a.title || (t === 'submit' ? 'Submit' : '');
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
          if (lt.label && !('data-veto-id' in a) && lt.label.attrs['data-veto-id']) idHint = lt.label.attrs['data-veto-id'];
        } else if (tag === 'select') {
          const sel = selectedOption(nd);
          const lt = labelText(nd);
          text = collapse((lt.text ? lt.text + ': ' : '') + (sel ? textOf(sel, true) : ''));
          checked = true;
        } else {
          text = textOf(nd) || a['aria-label'] || a.title || '';
          if (role === 'checkbox' || role === 'radio' || role === 'switch' || role === 'option') checked = isChecked(nd);
        }
        text = collapse(text);
        if (text.length > 1500) text = text.slice(0, 1500);
        let skip = false;
        if (tag === 'label') { const target = labelTarget(nd); skip = !!target && !('data-veto-id' in target.attrs); }
        if (termsHere && layer >= 2 && role === 'text') skip = true;   // deep fine print lives in terms[], not in elements
        if ((text || role === 'input') && !skip) {
          pushElement({ role: role, text: text, checked: checked, prominence: prominenceOf(nd, role), layer: layer, group: group, priceText: priceText, idHint: idHint }, nd);
        }
        // Text inside a control (or inside a marked block that is not on screen yet) already travels with that
        // element; do not emit it a second time as loose text.
        if ((role !== 'text' && role !== 'price') || layer >= 2) control = true;
      }

      if (tag === 'input') {
        const t = (a.type || '').toLowerCase();
        if ((t === 'submit' || t === 'button' || t === 'reset') && a.value && layer <= 1) run += ' ' + a.value + ' ';
      } else if (tag === 'select') {
        const sel = selectedOption(nd);
        if (sel && layer <= 1) run += ' ' + textOf(sel, true) + ' ';
      } else if (tag !== 'textarea') {
        for (let i = 0; i < nd.children.length; i++) walk(nd.children[i], layer, group, inTerms || termsHere, control);
      }
      if (block) { if (run && runLayer >= 2) flush(); else run += ' '; } else if (loose) gap = true;
      if (enteredEx) { flush(); curEx = 0; }
    })(tree, 1, undefined, false, false);
    flush();

    const lang = String(o.lang || docLang || '').slice(0, 2).toLowerCase();
    const examples = [];
    for (let i = 1; i < exTexts.length; i++) if (exTexts[i]) examples.push({ id: i, text: exTexts[i] });
    const snap = {
      url: (o.url && /^[a-z]+:\/\//i.test(o.url)) || !docUrl ? (o.url || '') : docUrl,
      title: o.title || docTitle || '',
      lang: /^(?:en|nl|fr|de)$/.test(lang) ? lang : undefined,
      text: pageText,
      elements: elements,
      terms: terms
    };
    if (examples.length || elements.some(function (e) { return e.example; })) snap.examples = examples;
    return snap;
  }

  return { htmlToSnapshot: htmlToSnapshot };
});
