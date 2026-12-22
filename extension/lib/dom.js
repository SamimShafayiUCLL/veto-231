/* Veto extension: tiny DOM helpers shared by the popup, the settings page and the content script.
   Everything is built with createElement + textContent: page text is never parsed as HTML. */
(function (root) {
  'use strict';
  if (root.Veto && root.Veto.skip) return;   // a frame too small to show anything (lib/frame.js)
  var V = root.Veto = root.Veto || {};
  var X = V.ext = V.ext || {};
  var SVG = 'http://www.w3.org/2000/svg';

  /* h('div', { class: 'x', text: 'hi', on: { click: fn }, 'aria-label': '...' }, child, [children], 'text')
     Attribute values are set with setAttribute (never innerHTML). `doc` lets the content script build in the page document. */
  function h(tag, attrs) {
    var doc = (attrs && attrs.doc) || root.document;
    var el = doc.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v == null || v === false || k === 'doc') return;
        if (k === 'text') el.textContent = String(v);
        else if (k === 'on') Object.keys(v).forEach(function (ev) { el.addEventListener(ev, v[ev]); });
        else if (k === 'class') el.className = String(v);
        else if (k === 'checked' || k === 'disabled' || k === 'value' || k === 'hidden') el[k] = v;
        else el.setAttribute(k, v === true ? '' : String(v));
      });
    }
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i], doc);
    return el;
  }

  function append(el, kid, doc) {
    if (kid == null || kid === false) return;
    if (Array.isArray(kid)) { kid.forEach(function (k) { append(el, k, doc); }); return; }
    if (typeof kid === 'string' || typeof kid === 'number') { el.appendChild((doc || root.document).createTextNode(String(kid))); return; }
    el.appendChild(kid);
  }

  // Same drawing language as the showcase icon set: 24px grid, 1.75px strokes, round caps and joins.
  var P = {
    lock: [['rect', { x: 4.8, y: 10.4, width: 14.4, height: 10, rx: 2.2 }], ['path', { d: 'M8.2 10.4V7.6a3.8 3.8 0 0 1 7.6 0v2.8' }], ['path', { d: 'M12 14.3v2.3' }]],
    check: [['path', { d: 'M4.8 12.6l4.6 4.6 9.8-10.4' }]],
    x: [['path', { d: 'M6.4 6.4l11.2 11.2' }], ['path', { d: 'M17.6 6.4L6.4 17.6' }]],
    alert: [['path', { d: 'M10.4 4.6L3.1 17.4c-.7 1.2.2 2.6 1.6 2.6h14.6c1.4 0 2.3-1.4 1.6-2.6L13.6 4.6c-.7-1.2-2.5-1.2-3.2 0z' }], ['path', { d: 'M12 9.5v4.3' }], ['path', { d: 'M12 16.9v.05' }]],
    pause: [['circle', { cx: 12, cy: 12, r: 8.8 }], ['path', { d: 'M9.8 9v6' }], ['path', { d: 'M14.2 9v6' }]],
    eye: [['path', { d: 'M2.6 12c2.1-3.9 5.5-6.3 9.4-6.3s7.3 2.4 9.4 6.3c-2.1 3.9-5.5 6.3-9.4 6.3S4.7 15.9 2.6 12z' }], ['circle', { cx: 12, cy: 12, r: 2.9 }]],
    reset: [['path', { d: 'M4.6 12.2a7.4 7.4 0 1 0 2.3-5.4' }], ['path', { d: 'M4.4 3.8v4.6H9' }]],
    terms: [['path', { d: 'M6.2 3h8l4.2 4.2v12.6a1.2 1.2 0 0 1-1.2 1.2h-11A1.2 1.2 0 0 1 5 19.8V4.2A1.2 1.2 0 0 1 6.2 3z' }], ['path', { d: 'M14 3v4.4h4.4' }], ['path', { d: 'M8.4 12h7.2' }], ['path', { d: 'M8.4 15.4h7.2' }], ['path', { d: 'M8.4 8.6h2.8' }]],
    arrow: [['path', { d: 'M4.4 12h15' }], ['path', { d: 'M13.6 6.2l5.8 5.8-5.8 5.8' }]],
    info: [['circle', { cx: 12, cy: 12, r: 8.8 }], ['path', { d: 'M12 11v5.4' }], ['path', { d: 'M12 7.7v.05' }]],
    cart: [['path', { d: 'M2.8 4h2.6l2.3 10.6h10.1l2-7.4H6.3' }], ['circle', { cx: 9.2, cy: 19, r: 1.5 }], ['circle', { cx: 16.6, cy: 19, r: 1.5 }]],
    safety: [['circle', { cx: 12, cy: 12, r: 8.8 }], ['circle', { cx: 12, cy: 12, r: 3.6 }], ['path', { d: 'M5.8 5.8l3.6 3.6' }], ['path', { d: 'M14.6 14.6l3.6 3.6' }], ['path', { d: 'M18.2 5.8l-3.6 3.6' }], ['path', { d: 'M9.4 14.6l-3.6 3.6' }]],
    money: [['rect', { x: 2.6, y: 6.2, width: 18.8, height: 11.6, rx: 2 }], ['circle', { cx: 12, cy: 12, r: 2.7 }], ['path', { d: 'M6 9.6v.05' }], ['path', { d: 'M18 14.4v.05' }]],
    data: [['ellipse', { cx: 12, cy: 6, rx: 7, ry: 2.7 }], ['path', { d: 'M5 6v12c0 1.5 3.1 2.7 7 2.7s7-1.2 7-2.7V6' }], ['path', { d: 'M5 12c0 1.5 3.1 2.7 7 2.7s7-1.2 7-2.7' }]],
    attention: [['circle', { cx: 15.2, cy: 4.4, r: 1.6 }], ['path', { d: 'M15.2 6v8.4a4.9 4.9 0 0 1-9.8 0v-2.6' }], ['path', { d: 'M5.4 11.8l3 2.6' }]]
  };

  function svgEl(doc, tag, attrs) {
    var e = doc.createElementNS(SVG, tag);
    Object.keys(attrs).forEach(function (k) { e.setAttribute(k, String(attrs[k])); });
    return e;
  }

  function icon(name, opts) {
    opts = opts || {};
    var doc = opts.doc || root.document;
    var s = svgEl(doc, 'svg', {
      viewBox: '0 0 24 24', width: opts.size || 18, height: opts.size || 18, fill: 'none', stroke: 'currentColor',
      'stroke-width': 1.75, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false',
      class: 'vi vi-' + name
    });
    (P[name] || P.info).forEach(function (p) { s.appendChild(svgEl(doc, p[0], p[1])); });
    return s;
  }

  // The Veto mark: a white V on an ultramarine tile (same geometry as the showcase favicon and the toolbar icon).
  function logo(opts) {
    opts = opts || {};
    var doc = opts.doc || root.document;
    var s = svgEl(doc, 'svg', { viewBox: '0 0 28 28', width: opts.size || 26, height: opts.size || 26, 'aria-hidden': 'true', focusable: 'false', class: 'vlogo' });
    s.appendChild(svgEl(doc, 'rect', { width: 28, height: 28, rx: 6, fill: '#2233c4' }));
    s.appendChild(svgEl(doc, 'path', { d: 'M8.4 8.2 14 20.2l5.6-12', fill: 'none', stroke: '#fff', 'stroke-width': 3.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    return s;
  }

  function clear(el) { while (el && el.firstChild) el.removeChild(el.firstChild); return el; }

  // French puts a non-breaking space before a colon: every "label: value" Veto writes takes its colon from here.
  X.colon = function (lang) { return lang === 'fr' ? '\u00a0: ' : ': '; };
  X.h = h;
  X.icon = icon;
  X.logo = logo;
  X.clear = clear;
})(typeof globalThis !== 'undefined' ? globalThis : this);
