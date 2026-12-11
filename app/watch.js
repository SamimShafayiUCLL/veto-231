/* Veto showcase: #watch, Terms watch.
   Terms change quietly. Veto keeps dated copies, shows every clause that changed, and says what the change does to
   your commitment (price, minimum term, notice, how to cancel, early-cancel fee, renewal, right to raise the price).
   For people ("what changed since I signed up?"), consumer organisations and regulators (an evidence note to copy).
   Reads: Veto.diffTerms + Veto.termsDiff (core/veto-diff.js), Veto.termsHistory (data/terms-history.js),
   Veto.audit (data/audit-agg.js) for the sector table. Nothing is sent anywhere; pasted text stays on this device.
   Showcase chrome is English; what Veto tells the user (the commitment table and its summary, the diff legend)
   follows the language setting (EN/NL/FR). */
(function (root) {
  'use strict';
  var V = root.Veto = root.Veto || {};

  var LANGS = ['en', 'nl', 'fr'];
  var LOCALE = { en: 'en-IE', nl: 'nl-BE', fr: 'fr-BE' };
  var LANG_NAME = { en: 'English', nl: 'Dutch', fr: 'French' };

  // What a Veto user reads: EN / NL (Flemish) / FR (Belgian)
  var T = {
    what: ['What', 'Wat', 'Quoi'],
    before: ['Before', 'Vroeger', 'Avant'],
    now: ['Now', 'Nu', 'Maintenant'],
    forYou: ['For you', 'Voor jou', 'Pour vous'],
    worse: ['Worse for you', 'Slechter voor jou', 'Moins favorable'],
    better: ['Better for you', 'Beter voor jou', 'Plus favorable'],
    changed: ['Changed', 'Gewijzigd', 'Modifié'],
    unclear: ['No longer stated', 'Niet meer vermeld', 'Plus mentionné'],
    showQuotes: ['Show the two clauses', 'Toon de twee clausules', 'Voir les deux clauses'],
    oldClause: ['Old text', 'Oude tekst', 'Ancien texte'],
    newClause: ['New text', 'Nieuwe tekst', 'Nouveau texte'],
    notInText: ['Not in this version.', 'Niet in deze versie.', 'Absent de cette version.'],
    added: ['Added', 'Toegevoegd', 'Ajouté'],
    removed: ['Removed', 'Geschrapt', 'Supprimé'],
    changedClause: ['Changed', 'Gewijzigd', 'Modifié'],
    sumHead: ['Between {a} and {b}', 'Tussen {a} en {b}', 'Entre le {a} et le {b}'],
    sumCommit0: ['none of the commitments Veto reads changed.', 'veranderde geen enkele verbintenis die Veto leest.', 'aucun des engagements lus par Veto n’a changé.'],
    sumCommit: ['{n} of your commitments changed, {w} of them worse for you.', '{n} van je verbintenissen veranderden, waarvan {w} slechter voor jou.', '{n} de vos engagements ont changé, dont {w} en votre défaveur.'],
    sumCommit1: ['1 of your commitments changed, {w} of them worse for you.', '1 van je verbintenissen veranderde, waarvan {w} slechter voor jou.', '1 de vos engagements a changé, dont {w} en votre défaveur.'],
    sumClauses: ['Clauses: {c} changed, {a} added, {r} removed.', 'Clausules: {c} gewijzigd, {a} toegevoegd, {r} geschrapt.', 'Clauses modifiées : {c}, ajoutées : {a}, supprimées : {r}.'],
    same: ['The two versions are the same, word for word.', 'De twee versies zijn woord voor woord dezelfde.', 'Les deux versions sont identiques, mot pour mot.'],
    noCommitTable: ['The clauses changed, but none of the seven commitments Veto reads moved. Read the clause changes below.',
      'De clausules veranderden, maar geen van de zeven verbintenissen die Veto leest. Lees de wijzigingen hieronder.',
      'Les clauses ont changé, mais aucun des sept engagements lus par Veto. Lisez les changements ci-dessous.'],
    unchangedN: ['{n} unchanged clauses', '{n} ongewijzigde clausules', '{n} clauses inchangées'],
    unchanged1: ['1 unchanged clause', '1 ongewijzigde clausule', '1 clause inchangée']
  };
  var IDX = { en: 0, nl: 1, fr: 2 };
  function tr(key, lang, vars) {
    var row = T[key];
    var s = row ? (row[IDX[lang]] || row[0]) : key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split('{' + k + '}').join(String(vars[k])); });
    return s;
  }
  function pick(o, lang) { return o ? (o[lang] != null ? o[lang] : o.en) : ''; }

  // Only the layout the design system (assets/veto.css) cannot express. DESIGN.md v2: no chips, no highlighter.
  var CSS = [
    '.wt .wt-modes{gap:4px 16px;align-items:baseline;margin-top:6px}',
    '.wt span.lbl{font-size:15px;font-weight:600}',
    '.wt .wt-sum{font-size:19px;line-height:1.45;max-width:62ch;margin:0 0 14px}',
    '.wt .wt-sum b{font-weight:700}',
    '.wt-ct td.f{font-weight:600}',
    '.wt-ct td.f::before{font-weight:400}',
    '.wt-ct .ch{font-variant-numeric:tabular-nums}',
    '.wt-ct span.worse{color:var(--find);font-weight:600}',
    '.wt-ct span.other{color:var(--mute)}',
    '.wt input[type=date]{font:inherit;font-size:16px;color:var(--ink);background:var(--bg);border:1px solid var(--mute);border-radius:4px;padding:10px 12px;min-height:44px;width:100%}',
    '.wt-ct details{margin-top:4px;font-size:15px;border:0;padding:0}',
    '.wt-ct details>summary{font-weight:400;color:var(--act);min-height:32px}',
    '.wt-ct .wq{margin:8px 0 0;padding-left:12px;border-left:1px solid var(--rule);max-width:70ch}',
    '.wt-ct .wq small{display:block}',
    '.wt .wt-none{color:var(--mute)}',
    /* versions */
    '.wt .wt-src{margin-top:40px}',
    '.wt .wt-src h3{margin-bottom:2px}',
    '.wt .wt-pick{margin-top:0}',
    '.wt .wt-pick button{font-variant-numeric:tabular-nums}',
    '.wt .wt-vinfo{margin:10px 0 0}',
    '.wt .wt-range{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px 18px;align-items:end;margin-top:10px}',
    '.wt .wt-range .field{margin:0}',
    '.wt .wt-range .hint{grid-column:1/-1;margin:0;font-size:14px;color:var(--mute);min-height:1.4em}',
    '@media(max-width:700px){.wt .wt-range{grid-template-columns:minmax(0,1fr)}}',
    '.wt .wt-paste textarea{min-height:220px}',
    /* diff */
    '.wt .wt-dbox{margin-top:44px}',
    '.wt .wt-dtools{display:flex;flex-wrap:wrap;gap:4px 28px;align-items:center;margin:0 0 8px}',
    '.wt .wt-dtools h2{margin:0;flex:1 1 220px}',
    '.wt .wt-legend{display:flex;flex-wrap:wrap;gap:4px 20px;margin:0 0 12px;padding:0;list-style:none;font-size:15px}',
    '.wt-diff{border-top:1px solid var(--ink);font-size:16px;line-height:1.6}',
    '.wt-r{display:grid;grid-template-columns:1.6em minmax(0,1fr) minmax(0,1fr);gap:0 24px;padding:8px 0;border-bottom:1px solid var(--rule)}',
    '.wt-diff.uni .wt-r{grid-template-columns:1.6em minmax(0,1fr)}',
    '.wt-r .g{font-weight:700;color:var(--mute);text-align:center;align-self:start}',
    '.wt-r.added .g{color:var(--act)}',
    '.wt-r.removed .g{color:var(--find)}',
    '.wt-r .o,.wt-r .n{overflow-wrap:anywhere}',
    '.wt-r.same .o,.wt-r.same .n{color:var(--mute)}',
    '.wt-r .lab{display:none;font-size:14px;color:var(--mute)}',
    '.wt-r.head{font-weight:600;padding-top:16px}',
    '.wt-r.head .o,.wt-r.head .n{color:var(--ink)}',
    '.wt-r .empty{color:var(--mute);font-style:italic;font-size:14px}',
    '.wt-r.gap{display:block;padding:6px 0 6px 2.2em;font-size:14px;color:var(--mute)}',
    'ins.wt-ins{color:var(--act);text-decoration:underline;text-decoration-color:var(--act);text-decoration-thickness:2px;text-underline-offset:3px}',
    'del.wt-del{color:var(--find);text-decoration:line-through;text-decoration-color:var(--find);text-decoration-thickness:2px}',
    '@media(max-width:760px){.wt-diff:not(.uni) .wt-r{grid-template-columns:1.6em minmax(0,1fr)}.wt-diff:not(.uni) .wt-r .n{grid-column:2}.wt-diff:not(.uni) .wt-r:not(.same):not(.head) .lab{display:block}.wt-diff:not(.uni) .wt-r.same .o,.wt-diff:not(.uni) .wt-r.head .o{display:none}.wt-diff:not(.uni) .wt-r .o:empty,.wt-diff:not(.uni) .wt-r .n:empty{display:none}}',
    '.wt-cols{display:grid;grid-template-columns:1.6em minmax(0,1fr) minmax(0,1fr);gap:0 24px;font-size:15px;font-weight:600;color:var(--mute);padding:8px 0}',
    '@media(max-width:760px){.wt-cols{display:none}}',
    /* proof */
    '.wt-proof dl{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:6px 16px;margin:0}',
    '.wt-proof dt{font-weight:600;font-size:15px}',
    '.wt-proof dd{margin:0;font:13px/1.5 var(--mono);overflow-wrap:anywhere}',
    '.wt-proof textarea{margin-top:10px;min-height:180px}',
    '@media(max-width:520px){.wt-proof dl{grid-template-columns:minmax(0,1fr)}.wt-proof dd{margin-bottom:8px}}',
    /* sector table */
    '.wt-fx td.barc{width:26%;vertical-align:middle}',
    '.wt-fx tfoot td{font-weight:600;border-top:1px solid var(--ink)}',
    '@media(max-width:640px){.wt-fx td.barc{display:none}}',
    '.wt-steps td:first-child{white-space:nowrap}',
    '.wt-status{min-height:1.4em;font-size:14px;color:var(--mute);margin:8px 0 0}',
    /* status is a word (DESIGN.md): drop the small square veto.css puts before .status */
    '.wt .status::before{content:none;display:none}'
  ].join('\n');

  function injectStyle() {
    var doc = root.document;
    if (!doc || doc.getElementById('wt-style')) return;
    var s = doc.createElement('style');
    s.id = 'wt-style';
    s.textContent = CSS;
    doc.head.appendChild(s);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function icon(app, name, label) {
    try { return app && typeof app.icon === 'function' ? app.icon(name, label) : (V.icon ? V.icon(name, label) : ''); } catch (e) { return ''; }
  }
  var dateFmts = {};
  function fmtDate(iso, lang) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return String(iso || '');
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    var k = lang || 'en';
    try {
      if (!dateFmts[k]) dateFmts[k] = new Intl.DateTimeFormat(LOCALE[k] || 'en-IE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
      return dateFmts[k].format(d);
    } catch (e) { return iso; }
  }
  function pct(a, b) { return b > 0 ? Math.round(a / b * 100) : 0; }
  function isHeading(t) { return t && t.length < 70 && /^(?:\d+(?:\.\d+)*\.?|[IVX]+\.|Article \d+|Artikel \d+)\s/i.test(t); }

  /* ---------------------------------------------------------------- */
  function mount(el, app) {
    injectStyle();
    var H = V.termsHistory;
    var docs = H && Array.isArray(H.docs) ? H.docs : [];
    var hasEngine = typeof V.diffTerms === 'function';
    var settings = (app && app.settings) || {};
    var state = {
      lang: LANGS.indexOf(settings.lang) >= 0 ? settings.lang : 'en',
      mode: docs.length ? docs[0].id : 'paste',
      from: 0, to: 0, since: '',
      layout: null, onlyChanges: true,   // layout null = side by side on wide screens, one column on phones
      pasteA: '', pasteB: ''
    };
    var param = app && app.route && app.route.param ? String(app.route.param).toLowerCase() : '';
    if (param === 'paste' || docs.some(function (d) { return d.id === param; })) state.mode = param;
    var cache = {};          // diff results by key
    var fpCache = {};        // fingerprints by text
    var alive = true, timer = null, lastResult = null, lastPair = null;
    var narrowMq = root.matchMedia ? root.matchMedia('(max-width: 760px)') : null;
    function layout() { return state.layout || (narrowMq && narrowMq.matches ? 'uni' : 'sbs'); }

    function curDoc() { for (var i = 0; i < docs.length; i++) if (docs[i].id === state.mode) return docs[i]; return null; }
    function resetRange() { var d = curDoc(); if (d) { state.from = 0; state.to = d.versions.length - 1; state.since = ''; } }
    resetRange();

    function fingerprint(text) {
      if (fpCache[text]) return fpCache[text];
      var fp = V.termsDiff && typeof V.termsDiff.sha256 === 'function' ? V.termsDiff.sha256(text) : '';
      fpCache[text] = fp;
      return fp;
    }
    function diff(a, b, key) {
      if (key && cache[key]) return cache[key];
      var r = V.diffTerms(a, b, {});
      if (key) cache[key] = r;
      return r;
    }

    if (!hasEngine) {
      el.innerHTML = '<div class="wt"><div class="wrap"><header class="page-head"><h1 data-view-heading tabindex="-1">Terms watch</h1><p class="lede">The diff engine <code>core/veto-diff.js</code> did not load, so there is nothing to compare here.</p></header></div></div>';
      return function () { el.innerHTML = ''; };
    }

    /* ---------------- static frame ---------------- */
    el.innerHTML =
      '<div class="wt"><div class="wrap">' +
      '<header class="page-head">' +
        '<h1 id="wt-h1" data-view-heading tabindex="-1">Terms change quietly. Veto keeps the proof.</h1>' +
        '<p class="lede">Pick a service and a date. Veto lines up the old and new terms clause by clause and tells you which of your commitments changed, quoting the clause each time.</p>' +
        '<div class="row wt-modes"><span class="lbl" id="wt-modes-l">Service</span><div class="choice" role="group" aria-labelledby="wt-modes-l" id="wt-modes"></div></div>' +
      '</header>' +
      '<section class="sec" aria-labelledby="wt-res-h"><p class="sr" id="wt-live" aria-live="polite"></p>' +
        '<div id="wt-res"></div><div class="wt-src" id="wt-src"></div><div class="wt-dbox" id="wt-dbox"></div>' +
      '</section>' +
      '<section class="sec" aria-labelledby="wt-proof-h"><div class="wt-proof" id="wt-proof"></div></section>' +
      '<section class="sec" aria-labelledby="wt-fx-h"><div id="wt-fx"></div></section>' +
      '<section class="sec" aria-labelledby="wt-scale-h"><div id="wt-scale"></div></section>' +
      '</div></div>';

    var $ = function (id) { return el.querySelector('#' + id); };
    var modesEl = $('wt-modes'), srcEl = $('wt-src'), resEl = $('wt-res'), dboxEl = $('wt-dbox'), proofEl = $('wt-proof'), fxEl = $('wt-fx'), scaleEl = $('wt-scale');

    /* ---------------- service choice ---------------- */
    function renderModes() {
      var html = docs.map(function (d) {
        return '<button type="button" data-mode="' + esc(d.id) + '" aria-pressed="' + (state.mode === d.id) + '">' + esc(d.name) + ' <span class="small">(' + esc(d.lang.toUpperCase()) + ')</span></button>';
      }).join('');
      html += '<button type="button" data-mode="paste" aria-pressed="' + (state.mode === 'paste') + '">Paste two versions</button>';
      modesEl.innerHTML = html;
    }

    /* ---------------- source: dated versions or paste ---------------- */
    function renderSource() {
      var d = curDoc();
      if (!d) {
        srcEl.innerHTML =
          '<h3 id="wt-src-h">Paste two versions</h3>' +
          '<p class="small">Any terms, in English, Dutch or French: the old text on the left, the new one on the right. Nothing leaves this device.</p>' +
          '<div class="cols2 wt-paste">' +
            '<div class="field"><label class="lbl" for="wt-a">Older version</label><textarea id="wt-a" spellcheck="false" maxlength="200000" placeholder="Paste the terms you agreed to">' + esc(state.pasteA) + '</textarea></div>' +
            '<div class="field"><label class="lbl" for="wt-b">Newer version</label><textarea id="wt-b" spellcheck="false" maxlength="200000" placeholder="Paste the terms as they read now">' + esc(state.pasteB) + '</textarea></div>' +
          '</div>' +
          '<div class="row"><button type="button" class="btn" data-act="compare">Compare</button>' +
          (docs.length ? '<button type="button" class="link" data-act="example">Fill in an example</button>' : '') +
          '<button type="button" class="link" data-act="clear">Clear</button></div>' +
          '<p class="wt-status" id="wt-pstatus" aria-live="polite"></p>';
        return;
      }
      var vs = d.versions;
      var buttons = vs.map(function (v, i) {
        // each update date compares that version with the one before it; the oldest copy has no update before it
        if (i === 0) return '';
        var on = state.from === i - 1 && state.to === i;
        return '<button type="button" data-ver="' + i + '" aria-pressed="' + on + '" aria-describedby="wt-tl-help">' + esc(fmtDate(v.date, 'en')) + '</button>';
      }).join('');
      var a = vs[state.from], b = vs[state.to];
      var info = '';
      if (state.from !== state.to) {
        var r = diff(a.text, b.text, d.id + ':' + state.from + ':' + state.to);
        var w = r.commitmentChanges.filter(function (c) { return c.worse; }).length;
        var nCl = r.stats.changed + r.stats.added + r.stats.removed;
        info = 'Comparing the copy of ' + esc(fmtDate(a.date, 'en')) + ' (<span lang="' + esc(d.lang) + '">' + esc(a.label) + '</span>) with ' + esc(fmtDate(b.date, 'en')) +
          ' (<span lang="' + esc(d.lang) + '">' + esc(b.label) + '</span>): ' + nCl + ' clause' + (nCl === 1 ? '' : 's') + ' changed' + (w ? ', ' + w + ' commitment' + (w === 1 ? '' : 's') + ' worse for you' : '') + '.';
      } else info = 'Both dates point to the same copy.';
      var opts = function (sel) {
        return vs.map(function (v, i) { return '<option value="' + i + '"' + (i === sel ? ' selected' : '') + '>' + esc(fmtDate(v.date, 'en')) + '</option>'; }).join('');
      };
      srcEl.innerHTML =
        '<h3 id="wt-src-h">' + esc(d.name) + ': ' + vs.length + ' dated copies of the ' + esc(d.doc) + '</h3>' +
        '<p class="src">' + esc(d.domain) + ', in ' + esc(LANG_NAME[d.lang] || d.lang) + '. A fictional service with fictional terms, written for this demo.</p>' +
        '<p class="small" id="wt-pick-l" style="margin:14px 0 0">Updates since the oldest copy of ' + esc(fmtDate(vs[0].date, 'en')) + '. Pick one to see what it changed.</p>' +
        '<div class="choice wt-pick" role="group" aria-labelledby="wt-pick-l">' + buttons + '</div>' +
        '<p class="sr" id="wt-tl-help">Shows what this update changed compared with the copy before it.</p>' +
        '<p class="wt-vinfo small">' + info + '</p>' +
        '<details' + (state.since || state.to - state.from > 1 ? ' open' : '') + '><summary>Compare any two dates</summary>' +
        '<div class="wt-range">' +
          '<div class="field"><label class="lbl" for="wt-from">Compare the version of</label><select id="wt-from">' + opts(state.from) + '</select></div>' +
          '<div class="field"><label class="lbl" for="wt-to">with the version of</label><select id="wt-to">' + opts(state.to) + '</select></div>' +
          '<div class="field"><label class="lbl" for="wt-since">Or: I signed up on</label><input type="date" id="wt-since" value="' + esc(state.since) + '" max="' + esc(vs[vs.length - 1].date) + '"></div>' +
          '<p class="hint" id="wt-since-hint" aria-live="polite"></p>' +
        '</div></details>';
    }

    /* ---------------- results ---------------- */
    function forYou(c) {
      var l = state.lang;
      if (c.direction === 'worse') return '<span class="worse">' + esc(tr('worse', l)) + '</span>';
      if (c.direction === 'better') return '<span>' + esc(tr('better', l)) + '</span>';
      if (c.direction === 'unclear') return '<span class="other">' + esc(tr('unclear', l)) + '</span>';
      return '<span class="other">' + esc(tr('changed', l)) + '</span>';
    }
    function quoteBlock(q, label, dateIso, docLang) {
      var l = state.lang;
      return '<p class="wq"><small>' + esc(label) + (dateIso ? ', ' + esc(fmtDate(dateIso, l)) : '') + '</small>' +
        (q ? '<span class="q" lang="' + esc(docLang) + '">' + esc(q) + '</span>' : '<small>' + esc(tr('notInText', l)) + '</small>') + '</p>';
    }

    function wordsHTML(words, side) {
      // side: 'old' -> '=' and '-' ; 'new' -> '=' and '+' ; 'both' -> all, inline
      var l = state.lang;
      return words.map(function (w) {
        if (w.op === '=') return esc(side === 'old' && w.oldText != null ? w.oldText : w.text);
        if (w.op === '-' && side !== 'new') return '<del class="wt-del"><span class="sr">' + esc(tr('removed', l)) + ': </span>' + esc(w.text) + '</del>';
        if (w.op === '+' && side !== 'old') return '<ins class="wt-ins"><span class="sr">' + esc(tr('added', l)) + ': </span>' + esc(w.text) + '</ins>';
        return '';
      }).join('');
    }

    function diffHTML(r, docLang) {
      var l = state.lang, uni = layout() === 'uni';
      var out = [], sameRun = 0;
      var flushSame = function () {
        if (sameRun) out.push('<div class="wt-r gap">' + esc(sameRun === 1 ? tr('unchanged1', l) : tr('unchangedN', l, { n: sameRun })) + '</div>');
        sameRun = 0;
      };
      r.rows.forEach(function (row) {
        var text = row.new != null ? row.new : row.old;
        var head = isHeading(text);
        if (row.type === 'same' && state.onlyChanges && !head) { sameRun++; return; }
        flushSame();
        var g, o = '', n = '', cls = row.type + (head && row.type === 'same' ? ' head' : '');
        var labO = '<span class="lab">' + esc(tr('oldClause', l)) + '</span>', labN = '<span class="lab">' + esc(tr('newClause', l)) + '</span>';
        if (row.type === 'same') { g = ''; o = esc(row.old); n = esc(row.new); }
        else if (row.type === 'added') {
          g = '+';
          n = '<ins class="wt-ins"><span class="sr">' + esc(tr('added', l)) + ': </span>' + esc(row.new) + '</ins>';
        } else if (row.type === 'removed') {
          g = '−';
          o = '<del class="wt-del"><span class="sr">' + esc(tr('removed', l)) + ': </span>' + esc(row.old) + '</del>';
        } else {
          g = '~';
          o = wordsHTML(row.words, 'old');
          n = wordsHTML(row.words, 'new');
        }
        var gl = '<span class="g" aria-hidden="true">' + g + '</span>';
        var srKind = row.type === 'same' ? '' : '<span class="sr">' + esc(row.type === 'changed' ? tr('changedClause', l) : row.type === 'added' ? tr('added', l) : tr('removed', l)) + '. </span>';
        if (uni) {
          var body = row.type === 'changed' ? wordsHTML(row.words, 'both') : row.type === 'added' ? n : row.type === 'removed' ? o : esc(row.new);
          out.push('<div class="wt-r ' + cls + '" lang="' + esc(docLang) + '">' + gl + '<div class="n">' + srKind + body + '</div></div>');
          return;
        }
        var oc = '', nc = '';
        if (row.type === 'same') { oc = o; nc = n; }
        else if (row.type === 'added') nc = srKind + labN + n;
        else if (row.type === 'removed') oc = srKind + labO + o;
        else { oc = srKind + labO + o; nc = labN + n; }
        out.push('<div class="wt-r ' + cls + '" lang="' + esc(docLang) + '">' + gl + '<div class="o">' + oc + '</div><div class="n">' + nc + '</div></div>');
      });
      flushSame();
      return out.join('');
    }

    function evidenceNote(r, meta) {
      var l = state.lang;
      var lines = [];
      lines.push('# Terms change: ' + meta.name);
      lines.push('');
      lines.push('- Site: ' + meta.domain);
      lines.push('- Old version: ' + meta.oldLabel + ' (SHA-256 ' + meta.oldFp + ')');
      lines.push('- New version: ' + meta.newLabel + ' (SHA-256 ' + meta.newFp + ')');
      lines.push('- Compared with ' + r.engine + ' on this device. Clauses: ' + r.stats.changed + ' changed, ' + r.stats.added + ' added, ' + r.stats.removed + ' removed.');
      lines.push('');
      lines.push('## Commitment changes');
      if (!r.commitmentChanges.length) lines.push('', 'None of the seven commitments Veto reads changed.');
      r.commitmentChanges.forEach(function (c) {
        lines.push('', '- ' + pick(c.say, l));
        lines.push('  - Old: ' + (c.quotes.old ? '"' + c.quotes.old + '"' : '(not stated)'));
        lines.push('  - New: ' + (c.quotes.new ? '"' + c.quotes.new + '"' : '(not stated)'));
      });
      lines.push('', '## Clauses added or removed');
      r.clauses.forEach(function (c) {
        if (c.type === 'added') lines.push('- Added: "' + c.new + '"');
        else if (c.type === 'removed') lines.push('- Removed: "' + c.old + '"');
        else lines.push('- Changed: "' + c.old + '" -> "' + c.new + '"');
      });
      lines.push('', 'Veto reads text with rules, not legal judgement. Check the quotes against the stored copies; this note is not legal advice.');
      return lines.join('\n');
    }

    function currentPair() {
      var d = curDoc();
      if (d) {
        var a = d.versions[state.from], b = d.versions[state.to];
        return {
          a: a.text, b: b.text, key: d.id + ':' + state.from + ':' + state.to, docLang: d.lang,
          meta: { name: d.name, domain: d.domain, oldLabel: a.label + ' (' + a.date + ')', newLabel: b.label + ' (' + b.date + ')', oldDate: a.date, newDate: b.date }
        };
      }
      if (!state.pasteA.trim() && !state.pasteB.trim()) return null;
      return { a: state.pasteA, b: state.pasteB, key: null, docLang: '', meta: { name: 'pasted text', domain: 'not given', oldLabel: 'older text as pasted', newLabel: 'newer text as pasted', oldDate: '', newDate: '' } };
    }

    function renderResults(announce) {
      var l = state.lang;
      var p = currentPair();
      lastPair = p;
      if (!p) {
        lastResult = null;
        resEl.innerHTML = '<h2 id="wt-res-h">What changed</h2><p class="wt-none" id="wt-sum">Paste an older and a newer version below, then choose Compare.</p>';
        dboxEl.innerHTML = '';
        proofEl.innerHTML = '<h2 id="wt-proof-h">Dated proof</h2><p class="wt-none">Nothing compared yet.</p>';
        return;
      }
      var r = diff(p.a, p.b, p.key);
      lastResult = r;
      var docLang = p.docLang || r.lang;
      var worse = r.commitmentChanges.filter(function (c) { return c.worse; }).length;
      var n = r.commitmentChanges.length;
      var head = p.meta.oldDate ? tr('sumHead', l, { a: fmtDate(p.meta.oldDate, l), b: fmtDate(p.meta.newDate, l) }) + ', ' : '';
      var sum, sumPlain;
      if (r.identical) sum = sumPlain = tr('same', l);
      else {
        var commit = n === 0 ? tr('sumCommit0', l) : (n === 1 ? tr('sumCommit1', l, { w: worse }) : tr('sumCommit', l, { n: n, w: worse }));
        if (!head) commit = commit.charAt(0).toUpperCase() + commit.slice(1);
        var clauses = tr('sumClauses', l, { c: r.stats.changed, a: r.stats.added, r: r.stats.removed });
        sum = esc(head) + '<b>' + esc(commit) + '</b> <span class="small">' + esc(clauses) + '</span>';
        sumPlain = head + commit + ' ' + clauses;
      }

      var table = '';
      if (n) {
        table = '<div class="scroll"><table class="stack wt-ct"><caption class="sr">' + esc(tr('what', l)) + ', ' + esc(tr('before', l)) + ', ' + esc(tr('now', l)) + '</caption>' +
          '<thead><tr><th scope="col">' + esc(tr('what', l)) + '</th><th scope="col">' + esc(tr('before', l)) + '</th><th scope="col">' + esc(tr('now', l)) + '</th><th scope="col">' + esc(tr('forYou', l)) + '</th></tr></thead><tbody>' +
          r.commitmentChanges.map(function (c) {
            return '<tr class="' + esc(c.direction) + '">' +
              '<td class="f" data-l="' + esc(tr('what', l)) + '">' + esc(pick(c.label, l)) +
                '<details><summary>' + esc(tr('showQuotes', l)) + '</summary>' +
                  quoteBlock(c.quotes.old, tr('oldClause', l), p.meta.oldDate, docLang) +
                  quoteBlock(c.quotes.new, tr('newClause', l), p.meta.newDate, docLang) +
                '</details></td>' +
              '<td class="ch" data-l="' + esc(tr('before', l)) + '">' + esc(pick(c.fromText, l)) + '</td>' +
              '<td class="ch" data-l="' + esc(tr('now', l)) + '">' + esc(pick(c.toText, l)) + '</td>' +
              '<td data-l="' + esc(tr('forYou', l)) + '">' + forYou(c) + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      } else if (!r.identical) table = '<p class="wt-none">' + esc(tr('noCommitTable', l)) + '</p>';

      resEl.innerHTML =
        '<h2 id="wt-res-h">What this change does to you</h2>' +
        '<p class="wt-sum" id="wt-sum">' + sum + '</p>' + table;

      var lay = layout();
      dboxEl.innerHTML = r.identical ? '' :
        '<div class="wt-dtools"><h2 id="wt-diff-h">Clause by clause</h2>' +
          '<div class="choice" role="group" aria-label="Layout"><button type="button" data-layout="sbs" aria-pressed="' + (lay === 'sbs') + '">Side by side</button><button type="button" data-layout="uni" aria-pressed="' + (lay === 'uni') + '">One column</button></div>' +
          '<label class="check"><input type="checkbox" id="wt-only"' + (state.onlyChanges ? ' checked' : '') + '><span>Only changes</span></label>' +
        '</div>' +
        '<ul class="wt-legend" aria-label="Legend"><li><ins class="wt-ins">' + esc(tr('added', l)) + '</ins></li><li><del class="wt-del">' + esc(tr('removed', l)) + '</del></li>' +
          '<li><span aria-hidden="true">~</span> ' + esc(tr('changedClause', l)) + '</li><li class="small">Computed in ' + esc(String(r.ms)) + ' ms on this device' + (r.truncated ? '. Very long text: only the start and end were aligned clause by clause.' : '') + '</li></ul>' +
        (lay === 'sbs' ? '<div class="wt-cols" aria-hidden="true"><span></span><span>' + esc(tr('oldClause', l)) + (p.meta.oldDate ? ', ' + esc(fmtDate(p.meta.oldDate, l)) : '') + '</span><span>' + esc(tr('newClause', l)) + (p.meta.newDate ? ', ' + esc(fmtDate(p.meta.newDate, l)) : '') + '</span></div>' : '') +
        '<div class="wt-diff' + (lay === 'uni' ? ' uni' : '') + '" aria-labelledby="wt-diff-h">' + diffHTML(r, docLang) + '</div>';
      if (announce !== false) { var live = $('wt-live'); if (live) { live.textContent = ''; live.textContent = sumPlain; } }

      // proof
      var fa = fingerprint(p.a), fb = fingerprint(p.b);
      p.meta.oldFp = fa; p.meta.newFp = fb;
      proofEl.innerHTML =
        '<div class="cols2"><div>' +
          '<h2 id="wt-proof-h">Every copy has a fingerprint anyone can check</h2>' +
          '<p>Each stored copy gets a SHA-256 fingerprint. The same text always gives the same fingerprint, so a consumer organisation or a regulator can check that a quote comes from the copy it names.</p>' +
          '<p class="src">A fingerprint proves which text, not when. The dates here belong to the fictional demo; the crawler on the roadmap would record when it fetched each page.</p>' +
          '<div class="row"><button type="button" class="btn secondary" data-act="copy">Copy as evidence note</button></div>' +
          '<p class="wt-status" id="wt-copy-status" aria-live="polite"></p>' +
        '</div><div>' +
          '<dl><dt>Old</dt><dd>' + esc(p.meta.oldLabel) + '<br>' + esc(fa) + '</dd><dt>New</dt><dd>' + esc(p.meta.newLabel) + '<br>' + esc(fb) + '</dd>' +
          '<dt>Engine</dt><dd>' + esc(r.engine) + '</dd></dl>' +
          '<label class="sr" for="wt-note">Evidence note, Markdown</label><textarea id="wt-note" class="code" readonly hidden></textarea>' +
        '</div></div>';
    }

    /* ---------------- sector table (from Veto.audit only) ---------------- */
    function renderFairness() {
      var f = H && typeof H.fairness === 'function' ? H.fairness(V.audit) : null;
      if (!f) {
        fxEl.innerHTML = '<h2 id="wt-fx-h">Sector table</h2><p class="wt-none">The audit file <code>data/audit-agg.js</code> did not load.</p>';
        return;
      }
      var when = f.from && f.to && f.from !== f.to ? fmtDate(f.from, 'en') + ' to ' + fmtDate(f.to, 'en') : fmtDate(f.from || f.to, 'en');
      var rows = f.rows.map(function (r) {
        if (!r.scored) {
          return '<tr><td data-l="Sector">' + esc(r.sector) + '</td><td class="num" data-l="Scored (n)">0</td><td data-l="1+ pattern" colspan="3">No site in this sector could be scored (' + r.sites + ' listed)</td></tr>';
        }
        var a = pct(r.withPattern, r.scored), g = pct(r.gated, r.scored);
        return '<tr><td data-l="Sector">' + esc(r.sector) + (r.small ? ' <span class="small">(small n)</span>' : '') + '</td>' +
          '<td class="num" data-l="Scored (n)">' + r.scored + '</td>' +
          '<td class="num" data-l="1+ pattern">' + r.withPattern + ' of ' + r.scored + ', ' + a + '%</td>' +
          '<td class="barc" aria-hidden="true"><div class="bar"><i style="width:' + a + '%"></i></div></td>' +
          '<td class="num" data-l="Behind login">' + r.gated + ' of ' + r.scored + ', ' + g + '%</td></tr>';
      }).join('');
      var t = f.total;
      fxEl.innerHTML =
        '<h2 id="wt-fx-h">Sector fairness index</h2>' +
        '<p>Our audit, ' + esc(when) + '. Two shares side by side, not one score: weighting them into a single number would be our invention. Sorted by the first share; sector totals only, no brands.</p>' +
        '<div class="scroll"><table class="stack wt-fx"><caption class="sr">Per sector: scored sites, sites with at least one pressure pattern, sites where human contact needs a login</caption>' +
          '<thead><tr><th scope="col">Sector</th><th scope="col" class="num">Scored (n)</th><th scope="col" class="num">At least 1 pattern</th><th scope="col"><span class="sr">Share as a bar</span></th><th scope="col" class="num">Contact behind login</th></tr></thead>' +
          '<tbody>' + rows + '</tbody>' +
          '<tfoot><tr><td data-l="Sector">All sectors</td><td class="num" data-l="Scored (n)">' + t.scored + '</td><td class="num" data-l="1+ pattern">' + t.withPattern + ' of ' + t.scored + ', ' + pct(t.withPattern, t.scored) + '%</td>' +
          '<td class="barc" aria-hidden="true"><div class="bar"><i style="width:' + pct(t.withPattern, t.scored) + '%"></i></div></td>' +
          '<td class="num" data-l="Behind login">' + t.gated + ' of ' + t.scored + ', ' + pct(t.gated, t.scored) + '%</td></tr></tfoot>' +
        '</table></div>' +
        '<p class="src">Computed in your browser from <code>data/audit-agg.js</code>, with the same denominators as the audit: a share is out of the sector’s scored sites. Small n: fewer than 5 scored sites, so one site moves the share by 20 points or more. <a href="#audit">Method and limits</a>.</p>';
    }

    function renderScale() {
      scaleEl.innerHTML =
        '<h2 id="wt-scale-h">From one person’s check to a public record</h2>' +
        '<p>Today this page compares copies you have. Scaled up, the same engine keeps a dated record of what Belgian sites commit you to, so a change can be shown the day it happens.</p>' +
        '<table class="stack wt-steps"><caption class="sr">What is built and what is on the roadmap</caption><thead><tr><th scope="col">Status</th><th scope="col">What</th></tr></thead><tbody>' +
          '<tr><td data-l="Status"><span class="status built">Built</span></td><td data-l="What">The diff engine on this page: clause alignment, word-level marks, the seven commitments read with Veto’s fine-print rules, quotes checked against the text, SHA-256 fingerprints. EN, NL and FR, on this device.</td></tr>' +
          '<tr><td data-l="Status"><span class="status research">Roadmap</span></td><td data-l="What">A crawler that reads public terms pages only: no login, no account, no personal data, robots.txt respected, one visit per site per day. It stores each new version with the time it was fetched and its fingerprint.</td></tr>' +
          '<tr><td data-l="Status"><span class="status research">Roadmap</span></td><td data-l="What">A public list of commitment cards for Belgian sites, each line with its quote and the date it was first seen, and a change feed that consumer organisations and regulators can follow.</td></tr>' +
          '<tr><td data-l="Status"><span class="status research">Roadmap</span></td><td data-l="What">For people: “tell me when the terms of a service I pay for change”, with the table above instead of a 20-page e-mail.</td></tr>' +
        '</tbody></table>' +
        '<p class="src">Nothing beyond the first line is built. Brand names stay out of anything we publish until the legal review of the crawler is done.</p>';
    }

    /* ---------------- render everything ---------------- */
    function renderAll(announce) {
      renderModes();
      renderSource();
      renderResults(announce);
    }

    /* ---------------- events ---------------- */
    function setSinceHint(text) { var h = $('wt-since-hint'); if (h) h.textContent = text; }
    function applySince(value) {
      var d = curDoc(); if (!d) return;
      state.since = value;
      if (!value) { setSinceHint(''); return; }
      var vs = d.versions, idx = -1;
      for (var i = 0; i < vs.length; i++) if (vs[i].date <= value) idx = i;
      var hint;
      if (idx < 0) { idx = 0; hint = 'We have no copy older than ' + fmtDate(vs[0].date, 'en') + ', so this compares from the oldest copy we hold.'; }
      else hint = 'On ' + fmtDate(value, 'en') + ' the version of ' + fmtDate(vs[idx].date, 'en') + ' was in force. Compared with the newest copy.';
      state.from = idx; state.to = vs.length - 1;
      renderSource();
      renderResults();
      setSinceHint(idx === state.to ? 'On ' + fmtDate(value, 'en') + ' the newest version was already in force: nothing changed since.' : hint);
      var inp = $('wt-since'); if (inp) inp.focus();
    }

    function onClick(e) {
      var t = e.target.closest ? e.target.closest('button,a') : null;
      if (!t || !el.contains(t)) return;
      if (t.hasAttribute('data-mode')) {
        var m = t.getAttribute('data-mode');
        if (m === state.mode) return;
        state.mode = m; resetRange();
        renderAll();
        var b = modesEl.querySelector('[data-mode="' + m + '"]'); if (b) b.focus();
        return;
      }
      if (t.hasAttribute('data-ver')) {
        var d = curDoc(); if (!d) return;
        var i = +t.getAttribute('data-ver');
        if (i === 0) { state.from = 0; state.to = Math.min(1, d.versions.length - 1); }
        else { state.from = i - 1; state.to = i; }
        state.since = '';
        renderSource(); renderResults();
        var nb = srcEl.querySelector('[data-ver="' + i + '"]'); if (nb) nb.focus();
        return;
      }
      if (t.hasAttribute('data-layout')) {
        state.layout = t.getAttribute('data-layout');
        renderResults(false);
        var lb = dboxEl.querySelector('[data-layout="' + state.layout + '"]'); if (lb) lb.focus();
        return;
      }
      var act = t.getAttribute('data-act');
      if (act === 'example' && docs.length) {
        var vs = docs[0].versions;
        state.pasteA = vs[0].text; state.pasteB = vs[vs.length - 1].text;
        renderSource(); renderResults();
        var st = $('wt-pstatus'); if (st) st.textContent = 'Filled in the oldest and newest ' + docs[0].name + ' terms. Edit either side and choose Compare.';
      } else if (act === 'compare') {
        readPaste(); renderResults();
        var st2 = $('wt-pstatus'); if (st2) st2.textContent = lastResult ? 'Compared.' : 'Both boxes are empty.';
      } else if (act === 'clear') {
        state.pasteA = ''; state.pasteB = '';
        renderSource(); renderResults();
        var a = $('wt-a'); if (a) a.focus();
      } else if (act === 'copy') copyNote();
    }
    function readPaste() {
      var a = $('wt-a'), b = $('wt-b');
      if (a) state.pasteA = a.value;
      if (b) state.pasteB = b.value;
    }
    function onChange(e) {
      var t = e.target;
      if (t.id === 'wt-from' || t.id === 'wt-to') {
        var v = +t.value;
        if (t.id === 'wt-from') state.from = v; else state.to = v;
        state.since = '';
        renderSource(); renderResults();
        var s = $(t.id); if (s) s.focus();
      } else if (t.id === 'wt-since') applySince(t.value);
      else if (t.id === 'wt-only') { state.onlyChanges = t.checked; renderResults(false); var o = $('wt-only'); if (o) o.focus(); }
    }
    function onInput(e) {
      if (e.target.id !== 'wt-a' && e.target.id !== 'wt-b') return;
      if (timer) root.clearTimeout(timer);
      timer = root.setTimeout(function () {
        timer = null;
        if (!alive) return;
        readPaste();
        // update results only, keep focus and caret in the textarea
        renderResults(false);
      }, 400);
    }
    function onNarrow() { if (alive && !state.layout && lastResult) renderResults(false); }
    function copyNote() {
      var st = $('wt-copy-status'), ta = $('wt-note');
      if (!lastResult || !lastPair) return;
      var text = evidenceNote(lastResult, lastPair.meta);
      var fallback = function () {
        if (!ta) return;
        ta.hidden = false; ta.value = text; ta.focus(); ta.select();
        if (st) st.textContent = 'Copying is blocked here. The note is selected below: press Ctrl+C (or Cmd+C).';
      };
      try {
        if (root.navigator && root.navigator.clipboard && typeof root.navigator.clipboard.writeText === 'function') {
          root.navigator.clipboard.writeText(text).then(function () {
            if (st) st.textContent = 'Copied the evidence note (Markdown, ' + text.length + ' characters).';
            if (ta) { ta.hidden = false; ta.value = text; }
          }, fallback);
        } else fallback();
      } catch (err) { fallback(); }
    }

    el.addEventListener('click', onClick);
    el.addEventListener('change', onChange);
    el.addEventListener('input', onInput);
    if (narrowMq && narrowMq.addEventListener) narrowMq.addEventListener('change', onNarrow);

    var unsub = null;
    if (app && typeof app.onSettings === 'function') {
      try {
        unsub = app.onSettings(function (s) {
          if (!alive || !s) return;
          if (LANGS.indexOf(s.lang) >= 0 && s.lang !== state.lang) { state.lang = s.lang; renderResults(false); }
        });
      } catch (e) { unsub = null; }
    }

    renderAll(false);
    renderFairness();
    renderScale();

    return function cleanup() {
      alive = false;
      if (timer) root.clearTimeout(timer);
      el.removeEventListener('click', onClick);
      el.removeEventListener('change', onChange);
      el.removeEventListener('input', onInput);
      if (narrowMq && narrowMq.removeEventListener) narrowMq.removeEventListener('change', onNarrow);
      if (typeof unsub === 'function') { try { unsub(); } catch (e) { /* ignore */ } }
      el.innerHTML = '';
    };
  }

  (V.views = V.views || []).push({ id: 'watch', title: 'Terms watch', order: 7, mount: mount });
})(typeof globalThis !== 'undefined' ? globalThis : this);
