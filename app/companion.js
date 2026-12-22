/* What this site adds when the visitor already has the Veto extension.
   On its own website the extension draws nothing over the example pages (the site marks them itself). It says that it is there,
   and the site answers with things only an installed Veto can do: hand over a sample checkout, show what it read here, tips.
   Both sides talk through two events on the document, with a JSON text as the detail:
     extension -> site  'veto:extension'  { v, version, state: 'on'|'off'|'paused', lang, live, chars, controls, ms, found: [codes], kind, pause }
     site -> extension  'veto:site'       { v, ask: 'hello' | 'show' | 'quiet' }
   Without the extension nothing answers and nothing on the site changes. Nothing is sent or stored. */
(function (root) {
  'use strict';
  var V = root.Veto = root.Veto || {};
  var doc = root.document, now = null, subs = [];
  var LANG = { en: 'English', nl: 'Dutch', fr: 'French', de: 'German' };

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function count(n) { return typeof n === 'number' && isFinite(n) && n >= 0 ? Math.round(n) : null; }
  /* Any script on this page could write such an event, so only plain values in the expected shape are kept. */
  function read(raw) {
    var o = null;
    try { o = JSON.parse(String(raw).slice(0, 4000)); } catch (e) { return null; }
    if (!o || o.v !== 1 || ['on', 'off', 'paused'].indexOf(o.state) < 0) return null;
    return {
      version: /^\d+(\.\d+){1,3}$/.test(o.version) ? o.version : '', state: o.state, lang: typeof o.lang === 'string' && Object.prototype.hasOwnProperty.call(LANG, o.lang) ? o.lang : 'en', live: o.live === true,
      chars: count(o.chars), controls: count(o.controls), ms: count(o.ms),
      found: (Array.isArray(o.found) ? o.found : []).filter(function (c) { return typeof c === 'string' && /^[\w.:-]{1,40}$/.test(c); }).slice(0, 40),
      kind: ['pay', 'signup', 'cancel'].indexOf(o.kind) >= 0 ? o.kind : '', pause: o.pause === true
    };
  }
  function ask(what) {
    try { doc.dispatchEvent(new root.CustomEvent('veto:site', { detail: JSON.stringify({ v: 1, ask: what }) })); } catch (e) { /* no events here: no extension either */ }
  }
  if (doc) doc.addEventListener('veto:extension', function (e) {
    var next = read(e && e.detail);
    if (!next) return;
    now = next;
    subs.slice().forEach(function (fn) { try { fn(now); } catch (err) { /* one view failing must not silence the others */ } });
  });
  if (doc) doc.addEventListener('DOMContentLoaded', function () { ask('hello'); });
  /* Another page is on screen: what the extension said about the last one no longer counts. It looks again by itself; if nothing
     came after a while, ask. */
  var later = 0;
  function fresh() {
    if (!now || !doc) return;
    now = Object.assign({}, now, { chars: 0, controls: 0, ms: 0, found: [], kind: '', pause: false });
    if (later) root.clearTimeout(later);
    later = root.setTimeout(function () { later = 0; if (now && !now.chars) ask('hello'); }, 5000);
  }
  if (doc && root.addEventListener) root.addEventListener('hashchange', fresh);

  /* What the extension read on the page that is open now, in one sentence. */
  function readLine(s) {
    if (!s || s.state !== 'on' || !s.chars) return '';
    var n = s.found.length;
    return 'It read this page too: ' + s.chars.toLocaleString('en-GB') + ' characters' + (s.controls ? ' and ' + s.controls + ' buttons and boxes' : '') +
      (s.ms ? ', in ' + s.ms + ' ms' : '') + '. ' +
      (n ? 'It found ' + (n === 1 ? 'one thing' : n + ' things') + ' to point out.' : 'It found nothing to warn you about, and then it stays out of sight.');
  }

  /* The section on the overview. '' when there is no extension: the store button is then the next step. */
  function homeHTML(s) {
    if (!s) return '';
    if (s.state !== 'on') {
      return '<h2 id="hm-ext-h">Veto is installed, but switched off' + (s.state === 'paused' ? ' for this site' : '') + '</h2>' +
        '<p>Click Veto in your browser’s toolbar to switch it on. This page can then show you what it does.</p>';
    }
    return '<h2 id="hm-ext-h">Veto is on in this browser</h2>' +
      '<p>' + (s.version ? 'You have version ' + esc(s.version) + ', with notes in ' : 'Its notes are in ') + LANG[s.lang] + '. Three things to try with it:</p>' +
      '<div class="cols3">' +
        '<div><h3>Let it handle a purchase</h3><p>Your own extension takes over our fictional game shop, with its notes and its pause when you press “Buy now”.</p>' +
          '<p><a href="#playground:shardfall" data-ext-show>Hand it the game shop</a></p></div>' +
        '<div><h3>Check a message you got</h3><p>Click Veto in your toolbar and paste the text under “Check a message”. The answer appears there, and the text stays on your device.</p></div>' +
        '<div><h3>See what it reads</h3><p data-ext-read>' + esc(readLine(s)) + '</p></div>' +
      '</div>' +
      '<p class="src">This site can tell that Veto is here, which version, its language and what it read on this page. Nothing is sent, and other websites are told nothing.</p>';
  }

  V.companion = {
    state: function () { return now; },
    on: function (fn) { subs.push(fn); return function () { subs = subs.filter(function (f) { return f !== fn; }); }; },
    ask: ask, fresh: fresh, read: read, readLine: readLine, homeHTML: homeHTML,
    /* set by the overview's link: the playground hands the page over as soon as it is up */
    wantShow: false
  };
})(typeof window !== 'undefined' ? window : globalThis);
