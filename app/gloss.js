/* Veto.gloss: an English line under every quote the showcase shows in Dutch, French or German.
   The site and Veto's own notes are English; text quoted from a foreign page, button names, sample messages and scene snippets keep their
   original wording (it is evidence) and get an English gloss next to it. Translations come from data/gloss.js
   (Veto.glossData = { nl: { "original": "English" }, fr: {...}, de: {...} }) and, after it, from the tables that show the demo pages in
   English (data/scene-en.js), so a new demo page needs no second translation. Both are keyed by the exact original string
   (trimmed, whitespace collapsed). A string that is not in the table gets no gloss, never a guess. Text the visitor typed, pasted
   or uploaded is never in the table, so it is never glossed.

     Veto.gloss.block(original, lang, cls?, known?)  HTML: <span lang="xx">original</span> + a block line <span class="gloss">In English: “…”</span>
                                              (cls, e.g. 'q', is put on the original's span; known is an English line that comes with the data and wins over the table).
                                              Use under quotes and blockquotes.
     Veto.gloss.inline(original, lang)        HTML: <span lang="xx">“original”</span> <span class="gloss-i">(“English”)</span>. For a quoted
                                              button name or short snippet inside a sentence.
     Veto.gloss.line(original, lang, label?) HTML: only the English line, for text that already sits in its own element.
     Veto.gloss.annotate(codeBlock, lang)    marks the quoted foreign passages in a code block (prompt, agent card) and adds an English list after it.
     Veto.gloss.en(original, lang?)           the English string, or null.
     Veto.gloss.has(original, lang?)          true when there is a gloss.
     Veto.gloss.langOf(original, lang?)       the language (nl, fr, de) the table has the text in, or ''.
   lang is nl, fr or de. With no lang (or an unknown one) the three tables are searched; with lang 'en' nothing is glossed.
   Longer text is glossed sentence by sentence (a quote made of table sentences, with or without a trailing address), so a message
   and the quotes taken from it share entries. A quote clipped with an ellipsis finds the one entry that starts with it. */
