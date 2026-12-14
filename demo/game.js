/* Veto demo game page (demo/game.html): mounts the fictional Shardfall Arena store full screen. */
(function () {
  'use strict';
  var scene = (window.Veto && window.Veto.scenes || []).filter(function (s) { return s.id === 'shardfall'; })[0];
  var app = document.getElementById('app');
  if (!scene) { app.textContent = 'The demo game could not load.'; return; }
  var style = document.createElement('style');
  style.textContent = scene.css;
  document.head.appendChild(style);
  app.innerHTML = scene.html();
  scene.bind(app);

  // First tap: full screen (no address bar in the screenshot) and the hint goes away, so it is never in the picture.
  var hint = document.getElementById('fs-hint');
  var canFull = !!(document.documentElement.requestFullscreen);
  var standalone = window.matchMedia && window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
  if (!canFull || standalone) hint.textContent = 'Take a screenshot, then share it to Veto';
  function first() {
    hint.hidden = true;
    if (canFull && !document.fullscreenElement) {
      try { var p = document.documentElement.requestFullscreen({ navigationUI: 'hide' }); if (p && p.catch) p.catch(function () {}); } catch (e) { /* not allowed here */ }
    }
  }
  document.addEventListener('pointerdown', first, { once: true });
  document.addEventListener('keydown', first, { once: true });
})();
