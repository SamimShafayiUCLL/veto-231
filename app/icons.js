/* Veto icons: one consistent 24px stroke set (1.5px, round caps and joins, currentColor).
   Design v2: icons appear only inside controls (close, play, copy...) and always next to text; never as decoration.
   Veto.icon(name, label?) -> inline SVG string. aria-hidden unless a label is given.
   Names (contract): shield eye alert pause clock euro lock user bot check x arrow copy scan book chart
   layers phone desktop play reset info money data safety attention terms cart gift puzzle */
(function (root) {
  'use strict';
  root.Veto = root.Veto || {};

  // Each entry is the inner SVG markup. Paths are drawn on a 24-unit grid with ~2.5 units of margin.
  var P = {
    // a shield with a fold line: protection that you can see into
    shield: '<path d="M12 3.2l7.3 2.9v5.4c0 4.4-3 8.1-7.3 9.6-4.3-1.5-7.3-5.2-7.3-9.6V6.1z"/><path d="M12 3.2v17.9"/>',
    eye: '<path d="M2.6 12c2.1-3.9 5.5-6.3 9.4-6.3s7.3 2.4 9.4 6.3c-2.1 3.9-5.5 6.3-9.4 6.3S4.7 15.9 2.6 12z"/><circle cx="12" cy="12" r="2.9"/>',
    alert: '<path d="M10.4 4.6L3.1 17.4c-.7 1.2.2 2.6 1.6 2.6h14.6c1.4 0 2.3-1.4 1.6-2.6L13.6 4.6c-.7-1.2-2.5-1.2-3.2 0z"/><path d="M12 9.5v4.3"/><path d="M12 16.9v.05"/>',
    pause: '<circle cx="12" cy="12" r="8.8"/><path d="M9.8 9v6"/><path d="M14.2 9v6"/>',
    clock: '<circle cx="12" cy="12.6" r="8"/><path d="M12 8.4v4.4l2.9 1.8"/><path d="M9.6 2.8h4.8"/>',
    euro: '<path d="M17.6 6.3A7.2 7.2 0 1 0 17.6 17.7"/><path d="M4.2 10.2h9.2"/><path d="M4.2 13.8h9.2"/>',
    lock: '<rect x="4.8" y="10.4" width="14.4" height="10" rx="2.2"/><path d="M8.2 10.4V7.6a3.8 3.8 0 0 1 7.6 0v2.8"/><path d="M12 14.3v2.3"/>',
    user: '<circle cx="12" cy="8.2" r="3.8"/><path d="M4.6 20.2c.9-3.7 3.8-5.9 7.4-5.9s6.5 2.2 7.4 5.9"/>',
    // a boxy agent head with an antenna: never a cute robot face
    bot: '<rect x="4.4" y="8" width="15.2" height="11.4" rx="3"/><path d="M12 8V4.6"/><circle cx="12" cy="3.6" r=".9"/><path d="M9.3 12.6v1.6"/><path d="M14.7 12.6v1.6"/><path d="M2.4 12.4v3"/><path d="M21.6 12.4v3"/>',
    check: '<path d="M4.8 12.6l4.6 4.6 9.8-10.4"/>',
    x: '<path d="M6.4 6.4l11.2 11.2"/><path d="M17.6 6.4L6.4 17.6"/>',
    arrow: '<path d="M4.4 12h15"/><path d="M13.6 6.2l5.8 5.8-5.8 5.8"/>',
    copy: '<rect x="8.6" y="8.6" width="11.2" height="11.2" rx="2.2"/><path d="M15.4 8.6V6.4a2.2 2.2 0 0 0-2.2-2.2H6.4a2.2 2.2 0 0 0-2.2 2.2v6.8a2.2 2.2 0 0 0 2.2 2.2h2.2"/>',
    scan: '<path d="M4 8.2V6.2a2.2 2.2 0 0 1 2.2-2.2h2"/><path d="M15.8 4h2a2.2 2.2 0 0 1 2.2 2.2v2"/><path d="M20 15.8v2a2.2 2.2 0 0 1-2.2 2.2h-2"/><path d="M8.2 20h-2A2.2 2.2 0 0 1 4 17.8v-2"/><path d="M7.4 12h9.2"/>',
    book: '<path d="M12 6.4c-2.3-1.6-5.2-1.9-8-.9v13.2c2.8-1 5.7-.7 8 .9"/><path d="M12 6.4c2.3-1.6 5.2-1.9 8-.9v13.2c-2.8-1-5.7-.7-8 .9z"/>',
    chart: '<path d="M4 4v16h16"/><path d="M8.4 16.2v-4"/><path d="M12.4 16.2V8.4"/><path d="M16.4 16.2v-6"/>',
    layers: '<path d="M12 3.6l8.6 4.6L12 12.8 3.4 8.2z"/><path d="M3.4 12.2l8.6 4.6 8.6-4.6"/><path d="M3.4 16.2l8.6 4.6 8.6-4.6"/>',
    phone: '<rect x="6.6" y="2.6" width="10.8" height="18.8" rx="2.6"/><path d="M10.8 18.2h2.4"/>',
    desktop: '<rect x="3" y="4" width="18" height="12.2" rx="2"/><path d="M12 16.2v3.6"/><path d="M8.4 19.8h7.2"/>',
    play: '<path d="M8 5.4v13.2c0 .8.9 1.3 1.6.8l9.4-6.6c.6-.4.6-1.2 0-1.6L9.6 4.6c-.7-.5-1.6 0-1.6.8z"/>',
    reset: '<path d="M4.6 12.2a7.4 7.4 0 1 0 2.3-5.4"/><path d="M4.4 3.8v4.6H9"/>',
    info: '<circle cx="12" cy="12" r="8.8"/><path d="M12 11v5.4"/><path d="M12 7.7v.05"/>',
    // a banknote with a coin eye: money as a stake, distinct from the euro sign
    money: '<rect x="2.6" y="6.2" width="18.8" height="11.6" rx="2"/><circle cx="12" cy="12" r="2.7"/><path d="M6 9.6v.05"/><path d="M18 14.4v.05"/>',
    data: '<ellipse cx="12" cy="6" rx="7" ry="2.7"/><path d="M5 6v12c0 1.5 3.1 2.7 7 2.7s7-1.2 7-2.7V6"/><path d="M5 12c0 1.5 3.1 2.7 7 2.7s7-1.2 7-2.7"/>',
    // a lifebuoy: safety means someone can pull you out
    safety: '<circle cx="12" cy="12" r="8.8"/><circle cx="12" cy="12" r="3.6"/><path d="M5.8 5.8l3.6 3.6"/><path d="M14.6 14.6l3.6 3.6"/><path d="M18.2 5.8l-3.6 3.6"/><path d="M9.4 14.6l-3.6 3.6"/>',
    // a fish hook: attention is what gets hooked
    attention: '<circle cx="15.2" cy="4.4" r="1.6"/><path d="M15.2 6v8.4a4.9 4.9 0 0 1-9.8 0v-2.6"/><path d="M5.4 11.8l3 2.6"/>',
    terms: '<path d="M6.2 3h8l4.2 4.2v12.6a1.2 1.2 0 0 1-1.2 1.2h-11A1.2 1.2 0 0 1 5 19.8V4.2A1.2 1.2 0 0 1 6.2 3z"/><path d="M14 3v4.4h4.4"/><path d="M8.4 12h7.2"/><path d="M8.4 15.4h7.2"/><path d="M8.4 8.6h2.8"/>',
    cart: '<path d="M2.8 4h2.6l2.3 10.6h10.1l2-7.4H6.3"/><circle cx="9.2" cy="19" r="1.5"/><circle cx="16.6" cy="19" r="1.5"/>',
    gift: '<rect x="3.6" y="8.2" width="16.8" height="4" rx="1"/><path d="M5.2 12.2v8h13.6v-8"/><path d="M12 8.2v12"/><path d="M12 8.2c-1-3.2-5.4-4.3-5.4-1.7 0 1.4 2.4 1.7 5.4 1.7z"/><path d="M12 8.2c1-3.2 5.4-4.3 5.4-1.7 0 1.4-2.4 1.7-5.4 1.7z"/>',
    // a puzzle piece: a browser extension (used only on the store button)
    puzzle: '<path d="M4.5 9H8a2.4 2.4 0 1 1 4 0h3.5v3.5a2.4 2.4 0 1 1 0 4V20h-11z"/>'
  };

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function icon(name, label) {
    var body = P[name] || P.info;
    var a11y = label ? 'role="img" aria-label="' + esc(label) + '"' : 'aria-hidden="true" focusable="false"';
    return '<svg class="vi vi-' + (P[name] ? name : 'info') + '" ' + a11y +
      ' width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
      (label ? '<title>' + esc(label) + '</title>' : '') + body + '</svg>';
  }
  icon.names = Object.keys(P);
  icon.has = function (n) { return Object.prototype.hasOwnProperty.call(P, n); };

  root.Veto.icon = icon;
})(typeof globalThis !== 'undefined' ? globalThis : this);
