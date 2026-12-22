/* Veto extension: the settings, the only thing Veto ever stores.
   One key ("settings") in the browser's local extension storage. Classic script; attaches to Veto.ext.settings. */
(function (root) {
  'use strict';
  if (root.Veto && root.Veto.skip) return;   // a frame too small to show anything (lib/frame.js)
  var V = root.Veto = root.Veto || {};
  var X = V.ext = V.ext || {};

  var KEY = 'settings';
  var MODES = ['auto', 'markup', 'card', 'both'];
  var CORNERS = ['auto', 'br', 'bl', 'tr', 'tl'];
  var MAX_HOSTS = 500;
  var SCHEMA = 1;   // the version of the stored record (`v`): later changes of its meaning can migrate from it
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
      v: typeof r.v === 'number' && r.v > SCHEMA ? r.v : SCHEMA,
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

  // Version 1.0.1 removed "www." from a site's name before saving it (and no record had a version). Every later version compares the
  // exact host, so after the update Veto was back on where the person had switched it off. Once, for a record without `v`, the "www."
  // twin of each saved site is added. Not for an address, a bare machine name or a name that already has a subdomain.
  var SECOND_LEVEL = /^(?:co|com|org|net|gov|edu|ac|or|ne|go|gv|ltd|plc|sch|nhs|mil|gouv|gob|asso|nom|priv|ind|biz|info)$/;
  function wwwTwin(h) {
    if (!h || /^www\./.test(h) || h.charAt(0) === '[') return '';
    var p = h.replace(/:\d{1,5}$/, '').split('.'), n = p.length;
    if (n < 2 || /^\d+$/.test(p[n - 1])) return '';
    var suffix = n > 2 && p[n - 1].length === 2 && SECOND_LEVEL.test(p[n - 2]) ? 2 : 1;
    return n - suffix >= 2 ? '' : 'www.' + h;
  }
  // A record with `v` (or none at all) is returned as it is. Originals come first, so a full list never loses one to a twin.
  function migrate(raw) {
    if (!raw || typeof raw !== 'object' || raw.v !== undefined) return raw;
    var old = normalize(raw), hosts = old.pausedHosts.slice(), nots = old.notTricks.slice();
    old.pausedHosts.forEach(function (h) {
      var t = wwwTwin(h);
      if (t && hosts.length < MAX_HOSTS && hosts.indexOf(t) < 0) hosts.push(t);
    });
    old.notTricks.forEach(function (x) {
      var i = x.indexOf('|'), t = wwwTwin(x.slice(0, i)), id = t + x.slice(i);
      if (t && nots.length < MAX_HOSTS && nots.indexOf(id) < 0) nots.push(id);
    });
    return Object.assign({}, raw, { v: SCHEMA, pausedHosts: hosts, notTricks: nots });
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
  // `own`: this script's queue alone. In a content script the Web Locks API belongs to the PAGE's origin, so a page could hold a
  // lock of any name for ever: nothing Veto needs in order to start may wait for one.
  var queues = {};
  function withLock(name, fn, own) {
    var prev = queues[name] || Promise.resolve();
    var run = function () {
      var nav = root.navigator;
      if (!own && nav && nav.locks && typeof nav.locks.request === 'function') return nav.locks.request('veto-' + name, function () { return fn(); });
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
    var done = function (raw) {
      var s = normalize(raw);
      lastGood = s;
      return s;
    };
    return readStored().then(function (raw) {
      if (raw && raw.v !== undefined) return done(raw);
      return upgrade().then(done, function () { return done(migrate(raw)); });   // not written: the next load tries again
    }, function () { return fallback(); });
  }
  // The first load after an install or an update: the stored record gets its version (an older one is migrated first).
  function upgrade() {
    return withLock('settings', function () {
      return readStored().then(function (raw) {
        if (raw && raw.v !== undefined) return raw;
        var next = raw ? normalize(migrate(raw)) : { v: SCHEMA };
        var o = {}; o[KEY] = next;
        return Promise.resolve(api().storage.local.set(o)).then(function () { return next; });
      });
    }, true);
  }

  // Merge a patch into the stored settings and write back the normalized result. Serialized, reads the freshest stored
  // settings first, takes only known setting names from the patch, and refuses (rejects) when storage cannot be read, so a
  // failed read never turns into a write of defaults.
  function save(patch) {
    var a = api();
    patch = patch || {};
    return withLock('settings', function () {
      return readStored().then(function (raw) {
        var cur = normalize(migrate(raw));
        var next;
        if (patch.$op) next = normalize(applyOp(cur, patch.$op));
        else {
          var known = {};
          Object.keys(patch).forEach(function (k) { if (Object.prototype.hasOwnProperty.call(DEFAULTS, k)) known[k] = patch[k]; });
          next = normalize(Object.assign({}, cur, known));
        }
        var o = {}; o[KEY] = next;
        return Promise.resolve(a.storage.local.set(o)).then(function () {
          lastGood = next;
          if (!next.enabled) return forgetHidden().then(function () { return next; });
          return next;
        });
      });
    });
  }

  /* "Hide", remembered for the rest of a visit: the site's host name and the time, nothing else, so the next page of that site does
     not open the card in full again. An entry goes after an hour, at most HIDE_MAX are kept (the oldest go first), and all of them go
     when Veto is switched off. (Extension session storage is not open to content scripts without a background script.) */
  var HIDE_KEY = 'hidden', HIDE_MS = 60 * 60 * 1000, HIDE_MAX = 50;
  function liveHidden(raw, now) {
    var list = [];
    Object.keys(raw && typeof raw === 'object' ? raw : {}).forEach(function (h) {
      var t = raw[h];
      if (hostKey(h) === h && typeof t === 'number' && now - t >= 0 && now - t < HIDE_MS) list.push([h, t]);
    });
    var out = {};
    list.sort(function (a, b) { return b[1] - a[1]; }).slice(0, HIDE_MAX).forEach(function (e) { out[e[0]] = e[1]; });
    return out;
  }
  // read, drop what is over, apply `edit`, write back only when something changed
  function hiddenUpdate(edit) {
    var a = api();
    if (!a || !a.storage || !a.storage.local) return Promise.resolve({});
    return withLock(HIDE_KEY, function () {
      return Promise.resolve(a.storage.local.get(HIDE_KEY)).then(function (got) {
        var raw = got && got[HIDE_KEY], map = liveHidden(raw, Date.now());
        if (edit) { edit(map); map = liveHidden(map, Date.now()); }
        if (raw === undefined && !Object.keys(map).length) return map;
        if (JSON.stringify(raw) === JSON.stringify(map)) return map;
        var o = {}; o[HIDE_KEY] = map;
        var write = Object.keys(map).length || !a.storage.local.remove ? a.storage.local.set(o) : a.storage.local.remove(HIDE_KEY);
        return Promise.resolve(write).then(function () { return map; });
      });
    }, true).catch(function () { return {}; });   // nothing remembered is the safe answer: the card opens as usual
  }
  function setHidden(host, on) {
    var k = hostKey(host);
    if (!k) return hiddenUpdate();
    return hiddenUpdate(function (map) { if (on) map[k] = Date.now(); else delete map[k]; });
  }
  function isHidden(map, host) {
    var t = map && map[hostKey(host)];
    return typeof t === 'number' && Date.now() - t < HIDE_MS;
  }
  function forgetHidden() { return hiddenUpdate(function (map) { Object.keys(map).forEach(function (k) { delete map[k]; }); }); }

  X.settings = {
    KEY: KEY, MODES: MODES, CORNERS: CORNERS, COUNTRIES: COUNTRIES, DEFAULTS: DEFAULTS,
    normalize: normalize, hostKey: hostKey, isPaused: isPaused, withHost: withHost,
    isNotTrick: isNotTrick, withNotTrick: withNotTrick, withoutHostNotTricks: withoutHostNotTricks, MAX_LIST: MAX_HOSTS,
    load: load, save: save, api: api, withLock: withLock, readStored: readStored, migrate: migrate, SCHEMA: SCHEMA,
    hidden: { KEY: HIDE_KEY, MS: HIDE_MS, MAX: HIDE_MAX, load: function () { return hiddenUpdate(); }, set: setHidden, has: isHidden, clear: forgetHidden }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