(function (root) {
  'use strict';
  var V = root.Veto = root.Veto || {};
  var LANGS = ['nl', 'fr', 'de'];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  // case, quotes and punctuation do not matter for the second, looser lookup
  function loose(s) { return norm(s).toLowerCase().replace(/[’']/g, '').replace(/[^0-9a-zÀ-ɏ]+/g, ' ').trim(); }

  var TIME = /\b\d{1,2}:\d{2}\b/;
  var index = null;   // { lang: { exact: {}, loose: {}, single: {} } }, built on first use
  function build() {
    index = {};
    var data = V.glossData || {};
    LANGS.forEach(function (l) {
      var t = data[l] || {}, ex = {}, lo = {};
      Object.keys(t).forEach(function (k) { ex[norm(k)] = t[k]; var lk = loose(k); if (lk && !(lk in lo)) lo[lk] = t[k]; });
      var tm = {};   // entries with a clock time (a countdown): matched whatever the time shows
      Object.keys(t).forEach(function (k) { var m = TIME.exec(norm(k)); if (m) tm[loose(norm(k).replace(TIME, 'xtimex'))] = { en: t[k], t0: m[0] }; });
      index[l] = { exact: ex, loose: lo, time: tm, single: {} };
    });
    // the demo pages' own tables. A single word ("Hilfe") counts only when the language is stated: alone it could be a word of any language
    var pages = V.sceneEnData || {}, langs = V.sceneEnLang || {};
    Object.keys(pages).forEach(function (id) {
      var ix = index[langs[id]];
      if (!ix) return;
      Object.keys(pages[id]).forEach(function (k) {
        var en = pages[id][k], lk = loose(k);
        if (!lk || en === k || k.indexOf('{amt}') >= 0) return;
        var into = lk.indexOf(' ') < 0 ? ix.single : ix.loose;
        if (!(lk in into)) into[lk] = en;
      });
    });
  }
  function langsFor(lang) {
    if (lang === 'en') return [];
    // the stated language first; the engine's guess at a message's language can be wrong, and a table hit is an exact match anyway
    return LANGS.indexOf(lang) >= 0 ? [lang].concat(LANGS.filter(function (l) { return l !== lang; })) : LANGS;
  }
  function lookup(text, ls, stated) {
    var lk = null;
    for (var i = 0; i < ls.length; i++) { var e = index[ls[i]].exact[text]; if (typeof e === 'string') return { en: e, lang: ls[i] }; }
    lk = loose(text);
    if (!lk) return null;
    for (var j = 0; j < ls.length; j++) { var f = index[ls[j]].loose[lk]; if (typeof f === 'string') return { en: f, lang: ls[j] }; }
    var one = stated ? index[stated].single[lk] : null;
    return typeof one === 'string' ? { en: one, lang: stated } : null;
  }
  var URL_TAIL = /\s*((?:https?:\/\/|www\.)\S+)\s*$/i;
  // one piece of text: in the table as it is, or without an address at its end (the address is kept as it is)
  function piece(text, ls, stated) {
    var hit = lookup(text, ls, stated);
    if (hit) return hit;
    var m = URL_TAIL.exec(text);
    if (m) {
      hit = lookup(text.slice(0, m.index), ls, stated);
      if (hit) return { en: hit.en + ' ' + m[1], lang: hit.lang };
    }
    return null;
  }
  // a quote made of whole sentences from the table
  function bySentence(text, ls) {
    var parts = text.split(/(?<=[.!?\u2026]["\u201d\u00bb)]?)\s+/);
    if (parts.length < 2) return null;
    var out = [], lang = null;
    for (var i = 0; i < parts.length; i++) {
      var p = norm(parts[i]);
      if (!p) continue;
      var hit = piece(p, lang ? [lang] : ls);
      if (!hit) return null;
      lang = lang || hit.lang; out.push(hit.en);
    }
    return out.length ? { en: out.join(' '), lang: lang } : null;
  }
  function find(original, lang) {
    if (!index) build();
    var text = norm(original);
    if (text.length < 2) return null;
    var ls = langsFor(lang);
    if (!ls.length) return null;
    var hit = piece(text, ls, LANGS.indexOf(lang) >= 0 ? lang : '') || bySentence(text, ls);
    if (hit) return hit;
    // a countdown: the same text with another time
    var tt = TIME.exec(text);
    if (tt) {
      var ck = loose(text.replace(TIME, 'xtimex'));
      for (var d = 0; d < ls.length; d++) {
        var e = index[ls[d]].time[ck];
        if (e) return { en: e.en.split(e.t0).join(tt[0]), lang: ls[d] };
      }
    }
    // a quote clipped with an ellipsis: the one table entry that starts with it
    var clip = /^(.{20,}?)\s*(?:\u2026|\.\.\.)$/.exec(text);
    if (clip) {
      var pre = loose(clip[1]);
      for (var c = 0; c < ls.length; c++) {
        var lo = index[ls[c]].loose, ks = Object.keys(lo).filter(function (k) { return k.indexOf(pre) === 0; });
        if (ks.length === 1) return { en: lo[ks[0]], lang: ls[c] };
      }
    }
    return null;
  }

  function en(original, lang) { var h = find(original, lang); return h ? h.en : null; }
  // the language the table has the text in ('' when it is not in the table)
  function langOf(original, lang) { var h = find(original, lang); return h ? h.lang : ''; }
  function has(original, lang) { return !!find(original, lang); }

  function langAttr(lang, hit) {
    var l = hit ? hit.lang : (LANGS.indexOf(lang) >= 0 ? lang : '');
    return l ? ' lang="' + l + '"' : '';
  }
  // known: an English line that comes with the data itself (e.g. the audit's own translations); it wins over the table
  function resolve(original, lang, known) {
    if (typeof known === 'string' && norm(known) && /^[a-z]{2,3}$/.test(lang || '') && lang !== 'en') return { en: norm(known), lang: lang };
    return find(original, lang);
  }
  function block(original, lang, cls, known) {
    var hit = resolve(original, lang, known), c = cls ? ' class="' + esc(cls) + '"' : '';
    var la = langAttr(lang, hit);
    var o = (la || c) ? '<span' + c + la + '>' + esc(original) + '</span>' : esc(original);
    return hit ? o + '<span class="gloss" lang="en">In English: “' + esc(hit.en) + '”</span>' : o;
  }
  // only the English line, for text that is already on the page in its own element (a message bubble, a code block)
  function line(original, lang, label) {
    var hit = find(original, lang);
    return hit ? '<span class="gloss" lang="en">' + esc(label || 'In English') + ': \u201c' + esc(hit.en) + '\u201d</span>' : '';
  }
  // only the inline gloss, for a quoted element that is already on the page (the Veto label's <q lang>)
  function tail(original, lang) {
    var hit = find(original, lang);
    return hit ? '<span class="gloss-i" lang="en"> (\u201c' + esc(hit.en) + '\u201d)</span>' : '';
  }
  function inline(original, lang, known) {
    var hit = resolve(original, lang, known), la = langAttr(lang, hit);
    var o = la ? '<span' + la + '>“' + esc(original) + '”</span>' : '“' + esc(original) + '”';
    return hit ? o + ' <span class="gloss-i" lang="en">(“' + esc(hit.en) + '”)</span>' : o;
  }
  // Machine text shown as plain text in a code block (a prompt, an agent card) that quotes a foreign page: every quoted passage
  // (between “…” or "...") with a gloss gets a lang span, and the block is followed by one gloss list. Text content is unchanged,
  // so selecting and copying the block still gives the original text.
  function clear(el) {
    var next = el && el.nextElementSibling;
    if (next && next.hasAttribute('data-gloss-list')) next.parentNode.removeChild(next);
  }
  function annotate(el, lang) {
    if (!el) return;
    clear(el);
    var text = el.textContent, re = /(["\u201c])([^"\u201c\u201d\n]{3,}?)(["\u201d])/g, m, pos = 0, rows = [], seen = {};
    var doc = el.ownerDocument, frag = doc.createDocumentFragment();
    while ((m = re.exec(text))) {
      var inner = m[2], hit = find(inner, lang);
      if (!hit) continue;
      var start = m.index + 1;
      if (start > pos) frag.appendChild(doc.createTextNode(text.slice(pos, start)));
      var sp = doc.createElement('span'); sp.setAttribute('lang', hit.lang); sp.textContent = inner; frag.appendChild(sp);
      pos = start + inner.length;
      var k = norm(inner);
      if (!seen[k]) { seen[k] = 1; rows.push({ o: inner, en: hit.en, lang: hit.lang }); }
    }
    if (!rows.length) return;
    if (pos < text.length) frag.appendChild(doc.createTextNode(text.slice(pos)));
    el.textContent = ''; el.appendChild(frag);
    el.setAttribute('data-gloss-after', '');
    var box = doc.createElement('div');
    box.className = 'gloss gloss-list'; box.setAttribute('lang', 'en'); box.setAttribute('data-gloss-list', '');
    box.innerHTML = rows.map(function (r) {
      var o = r.o.length > 70 ? r.o.slice(0, 67) + '\u2026' : r.o;
      return '<span><span lang="' + r.lang + '">\u201c' + esc(o) + '\u201d</span> in English: \u201c' + esc(r.en) + '\u201d</span>';
    }).join('');
    el.parentNode.insertBefore(box, el.nextSibling);
  }

  V.gloss = { en: en, has: has, langOf: langOf, block: block, inline: inline, line: line, tail: tail, annotate: annotate, clear: clear, norm: norm, reset: function () { index = null; } };
})(typeof globalThis !== 'undefined' ? globalThis : this);
