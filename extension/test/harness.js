/* Test harness only: renders one showcase scene as if it were the open web page, so the real content script
   (loaded after this file) reads it, and shows the real popup beside it in a frame. Not loaded by the extension. */
(function () {
  'use strict';
  var q = new URLSearchParams(location.search);
  var id = q.get('scene') || 'wayline';
  var scenes = (globalThis.Veto && globalThis.Veto.scenes) || [];
  var sc = scenes.find(function (s) { return s.id === id; });

  var bar = document.createElement('nav');
  bar.className = 'h-bar';
  bar.setAttribute('data-veto-ignore', '');
  bar.setAttribute('aria-label', 'Harness: pick a scene');
  var b = document.createElement('b'); b.textContent = 'Veto extension harness (test page, simulated tab)'; bar.appendChild(b);
  scenes.forEach(function (s) {
    var a = document.createElement('a');
    a.href = '?scene=' + encodeURIComponent(s.id) + (q.get('lang') ? '&lang=' + q.get('lang') : '');
    a.textContent = s.id;
    if (s.id === id) a.setAttribute('aria-current', 'page');
    bar.appendChild(a);
  });
  document.body.appendChild(bar);

  var site = document.createElement('main');
  site.id = 'h-site';
  if (!sc) { site.textContent = 'Scene not found: ' + id; document.body.appendChild(site); return; }
  var style = document.createElement('style');
  style.textContent = sc.css || '';
  document.head.appendChild(style);
  document.title = sc.name + ' (' + sc.domain + ')';
  // Scene markup is our own fictional, trusted content (scenes/*.js), parsed the same way the showcase does.
  site.appendChild(document.createRange().createContextualFragment(sc.html({ lang: sc.lang })));
  document.body.appendChild(site);
  if (typeof sc.bind === 'function') { try { sc.bind(site, { lang: sc.lang }); } catch (e) { console.error(e); } }

  var side = document.createElement('aside');
  side.className = 'h-pop';
  side.setAttribute('data-veto-ignore', '');
  var fr = document.createElement('iframe');
  fr.title = 'Veto popup';
  fr.src = 'popup-harness.html';
  side.appendChild(fr);
  var log = document.createElement('pre'); log.id = 'h-log'; side.appendChild(log);
  document.body.appendChild(side);
})();
