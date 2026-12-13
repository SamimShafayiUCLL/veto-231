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

  // "www.shop.example" and "shop.example" are the same site for the user.
  function hostKey(h) {
    h = String(h || '').trim().toLowerCase();
    if (/^[a-z][a-z0-9+.-]*:\/\//.test(h)) {
      try { h = new URL(h).hostname; } catch (e) { return ''; }
    }
    h = h.replace(/\.$/, '').replace(/^www\./, '');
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

  function withHost(s, host, paused) {
    var k = hostKey(host);
    var hosts = s.pausedHosts.filter(function (h) { return h !== k; });
    if (paused && k) hosts.push(k);
    return Object.assign({}, s, { pausedHosts: hosts });
  }

  // "Not a trick here": remembered per site and finding type, so a wrong flag stays gone on that site only.
  function isNotTrick(s, host, code) { var k = hostKey(host); return !!k && s.notTricks.indexOf(k + '|' + code) >= 0; }
  function withNotTrick(s, host, code, on) {
    var k = hostKey(host), id = k + '|' + code;
    var list = s.notTricks.filter(function (x) { return x !== id; });
    if (on && k && code) list.push(id);
    return Object.assign({}, s, { notTricks: list });
  }
  function withoutHostNotTricks(s, host) {
    var k = hostKey(host);
    return Object.assign({}, s, { notTricks: s.notTricks.filter(function (x) { return x.split('|')[0] !== k; }) });
  }

  // Chrome (MV3), Firefox and Safari all return promises from storage.local.
  function api() {
    var g = root;
    return (g.browser && g.browser.storage) ? g.browser : g.chrome;
  }

  function load() {
    var a = api();
    if (!a || !a.storage) return Promise.resolve(normalize({}));
    return Promise.resolve(a.storage.local.get(KEY)).then(function (got) {
      return normalize(got && got[KEY]);
    }, function () { return normalize({}); });
  }

  // Merge a patch into the stored settings and write back the normalized result.
  function save(patch) {
    var a = api();
    return load().then(function (cur) {
      var next = normalize(Object.assign({}, cur, patch || {}));
      var o = {}; o[KEY] = next;
      return Promise.resolve(a.storage.local.set(o)).then(function () { return next; });
    });
  }

  X.settings = {
    KEY: KEY, MODES: MODES, CORNERS: CORNERS, COUNTRIES: COUNTRIES, DEFAULTS: DEFAULTS,
    normalize: normalize, hostKey: hostKey, isPaused: isPaused, withHost: withHost,
    isNotTrick: isNotTrick, withNotTrick: withNotTrick, withoutHostNotTricks: withoutHostNotTricks,
    load: load, save: save, api: api
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
