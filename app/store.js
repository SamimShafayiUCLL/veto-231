/* Veto store button: one "Add Veto to <browser>" action that fits the visitor's browser.
   Chrome / Edge / other Chromium on a computer -> Chrome Web Store. Firefox on a computer or Android -> Firefox Add-ons.
   Anywhere an extension cannot be installed (iPhone and iPad, Chrome on Android, Safari, Samsung Internet...) -> nothing.
   Read from the user agent on the device only; nothing is sent. Veto.store.html(cls) -> '' or an <a class="btn ..."> string. */
(function (root) {
  'use strict';
  root.Veto = root.Veto || {};
  var CWS = 'https://chromewebstore.google.com/detail/veto/mcjdohahgkibblhaoljagjibalijgjhb';
  var AMO = 'https://addons.mozilla.org/firefox/addon/veto/';

  function detect(nav) {
    nav = nav || root.navigator || {};
    var ua = String(nav.userAgent || '');
    var touchMac = /Macintosh/.test(ua) && (nav.maxTouchPoints || 0) > 1;   // iPadOS asks for the desktop site
    var ios = /iPhone|iPad|iPod/.test(ua) || touchMac || /CriOS|FxiOS|EdgiOS/.test(ua);
    if (ios) return null;                                                     // no extensions from a store on iOS
    var android = /Android/.test(ua);
    var mobile = android || /Mobile|Mobi/.test(ua) || (nav.userAgentData && nav.userAgentData.mobile === true);
    if (/Firefox\//.test(ua)) return { url: AMO, name: 'Firefox' };          // desktop and Android
    if (mobile) return null;                                                  // Chrome, Edge, Samsung... on a phone: no extensions
    if (/Edg\//.test(ua)) return { url: CWS, name: 'Edge' };
    if (/OPR\/|Vivaldi|YaBrowser/.test(ua)) return { url: CWS, name: 'your browser' };
    if (/Chrome\/|Chromium\//.test(ua)) return { url: CWS, name: 'Chrome' };
    return null;                                                              // Safari and the rest
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function html(cls, nav) {
    var d = detect(nav);
    if (!d) return '';
    var icon = root.Veto.icon ? root.Veto.icon('puzzle') : '';
    return '<a class="btn ' + esc(cls || '') + '" href="' + esc(d.url) + '" rel="noopener" data-store="' + (d.url === AMO ? 'amo' : 'cws') + '">' +
      icon + 'Add Veto to ' + esc(d.name) + '</a>';
  }

  root.Veto.store = { detect: detect, html: html, CWS: CWS, AMO: AMO };
})(typeof window !== 'undefined' ? window : globalThis);
