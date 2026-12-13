/* Veto extension: the opt-in feedback log. Classic script; attaches to Veto.ext.feedback.
   Off by default (setting "feedbackLog"). When on, "Not a trick here" and "Veto missed a trick" add one small
   entry to the browser's local extension storage, key "feedback" (at most 2,000, the oldest drop out first).
   Nothing is ever sent: the person exports the entries as a file from the settings page and hands that file over.
   Every entry is cleaned here, in one place, before it is saved: see scrub() and clean(). */
(function (root) {
  'use strict';
  var V = root.Veto = root.Veto || {};
  var X = V.ext = V.ext || {};

  var KEY = 'feedback';
  var MAX_ENTRIES = 2000;
  var QUOTE_MAX = { false_alarm: 300, missed: 500 };
  var TYPES = ['false_alarm', 'missed'];
  var KINDS = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'scam', 'other'];
  var STAKES = ['money', 'data', 'safety', 'attention'];
  var LANGS = ['en', 'nl', 'fr', 'de'];
  var SCHEMA = 'veto-feedback/1';

  // ---------- the privacy scrub ----------
  function digits(s) { return (s.match(/\d/g) || []).length; }
  // Replace matches of re with tag, unless the match has fewer than minDigits digits (then it is not a number worth hiding).
  function blank(s, re, tag, minDigits) {
    return s.replace(re, function (m) { return minDigits && digits(m) < minDigits ? m : tag; });
  }
  // A web address becomes its host: no path, no query, no fragment, no user name or password, no port.
  function hostOnly(url) {
    var m = String(url).match(/^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^\/?#@]*@)?(\[[0-9a-f:.]+\]|[^\/?#:]+)/i);
    return m ? m[1].toLowerCase().replace(/^www\./, '') : '';
  }

  /* Text -> text with the personal parts blanked, whitespace collapsed, cut at max characters.
     Blanked: e-mail addresses, web addresses (host kept), IBANs, card-like numbers, phone numbers, any run of 6 or more
     digits, national ID numbers (Belgian, Swiss AHV, German Steuer-ID), and long mixed letter-and-digit codes (order
     numbers, tokens). Safe to run twice. */
  function scrub(text, max) {
    var s = String(text == null ? '' : text)
      .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠﻿]/g, ' ')
      .replace(/\s+/g, ' ').trim();
    s = s.replace(/\b(?:[a-z][a-z0-9+.\-]*:\/\/|www\.)[^\s<>"'`]+/gi, function (m) {
      var tail = (m.match(/[.,;:!?)\]]+$/) || [''])[0];
      var host = hostOnly(m.slice(0, m.length - tail.length));
      return (host || '[link]') + tail;
    });
    s = s.replace(/\b((?:[a-z0-9\-]+\.)+[a-z]{2,})(?::\d{1,5})?\/[^\s<>"'`]*/gi, function (m, host) { return host.toLowerCase().replace(/^www\./, ''); });
    s = s.replace(/[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}/gi, '[email]');
    s = blank(s, /\b[a-z]{2}\d{2}(?:[ \-]?[a-z0-9]{3,4}){3,8}\b/gi, '[iban]', 8);
    s = blank(s, /\b\d{4}[ \-]\d{6}[ \-]\d{5}\b|\b\d{4}(?:[ \-]\d{4}){2,3}(?:[ \-]\d{1,4})?\b|\b\d{13,19}\b/g, '[number]');
    // national ID numbers with their separators: Belgian national number 85.07.30-033.28, Swiss AHV 756.1234.5678.97,
    // German Steuer-ID as printed (12 345 678 901). Before the phone rules, so a number is not half-read as a phone.
    s = s.replace(/(?<![\d.\-])\d{2}[. ]\d{2}[. ]\d{2}[- ]\d{3}[. ]\d{2}(?![\d.\-]\d)/g, '[id]');
    s = s.replace(/(?<![\d.\-])756[. ]?\d{4}[. ]?\d{4}[. ]?\d{2}(?![\d.\-]\d)/g, '[id]');
    s = s.replace(/(?<![\d+(]|\d )\b[1-9]\d ?\d{3} ?\d{3} ?\d{3}\b(?! ?\d)/g, function (m) { return /\d \d/.test(m) ? '[id]' : m; });
    s = blank(s, /(?<![\w.])(?:\+|00)\d{1,3}[\d ()./\-]{6,}\d/g, '[phone]', 8);
    // national numbers, also with the area code in brackets: 030 12345678, (030) 12345678, (0)30 1234567
    s = blank(s, /(?<![\w.,])(?:\(0\)\d{1,3}|\(?0\d{1,3}\)?)[ ./\-]?\d[\d ./\-]{5,}\d/g, '[phone]', 9);
    s = s.replace(/\d{6,}/g, '[number]');
    s = s.replace(/\b(?=[A-Za-z0-9_\-]*\d)(?=[A-Za-z0-9_\-]*[A-Za-z])[A-Za-z0-9_\-]{20,}\b/g, '[code]');
    if (max && s.length > max) s = s.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
    return s;
  }

  // ---------- one entry ----------
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function today(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());   // the day only, no time
  }
  // The registrable domain by a simple rule: the last two labels, three for names like shop.co.uk. A subdomain
  // ("klas5b.school.example", "intranet.firm.example") can name a school or an employer, so it never leaves this file.
  var SECOND_LEVEL = ['co', 'com', 'org', 'net', 'gov', 'edu', 'ac', 'or', 'ne', 'go', 'gv', 'ltd', 'plc', 'sch', 'nhs', 'mil'];
  function registrable(host) {
    var h = String(host || '').toLowerCase().replace(/\.$/, '');
    if (!h || h.charAt(0) === '[' || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(h)) return h;   // an IP address has no subdomain
    var p = h.split('.').filter(Boolean), n = p.length;
    if (n <= 2) return p.join('.');
    if (p[n - 1].length === 2 && SECOND_LEVEL.indexOf(p[n - 2]) >= 0) return p.slice(-3).join('.');
    return p.slice(-2).join('.');
  }
  function plainHost(h) {
    var S = X.settings;
    var k = S && S.hostKey ? S.hostKey(h) : String(h || '').toLowerCase();
    return registrable(k.replace(/:\d{1,5}$/, ''));
  }
  function version() {
    try { var a = X.settings.api(); return String(a.runtime.getManifest().version || ''); } catch (e) { return ''; }
  }

  /* What a caller hands over -> the entry that is saved, or null. Only known fields are copied, so nothing else
     (a URL, HTML, a form value) can ride along. */
  function clean(e, opts) {
    e = e && typeof e === 'object' ? e : {};
    opts = opts || {};
    var type = TYPES.indexOf(e.type) >= 0 ? e.type : '';
    var host = plainHost(e.host);
    if (!type || !host) return null;
    var quote = scrub(e.quote, QUOTE_MAX[type]);
    var out = { type: type, host: host };
    if (type === 'false_alarm') {
      var code = /^[a-z_]{2,40}$/.test(e.code || '') ? e.code : '';
      if (!code) return null;
      out.code = code;
      out.pattern = /^P[1-8]$/.test(e.pattern || '') ? e.pattern : '';
      out.quote = quote;
      out.severity = e.severity === 1 || e.severity === 2 || e.severity === 3 ? e.severity : 0;
      out.stake = STAKES.indexOf(e.stake) >= 0 ? e.stake : '';
    } else {
      if (quote.length < 3) return null;
      out.quote = quote;
      out.kind = KINDS.indexOf(e.kind) >= 0 ? e.kind : '';
      var found = [];
      (Array.isArray(e.found) ? e.found : []).forEach(function (c) {
        if (typeof c === 'string' && /^[a-z_]{2,40}$/.test(c) && found.indexOf(c) < 0 && found.length < 30) found.push(c);
      });
      out.found = found;
    }
    out.lang = LANGS.indexOf(e.lang) >= 0 ? e.lang : '';
    out.date = opts.date || today();
    out.extVersion = opts.version != null ? opts.version : version();
    return out;
  }

  function sameEntry(a, b) {
    return a.type === b.type && a.host === b.host && a.code === b.code && a.kind === b.kind && a.quote === b.quote;
  }

  // ---------- storage: key "feedback" in the extension's local storage ----------
  function store() { var a = X.settings.api(); return a && a.storage && a.storage.local; }
  function load() {
    var st = store();
    if (!st) return Promise.resolve([]);
    return Promise.resolve(st.get(KEY)).then(function (got) {
      var list = got && got[KEY];
      return Array.isArray(list) ? list.filter(function (x) { return x && typeof x === 'object'; }) : [];
    }, function () { return []; });
  }
  var chain = Promise.resolve();   // writes from one page run one after the other

  /* Save one entry, but only when the person has switched the log on (read live from the settings).
     Resolves true when an entry was written. */
  function add(entry, opts) {
    var job = chain.then(function () {
      return X.settings.load().then(function (s) {
        if (!s.feedbackLog) return false;
        var c = clean(entry, opts);
        if (!c) return false;
        return load().then(function (list) {
          if (list.some(function (x) { return sameEntry(x, c); })) return false;
          list.push(c);
          if (list.length > MAX_ENTRIES) list = list.slice(list.length - MAX_ENTRIES);   // oldest first out
          var o = {}; o[KEY] = list;
          return Promise.resolve(store().set(o)).then(function () { return true; });
        });
      });
    }).catch(function () { return false; });
    chain = job;
    return job;
  }

  function clear() {
    var st = store();
    if (!st) return Promise.resolve();
    return Promise.resolve(st.remove ? st.remove(KEY) : st.set({ feedback: [] }));
  }

  // The file the person exports and hands over.
  function exportDoc(entries, opts) {
    opts = opts || {};
    // hosts are reduced here too: entries saved by an older version may still carry a subdomain
    var list = (Array.isArray(entries) ? entries : []).map(function (e) {
      if (!e || typeof e !== 'object' || typeof e.host !== 'string') return e;
      var o = {}; Object.keys(e).forEach(function (k) { o[k] = e[k]; }); o.host = registrable(e.host); return o;
    });
    return { schema: SCHEMA, extVersion: opts.version != null ? opts.version : version(), exported: opts.date || today(), entries: list };
  }
  function exportName(date) { return 'veto-feedback-' + (date || today()) + '.json'; }

  X.feedback = {
    KEY: KEY, MAX_ENTRIES: MAX_ENTRIES, KINDS: KINDS, SCHEMA: SCHEMA,
    scrub: scrub, registrable: registrable, clean: clean, today: today, load: load, add: add, clear: clear, exportDoc: exportDoc, exportName: exportName
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
