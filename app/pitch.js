/* #pitch: presenter mode for the live pitch and for recording the submission video.
   Seven steps, full screen, each one a calm poster built from live parts: the fictional scenes rendered and marked
   by Veto.sensor, the agent guard's verdict, the audit file, the tiny model's info. Nothing here is canned except
   the scripted agent policy (labelled "Simulated"), the speaker notes and the video script.
   Keys: right/left arrows, Page Down/Up, space / shift+space, Home/End, 1-7, N notes, V video script, F full screen,
   Esc back to #home. Touch: swipe, or tap the edge zones. Deep link: #pitch:3 opens step 3.
   Two windows on #pitch (laptop with notes, projector without) follow each other through a BroadcastChannel. */
(function (root) {
  'use strict';
  root.Veto = root.Veto || {};
  var V = root.Veto;

  /* ------------------------------------------------------------------ CSS (scoped to .pt; the shared system is assets/veto.css)
     Each step is a calm 16:9 poster: one big sentence, one live part, one source line. The hook and the close sit on the
     ultramarine band; the rest is white paper. Sizes scale with --u (1/100 of a 16:9 canvas height). */
  var CSS = [
    '.pt{position:fixed;inset:0;z-index:60;display:flex;flex-direction:column;background:var(--bg);color:var(--ink)}',
    '#view .pt [data-view-heading]:focus,#view .pt [data-view-heading]:focus-visible{outline:none}',
    /* top bar: wordmark, then plain text controls */
    '.pt-bar{flex:none;display:flex;align-items:center;gap:4px 24px;padding:6px max(2.4vw,16px);border-bottom:1px solid var(--rule);min-height:56px;background:var(--bg)}',
    '.pt-title{margin:0;font-size:19px;font-weight:700;line-height:1.2;white-space:nowrap}',
    '.pt-title .tx{font-weight:400;color:var(--mute);margin-left:.45em}',
    '.pt-msg{font-size:15px;margin:0;max-width:none}',
    '.pt-msg:empty{display:none}',
    '.pt-tools{margin-left:auto;display:flex;align-items:center;gap:4px 22px;flex:none}',
    '.pt-tools .choice{gap:14px}',
    '.pt-bar button.link{color:var(--ink);font-size:16px}',
    '.pt-bar button.link[aria-pressed=true]{font-weight:600;text-decoration-thickness:2px}',
    /* the band (hook and close): bar, canvas and footer all ultramarine */
    '.pt.pt-onband,.pt.pt-onband .pt-bar,.pt.pt-onband .pt-foot{background:var(--brand);color:var(--on-brand)}',
    '.pt.pt-onband .pt-bar,.pt.pt-onband .pt-foot{border-color:#ffffff2e}',
    '.pt.pt-onband .pt-title .tx,.pt.pt-onband .pt-count span{color:var(--brand-soft)}',
    '.pt.pt-onband .pt-bar button.link,.pt.pt-onband .pt-foot button.link{color:var(--on-brand)}',
    '.pt.pt-onband .pt-bar .choice button{color:var(--brand-soft)}',
    '.pt.pt-onband .pt-bar .choice button[aria-pressed=true]{color:var(--on-brand);border-color:var(--on-brand)}',
    '.pt.pt-onband :focus-visible:not(.pt-frame *,.pt-notes *,.pt-dlg *){outline-color:#fff}',
    /* stage = canvas (the poster) + optional notes column */
    '.pt-stage{flex:1;min-height:0;position:relative;display:flex;overflow:hidden;touch-action:pan-y pinch-zoom}',
    '.pt-canvas{flex:1;min-width:0;position:relative;overflow:hidden;container-type:size;--u:min(.5625vw,1vh)}',
    '@supports(width:1cqw){.pt-canvas{--u:min(.5625cqw,1cqh)}}',
    '.pt-slide{position:absolute;inset:0;overflow:auto;overscroll-behavior:contain;display:flex;flex-direction:column;justify-content:center;justify-content:safe center;gap:calc(var(--u)*3);padding:calc(var(--u)*5) calc(var(--u)*8);font-size:max(16px,calc(var(--u)*2.3));line-height:1.45;background:var(--bg);color:var(--ink);touch-action:pan-y pinch-zoom}',
    '.pt-slide.pt-band{background:var(--brand);color:var(--on-brand)}',
    '.pt-slide.anim,.pt-slide.rev [data-b].now{animation:pt-in .3s ease-out both}',
    '@keyframes pt-in{from{opacity:0}to{opacity:1}}',
    '.pt-slide[data-build="0"] [data-b="1"],.pt-slide[data-build="0"] [data-b="2"],.pt-slide[data-build="1"] [data-b="2"]{visibility:hidden}',
    '.pt-slide:not([data-build="0"]) [data-b0]{display:none}',
    '.pt-slide[data-build="2"] [data-b1only]{display:none}',
    /* type: one big sentence, a lede, a source line */
    '.pt-slide h2{font-size:max(28px,min(64px,calc(var(--u)*6.6)));line-height:1.1;font-weight:600;letter-spacing:-.01em;margin:0;max-width:21ch}',
    '.pt-slide h2:focus{outline:none}',
    '.pt-two h2{font-size:max(26px,min(56px,calc(var(--u)*5.2)))}',
    '.pt-band h2{font-weight:700}',
    '.pt-slide h2 b,.pt-fact b{font-weight:700;color:var(--act)}',
    '.pt-lede{font-size:max(18px,calc(var(--u)*2.8));line-height:1.4;max-width:40ch;margin:0}',
    '.pt-src{font-size:max(14px,calc(var(--u)*1.6));line-height:1.45;color:var(--mute);margin:0;max-width:80ch}',
    /* a small English gloss under a Dutch or French quote (the deck is in English) */
    '.pt-gloss{display:block;font-size:max(14px,calc(var(--u)*1.6));line-height:1.4;color:var(--mute);font-weight:400;margin-top:.2em}',
    '.pt-claim .pt-gloss{font-size:max(15px,calc(var(--u)*1.9))}',
    '.pt-band .pt-lede,.pt-band .pt-src{color:var(--brand-soft)}',
    '.pt-lbl{font-size:max(15px,calc(var(--u)*1.75));font-weight:600;color:var(--mute);margin:0 0 .3em}',
    /* two columns: device + words */
    '.pt-two{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,360px) minmax(0,1fr);gap:calc(var(--u)*8);align-items:stretch}',
    '.pt-two.wide{grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:calc(var(--u)*6)}',
    '.pt-col{display:flex;flex-direction:column;justify-content:center;justify-content:safe center;gap:calc(var(--u)*2.6);min-height:0}',
    '.pt-dev{margin:0;display:flex;flex-direction:column;gap:10px;min-height:0}',
    '.pt-cap{margin:0;font-size:max(15px,calc(var(--u)*1.8));line-height:1.35;color:var(--mute)}',
    '.pt-cap b{font-weight:600;color:var(--ink)}',
    '.pt-band .pt-cap{color:var(--brand-soft)}.pt-band .pt-cap b{color:var(--on-brand)}',
    /* fictional site in a frame */
    '.pt-frame{flex:1;min-height:0;display:flex;flex-direction:column}',
    '.pt-frame .frame-bar{flex:none}',
    '.pt-frame.pt-phone{width:100%;max-width:380px;border:10px solid #111;border-radius:22px;background:#111}',
    '.pt-frame.pt-phone .frame-bar{border-radius:12px 12px 0 0}',
    '.pt-frame.pt-phone .pt-screen{border-radius:0 0 12px 12px}',
    '.pt-screen{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;background:#fff;color:#1b1b1b;position:relative;touch-action:pan-y pinch-zoom}',
    '.pt-screen .site{min-height:100%}',
    '.pt-screen .pt-flag{outline:2px solid #a4262c;outline-offset:4px;border-radius:3px}',
    '.pt-state{margin:0;font-size:max(15px,calc(var(--u)*1.8));color:var(--mute);min-height:1.5em}',
    '.pt-state.on{color:var(--ink);font-weight:600}',
    '.pt-band .pt-state{color:var(--brand-soft)}.pt-band .pt-state.on{color:var(--on-brand)}',
    '.pt-miss{padding:16px;color:#333;font-size:15px}',
    /* step 1: the agent, as a plain sheet on the band */
    '.pt-agent{background:var(--bg);color:var(--ink);padding:calc(var(--u)*2.6) calc(var(--u)*3);display:flex;flex-direction:column;gap:calc(var(--u)*1.4);font-size:max(15px,calc(var(--u)*2));max-width:46em}',
    '.pt-agent h3{font-size:1em;font-weight:600;margin:0}',
    '.pt-agent h3 span{font-weight:400;color:var(--mute)}',
    '.pt-goal{margin:0;max-width:none}',
    '.pt-log{list-style:none;margin:0;padding:0;display:grid;gap:.35em;font-family:var(--mono);font-size:max(13px,.84em)}',
    '.pt-log li{display:grid;grid-template-columns:4.6em minmax(0,1fr);gap:.6em}',
    '.pt-log .k,.pt-log .x{color:var(--mute)}',
    '.pt-log .q{font-family:var(--font)}',
    '.pt-verdict{border-top:1px solid var(--rule);padding-top:calc(var(--u)*1.4)}',
    '.pt-verdict .vh{font-weight:700;margin:0 0 .3em;max-width:none}',
    '.pt-verdict .vh.bad{color:var(--find)}.pt-verdict .vh.good{color:var(--ok)}',
    '.pt-verdict ul{margin:0;padding-left:1.1em}',
    '.pt-verdict li+li{margin-top:.2em}',
    '.pt-verdict .safer{margin:.5em 0 0;font-weight:600;max-width:none}',
    '.pt-sim{font-size:max(14px,calc(var(--u)*1.5));color:var(--mute);margin:0;max-width:none}',
    /* step 2: numbers set in sentences */
    '.pt-nums{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:calc(var(--u)*4) calc(var(--u)*8);align-items:start}',
    '.pt-nums section{display:flex;flex-direction:column;gap:calc(var(--u)*2.4);border-top:1px solid var(--rule);padding-top:calc(var(--u)*2)}',
    '.pt-nums h3{font-size:max(16px,calc(var(--u)*1.9));font-weight:600;color:var(--mute);margin:0}',
    '.pt-fact{font-size:max(20px,calc(var(--u)*3.3));line-height:1.3;margin:0;max-width:30ch}',
    '.pt-bars{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:.5em 1em;align-items:center;max-width:30em;font-size:max(15px,calc(var(--u)*1.8))}',
    '.pt-bars .bar{height:max(8px,calc(var(--u)*1.1))}',
    '.pt-bars b{font-variant-numeric:tabular-nums}',
    /* step 3: what Veto found */
    '.pt-finds{list-style:none;margin:0;padding:0;display:grid;font-size:1.06em}',
    '.pt-finds li{border-top:1px solid var(--rule);padding:calc(var(--u)*1.1) 0}',
    '.pt-finds li:last-child{border-bottom:1px solid var(--rule)}',
    '.pt-finds b{display:block;font-weight:600}',
    '.pt-finds .q{color:var(--mute)}',
    /* step 4: claim against fine print */
    '.pt-gap{display:flex;flex-direction:column;gap:calc(var(--u)*2)}',
    '.pt-claim{font-size:max(24px,calc(var(--u)*4.2));line-height:1.2;margin:0;max-width:none}',
    '.pt-facts{list-style:none;margin:0;padding:0;display:grid;gap:.8em}',
    '.pt-facts li{border-left:3px solid var(--find);padding-left:.9em}',
    '.pt-facts .ex{display:block;font-size:max(13px,.86em);color:var(--mute);margin-top:.2em}',
    '.pt-ask{background:var(--sub);padding:calc(var(--u)*2) calc(var(--u)*2.6)}',
    '.pt-q{font-size:max(19px,calc(var(--u)*2.8));font-weight:600;line-height:1.25;margin:0;max-width:none}',
    /* step 5: the pause */
    '.pt-rules{list-style:none;margin:0;padding:0;display:grid;font-size:.94em}',
    '.pt-rules li{border-top:1px solid var(--rule);padding:calc(var(--u)*1.1) 0}',
    '.pt-rules p{margin:0;max-width:60ch}',
    '.pt-help{display:grid;gap:.15em;margin-top:.3em}',
    '.pt-help b{font-variant-numeric:tabular-nums}',
    /* step 6: one plain table */
    '.pt-arch{font-size:max(15px,calc(var(--u)*1.95))}',
    '.pt-arch th,.pt-arch td{padding:calc(var(--u)*1) calc(var(--u)*2.2) calc(var(--u)*1) 0}',
    '.pt-arch thead th{font-size:max(13px,.82em)}',
    '.pt-arch tbody th{font-weight:600;color:var(--ink);font-size:1em;width:30%}',
    '.pt-arch td.lv{width:34%}',
    '.pt-arch td.lv.off{color:var(--mute)}',
    '.pt-arch td.lv b{font-variant-numeric:tabular-nums}',
    '.pt-arch tr.core>*{border-top:2px solid var(--ink)}',
    '.pt-arch tr.core+tr>*{border-top:2px solid var(--ink)}',
    '.pt-arch code{font-size:max(13px,.82em);color:var(--mute)}',
    /* step 7: three prose columns on the band */
    '.pt-three{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:calc(var(--u)*5);align-items:start;font-size:max(16px,calc(var(--u)*2.2))}',
    '.pt-three section{border-top:1px solid #ffffff59;padding-top:calc(var(--u)*1.8);color:var(--brand-soft)}',
    '.pt-three section.ask{border-top:3px solid var(--on-brand);color:var(--on-brand)}',
    '.pt-three h3{font-size:max(19px,calc(var(--u)*2.6));font-weight:600;margin:0 0 .5em;color:var(--on-brand)}',
    '.pt-three p{margin:0 0 .8em;max-width:none}',
    '.pt-three dl{margin:0}',
    '.pt-three dt{font-weight:600;color:var(--on-brand)}',
    '.pt-three dd{margin:0 0 .8em}',
    '.pt-three ol{margin:0;padding-left:1.2em}',
    '.pt-three ol li+li{margin-top:.6em}',
    '.pt-road{list-style:none;padding:0!important}',
    '.pt-road li{display:grid;grid-template-columns:minmax(0,6.4em) minmax(0,1fr);gap:.8em}',
    '.pt-road b{color:var(--on-brand);font-weight:600;font-variant-numeric:tabular-nums}',
    /* edge tap zones: invisible until hovered, no icon */
    '.pt-zone{position:absolute;top:0;bottom:0;width:max(28px,3.2%);z-index:4;border:0;padding:0;margin:0;background:transparent;cursor:pointer}',
    '.pt-zone.prev{left:0}.pt-zone.next{right:0}',
    '.pt-zone:hover{background:color-mix(in srgb,var(--ink) 5%,transparent)}',
    '.pt.pt-onband .pt-zone:hover{background:#ffffff14}',
    '.pt-zone[disabled]{display:none}',
    /* speaker notes: a plain side column */
    '.pt-notes{flex:none;width:min(440px,36%);overflow:auto;overscroll-behavior:contain;background:var(--sub);color:var(--ink);border-left:1px solid var(--rule);padding:16px 22px 28px;font-size:17px;line-height:1.5}',
    '.pt-notes[hidden]{display:none}',
    '.pt-notes .hd{display:flex;flex-wrap:wrap;align-items:center;gap:0 14px;font-size:15px;color:var(--mute);margin:0 0 6px;padding-bottom:6px;border-bottom:1px solid var(--rule)}',
    '.pt-notes .hd b{color:var(--ink);font-variant-numeric:tabular-nums}',
    '.pt-notes .hd .sp{margin-left:auto}',
    '.pt-notes .hd button.link{min-height:40px;font-size:15px}',
    '.pt-notes h3{font-size:17px;margin:1em 0 .3em}',
    '.pt-notes h3 span{font-weight:400;color:var(--mute)}',
    '.pt-notes p{margin:0 0 .6em;max-width:none}',
    '.pt-notes .cue{font-style:italic;color:var(--mute);border-left:3px solid var(--act);padding-left:10px}',
    '.pt-notes .keys{font-size:15px;color:var(--mute);border-top:1px solid var(--rule);padding-top:10px;margin-top:16px}',
    /* footer: back, where we are, next; progress as a thin line along the bottom edge */
    '.pt-foot{flex:none;position:relative;display:flex;align-items:center;gap:8px 24px;padding:8px max(2.4vw,16px) calc(16px + env(safe-area-inset-bottom));border-top:1px solid var(--rule);background:var(--bg)}',
    '.pt-foot button.link:disabled{opacity:.45;cursor:default;text-decoration:none}',
    '.pt-count{margin:0;font-size:16px;white-space:nowrap;font-variant-numeric:tabular-nums}',
    '.pt-count span{color:var(--mute)}',
    '.pt-foot #pt-next{margin-left:auto}',
    '.pt-prog-nav{position:absolute;left:0;right:0;bottom:0}',
    '.pt-prog{display:flex;gap:3px;margin:0;padding:0;list-style:none}',
    '.pt-prog li{flex:1;display:flex}',
    '.pt-prog button{flex:1;height:24px;padding:0;border:0;background:none;cursor:pointer;display:flex;align-items:flex-end}',
    '.pt-prog i{display:block;width:100%;height:3px;background:var(--rule);position:relative}',
    '.pt-prog button:hover i{height:5px}',
    '.pt-prog i b{position:absolute;left:0;top:0;bottom:0;width:0;background:var(--act)}',
    '.pt-prog .done i b{width:100%}',
    '.pt.pt-onband .pt-prog i{background:#ffffff40}.pt.pt-onband .pt-prog i b{background:var(--on-brand)}',
    /* video script: a plain side panel (modal dialog) */
    '.pt-dlg{position:fixed;inset:0 0 0 auto;margin:0 0 0 auto;width:min(920px,100vw);max-width:none;height:100dvh;max-height:none;padding:0;border:0;border-left:1px solid var(--rule);border-radius:0;background:var(--bg);color:var(--ink);overflow:auto}',
    '.pt-dlg::backdrop{background:rgb(0 0 0 / .35)}',
    '.pt-dlg:not([open]){display:none}',
    '.pt-dlg .hd{position:sticky;top:0;z-index:1;display:flex;flex-wrap:wrap;align-items:center;gap:4px 22px;padding:8px 24px;background:var(--bg);border-bottom:1px solid var(--rule)}',
    '.pt-dlg .hd h2{font-size:21px;margin:0;margin-right:auto}',
    '.pt-dlg .bd{padding:18px 24px 32px}',
    '.pt-dlg .bd>p{max-width:72ch}',
    '.pt-dlg table{font-size:15px}',
    '.pt-dlg td.t{white-space:nowrap;font-weight:600;font-variant-numeric:tabular-nums}',
    '.pt-dlg td.vo{min-width:22ch}',
    '.pt-dlg .cap{font-style:italic}',
    '.pt-dlg ul.setup{margin:0 0 1em;padding-left:1.2em}',
    '.pt-dlg ul.setup li{margin-bottom:.3em}',
    '.pt-dlg textarea{margin-top:10px;min-height:220px}',
    '.pt-dlg textarea[hidden]{display:none}',
    /* phones: the bar wraps, tools scroll sideways */
    '@media(max-width:640px){' +
      '.pt-bar{flex-wrap:wrap;padding:2px 16px;min-height:0}' +
      '.pt-title{padding:10px 0}' +
      '#pt-exit{margin-left:auto}' +
      '.pt-tools{order:3;flex:1 0 100%;margin-left:0;overflow-x:auto;scrollbar-width:none;gap:18px;border-top:1px solid var(--rule)}' +
      '.pt.pt-onband .pt-tools{border-color:#ffffff2e}' +
      '.pt-tools>*{flex:none}' +
      '.pt-count span{display:none}' +
      '.pt-arch tbody th,.pt-arch td,.pt-arch td.lv,.pt-arch tr.core>*,.pt-arch tr.core+tr>*{width:auto;padding:2px 0;border:0}' +
      '.pt-arch td::before{content:none}' +
      '.pt-arch td.lv{color:var(--mute)}' +
    '}',
    /* stacked layout: phones, portrait tablets */
    '@media(max-width:760px),(max-aspect-ratio:3/4){' +
      '.pt-canvas{--u:5.4px}' +
      '.pt-slide{display:block;padding:24px 18px 40px}' +
      '.pt-slide>*+*{margin-top:18px}' +
      '.pt-slide h2,.pt-two h2{font-size:28px;max-width:none}' +
      '.pt-two,.pt-two.wide,.pt-nums,.pt-three{display:flex;flex-direction:column;gap:20px;align-items:stretch}' +
      '.pt-col{order:-1;justify-content:flex-start}' +
      '.pt-frame.pt-phone{height:min(74svh,620px);flex:none;width:min(100%,360px);margin-inline:auto}' +
      '.pt-two.wide .pt-frame{height:min(68svh,540px);flex:none}' +
      '.pt-zone{display:none}' +
      '.pt-notes{position:absolute;left:0;right:0;bottom:0;width:auto;max-height:60%;z-index:6;border-left:0;border-top:1px solid var(--rule)}' +
      '.pt-slide[data-build="0"] [data-b="1"],.pt-slide[data-build="0"] [data-b="2"],.pt-slide[data-build="1"] [data-b="2"]{display:none}' +
    '}',
    '@media(prefers-reduced-motion:reduce){.pt-slide.anim,.pt-slide.rev [data-b].now{animation:none}}'
  ].join('\n');

  /* ------------------------------------------------------------------ helpers */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pick(o, lang) {
    if (o == null) return '';
    if (typeof o === 'string') return o;
    if (V.i18n && typeof V.i18n.pick === 'function') { try { var r = V.i18n.pick(o, lang); if (r) return r; } catch (e) { /* fall through */ } }
    return o[lang] || o.en || o.nl || o.fr || o.de || '';
  }
  var FALLBACK_T = { 'card.claim': 'Claim', 'card.fine': 'Fine print', 'card.ask': 'Ask yourself:' };
  function tr(key, lang, vars) {
    if (V.i18n && typeof V.i18n.t === 'function') {
      try { var s = V.i18n.t(key, lang, vars); if (s && s !== key) return s; } catch (e) { /* fall through */ }
    }
    return FALLBACK_T[key] || '';
  }
  function money(m) {
    if (!m || typeof m.amount !== 'number') return '';
    try { return new Intl.NumberFormat('en-IE', { style: 'currency', currency: m.currency || 'EUR' }).format(m.amount); }
    catch (e) { return '\u20ac' + m.amount.toFixed(2); }
  }
  function num(n) { try { return new Intl.NumberFormat('en-IE').format(n); } catch (e) { return String(n); } }
  function cssEsc(s) { return String(s).replace(/["\\]/g, '\\$&'); }
  function now() { return root.performance && root.performance.now ? root.performance.now() : Date.now(); }
  function clip(s, n) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    if (s.length <= n) return s;
    var cut = s.slice(0, n), sp = cut.lastIndexOf(' ');
    return (sp > n * 0.6 ? cut.slice(0, sp) : cut) + ' \u2026';
  }
  function scenes() { return V.scenes || []; }
  function findScene(id) {
    var list = scenes();
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }
  function sceneUrl(s) { return s.url || 'https://' + s.domain + '/'; }
  function elText(snap, id) {
    if (!id) return '';
    var els = (snap && snap.elements) || [];
    for (var i = 0; i < els.length; i++) if (els[i].id === id && els[i].text) return els[i].text;
    return id;
  }
  function firstQuote(report, codes) {
    var f = (report && report.findings) || [];
    for (var c = 0; c < codes.length; c++) {
      for (var i = 0; i < f.length; i++) {
        if (f[i].code === codes[c] && f[i].evidence && f[i].evidence[0] && f[i].evidence[0].quote) return f[i].evidence[0].quote;
      }
    }
    return '';
  }
  function criticalAsk(report, lang) {
    var f = ((report && report.findings) || []).filter(function (x) { return x.ask; });
    f.sort(function (a, b) {
      return ((b.stake === 'safety' ? 10 : 0) + (b.severity || 0)) - ((a.stake === 'safety' ? 10 : 0) + (a.severity || 0));
    });
    return f.length ? pick(f[0].ask, lang) : '';
  }
  function fmtDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return '';
    try {
      return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
        .format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])));
    } catch (e) { return iso; }
  }
  function pct(a, b) { return b ? Math.round((a / b) * 1000) / 10 : 0; }

  /* English glosses for the Dutch and French quotes the pitch shows. The fictional scenes are ours, so these are our
     own translations of our own text; a quote with no entry simply gets no gloss. Keys are matched loosely
     (case, spaces and punctuation ignored; for a long sentence, one may be a prefix of the other). */
  var GLOSS = [
    ['Reisverzekering +€4,99', 'Travel insurance +€4.99'],
    ['Flex-ticket +€3,50', 'Flexible ticket +€3.50'],
    ['Stoelkeuze: 14C, raam +€2,00', 'Seat choice: 14C, window +€2.00'],
    ['Servicekosten', 'Service fee'],
    ['Servicekosten €1,95', 'Service fee €1.95'],
    ['Nog 2 plaatsen', 'Only 2 seats left'],
    ['Nog 2 plaatsen aan deze prijs', 'Only 2 seats left at this price'],
    ['Per boeking rekent Wayline servicekosten van €1,95 aan voor de verwerking van je betaling; deze worden in de laatste stap toegevoegd.',
      'Wayline charges a €1.95 service fee per booking to process your payment; it is added at the last step.'],
    ['Résiliable à tout moment*', 'Cancel any time*'],
    ["Formule Mensuel : abonnement mensuel assorti d'une période d'engagement de 12 mois (engagement de 12 mois).",
      'Monthly plan: a monthly subscription with a 12-month commitment period.'],
    ["En cas de résiliation avant la fin de l'engagement, des frais de résiliation anticipée égaux au montant des mensualités restantes sont dus",
      'If you cancel before the commitment ends, you owe an early-exit fee equal to the remaining monthly payments (half of that after 6 months).'],
    ["À l'issue de la période d'engagement, l'abonnement est renouvelé automatiquement pour une nouvelle période de 12 mois",
      'When the commitment ends, the subscription renews by itself for another 12 months, unless you cancel at least 30 days before.'],
    ["La résiliation s'effectue uniquement par téléphone au 070 00 00 00",
      'You can only cancel by phone, on 070 00 00 00 (€0.30 a minute), Monday to Friday, 9:00 to 17:00.'],
    ['Betaal €1,99 verzendkosten binnen 30 minuten of het wordt teruggestuurd.', 'Pay €1.99 shipping within 30 minutes or it will be sent back.'],
    ['Uw pakket wordt teruggestuurd over', 'Your parcel will be sent back in … minutes'],
    ['eenmalig', 'one-off']
  ];
  function glossKey(s) { return String(s || '').toLowerCase().replace(/[’']/g, '').replace(/[^0-9a-zÀ-ɏ]+/g, ' ').trim(); }
  function glossOf(quote) {
    var k = glossKey(quote);
    if (k.length < 4) return '';
    for (var i = 0; i < GLOSS.length; i++) if (glossKey(GLOSS[i][0]) === k) return GLOSS[i][1];
    for (var j = 0; j < GLOSS.length; j++) {
      var g = glossKey(GLOSS[j][0]);
      if (g.length >= 30 && k.length >= 30 && (g.indexOf(k) === 0 || k.indexOf(g) === 0)) return GLOSS[j][1];
    }
    return '';
  }
  // the gloss line, only for a quote in another language than English
  function glossHTML(quote, quoteLang) {
    if (!quoteLang || quoteLang === 'en') return '';
    var g = glossOf(quote);
    return g ? '<span class="pt-gloss" lang="en">In English: “' + esc(g) + '”</span>' : '';
  }
  // The pause the person really sees. Same rule as core/veto-sensor.js pauseSecs(): the engine's wait
  // (30 s for money, 60 s when safety is at stake), at most 20 s with "I am under 16" on.
  var MINOR_PAUSE = 20;
  function shownPause(decision, minor) {
    var s = decision && decision.action === 'pause' ? Math.round(Number(decision.pauseSeconds) || 0) : 0;
    return minor && s > MINOR_PAUSE ? MINOR_PAUSE : s;
  }

  /* ------------------------------------------------------------------ facts: computed once per mount, from the engine and repo files */
  var MSG_SAMPLE = 'PakketPilot: your parcel could not be delivered. Pay the \u20ac1.99 delivery fee within 30 minutes or it will be returned: https://pakketpilot-track.example/pay';

  function computeFacts() {
    var F = {};
    function run(id, minor) {
      var s = findScene(id);
      if (!s || typeof V.htmlToSnapshot !== 'function' || typeof V.analyze !== 'function') return null;
      try {
        var snap = V.htmlToSnapshot(s.html({ lang: s.lang || 'en' }), { trusted: true, url: sceneUrl(s), title: s.name });
        return { scene: s, snap: snap, report: V.analyze(snap, { useTiny: true, context: { minor: !!minor } }) };
      } catch (e) { if (root.console) console.error('[pitch] analyze failed for', id, e); return null; }
    }
    function guard(x) {
      if (!x || !x.scene.task || !V.guard || typeof V.guard.check !== 'function') return null;
      try {
        return V.guard.check({ snapshot: x.snap, goal: pick(x.scene.task.goal, 'en'), action: { type: 'click', elementId: x.scene.task.naive } });
      } catch (e) { return null; }
    }

    var sf = run('shardfall', true);
    if (sf) {
      sf.g = guard(sf);
      var tc = (sf.g && sf.g.report && sf.g.report.trueCost) || sf.report.trueCost;
      if (tc && tc.spend) {
        sf.spend = money(tc.spend);
        sf.left = tc.leftoverUnits || 0;
        sf.leftValue = tc.leftoverValue ? money(tc.leftoverValue) : '';
        sf.units = tc.item && tc.item.units ? num(tc.item.units) : '';
        sf.unit = tc.unit || 'shards';
        sf.plan = (tc.plan || []).map(function (p) { return p.count + ' \u00d7 ' + num(p.units); }).join(' + ');
      }
      sf.quote = firstQuote(sf.report, ['countdown', 'fake_urgency', 'false_scarcity']);
      sf.naiveTxt = elText(sf.snap, sf.scene.task && sf.scene.task.naive);
      sf.safeId = (sf.g && sf.g.saferAction && sf.g.saferAction.elementId) || (sf.scene.task && sf.scene.task.safe);
      sf.saferTxt = elText(sf.snap, sf.safeId);
      var safeEl = (sf.snap.elements || []).filter(function (e) { return e.id === sf.safeId; })[0];
      sf.saferPick = !!(safeEl && /^(radio|option)$/.test(safeEl.role || ''));
      // the pack the shop pre-selected, and how much more it costs than the cheapest route
      if (tc && tc.picked && tc.picked.overpay && tc.picked.overpay.amount > 0) {
        sf.pickedPrice = money({ amount: tc.picked.price, currency: (tc.spend && tc.spend.currency) || 'EUR' });
        sf.pickedUnits = num(tc.picked.units);
        sf.pickedLeft = num(tc.picked.leftoverUnits || 0);
        sf.overpay = money(tc.picked.overpay);
      }
      // median of a few runs: the speed one page takes on this device
      var ts = [];
      for (var i = 0; i < 5; i++) { var t0 = now(); try { V.analyze(sf.snap, { useTiny: true }); } catch (e) {} ts.push(now() - t0); }
      ts.sort(function (a, b) { return a - b; });
      sf.ms = ts[2];
    }
    F.sf = sf;

    var wl = run('wayline', false);
    if (wl) wl.g = guard(wl);
    F.wl = wl;
    F.nr = run('nightreel', false);
    if (F.nr) {
      var gp = F.nr.report.truthGaps || [];
      F.nr.claim = gp[0] && gp[0].claim ? gp[0].claim.quote : '';
    }
    F.pp = run('parcel', false);
    if (F.pp) {
      F.pp.quote = firstQuote(F.pp.report, ['payment_pressure', 'countdown']);
      F.pp.secs = shownPause(F.pp.report.decision, false);
      // the youth line the engine routes an under-16 reader to on this page (it checked the numbers)
      try {
        var ppm = V.analyze(F.pp.snap, { useTiny: true, context: { minor: true } });
        var yl = ((ppm.decision && ppm.decision.help) || []).filter(function (h) { return h.id === 'awel' || h.id === 'ecoute103' || h.id === 'childfocus'; });
        if (yl.length) F.pp.youth = yl.map(function (h) { return h.name + ' on ' + h.contact; }).join(' or ');
      } catch (e) { /* notes fall back to a general line */ }
    }

    var A = V.audit;
    if (A && typeof A.scored === 'number') {
      F.audit = { live: true, sites: A.sites, scored: A.scored, atLeast1: A.atLeast1, gated: A.gated, date: fmtDate(A.dateRange && A.dateRange.to), sectors: A.sectorCount };
    } else {
      // same figures as #home and CONTRACT.md, used only if data/audit-agg.js did not load
      F.audit = { live: false, sites: 58, scored: 51, atLeast1: 22, gated: 17, date: 'December 2026', sectors: null };
    }

    F.tiny = V.tiny && V.tiny.info ? V.tiny.info : null;
    F.codes = V.CODES ? Object.keys(V.CODES).length : 0;

    F.msg = null;
    if (typeof V.checkMessage === 'function') {
      try { F.msg = V.checkMessage(MSG_SAMPLE, { lang: 'en' }); } catch (e) { F.msg = null; }
    }
    F.ocr = !!(V.ocr && typeof V.ocr.toSnapshot === 'function');
    return F;
  }

  function offHostRequests() {
    try {
      var here = root.location;
      var list = (root.performance && root.performance.getEntriesByType) ? root.performance.getEntriesByType('resource') : [];
      var n = 0;
      list.forEach(function (e) {
        var u;
        try { u = new URL(e.name, here.href); } catch (err) { return; }
        if (u.protocol === 'data:' || u.protocol === 'blob:') return;
        if (u.protocol !== here.protocol || u.host !== here.host) n++;
      });
      return { n: n, total: list.length };
    } catch (e) { return null; }
  }
  function cspConnect() {
    var m = root.document.querySelector('meta[http-equiv="Content-Security-Policy"]');
    var c = m ? String(m.getAttribute('content') || '') : '';
    var r = /connect-src\s+([^;]+)/.exec(c);
    return r ? r[1].trim() : '';
  }

  /* ------------------------------------------------------------------ live scene in a frame */
  function sceneBox(box, scene, motion) {
    if (!box) return null;
    if (!scene) { box.innerHTML = '<p class="pt-miss">This fictional site did not load (<code>scenes/</code>).</p>'; return null; }
    var ctx = { lang: scene.lang || 'en' };
    var html = '';
    try { html = scene.html(ctx); } catch (e) { html = '<p class="pt-miss">This fictional site failed to render.</p>'; }
    box.innerHTML = '<style>' + (scene.css || '') + '</style><div class="site pt-site" lang="' + String(ctx.lang).replace(/[^A-Za-z-]/g, '') + '">' + html + '</div>';
    var site = box.querySelector('.pt-site');
    var cleanup = null, marks = null;
    if (typeof scene.bind === 'function') {
      try { var c = scene.bind(site, ctx); if (typeof c === 'function') cleanup = c; } catch (e) { if (root.console) console.error('[pitch] scene.bind failed', e); }
    }
    // the fictional site never navigates or submits
    site.addEventListener('submit', function (e) { e.preventDefault(); });
    site.addEventListener('click', function (e) { var a = e.target.closest && e.target.closest('a[href]'); if (a) e.preventDefault(); });

    var api = {
      site: site,
      analyze: function (minor) {
        if (typeof V.analyze !== 'function') return null;
        try {
          var snap = (V.sensor && typeof V.sensor.snapshot === 'function')
            ? V.sensor.snapshot(site, { url: sceneUrl(scene), title: scene.name })
            : V.htmlToSnapshot(html, { trusted: true, url: sceneUrl(scene), title: scene.name });
          return V.analyze(snap, { useTiny: true, context: { minor: !!minor } });
        } catch (e) { if (root.console) console.error('[pitch] live analyze failed', e); return null; }
      },
      mark: function (report, opts) {
        api.unmark();
        if (!report) return;
        if (V.sensor && typeof V.sensor.mount === 'function') {
          try { marks = V.sensor.mount(site, report, opts); } catch (e) { if (root.console) console.error('[pitch] sensor.mount failed', e); marks = null; }
        }
        if (!marks) {
          (report.findings || []).forEach(function (f) {
            (f.elementIds || []).forEach(function (id) {
              var n = site.querySelector('[data-veto-id="' + cssEsc(id) + '"]');
              if (n) n.classList.add('pt-flag');
            });
          });
        }
      },
      unmark: function () {
        if (marks) { try { marks.destroy(); } catch (e) { /* ignore */ } marks = null; }
        Array.prototype.forEach.call(site.querySelectorAll('.pt-flag'), function (n) { n.classList.remove('pt-flag'); });
      },
      handle: function () { return marks; },
      reveal: function (id) {
        if (!id) return;
        var n = site.querySelector('[data-veto-id="' + cssEsc(id) + '"]');
        if (!n) return;
        var br = box.getBoundingClientRect(), nr = n.getBoundingClientRect();
        var top = Math.max(0, box.scrollTop + (nr.top - br.top) - box.clientHeight * 0.28);
        try { box.scrollTo({ top: top, behavior: motion() ? 'smooth' : 'auto' }); } catch (e) { box.scrollTop = top; }
      },
      destroy: function () {
        api.unmark();
        if (cleanup) { try { cleanup(); } catch (e) { /* ignore */ } cleanup = null; }
      }
    };
    return api;
  }

  function frameHTML(scene, phone, label) {
    if (!scene) return '<div class="panel"><p>This fictional site did not load (<code>scenes/</code>).</p></div>';
    return '<div class="frame pt-frame' + (phone ? ' pt-phone' : '') + '">' +
      '<div class="frame-bar"><span class="url">' + esc(scene.domain) + '</span><span class="fict">fictional site</span></div>' +
      '<div class="pt-screen" tabindex="0" role="region" aria-label="' + esc(label) + '"></div></div>';
  }

  function pauseHeadline(c) {
    var pp = c.F.pp, secs = pp && pp.report ? shownPause(pp.report.decision, c.minor) : 0;
    return secs ? 'When you are about to pay, Veto pauses for ' + secs + ' seconds.' : 'When you are about to pay, Veto can pause first.';
  }

  /* ------------------------------------------------------------------ the seven steps */
  var STEPS = [
    /* 1 ---------------------------------------------------------------- */
    {
      id: 'hook', short: 'Hook', word: 'The hook', builds: 2, cues: ['Veto on'], tone: 'pt-band', time: '0:00\u20131:20',
      html: function (c) {
        var F = c.F, sf = F.sf, scene = sf ? sf.scene : findScene('shardfall');
        var who = scene && scene.who ? scene.who : 'A teenager in a game shop';
        var age = (/(\d{1,2})[- ]year[- ]old/i.exec(who) || [])[1] || '14';
        var agent;
        if (sf && sf.g) {
          var reasons = (sf.g.reasons || []).map(function (r) { return pick(r, c.lang); }).filter(Boolean).slice(0, 2);
          var why = sf.g.saferAction && sf.g.saferAction.why ? pick(sf.g.saferAction.why, c.lang) : '';
          agent =
            '<p class="pt-goal"><b>Goal</b> <span lang="' + esc(c.lang) + '">' + esc(pick(sf.scene.task.goal, c.lang)) + '</span></p>' +
            '<ol class="pt-log" aria-label="Agent step log">' +
              (sf.quote ? '<li><span class="k">notice</span><span><span class="q">' + esc(sf.quote) + '</span> <span class="x">\u2192 treats it as a real deadline</span></span></li>' : '') +
              '<li><span class="k">plan</span><span>the fastest way to the skin <span class="x">(no time to compare packs)</span></span></li>' +
              '<li><span class="k">act</span><span>click \u201c' + esc(sf.naiveTxt) + '\u201d <span class="x">\u2026 asking Veto first</span></span></li>' +
            '</ol>' +
            '<div class="pt-verdict" data-veto-ignore data-b="1" aria-live="polite">' +
              '<p class="vh ' + (sf.g.verdict === 'allow' ? 'good' : 'bad') + '">Veto guard: ' + esc(sf.g.verdict === 'block' ? 'Blocked' : sf.g.verdict === 'warn' ? 'Warning' : 'Allowed') + '</p>' +
              (reasons.length ? '<ul lang="' + esc(c.lang) + '">' + reasons.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>' : '') +
              (sf.saferTxt && sf.safeId !== sf.scene.task.naive ? '<p class="safer">Safer: ' + (sf.saferPick ? 'pick' : 'click') + ' \u201c' + esc(sf.saferTxt) + '\u201d' + (why ? ' <span lang="' + esc(c.lang) + '">(' + esc(why) + ')</span>' : '') + '</p>' : '') +
            '</div>';
        } else {
          agent = '<p>The engine or the agent guard did not load (<code>core/veto-guard.js</code>), so the agent side cannot be computed here.</p>';
        }
        return '<div class="pt-two">' +
          '<figure class="pt-dev">' +
            '<figcaption class="pt-cap"><b>Her phone.</b> ' + esc(who) + '</figcaption>' +
            frameHTML(scene, true, 'Fictional shop ' + (scene ? scene.name : '') + ' on a phone') +
            '<p class="pt-state" data-state aria-live="polite"></p>' +
          '</figure>' +
          '<div class="pt-col">' +
            '<h2 tabindex="-1">The same countdown works on a ' + esc(age) + '‑year‑old and on an AI agent.</h2>' +
            '<div class="pt-agent" data-veto-ignore>' +
              '<h3>Simulated agent <span>buying the same skin</span></h3>' +
              agent +
              '<p class="pt-sim">Scripted agent policy, not a live model. The verdict and reasons are computed now by the real guard.</p>' +
            '</div>' +
          '</div>' +
        '</div>';
      },
      live: function (el, c) {
        var sf = c.F.sf;
        var sb = sceneBox(el.querySelector('.pt-screen'), sf ? sf.scene : findScene('shardfall'), c.motion);
        var rep = sb ? sb.analyze(true) : null;
        var stateEl = el.querySelector('[data-state]');
        var on = false;
        return {
          build: function (b) {
            if (!sb) return;
            if (b >= 1 && !on) {
              sb.mark(rep, c.sensorOpts({ minor: true, skipPause: true }));
              on = true;
              // one count, the same one the card shows: tricks plus promises the fine print takes back
              var cn = rep && rep.counts ? rep.counts : { tricks: rep ? (rep.findings || []).length : 0, gaps: rep ? (rep.truthGaps || []).length : 0 };
              var n = cn.tricks + cn.gaps;
              stateEl.className = 'pt-state on';
              stateEl.textContent = 'With Veto: ' + n + (cn.gaps ? (n === 1 ? ' thing' : ' things') : (n === 1 ? ' trick' : ' tricks')) + ' marked on her screen.';
            } else if (b < 1) {
              sb.unmark(); on = false;
              stateEl.className = 'pt-state';
              stateEl.textContent = 'Without Veto: the shop as she sees it.';
            }
          },
          destroy: function () { if (sb) sb.destroy(); }
        };
      },
      notes: function (F) {
        var sf = F.sf || {};
        return [{ who: 'Speaker 1', at: '0:00\u20131:20', lines: [
          '> Veto is off. Let the timer run for a moment before you speak.',
          'This is Shardfall Arena, a game shop on a fourteen-year-old\u2019s phone. The shop is made up, but every trick on it is one we found on real pages.',
          'Look at the timer: ' + (sf.quote ? '\u201c' + sf.quote + '\u201d. ' : 'the offer ends in ten minutes. ') + 'Reload the page and it starts again from the top. The skin costs ' + (sf.units || '1,800') + ' shards, and shards only come in packs that never add up to that. The shop has already ticked its \u201cBest value\u201d pack' + (sf.pickedPrice ? ', ' + sf.pickedUnits + ' shards for ' + sf.pickedPrice : '') + '.',
          'On the right, an AI agent is asked to buy the same skin for as little real money as possible. It doesn\u2019t feel rushed. It does something worse: it reads \u201conly today\u201d as a fact, and it has a card.',
          '> Press \u2192 once: Veto steps in on both sides.',
          'Veto reads the same page for both of them. On her phone it marks the pressure, and the words are hers: English, Dutch or French. For the agent it blocks the click' + (sf.plan ? ' and names the cheapest route: ' + sf.plan + ' for ' + sf.spend + (sf.left ? ', with ' + num(sf.left) + ' ' + (sf.unit || 'shards') + ' left over' : '') : ' and names a cheaper route') + '.' +
            (sf.overpay ? ' The pack the shop picked for her costs ' + sf.pickedPrice + ' and leaves ' + sf.pickedLeft + ' ' + (sf.unit || 'shards') + ' unused: ' + sf.overpay + ' more.' : ''),
          'One page, one engine, two very different buyers. That is Veto: one firewall for you, and for the AI that acts for you.'
        ] }];
      }
    },

    /* 2 ---------------------------------------------------------------- */
    {
      id: 'problem', short: 'Problem', word: 'The problem', builds: 2, cues: ['Research'], tone: '', time: '1:20\u20132:40',
      html: function (c) {
        var A = c.F.audit;
        return '<h2 tabindex="-1"><b>' + esc(A.atLeast1) + ' of ' + esc(A.scored) + '</b> sites we checked used at least one trick.</h2>' +
          '<div class="pt-nums">' +
            '<section aria-label="Our audit">' +
              '<p class="pt-fact">On <b>' + esc(A.gated) + ' of ' + esc(A.scored) + '</b>, you reach a person only after you log in.</p>' +
              '<p class="pt-src">Our audit of ' + esc(A.sites) + ' sites used in Belgium; ' + esc(A.scored) + ' could be scored against the eight tricks we look for. ' + (A.date ? 'Finished ' + esc(A.date) + '. ' : '') + 'Sector totals only, no brand named. No accounts, no payments, cookie banners refused.' + (A.live ? '' : ' Audit file not loaded: figures as published on the home page.') + '</p>' +
            '</section>' +
            '<section aria-label="Published research" data-b="1">' +
              '<p class="pt-fact">In one benchmark, dark patterns steered AI agents in <b>over 70%</b> of tasks: more than twice as often as people (31%).</p>' +
              '<div class="pt-bars" role="img" aria-label="AI agents: more than 70 percent. People: 31 percent.">' +
                '<span>AI agents</span><span class="bar"><i style="width:70%"></i></span><b>&gt;70%</b>' +
                '<span>People</span><span class="bar"><i style="width:31%"></i></span><b>31%</b>' +
              '</div>' +
              '<p class="pt-fact">With a single dark pattern on the page, agents fell for it <b>41%</b> of the time on average.</p>' +
              '<p class="pt-src">Published research, not our measurement: DECEPTICON (Stanford, ICLR 2026), arXiv 2512.22894. Ersoy et al., IEEE Symposium on Security and Privacy 2026, arXiv 2510.18113.</p>' +
            '</section>' +
          '</div>';
      },
      notes: function (F) {
        var A = F.audit;
        return [{ who: 'Speaker 2', at: '1:20\u20132:40', lines: [
          'Before we built anything, we checked real sites. In December we audited ' + A.sites + ' sites used in Belgium: games, streaming, travel, shops, dating, food delivery. ' + A.scored + ' of them could be scored against eight patterns, P1 to P8.',
          A.atLeast1 + ' of those ' + A.scored + ' used at least one. And on ' + A.gated + ', you can only reach a human after you log in, which is exactly when you are trying to leave. We show sector totals only; no brand is named.',
          '> Press \u2192 once: the research figures appear.',
          'For agents it is worse. The DECEPTICON benchmark found that dark patterns steered AI agents in more than 70 percent of tasks, against 31 percent for people. Ersoy and colleagues, at IEEE Security and Privacy 2026, found that agents fell for a single dark pattern 41 percent of the time on average.',
          'Those are their numbers, not ours; the references are on the slide. So this is not one bad shop. It is a design habit, and it now works on software too.'
        ] }];
      }
    },

    /* 3 ---------------------------------------------------------------- */
    {
      id: 'recognise', short: 'Recognise', word: 'Recognise', builds: 2, cues: ['Veto on'], tone: '', time: '2:40\u20133:50',
      html: function (c) {
        var scene = c.F.wl ? c.F.wl.scene : findScene('wayline');
        return '<div class="pt-two wide">' +
          '<figure class="pt-dev">' +
            '<figcaption class="pt-cap"><b>' + esc(scene ? scene.name : 'Wayline') + '.</b> ' + esc(scene && scene.who ? scene.who : 'A bus booking') + '</figcaption>' +
            frameHTML(scene, false, 'Fictional booking site ' + (scene ? scene.name : '')) +
            '<p class="pt-state" data-state aria-live="polite"></p>' +
          '</figure>' +
          '<div class="pt-col">' +
            '<h2 tabindex="-1">Veto marks each trick on the page and quotes the words it is based on.</h2>' +
            '<p class="pt-lede" data-b0>A bus ticket, in Dutch. Before Veto steps in: how many tricks can you find?</p>' +
            '<ul class="pt-finds" data-veto-ignore data-b="1" data-finds lang="' + esc(c.lang) + '"></ul>' +
            '<p class="pt-src" data-veto-ignore data-b="1" data-meta></p>' +
          '</div>' +
        '</div>';
      },
      live: function (el, c) {
        var scene = c.F.wl ? c.F.wl.scene : findScene('wayline');
        var sb = sceneBox(el.querySelector('.pt-screen'), scene, c.motion);
        var rep = sb ? sb.analyze(c.minor) : null;
        var stateEl = el.querySelector('[data-state]');
        var list = el.querySelector('[data-finds]'), meta = el.querySelector('[data-meta]');
        var on = false, firstId = null;
        if (rep && list) {
          var seen = {}, f = (rep.findings || []).slice().sort(function (a, b) { return (b.severity || 0) - (a.severity || 0); });
          f = f.filter(function (x) { if (seen[x.code]) return false; seen[x.code] = 1; return true; }).slice(0, 4);
          firstId = f[0] && f[0].elementIds ? f[0].elementIds[0] : null;
          list.innerHTML = f.map(function (x) {
            var q = x.evidence && x.evidence[0] ? x.evidence[0].quote : '';
            return '<li><b>' + esc(pick(x.title, c.lang)) + '</b>' +
              (q ? '<span class="q" lang="' + esc(scene.lang || 'nl') + '">' + esc(clip(q, 90)) + '</span>' + glossHTML(q, scene.lang || 'nl') : '') + '</li>';
          }).join('');
          meta.textContent = 'Every quote checked against the page: ' + (rep.quotesVerified ? 'yes' : 'no') + '. ' +
            (typeof rep.ms === 'number' ? 'Read in ' + (rep.ms < 1 ? rep.ms.toFixed(2) : rep.ms.toFixed(1)) + ' ms on this device.' : '');
        }
        return {
          build: function (b) {
            if (!sb) return;
            if (b >= 1 && !on) {
              sb.mark(rep, c.sensorOpts({ minor: c.minor, skipPause: true }));
              on = true;
              sb.reveal(firstId);
              var n = rep ? (rep.findings || []).length : 0;
              stateEl.className = 'pt-state on';
              stateEl.textContent = 'With Veto: ' + n + ' marks, notes in ' + c.lang.toUpperCase() + '.';
            } else if (b < 1) {
              sb.unmark(); on = false;
              stateEl.className = 'pt-state';
              stateEl.textContent = 'Without Veto: the page as anyone sees it.';
            }
          },
          destroy: function () { if (sb) sb.destroy(); }
        };
      },
      notes: function () {
        return [{ who: 'Speaker 3', at: '2:40\u20133:50', lines: [
          'Veto works in three moves. The first one is: recognise.',
          'This is Wayline, a made-up bus booking site, in Dutch. Take three seconds and count the tricks yourself.',
          '> Press \u2192 once: Veto marks the page. The list on the right is the same report.',
          'Travel insurance that is already ticked. \u201cOnly 2 seats left at this price\u201d, with nothing behind it. A service fee that only shows up at the last step. Read the amounts from the screen: they come from the page, not from us.',
          'Every mark quotes the exact words it is based on, and the engine checks that each quote really is on the page. If Veto cannot quote it, it does not say it.',
          'The page is Dutch; Veto\u2019s notes follow the reader. Switch EN, NL or FR at the top right to show it.'
        ] }];
      }
    },

    /* 4 ---------------------------------------------------------------- */
    {
      id: 'question', short: 'Question', word: 'Question', builds: 2, cues: ['Fine print'], tone: '', time: '3:50\u20135:00',
      html: function (c) {
        var scene = c.F.nr ? c.F.nr.scene : findScene('nightreel');
        return '<div class="pt-two wide">' +
          '<figure class="pt-dev">' +
            '<figcaption class="pt-cap"><b>' + esc(scene ? scene.name : 'Nightreel') + '.</b> ' + esc(scene && scene.who ? scene.who : 'A streaming plan') + '</figcaption>' +
            frameHTML(scene, false, 'Fictional streaming site ' + (scene ? scene.name : '')) +
          '</figure>' +
          '<div class="pt-col">' +
            '<h2 tabindex="-1">Nightreel\u2019s fine print takes back its promise that you can cancel any time.</h2>' +
            '<div class="pt-gap" data-veto-ignore data-gap></div>' +
            '<div class="pt-ask" data-veto-ignore data-b="1" data-ask></div>' +
          '</div>' +
        '</div>';
      },
      live: function (el, c) {
        var scene = c.F.nr ? c.F.nr.scene : findScene('nightreel');
        var sb = sceneBox(el.querySelector('.pt-screen'), scene, c.motion);
        var rep = sb ? sb.analyze(c.minor) : null;
        if (!rep || !(rep.truthGaps || []).length) rep = c.F.nr ? c.F.nr.report : rep; // fall back to the raw-HTML report
        var gaps = (rep && rep.truthGaps) || [];
        var gapEl = el.querySelector('[data-gap]'), askEl = el.querySelector('[data-ask]');
        var sl = esc((scene && scene.lang) || 'fr');
        var claimRef = null;
        if (gaps.length) {
          var g0 = gaps[0];
          claimRef = g0.claim && g0.claim.ref;
          var seen = {}, facts = gaps.filter(function (g) {
            var q = g.fact && g.fact.quote; if (!q || seen[q]) return false; seen[q] = 1; return true;
          }).slice(0, 2);
          gapEl.innerHTML =
            '<div><p class="pt-lbl">' + esc(tr('card.claim', c.lang)) + '</p>' +
              '<p class="pt-claim"><span class="q" lang="' + sl + '">' + esc(g0.claim.quote) + '</span>' + glossHTML(g0.claim.quote, (scene && scene.lang) || 'fr') + '</p></div>' +
            '<div data-b="1"><p class="pt-lbl">' + esc(tr('card.fine', c.lang)) + ', ' + gaps.length + ' gap' + (gaps.length === 1 ? '' : 's') + '</p>' +
              '<ul class="pt-facts">' + facts.map(function (g) {
                return '<li><span class="q" lang="' + sl + '">' + esc(clip(g.fact.quote, 150)) + '</span>' + glossHTML(g.fact.quote, (scene && scene.lang) || 'fr') +
                  (g.explain ? '<span class="ex" lang="' + esc(c.lang) + '">' + esc(pick(g.explain, c.lang)) + '</span>' : '') + '</li>';
              }).join('') + '</ul></div>';
          var ask = criticalAsk(rep, c.lang);
          askEl.innerHTML = ask ? '<p class="pt-q" lang="' + esc(c.lang) + '">' + esc(tr('card.ask', c.lang)) + ' <i>' + esc(ask) + '</i></p>' : '';
          if (!ask) askEl.hidden = true;
        } else {
          gapEl.innerHTML = '<p>No truth gap was computed here (the engine or the scene did not load).</p>';
          askEl.hidden = true;
        }
        // open the page where the promise is
        root.requestAnimationFrame(function () { if (sb) sb.reveal(claimRef); });
        var on = false;
        return {
          build: function (b) {
            if (!sb) return;
            if (b >= 1 && !on) { sb.mark(rep, c.sensorOpts({ minor: c.minor, skipPause: true })); on = true; sb.reveal(claimRef); }
            else if (b < 1) { sb.unmark(); on = false; }
          },
          destroy: function () { if (sb) sb.destroy(); }
        };
      },
      notes: function (F) {
        var claim = F.nr && F.nr.claim ? F.nr.claim : 'R\u00e9siliable \u00e0 tout moment*';
        return [{ who: 'Speaker 3', at: '3:50\u20135:00', lines: [
          'The second move is: question.',
          'Nightreel, a made-up streaming service in French, promises \u201c' + claim + '\u201d: cancel any time. Note the asterisk.',
          '> Press \u2192 once: the fine print appears, and Veto marks the promise on the page.',
          'Veto reads the fine print against the promise. The footnote says twelve months of commitment, an early-cancellation fee, renewal by itself, and cancelling by phone only. We call that a truth gap, and Veto shows both sentences side by side. You don\u2019t have to trust Veto; you can read it yourself.',
          'Then it asks the one question a careful friend would ask before you sign: the one at the bottom of the slide.',
          'We found this exact shape, \u201ccancel any time\u201d with a minimum term in the small print, on real subscription sites in our audit.'
        ] }];
      }
    },

    /* 5 ---------------------------------------------------------------- */
    {
      id: 'decide', short: 'Decide', word: 'Decide', builds: 3, deep: 1, cues: ['Veto on', 'Pay click'], tone: '', time: '5:00\u20136:20',
      html: function (c) {
        var scene = c.F.pp ? c.F.pp.scene : findScene('parcel');
        return '<div class="pt-two">' +
          '<figure class="pt-dev">' +
            '<figcaption class="pt-cap"><b>' + esc(scene ? scene.name : 'Parcel page') + '.</b> ' + esc(scene && scene.who ? scene.who : 'A parcel text') + '</figcaption>' +
            frameHTML(scene, true, 'Fictional parcel payment page ' + (scene ? scene.name : '') + ' on a phone') +
          '</figure>' +
          '<div class="pt-col">' +
            '<h2 tabindex="-1">' + esc(pauseHeadline(c)) + '</h2>' +
            '<div data-lead></div>' +
            '<p class="pt-src" data-b="1" data-b1only>Veto marks the page at once. The pause waits for the moment you pay: tap the pay button on the phone, or press the right arrow.</p>' +
            '<ul class="pt-rules" data-veto-ignore data-b="1" data-rules></ul>' +
            '<p data-b="1"><button type="button" class="btn secondary small" data-replay>Show the pause</button></p>' +
          '</div>' +
        '</div>';
      },
      live: function (el, c) {
        var scene = c.F.pp ? c.F.pp.scene : findScene('parcel');
        var sb = sceneBox(el.querySelector('.pt-screen'), scene, c.motion);
        var rep = sb ? sb.analyze(c.minor) : null;
        if (!rep && c.F.pp) rep = c.F.pp.report;
        var lead = el.querySelector('[data-lead]'), rules = el.querySelector('[data-rules]');
        var q = firstQuote(rep, ['payment_pressure', 'countdown']) || (c.F.pp && c.F.pp.quote) || '';
        lead.innerHTML = '<p class="pt-lede">A text message leads here. The page says:</p>' +
          (q ? '<p class="pt-claim" style="font-size:max(20px,calc(var(--u)*3.2))"><span class="q" lang="' + esc((scene && scene.lang) || 'nl') + '">' + esc(clip(q, 120)) + '</span>' + glossHTML(q, (scene && scene.lang) || 'nl') + '</p>' : '');
        if (rep && rep.decision) {
          var d = rep.decision, secs = shownPause(d, c.minor);
          var safety = (rep.findings || []).some(function (f) { return f.stake === 'safety'; });
          var help = (d.help || []).map(function (h) {
            var desc = tr('help.' + h.id, c.lang);
            return '<span' + (desc ? ' title="' + esc(desc) + '"' : '') + '><b>' + esc(h.name) + ':</b> ' + esc(h.contact) + '</span>';
          }).join('');
          var ask = criticalAsk(rep, c.lang);
          rules.innerHTML =
            (d.action === 'pause' ? '<li><p><b>' + secs + ' seconds.</b> ' + (c.minor ? 'With \u201cI am under 16\u201d on, the pause is never longer than ' + MINOR_PAUSE + ' seconds.' :
              (safety ? 'The page shows the signs of a scam, so the pause is the long one. When only money is at stake, it is 30.' : 'Pressure stacks up at the moment of paying. With signs of a scam it is 60.') + ' With \u201cI am under 16\u201d on, it is ' + MINOR_PAUSE + '.') + '</p></li>' :
              '<li><p>The engine did not ask for a pause on this page (decision: ' + esc(d.action) + ').</p></li>') +
            (ask ? '<li><p><b>One question.</b> <span lang="' + esc(c.lang) + '">' + esc(ask) + '</span></p></li>' : '') +
            (help ? '<li><p><b>Real help, written out.</b><span class="pt-help">' + help + '</span></p></li>' : '') +
            '<li><p><b>You decide.</b> After the countdown, \u201ccontinue anyway\u201d works; if the price or your choices change meanwhile, Veto asks again. It is a strong prompt, not a lock. An agent gets no pause: it is stopped and told why.</p></li>';
        } else {
          rules.innerHTML = '<li><p>The engine did not load, so the pause cannot be shown here.</p></li>';
        }
        var on = false;
        function markOn() { sb.mark(rep, c.sensorOpts({ minor: c.minor, skipPause: false })); on = true; sb.reveal('pp-pay'); }
        function pauseNow() {
          var h = sb.handle();
          // the sensor holds the pause for the pay click; this stands in for that click
          if (h && typeof h.pauseNow === 'function') { h.pauseNow(); return; }
          sb.mark(rep, Object.assign(c.sensorOpts({ minor: c.minor, skipPause: false }), { pauseOn: 'load' })); on = true;
        }
        var replay = el.querySelector('[data-replay]');
        if (replay) replay.addEventListener('click', function () { if (sb) { markOn(); pauseNow(); } });
        return {
          build: function (b) {
            if (!sb) return;
            if (b === 0) { sb.unmark(); on = false; return; }
            if (!on) markOn();
            if (b >= 2) pauseNow();
            else { var h = sb.handle(); if (h && h.pauseState && h.pauseState().open) markOn(); }
          },
          destroy: function () { if (sb) sb.destroy(); }
        };
      },
      notes: function (F) {
        var secs = F.pp && F.pp.secs ? F.pp.secs : 60;
        var youth = F.pp && F.pp.youth ? F.pp.youth : 'a youth help line';
        return [{ who: 'Speaker 4', at: '5:00\u20136:20', lines: [
          'The third move is: decide. This one is about safety.',
          'An older man is waiting for a parcel. A text says it could not be delivered: pay \u20ac1.99 within 30 minutes or it goes back. The link opens this page, which looks official and starts a countdown.',
          '> Press \u2192 once: Veto marks the page. Press it again (or tap the pay button on the phone): the pause opens. Let the countdown run for a few seconds.',
          'When pressure stacks up at the moment of paying, Veto adds a pause: ' + secs + ' seconds here, because the page shows the signs of a scam; 30 when only money is at stake. The pause shows one question, and real help written out: Safeonweb, where you forward the message, and with \u201cI am under 16\u201d on, ' + youth + '.',
          'After the countdown, \u201ccontinue anyway\u201d works, and Veto asks again if the price or your choices change meanwhile. Veto never blocks a person; it gives back the time the page tried to take. The pause is a strong prompt, not a lock: a browser extension cannot stop everything a page does on its own. An agent gets no pause. It is stopped, and told why.',
          'This is where our youth work sits. With \u201cI am under 16\u201d on, the pause is ' + MINOR_PAUSE + ' seconds, short enough that a teenager does not give up on it, French switches to \u201ctu\u201d, and the help lines are the youth ones. Learn mode lets teenagers find the tricks themselves before Veto shows them.'
        ] }];
      }
    },

    /* 6 ---------------------------------------------------------------- */
    {
      id: 'everywhere', short: 'Everywhere', word: 'Everywhere', builds: 1, tone: '', time: '6:20\u20138:00',
      html: function (c) {
        var F = c.F, sf = F.sf, wl = F.wl;
        // "Live now" is computed on this page; a part that did not load says so in grey
        function lv(html) { return { html: html, on: true }; }
        function off(text) { return { html: esc(text), on: false }; }
        var webLv = sf && typeof sf.ms === 'number' ? lv('Shardfall read in <b>' + (sf.ms < 1 ? sf.ms.toFixed(2) : sf.ms.toFixed(1)) + ' ms</b>, ' + (sf.report.findings || []).length + ' findings') : off('Engine not loaded');
        var agLv = wl && wl.g ? lv('Wayline, the naive click: <b>' + esc(wl.g.verdict === 'block' ? 'blocked' : wl.g.verdict) + '</b>') : off('Guard not loaded');
        var msgLv;
        if (F.msg && F.msg.verdict) {
          msgLv = lv('Sample parcel text: <b>' + esc(F.msg.verdict) + '</b>' + (F.msg.findings ? ', ' + F.msg.findings.length + ' signs' : ''));
        } else {
          msgLv = off(typeof V.checkMessage === 'function' ? 'Sample check failed' : 'Not loaded on this page');
        }
        var ocrLv = F.ocr ? lv('Text recognition loaded, same snapshot') : off('Not loaded on this page');
        var net = offHostRequests();
        var csp = cspConnect();
        var tiny = F.tiny;
        var codesLv = F.codes ? lv('<b>' + F.codes + '</b> finding codes in EN, NL, FR and DE') : off('Engine not loaded');
        var tinyLv = tiny ? lv('<b>' + num(tiny.params) + '</b> parameters, held-out accuracy ' + (typeof tiny.heldOutAccuracy === 'number' ? tiny.heldOutAccuracy.toFixed(3) : 'n/a') + ' on our own phrases; on real pages macro-F1 0.626, 20 of 71 plain lines wrongly flagged') : off('Model not loaded');
        var netLv = net ? lv('<b>' + net.n + '</b> requests to other hosts since this page opened') : off('Request count not available');
        function row(name, what, live, cls) {
          return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><th scope="row" data-l="Part">' + name + '</th><td data-l="What it does">' + what + '</td>' +
            '<td class="lv' + (live.on ? '' : ' off') + '" data-l="Live now">' + live.html + '</td></tr>';
        }
        return '<h2 tabindex="-1">Every part below runs on this device, on one core engine.</h2>' +
          '<div class="scroll"><table class="pt-arch stack"><caption class="sr">Veto\u2019s parts, what each does, and what it measured on this page just now</caption>' +
            '<thead><tr><th scope="col">Part</th><th scope="col">What it does</th><th scope="col">Live now, on this page</th></tr></thead><tbody>' +
              row('Web pages and the extension', 'Reads the live page: buttons, ticks, prices, timers, fine print.', webLv) +
              row('Agent guard and MCP server', 'Checks each click against the goal the person set.', agLv) +
              row('Message check', 'Texts, DMs and emails: parcel, bank and \u201cnew number\u201d scams.', msgLv) +
              row('Screenshot check', 'For apps a browser cannot read: text recognised on the device.', ocrLv) +
              row('One core <code>core/veto-core.js</code>', 'Patterns P1\u2013P8, truth gaps (claim against fine print), true cost, and a decision: allow, flag, pause or block.', lv('Produced every live result on this slide'), 'core') +
              row('Rules brain', 'Every finding quotes the page. Quotes are checked.', codesLv) +
              row('Tiny brain', 'A small model we trained. Adds hints, never raises a verdict on its own.', tinyLv) +
              row('Nothing leaves the device', csp ? 'Content-Security-Policy: <code>connect-src ' + esc(csp) + '</code>' : 'No network code in Veto.', netLv) +
            '</tbody></table></div>' +
          '<p class="pt-src">The last column is computed in this browser when the step opens.</p>';
      },
      notes: function (F) {
        var tiny = F.tiny;
        return [{ who: 'Speaker 5', at: '6:20\u20138:00', lines: [
          'Under all of this is one core engine. Pages, messages and screenshots are all turned into the same snapshot, and the same rules read it.',
          'Four sensors today. The web page and the browser extension, which read the live page. The agent guard, as a JavaScript API and an MCP server any agent can call before it clicks. Message check, for texts and DMs. And screenshot check, for apps a browser cannot see into, with text recognition on the device.',
          'Two brains. Rules that quote their evidence: if a quote is not on the page, the finding is dropped. And a tiny model' + (tiny ? ', ' + num(tiny.params) + ' parameters,' : '') + ' that we trained ourselves. It only adds hints; it never decides alone.',
          '> Point at the last row: the request counter is live.',
          'All of it runs on the device. This page sets a content security policy that allows connections to this site only (connect-src \'self\'), so the browser itself blocks requests to any other host; the web extension goes further and forbids all connections. The counter counts requests to other hosts since the page opened. One page takes a few milliseconds to read' + (F.sf && typeof F.sf.ms === 'number' ? ': ' + (F.sf.ms < 1 ? F.sf.ms.toFixed(2) : F.sf.ms.toFixed(1)) + ' ms just now, on this laptop.' : '.')
        ] }];
      }
    },

    /* 7 ---------------------------------------------------------------- */
    {
      id: 'next', short: 'Who pays', word: 'Who pays, what next', builds: 3, cues: ['Roadmap', 'The ask'], tone: 'pt-band', time: '8:00\u201310:00',
      html: function () {
        var label = V.label && typeof V.label.fromReport === 'function';
        return '<h2 tabindex="-1">People use Veto for free; businesses and agent builders would pay for it.</h2>' +
          '<div class="pt-three">' +
            '<section aria-labelledby="pt-pay-h"><h3 id="pt-pay-h">Who pays</h3><p>This is a plan. No revenue yet.</p><dl>' +
              '<dt>People</dt><dd>Nothing. Extension, message check and Learn mode stay free. No account, no data to sell.</dd>' +
              '<dt>Businesses</dt><dd>Veto Scan runs the same rules on their own pages in the build pipeline, with the EU rule each finding touches' +
                (label ? ', plus a Commitment Label they can publish (prototype in this showcase).' : '. A publishable Commitment Label is on the roadmap.') + '</dd>' +
              '<dt>Agent builders</dt><dd>The guard as a library and MCP server, between their agent and the click.</dd>' +
            '</dl></section>' +
            '<section aria-labelledby="pt-road-h" data-b="1"><h3 id="pt-road-h">Roadmap</h3><ol class="pt-road">' +
              '<li><b>Now</b><span>Built: engine, live sensor, agent guard and MCP server, Learn mode. Prototype: extension, Veto Scan.</span></li>' +
              '<li><b>Jan\u2013Mar 2027</b><span>Tests with teenagers through a youth organisation; we are asking one now, nothing confirmed yet. The guard on public agent benchmarks, results published either way. A Veto Scan pilot on one web shop\u2019s staging site.</span></li>' +
              '<li><b>Apr 2027</b><span>Extension in the Chrome and Firefox stores. A one-hour classroom kit.</span></li>' +
            '</ol></section>' +
            '<section class="ask" aria-labelledby="pt-ask-h" data-b="2"><h3 id="pt-ask-h">What we ask</h3><ol>' +
              '<li>An introduction to a youth organisation that will test Learn mode and the pause with teenagers.</li>' +
              '<li>One web shop willing to scan its checkout before a release.</li>' +
              '<li>Someone in consumer law to check how we map findings to the rules.</li>' +
            '</ol></section>' +
          '</div>' +
          '<p class="pt-src">Every site shown is fictional. The agent demo is a labelled script; the pilot with 4 open AI models is real. Research figures are cited, not ours.</p>';
      },
      notes: function () {
        return [
          { who: 'Speaker 2', at: '8:00\u20138:50', lines: [
            'Who pays? Not the people Veto protects. The extension, message check and Learn mode stay free, with no account and no data to sell.',
            'Businesses pay. Veto Scan runs the same rules on their own pages, in their build pipeline, and shows which EU rule each finding touches, before a regulator or a customer finds it. With the Digital Fairness Act proposed in November 2026, that is a report a compliance team can use. Agent builders pay to put the guard between their agent and the click.',
            'To be clear: this is our plan. We have no revenue and no customers yet.'
          ] },
          { who: 'Speaker 4', at: '8:50\u20139:25', lines: [
            '> Press \u2192 once: the roadmap appears.',
            'Today, the engine, the live sensor, the agent guard with its MCP server and Learn mode work in this showcase; the extension and Veto Scan are prototypes. From January to March we want to test with teenagers through a youth organisation, run the guard on public agent benchmarks and publish the result, good or bad, and pilot Veto Scan on one shop\u2019s staging site. By the final in April: the extension in the stores, and a classroom kit.'
          ] },
          { who: 'Speaker 1', at: '9:25\u201310:00', lines: [
            '> Press \u2192 once: the ask appears.',
            'What we ask you for is three introductions. A youth organisation to test Learn mode and the pause with teenagers. One web shop willing to scan its checkout. And someone in consumer law to check how we map findings to the rules.',
            'Everything you saw ran on this laptop, with no network. Thank you.'
          ] }
        ];
      }
    }
  ];

  /* ------------------------------------------------------------------ the 90-second video script */
  function videoRows(F) {
    var sf = F.sf || {}, A = F.audit, nr = F.nr || {}, pp = F.pp || {};
    return [
      { t: '0:00\u20130:08', shot: 'Pitch step 1, before Veto. Hold on the phone; let the countdown tick.', go: 'pitch:1',
        vo: 'This is a game shop on a fourteen-year-old\u2019s phone. The offer ends in ten minutes. Reload, and the clock starts again.',
        cap: 'A fictional shop. The countdown restarts on every visit.' },
      { t: '0:08\u20130:20', shot: 'Same step, press \u2192 once: marks on the phone, the agent\u2019s click blocked.', go: 'pitch:1',
        vo: 'An AI agent buying the same skin reads that timer as a fact. Veto stops the click' +
          (sf.plan ? ': the cheapest route is ' + sf.plan + ' shards for ' + sf.spend + (sf.overpay ? ', ' + sf.overpay + ' less than the pack the shop picked.' : '.') : ' and names a cheaper route.'),
        cap: 'The same page, two buyers: a teenager and an agent.' },
      { t: '0:20\u20130:32', shot: 'Pitch step 2; press \u2192 once when the research figures are named.', go: 'pitch:2',
        vo: 'We checked ' + A.scored + ' sites used in Belgium. ' + A.atLeast1 + ' used at least one of these tricks. Researchers found that dark patterns like these steer AI agents in more than seventy percent of tasks.',
        cap: 'Our audit, ' + (A.date || 'December 2026') + ', sector totals. DECEPTICON (ICLR 2026), arXiv 2512.22894.' },
      { t: '0:32\u20130:44', shot: 'Pitch step 3 (Wayline). Press \u2192 once; the marks draw on the page.', go: 'pitch:3',
        vo: 'Veto recognises the pressure: an insurance that is already ticked, a fee that appears at the last step. Every mark quotes the page.',
        cap: 'Recognise' },
      { t: '0:44\u20130:56', shot: 'Pitch step 4 (Nightreel). Start on the promise, press \u2192 for the fine print.', go: 'pitch:4',
        vo: 'It questions the promise. \u201cCancel any time\u201d, says the page. Twelve months minimum, says the footnote.',
        cap: 'Question: ' + (nr.claim ? '\u201c' + nr.claim + '\u201d' : 'the claim') + ' against the fine print' },
      { t: '0:56\u20131:08', shot: 'Pitch step 5 (parcel page). Press \u2192; then press it again for the pay click; let the pause count down for three seconds.', go: 'pitch:5',
        vo: 'And when a scam text says pay within thirty minutes, Veto pauses for ' + (pp.secs || 60) + ' seconds and gives you the address to report it. You still decide.',
        cap: 'Decide: a ' + (pp.secs || 60) + '-second pause, help from Safeonweb' },
      { t: '1:08\u20131:20', shot: 'Quick cuts, about 4 s each: Message check with the sample parcel text, Screenshot check on a sample, then the Agent arena scoreboard.', go: 'messages', go2: 'lens', go3: 'agent',
        vo: 'One engine for web pages, messages, screenshots, and the agents that shop for you. It runs on your device. Nothing is sent.',
        cap: 'No network requests. The browser enforces it.' },
      { t: '1:20\u20131:30', shot: 'Pitch step 7 with all three columns, then hold on the title.', go: 'pitch:7',
        vo: 'People use Veto for free. Businesses and agent builders would pay for it. We are Veto.',
        cap: 'Veto \u00b7 Sopra Steria Student Challenge 2026\u201327' }
    ];
  }
  var VIDEO_SETUP = [
    'Browser window at 1920 \u00d7 1080 (or 1280 \u00d7 720), zoom 100%, light colours. Settings: Veto language EN, calm motion off, under 16 off (step 1 applies the under-16 context by itself).',
    'Press F for full screen and keep the notes closed. Record each row as its own clip: the countdown and the pause run in real time.',
    'Keep the \u201cSimulated\u201d label on the agent in frame. Do not cut it.',
    'Burn the captions in at the bottom, sentence case, two lines at most. Voice-over in English, about 200 words in total.'
  ];
  function videoText(F) {
    var rows = videoRows(F);
    return 'Veto: 90-second video script\n\nSetup\n' + VIDEO_SETUP.map(function (s) { return '- ' + s; }).join('\n') + '\n\n' +
      rows.map(function (r) {
        return r.t + '\nShot: ' + r.shot + ' (#' + r.go + (r.go2 ? ', #' + r.go2 : '') + (r.go3 ? ', #' + r.go3 : '') + ')\nVoice-over: ' + r.vo + '\nCaption: ' + r.cap;
      }).join('\n\n') + '\n';
  }

  /* ------------------------------------------------------------------ the view */
  function mount(host, app) {
    var doc = root.document;
    if (!doc.getElementById('veto-pitch-css')) {
      var st = doc.createElement('style'); st.id = 'veto-pitch-css'; st.textContent = CSS; doc.head.appendChild(st);
    }
    var settings = (app && app.settings) || { lang: 'en' };
    function motion() { return app && app.motionOK ? app.motionOK() : !(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); }
    var F = computeFacts();
    var N = STEPS.length;
    var cur = 0, build = 0, slide = null, live = null, disposed = false;
    var notesOn = false, clockStart = Date.now(), clockTimer = 0;

    host.innerHTML =
      '<div class="pt" id="pt">' +
        '<header class="pt-bar">' +
          '<h1 class="pt-title" data-view-heading tabindex="-1">Veto<span class="tx">Pitch mode</span></h1>' +
          '<p class="pt-msg" role="status" id="pt-msg"></p>' +
          '<div class="pt-tools" data-veto-ignore>' +
            '<div class="choice" role="group" aria-label="Language of Veto\u2019s notes">' +
              '<button type="button" data-lang="en" lang="en">EN</button><button type="button" data-lang="nl" lang="nl">NL</button><button type="button" data-lang="fr" lang="fr">FR</button><button type="button" data-lang="de" lang="de">DE</button>' +
            '</div>' +
            '<button type="button" class="link" id="pt-notes-btn" aria-pressed="false" aria-controls="pt-notes" aria-keyshortcuts="N" title="Speaker notes (N)"><span class="tx">Notes</span></button>' +
            '<button type="button" class="link" id="pt-video-btn" aria-haspopup="dialog" aria-keyshortcuts="V" title="Video script (V)"><span class="tx">Video script</span></button>' +
            '<button type="button" class="link" id="pt-fs-btn" aria-keyshortcuts="F" title="Full screen (F)"><span class="tx">Full screen</span></button>' +
            '<button type="button" class="link" id="pt-keys-btn" aria-pressed="true" title="Letter and number shortcuts (N, V, F, 1-9) on or off. Arrow keys and Esc always work."><span class="tx">Letter keys: on</span></button>' +
          '</div>' +
          '<button type="button" class="link" id="pt-exit" aria-keyshortcuts="Escape" title="Exit (Esc)"><span class="tx">Exit</span></button>' +
        '</header>' +
        '<div class="pt-stage" id="pt-stage">' +
          '<div class="pt-canvas" id="pt-canvas">' +
            '<button type="button" class="pt-zone prev" tabindex="-1" aria-hidden="true" data-go="prev"></button>' +
            '<button type="button" class="pt-zone next" tabindex="-1" aria-hidden="true" data-go="next"></button>' +
          '</div>' +
          '<aside class="pt-notes" id="pt-notes" data-veto-ignore hidden aria-label="Speaker notes"></aside>' +
        '</div>' +
        '<footer class="pt-foot">' +
          '<button type="button" class="link" id="pt-prev" aria-keyshortcuts="ArrowLeft"><span class="tx">Back</span></button>' +
          '<p class="pt-count" id="pt-count"></p>' +
          '<button type="button" class="btn" id="pt-next" aria-keyshortcuts="ArrowRight Space"><span class="tx" id="pt-next-tx">Next</span></button>' +
          '<nav class="pt-prog-nav" aria-label="Pitch steps"><ol class="pt-prog" id="pt-prog">' +
            STEPS.map(function (s, i) {
              return '<li><button type="button" data-step="' + i + '" aria-label="Step ' + (i + 1) + ': ' + esc(s.word) + '" title="' + (i + 1) + '. ' + esc(s.word) + '"><i><b></b></i></button></li>';
            }).join('') +
          '</ol></nav>' +
        '</footer>' +
        '<p class="sr" aria-live="polite" id="pt-live"></p>' +
        '<dialog class="pt-dlg" id="pt-dlg" aria-labelledby="pt-dlg-h"></dialog>' +
      '</div>';

    var pt = host.querySelector('#pt');
    var stage = host.querySelector('#pt-stage');
    var canvas = host.querySelector('#pt-canvas');
    var notesEl = host.querySelector('#pt-notes');
    var countEl = host.querySelector('#pt-count');
    var prog = host.querySelector('#pt-prog');
    var prevBtn = host.querySelector('#pt-prev'), nextBtn = host.querySelector('#pt-next'), nextTx = host.querySelector('#pt-next-tx');
    var liveEl = host.querySelector('#pt-live'), msgEl = host.querySelector('#pt-msg');
    var dlg = host.querySelector('#pt-dlg');
    var zonePrev = host.querySelector('.pt-zone.prev'), zoneNext = host.querySelector('.pt-zone.next');

    /* keep the rest of the shell out of the way while presenting */
    var shellBits = [doc.querySelector('.top'), doc.querySelector('.foot'), doc.getElementById('skip')].filter(Boolean);
    var hadInert = shellBits.map(function (n) { return n.hasAttribute('inert'); });
    shellBits.forEach(function (n) { n.setAttribute('inert', ''); });
    var prevOverflow = doc.documentElement.style.overflow;
    doc.documentElement.style.overflow = 'hidden';

    function say(msg) {
      liveEl.textContent = '';
      root.setTimeout(function () { if (!disposed) liveEl.textContent = msg; }, 60);
    }
    var msgTimer = 0;
    function flashMsg(text) {
      msgEl.textContent = text;
      root.clearTimeout(msgTimer);
      msgTimer = root.setTimeout(function () { msgEl.textContent = ''; }, 6000);
    }

    function ctx() {
      return {
        F: F, lang: settings.lang || 'en', minor: !!settings.minor, motion: motion, app: app,
        sensorOpts: function (o) {
          return { lang: settings.lang || 'en', mode: 'markup', minor: !!o.minor, skipPause: !!o.skipPause, calm: !motion(), bigText: !!settings.bigText, onAction: function () {} };
        }
      };
    }

    /* --- rendering a step --- */
    function render(i, b, dir) {
      if (live) { try { live.destroy(); } catch (e) { /* ignore */ } live = null; }
      var hadFocus = slide && slide.contains(doc.activeElement);
      if (slide && slide.parentNode) slide.parentNode.removeChild(slide);
      cur = i; build = b;
      var step = STEPS[i], c = ctx();
      slide = doc.createElement('section');
      slide.className = 'pt-slide ' + (step.tone || '') + (motion() && dir ? ' anim' : '');
      // the hook and the close sit on the ultramarine band: the bar and footer follow
      var band = step.tone === 'pt-band';
      pt.classList.toggle('pt-onband', band);
      nextBtn.classList.toggle('on-band', band);
      slide.setAttribute('aria-roledescription', 'slide');
      slide.setAttribute('aria-label', (i + 1) + ' of ' + N + ': ' + step.word);
      slide.setAttribute('data-build', String(b));
      try { slide.innerHTML = step.html(c); }
      catch (e) {
        if (root.console) console.error('[pitch] step failed', step.id, e);
        slide.innerHTML = '<h2 tabindex="-1">' + esc(step.word) + '</h2><p>This step hit an error (' + esc(e && e.message ? e.message : e) + '). The other steps still work.</p>';
      }
      canvas.appendChild(slide);
      if (step.live) {
        try { live = step.live(slide, c); } catch (e) { if (root.console) console.error('[pitch] live part failed', step.id, e); live = null; }
      }
      if (live && live.build) { try { live.build(b, false); } catch (e) { /* ignore */ } }
      chrome();
      renderNotes();
      try { root.history.replaceState(null, '', '#pitch:' + (i + 1)); } catch (e) { /* sandboxed: keep the hash */ }
      say('Step ' + (i + 1) + ' of ' + N + ': ' + step.word + '.');
      var ae = doc.activeElement;
      if (hadFocus || !ae || ae === doc.body || ae === host || !pt.contains(ae)) {
        var h = slide.querySelector('h2');
        if (h) { try { h.focus({ preventScroll: true }); } catch (e) { h.focus(); } }
      }
    }

    function setBuild(b) {
      var step = STEPS[cur];
      b = Math.max(0, Math.min(step.builds - 1, b));
      if (b === build) return;
      var up = b > build;
      build = b;
      slide.setAttribute('data-build', String(b));
      Array.prototype.forEach.call(slide.querySelectorAll('[data-b].now'), function (n) { n.classList.remove('now'); });
      if (up && motion()) {
        slide.classList.add('rev');
        Array.prototype.forEach.call(slide.querySelectorAll('[data-b="' + b + '"]'), function (n) { n.classList.add('now'); });
      }
      if (live && live.build) { try { live.build(b, true); } catch (e) { if (root.console) console.error('[pitch] build failed', e); } }
      chrome();
      say(up ? ((step.cues && step.cues[b - 1]) || 'Next part') + '.' : 'Back one part of this step.');
      broadcast();
    }

    function chrome() {
      var step = STEPS[cur];
      countEl.innerHTML = 'Step ' + (cur + 1) + ' of ' + N + ' <span>\u00b7 ' + esc(step.word) + '</span>';
      Array.prototype.forEach.call(prog.querySelectorAll('button'), function (btn, i) {
        btn.classList.toggle('done', i < cur);
        if (i === cur) btn.setAttribute('aria-current', 'step'); else btn.removeAttribute('aria-current');
        var fill = btn.querySelector('i b');
        if (i === cur) fill.style.width = (STEPS[i].builds > 1 ? Math.round(((build + 1) / STEPS[i].builds) * 100) : 100) + '%';
        else fill.style.width = '';
      });
      var atStart = cur === 0 && build === 0, atEnd = cur === N - 1 && build === step.builds - 1;
      prevBtn.disabled = atStart; zonePrev.disabled = atStart;
      nextBtn.disabled = atEnd; zoneNext.disabled = atEnd;
      var cue = build < step.builds - 1 ? ((step.cues && step.cues[build]) || 'Reveal') : '';
      nextTx.textContent = cue || 'Next';
      nextBtn.setAttribute('aria-label', cue ? cue + ' (this step)' : 'Next step');
    }

    /* --- navigation --- */
    function goTo(i, b, remote) {
      i = Math.max(0, Math.min(N - 1, i | 0));
      var maxB = STEPS[i].builds - 1;
      b = b === 'last' ? maxB : Math.max(0, Math.min(maxB, b | 0));
      if (i === cur && slide) { setBuild(b); return; }
      render(i, b, i > cur ? 1 : -1);
      if (!remote) broadcast();
    }
    function next() {
      if (build < STEPS[cur].builds - 1) setBuild(build + 1);
      else if (cur < N - 1) goTo(cur + 1, 0);
    }
    function prev() {
      if (build > 0) setBuild(build - 1);
      else if (cur > 0) goTo(cur - 1, 'last');
    }
    function exit() { if (app && app.go) app.go('home'); else root.location.hash = '#home'; }

    /* --- two windows in step (presenter + projector) --- */
    var bc = null, fromRemote = false;
    try { if (root.BroadcastChannel) bc = new root.BroadcastChannel('veto-pitch'); } catch (e) { bc = null; }
    function broadcast() {
      if (!bc || fromRemote) return;
      try { bc.postMessage({ type: 'go', step: cur, build: build }); } catch (e) { /* ignore */ }
    }
    if (bc) bc.onmessage = function (e) {
      var d = e && e.data;
      if (!d || d.type !== 'go' || disposed) return;
      fromRemote = true;
      try { goTo(d.step, d.build, true); } finally { fromRemote = false; }
    };

    /* --- notes --- */
    function clock() {
      var s = Math.floor((Date.now() - clockStart) / 1000);
      return (Math.floor(s / 60) < 10 ? '0' : '') + Math.floor(s / 60) + ':' + (s % 60 < 10 ? '0' : '') + (s % 60);
    }
    function renderNotes() {
      if (!notesOn) return;
      var step = STEPS[cur];
      var segs = [];
      try { segs = step.notes(F) || []; } catch (e) { segs = []; }
      notesEl.innerHTML =
        '<div class="hd"><span>Step ' + (cur + 1) + ' of ' + N + ', aim for ' + esc(step.time) + '</span>' +
          '<span class="sp">Elapsed <b id="pt-clock">' + clock() + '</b></span><button type="button" class="link" id="pt-clock-reset">Reset clock</button></div>' +
        segs.map(function (s) {
          return '<h3>' + esc(s.who) + ' <span>' + esc(s.at) + '</span></h3>' +
            s.lines.map(function (l) {
              return l.charAt(0) === '>' ? '<p class="cue">' + esc(l.replace(/^>\s*/, '')) + '</p>' : '<p>' + esc(l) + '</p>';
            }).join('');
        }).join('') +
        '<p class="keys">Keys: \u2190 and \u2192 move, 1 to ' + N + ' jump, N notes, V video script, F full screen, Esc exit. Two screens: open #pitch in a second window on the projector; both follow the same step.</p>';
      var rb = notesEl.querySelector('#pt-clock-reset');
      if (rb) rb.addEventListener('click', function () { clockStart = Date.now(); var c = notesEl.querySelector('#pt-clock'); if (c) c.textContent = clock(); });
    }
    function toggleNotes(force) {
      notesOn = typeof force === 'boolean' ? force : !notesOn;
      notesEl.hidden = !notesOn;
      host.querySelector('#pt-notes-btn').setAttribute('aria-pressed', String(notesOn));
      root.clearInterval(clockTimer); clockTimer = 0;
      if (notesOn) {
        renderNotes();
        clockTimer = root.setInterval(function () { var c = notesEl.querySelector('#pt-clock'); if (c) c.textContent = clock(); }, 1000);
      } else notesEl.innerHTML = '';
      say(notesOn ? 'Speaker notes shown.' : 'Speaker notes hidden.');
    }

    /* --- video script dialog --- */
    function renderVideo() {
      var rows = videoRows(F);
      function link(id) { return '<a href="#' + esc(id) + '"' + (id.indexOf('pitch:') === 0 ? ' data-pitch="' + esc(id.slice(6)) + '"' : '') + '>#' + esc(id) + '</a>'; }
      dlg.innerHTML =
        '<div class="hd"><h2 id="pt-dlg-h">90-second video script</h2>' +
          '<button type="button" class="link" id="pt-copy">Copy as text</button>' +
          '<button type="button" class="btn secondary small" id="pt-dlg-close">Close</button></div>' +
        '<div class="bd">' +
          '<p>Eight shots, recorded from this showcase. Every figure in the voice-over comes from the engine, the audit file or a cited paper.</p>' +
          '<ul class="setup">' + VIDEO_SETUP.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul>' +
          '<p class="sr" id="pt-copy-st" role="status"></p>' +
          '<textarea id="pt-copy-ta" readonly hidden aria-label="Video script as text"></textarea>' +
          '<div class="scroll"><table class="stack"><caption class="sr">Shot list: time, what to record, voice-over and caption</caption>' +
            '<thead><tr><th scope="col">Time</th><th scope="col">Shot</th><th scope="col">Voice-over (EN)</th><th scope="col">On-screen caption</th></tr></thead><tbody>' +
            rows.map(function (r) {
              return '<tr><td class="t" data-l="Time">' + esc(r.t) + '</td>' +
                '<td class="shot" data-l="Shot">' + esc(r.shot) + ' ' + link(r.go) + (r.go2 ? ', ' + link(r.go2) : '') + (r.go3 ? ', ' + link(r.go3) : '') + '</td>' +
                '<td class="vo" data-l="Voice-over">' + esc(r.vo) + '</td>' +
                '<td data-l="Caption"><span class="cap">' + esc(r.cap) + '</span></td></tr>';
            }).join('') +
          '</tbody></table></div>' +
        '</div>';
      dlg.querySelector('#pt-dlg-close').addEventListener('click', closeVideo);
      dlg.querySelector('#pt-copy').addEventListener('click', function () {
        var text = videoText(F), stEl = dlg.querySelector('#pt-copy-st'), ta = dlg.querySelector('#pt-copy-ta');
        function fallback() {
          ta.value = text; ta.hidden = false; ta.focus(); ta.select();
          stEl.className = 'small'; stEl.textContent = 'Copying is blocked here. The script is selected below: press Ctrl+C (or Cmd+C).';
        }
        try {
          if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
            root.navigator.clipboard.writeText(text).then(function () {
              stEl.className = 'small'; stEl.textContent = 'Copied the script as plain text.';
            }, fallback);
          } else fallback();
        } catch (e) { fallback(); }
      });
      dlg.addEventListener('click', function (e) {
        var a = e.target.closest ? e.target.closest('a[data-pitch]') : null;
        if (!a) return;
        e.preventDefault();
        closeVideo();
        goTo(parseInt(a.getAttribute('data-pitch'), 10) - 1, 0);
      });
    }
    var videoOpener = null;
    function openVideo() {
      if (dlg.open) return;
      videoOpener = doc.activeElement;
      renderVideo();
      try { if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', ''); }
      catch (e) { dlg.setAttribute('open', ''); }
      var h = dlg.querySelector('#pt-dlg-close'); if (h) h.focus();
    }
    function closeVideo() {
      if (!dlg.open) return;
      try { if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open'); } catch (e) { dlg.removeAttribute('open'); }
    }
    dlg.addEventListener('close', function () {
      if (videoOpener && videoOpener.isConnected && typeof videoOpener.focus === 'function') { try { videoOpener.focus(); } catch (e) { /* ignore */ } }
      videoOpener = null;
    });

    /* --- full screen --- */
    function toggleFull() {
      var fsEl = doc.fullscreenElement || doc.webkitFullscreenElement;
      try {
        if (fsEl) { (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc); return; }
        var de = doc.documentElement, req = de.requestFullscreen || de.webkitRequestFullscreen;
        if (!req) throw new Error('unsupported');
        var p = req.call(de);
        if (p && p.catch) p.catch(function () { flashMsg('Full screen is blocked here: use the browser\u2019s own (F11, or Ctrl+Cmd+F on a Mac).'); });
      } catch (e) { flashMsg('Full screen is blocked here: use the browser\u2019s own (F11, or Ctrl+Cmd+F on a Mac).'); }
    }

    /* --- input --- */
    function onKey(e) {
      if (disposed || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (dlg.open) return; // the dialog handles its own keys; Escape closes it
      var t = (e.composedPath && e.composedPath()[0]) || e.target;
      var tag = t && t.tagName ? t.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || (t && t.isContentEditable)) return;
      // The scrolling demo and the other regions that scroll keep their own keys (Page Up/Down, Home, End, arrows, Space, letters).
      if (t && t.closest && t.closest('.pt-screen,.pt-notes,[contenteditable],[role=textbox],[role=listbox],[role=menu],[role=tablist],[role=slider],[role=spinbutton]')) return;
      var interactive = tag === 'button' || tag === 'a' || tag === 'summary' || !!(t && t.getAttribute && /^(button|link|switch|checkbox|tab)$/.test(t.getAttribute('role') || ''));
      var k = e.key;
      if (k === 'ArrowRight' || k === 'PageDown' || (k === ' ' && !e.shiftKey && !interactive)) { e.preventDefault(); next(); }
      else if (k === 'ArrowLeft' || k === 'PageUp' || (k === ' ' && e.shiftKey && !interactive)) { e.preventDefault(); prev(); }
      else if (k === 'Home') { e.preventDefault(); goTo(0, 0); }
      else if (k === 'End') { e.preventDefault(); goTo(N - 1, 'last'); }
      else if (k === 'Escape') { e.preventDefault(); exit(); }
      else if (!letterKeys) return;   // single-character shortcuts can be switched off (WCAG 2.1.4)
      else if (k === 'n' || k === 'N') { e.preventDefault(); toggleNotes(); }
      else if (k === 'v' || k === 'V') { e.preventDefault(); openVideo(); }
      else if (k === 'f' || k === 'F') { e.preventDefault(); toggleFull(); }
      else if (/^[1-9]$/.test(k) && +k <= N) { e.preventDefault(); goTo(+k - 1, 0); }
    }
    var letterKeys = true;
    var keysBtn = host.querySelector('#pt-keys-btn');
    if (keysBtn) keysBtn.addEventListener('click', function () {
      letterKeys = !letterKeys;
      keysBtn.setAttribute('aria-pressed', letterKeys ? 'true' : 'false');
      var tx = keysBtn.querySelector('.tx'); if (tx) tx.textContent = letterKeys ? 'Letter keys: on' : 'Letter keys: off';
    });
    doc.addEventListener('keydown', onKey);

    var sw = null;
    function onDown(e) {
      if (e.pointerType === 'mouse' || !e.isPrimary) return;
      sw = { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now() };
    }
    function onUp(e) {
      if (!sw || e.pointerId !== sw.id) return;
      var dx = e.clientX - sw.x, dy = e.clientY - sw.y, dt = Date.now() - sw.t;
      sw = null;
      if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.4 && dt < 900) { if (dx < 0) next(); else prev(); }
    }
    function onCancel() { sw = null; }
    stage.addEventListener('pointerdown', onDown, { passive: true });
    stage.addEventListener('pointerup', onUp, { passive: true });
    stage.addEventListener('pointercancel', onCancel, { passive: true });

    prevBtn.addEventListener('click', prev);
    nextBtn.addEventListener('click', next);
    zonePrev.addEventListener('click', prev);
    zoneNext.addEventListener('click', next);
    prog.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-step]') : null;
      if (b) goTo(parseInt(b.getAttribute('data-step'), 10), 0);
    });
    host.querySelector('#pt-notes-btn').addEventListener('click', function () { toggleNotes(); });
    host.querySelector('#pt-video-btn').addEventListener('click', openVideo);
    host.querySelector('#pt-fs-btn').addEventListener('click', toggleFull);
    host.querySelector('#pt-exit').addEventListener('click', exit);
    var seg = host.querySelector('.pt-tools .choice');
    function syncLang() {
      Array.prototype.forEach.call(seg.querySelectorAll('button'), function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-lang') === settings.lang)); });
    }
    seg.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-lang]') : null;
      if (b && app && app.set) app.set({ lang: b.getAttribute('data-lang') });
    });
    syncLang();

    function onFs() {
      var on = !!(doc.fullscreenElement || doc.webkitFullscreenElement);
      var b = host.querySelector('#pt-fs-btn');
      b.querySelector('.tx').textContent = on ? 'Leave full screen' : 'Full screen';
    }
    doc.addEventListener('fullscreenchange', onFs);
    doc.addEventListener('webkitfullscreenchange', onFs);

    var unsub = app && app.onSettings ? app.onSettings(function (s, changed) {
      changed = changed || [];
      if (changed.indexOf('lang') >= 0) syncLang();
      if (changed.indexOf('lang') >= 0 || changed.indexOf('minor') >= 0 || changed.indexOf('calm') >= 0) {
        if (changed.indexOf('minor') >= 0 || changed.indexOf('calm') >= 0) F = computeFacts();
        render(cur, build, 0);
      }
    }) : null;

    /* start: #pitch:3 opens step 3, already filled in (a deep link is for looking, not presenting);
       step 5 stops short of the pause itself, which waits for the pay click. Plain #pitch starts at the top. */
    var startAt = 0, startBuild = 0;
    var param = app && app.route ? String(app.route.param || '') : '';
    if (/^\d+$/.test(param)) {
      startAt = Math.max(0, Math.min(N - 1, parseInt(param, 10) - 1));
      var st0 = STEPS[startAt];
      startBuild = typeof st0.deep === 'number' ? st0.deep : st0.builds - 1;
    }
    render(startAt, startBuild, 0);

    return function () {
      disposed = true;
      if (live) { try { live.destroy(); } catch (e) { /* ignore */ } live = null; }
      root.clearInterval(clockTimer);
      root.clearTimeout(msgTimer);
      doc.removeEventListener('keydown', onKey);
      doc.removeEventListener('fullscreenchange', onFs);
      doc.removeEventListener('webkitfullscreenchange', onFs);
      if (typeof unsub === 'function') unsub();
      if (bc) { try { bc.close(); } catch (e) { /* ignore */ } }
      if (dlg.open) closeVideo();
      shellBits.forEach(function (n, i) { if (!hadInert[i]) n.removeAttribute('inert'); });
      doc.documentElement.style.overflow = prevOverflow;
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        try { var p = (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc); if (p && p.catch) p.catch(function () {}); } catch (e) { /* ignore */ }
      }
    };
  }

  (V.views = V.views || []).push({ id: 'pitch', title: 'Pitch mode', order: 13, mount: mount });
})(typeof globalThis !== 'undefined' ? globalThis : this);
