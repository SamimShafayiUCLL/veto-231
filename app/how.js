/* #how: architecture (drawn to real pixel size), privacy proof (live), benchmark (live), sizes,
   roadmap with honest status, team and disciplines, ethics and limits.
   Every number here is computed in this browser now, or read from the loaded files. */
(function (root) {
  'use strict';
  root.Veto = root.Veto || {};
  var V = root.Veto;
  var doc = root.document;

  // Count Content-Security-Policy violations from the moment this file runs (before the app boots).
  var CSPLOG = V._cspLog = V._cspLog || { count: 0, last: [] };
  if (doc && !CSPLOG.listening) {
    CSPLOG.listening = true;
    doc.addEventListener('securitypolicyviolation', function (e) {
      CSPLOG.count++;
      CSPLOG.last.unshift({ directive: e.violatedDirective || e.effectiveDirective || '', uri: e.blockedURI || '' });
      CSPLOG.last.length = Math.min(CSPLOG.last.length, 5);
      (CSPLOG.subs || []).forEach(function (f) { try { f(); } catch (err) {} });
    });
  }

  var CSS = [
    '.view-how .page-head{padding-bottom:0}',
    '.hw-fig{position:relative;margin-top:24px;color:var(--ink)}',
    '.hw-fig svg{display:block;overflow:visible}',
    '.hw-svg text{fill:var(--ink);font-family:var(--font)}',
    '.hw-svg .bx{fill:var(--bg);stroke:var(--mute);stroke-width:1}',
    '.hw-svg .bx.core{fill:var(--sub);stroke:var(--act);stroke-width:2}',
    '.hw-svg .bx.res{stroke-dasharray:5 4}',
    '.hw-svg .grp{fill:none;stroke:var(--rule);stroke-width:1;stroke-dasharray:6 5}',
    '.hw-svg .t1{font-weight:600}',
    '.hw-svg .lbl{fill:var(--mute);font-weight:600}',
    '.hw-svg .wire{fill:none;stroke:var(--ink);stroke-width:1.25}',
    '.hw-svg .wire.dash{stroke-dasharray:5 5}',
    '.hw-svg .ah{fill:var(--ink)}',
    '.hw-svg .cp text{font-weight:600}',
    '.hw-svg .cp.built text{fill:var(--ok)}',
    '.hw-svg .cp.prototype text{fill:var(--act)}',
    '.hw-svg .cp.research text{fill:var(--mute)}',
    /* phones: a vertical list on one thin rail, no boxes */
    '.hw-svg .rail{fill:none;stroke:var(--mute);stroke-width:1}.hw-svg .rail.dash{stroke-dasharray:4 4}',
    '.hw-svg .dot{fill:var(--ink)}.hw-svg .dot.res{fill:var(--bg);stroke:var(--mute);stroke-width:1.25}.hw-svg .dot.core{fill:var(--act)}',
    '.hw-legend{display:flex;flex-wrap:wrap;gap:6px 24px;margin-top:16px;font-size:15px;color:var(--mute);align-items:center}',
    '.hw-legend .status{margin-right:6px}','.hw-legend>span{white-space:nowrap}',
    '.status.planned{color:var(--mute)}',
    '.view-how .status::before{content:none;display:none}',
    '.hw-text{margin-top:16px}',
    '.hw-text ul{margin:6px 0 0;padding-left:1.2em}.hw-text li{margin:3px 0}',
    '.hw-where th[scope=row]{color:var(--ink);font-size:17px;width:34%}',
    '@media(max-width:640px){.hw-where thead{display:none}.hw-where tr{display:block;border-bottom:1px solid var(--rule);padding:12px 0}.hw-where th[scope=row],.hw-where td{display:block;border:0;padding:2px 0;width:auto}}',
    '.hw-live{margin-top:28px}',
    '.hw-live h3{margin:0 0 6px}',
    '.hw-live p{margin:0 0 8px}',
    '.hw-live code.csp{display:block;font-size:13px;line-height:1.5;margin-top:6px}',
    '.hw-live .ok{color:var(--ok);font-weight:600}',
    '.hw-live .bad{color:var(--find);font-weight:600}',
    '.hw-live details ul{margin:4px 0 0;padding-left:1.1em;font:13px/1.5 var(--mono);max-height:180px;overflow:auto}',
    '.hw-live #hw-remote{margin-bottom:4px}',
    '.hw-kv{display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 12px;font-size:15px;margin:0 0 8px}',
    '.hw-kv dt{color:var(--mute)}.hw-kv dd{margin:0;overflow-wrap:anywhere}',
    '.hw-bench-ctl{display:flex;flex-wrap:wrap;gap:12px 18px;align-items:center;margin:16px 0}',
    '.hw-sum{font-size:19px;max-width:62ch}',
    '.hw-sizes td.bar-cell{width:40%;vertical-align:middle}',
    '.hw-road th[scope=row] b{display:block;font-size:16px;color:var(--ink);font-weight:600}',
    '.hw-road th[scope=row] span{display:block;font-weight:400;font-size:14px}',
    '.hw-road td p{margin:2px 0 0;font-size:15px}',
    '.hw-road .live{display:block;font-size:14px;color:var(--mute);margin-top:4px}',
    '@media(max-width:640px){.hw-road.stack th[scope=row]{display:block;border:0;padding:0 0 4px}}',
    '.hw-team td:first-child{font-weight:600}',
    '.hw-ethics ul{margin:0;padding-left:1.15em}.hw-ethics li{margin:0 0 8px}',
    '.hw-missing{font-size:15px;color:var(--mute)}'
  ].join('\n');

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(n, d) {
    try { return new Intl.NumberFormat('en-IE', { maximumFractionDigits: d == null ? 0 : d, minimumFractionDigits: d == null ? 0 : d }).format(n); }
    catch (e) { return d == null ? String(Math.round(n)) : n.toFixed(d); }
  }
  function kb(bytes) { return bytes >= 1024 * 1024 ? num(bytes / 1048576, 2) + ' MB' : num(bytes / 1024, bytes < 10240 ? 1 : 0) + ' KB'; }
  function ms(x) { return x < 0.1 ? num(x, 3) : x < 10 ? num(x, 2) : num(x, 1); }
  function median(a) { return pct(a, 50); }
  function pct(a, p) {
    if (!a.length) return 0;
    var s = a.slice().sort(function (x, y) { return x - y; });
    var i = (p / 100) * (s.length - 1), lo = Math.floor(i), hi = Math.ceil(i);
    return s[lo] + (s[hi] - s[lo]) * (i - lo);
  }
  function injectCSS() {
    if (doc.getElementById('veto-how-css')) return;
    var s = doc.createElement('style'); s.id = 'veto-how-css'; s.textContent = CSS; doc.head.appendChild(s);
  }
  function now() { return root.performance && root.performance.now ? root.performance.now() : Date.now(); }
  function st(kind) {
    var w = { built: 'Built', prototype: 'Prototype', research: 'Research', planned: 'Planned' }[kind] || kind;
    return '<span class="status ' + esc(kind === 'prototype' ? 'proto' : kind) + '">' + esc(w) + '</span>';
  }

  /* ---------- architecture content ---------- */
  function tinyLine() {
    var info = V.tiny && V.tiny.info;
    if (info && info.params) return 'The model scores pressure wording with ' + num(info.params) + ' parameters.';
    return 'The model scores pressure wording.';
  }
  function arch() {
    return {
      sensors: [
        { title: 'Web pages', body: ['The live sensor in this app reads a page: buttons, ticks, prices, timers, fine print. The browser extension runs the same sensor.'], chip: 'built' },
        { title: 'Agent guard and MCP server', body: ['Inside an AI agent, as a JS call or an MCP tool. Checks each click before it happens.'], chip: 'built' },
        { title: 'Message check', body: ['A text, chat or e-mail you paste or share to Veto. Links are read as text, never opened.'], chip: 'built' },
        { title: 'Screenshot reader', body: ['Text recognition on the device turns a screenshot into the same snapshot, with boxes on the image.'], chip: 'built' },
        { title: 'Android screen capture', body: ['Reading what any app shows, live. Studied, not built.'], chip: 'research', res: true }
      ],
      core: { title: 'One core', body: ['• Rules P1–P8 in four languages', '• Truth gaps: the promise against the fine print', '• True cost: what you really pay', '• Every claim backed by a verbatim quote'], chip: 'built' },
      brains: [
        { title: 'Rules and tiny model', body: ['On every device. ' + tinyLine() + ' The rules decide.'], chip: 'built' },
        { title: 'Optional on-device language model', body: ['Only explains the verdict in plain words. Its amounts, dates, durations, contacts and quotes are compared with the report and advice against the verdict is rejected; the wording itself is not checked.'], chip: 'prototype' },
        { title: 'Shared public-terms list', body: ['Fine print read once per site, shared like an ad-block list. No personal data.'], chip: 'research', res: true }
      ],
      outputs: [
        { title: 'Marks on the page or screenshot', body: ['A thin red outline on the trick, with a numbered marker next to it.'], chip: 'built' },
        { title: 'Veto card and pause', body: ['Price, term, cancel path and contact with quotes; a pause at the pay click (30 seconds, 60 for a scam or threat, 20 under 16), read aloud on request.'], chip: 'built' },
        { title: 'Message verdict', body: ['Safe, suspicious, scam or danger, three steps, help contacts and a message for someone you trust.'], chip: 'built' },
        { title: 'Agent verdict', body: ['Allow, warn or block, with reasons and a safer action. Under a money rule (a budget, “do not buy”, “no subscription”, “no extras”) it allows only what it can tell is not a purchase, asks about the rest, and blocks clear violations.'], chip: 'built' },
        { title: 'Business report and label', body: ['Findings mapped to EU consumer rules, a Commitment Label, a CI step, and a diff when terms change.'], chip: 'prototype' }
      ]
    };
  }

  /* text measuring: canvas when available, else an estimate */
  var mctx = null;
  function measurer(font) {
    if (mctx === null) {
      try { mctx = doc.createElement('canvas').getContext('2d') || false; } catch (e) { mctx = false; }
    }
    return function (s) {
      if (mctx) { mctx.font = font; return mctx.measureText(s).width; }
      var px = parseFloat(/(\d+(?:\.\d+)?)px/.exec(font)[1]);
      return s.length * px * 0.53;
    };
  }
  function wrap(text, width, measure) {
    var words = String(text).split(/\s+/), lines = [], cur = '';
    words.forEach(function (w) {
      var t = cur ? cur + ' ' + w : w;
      if (measure(t) <= width || !cur) cur = t; else { lines.push(cur); cur = w; }
    });
    if (cur) lines.push(cur);
    return lines;
  }

  function drawArch(host, scale) {
    var W = Math.floor(host.clientWidth);
    if (W < 40) return;
    var family = '';
    try { family = root.getComputedStyle(doc.body).fontFamily; } catch (e) { family = 'system-ui, sans-serif'; }
    var fs1 = Math.round(15 * scale), fs2 = Math.round(13.5 * scale), fsL = Math.round(14 * scale), fsC = Math.round(13 * scale);
    var lh1 = Math.round(fs1 * 1.28), lh2 = Math.round(fs2 * 1.38);
    var m1 = measurer('600 ' + fs1 + 'px ' + family), m2 = measurer('400 ' + fs2 + 'px ' + family), mc = measurer('600 ' + fsC + 'px ' + family);
    var padX = 12, padY = 11, chipH = Math.round(19 * scale);
    var A = arch();
    var out = [];

    function layoutBox(spec, w) {
      var inner = w - 2 * padX;
      var tl = wrap(spec.title, inner, m1);
      var bl = [];
      spec.body.forEach(function (p) { bl = bl.concat(wrap(p, inner, m2)); });
      var h = padY + tl.length * lh1 + 3 + bl.length * lh2 + (spec.chip ? 8 + chipH : 0) + padY;
      return { spec: spec, w: w, h: h, tl: tl, bl: bl };
    }
    function drawBox(b, x, y, cls) {
      var s = '<g class="' + (cls || '') + '">';
      s += '<rect class="bx ' + (cls || '') + (b.spec.res ? ' res' : '') + '" x="' + (x + .75) + '" y="' + (y + .75) + '" width="' + (b.w - 1.5) + '" height="' + (b.h - 1.5) + '"/>';
      var ty = y + padY;
      b.tl.forEach(function (l) { ty += lh1; s += '<text class="t1" x="' + (x + padX) + '" y="' + (ty - Math.round(lh1 * .25)) + '" font-size="' + fs1 + '">' + esc(l) + '</text>'; });
      ty += 3;
      b.bl.forEach(function (l) { ty += lh2; s += '<text x="' + (x + padX) + '" y="' + (ty - Math.round(lh2 * .27)) + '" font-size="' + fs2 + '">' + esc(l) + '</text>'; });
      if (b.spec.chip) {
        var word = { built: 'Built', prototype: 'Prototype', research: 'Research' }[b.spec.chip];
        // Status is a word (DESIGN.md): no square, no pill.
        var cy = ty + 8;
        s += '<g class="cp ' + b.spec.chip + '"><text x="' + (x + padX) + '" y="' + (cy + chipH / 2 + fsC * .36) + '" font-size="' + fsC + '">' + word + '</text></g>';
      }
      return s + '</g>';
    }
    function label(t, x, y) { return '<text class="lbl" x="' + x + '" y="' + y + '" font-size="' + fsL + '">' + esc(t) + '</text>'; }
    function arrowR(x, y) { return '<path class="ah" d="M' + x + ' ' + y + 'l-8 -4.5v9z"/>'; }
    function arrowD(x, y) { return '<path class="ah" d="M' + x + ' ' + y + 'l-4.5 -8h9z"/>'; }
    function arrowU(x, y) { return '<path class="ah" d="M' + x + ' ' + y + 'l-4.5 8h9z"/>'; }
    function curve(x1, y1, x2, y2) {
      var dx = (x2 - x1) / 2;
      var d = 'M' + x1 + ' ' + y1 + 'C' + (x1 + dx) + ' ' + y1 + ' ' + (x2 - dx) + ' ' + y2 + ' ' + (x2 - 7) + ' ' + y2;
      return '<path class="wire" d="' + d + '"/>' + arrowR(x2, y2);
    }
    function vline(x, y1, y2, dash, up) {
      var d = up ? 'M' + x + ' ' + y1 + 'V' + (y2 + 7) : 'M' + x + ' ' + y1 + 'V' + (y2 - 7);
      return '<path class="wire' + (dash ? ' dash' : '') + '" d="' + d + '"/>' + (up ? arrowU(x, y2) : arrowD(x, y2));
    }

    var H, labelH = Math.round(24 * scale);
    var under = [];
    // A dashed bus: brains feed the core from below. boxes: [{x, y, h}] left edges at the same x.
    function bus(xb, coreBottom, boxes) {
      var lastMid = boxes[boxes.length - 1].y + boxes[boxes.length - 1].h / 2;
      var s = '<path class="wire dash" d="M' + xb + ' ' + lastMid + 'V' + (coreBottom + 7) + '"/>' + arrowU(xb, coreBottom);
      boxes.forEach(function (b) { s += '<path class="wire dash" d="M' + xb + ' ' + (b.y + b.h / 2) + 'H' + b.x + '"/>'; });
      return s;
    }
    var phone = false;
    try { phone = !!(root.matchMedia && root.matchMedia('(max-width: 639.98px)').matches); } catch (e) { phone = false; }
    if (W < 600 && (phone || W < 430 * scale)) {
      // Phones: one calm list. Items hang on a thin rail; dashed where it is support or research. No boxes.
      var rx = 6, tx = 24, tw = W - tx, ly = 0, marks = [];
      var listSection = function (title, specs, kind) {
        if (marks.length) ly += 6;
        var lbY = ly + fsL + 2;
        out.push(label(title, tx, lbY));
        marks.push({ y: lbY - Math.round(fsL * 0.35), label: true });
        ly = lbY + 12;
        specs.forEach(function (s, i) {
          var k = kind === 'core' && i > 0 ? 'brain' : kind;
          var tl = wrap(s.title, tw, m1), bl = [];
          s.body.forEach(function (p) { bl = bl.concat(wrap(p, tw, m2)); });
          var ty = ly, g = '<g>';
          tl.forEach(function (l) { ty += lh1; g += '<text class="t1" x="' + tx + '" y="' + (ty - Math.round(lh1 * .25)) + '" font-size="' + fs1 + '">' + esc(l) + '</text>'; });
          ty += 2;
          bl.forEach(function (l) { ty += lh2; g += '<text x="' + tx + '" y="' + (ty - Math.round(lh2 * .27)) + '" font-size="' + fs2 + '">' + esc(l) + '</text>'; });
          if (s.chip) {
            var word = { built: 'Built', prototype: 'Prototype', research: 'Research' }[s.chip];
            g += '<g class="cp ' + s.chip + '"><text x="' + tx + '" y="' + (ty + 6 + chipH / 2 + fsC * .36) + '" font-size="' + fsC + '">' + word + '</text></g>';
            ty += 6 + chipH;
          }
          out.push(g + '</g>');
          marks.push({ y: ly + Math.round(lh1 * .5), kind: k, res: !!s.res });
          ly = ty + 16;
        });
      };
      listSection(A.sensors.length - 1 + ' sensors + research', A.sensors, 'sensor');
      listSection('One core, two brains', [A.core].concat(A.brains), 'core');
      listSection('What you get', A.outputs, 'out');
      var rail = [], dots = [];
      for (var mi = 1; mi < marks.length; mi++) {
        var a = marks[mi - 1], b = marks[mi];
        if (a.label && mi === 1) continue;
        var y1 = a.label ? a.y + 6 : a.y + 6, y2 = b.label ? b.y - 2 : b.y - 6;
        if (y2 - y1 < 4) continue;
        var dash = !!((a.res && !b.label) || b.res || b.kind === 'brain');
        rail.push('<path class="rail' + (dash ? ' dash' : '') + '" d="M' + rx + ' ' + y1 + 'V' + (b.label ? y2 - 6 : y2) + '"/>');
        if (b.label) rail.push('<path class="ah" d="M' + rx + ' ' + y2 + 'l-4 -7h8z"/>');
      }
      marks.forEach(function (m) {
        if (m.label) return;
        dots.push('<circle class="dot' + (m.res ? ' res' : '') + (m.kind === 'core' ? ' core' : '') + '" cx="' + rx + '" cy="' + m.y + '" r="' + (m.kind === 'core' ? 5 : 3.5) + '"/>');
      });
      out = rail.concat(dots, out);
      H = ly - 12;
    } else if (W >= 600) {
      var gap = Math.max(34, Math.min(72, W * 0.055));
      var avail = W - 2 * gap;
      var wS = Math.floor(avail * 0.29), wC = Math.floor(avail * 0.38), wO = Math.floor(avail - wS - wC);
      var xS = 0, xC = wS + gap, xO = xC + wC + gap;
      out.push(label(A.sensors.length - 1 + ' sensors + research', xS, fsL), label('One core, two brains', xC, fsL), label('What you get', xO, fsL));
      var sb = A.sensors.map(function (s) { return layoutBox(s, wS); });
      var cb = layoutBox(A.core, wC);
      var side = wC >= 360 * scale && A.brains.length === 2;
      var bw = side ? Math.floor((wC - 12) / 2) : wC - 24;
      var bb = A.brains.map(function (s) { return layoutBox(s, bw); });
      if (side) { var bh = Math.max(bb[0].h, bb[1].h); bb.forEach(function (b) { b.h = bh; }); }
      var ob = A.outputs.map(function (s) { return layoutBox(s, wO); });
      var sH = sb.reduce(function (a, b) { return a + b.h; }, 0) + 12 * (sb.length - 1);
      var oH = ob.reduce(function (a, b) { return a + b.h; }, 0) + 10 * (ob.length - 1);
      var brainGap = 36;
      var cH = cb.h + brainGap + (side ? bb[0].h : bb.reduce(function (a, b) { return a + b.h; }, 0) + 12 * (bb.length - 1));
      var top = labelH;
      var tallest = Math.max(sH, oH, cH);
      var yS = top + (tallest - sH) / 2, yO = top + (tallest - oH) / 2, coreY = top + (tallest - cH) / 2;
      H = top + tallest + 4;
      var byBase = coreY + cb.h + brainGap;
      if (side) {
        bb.forEach(function (b, i) {
          var bx = xC + i * (bw + 12);
          out.push(drawBox(b, bx, byBase, 'brain'), vline(bx + b.w / 2, byBase, coreY + cb.h, true, true));
        });
      } else {
        var pos = [];
        bb.forEach(function (b, i) {
          var by = byBase + bb.slice(0, i).reduce(function (a, q) { return a + q.h + 12; }, 0);
          out.push(drawBox(b, xC + 24, by, 'brain'));
          pos.push({ x: xC + 24, y: by, h: b.h });
        });
        out.push(bus(xC + 10, coreY + cb.h, pos));
      }
      var y = yS;
      sb.forEach(function (b, i) {
        out.push(drawBox(b, xS, y, ''));
        out.push(curve(xS + wS, y + b.h / 2, xC, coreY + cb.h * (i + 1) / (sb.length + 1)));
        y += b.h + 12;
      });
      out.push(drawBox(cb, xC, coreY, 'core'));
      y = yO;
      ob.forEach(function (b, i) {
        out.push(drawBox(b, xO, y, ''));
        out.push(curve(xC + wC, coreY + cb.h * (i + 1) / (ob.length + 1), xO, y + b.h / 2));
        y += b.h + 10;
      });
    } else {
      // Narrow: one column, top to bottom. The core and its brains form one block.
      var yy = 0, g2 = W >= 430 * scale;
      out.push(label(A.sensors.length - 1 + ' sensors + research', 0, fsL)); yy += labelH;
      if (g2) {
        var hw = Math.floor((W - 10) / 2);
        for (var si = 0; si < A.sensors.length; si += 2) {
          if (si + 1 >= A.sensors.length) { var sl = layoutBox(A.sensors[si], W); out.push(drawBox(sl, 0, yy, '')); yy += sl.h; break; }
          var sa = layoutBox(A.sensors[si], hw), sb2 = layoutBox(A.sensors[si + 1], hw);
          var hh = Math.max(sa.h, sb2.h); sa.h = sb2.h = hh;
          out.push(drawBox(sa, 0, yy, ''), drawBox(sb2, hw + 10, yy, ''));
          yy += hh + (si + 2 < A.sensors.length ? 10 : 0);
        }
      } else {
        A.sensors.forEach(function (s, i) { var b = layoutBox(s, W); out.push(drawBox(b, 0, yy, '')); yy += b.h + (i < A.sensors.length - 1 ? 10 : 0); });
      }
      out.push(vline(W / 2, yy, yy + 32, false, false)); yy += 32;
      var gTop = yy, inset = 8, iw = W - 2 * inset;
      out.push(label('One core, two brains', inset + 4, yy + inset + fsL + 2)); yy += inset + labelH + 2;
      var c = layoutBox(A.core, iw); out.push(drawBox(c, inset, yy, 'core'));
      var coreBottom = yy + c.h; yy = coreBottom + 30;
      if (g2 && A.brains.length === 2) {
        var bw2 = Math.floor((iw - 10) / 2);
        var b0 = layoutBox(A.brains[0], bw2), b1 = layoutBox(A.brains[1], bw2);
        var bh2 = Math.max(b0.h, b1.h); b0.h = b1.h = bh2;
        out.push(drawBox(b0, inset, yy, 'brain'), drawBox(b1, inset + bw2 + 10, yy, 'brain'));
        out.push(vline(inset + bw2 / 2, yy, coreBottom, true, true), vline(inset + bw2 + 10 + bw2 / 2, yy, coreBottom, true, true));
        yy += bh2;
      } else {
        var pos2 = [];
        A.brains.forEach(function (s, i) {
          var b = layoutBox(s, iw - 22);
          out.push(drawBox(b, inset + 22, yy, 'brain'));
          pos2.push({ x: inset + 22, y: yy, h: b.h });
          yy += b.h + (i < A.brains.length - 1 ? 10 : 0);
        });
        out.push(bus(inset + 10, coreBottom, pos2));
      }
      yy += inset;
      under.push('<rect class="grp" x="0.75" y="' + (gTop + .75) + '" width="' + (W - 1.5) + '" height="' + (yy - gTop - 1.5) + '"/>');
      out.push(vline(W / 2, yy, yy + 32, false, false)); yy += 32;
      out.push(label('What you get', 0, yy + fsL + 4)); yy += labelH + 4;
      if (g2) {
        var cw2 = Math.floor((W - 10) / 2), rowY = yy;
        var obs = A.outputs.map(function (s) { return layoutBox(s, cw2); });
        for (var r = 0; r < obs.length; r += 2) {
          var rh = Math.max(obs[r].h, obs[r + 1] ? obs[r + 1].h : 0);
          obs[r].h = rh; out.push(drawBox(obs[r], 0, rowY, ''));
          if (obs[r + 1]) { obs[r + 1].h = rh; out.push(drawBox(obs[r + 1], cw2 + 10, rowY, '')); }
          rowY += rh + 10;
        }
        yy = rowY - 10;
      } else {
        A.outputs.forEach(function (s, i) { var b = layoutBox(s, W); out.push(drawBox(b, 0, yy, '')); yy += b.h + (i < A.outputs.length - 1 ? 8 : 0); });
      }
      H = yy + 4;
    }
    out = under.concat(out);
    H = Math.ceil(H);
    host.innerHTML = '<svg class="hw-svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-labelledby="hw-arch-t hw-arch-d">' +
      '<title id="hw-arch-t">Veto architecture</title>' +
      '<desc id="hw-arch-d">Four sensors (and one in research) feed one core. Two brains and a planned shared list support the core. The core produces five kinds of output. The same diagram is available as text below.</desc>' +
      out.join('') + '</svg>';
    host.style.height = H + 'px';
  }

  function archText() {
    var A = arch();
    function li(b) { return '<li><b>' + esc(b.title) + '</b> (' + esc(b.chip) + '): ' + esc(b.body.join(' ').replace(/• /g, '')) + '</li>'; }
    return '<details class="hw-text"><summary>Read the diagram as text</summary>' +
      '<p><b>Sensors</b> (each turns what it sees into the same snapshot):</p><ul>' + A.sensors.map(li).join('') + '</ul>' +
      '<p><b>Core</b>:</p><ul>' + li(A.core) + '</ul>' +
      '<p><b>Brains</b> that help the core, and the planned shared list:</p><ul>' + A.brains.map(li).join('') + '</ul>' +
      '<p><b>Outputs</b>:</p><ul>' + A.outputs.map(li).join('') + '</ul></details>';
  }

  /* ---------- roadmap ---------- */
  function hasView(id) { return (V.views || []).some(function (v) { return v && v.id === id; }) || !!(V.load && V.load.has(id)); }
  var ROADMAP = [
    { p: 'Core engine', s: 'Rules P1–P8, truth gaps, true cost', live: function () { return typeof V.analyze === 'function'; },
      now: ['built', 'English, Dutch, French and German. Every finding quotes its evidence, and the engine checks each quote against the page.'],
      mid: ['planned', 'Fewer misses and fewer false alarms on newly collected pages, in all four languages.'],
      ham: ['planned', 'Rule packs per sector (travel, games, subscriptions) and more EU languages.'] },
    { p: 'Message check', s: 'Texts, chats, e-mails', live: function () { return typeof V.checkMessage === 'function'; },
      now: ['built', 'Scam families in EN, NL, FR and DE, link checks on the host name, help contacts, a message for someone you trust. Share to Veto from the phone once installed.'],
      mid: ['planned', 'Test on real messages that people choose to share with us.'],
      ham: ['planned', 'More scam families as they appear, kept as rules anyone can read.'] },
    { p: 'Screenshot reader', s: 'In-app shops, any screen', live: function () { return !!(V.ocr && typeof V.ocr.toSnapshot === 'function'); },
      now: ['built', 'Text recognition on the device (self-hosted, loaded only when used); marks drawn on the image. Some misreads remain.'],
      mid: ['planned', 'Measure reading errors on screenshots of the audited sites.'],
      ham: ['research', 'Live Android screen capture, if a privacy review says it can be done safely.'] },
    { p: 'Tiny on-device model', s: 'Pressure wording classifier', live: function () { return !!(V.tiny && typeof V.tiny.score === 'function'); },
      now: ['built', 'Trained in this repository; held-out accuracy is shown in Measured live. Two retrained models (v2 on generated phrases, v3 with real page wording) did not pass our pre-set test on real wording, so this first model stays.'],
      mid: ['planned', 'More real pressure sentences in all four languages: they were too rare in our data for a better model.'],
      ham: ['planned', 'Retrain on the larger set; keep it small enough for every phone.'] },
    { p: 'On-device explainer', s: 'Optional language model', live: function () { return !!(V.explain && typeof V.explain.check === 'function'); },
      now: ['prototype', 'Explains Veto’s verdict in plain words. Its amounts, dates, durations, contacts and quotes are compared with the report, and advice against the verdict is rejected; if the check fails, a fixed text is shown. The wording itself is not checked.'],
      mid: ['planned', 'Read-aloud and explanation tested with teenagers and older people.'],
      ham: ['research', 'A smaller model that fits on mid-range phones.'] },
    { p: 'Browser extension', s: 'For people', live: null,
      now: ['built', 'In the Chrome Web Store (Chrome and Edge) and Firefox Add-ons since December 2026. Same sensor and engine as this page, plus a “Check a message” box in the popup that takes the text you selected. Run by the team in desktop Chrome and in Firefox on an Android phone, with a “Not a trick here” button for mistakes. Download and install steps: Browser extension, at the bottom of every page.'],
      mid: ['planned', 'First test sessions with teenagers, with the written protocol and consent form.'],
      ham: ['planned', 'A release with what those sessions taught us.'] },
    { p: 'Agent guard', s: 'For AI agents', live: function () { return !!(V.guard && typeof V.guard.check === 'function'); },
      now: ['built', 'JS API and an MCP server (the standard way AI agents call tools): allow, warn or block per action. Under a money rule (a spending limit, “do not buy”, “no subscription”, “no extras”) it allows only actions it can tell are not purchases and asks about the rest, because text cannot prove a charge fits a budget; it blocks clear violations. Pilot with 4 open models (3B to 14B): alone, they finished the task safely in 59% of runs; with the guard in 74%. (The guard blocks the traps on these pages by design, so “never tricked with the guard” was fixed before the runs.) Pilot with current AI models on 42 saved real pages (taken from both halves of our page set; each model only says which button it would click, nothing is clicked). Round 1, goal stated, 3 models (2 Claude, 1 Gemini): no tricked pick in 276 Claude runs (with and without Veto) and 123 scored Gemini runs. Round 2, goal unstated, 4 models (3 Claude, 1 Gemini): in 13 of 262 scored runs without Veto the model picked the option with a hidden minimum term without telling the user (keyword check on its message), against 1 of 275 with Veto’s card; all on 3 pages. A pilot, not a benchmark.'],
      mid: ['planned', 'Fewer questions on honest steps; a test with agents that only see screenshots.'],
      ham: ['planned', 'A drop-in guard for common agent frameworks.'] },
    { p: 'Veto Scan and label', s: 'For businesses', live: function () { return hasView('scan'); },
      now: ['prototype', 'Scanner and CI step with quotes and the EU rules they touch; a Commitment Label a business can publish and Veto can verify; a terms diff.'],
      mid: ['planned', 'A pilot with one web shop on its staging site (none found yet).'],
      ham: ['planned', 'Rules mapped to the Digital Fairness Act once it is adopted (proposal COM(2026) 1100, 11 Nov 2026).'] },
    { p: 'Shared public-terms list', s: 'Fine print read once per site', live: null,
      now: ['research', 'Design only. The list holds terms, never who looked at them.'],
      mid: ['planned', 'A first list for the audited sites, downloaded whole so nobody learns which site you visit.'],
      ham: ['planned', 'Signed updates and an open format others can reuse.'] },
    { p: 'Youth: Spot the trick', s: 'Game and class mode', live: function () { return hasView('learn'); },
      now: ['built', 'A spot-the-trick game and a class mode in English, Dutch, French and German. Help lines for your country (31 European countries, from your device or your choice) matched to what is at stake: the national scam desk, the child helpline 116 111 for young people, and in Belgium Awel (102), Écoute-Enfants (103) and Child Focus (116 000).'],
      mid: ['planned', 'A first classroom test with the written protocol and consent form.'],
      ham: ['planned', 'A one-hour classroom kit for teachers.'] }
  ];

  function roadmapHTML(app) {
    function cell(c, label, live) {
      var liveNote = '';
      if (live) liveNote = '<span class="live">Running on this page.</span>';
      else if (live === false) liveNote = '<span class="live">Not loaded on this page.</span>';
      return '<td data-l="' + esc(label) + '">' + st(c[0]) + '<p>' + esc(c[1]) + '</p>' + liveNote + '</td>';
    }
    var n = { built: 0, prototype: 0, research: 0 };
    ROADMAP.forEach(function (r) { n[r.now[0]] = (n[r.now[0]] || 0) + 1; });
    return '<p class="say">Today: <b>' + n.built + '</b> parts built, <b>' + n.prototype + '</b> prototypes, <b>' + n.research + '</b> studied.</p>' +
      '<p>January to March 2027: tests on real pages and with teenagers. April 2027: a classroom kit. The browser extension is already in the Chrome and Firefox stores.</p>' +
      '<details class="hw-roadfold"><summary>Show the roadmap per part</summary><div class="scroll"><table class="hw-road stack">' +
      '<caption class="sr">Roadmap per pillar: status now, during mentoring (January to March 2027) and at the Hamburg final (April 2027)</caption>' +
      '<thead><tr><th scope="col">Pillar</th><th scope="col">Built now</th><th scope="col">Mentoring, Jan–Mar 2027</th><th scope="col">Hamburg final, Apr 2027</th></tr></thead><tbody>' +
      ROADMAP.map(function (r) {
        var live = typeof r.live === 'function' ? !!r.live() : null;
        return '<tr><th scope="row"><b>' + esc(r.p) + '</b><span>' + esc(r.s) + '</span></th>' +
          cell(r.now, 'Built now', r.now[0] === 'research' ? null : live) + cell(r.mid, 'Jan–Mar 2027', null) + cell(r.ham, 'Apr 2027', null) + '</tr>';
      }).join('') + '</tbody></table></div></details>';
  }

  /* What the page's own Content-Security-Policy blocks, read from the policy itself, in plain words.
     Only what the directives really do: CSP does not stop a link the user follows (navigation). */
  function cspWords(csp) {
    var d = {};
    String(csp || '').split(';').forEach(function (part) {
      var t = part.trim().split(/\s+/);
      if (t[0]) d[t[0].toLowerCase()] = t.slice(1).join(' ');
    });
    var only = function (v) { return v === "'self'" || v === "'none'"; };
    var blocks = [], open = [];
    if (only(d['default-src'] || '')) blocks.push('files from other hosts');
    if (only(d['connect-src'] || '')) blocks.push('requests to other hosts');
    if (!d['default-src']) {
      ['img-src', 'style-src', 'script-src', 'font-src'].forEach(function (k) { if (!d[k]) open.push({ 'img-src': 'images', 'style-src': 'styles', 'script-src': 'scripts', 'font-src': 'fonts' }[k]); });
    }
    return { blocks: blocks, open: open };
  }
  function joinAnd(xs) { return xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]; }

  /* ---------- privacy probes ---------- */
  var LOCAL_PROTOCOLS = ['data:', 'blob:', 'about:', 'file:', 'chrome-extension:', 'moz-extension:', 'safari-web-extension:'];
  function resources() {
    var list = [];
    try { list = root.performance.getEntriesByType('resource') || []; } catch (e) { return null; }
    var local = [], remote = [];
    list.forEach(function (r) {
      var u;
      try { u = new URL(r.name, root.location.href); } catch (e) { remote.push(r); return; }
      var isLocal = LOCAL_PROTOCOLS.indexOf(u.protocol) >= 0 ||
        (u.host === root.location.host && u.protocol === root.location.protocol);
      (isLocal ? local : remote).push(r);
    });
    return { local: local, remote: remote };
  }
  function storageList() {
    var out = { ls: null, ss: null, cookies: null };
    try {
      var ls = root.localStorage, keys = [];
      for (var i = 0; i < ls.length; i++) keys.push(ls.key(i));
      out.ls = keys.map(function (k) { var v = ''; try { v = ls.getItem(k) || ''; } catch (e) {} return { k: k, v: v }; });
    } catch (e) { out.ls = null; }
    try { out.ss = root.sessionStorage.length; } catch (e) { out.ss = null; }
    try { out.cookies = doc.cookie ? doc.cookie.split(';').filter(function (c) { return c.trim(); }).length : 0; } catch (e) { out.cookies = null; }
    return out;
  }
  function shortPath(name) {
    try { var u = new URL(name, root.location.href); return u.protocol === 'data:' ? 'data: URI' : decodeURIComponent(u.pathname.split('/').slice(-2).join('/')); }
    catch (e) { return name; }
  }

  /* ---------- sizes ---------- */
  function scriptSizes() {
    var res = resources();
    if (!res) return null;
    var groups = { core: 0, model: 0, scenes: 0, app: 0, data: 0, other: 0 }, files = 0, any = false;
    res.local.concat(res.remote).forEach(function (r) {
      if (r.initiatorType !== 'script') return;
      var size = r.decodedBodySize || r.encodedBodySize || r.transferSize || 0;
      files++;
      if (size > 0) any = true;
      var p = shortPath(r.name);
      var g = /veto-tiny-weights/.test(p) ? 'model' : /^core\//.test(p) ? 'core' : /^scenes\//.test(p) ? 'scenes' : /^app\//.test(p) ? 'app' : /^data\//.test(p) ? 'data' : 'other';
      groups[g] += size;
    });
    if (!files || !any) return null;
    return groups;
  }

  /* ---------- view ---------- */
  function mount(el, app) {
    injectCSS();
    var settings = app.settings || {};
    var disposed = false, timers = [], ro = null, po = null;
    var scenes = (app.scenes || []).filter(function (s) { return s && typeof s.html === 'function'; });
    var canBench = typeof V.analyze === 'function' && typeof V.htmlToSnapshot === 'function' && scenes.length > 0;
    var cspMeta = null;
    Array.prototype.forEach.call(doc.querySelectorAll('meta[http-equiv]'), function (m) {
      if (!cspMeta && String(m.getAttribute('http-equiv')).toLowerCase() === 'content-security-policy') cspMeta = m;
    });
    var cspText = cspMeta ? cspMeta.getAttribute('content') : '';
    var cspBlocksConnect = /connect-src\s+'(?:none|self)'\s*(?:;|$)/.test(cspText);
    var cw = cspWords(cspText);
    var cspSentence = cspBlocksConnect
      ? 'Its security policy makes the browser refuse ' + joinAnd(cw.blocks) + '. ' +
        (cw.open.length ? 'It does not cover ' + joinAnd(cw.open) + '; the counter below checks what actually loaded: it should read 0.'
          : 'The counter below checks what actually loaded: it should read 0.')
      : 'This copy of the page carries no policy that limits requests, so only the counter below speaks for it.';
    var tinyKB = V.tiny && V.tiny.info && V.tiny.info.bytes ? kb(V.tiny.info.bytes) : '';

    el.innerHTML =
      '<div class="wrap">' +
      '<header class="page-head">' +
        '<h1>One engine reads pages, messages, screenshots and agent clicks</h1>' +
        '<p class="lede">The file that marks a shop on the Overview also checks a message, a screenshot, a click inside an AI agent and a business’s own site. It reads what you are shown, never who you are.</p>' +
        '<div class="hw-fig" id="hw-fig"></div>' +
        '<p class="hw-legend"><span>' + st('built') + 'works in this showcase</span><span>' + st('prototype') + 'runs, not yet hardened</span><span>' + st('research') + 'studied, not built, drawn dashed</span></p>' +
        archText() +
      '</header>' +

      '<section class="sec" aria-labelledby="hw-priv-h">' +
        '<h2 id="hw-priv-h">Nothing leaves this page, and you can check it</h2>' +
        '<p>Veto analyses everything on your device. ' + esc(cspSentence) + '</p>' +
        '<p class="src">The optional AI explainer is a separate page (<a href="ai.html">ai.html</a>); it downloads an open model from huggingface.co only after you tap “Download model”.</p>' +
        '<div class="cols3 hw-live">' +
          '<div><h3>The policy</h3>' +
            '<p id="hw-csp-state">' + (cspBlocksConnect ? '<span class="ok">Present on this page.</span>' : '<span class="bad">Not found on this copy of the page.</span>') + '</p>' +
            '<p class="src" id="hw-csp-viol"></p>' +
            (cspText ? '<details><summary>Read the policy</summary><code class="csp">' + esc(cspText) + '</code></details>' : '') + '</div>' +
          '<div><h3>Requests to other hosts</h3>' +
            '<p class="figure-num" id="hw-remote" aria-live="polite">–</p>' +
            '<p id="hw-remote-note" class="src"></p>' +
            '<details><summary id="hw-local-sum">Files loaded from this showcase</summary><ul id="hw-local-list"></ul></details></div>' +
          '<div><h3>What is stored</h3>' +
            '<dl class="hw-kv" id="hw-store"></dl>' +
            '<p class="src">Your settings and a copy of Veto’s own files for offline use. In class mode, the running class’s code and counts stay in this tab until it closes. No history, no account, no identifier.</p>' +
            '<p data-veto-ignore><button type="button" class="btn secondary small" id="hw-forget">Forget my settings</button></p>' +
            '<p class="src" id="hw-forget-msg" aria-live="polite"></p></div>' +
        '</div>' +
      '</section>' +

      '<section class="sec" aria-labelledby="hw-bench-h">' +
        '<h2 id="hw-bench-h">Fast enough to sit on every page</h2>' +
        '<p>Runs the full analysis 200 times on every fictional site, here, on your device.</p>' +
        (canBench
          ? '<div class="hw-bench-ctl" data-veto-ignore><button type="button" class="btn" id="hw-bench">Run the benchmark</button><span class="small" id="hw-bench-status" aria-live="polite"></span></div>'
          : '<p class="hw-missing">The benchmark needs the engine (<code>core/veto-core.js</code>, <code>core/veto-html.js</code>) and the scenes. ' +
            (typeof V.analyze !== 'function' ? 'Not loaded: <code>core/veto-core.js</code>. ' : '') +
            (typeof V.htmlToSnapshot !== 'function' ? 'Not loaded: <code>core/veto-html.js</code>. ' : '') +
            (!scenes.length ? 'No scenes loaded. ' : '') + '</p>') +
        '<div id="hw-bench-out" data-veto-ignore></div>' +
        '<h3 style="margin-top:32px">Size</h3>' +
        '<div id="hw-sizes"></div>' +
      '</section>' +

      '<section class="sec" aria-labelledby="hw-road-h">' +
        '<h2 id="hw-road-h">What exists, and what is next</h2>' +
        roadmapHTML(app) +
      '</section>' +

      '<section class="sec" aria-labelledby="hw-team-h">' +
        '<h2 id="hw-team-h">Who builds it, and who else it needs</h2>' +
        '<p>We are five students from five European universities, in five fields. Veto also needs three disciplines we do not have; we are asking a youth organisation and a consumer-law advisor (nothing confirmed yet).</p>' +
        '<div class="scroll"><table class="stack hw-team"><caption class="sr">Disciplines in and around the team</caption><thead><tr><th scope="col">Discipline</th><th scope="col">What it brings to Veto</th></tr></thead><tbody>' +
          '<tr><td data-l="Discipline">Biomedical laboratory technology (in the team)</td><td data-l="Brings">Lab habits: tests with controls, scoring rules fixed before a run, the audit rubric.</td></tr>' +
          '<tr><td data-l="Discipline">Computer science (in the team)</td><td data-l="Brings">The engine and its rules, and the guard for AI agents.</td></tr>' +
          '<tr><td data-l="Discipline">Data science and AI (in the team)</td><td data-l="Brings">The on-device model, its data and how it is measured.</td></tr>' +
          '<tr><td data-l="Discipline">Web and data science (in the team)</td><td data-l="Brings">The web app, accessibility and languages.</td></tr>' +
          '<tr><td data-l="Discipline">International business (in the team)</td><td data-l="Brings">Who would pay, pricing and the market.</td></tr>' +
          '<tr><td data-l="Discipline">Behavioural research (still needed)</td><td data-l="Brings">Which pressure cues change decisions, how long a pause helps before it annoys, and how to word Veto’s question without judging.</td></tr>' +
          '<tr><td data-l="Discipline">Consumer law (still needed)</td><td data-l="Brings">Maps findings to the Unfair Commercial Practices Directive, the Consumer Rights Directive and, for online platforms only, the Digital Services Act (Art. 25). Keeps reports at “this touches rule X”, never “this is illegal”.</td></tr>' +
          '<tr><td data-l="Discipline">Youth work (still needed)</td><td data-l="Brings">Tests Spot the trick with teenagers, checks the wording in each language, and keeps the help lines right in every country Veto covers.</td></tr>' +
        '</tbody></table></div>' +
        '<h3 style="margin-top:28px">How we built this</h3>' +
        '<p>The team designed Veto, the audit and its rubric. AI coding assistants wrote much of the code under our review, and scored the audit’s first pass; we reviewed the findings, and a full second check by a person is still to do. Every number here comes from code or data in this repository.</p>' +
      '</section>' +

      '<section class="sec" aria-labelledby="hw-eth-h">' +
        '<h2 id="hw-eth-h">Ethics and limits</h2>' +
        '<div class="cols2 hw-ethics">' +
          '<div><h3>What Veto promises</h3><ul>' +
            '<li>It judges pages, never people: no profile, no account, no history.</li>' +
            '<li>A pause always ends, and after it you can continue anyway. Veto never blocks a person. It asks again if the price, your choices or the address change while you wait, and if it cannot repeat your action exactly it sends nothing and you press the button yourself.</li>' +
            '<li>An agent is stopped only when a click breaks the goal its owner set, and it is told why. Under a money rule (a spending limit, “do not buy”, “no subscription”, “no extras”) it goes ahead on its own only with actions Veto can tell are not purchases; for anything else it is asked to confirm. The owner can override.</li>' +
          '</ul></div>' +
          '<div><h3>What Veto cannot do</h3><ul>' +
            '<li>Rules miss tricks nobody has written a rule for yet, and the tiny model can be wrong.</li>' +
            '<li>False alarms happen. Measured live counts them on three honest sites.</li>' +
            '<li>Terms hidden behind a login stay hidden.</li>' +
            '<li>The pause is a strong prompt, not a lock. A browser extension cannot stop everything a page does on its own, and a page that keeps removing Veto’s note can leave you without one (the toolbar popup says so).</li>' +
            '<li>It is not legal advice. A scam warning is a hint, not proof; report doubtful messages to your national scam-report service (Veto names it for your country).</li>' +
          '</ul></div>' +
        '</div>' +
        '<h3 style="margin-top:28px">Environment</h3>' +
        '<p>The rules run on the device in milliseconds per page (the benchmark above measures it on yours). There is no cloud inference for any check: no server reads your page or message. ' +
          (tinyKB ? 'The tiny model is ' + esc(tinyKB) + ' of weights. ' : '') +
          'The optional explainer model on its own page is a 483 MB download, made once and only after you tap; it runs on the device too, and it only rewords what the rules already decided.</p>' +
      '</section>' +
      '</div>';

    /* --- diagram --- */
    var fig = el.querySelector('#hw-fig');
    var lastW = 0, raf = 0;
    function scale() { return settings.bigText ? 1.15 : 1; }
    function redraw(force) {
      if (disposed || !fig) return;
      var w = Math.floor(fig.clientWidth);
      if (!force && w === lastW) return;
      lastW = w;
      try { drawArch(fig, scale()); } catch (e) {
        if (root.console) console.error('[how] diagram failed', e);
        fig.innerHTML = '<p class="hw-missing">The diagram could not be drawn here. The text version below has the same content.</p>';
        fig.style.height = 'auto';
      }
    }
    function schedule() {
      if (raf) return;
      raf = root.requestAnimationFrame(function () { raf = 0; redraw(false); });
    }
    redraw(true);
    if (typeof root.ResizeObserver === 'function') { ro = new root.ResizeObserver(schedule); ro.observe(fig); }
    else root.addEventListener('resize', schedule);

    /* --- privacy: requests, storage, CSP violations --- */
    var remoteEl = el.querySelector('#hw-remote'), remoteNote = el.querySelector('#hw-remote-note');
    var localSum = el.querySelector('#hw-local-sum'), localList = el.querySelector('#hw-local-list');
    var violEl = el.querySelector('#hw-csp-viol');
    function updateRequests() {
      if (disposed) return;
      var r = resources();
      if (!r) {
        remoteEl.textContent = 'n/a';
        remoteNote.textContent = 'This browser does not expose Resource Timing, so it cannot be counted here.';
        return;
      }
      remoteEl.textContent = String(r.remote.length);
      remoteEl.className = 'figure-num' + (r.remote.length ? ' bad' : '');
      remoteNote.innerHTML = r.remote.length
        ? 'Requests that went to another host since this page opened:<br>' + r.remote.slice(0, 5).map(function (x) { return '<code>' + esc(x.name.slice(0, 80)) + '</code>'; }).join('<br>')
        : 'since this page opened. Counted live from the browser’s own Resource Timing list' + (root.location.host ? ': anything not from <code>' + esc(root.location.host) + '</code> would show here.' : '.');
      localSum.textContent = 'Files loaded from this showcase: ' + r.local.length;
      localList.innerHTML = r.local.map(function (x) { return '<li>' + esc(shortPath(x.name)) + '</li>'; }).join('') || '<li>None reported (common when opened from disk).</li>';
    }
    function updateViolations() {
      if (disposed || !violEl) return;
      violEl.textContent = CSPLOG.count
        ? 'Blocked by the policy since this page started: ' + CSPLOG.count + ' (last: ' + (CSPLOG.last[0] ? CSPLOG.last[0].directive + ' ' + CSPLOG.last[0].uri : '') + ').'
        : 'Blocked attempts seen by this page so far: 0.';
    }
    CSPLOG.subs = (CSPLOG.subs || []).concat([updateViolations]);
    updateRequests(); updateViolations();
    try {
      if (typeof root.PerformanceObserver === 'function') {
        po = new root.PerformanceObserver(function () { updateRequests(); });
        po.observe({ type: 'resource', buffered: false });
      }
    } catch (e) { po = null; }
    var iv = root.setInterval(updateRequests, 3000);

    var storeEl = el.querySelector('#hw-store');
    function updateStore() {
      if (disposed) return;
      var s = storageList();
      var rows = [];
      if (s.ls === null) rows.push(['localStorage', 'blocked in this context (nothing can be stored)']);
      else if (!s.ls.length) rows.push(['localStorage', 'empty']);
      else s.ls.forEach(function (kv) { rows.push([kv.k, kv.v.length > 120 ? kv.v.slice(0, 117) + '…' : kv.v]); });
      rows.push(['sessionStorage', s.ss === null ? 'blocked' : s.ss + ' item' + (s.ss === 1 ? '' : 's')]);
      rows.push(['Cookies', s.cookies === null ? 'blocked' : String(s.cookies)]);
      rows.push(['Offline copy', cacheLine]);
      storeEl.innerHTML = rows.map(function (r) { return '<dt>' + esc(r[0]) + '</dt><dd><code>' + esc(r[1]) + '</code></dd>'; }).join('');
    }
    // Cache Storage holds the offline copy of Veto's own files (service worker) and, once used, the screenshot
    // reader's language files. Listed by name so you can see there is nothing else.
    var cacheLine = 'checking…';
    function updateCaches() {
      try {
        if (!root.caches || typeof root.caches.keys !== 'function') { cacheLine = 'not available here'; updateStore(); return; }
        root.caches.keys().then(function (keys) {
          if (disposed) return;
          cacheLine = keys.length ? keys.length + ' cache' + (keys.length === 1 ? '' : 's') + ': ' + keys.join(', ') : 'none';
          updateStore();
        }, function () { cacheLine = 'blocked'; if (!disposed) updateStore(); });
      } catch (e) { cacheLine = 'blocked'; updateStore(); }
    }
    updateStore();
    updateCaches();
    var unsub = app.onSettings(function (s, changed) {
      updateStore();
      if (changed && changed.indexOf('bigText') >= 0) redraw(true);
    });
    var forget = el.querySelector('#hw-forget'), forgetMsg = el.querySelector('#hw-forget-msg');
    forget.addEventListener('click', function () {
      try { app.set({ lang: 'en', bigText: false, calm: false, minor: false, theme: 'auto', country: 'auto' }); } catch (e) {}
      var ok = true;
      try {
        var ls = root.localStorage, del = [];
        for (var i = 0; i < ls.length; i++) { var k = ls.key(i); if (/^veto[.-]/.test(k)) del.push(k); }
        del.forEach(function (k) { ls.removeItem(k); });
      } catch (e) { ok = false; }
      updateStore();
      forgetMsg.textContent = ok ? 'Settings reset and every Veto setting removed from this device. They come back only if you change a setting again. The offline copy holds only Veto’s own files; your browser’s site settings can remove it.' : 'This context blocks storage, so nothing was stored in the first place.';
    });

    /* --- sizes --- */
    var sizesEl = el.querySelector('#hw-sizes');
    function renderSizes() {
      if (disposed) return;
      var parts = [];
      var info = V.tiny && V.tiny.info;
      var g = scriptSizes();
      if (g) {
        var appJS = g.core - 0 + g.scenes + g.app + g.data + g.other;
        var engine = g.core;
        var rows = [
          ['Engine and sensor (core/)', g.core],
          ['Model weights', g.model],
          ['Fictional sites (scenes/)', g.scenes],
          ['Showcase views (app/)', g.app],
          ['Audit totals (data/)', g.data]
        ].filter(function (r) { return r[1] > 0; });
        var max = Math.max.apply(null, rows.map(function (r) { return r[1]; }).concat([1]));
        parts.push('<p>Read from this browser’s Resource Timing: the uncompressed size of each script it loaded.</p>');
        parts.push('<div class="scroll"><table class="hw-sizes"><caption class="sr">Script sizes loaded by this page</caption><tbody>' + rows.map(function (r) {
          return '<tr><td>' + esc(r[0]) + '</td><td class="bar-cell"><div class="bar" aria-hidden="true"><i style="width:' + Math.max(1, Math.round(r[1] / max * 100)) + '%"></i></div></td><td class="num">' + kb(r[1]) + '</td></tr>';
        }).join('') +
        '<tr><td><b>All JavaScript except model weights</b></td><td></td><td class="num"><b>' + kb(appJS) + '</b></td></tr>' +
        '</tbody></table></div><p class="src" style="margin-top:8px">Unminified, no framework. An extension or an agent needs only the engine and sensor (' + kb(engine) + '), plus the weights for the tiny model.</p>');
      } else {
        parts.push('<p class="small">This browser does not report file sizes in this context (common when the page is opened from disk), so script sizes are skipped here.</p>');
      }
      if (info && (info.params || info.bytes)) {
        parts.push('<p>Tiny model: ' + (info.params ? '<b>' + num(info.params) + '</b> parameters' : '') + (info.bytes ? (info.params ? ', ' : '') + '<b>' + kb(info.bytes) + '</b> of weights' : '') +
          (info.trainedOn ? ', trained on ' + esc(typeof info.trainedOn === 'number' ? num(info.trainedOn) + ' labelled sentences' : info.trainedOn) : '') +
          (typeof info.heldOutAccuracy === 'number' ? '. Held-out accuracy: <b>' + num(info.heldOutAccuracy * (info.heldOutAccuracy <= 1 ? 100 : 1), 1) + '%</b>' +
            (info.nTest ? ' on ' + num(info.nTest) + ' held-out phrases of our own (an internal test: the phrase set was revised after reading errors)' : '') + ' (from the model file; Measured live shows more). Those phrases are our own; on 88 lines from real pages it scored lower: macro-F1 62.6%, with 20 of 71 plain lines wrongly flagged (a small test set, see model/README.md).' : '.') + '</p>');
      } else {
        parts.push('<p class="hw-missing">The tiny model is not loaded on this page, so the engine runs on rules only.</p>');
      }
      sizesEl.innerHTML = parts.join('');
    }
    renderSizes();
    // Resource sizes can arrive a moment after load.
    timers.push(root.setTimeout(renderSizes, 1200));

    /* --- benchmark --- */
    var benchBtn = el.querySelector('#hw-bench'), benchStatus = el.querySelector('#hw-bench-status'), benchOut = el.querySelector('#hw-bench-out');
    function timerStep() {
      var best = Infinity;
      for (var k = 0; k < 5; k++) {
        var a = now(), b = a, guard = 0;
        while (b === a && guard++ < 1e6) b = now();
        if (b > a) best = Math.min(best, b - a);
      }
      return best === Infinity ? null : best;
    }
    function runBench() {
      if (!canBench || benchBtn.getAttribute('aria-disabled') === 'true') return;
      var N = 200, WARM = 10, SNAP_N = 30;
      var list = scenes.slice(), idx = 0, rows = [], all = [], wallTiny = 0, runs = 0;
      benchBtn.setAttribute('aria-disabled', 'true');
      benchOut.innerHTML = '';
      var step = timerStep();
      function next() {
        if (disposed) return;
        if (idx >= list.length) return finish();
        var s = list[idx++];
        benchStatus.textContent = 'Running ' + idx + ' of ' + list.length + ': ' + (s.name || s.id) + '…';
        var r = { s: s };
        try {
          var html = s.html({ lang: s.lang || 'en' });
          var meta = { trusted: true, url: 'https://' + (s.domain || s.id + '.example') + '/', title: s.name || s.id };
          var snap, snapT = [];
          for (var k = 0; k < SNAP_N; k++) { var a0 = now(); snap = V.htmlToSnapshot(html, meta); snapT.push(now() - a0); }
          var rep;
          for (k = 0; k < WARM; k++) rep = V.analyze(snap, { useTiny: true });
          var t = [], w0 = now();
          for (k = 0; k < N; k++) { var a1 = now(); rep = V.analyze(snap, { useTiny: true }); t.push(now() - a1); }
          var wall = now() - w0;
          var tr = [], w1 = now();
          for (k = 0; k < N; k++) { var a2 = now(); V.analyze(snap, { useTiny: false }); tr.push(now() - a2); }
          var wallRules = now() - w1;
          wallTiny += wall; runs += N; all = all.concat(t);
          r.els = (snap.elements || []).length;
          r.med = median(t); r.p95 = pct(t, 95); r.mean = wall / N; r.rules = wallRules / N; r.snap = median(snapT);
          r.found = (rep && rep.findings ? rep.findings.length : 0);
        } catch (e) { r.err = e && e.message ? e.message : String(e); }
        rows.push(r);
        timers.push(root.setTimeout(next, 0));
      }
      function finish() {
        benchBtn.removeAttribute('aria-disabled');
        benchBtn.textContent = 'Run it again';
        var ok = rows.filter(function (r) { return !r.err; });
        if (!ok.length) { benchStatus.textContent = 'The engine threw an error on every scene, so there is nothing to report.'; return; }
        var pps = wallTiny > 0 ? runs / (wallTiny / 1000) : null;
        var medAll = median(all), p95All = pct(all, 95);
        var pipe = median(ok.map(function (r) { return r.snap + r.mean; }));
        var cores = root.navigator && root.navigator.hardwareConcurrency;
        benchStatus.textContent = 'Done: ' + num(runs) + ' analyses of ' + ok.length + ' pages, measured just now' + (cores ? ' on this device (' + cores + ' logical cores).' : ' on this device.');
        benchOut.innerHTML =
          '<p class="hw-sum">One page takes <b>' + esc(ms(medAll)) + ' ms</b> to analyse (median; 95th percentile ' + esc(ms(p95All)) + ' ms). ' +
            (pps ? 'That is about <b>' + esc(num(pps)) + '</b> pages per second on one thread. ' : 'The timer did not move, so pages per second cannot be timed here. ') +
            'From raw HTML to verdict, the median page takes <b>' + esc(ms(pipe)) + ' ms</b>.</p>' +
          '<details><summary>Each fictional site</summary><div class="scroll"><table class="stack"><caption class="sr">Benchmark per fictional site</caption><thead><tr>' +
            '<th scope="col">Fictional site</th><th scope="col" class="num">Elements</th><th scope="col" class="num">Findings</th><th scope="col" class="num">Median ms</th><th scope="col" class="num">p95 ms</th><th scope="col" class="num">Mean ms</th><th scope="col" class="num">Rules only, mean ms</th><th scope="col" class="num">Snapshot ms</th>' +
          '</tr></thead><tbody>' +
          rows.map(function (r) {
            var name = '<b>' + esc(r.s.name || r.s.id) + '</b> <span class="small">' + esc((r.s.lang || '').toUpperCase()) + (r.s.kind === 'control' ? ', no tricks (for comparison)' : '') + '</span>';
            if (r.err) return '<tr><td data-l="Site">' + name + '</td><td colspan="7" data-l="Error">Error: ' + esc(r.err) + '</td></tr>';
            return '<tr><td data-l="Site">' + name + '</td><td class="num" data-l="Elements">' + r.els + '</td><td class="num" data-l="Findings">' + r.found + '</td>' +
              '<td class="num" data-l="Median ms">' + ms(r.med) + '</td><td class="num" data-l="p95 ms">' + ms(r.p95) + '</td><td class="num" data-l="Mean ms">' + ms(r.mean) + '</td>' +
              '<td class="num" data-l="Rules only">' + ms(r.rules) + '</td><td class="num" data-l="Snapshot ms">' + ms(r.snap) + '</td></tr>';
          }).join('') + '</tbody></table></div></details>' +
          '<p class="src" style="margin-top:10px">' + N + ' timed runs per site after ' + WARM + ' warm-up runs; the snapshot is the median of ' + SNAP_N + ' runs. ' +
            (step ? 'This browser’s timer moves in steps of about ' + ms(step) + ' ms, so medians below that step are rounded; the mean (total time divided by runs) is not affected. ' : '') +
            'Our target is under 10 ms per page.</p>';
      }
      timers.push(root.setTimeout(next, 30));
    }
    if (benchBtn) benchBtn.addEventListener('click', runBench);

    return function () {
      disposed = true;
      timers.forEach(function (t) { root.clearTimeout(t); });
      root.clearInterval(iv);
      if (raf) root.cancelAnimationFrame(raf);
      if (ro) ro.disconnect(); else root.removeEventListener('resize', schedule);
      if (po) { try { po.disconnect(); } catch (e) {} }
      CSPLOG.subs = (CSPLOG.subs || []).filter(function (f) { return f !== updateViolations; });
      if (typeof unsub === 'function') unsub();
    };
  }

  (V.views = V.views || []).push({ id: 'how', title: 'How it works', order: 12, mount: mount });
})(typeof globalThis !== 'undefined' ? globalThis : this);
