/* Veto extension: the opt-in feedback log. Classic script; attaches to Veto.ext.feedback.
   Off by default (setting "feedbackLog"). When on, "Not a trick here" and "Veto missed a trick" add one small
   entry to the browser's local extension storage, key "feedback" (at most 2,000, the oldest drop out first).
   Nothing is ever sent: the person exports the entries as a file from the settings page and hands that file over.
   Every entry is cleaned here, in one place, before it is saved: see scrub() and clean(). */
(function (root) {
  'use strict';
  if (root.Veto && root.Veto.skip) return;   // a frame too small to show anything (lib/frame.js)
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
  var IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;
  var RE_MAIL_LABEL = /^(?:mailto|e-?mail|mail|courriel|e-?post|to|from|cc|bcc|contact|reply-?to|adres|adresse|address)$/i;   // a word that says "an address follows"
  function hostOnly(url) {
    var m = String(url).match(/^(?:[a-z][a-z0-9+.-]*:)?(?:\/\/)?(?:[^\/?#@]*@)?(\[[0-9a-f:.]+\]|[^\/?#:]+)/i);
    if (!m) return '';
    var h = m[1].toLowerCase().replace(/^www\./, '');
    return h.charAt(0) === '[' || IPV4.test(h) ? '[ip]' : h;   // an address of a machine is never kept
  }

  /* Text -> text with the personal parts blanked, whitespace collapsed, cut at max characters.
     Blanked: e-mail addresses, web addresses (host kept), IBANs, card-like numbers, phone numbers, any run of 6 or more
     digits, national ID numbers (Belgian, Swiss AHV, German Steuer-ID), and long mixed letter-and-digit codes (order
     numbers, tokens), IP addresses, and codes named by the words around them ("code: 4821", "your PIN is 7391",
     "verificatiecode 12 34 56", "OTP A1B2C3"). A web address loses its path, query and fragment also when it has no
     scheme ("shop.example?token=abc"). Safe to run twice. */
  // A phone number need not start with 0 or +: much of Europe writes "612 345 678" or "20 12 34 56". So any group of 8 or more
  // digits split by spaces, dots, dashes, slashes or brackets is blanked, unless it reads as a price (a currency sign or code beside
  // it, or grouped thousands with decimals), or is made only of dates, years, times and amounts with decimals.
  var GROUP = /\+?\(?(?<![\d.,])\d(?:[ .\-\/()\u2013]{0,3}\d)+/g;
  var DATE = /(?<![\d.\/\-])(?:(?:0?[1-9]|[12]\d|3[01])([ .\/\-])(?:0?[1-9]|1[0-2])\1(?:19|20)\d\d|(?:0?[1-9]|[12]\d|3[01])([.\/\-])(?:0?[1-9]|1[0-2])\2\d\d|(?:19|20)\d\d([.\/\-])(?:0?[1-9]|1[0-2])\3(?:0?[1-9]|[12]\d|3[01]))(?![\d]|[.\/\-]\d)/g;
  var PLAIN = /^(?:(?:19|20)\d\d|\d{1,6}\.\d\d|[01]?\d|2[0-4])$/;   // a year, a time or an amount, a lone hour or day
  var MONEY = '(?:€|£|\\$|zł|Kč|Ft|лв|(?:CHF|EUR|GBP|USD|PLN|CZK|DKK|SEK|NOK|HUF|RON|BGN|lei|kr)(?![\\p{L}]))';
  var MONEY_BEFORE = new RegExp('(?:^|[^\\p{L}])' + MONEY + '\\.?\\s?$', 'iu');
  var MONEY_AFTER = new RegExp('^(?:[.,](?:\\d\\d|-|\u2013))?\\s?' + MONEY + '(?!\\s?\\d)', 'iu');
  var AMOUNT = /^\d+$|^\d{1,3}(?:[ .]\d{3})+$/;
  function blankGroups(s) {
    return s.replace(GROUP, function (m, at, all) {
      var lead = /^[+(]/.test(m) ? m.charAt(0) : '', body = m.slice(lead.length);
      if (m.replace(/\D/g, '').length < 8 || !/\D/.test(body)) return m;
      var before = all.slice(Math.max(0, at - 6), at), after = all.slice(at + m.length, at + m.length + 8);
      if (lead !== '+' && !/^00/.test(body) && AMOUNT.test(body)) {
        if (MONEY_BEFORE.test(before) || MONEY_AFTER.test(after)) return m;
        if (/[ .]/.test(body) && /^,(?:\d\d(?!\d)|-)/.test(after)) return m;
      }
      // dates are taken out first; what stands between them is judged on its own
      return m.split(DATE).filter(function (part, i) { return i % 4 === 0; }).reduce(function (out, part) {
        if (part.replace(/\D/g, '').length < 8) return out;
        var words = part.split(/[ \-\/()\u2013]+/).filter(Boolean);
        if (words.every(function (w) { return PLAIN.test(w.replace(/\.+$/, '')); }) && words.some(function (w) { return /\./.test(w) || w.length === 4; })) return out;
        return out.replace(part, part.match(/^[ .\-\/\u2013]*/)[0] + '[phone]' + part.match(/[ .\-\/\u2013]*$/)[0]);
      }, m);
    });
  }

  function scrub(text, max) {
    var s = String(text == null ? '' : text)
      .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠﻿]/g, ' ')
      .replace(/\s+/g, ' ').trim();
    // User information goes FIRST, whatever the host looks like (a single-label name such as "internal" or "localhost", a bracketed IPv6
    // address, an IPv4 address, a dotted name), so the later host and e-mail rules never see a name or a password. Bounded everywhere.
    // 1. with a scheme: "scheme://user(:pass)@" loses everything up to the LAST "@" of its authority (a password may hold a stray "@").
    s = s.replace(/\b([a-z][a-z0-9+.\-]{0,30}:\/\/)[^\s\/?#<>"'`]{1,300}@(?=[^\s@])/gi, '$1');
    s = s.replace(/\b(?:[a-z][a-z0-9+.\-]{0,30}:\/\/|www\.)[^\s<>"'`]+/gi, function (m) {
      var tail = (m.match(/[.,;:!?)\]]+$/) || [''])[0];
      var body = m.slice(0, m.length - tail.length);
      if (tail.charAt(0) === ']' && body.split('[').length > body.split(']').length) { body += ']'; tail = tail.slice(1); }   // the "]" that closes a bracketed address is not punctuation
      var host = hostOnly(body);
      return (host || '[link]') + tail;
    });
    // 2. without a scheme: "token(:token)@host" followed by "/", "?" or "#" (or with a password and a dotted or numeric host) is reduced to
    // the host: credentials, path, query and fragment gone, before the e-mail rule below can take the "pass@host" part and leave the rest.
    // An address that is only an address ("anna@mail.example", "mailto:anna@mail.example?subject=Hi") is still an [email]; a sentence that
    // merely has an "@" ("meet @ 5pm", "see you@home") is left as it is.
    s = s.replace(/(?<![\w@.\-])([a-z0-9._%+\-]{1,100})(?::([^\s@\/?#<>"'`]{1,100}))?@(\[[0-9a-f:.]{2,45}\]|(?:[a-z0-9\-]{1,63}\.){0,8}[a-z0-9\-]{1,63})(?::\d{1,5})?(\/[^\s<>"'`]*|[?#][^\s<>"'`]*)?/gi, function (m, user, pass, host, rest) {
      const tail = rest ? (rest.match(/[.,;:!?)\]]+$/) || [''])[0] : '';
      const bracket = host.charAt(0) === '[', numeric = IPV4.test(host), dotted = bracket || numeric || host.indexOf('.') > 0;
      const labelled = RE_MAIL_LABEL.test(user);
      // an explicit "user:pass@authority" is credentials whatever the host looks like (a single label, a port, no path): the host is all that stays
      if (!rest && (!pass || labelled)) return m;                                        // an address on its own: the e-mail rule below
      if (!dotted && !pass && /^[?#]/.test(rest) && !/[=&\/]/.test(rest)) return m;      // "is it you@home?" : a sentence, not an address
      if (dotted && !/^[a-z]{2,24}$/i.test(host.slice(host.lastIndexOf('.') + 1)) && !bracket && !numeric) return m;   // "x@1.2.5b/" : not a host
      if (labelled && pass) return user + ':[email]' + tail;                                // mailto:anna@host?subject=Hi: the address, its query dropped
      if (!pass && /^[?#]/.test(rest) && !/[=&\/]/.test(rest)) return '[email]' + tail; // "anna@host?" : an address followed by a mark, not a query
      const h = host.toLowerCase().replace(/^www\./, '');
      return (bracket || numeric ? '[ip]' : h) + tail;
    });
    s = s.replace(/(?<![\w@.\-])((?:[a-z0-9\-]{1,63}\.){1,8}[a-z]{2,24})(?::\d{1,5})?(?:\/[^\s<>"'`]*|[?#][^\s<>"'`]+)/gi, function (m, host) { return host.toLowerCase().replace(/^www\./, ''); });
    s = s.replace(/[a-z0-9._%+\-]{1,64}@(?:[a-z0-9\-]{1,63}\.){1,8}[a-z]{2,24}/gi, '[email]');   // bounded like real addresses, so a long dotted run stays linear
    // IP addresses (v4, and v6 with at least five groups or a "::" gap, so a time like 10:30:15 stays), with any port or path
    s = s.replace(/(?<![\w.:])(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?![\w]|\.\d)(?::\d{1,5})?(?:[\/?#][^\s<>"'`]*)?/g, '[ip]');
    s = s.replace(/\[?(?<![\w:])(?:(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,6}:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,5}|::(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,7}:)(?![\w:])\]?(?::\d{1,5})?(?:[\/?#][^\s<>"'`]*)?/gi, '[ip]');
    // a code named by the word before it: 4 to 12 characters, digits in it (short verification codes, PINs, one-time passwords)
    s = s.replace(/((?<![\p{L}])(?:[\p{L}-]*(?:code|token)|pin|pincode|otp|tan|cvv|cvc|passcode|passwort|kennwort|wachtwoord|password|mot de passe|mdp)(?![\p{L}])(?:\s+(?:de|du|des|van|voor|für|zur)\s+\p{L}{3,20})?(?:\s+(?:is|est|ist|zijn|are|lautet|luidt|=))?\s*[:=\-\u2013\u2014]?\s*)(\d(?:[ \-]?\d){3,9}|(?=[A-Za-z0-9\-]*\d)[A-Za-z0-9\-]{4,12})(?![\w])/giu, function (m, lead) { return lead + '[code]'; });
    s = blank(s, /\b[a-z]{2}\d{2}(?:[ \-]?[a-z0-9]{3,4}){3,8}\b/gi, '[iban]', 8);
    s = blank(s, /\b\d{4}[ \-]\d{6}[ \-]\d{5}\b|\b\d{4}(?:[ \-]\d{4}){2,3}(?:[ \-]\d{1,4})?\b|\b\d{13,19}\b/g, '[number]');
    // national ID numbers with their separators: Belgian national number 85.07.30-033.28, Swiss AHV 756.1234.5678.97,
    // German Steuer-ID as printed (12 345 678 901). Before the phone rules, so a number is not half-read as a phone.
    s = s.replace(/(?<![\d.\-])\d{2}[. ]\d{2}[. ]\d{2}[- ]\d{3}[. ]\d{2}(?![\d.\-]\d)/g, '[id]');
    s = s.replace(/(?<![\d.\-])756[. ]?\d{4}[. ]?\d{4}[. ]?\d{2}(?![\d.\-]\d)/g, '[id]');
    s = s.replace(/(?<![\d+(]|\d )\b[1-9]\d ?\d{3} ?\d{3} ?\d{3}\b(?! ?\d)/g, function (m) { return /\d \d/.test(m) ? '[id]' : m; });
    s = blank(s, /(?<![\w.])(?:\+|00)\d{1,3}[\d ()./\-]{6,}\d/g, '[phone]', 8);
    // national numbers, also with the area code in brackets: 030 12345678, (030) 12345678, (0)30 1234567
    // (not from inside a date: "12/05/2026 - ...", "01.01.26 - ...")
    s = blank(s, /(?<![\w.,]|\d[\/\-])(?!0\d[.\/\-](?:0[1-9]|1[0-2])[.\/\-](?:19|20)?\d\d(?!\d|[.\/\-]\d))(?:\(0\)\d{1,3}|\(?0\d{1,3}\)?)[ ./\-]?\d[\d ./\-]{5,}\d/g, '[phone]', 9);
    s = blankGroups(s);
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
  // The registrable domain by a simple rule: the last two labels, three when the second-to-last is a generic second level of a
  // country domain (shop.co.uk, school.ac.at, site.com.au, mairie.gouv.fr). A subdomain ("klas5b.school.example",
  // "intranet.firm.example") can name a school or an employer, so it never leaves this file. There is no public-suffix list in
  // an extension of this size: a name under a shared-hosting suffix ("tenant.platform.example") is reduced to the platform, which
  // hides the tenant (it never keeps more than that).
  // An IP address or a machine name on a local network says where a person is: they become "[ip]" / "[local]".
  var SECOND_LEVEL = ['co', 'com', 'org', 'net', 'gov', 'edu', 'ac', 'or', 'ne', 'go', 'gv', 'ltd', 'plc', 'sch', 'nhs', 'mil', 'gouv', 'gob', 'asso', 'nom', 'priv', 'ind', 'biz', 'info', 'mod', 'police', 'ngo', 'id', 'web', 'me'];
  var LOCAL_TLD = /\.(?:local|lan|home|internal|intranet|corp|private|localdomain|home\.arpa)$/;
  function registrable(host) {
    var h = String(host || '').toLowerCase().replace(/\.$/, '');
    if (!h) return '';
    if (h === '[ip]' || h === '[local]') return h;
    if (h.charAt(0) === '[' || IPV4.test(h) || /^(?:0x[0-9a-f]+|\d+)$/.test(h)) return '[ip]';
    if (LOCAL_TLD.test(h)) return '[local]';
    var p = h.split('.').filter(Boolean), n = p.length;
    if (n === 1) return h === 'localhost' ? h : '[local]';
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
  // One writer: every change (add, clear) runs through X.settings.withLock('feedback', ...), a single queue per page and a Web
  // Lock across the extension's pages, and each one reads the stored list again just before it writes.
  function store() { var a = X.settings.api(); return a && a.storage && a.storage.local; }
  function listOf(got) {
    var list = got && got[KEY];
    return Array.isArray(list) ? list.filter(function (x) { return x && typeof x === 'object'; }) : [];
  }
  function load() {
    var st = store();
    if (!st) return Promise.resolve([]);
    return Promise.resolve(st.get(KEY)).then(listOf, function () { return []; });
  }
  function readStrict() {   // a failed read must stop a write, not look like an empty log
    var st = store();
    if (!st) return Promise.reject(new Error('storage unavailable'));
    return Promise.resolve(st.get(KEY)).then(listOf);
  }
  var epoch = 0;   // Delete all bumps it: an add queued before the delete is dropped, so it can not bring a deleted note back
  function lock(fn) { return X.settings.withLock('feedback', fn); }

  /* Save one entry, but only when the person has switched the log on (read live from the settings).
     Resolves 'saved', 'duplicate' (already in the log), 'off' (log switched off), 'invalid' (nothing usable) or 'error'. */
  function addEx(entry, opts) {
    var mine = epoch;
    return lock(function () {
      if (mine !== epoch) return 'invalid';
      return X.settings.load().then(function (s) {
        if (s.loadError || !s.feedbackLog) return s.loadError ? 'error' : 'off';
        var c = clean(entry, opts);
        if (!c) return 'invalid';
        return readStrict().then(function (list) {
          if (mine !== epoch) return 'invalid';
          if (list.some(function (x) { return sameEntry(x, c); })) return 'duplicate';
          list.push(c);
          if (list.length > MAX_ENTRIES) list = list.slice(list.length - MAX_ENTRIES);   // oldest first out
          var o = {}; o[KEY] = list;
          return Promise.resolve(store().set(o)).then(function () { return 'saved'; });
        });
      });
    }).catch(function () { return 'error'; });
  }
  // Resolves true only when an entry was written.
  function add(entry, opts) { return addEx(entry, opts).then(function (r) { return r === 'saved'; }); }

  // Delete every note. Resolves true when they are gone, false when storage refused.
  function clear() {
    epoch++;
    var st = store();
    if (!st) return Promise.resolve(true);
    return lock(function () {
      return Promise.resolve(st.remove ? st.remove(KEY) : st.set({ feedback: [] })).then(function () { return true; });
    }).catch(function () { return false; });
  }

  // The file the person exports and hands over.
  function exportDoc(entries, opts) {
    opts = opts || {};
    // hosts are reduced here too: entries saved by an older version may still carry a subdomain
    var list = (Array.isArray(entries) ? entries : []).map(function (e) {
      if (!e || typeof e !== 'object' || typeof e.host !== 'string') return e;
      var o = {}; Object.keys(e).forEach(function (k) { o[k] = e[k]; }); o.host = registrable(e.host);
      if (typeof o.quote === 'string') o.quote = scrub(o.quote, QUOTE_MAX[o.type] || 500);   // older entries get today's scrub too
      return o;
    });
    return { schema: SCHEMA, extVersion: opts.version != null ? opts.version : version(), exported: opts.date || today(), entries: list };
  }
  function exportName(date) { return 'veto-feedback-' + (date || today()) + '.json'; }

  X.feedback = {
    KEY: KEY, MAX_ENTRIES: MAX_ENTRIES, KINDS: KINDS, SCHEMA: SCHEMA,
    scrub: scrub, registrable: registrable, plainHost: plainHost, clean: clean, today: today, load: load, add: add, addEx: addEx, clear: clear, exportDoc: exportDoc, exportName: exportName
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
