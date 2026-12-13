/* Test harness only (not part of the extension): an in-memory stand-in for the browser extension APIs,
   so content.js and popup.js can be exercised on a normal page without installing anything.
   The harness page owns storage and the "tab"; the popup frame talks to it with postMessage
   (file:// frames cannot reach each other directly), the way a real popup talks to its tab. */
(function () {
  'use strict';
  var framed = window.parent !== window;
  var copy = function (v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); };
  var changed = [];
  var listeners = [];

  if (!framed) {
    // ---------- the simulated tab: storage + content-script messaging ----------
    var store = {};
    var q = new URLSearchParams(location.search);
    var preset = {};
    if (q.get('lang')) preset.lang = q.get('lang');
    if (q.get('minor') === '1') preset.minor = true;
    if (q.get('pause') === '0') preset.pauseScreen = false;
    if (q.get('mode')) preset.mode = q.get('mode');
    if (Object.keys(preset).length) store.settings = preset;
    var frames = [];
    var local = {
      get: function (k) {
        var o = {};
        if (k == null) o = copy(store) || {}; else if (store[k] !== undefined) o[k] = copy(store[k]);
        return Promise.resolve(o);
      },
      set: function (o) {
        Object.keys(o).forEach(function (k) {
          var old = store[k]; store[k] = copy(o[k]);
          var c = {}; c[k] = { oldValue: old, newValue: copy(store[k]) };
          changed.forEach(function (fn) { fn(c, 'local'); });
          frames.forEach(function (w) { w.postMessage({ vetoHarness: 'changed', changes: c }, '*'); });
        });
        return Promise.resolve();
      },
      clear: function () { store = {}; return Promise.resolve(); },
      remove: function (k) {
        [].concat(k).forEach(function (key) {
          var old = store[key]; delete store[key];
          var c = {}; c[key] = { oldValue: old };
          changed.forEach(function (fn) { fn(c, 'local'); });
          frames.forEach(function (w) { w.postMessage({ vetoHarness: 'changed', changes: c }, '*'); });
        });
        return Promise.resolve();
      }
    };
    var send = function (msg, cb) { listeners.forEach(function (fn) { fn(msg, { id: 'veto-harness' }, cb); }); };
    window.addEventListener('message', function (e) {
      var d = e.data;
      if (!d || d.vetoHarness !== 'rpc') return;
      if (frames.indexOf(e.source) < 0) frames.push(e.source);
      var reply = function (v) { e.source.postMessage({ vetoHarness: 'reply', id: d.id, value: copy(v) }, '*'); };
      if (d.op === 'get') local.get(d.arg).then(reply);
      else if (d.op === 'set') local.set(d.arg).then(reply);
      else if (d.op === 'clear') local.clear().then(reply);
      else if (d.op === 'remove') local.remove(d.arg).then(reply);
      else if (d.op === 'send') send(d.arg, reply);
      else if (d.op === 'log') { var l = document.getElementById('h-log'); if (l) l.textContent += d.arg + '\n'; reply(true); }
    });
    globalThis.chrome = {
      runtime: { id: 'veto-harness', getManifest: function () { return { version: 'harness' }; }, onMessage: { addListener: function (fn) { listeners.push(fn); } } },
      storage: { local: local, onChanged: { addListener: function (fn) { changed.push(fn); } } }
    };
    globalThis.__vetoSend = send;
    return;
  }

  // ---------- the popup frame ----------
  var seq = 0, waiting = {};
  var rpc = function (op, arg) {
    return new Promise(function (res) {
      var id = ++seq; waiting[id] = res;
      window.parent.postMessage({ vetoHarness: 'rpc', id: id, op: op, arg: copy(arg) }, '*');
    });
  };
  window.addEventListener('message', function (e) {
    var d = e.data;
    if (!d) return;
    if (d.vetoHarness === 'reply' && waiting[d.id]) { waiting[d.id](d.value); delete waiting[d.id]; }
    if (d.vetoHarness === 'changed') changed.forEach(function (fn) { fn(d.changes, 'local'); });
  });
  globalThis.chrome = {
    runtime: { id: 'veto-harness', getManifest: function () { return { version: 'harness' }; }, openOptionsPage: function () { rpc('log', 'openOptionsPage()'); } },
    storage: {
      local: { get: function (k) { return rpc('get', k); }, set: function (o) { return rpc('set', o); }, clear: function () { return rpc('clear'); }, remove: function (k) { return rpc('remove', k); } },
      onChanged: { addListener: function (fn) { changed.push(fn); } }
    },
    tabs: {
      query: function () { return Promise.resolve([{ id: 1, url: 'https://harness.example/' }]); },
      sendMessage: function (id, msg) { return rpc('send', msg); }
    }
  };
  // The popup closes itself after "Show on page"; in a frame that would do nothing, so log it instead.
  globalThis.close = function () { rpc('log', 'popup closed itself'); };
})();
