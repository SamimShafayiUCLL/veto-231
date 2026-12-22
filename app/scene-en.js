/* Veto.sceneEn: an English version of each fictional demo page that is written in Dutch or French. The visitor can switch between it
   and the original, and Veto reads whichever is shown, like any other page. The words come from one table, data/scene-en.js.
   Views resolve a scene ONCE through view(), so everything after that sees lang 'en' on the English version. The measurements
   (lab, gold, pilot) never use this file.

     has(scene)               true when the scene is not English and has a table.
     isOn(scene, lang)        English is the default. The visitor's choice ('1' or '0' in localStorage veto.pageEn) always wins;
                              without one, a reader whose Veto speaks the page's own language sees the original.
     set(on), onChange(fn)    store the choice; onChange returns an unsubscribe.
     view(scene, on)          the scene itself, or a derived scene with lang 'en', original, html() and bind().
     missing(scene, root?)    strings without an English version: in the scene's HTML, or (with root) left on the live English page.
     caption(scene, texts?)   HTML: the sentence about the page's language and the button (data-act="page-en"), or ''.
     words(scene, texts?)     the same as { text, label }, for a view that builds it from nodes; null when there is no switch.

   The page is read in an inert <template>, only text nodes and attributes change, and nothing from a page is ever run. */
(function (root) {
  'use strict';
  var V = root.Veto = root.Veto || {};

  var KEY = 'veto.pageEn';
  var ATTRS = ['aria-label', 'placeholder', 'title', 'alt', 'value'];
  var LANG_NAME = { nl: 'Dutch', fr: 'French', de: 'German' };
  var TEXTS = { names: LANG_NAME, orig: 'The page is in {x}.', shown: 'Shown in English; the original page is in {x}.', read: 'Read it in English', back: 'Show the original' };
  var AMOUNT = /(?:€|\bEUR\b)\s?(\d+(?:[.,]\d{1,2})?)|(\d+(?:[.,]\d{1,2})?)\s?€/g;
  var memory = null, listeners = [];

  function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function source(scene) { return (scene && scene.original) || scene; }
  function tableOf(scene) {
    var s = source(scene), d = V.sceneEnData;
    return (s && d && Object.prototype.hasOwnProperty.call(d, s.id)) ? d[s.id] : null;
  }
  function has(scene) { var s = source(scene); return !!(s && s.lang && s.lang !== 'en' && tableOf(s)); }

  // the choice is in storage; memory only holds it when storage cannot (private mode, blocked, full)
  function stored() {
    var v = memory;
    if (v === null) try { v = root.localStorage.getItem(KEY); } catch (e) { /* storage blocked */ }
    return v === '0' || v === '1' ? v : null;
  }
  function isOn(scene, lang) {
    var v = stored(), s = source(scene);
    if (v === '0') return false;
    if (v === '1') return true;
    return !(s && lang && s.lang === lang);
  }
  function set(on) {
    var v = on ? '1' : '0';
    try { root.localStorage.setItem(KEY, v); memory = null; } catch (e) { memory = v; }
    listeners.slice().forEach(function (fn) { fn(!!on); });
  }
  function onChange(fn) {
    listeners.push(fn);
    return function () { listeners = listeners.filter(function (x) { return x !== fn; }); };
  }

  /* One string -> its English form, or null when the table has none. Amounts written the Dutch or French way ("28,48 €") become
     English ("€28.48") by rule; in a sentence the script computes they are the table's {amt}. */
  function translate(table, text) {
    var k = norm(text);
    if (Object.prototype.hasOwnProperty.call(table, k)) return table[k];
    var amounts = [];
    var k2 = k.replace(AMOUNT, function (all, a, b) { amounts.push('€' + (a || b).replace(',', '.')); return '{amt}'; });
    if (!amounts.length) return null;
    var hit = Object.prototype.hasOwnProperty.call(table, k2) ? table[k2] : (/\p{L}/u.test(k2.replace(/\{amt\}/g, '')) ? null : k2);
    if (hit === null) return null;
    var i = 0;
    return hit.replace(/\{amt\}/g, function () { return amounts[i++]; });
  }
  // the same, keeping the white space around it; null when nothing changes
  function replacement(table, raw) {
    var k = norm(raw);
    if (!k) return null;
    var en = translate(table, k);
    if (en === null || en === k) return null;
    return /^\s*/.exec(raw)[0] + en + /\s*$/.exec(raw)[0];
  }

  // Veto's own words inside the page are left alone. The mark on the whole stage (app/playground.js) is for the browser extension, not for this.
  function skipped(el) { return !!(el && el.closest && el.closest('script,style,[data-veto-ignore]:not([data-veto-stage])')); }
  function attrApplies(el, a) { return el.hasAttribute(a) && (a !== 'value' || (el.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(el.getAttribute('type') || ''))); }
  // every text node and translatable attribute under (and including) a node: fn(value, write(newValue))
  function each(node, fn) {
    if (node.nodeType === 3) {
      if (!skipped(node.parentNode)) fn(node.nodeValue, function (v) { node.nodeValue = v; });
      return;
    }
    if (node.nodeType !== 1 && node.nodeType !== 11) return;
    if (node.nodeType === 1) {
      if (skipped(node)) return;
      ATTRS.forEach(function (a) { if (attrApplies(node, a)) fn(node.getAttribute(a), function (v) { node.setAttribute(a, v); }); });
    }
    for (var c = node.firstChild; c; c = c.nextSibling) each(c, fn);
  }
  function translateTree(table, node) {
    each(node, function (value, write) { var v = replacement(table, value); if (v !== null) write(v); });
  }

  /* A language switch drawn on the page (the site strip, a header) shows EN as the current one. */
  function markEnglish(tree) {
    var seen = [];
    Array.prototype.forEach.call(tree.querySelectorAll('span,b'), function (el) {
      var box = el.parentNode;
      if (!box || box.nodeType !== 1 || seen.indexOf(box) >= 0) return;
      seen.push(box);
      var kids = Array.prototype.filter.call(box.children, function (c) { return c.getAttribute('aria-hidden') !== 'true'; });
      if (kids.length < 2 || !kids.every(function (c) { return /^(NL|FR|EN|DE)$/.test(c.textContent.trim()); })) return;
      var bold = kids.filter(function (c) { return c.tagName === 'B'; })[0];
      var cur = bold || kids.filter(function (c) { return /font-weight:\s*700/.test(c.getAttribute('style') || ''); })[0];
      if (!cur) return;
      var other = kids.filter(function (c) { return c !== cur; })[0];
      var en = kids.filter(function (c) { return c.textContent.trim() === 'EN'; })[0];
      if (bold) {
        if (!en || en === bold) return;
        var strong = bold.cloneNode(false), plain = en.cloneNode(false);   // the highlight moves, the order stays
        strong.textContent = en.textContent;
        plain.textContent = bold.textContent;
        box.replaceChild(plain, bold);
        box.replaceChild(strong, en);
        return;
      }
      var on = cur.getAttribute('style'), off = other.getAttribute('style') || '';
      if (!en) {
        var sep = box.querySelector('[aria-hidden="true"]');
        if (sep) box.appendChild(sep.cloneNode(true));
        en = cur.cloneNode(false);
        en.textContent = 'EN';
        box.appendChild(en);
      }
      cur.setAttribute('style', off);
      en.setAttribute('style', on);
    });
  }

  function view(scene, on) {
    if (!on || !has(scene) || typeof document === 'undefined') return source(scene) || scene;
    var src = source(scene), table = tableOf(src);
    var v = Object.create(src);
    v.lang = 'en';
    v.original = src;
    v.html = function (ctx) {
      var tpl = document.createElement('template');
      tpl.innerHTML = src.html(Object.assign({}, ctx, { lang: src.lang }));
      translateTree(table, tpl.content);
      markEnglish(tpl.content);
      return tpl.innerHTML;
    };
    v.bind = function (el, ctx) {
      var cleanup = typeof src.bind === 'function' ? src.bind(el, Object.assign({}, ctx, { lang: 'en' })) : null;
      var scope = (el.querySelector && el.querySelector('.s-' + src.id)) || el;
      translateTree(table, scope);
      var mo = null;
      if (typeof MutationObserver === 'function') {
        // what the scene's script writes later; a string that is not a key is left alone, so this cannot loop
        mo = new MutationObserver(function (records) {
          records.forEach(function (r) {
            if (r.type === 'childList') Array.prototype.forEach.call(r.addedNodes, function (n) { translateTree(table, n); });
            else if (r.type === 'characterData') translateTree(table, r.target);
            else if (!skipped(r.target) && attrApplies(r.target, r.attributeName)) {
              var next = replacement(table, r.target.getAttribute(r.attributeName));
              if (next !== null) r.target.setAttribute(r.attributeName, next);
            }
          });
        });
        mo.observe(scope, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
      }
      return function () {
        if (mo) { mo.disconnect(); mo = null; }
        if (typeof cleanup === 'function') cleanup();
      };
    };
    return v;
  }

  /* The English of a text read from a live element of the original page: every piece of text in it is put into English where it
     stands in the line, so a label made of several parts ("Annuel", "9,99 €", "/mois") reads as one. null when nothing changes. */
  function lineOf(scene, el, line) {
    var table = scene && !scene.original && has(scene) ? tableOf(scene) : null, out = '', pos = 0, changed = false;
    if (!table || !line) return null;
    var whole = translate(table, line);
    if (whole !== null) return whole === norm(line) ? null : whole;
    var walk = el.ownerDocument.createTreeWalker(el, 4), n;
    while ((n = walk.nextNode())) {
      var k = norm(n.nodeValue), at = k ? line.indexOf(k, pos) : -1, en = at < 0 ? null : translate(table, k);
      if (at < 0) continue;
      if (en !== null && en !== k) changed = true;
      out += line.slice(pos, at) + (en === null ? k : en);
      pos = at + k.length;
    }
    return changed ? out + line.slice(pos) : null;
  }

  // letters that are not just an address
  function wordy(s) { return /\p{L}/u.test(s) && !/^(?:https?:\/\/\S+|\S+@\S+\.[a-z]{2,}|[\w-]+(?:\.[\w-]+)*\.example(?:\/\S*)?)$/i.test(s); }
  function missing(scene, liveRoot) {
    var src = source(scene), table = tableOf(src), out = [];
    if (!table) return out;
    var node = liveRoot, values = null;
    if (liveRoot) {
      values = {};
      Object.keys(table).forEach(function (k) { values[norm(table[k])] = true; });
    } else {
      var tpl = document.createElement('template');
      tpl.innerHTML = src.html({ lang: src.lang });
      node = tpl.content;
    }
    each(node, function (value) {
      var k = norm(value);
      if (!wordy(k)) return;
      var en = translate(table, k);
      var ok = liveRoot
        ? (en === null || en === k) && (values[k] || values[k.replace(AMOUNT, '{amt}')] || !wordy(k.replace(AMOUNT, '')))
        : en !== null;
      if (!ok && out.indexOf(k) < 0) out.push(k);
    });
    return out;
  }

  function words(scene, texts) {
    if (!has(scene)) return null;
    var t = texts || TEXTS, src = source(scene), english = !!scene.original;
    var name = (t.names || LANG_NAME)[src.lang] || src.lang;
    return { text: (english ? t.shown : t.orig).replace('{x}', name), label: english ? t.back : t.read };
  }
  function caption(scene, texts) {
    var w = words(scene, texts);
    return w ? esc(w.text) + ' <button type="button" class="link" data-act="page-en">' + esc(w.label) + '</button>' : '';
  }

  V.sceneEn = { has: has, isOn: isOn, set: set, onChange: onChange, view: view, missing: missing, words: words, caption: caption, lineOf: lineOf };
})(typeof globalThis !== 'undefined' ? globalThis : this);
