/* Veto browser extension: the first content script of every frame. A frame narrower than 240 px or lower than 120 px (a tracking
   pixel, a like button, a small widget) cannot hold Veto's card and is never read (content.js: frameOk). This marks it, and the Veto
   scripts after this one return at once instead of building their tables there. A frame with no size yet (0 px: not laid out, perhaps
   a payment step waiting to be shown) is not marked, because a skipped frame stays skipped. */
(function () {
  'use strict';
  var g = globalThis;
  if (g.top === g.self) return;
  var w = g.innerWidth, h = g.innerHeight;
  if (w > 0 && h > 0 && (w < 240 || h < 120)) g.Veto = { skip: true };
})();
