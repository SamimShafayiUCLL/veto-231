/* Veto extension: the settings, the only thing Veto ever stores.
   One key ("settings") in the browser's local extension storage. Classic script; attaches to Veto.ext.settings. */
(function (root) {
  'use strict';
  var V = root.Veto = root.Veto || {};
  var X = V.ext = V.ext || {};

  var KEY = 'settings';
  var MODES = ['auto', 'markup', 'card', 'both'];
  var CORNERS = ['auto', 'br', 'bl', 'tr', 'tl'];
  var MAX_HOSTS = 500;
  // Europe: the EU, the EEA and Switzerland, plus the UK
  var COUNTRIES = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'NO', 'CH', 'GB'];

  var DEFAULTS = {
    enabled: true,        // Veto on all sites
    lang: null,           // 'en' | 'nl' | 'fr' | 'de'; null = follow the browser language
    minor: false,         // "I am under 16"
    pauseScreen: true,    // the 30/60 s pause before risky payments
    mode: 'auto',         // auto = notes on the page and the card whenever something is found
    dock: 'auto',         // where the card sits: auto (the side with fewer marks), or a corner: br, bl, tr, tl
    motion: true,         // the X-ray pass and other small animations; off = still
    quiet: true,          // money tricks only where there is money: a price, a payment field, a buy / sign-up / cancel step
    country: 'auto',      // whose help lines to show: auto = read on the device (language region, time zone), or a country code
    pausedHosts: [],      // sites where the user switched Veto off
    notTricks: [],        // "host|code": findings the user marked as not a trick on that site
    feedbackLog: false    // opt-in "Help improve Veto": a local log of false alarms and misses, exported by hand (lib/feedback.js)
  };

  // The exact host: "www.shop.example" and "shop.example" can be different sites (and different owners), so an exemption for one
  // never applies to the other.
  function hostKey(h) {
    h = String(h || '').trim().toLowerCase();
    if (/^[a-z][a-z0-9+.-]*:\/\//.test(h)) {
      try { h = new URL(h).hostname; } catch (e) { return ''; }
    }
    h = h.replace(/\.$/, '');
    // hostnames, IPv4 and bracketed IPv6 only; anything else is not a site we can pause
    if (!/^(\[[0-9a-f:.]+\]|[a-z0-9-]+(\.[a-z0-9-]+)*)(:\d{1,5})?$/.test(h) || h.length > 253) return '';
    return h;
  }

  function normalize(raw) {
    var r = raw && typeof raw === 'object' ? raw : {};
    var uiLang = typeof X.uiLang === 'function' ? X.uiLang() : 'en';
    var hosts = [];
    if (Array.isArray(r.pausedHosts)) {
      for (var i = 0; i < r.pausedHosts.length && hosts.length < MAX_HOSTS; i++) {
        var k = typeof r.pausedHosts[i] === 'string' ? hostKey(r.pausedHosts[i]) : '';
        if (k && hosts.indexOf(k) < 0) hosts.push(k);
      }
    }
    hosts.sort();
    var nots = [];
    if (Array.isArray(r.notTricks)) {
      for (var j = 0; j < r.notTricks.length && nots.length < MAX_HOSTS; j++) {
        var e = String(r.notTricks[j] || '').split('|');
        var hk = hostKey(e[0]), code = /^[a-z_]{2,40}$/.test(e[1] || '') ? e[1] : '';
        if (hk && code && nots.indexOf(hk + '|' + code) < 0) nots.push(hk + '|' + code);
      }
    }
    nots.sort();
    return {
      enabled: r.enabled !== false,
      lang: ['en', 'nl', 'fr', 'de'].indexOf(r.lang) >= 0 ? r.lang : uiLang,
      minor: r.minor === true,
      pauseScreen: r.pauseScreen !== false,
      mode: MODES.indexOf(r.mode) >= 0 ? r.mode : 'auto',
      dock: CORNERS.indexOf(r.dock) >= 0 ? r.dock : 'auto',
      motion: r.motion !== false,
      quiet: r.quiet !== false,
      country: COUNTRIES.indexOf(r.country) >= 0 ? r.country : 'auto',
      pausedHosts: hosts,
      notTricks: nots,
      feedbackLog: r.feedbackLog === true
    };
  }

  function isPaused(s, host) {
    var k = hostKey(host);
    return !!k && s.pausedHosts.indexOf(k) >= 0;
  }

  // The full-record versions of the edits (pure; they work on whatever record they are given).
  // A list that is full refuses the change (the save rejects with code 'limit'); it never drops an entry without saying so.
  function limitError(what) { var e = new Error('limit: ' + what + ' list is full (' + MAX_HOSTS + ')'); e.code = 'limit'; return e; }
  function applyHost(s, host, paused) {
    var k = hostKey(host);
    var hosts = s.pausedHosts.filter(function (h) { return h !== k; });
    if (paused && k) { if (hosts.length >= MAX_HOSTS) throw limitError('site'); hosts.push(k); }
    return Object.assign({}, s, { pausedHosts: hosts });
  }
  function applyNotTrick(s, host, code, on) {
    var k = hostKey(host), id = k + '|' + code;
    var list = s.notTricks.filter(function (x) { return x !== id; });
    if (on && k && code) { if (list.length >= MAX_HOSTS) throw limitError('exception'); list.push(id); }
    return Object.assign({}, s, { notTricks: list });
  }
  function applyClearNotTricks(s, host) {
    var k = hostKey(host);
    return Object.assign({}, s, { notTricks: s.notTricks.filter(function (x) { return x.split('|')[0] !== k; }) });
  }

  // The edit helpers return a NARROW patch: only the one list they change, never the whole record, so a stale copy can not
  // overwrite an unrelated setting changed a moment ago. The patch also carries (hidden, not enumerable) a description of the
  // edit; save() re-applies that edit to the freshest stored settings, so even the list itself is not overwritten by a stale one.
  function patchOf(full, key, op) {
    var patch = {}; patch[key] = full[key];
    Object.defineProperty(patch, '$op', { value: op, enumerable: false });
    return patch;
  }
  function tryApply(fn, s) { try { return fn(); } catch (e) { return s; } }   // the real check is in save(), on the freshest stored list
  function withHost(s, host, paused) { return patchOf(tryApply(function () { return applyHost(s, host, paused); }, s), 'pausedHosts', { t: 'host', host: host, paused: !!paused }); }
  function withNotTrick(s, host, code, on) { return patchOf(tryApply(function () { return applyNotTrick(s, host, code, on); }, s), 'notTricks', { t: 'nt', host: host, code: code, on: !!on }); }
  function withoutHostNotTricks(s, host) { return patchOf(applyClearNotTricks(s, host), 'notTricks', { t: 'ntClear', host: host }); }
  function applyOp(s, op) {
    if (op.t === 'host') return applyHost(s, op.host, op.paused);
    if (op.t === 'nt') return applyNotTrick(s, op.host, op.code, op.on);
    if (op.t === 'ntClear') return applyClearNotTricks(s, op.host);
    return s;
  }

  // "Not a trick here": remembered per site and finding type, so a wrong flag stays gone on that site only.
  function isNotTrick(s, host, code) { var k = hostKey(host); return !!k && s.notTricks.indexOf(k + '|' + code) >= 0; }

  // Chrome (MV3), Firefox and Safari all return promises from storage.local.
  function api() {
    var g = root;
    return (g.browser && g.browser.storage) ? g.browser : g.chrome;
  }

  /* One writer. Every read-modify-write of the settings (and of the feedback log, see lib/feedback.js) goes through withLock():
     one queue per page, plus the Web Locks API when the browser has it, so the popup and the options page (separate pages of
     this extension) do not interleave either. */
  var queues = {};
  function withLock(name, fn) {
    var prev = queues[name] || Promise.resolve();
    var run = function () {
      var nav = root.navigator;
      if (nav && nav.locks && typeof nav.locks.request === 'function') return nav.locks.request('veto-' + name, function () { return fn(); });
      return fn();
    };
    var job = prev.then(run, run);
    queues[name] = job.then(function () {}, function () {});
    return job;
  }

  // A storage failure is not "no settings". Strict read: rejects when storage cannot be read.
  function readStored() {
    var a = api();
    if (!a || !a.storage || !a.storage.local) return Promise.reject(new Error('storage unavailable'));
    return Promise.resolve(a.storage.local.get(KEY)).then(function (got) { return got && got[KEY]; });
  }

  var lastGood = null;   // the last settings this page read successfully
  // Read the settings for use. When storage cannot be read, the answer is NOT the adult defaults: it is the last settings read
  // in this page, or, when there are none, defaults with the minor protections on, flagged with loadError (never stored).
  function load() {
    var a = api();
    var fallback = function () {
      var o = lastGood ? Object.assign({}, lastGood) : Object.assign(normalize({}), { minor: true });
      o.loadError = true;
      return o;
    };
    if (!a || !a.storage) return Promise.resolve(normalize({}));   // no extension storage at all (a plain web page): defaults
    return readStored().then(function (raw) {
      var s = normalize(raw);
      lastGood = s;
      return s;
    }, function () { return fallback(); });
  }

  // Merge a patch into the stored settings and write back the normalized result. Serialized, reads the freshest stored
  // settings first, takes only known setting names from the patch, and refuses (rejects) when storage cannot be read, so a
  // failed read never turns into a write of defaults.
  function save(patch) {
    var a = api();
    patch = patch || {};
    return withLock('settings', function () {
      return readStored().then(function (raw) {
        var cur = normalize(raw);
        var next;
        if (patch.$op) next = normalize(applyOp(cur, patch.$op));
        else {
          var known = {};
          Object.keys(patch).forEach(function (k) { if (Object.prototype.hasOwnProperty.call(DEFAULTS, k)) known[k] = patch[k]; });
          next = normalize(Object.assign({}, cur, known));
        }
        var o = {}; o[KEY] = next;
        return Promise.resolve(a.storage.local.set(o)).then(function () { lastGood = next; return next; });
      });
    });
  }

  X.settings = {
    KEY: KEY, MODES: MODES, CORNERS: CORNERS, COUNTRIES: COUNTRIES, DEFAULTS: DEFAULTS,
    normalize: normalize, hostKey: hostKey, isPaused: isPaused, withHost: withHost,
    isNotTrick: isNotTrick, withNotTrick: withNotTrick, withoutHostNotTricks: withoutHostNotTricks, MAX_LIST: MAX_HOSTS,
    load: load, save: save, api: api, withLock: withLock, readStored: readStored
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
