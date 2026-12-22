/* Veto showcase: loads what the open page needs, and the rest after that.
   index.html marks the scripts that can wait as <script type="text/veto-late" data-for="view ids">. The browser leaves those alone; this file
   fetches them. Which file belongs to which view is generated (tools-showcase/gen-load.mjs), never kept by hand.
   Veto.load = { need(viewId) -> Promise or null when everything is there, rest(), all() -> Promise, onLoaded(cb), has(viewId), failed() }. */
(function (root) {
  'use strict';
  var V = root.Veto = root.Veto || {}, doc = root.document;
  if (!doc || typeof doc.querySelectorAll !== 'function') return;
  var late = Array.prototype.map.call(doc.querySelectorAll('script[type="text/veto-late"]'), function (n) {
    return { src: n.getAttribute('src'), views: String(n.getAttribute('data-for') || '').split(' '), done: false, bad: false, p: null };
  }).filter(function (t) { return t.views[0]; });   // a file no page uses (a test set) is not fetched at all
  var order = Array.prototype.map.call(doc.querySelectorAll('script[src^="scenes/"]'), function (n) { return n.getAttribute('src').slice(7, -3); });
  var listeners = [], resting = false;

  // The sample sites keep the order they have in index.html, whichever file arrived first.
  function sortScenes() {
    if (V.scenes) V.scenes.sort(function (a, b) { return order.indexOf(a.id) - order.indexOf(b.id); });
  }
  function fetchOne(t, low) {
    if (t.done) return Promise.resolve();
    if (t.p) return t.p;
    t.p = new Promise(function (resolve) {
      var s = doc.createElement('script');
      s.src = t.src;
      s.async = false;   // runs in the order asked for
      if (low) s.setAttribute('fetchpriority', 'low');
      s.onload = function () { t.done = true; t.bad = false; resolve(); };
      s.onerror = function () { t.bad = true; t.p = null; s.remove(); resolve(); };
      doc.head.appendChild(s);
    });
    return t.p;
  }
  function fetchAll(list, low) {
    return Promise.all(list.map(function (t) { return fetchOne(t, low); })).then(function () {
      sortScenes();
      listeners.slice().forEach(function (cb) { try { cb(); } catch (e) { if (root.console) console.error('[veto] after loading', e); } });
    });
  }
  function open(id) { return late.filter(function (t) { return !t.done && (!id || t.views.indexOf(id) >= 0); }); }
  function need(id) { var l = open(id); return l.length ? fetchAll(l, false) : null; }
  // Everything else, a few files at a time, so a page someone opens meanwhile does not wait behind the whole list.
  function rest() {
    if (resting) return;
    resting = true;
    (function next() {
      var l = open().filter(function (t) { return !t.p && !t.bad; }).slice(0, 4);
      if (l.length) fetchAll(l, true).then(next); else resting = false;
    })();
  }
  V.load = {
    need: need, rest: rest,
    all: function () { return need('') || Promise.resolve(); },
    onLoaded: function (cb) { listeners.push(cb); },
    has: function (id) { return late.some(function (t) { return t.src === 'app/' + id + '.js' && !t.bad; }); },
    waiting: function () { return open().length; },
    failed: function () { return late.filter(function (t) { return t.bad; }).map(function (t) { return t.src; }); }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
