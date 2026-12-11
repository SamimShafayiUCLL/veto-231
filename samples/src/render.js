/* Renders one fictional scene full-width, without Veto, for the screenshot samples.
   Usage: render.html?scene=wayline . Offline tool; not loaded by the app. */
(function () {
  'use strict';
  function go() {
    var q = new URLSearchParams(location.search);
    var id = q.get('scene') || 'shardfall';
    var scenes = (window.Veto && window.Veto.scenes) || [];
    var s = scenes.filter(function (x) { return x.id === id; })[0];
    var host = document.getElementById('ph-site');
    if (!s) { host.textContent = 'Unknown scene: ' + id; return; }
    var st = document.createElement('style');
    st.textContent = s.css || '';
    document.head.appendChild(st);
    var ctx = { lang: s.lang || 'en' };
    host.innerHTML = s.html(ctx);
    document.getElementById('ph-host').textContent = s.domain || (id + '.example');
    document.title = s.name + ' (fictional)';
    if (typeof s.bind === 'function') { try { s.bind(host, ctx); } catch (e) { /* static is fine */ } }
    document.body.setAttribute('data-ready', '1');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
