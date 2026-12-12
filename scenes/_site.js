/* Site chrome shared by the fictional scenes: a plain footer, the part every real site has and a demo page tends
   to forget. Classic script, loaded before the scenes. Not a scene itself (it pushes nothing onto Veto.scenes).

   Veto.siteFooter({ cols: [[title, [link, ...]], ...], legal: [text, ...], pay: true, vars: { bg, ink, mute, line, font } })
     -> HTML string wrapped in <!--chrome--> ... <!--/chrome--> markers.

   The links have no href on purpose: they are words on a fictional page, not places to go, so they are not
   focusable and the sensor does not count them as things to click. pilot/build_pages.mjs strips everything between
   the markers, so the AI-agent pilot input (pilot/pages.json) is the same with or without this footer. Veto itself
   reads the footer like any other text, and test/gold.test.mjs checks that the findings do not change. */
(function (root) {
  'use strict';
  var V = root.Veto = root.Veto || {};

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }

  /* Generic payment marks: a card, a phone, a bank. No real brand marks. */
  var PAY = '<span class="sx-pay" aria-hidden="true">' +
    '<svg viewBox="0 0 32 22"><rect x="1" y="1" width="30" height="20" rx="3" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M1 7h30" stroke="currentColor" stroke-width="3"/><path d="M5 15h8" stroke="currentColor" stroke-width="1.5"/></svg>' +
    '<svg viewBox="0 0 32 22"><rect x="10" y="1" width="12" height="20" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M14.5 17.5h3" stroke="currentColor" stroke-width="1.5"/></svg>' +
    '<svg viewBox="0 0 32 22"><path d="M4 9 16 2l12 7M6 10v8M12 10v8M20 10v8M26 10v8M3 20h26" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>' +
  '</span>';

  V.siteFooter = function (o) {
    o = o || {};
    var v = o.vars || {};
    var style = ['bg', 'ink', 'mute', 'line', 'font'].filter(function (k) { return v[k]; })
      .map(function (k) { return '--sx-' + k + ':' + v[k]; }).join(';');
    return '<!--chrome--><footer class="sx-foot"' + (style ? ' style="' + esc(style) + '"' : '') + '>' +
      ((o.cols || []).length ? '<div class="sx-cols">' + o.cols.map(function (c) {
        return '<div class="sx-col"><p class="sx-h">' + esc(c[0]) + '</p><ul>' +
          (c[1] || []).map(function (l) { return '<li><a>' + esc(l) + '</a></li>'; }).join('') + '</ul></div>';
      }).join('') + '</div>' : '') +
      '<div class="sx-legal">' +
        (o.legal || []).map(function (t, i) { return i ? '<a>' + esc(t) + '</a>' : '<span>' + esc(t) + '</span>'; }).join('') +
        (o.pay ? PAY : '') +
      '</div>' +
    '</footer><!--/chrome-->';
  };

  /* The thin utility strip real sites put above their header: a service note, help links and a language switch.
     V.siteStrip({ note, links: [..], langs: ['NL','FR','EN'], cur: 'NL', vars: { bg, ink, mute, line } }) -> HTML.
     Inline styles only, so it looks right wherever a scene is shown (Websites, AI agents) without extra CSS.
     Same rules as the footer: words, not links (no href, not focusable), inside <!--chrome--> markers. */
  V.siteStrip = function (o) {
    o = o || {};
    var v = o.vars || {};
    var bg = v.bg || '#f4f4f2', ink = v.ink || '#1b1b1b', mute = v.mute || '#5f5f5b', line = v.line || '#dededa';
    var langs = (o.langs || []).map(function (l) {
      var on = l === o.cur;
      return '<span style="' + (on ? 'color:' + esc(ink) + ';font-weight:700' : 'color:' + esc(mute)) + '">' + esc(l) + '</span>';
    }).join('<span style="color:' + esc(line) + '" aria-hidden="true">|</span>');
    return '<!--chrome--><div class="sx-strip" style="display:flex;flex-wrap:wrap;align-items:center;gap:4px 18px;' +
      'padding:6px 20px;background:' + esc(bg) + ';color:' + esc(mute) + ';border-bottom:1px solid ' + esc(line) + ';' +
      'font:12.5px/1.4 system-ui,-apple-system,\'Segoe UI\',Roboto,sans-serif;text-align:left">' +
      (o.note ? '<span style="margin-right:auto">' + esc(o.note) + '</span>' : '<span style="margin-right:auto"></span>') +
      (o.links || []).map(function (l) { return '<a style="color:inherit;text-decoration:none;cursor:default">' + esc(l) + '</a>'; }).join('') +
      (langs ? '<span style="display:inline-flex;gap:6px" aria-label="' + esc(o.langLabel || 'Language') + '">' + langs + '</span>' : '') +
    '</div><!--/chrome-->';
  };

  V.siteFooter.css = [
    '.sx-foot{container-type:inline-size;--sx-bg:#f4f4f2;--sx-ink:#1b1b1b;--sx-mute:#5f5f5b;--sx-line:#dededa;background:var(--sx-bg);color:var(--sx-ink);border-top:1px solid var(--sx-line);font:13.5px/1.5 var(--sx-font,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif);text-align:left;padding:22px 20px 18px}',
    '.sx-foot *{box-sizing:border-box}',
    '.sx-foot ul{list-style:none;margin:0;padding:0;display:grid;gap:5px}',
    '.sx-foot p{margin:0;max-width:none}',
    '.sx-foot a{color:inherit;text-decoration:none;cursor:default}',
    '.sx-cols{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px 24px;padding-bottom:18px;border-bottom:1px solid var(--sx-line)}',
    '@container (min-width:560px){.sx-cols{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}}',
    '.sx-h{font-weight:700;margin-bottom:8px!important;font-size:13px;letter-spacing:.02em}',
    '.sx-col a{color:var(--sx-mute)}',
    '.sx-legal{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;padding-top:14px;font-size:12.5px;color:var(--sx-mute)}',
    '.sx-cols:empty{display:none}',
    '.sx-pay{display:inline-flex;gap:8px;margin-left:auto;color:var(--sx-mute)}',
    '.sx-pay svg{width:30px;height:20px}'
  ].join('\n');
  /* Inject once at load, so every view that shows a scene (Websites, Spot the trick, Agent shield, Pitch) gets it. */
  if (typeof document !== 'undefined' && document.head && !document.getElementById('veto-site-chrome')) {
    var st = document.createElement('style');
    st.id = 'veto-site-chrome';
    st.textContent = V.siteFooter.css;
    document.head.appendChild(st);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
