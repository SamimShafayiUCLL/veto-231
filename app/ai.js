/* Veto showcase: AI explainer view (#ai, owner: explainer).
   Rules decide; a language model only explains. This view shows the whole chain on a fictional scene:
   the engine report -> the prompt the model gets (built by core/veto-explain.js) -> the explanation, and the
   grounding check that replaces the model's answer with the rules-only template when it adds anything.

   Engines, in order:
   1. Chrome's built-in model (Prompt API: globalThis.LanguageModel, or the older window.ai.languageModel),
      only when the browser says it is already available. Runs on the device; this page never starts its download.
   2. The downloadable model on ai.html (Transformers.js), a separate page with its own CSP.
   3. The deterministic template, always.

   Also exposes Veto.aiKit (pure helpers + the built-in-model adapter) for app/ai-page.js. No network here. */
(function (root) {
  'use strict';
  var V = root.Veto = root.Veto || {};

  var STYLE_ID = 'veto-ai-style';
  var LANGS = ['en', 'nl', 'fr', 'de'];
  var LANG_NAME = { en: 'English', nl: 'Dutch', fr: 'French', de: 'German' };
  var LANG_NATIVE = { en: 'English', nl: 'Nederlands', fr: 'Français', de: 'Deutsch' };
  var DECISION = {
    allow: { word: 'Nothing found', cls: 'good' },
    flag: { word: 'Flagged: look before you act', cls: 'bad' },
    pause: { word: 'Pause suggested', cls: 'bad' },
    block: { word: 'Blocked', cls: 'bad' }
  };

  /* Words next to the explanation: a Veto user sees these, so EN / NL / FR. */
  var STR = {
    checked: ['Checked: its amounts, dates, durations, contacts and quotes match Veto’s report, and it does not argue with the verdict. The wording is not checked', 'Nagekeken: bedragen, data, duur, contactgegevens en citaten komen overeen met het rapport van Veto en het spreekt het oordeel niet tegen. De formulering wordt niet gecontroleerd', 'Vérifié' + ' ' + ': montants, dates, durées, contacts et citations correspondent au rapport de Veto, et le texte ne contredit pas le verdict. La formulation n’est pas contrôlée', 'Geprüft: Beträge, Daten, Fristen, Kontakte und Zitate stimmen mit dem Bericht von Veto überein, und der Text widerspricht dem Urteil nicht. Die Formulierung wird nicht geprüft'],
    replaced: ['Replaced: the model wrote something that is not in Veto’s report or goes against its verdict, so you see the rules-only explanation', 'Vervangen: het model schreef iets wat niet in het rapport van Veto staat of tegen het oordeel ingaat, dus je ziet de uitleg van de regels', 'Remplacé' + ' ' + ': le modèle a écrit quelque chose qui n’est pas dans le rapport de Veto ou contredit son verdict, voici donc l’explication des règles', 'Ersetzt: Das Modell hat etwas geschrieben, das nicht im Bericht von Veto steht oder dem Urteil widerspricht, deshalb siehst du die Erklärung der Regeln'],
    rules: ['Rules-only explanation', 'Uitleg van de regels', 'Explication des règles', 'Erklärung der Regeln'],
    model: ['Explained by a language model on this device', 'Uitgelegd door een taalmodel op dit toestel', 'Expliqué par un modèle de langue sur cet appareil', 'Erklärt von einem Sprachmodell auf diesem Gerät'],
    weak: ['Your device will use the rules-only explanation; that is the same verdict, in simpler words.', 'Je toestel gebruikt de uitleg van de regels; dat is hetzelfde oordeel, in eenvoudiger woorden.', 'Votre appareil utilisera l’explication des règles' + ' ' + ': c’est le même verdict, en mots plus simples.', 'Dein Gerät nutzt die Erklärung der Regeln; das ist dasselbe Urteil, in einfacheren Worten.']
  };
  function s(key, lang) { var i = Math.max(0, LANGS.indexOf(lang)); return STR[key][i]; }

  // Calm v2 (DESIGN.md): assets/veto.css does the work; this is only layout the system cannot express.
  // Shared with ai.html through Veto.aiKit.injectStyle().
  var CSS = [
    '.btn[hidden],.row[hidden],.ai-out [hidden],button.link[hidden]{display:none!important}',
    '.ai-ctl{display:flex;flex-wrap:wrap;gap:8px 36px;align-items:flex-end;margin:8px 0 28px}',
    '.ai-ctl .field{margin:0;min-width:min(100%,300px)}',
    '.ai-ctl .f{display:grid;gap:0}',
    '.ai-ctl .lbl{font-size:15px;font-weight:600}',
    '.ai-cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr) minmax(0,1.25fr);gap:32px 40px;align-items:start}',
    '@media(max-width:1060px){.ai-cols{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.ai-cols>.ai-out{grid-column:1/-1}}',
    '@media(max-width:700px){.ai-cols{grid-template-columns:minmax(0,1fr)}}',
    '.ai-col{border-top:1px solid var(--rule);padding-top:16px}',
    '.ai-col h3{margin:0 0 10px}',
    '.ai-col>p.small{margin:0 0 8px}',
    '.ai-verdict{margin:0 0 10px}',
    '.ai-flist{font-size:15px}',
    '.ai-flist>li{margin-bottom:12px}',
    '.ai-flist .q{display:block;margin-top:2px;overflow-wrap:anywhere}',
    '.ai-flist .meta{color:var(--mute);font-size:14px}',
    '.ai-col pre{max-height:340px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;margin:8px 0 0}',
    '.ai-col details{margin-top:8px}',
    '.ai-paths{margin:0 0 16px;font-size:15px}',
    '.ai-paths th{color:var(--ink);font-size:15px;white-space:nowrap}',
    '.ai-paths tr.on th{font-weight:700}',
    '.ai-paths td{color:var(--mute)}',
    '.ai-paths tr.on td{color:var(--ink)}',
    '@media(max-width:640px){.ai-paths th{white-space:normal;border:0;padding-bottom:0}.ai-paths td{padding-inline-start:0}.ai-paths td::before{display:none}}',
    '.ai-text{font-size:17px;line-height:1.6;margin:12px 0 0;min-height:3.2em;white-space:pre-wrap;max-width:62ch}',
    '.ai-text[aria-busy=true]::after{content:"";display:inline-block;width:2px;height:1em;vertical-align:-.15em;margin-inline-start:2px;background:currentColor}',
    '.ai-ran{margin-top:14px;font-size:15px}',
    '.ai-ran .small{display:block;margin-top:2px}',
    '.ai-chip{font-weight:600;color:var(--mute)}',
    '.ai-chip.ok{color:var(--ok)}.ai-chip.red{color:var(--find)}.ai-chip.mark{color:var(--mute)}',
    'p.ai-chip{margin:0}',
    '.ai-why{margin:10px 0 0;font-size:15px}',
    '.ai-why .bad{color:var(--find);font-weight:700}',
    '.ai-model{margin-top:10px}',
    '.ai-model .ai-text{font-size:15px;color:var(--mute)}',
    '.ai-hl-bad{background:var(--find-bg);color:var(--find);font-weight:700;text-decoration:underline 2px;text-underline-offset:3px}',
    '.ai-hl-ok{text-decoration:underline 1px var(--mute);text-underline-offset:3px}',
    '.ai-try textarea{min-height:130px;font-family:var(--font);font-size:16px;line-height:1.5}',
    '.ai-try .row{margin-top:12px}',
    '.ai-tok{list-style:none;margin:12px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:4px 24px;font-size:15px}',
    '.ai-tok li .st{color:var(--mute)}',
    '.ai-tok li.no .st{color:var(--find);font-weight:600}',
    '.ai-limits{margin:0;padding-inline-start:1.2em}',
    '.ai-limits li{margin:0 0 .6em;max-width:72ch}',
    '.ai-out .row{margin-top:12px}'
  ].join('\n');

  /* ---------------- pure helpers (shared with ai.html) ---------------- */
  function esc(x) {
    return String(x == null ? '' : x).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pick(obj, lang) {
    if (obj == null) return '';
    if (typeof obj === 'string') return obj;
    return obj[lang] || obj.en || obj.nl || obj.fr || obj.de || '';
  }
  function icon(n, l) { try { return (V.icon ? V.icon(n, l) : '') || ''; } catch (e) { return ''; } }
  function injectStyle() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  function money(m, lang) {
    if (!m || typeof m.amount !== 'number') return '';
    try { if (V.i18n && V.i18n.money) return V.i18n.money(m.amount, m.currency, lang); } catch (e) { /* fall through */ }
    return '€' + m.amount.toFixed(2);
  }

  function analyzeScene(scene, minor) {
    var t0 = (root.performance && performance.now) ? performance.now() : Date.now();
    var snap = V.htmlToSnapshot(scene.html({ lang: scene.lang }), { trusted: true, url: 'https://' + scene.domain + '/', title: scene.name });
    var report = V.analyze(snap, { context: { minor: !!minor } });
    var t1 = (root.performance && performance.now) ? performance.now() : Date.now();
    return { report: report, ms: t1 - t0 };
  }

  /* Pasted JSON from the Playground is data from outside. Veto.explain.sanitizeReport checks it against the full
     schema (types, lengths, number ranges, depth and size) and returns a clean copy; only that copy is rendered,
     put in the prompt and checked against. -> { ok, report } | { ok: false, error } */
  function checkReport(obj) {
    if (V.explain && typeof V.explain.sanitizeReport === 'function') return V.explain.sanitizeReport(obj);
    return { ok: false, error: 'The explain module did not load.' };
  }
  function looksLikeReport(r) { return checkReport(r).ok; }

  /* ---------------- DOM builders: report data only ever becomes text nodes ---------------- */
  function h(tag, props, kids) {
    var d = root.document, n = d.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      if (props[k] == null) return;
      if (k === 'text') n.textContent = String(props[k]);
      else if (k === 'class') n.className = props[k];
      else if (k === 'style') n.style.cssText = String(props[k]);
      else n.setAttribute(k, String(props[k]));
    });
    (kids || []).forEach(function (c) { if (c != null && c !== '') n.appendChild(typeof c === 'object' ? c : d.createTextNode(String(c))); });
    return n;
  }
  function frag(kids) {
    var d = root.document, f = d.createDocumentFragment();
    (kids || []).forEach(function (c) { if (c != null && c !== '') f.appendChild(typeof c === 'object' ? c : d.createTextNode(String(c))); });
    return f;
  }
  // a quote from the page: its own wording, then an English gloss when the table has one (text only, escaped by Veto.gloss)
  function quoteNode(text, cls) {
    var g = V.gloss, lg = g && g.langOf(text), en = g && g.en(text);
    var kids = [h('span', { class: cls || null, lang: lg || null, text: text })];
    if (en) kids.push(h('span', { class: 'gloss', lang: 'en', text: 'In English: \u201c' + en + '\u201d' }));
    return frag(kids);
  }
  function fill(el, kids) { el.textContent = ''; el.appendChild(frag(kids)); return el; }
  function num(v) { return typeof v === 'number' && isFinite(v) ? String(v) : ''; }

  function shortestQuote(f) {
    var ev = (f.evidence || []).filter(function (e) { return e && typeof e.quote === 'string' && e.quote; });
    ev.sort(function (a, b) { return a.quote.length - b.quote.length; });
    return ev[0] || null;
  }

  function reportNode(report, lang) {
    var d = report.decision || { action: 'allow' };
    var D = DECISION[d.action] || DECISION.flag;
    var fs = Array.isArray(report.findings) ? report.findings : [];
    var gaps = Array.isArray(report.truthGaps) ? report.truthGaps : [];
    var kids = [h('p', { class: 'ai-verdict' }, [h('span', { class: 'verdict ' + D.cls, text: D.word }), d.pauseSeconds ? ' ' : null, d.pauseSeconds ? h('span', { class: 'small', text: '(' + num(d.pauseSeconds) + ' s)' }) : null])];
    if (!fs.length) kids.push(h('p', { class: 'small', text: 'No findings. ' + (gaps.length ? '' : 'No gap between promise and small print.') }));
    else {
      kids.push(h('ol', { class: 'found ai-flist' }, fs.map(function (f) {
        var e = shortestQuote(f);
        var qt = e ? (e.quote.length > 120 ? e.quote.slice(0, 117) + '…' : e.quote) : '';
        return h('li', null, [
          h('b', { text: pick(f.title, lang) }), ' ',
          h('span', { class: 'meta', text: (f.pattern || '') + ', severity ' + num(f.severity) }),
          qt ? quoteNode(qt, 'q') : null,
          qt && e.source === 'terms' ? h('span', { class: 'meta', text: 'in the small print' }) : null
        ]);
      })));
    }
    if (gaps.length) kids.push(h('p', { class: 'small', style: 'margin:10px 0 0', text: gaps.length + ' gap' + (gaps.length === 1 ? '' : 's') + ' between the promise and the small print.' }));
    var tc = report.trueCost;
    if (tc && tc.spend) kids.push(h('p', { class: 'small', style: 'margin:6px 0 0', text: 'True cost: ' + money(tc.spend, lang) + (tc.leftoverUnits ? ', ' + num(tc.leftoverUnits) + ' ' + String(tc.unit || '') + ' left over' : '') + '.' }));
    return frag(kids);
  }

  // a quoted phrase from a fixed foreign page (in the gloss table): its language, and the English gloss after it
  function foreignLang(text) { return (V.gloss && V.gloss.langOf(text)) || ''; }
  function glossTail(text) {
    var g = V.gloss && V.gloss.en(text);
    return g ? h('span', { class: 'gloss-i', lang: 'en', text: ' (\u201c' + g + '\u201d)' }) : null;
  }

  /* The text with every checked token marked: red = not in the report, green underline = found. */
  function highlightNode(text, result) {
    var items = (result && result.items || []).slice().sort(function (a, b) { return a.index - b.index; });
    var kids = [], pos = 0;
    items.forEach(function (it) {
      var len = it.length || String(it.text).length;
      if (it.index < pos) return;
      kids.push(text.slice(pos, it.index));
      var seg = text.slice(it.index, it.index + len);
      var ql = it.kind === 'quote' ? foreignLang(seg) : '';   // a quote from a foreign page keeps its wording; English gloss after it
      var lp = ql ? { lang: ql } : null;
      kids.push(it.ok
        ? h('span', Object.assign({ class: 'ai-hl-ok' }, lp), [seg, h('span', { class: 'sr', lang: 'en', text: ' (found in the report)' })])
        : h('mark', Object.assign({ class: 'ai-hl-bad' }, lp), [seg, h('span', { class: 'sr', lang: 'en', text: ' (not in the report)' })]));
      if (ql) kids.push(glossTail(seg));
      pos = it.index + len;
    });
    kids.push(text.slice(pos));
    return frag(kids);
  }

  function tokenListNode(result) {
    var items = (result && result.items) || [];
    if (!items.length) return h('p', { class: 'small', style: 'margin:10px 0 0', text: 'No amounts, dates, durations, contacts or quotes in this text, so there is nothing to compare.' });
    return h('ul', { class: 'ai-tok', 'aria-label': 'Checked items' }, items.map(function (it) {
      var label = it.kind === 'quote' ? '“' + it.text + '”' : it.text;
      var ql = it.kind === 'quote' ? foreignLang(it.text) : '';
      return h('li', { class: it.ok ? 'yes' : 'no' }, [h('b', { text: label, lang: ql || null }), ql ? glossTail(it.text) : null, ' ', h('span', { class: 'st', text: it.ok ? 'in the report' : 'not in the report' })]);
    }));
  }

  /* Why a text was replaced, as one paragraph. Facts that are not in the report and words that go against Veto's
     verdict ("pay now" on a flagged page, "this is fine") are listed apart. */
  function whyPara(res, text, lang, cls) {
    var kids = [];
    var facts = (res.items || []).filter(function (i) { return !i.ok; }).map(function (i) { return i.kind === 'quote' ? '“' + i.text + '”' : i.text; });
    var conflicts = (res.reassuring || []).map(function (r) { return r.text; });
    function list(arr) { var k = []; arr.forEach(function (u, i) { if (i) k.push(', '); k.push(h('span', { class: 'bad', text: u })); }); return k; }
    if (res.empty) kids.push('The model returned nothing.');
    else if (res.tooLong) kids.push('The model did not keep it short: ' + res.sentences + ' sentences, ' + String(text).trim().length + ' characters (asked for 3 to 5 short sentences).');
    else if (res.wrongLang) kids.push('The model answered in ' + (LANG_NAME[res.wrongLang] || res.wrongLang) + ' instead of ' + LANG_NAME[lang] + '.');
    else {
      if (facts.length) kids.push('Not in the report: ');
      if (facts.length) kids.push.apply(kids, list(facts)), kids.push('. ');
      if (conflicts.length) kids.push('Against Veto’s verdict (it did not clear this page): ');
      if (conflicts.length) kids.push.apply(kids, list(conflicts)), kids.push('.');
    }
    return h('p', { class: cls || 'small', style: 'margin:0' }, kids);
  }
  function chip(cls, lang, text) { return h('span', { class: 'ai-chip ' + cls }, [h('span', { lang: lang, text: text })]); }
  function counted(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function checkedNote(res) { return 'Compared ' + counted(res.counts.numbers, 'number, date or amount', 'numbers, dates and amounts') + ', ' + counted(res.counts.quotes, 'quote', 'quotes') + ' and ' + counted(res.counts.contacts, 'contact', 'contacts') + '.'; }

  /* The rules-only text. core/veto-explain.js joins a trick's title and its explanation with a colon; when the
     explanation opens with its own lead-in and colon ("Hard to cancel: Stopping is made hard: a minimum time…"),
     the lead-in only repeats the title, so it is dropped: "Hard to cancel: a minimum time…". Only words without
     numbers or quotes go and no sentence is added, so the text still passes Veto.explain.check.
     The same fix belongs in core/veto-explain.js template(); this keeps #ai and ai.html clean until then. */
  function template(report, lang, opts) {
    var t = V.explain.template(report, lang, opts);
    ((report && report.findings) || []).forEach(function (f) {
      var title = pick(f.title, lang), ex = pick(f.explain, lang);
      var m = /^([^:.\d\u201c\u201d"\u00ab\u00bb]{3,60}?)[\s\u00a0\u202f]?:\s+\S/.exec(ex || '');
      if (!title || !m) return;
      var at = t.indexOf(title), lead = m[0].slice(0, -1);
      if (at < 0) return;
      var rest = t.slice(at + title.length);
      var join = /^[\s\u00a0\u202f]?:\s/.exec(rest);
      if (!join || rest.slice(join[0].length, join[0].length + lead.length) !== lead) return;
      t = t.slice(0, at + title.length) + join[0] + rest.slice(join[0].length + lead.length);
    });
    return t;
  }

  /* ---------------- Chrome's built-in model (Prompt API) ---------------- */
  function builtinApi() {
    try {
      if (root.LanguageModel && typeof root.LanguageModel.create === 'function') return { kind: 'LanguageModel', api: root.LanguageModel };
      if (root.ai && root.ai.languageModel && typeof root.ai.languageModel.create === 'function') return { kind: 'window.ai', api: root.ai.languageModel };
    } catch (e) { /* not here */ }
    return null;
  }
  // Chrome's Prompt API logs an error when asked about a language outside this list (Dutch).
  var BUILTIN_LANGS = ['en', 'de', 'es', 'fr', 'ja'];
  function langOpts(lang) {
    return { expectedInputs: [{ type: 'text', languages: ['en', lang] }], expectedOutputs: [{ type: 'text', languages: [lang] }] };
  }
  /* -> { state: 'absent'|'available'|'downloadable'|'downloading'|'unavailable'|'no-lang'|'error', kind, note } */
  function builtinStatus(lang) {
    var b = builtinApi();
    if (!b) return Promise.resolve({ state: 'absent', kind: null });
    if (b.kind === 'LanguageModel') {
      var ask = function (o) {
        return Promise.resolve().then(function () { return typeof b.api.availability === 'function' ? b.api.availability(o) : 'unavailable'; })
          .catch(function () { return 'unavailable'; });
      };
      var known = BUILTIN_LANGS.indexOf(lang) >= 0;
      return (known ? ask(langOpts(lang)) : Promise.resolve('unavailable')).then(function (a) {
        if (a !== 'unavailable' || lang === 'en') return { state: a, kind: b.kind };
        return ask(langOpts('en')).then(function (en) { return { state: en === 'unavailable' ? 'unavailable' : 'no-lang', kind: b.kind, en: en }; });
      });
    }
    return Promise.resolve().then(function () { return b.api.capabilities(); }).then(function (c) {
      var a = c && c.available === 'readily' ? 'available' : (c && c.available === 'after-download' ? 'downloadable' : 'unavailable');
      if (a === 'available' && c && typeof c.languageAvailable === 'function' && lang !== 'en' && c.languageAvailable(lang) === 'no') a = 'no-lang';
      return { state: a, kind: b.kind };
    }).catch(function (e) { return { state: 'error', kind: b.kind, note: e && e.message }; });
  }
  /* Streams the answer. onText(fullTextSoFar). Resolves with the full text. Never starts a model download. */
  function builtinRun(prompt, lang, onText, signal) {
    var b = builtinApi();
    if (!b) return Promise.reject(new Error('Chrome’s built-in model is not in this browser.'));
    var session = null;
    var create = b.kind === 'LanguageModel'
      ? b.api.create(Object.assign({ initialPrompts: [{ role: 'system', content: prompt.system }], signal: signal }, langOpts(lang)))
      : b.api.create({ systemPrompt: prompt.system, signal: signal });
    return Promise.resolve(create).then(function (sess) {
      session = sess;
      var stream = session.promptStreaming(prompt.user, { signal: signal });
      var reader = stream.getReader();
      var acc = '';
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) return acc;
          var chunk = String(r.value == null ? '' : r.value);
          // older Chrome builds streamed the whole text so far; newer ones stream only the new piece
          if (acc && chunk.length >= acc.length && chunk.indexOf(acc) === 0) acc = chunk; else acc += chunk;
          try { onText(acc); } catch (e) { /* display only */ }
          return pump();
        });
      }
      return pump();
    }).then(function (t) {
      try { if (session && session.destroy) session.destroy(); } catch (e) { /* gone */ }
      return t;
    }, function (err) {
      try { if (session && session.destroy) session.destroy(); } catch (e) { /* gone */ }
      throw err;
    });
  }
  function builtinStateText(st, lang) {
    switch (st.state) {
      case 'available': return 'Ready on this device. Nothing is downloaded.';
      case 'downloadable': return 'Chrome could download its model (a few GB, managed by Chrome). This page does not start that download.';
      case 'downloading': return 'Chrome is downloading its model now. Try again when it is done.';
      case 'no-lang': return 'Present, but it does not write ' + LANG_NAME[lang] + ' in this browser.';
      case 'unavailable': return 'This browser has the API, but no model is available here.';
      case 'error': return 'The browser refused: ' + (st.note || 'unknown error') + '.';
      case 'checking': return 'Checking…';
      default: return 'Not in this browser. It exists in recent desktop Chrome on supported hardware, in English, Spanish, Japanese, German and French (no Dutch yet).';
    }
  }

  var kit = {
    STR: STR, s: s, esc: esc, pick: pick, icon: icon, injectStyle: injectStyle, analyzeScene: analyzeScene,
    looksLikeReport: looksLikeReport, checkReport: checkReport, reportNode: reportNode, highlightNode: highlightNode, tokenListNode: tokenListNode,
    h: h, frag: frag, fill: fill, whyPara: whyPara, chip: chip, checkedNote: checkedNote,
    builtinApi: builtinApi, builtinStatus: builtinStatus, builtinRun: builtinRun, builtinStateText: builtinStateText, template: template,
    LANGS: LANGS, LANG_NAME: LANG_NAME
  };
  V.aiKit = kit;

  /* ---------------- the view ---------------- */
  function madeUp(lang) {
    return { en: ' It also costs €4.50 extra every week.', nl: ' Het kost ook elke week €4,50 extra.', fr: ' Cela coûte aussi 4,50 € de plus chaque semaine.', de: ' Außerdem kostet es jede Woche 4,50 € extra.' }[lang];
  }

  function mount(el, app) {
    app = app || {};
    injectStyle();
    var settings = app.settings || {};
    var scenes = (app.scenes || V.scenes || []).filter(function (x) { return x && x.id && typeof x.html === 'function'; });
    var ready = !!(V.explain && typeof V.explain.buildPrompt === 'function' && typeof V.analyze === 'function' && typeof V.htmlToSnapshot === 'function');
    var param = String((app.route && app.route.param) || '');
    var state = {
      sceneId: scenes.some(function (x) { return x.id === param; }) ? param : (scenes.some(function (x) { return x.id === 'nightreel'; }) ? 'nightreel' : (scenes[0] && scenes[0].id)),
      lang: LANGS.indexOf(settings.lang) >= 0 ? settings.lang : 'en',
      minor: !!settings.minor
    };
    var alive = true, ctrl = null, report = null, prompt = null, bstat = { state: 'checking' }, statusSeq = 0, epoch = 0;

    el.innerHTML =
      '<div class="wrap">' +
      '<div class="page-head">' +
        '<h1>A small language model explains what Veto’s rules found</h1>' +
        '<p class="lede">The rules make the decision. The model gets only their report. Before you see its text, the amounts, dates, durations, contacts and quotes in it are compared with that report, and advice that goes against the verdict is rejected.</p>' +
      '</div>' +
      '<section class="sec" aria-labelledby="ai-live-h" style="padding-top:20px">' +
        '<h2 id="ai-live-h" class="sr">Live, on a fictional site</h2>' +
        (ready ? '' : '<p class="callout" role="status">The engine or core/veto-explain.js did not load, so this demo cannot run.</p>') +
        '<div class="ai-ctl" data-veto-ignore role="group" aria-label="Explainer controls">' +
          '<label class="field"><span>Fictional site</span><select data-ctl="scene" name="ai-scene"></select></label>' +
          '<div class="f"><span class="lbl" id="ai-lbl-lang">Explain in</span><div class="choice" role="group" aria-labelledby="ai-lbl-lang" data-ctl="lang">' +
            LANGS.map(function (l) { return '<button type="button" data-v="' + l + '" lang="' + l + '">' + LANG_NATIVE[l] + '</button>'; }).join('') +
          '</div></div>' +
          '<label class="check"><input type="checkbox" data-ctl="minor" name="ai-minor"> Reader is under 16</label>' +
        '</div>' +
        '<p class="small ai-pagelang" data-veto-ignore hidden></p>' +
        '<div class="ai-cols" data-veto-example>' +
          '<section class="ai-col" aria-labelledby="ai-c1"><h3 id="ai-c1">What the rules found</h3><div class="ai-rep"></div>' +
            '<details><summary>Raw report (JSON)</summary><pre tabindex="0" class="ai-json" data-gloss-exempt></pre></details></section>' +
          '<section class="ai-col" aria-labelledby="ai-c2"><h3 id="ai-c2">What the model gets</h3>' +
            '<p class="small">Only the report: not the page, not your settings. <span class="ai-psize"></span></p>' +
            '<details><summary>Instructions (system)</summary><pre tabindex="0" class="ai-sys"></pre></details>' +
            '<details><summary>Facts (user message)</summary><pre tabindex="0" class="ai-user"></pre></details>' +
            '<div class="row"><button type="button" class="link" data-act="copy">Copy prompt</button><span class="small ai-copy" role="status"></span></div>' +
          '</section>' +
          '<section class="ai-col ai-out" aria-labelledby="ai-c3"><h3 id="ai-c3">The explanation</h3>' +
            '<table class="ai-paths stack"><caption class="sr">Three ways to explain, and which one ran</caption>' +
              '<thead><tr><th scope="col">Way to explain</th><th scope="col">On this device</th></tr></thead><tbody>' +
              '<tr class="p-builtin"><th scope="row">Chrome’s built-in model</th><td class="st"></td></tr>' +
              '<tr class="p-dl"><th scope="row">Downloadable model</th><td class="st">A small open model on a separate page, 483 MB, downloaded once and only after you tap. <a class="ai-dl-link" href="ai.html">Open the model page</a></td></tr>' +
              '<tr class="p-tpl on"><th scope="row">Rules-only text</th><td class="st">Always available, built from the engine’s own texts.</td></tr>' +
            '</tbody></table>' +
            '<div class="row"><button type="button" class="btn" data-act="builtin" disabled>Explain with Chrome’s model</button>' +
              '<button type="button" class="btn secondary" data-act="tpl">Rules-only</button>' +
              '<button type="button" class="link" data-act="stop" hidden>Stop</button></div>' +
            '<div class="ai-ran" role="status" aria-live="polite"></div>' +
            '<p class="ai-text" aria-live="off"></p>' +
            '<div class="ai-why"></div>' +
            '<div class="row ai-voice" hidden><button type="button" class="link" data-act="speak">Read aloud</button></div>' +
          '</section>' +
        '</div>' +
      '</section>' +
      '<section class="sec ai-try" aria-labelledby="ai-try-h">' +
        '<div class="side">' +
          '<div>' +
            '<h2 id="ai-try-h">Try to slip a made-up number past the check</h2>' +
            '<p>Add a price, a date, a duration or a quote that is not on the page, or tell the reader to pay now: the check catches it, as it does for every model answer.</p>' +
            '<label for="ai-try-text" class="lbl">Explanation to check</label>' +
            '<textarea id="ai-try-text" spellcheck="false"></textarea>' +
            '<div class="row"><button type="button" class="btn" data-act="check">Check this text</button>' +
              '<button type="button" class="btn secondary" data-act="madeup">Add a made-up number</button>' +
              '<button type="button" class="link" data-act="reset">Start again</button></div>' +
          '</div>' +
          '<div class="ai-try-out" data-veto-ignore role="status" aria-live="polite"></div>' +
        '</div>' +
      '</section>' +
      '<section class="sec" aria-labelledby="ai-lim-h">' +
        '<h2 id="ai-lim-h">What the check cannot do</h2>' +
        '<ul class="ai-limits">' +
          '<li>It compares amounts (with currency and period), dates, durations, phone numbers, addresses and quotes with the report, and rejects reassurance or advice that goes against the verdict. It cannot tell whether a sentence is true, complete or well put, so the verdict, marks and pause always come from the rules.</li>' +
          '<li>Small models write weaker Dutch and French; an answer in the wrong language is replaced by the rules-only text.</li>' +
          '<li>Chrome’s built-in model is used only when the browser says it is ready, never downloaded by this page.</li>' +
        '</ul>' +
        '<p class="src"><code>ai.html</code> is the only page allowed a network request: it fetches the model from Hugging Face once, after you tap. Your report stays on your device.</p>' +
      '</section>' +
      '</div>';

    var $ = function (sel) { return el.querySelector(sel); };
    scenes.forEach(function (x) { $('[data-ctl=scene]').appendChild(h('option', { value: x.id, text: x.name + ' (' + x.domain + ')' + (x.kind === 'control' ? ', no tricks (for comparison)' : '') })); });
    var repEl = $('.ai-rep'), jsonEl = $('.ai-json'), sysEl = $('.ai-sys'), userEl = $('.ai-user'), sizeEl = $('.ai-psize'),
      ranEl = $('.ai-ran'), textEl = $('.ai-text'), whyEl = $('.ai-why'), bBtn = $('[data-act=builtin]'), stopBtn = $('[data-act=stop]'),
      bSt = $('.p-builtin .st'), tryEl = $('#ai-try-text'), tryOut = $('.ai-try-out'), dlLink = $('.ai-dl-link'), voiceRow = $('.ai-voice');

    /* the scene as it is read: its English version, or the original (app/scene-en.js decides) */
    function scene() {
      var s = scenes[0];
      for (var i = 0; i < scenes.length; i++) if (scenes[i].id === state.sceneId) s = scenes[i];
      return s && V.sceneEn ? V.sceneEn.view(s, V.sceneEn.isOn(s, state.lang)) : s;
    }

    function syncControls() {
      var sel = $('[data-ctl=scene]'); if (sel) sel.value = state.sceneId;
      Array.prototype.forEach.call(el.querySelectorAll('[data-ctl=lang] button'), function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === state.lang)); });
      var m = $('[data-ctl=minor]'); if (m) m.checked = state.minor;
      if (dlLink) dlLink.setAttribute('href', 'ai.html?scene=' + encodeURIComponent(state.sceneId) + '&lang=' + state.lang + (state.minor ? '&minor=1' : ''));
    }
    function syncHash() {
      try {
        var want = '#ai:' + encodeURIComponent(state.sceneId);
        if (root.location.hash !== want && root.history && history.replaceState) history.replaceState(history.state, '', want);
      } catch (e) { /* sandboxed: fine */ }
    }

    function stop() { epoch++; if (ctrl) { try { ctrl.abort(); } catch (e) { /* done */ } ctrl = null; } stopBtn.hidden = true; textEl.removeAttribute('aria-busy'); if (V.voice && V.voice.stop) try { V.voice.stop(); } catch (e) { /* no voice */ } }

    function showTemplate(note) {
      var t = template(report, state.lang, { minor: state.minor });
      textEl.setAttribute('lang', state.lang);
      textEl.textContent = t;
      if (V.gloss) V.gloss.annotate(textEl, '');
      fill(ranEl, [chip('mark', state.lang, s('rules', state.lang)), note ? h('span', { class: 'small', text: note }) : null]);
      return t;
    }

    function refresh() {
      stop();
      syncControls();
      if (!ready || !scene()) return;
      var pl = $('.ai-pagelang'), w = V.sceneEn ? V.sceneEn.words(scene()) : null;
      fill(pl, w ? [w.text + ' ', h('button', { type: 'button', class: 'link', 'data-act': 'page-en', text: w.label })] : []);
      pl.hidden = !w;
      var r = analyzeScene(scene(), state.minor);
      report = r.report;
      prompt = V.explain.buildPrompt(report, { lang: state.lang, minor: state.minor });
      fill(repEl, [reportNode(report, state.lang), h('p', { class: 'small', style: 'margin:10px 0 0', text: 'Analysed on this device in ' + (r.ms < 10 ? r.ms.toFixed(1) : Math.round(r.ms)) + ' ms.' })]);
      jsonEl.textContent = JSON.stringify(report, null, 2);
      sysEl.textContent = prompt.system;
      userEl.textContent = prompt.user;
      userEl.setAttribute('lang', state.lang);
      if (V.gloss) V.gloss.annotate(userEl, scene().lang);
      sizeEl.textContent = (prompt.system.length + prompt.user.length).toLocaleString('en-IE') + ' characters in total.';
      whyEl.textContent = '';
      showTemplate('');
      tryEl.value = template(report, state.lang, { minor: state.minor });
      tryEl.setAttribute('lang', state.lang);
      tryOut.textContent = '';
      voiceRow.hidden = !(V.voice && typeof V.voice.available === 'function' && V.voice.available(state.lang));
      updateBuiltin();
    }

    function updateBuiltin() {
      var seq = ++statusSeq;
      bstat = { state: 'checking' };
      bSt.textContent = builtinStateText(bstat, state.lang);
      bBtn.disabled = true;
      builtinStatus(state.lang).then(function (st) {
        if (!alive || seq !== statusSeq) return;
        bstat = st;
        bSt.textContent = builtinStateText(st, state.lang);
        bBtn.disabled = st.state !== 'available';
        el.querySelector('.p-builtin').classList.toggle('on', st.state === 'available');
      });
    }

    function runBuiltin() {
      if (bstat.state !== 'available' || !prompt) return;
      stop();
      // everything the answer is checked against is fixed now; a later change of page, language or reader cancels this run
      var my = epoch, snap = { report: report, lang: state.lang };
      ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      var mine = ctrl;
      stopBtn.hidden = false;
      whyEl.textContent = '';
      textEl.textContent = '';
      if (V.gloss) V.gloss.clear(textEl);
      textEl.setAttribute('aria-busy', 'true');
      textEl.setAttribute('lang', snap.lang);
      fill(ranEl, [h('span', { class: 'ai-chip', text: 'Chrome’s built-in model is writing. You see its text only after it has been checked…' })]);
      var t0 = Date.now();
      var timer = setTimeout(function () { if (mine && my === epoch) mine.abort(); }, 90000);
      // the answer is buffered: nothing the model streams is shown before the check has passed it
      builtinRun(prompt, snap.lang, function () { /* buffered */ }, mine ? mine.signal : undefined).then(function (text) {
        clearTimeout(timer);
        if (!alive || my !== epoch) return;
        ctrl = null; stopBtn.hidden = true; textEl.removeAttribute('aria-busy');
        finish(String(text || '').trim(), 'Chrome’s built-in model', Date.now() - t0, snap);
      }, function (err) {
        clearTimeout(timer);
        if (!alive || my !== epoch) return;
        var aborted = err && err.name === 'AbortError';
        ctrl = null; stopBtn.hidden = true; textEl.removeAttribute('aria-busy');
        showTemplate(aborted ? 'Stopped. Showing the rules-only explanation.' : 'Chrome’s model failed (' + (err && err.message ? err.message : 'unknown error') + '). Showing the rules-only explanation.');
      });
    }

    function finish(text, engineName, ms, snap) {
      var res = V.explain.check(text, snap.report, { lang: snap.lang });
      if (res.ok) {
        textEl.setAttribute('lang', snap.lang);
        textEl.textContent = text;
        if (V.gloss) V.gloss.annotate(textEl, '');
        fill(ranEl, [chip('ok', snap.lang, s('checked', snap.lang)), h('span', { class: 'small', text: engineName + ', ' + Math.round(ms / 100) / 10 + ' s. ' + checkedNote(res) })]);
        whyEl.textContent = '';
      } else {
        showTemplate('');
        fill(ranEl, [chip('red', snap.lang, s('replaced', snap.lang))]);
        fill(whyEl, [whyPara(res, text, snap.lang, 'small'),
          h('details', { class: 'ai-model' }, [h('summary', { text: 'What ' + engineName + ' wrote (not shown to the user)' }), h('p', { class: 'ai-text', lang: snap.lang }, [highlightNode(text, res)])])]);
      }
    }

    function runCheck() {
      if (!report) return;
      var t = tryEl.value;
      var res = V.explain.check(t, report, { lang: state.lang });
      var head = res.empty ? h('p', { class: 'ai-chip red', text: 'Empty text' }) :
        res.ok ? h('p', { class: 'ai-chip ok', text: 'Passes: this text could be shown' }) :
        h('p', { class: 'ai-chip red', text: 'Fails: the rules-only explanation would be shown instead' });
      var kids = [head];
      if (res.wrongLang) kids.push(h('p', { class: 'small', style: 'margin:8px 0 0', text: 'The text reads as ' + (LANG_NAME[res.wrongLang] || res.wrongLang) + ', not ' + LANG_NAME[state.lang] + '.' }));
      if (res.reassuring && res.reassuring.length) {
        var sp = [];
        res.reassuring.forEach(function (r, i) { if (i) sp.push(', '); sp.push(h('span', { class: 'bad', text: r.text })); });
        kids.push(h('p', { class: 'small', style: 'margin:8px 0 0' }, ['This text reassures or advises ('].concat(sp, [') although Veto did not clear this page, so it would not be shown.'])));
      }
      kids.push(tokenListNode(res));
      if (res.items.length) kids.push(h('p', { class: 'ai-text', style: 'font-size:16px', lang: state.lang }, [highlightNode(t, res)]));
      fill(tryOut, [h('div', { style: 'margin-top:14px' }, kids)]);
    }

    function copyPrompt() {
      var status = $('.ai-copy');
      var text = 'SYSTEM:\n' + prompt.system + '\n\nUSER:\n' + prompt.user;
      var fallback = function () {
        try { var range = document.createRange(); range.selectNodeContents(userEl); var sel = root.getSelection(); sel.removeAllRanges(); sel.addRange(range); } catch (e) { /* nothing more */ }
        status.textContent = 'Copying is blocked here. The facts are selected: press Ctrl+C, or long-press on a phone.';
      };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(function () { status.textContent = 'Copied.'; }, fallback); return; }
      } catch (e) { /* fallback */ }
      fallback();
    }

    function onClick(e) {
      var b = e.target.closest ? e.target.closest('button') : null;
      if (!b || !el.contains(b)) return;
      var act = b.getAttribute('data-act');
      if (b.parentNode && b.parentNode.getAttribute('data-ctl') === 'lang') {
        state.lang = b.getAttribute('data-v'); refresh();
        if (typeof app.set === 'function') app.set({ lang: state.lang });   // one setting for the whole site
        return;
      }
      if (act === 'page-en') {
        V.sceneEn.set(!scene().original);
        refresh();
        var again = el.querySelector('[data-act=page-en]');
        if (again) again.focus({ preventScroll: true });
      }
      else if (act === 'builtin') runBuiltin();
      else if (act === 'tpl') { stop(); whyEl.textContent = ''; showTemplate(''); }
      else if (act === 'stop') {
        var was = !!ctrl; stop(); if (was) { whyEl.textContent = ''; showTemplate('Stopped. Showing the rules-only explanation.'); }
        if (bBtn) bBtn.focus();   // Stop is hidden now
      }
      else if (act === 'check') runCheck();
      else if (act === 'madeup') { tryEl.value = tryEl.value.replace(/\s+$/, '') + madeUp(state.lang); runCheck(); }
      else if (act === 'reset') { tryEl.value = template(report, state.lang, { minor: state.minor }); tryOut.textContent = ''; }
      else if (act === 'copy') copyPrompt();
      else if (act === 'speak' && V.voice) { try { V.voice.speak(textEl.textContent, state.lang); } catch (er) { /* no voice */ } }
    }
    function onChange(e) {
      var t = e.target;
      if (t.getAttribute('data-ctl') === 'scene') { state.sceneId = t.value; syncHash(); refresh(); }
      else if (t.getAttribute('data-ctl') === 'minor') { state.minor = t.checked; refresh(); if (typeof app.set === 'function') app.set({ minor: state.minor }); }
    }
    el.addEventListener('click', onClick);
    el.addEventListener('change', onChange);
    var unsub = typeof app.onSettings === 'function' ? app.onSettings(function (st, changed) {
      var again = false;
      if (changed && changed.indexOf('lang') >= 0 && LANGS.indexOf(st.lang) >= 0 && st.lang !== state.lang) { state.lang = st.lang; again = true; }
      if (changed && changed.indexOf('minor') >= 0 && !!st.minor !== state.minor) { state.minor = !!st.minor; again = true; }
      if (changed && changed.indexOf('country') >= 0) again = true;
      if (again) refresh();
    }) : null;

    refresh();

    return function cleanup() {
      alive = false;
      stop();
      el.removeEventListener('click', onClick);
      el.removeEventListener('change', onChange);
      if (typeof unsub === 'function') try { unsub(); } catch (e) { /* gone */ }
    };
  }

  (V.views = V.views || []).push({ id: 'ai', title: 'AI explainer', order: 11, mount: mount });
})(typeof globalThis !== 'undefined' ? globalThis : this);
