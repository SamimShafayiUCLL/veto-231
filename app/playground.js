/* Veto showcase: Playground view (owner: shell-b).
   Classic script. Renders a fictional scene inside a browser frame, senses the live DOM,
   runs the core engine and lets the sensor mark the page up. Everything happens on this device. */
(function (root) {
  'use strict';
  var V = root.Veto = root.Veto || {};

  var STORE_KEY = 'veto.playground';
  var STYLE_ID = 'veto-pg-style';
  var LANGS = ['en', 'nl', 'fr', 'de'];
  /* Plain words a 15-year-old understands: the site picker says what is at stake on each site. */
  var STAKE_WORD = { money: 'costs money', data: 'your data', safety: 'your safety', attention: 'your time' };
  var STAKE_OWN = { money: 'your money', data: 'your data', safety: 'your safety', attention: 'your time' };
  var HONEST_WORD = 'no tricks (for comparison)';
  var LEVEL_WORD = { clear: 'low', caution: 'some', high: 'high' };
  var LANG_NAME = { en: 'English', nl: 'Dutch', fr: 'French', de: 'German' };
  var CONTROL_WHAT = { 'control-bakery': 'Bread order', 'control-library': 'Library card', 'control-news': 'News, cookie choice' };
  var LANG_OWN = { en: 'English', nl: 'Nederlands', fr: 'Français', de: 'Deutsch' };
  var DECISION = {
    allow: { word: 'Veto checked this page. Nothing found.', cls: 'good' },
    flag: { word: 'Look before you act.', cls: 'bad' },
    pause: { word: 'Veto would pause here.', cls: 'bad' },
    block: { word: 'Veto would block this step.', cls: 'bad' }
  };
  var GAP_WORD = {
    min_term: 'Minimum term', cancel_fee: 'Cancellation fee', auto_renew: 'Auto-renewal',
    notice_period: 'Notice period', hidden_fee: 'Hidden fee', free_trial_converts: 'Free trial turns paid',
    cancel_channel: 'Cancel channel', price_change: 'Price change', billed_upfront: 'Billed up front'
  };
  var COMMIT_FIELDS = [['price', 'Price'], ['recurring', 'Recurring'], ['minTerm', 'Minimum term'],
    ['cancelPath', 'How to cancel'], ['humanContact', 'Human contact']];

  var CSS = [
    '.pg .page-head{padding-bottom:12px}',
    '.pg-controls{display:grid;gap:4px;padding:12px 0 8px;border-top:1px solid var(--rule);border-bottom:1px solid var(--rule)}',
    '.pg-row{display:flex;flex-wrap:wrap;gap:6px 36px;align-items:flex-end}',
    '.pg-ctl{display:grid}',
    '.pg-ctl>.lbl{font-size:15px;font-weight:600;color:var(--mute)}',
    '.pg-main{--pgw:min(1360px,calc(100vw - 64px));width:var(--pgw);margin-left:calc((100% - var(--pgw)) / 2)}',
    '@media(max-width:1100px){.pg-main{--pgw:100%}}',
    '.pg-pick{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:8px 32px;padding:4px 0 18px}',
    '@media(max-width:900px){.pg-pick{grid-template-columns:minmax(0,1fr)}}',
    '.pg-group>.lbl{display:block;margin:0 0 8px;font-size:15px;font-weight:600;color:var(--mute)}',
    '.pg-scenes{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px;margin:0;padding:0;list-style:none}',
    '.pg-group.honest .pg-scenes{grid-template-columns:repeat(auto-fill,minmax(170px,1fr))}',
    '@media(max-width:640px){.pg-scenes,.pg-group.honest .pg-scenes{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;gap:8px;margin-right:-16px;padding-right:16px}.pg-scenes::-webkit-scrollbar{display:none}.pg-scenes>li{flex:0 0 44%;scroll-snap-align:start}.pg-group.honest .pg-scenes>li{flex-basis:40%}}',
    '.pg-scene{font:inherit;width:100%;height:100%;display:grid;align-content:start;gap:1px;background:var(--bg);border:1px solid var(--rule);color:var(--ink);padding:9px 12px 10px;min-height:44px;cursor:pointer;text-align:start}',
    '.pg-scene .nm{font-weight:600;line-height:1.3}',
    '.pg-scene .dm{font:13px/1.35 var(--mono);color:var(--mute);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.pg-scene .st{font-size:14px;color:var(--mute)}',
    '.pg-scene:hover{border-color:var(--mute)}',
    '.pg-scene[aria-pressed=true]{border:2px solid var(--ink);padding:8px 11px 9px}',
    '.pg-scene[aria-pressed=true] .st{color:var(--ink)}',
    '.pg .choice button:disabled{opacity:.45;cursor:not-allowed}',
    '.pg-opts{border:0;padding:0}',
    '.pg-opts>summary{display:flex;align-items:center;min-height:44px;font-weight:400;color:var(--act);text-decoration:underline;text-underline-offset:3px}',
    '@media(min-width:641px){.pg-opts>summary{display:none}}',
    '@media(max-width:640px){.pg-row{gap:2px 28px}}',
    '.pg-main{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:28px 36px;align-items:start;margin-top:24px}',
    '.pg-side{position:sticky;top:72px;max-height:calc(100vh - 88px);overflow:auto;overscroll-behavior:contain;padding-right:4px}',
    '@media(max-width:1100px){.pg-main{grid-template-columns:minmax(0,1fr)}.pg-side{position:static;max-height:none;overflow:visible;border-top:1px solid var(--rule);padding-top:20px}}',
    '.pg-jump{display:none;align-items:center;flex-wrap:wrap;gap:4px 12px;margin:0 0 10px;padding:10px 14px;border-radius:4px;background:var(--find-bg)}',
    '.pg-jump.off{border-color:var(--rule);background:var(--sub)}',
    '@media(max-width:1100px){.pg-jump:not([hidden]){display:flex}}',
    '.pg-jump button{font:inherit;background:none;border:0;padding:6px 0;min-height:40px;color:var(--act);text-decoration:underline;text-underline-offset:3px;cursor:pointer}',
    '.bw{border:1px solid #cfcfca;background:#fff;color:#1b1b1b;border-radius:10px;overflow:hidden}',
    '.bw-top{display:flex;align-items:flex-end;gap:14px;padding:8px 12px 0;background:#e9e9e6}',
    '.bw-dots{display:flex;gap:7px;padding-bottom:12px}',
    '.bw-dots i{width:11px;height:11px;border-radius:50%;background:#c8c8c3}',
    '.bw-tab{display:flex;align-items:center;gap:8px;max-width:260px;min-width:0;padding:8px 14px;background:#fafaf8;border-radius:8px 8px 0 0;font-size:13px;color:#2b2b2b}',
    '.bw-tab span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.bw-fav{flex:none;width:14px;height:14px;border-radius:3px;background:#8a8a85}',
    '.bw .frame-bar{align-items:center;justify-content:flex-start;gap:10px;padding:7px 12px;background:#fafaf8}',
    '.bw .addr{flex:1;min-width:0;display:flex;align-items:center;gap:8px;background:#fff;border:1px solid #e0e0dc;border-radius:6px;padding:5px 12px;font-size:13.5px;color:#3a3a3a}',
    '.bw .addr svg{flex:none;width:13px;height:13px;color:#6b6b66}',
    '.bw .fict{font-size:12.5px;color:#6b6b66}',
    '.bw.phone{border-radius:26px;border-color:#111;background:#111;padding:10px}',
    '.bw.phone .bw-top{display:none}',
    '.bw.phone .frame-bar{border-radius:16px 16px 0 0;border-bottom-color:#e3e3df}',
    '.bw.phone .fict{display:none}',
    '.bw.phone .site{border-radius:0 0 16px 16px;overflow:hidden;background:#fff}',
    '@media(max-width:640px){.bw-top{display:none}.bw .fict{display:none}}',
    '.pg-stage.phone .frame{margin-inline:auto}',
    '.pg-cap{margin:0 0 10px;font-size:15px;color:var(--mute);max-width:none}',
    '.pg-cap b{color:var(--ink);font-weight:600}',
    '.pg-side h2{font-size:21px;margin:0 0 8px}',
    '.pg-side h3{font-size:17px;margin:22px 0 8px}',
    '.pg-verdict{font-size:19px;margin:0 0 4px}',
    '.pg-verdict.off{color:var(--mute);font-weight:600}',
    '.pg-side p{margin:0 0 8px}',
    '.pg-reasons{margin:0 0 8px;padding-left:1.2em}',
    '.pg-press{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;margin:12px 0 4px}',
    '.pg-steps{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;max-width:240px;margin-top:8px}',
    '.pg-steps i{height:6px;background:var(--rule)}',
    '.pg-steps i.on{background:var(--ink)}',
    '.pg-steps.find i.on{background:var(--find)}',
    '.pg-f .q{display:block;margin-top:4px}',
    '.pg-side td .q{display:block;margin-top:2px}',
    '.pg-f .ask{font-style:italic;color:var(--mute)}',
    '.pg-f p{margin:2px 0 0}',
    '.pg-gap{margin:0 0 14px}',
    '.pg-gap .callout{margin:6px 0}',
    '.pg-gap .callout.claim{border-color:var(--rule)}',
    '.pg-gap .callout+.callout{margin-top:10px}',
    '.pg-gap small{display:block}',
    '.pg-side table{font-size:15px}',
    '.pg-more{margin-top:14px}',
    '.pg-more+.pg-more{margin-top:0}',
    '.pg-side th[scope=row]{color:var(--mute);font-weight:400;width:40%}',
    '.pg-side td.nf{color:var(--find);font-weight:600}',
    '.pg-help{margin:0;padding-left:1.2em}',
    '.pg-raw{margin-top:18px;font-size:15px}',
    '.pg-raw>summary{display:inline-flex;align-items:center;min-height:44px;font-weight:400;color:var(--act);text-decoration:underline;text-underline-offset:3px}',
    '.pg-raw>summary::marker,.pg-raw>summary::-webkit-details-marker{content:"";display:none}',
    '.pg-stacked{margin:0 0 8px}',
    '.pg-raw pre{max-height:420px;overflow:auto;margin:10px 0 0;font-size:13px;white-space:pre}',
    '.pg-own{margin:0 0 12px;font-size:15px;max-width:none}','.pg-own button{min-height:32px}',
    '.pg-log{margin-top:6px}',
    '.pg-log ul{margin:6px 0 0;padding-left:1.2em;font-size:15px;color:var(--mute)}',
    '.pg-empty{padding:40px 20px;text-align:center;color:#575757}',
    '.pg-stage .pg-flash{outline:2px solid #a4262c!important;outline-offset:4px}',
    '.pg-err{color:var(--find);font-weight:600}'
  ].join('\n');

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pick(obj, lang) {
    if (obj == null) return '';
    if (typeof obj === 'string') return obj;
    try { if (V.i18n && typeof V.i18n.pick === 'function') { var r = V.i18n.pick(obj, lang); if (r) return r; } } catch (e) { /* fall through */ }
    return obj[lang] || obj.en || obj.nl || obj.fr || obj.de || '';
  }
  function loadPrefs() {
    try { var raw = root.localStorage && root.localStorage.getItem(STORE_KEY); return raw ? (JSON.parse(raw) || {}) : {}; }
    catch (e) { return {}; }
  }
  function savePrefs(p) {
    try { if (root.localStorage) root.localStorage.setItem(STORE_KEY, JSON.stringify(p)); } catch (e) { /* private mode: ignore */ }
  }
  function injectStyle(id, css) {
    if (!css || typeof document === 'undefined' || document.getElementById(id)) return;
    var s = document.createElement('style');
    s.id = id;
    s.textContent = css;
    document.head.appendChild(s);
  }
  function stakesOf(scene) {
    var s = scene && scene.stake;
    var list = Array.isArray(s) ? s : String(s || '').split(/[^a-z]+/i);
    return list.map(function (x) { return String(x).toLowerCase(); }).filter(function (x) { return STAKE_WORD[x]; });
  }
  function fmtMs(ms) {
    if (typeof ms !== 'number' || !isFinite(ms)) return 'n/a';
    if (ms < 0.1) return 'under 0.1 ms';
    return (ms < 10 ? ms.toFixed(1) : Math.round(ms)) + ' ms';
  }
  function fmtMoney(m, lang, digits) {
    if (!m || typeof m.amount !== 'number') return '';
    var loc = { en: 'en-IE', nl: 'nl-BE', fr: 'fr-BE', de: 'de-DE' }[lang] || 'en-IE';
    var o = { style: 'currency', currency: m.currency || 'EUR' };
    if (digits) { o.minimumFractionDigits = 2; o.maximumFractionDigits = digits; }
    try { return new Intl.NumberFormat(loc, o).format(m.amount); }
    catch (e) { return (m.currency || 'EUR') + ' ' + m.amount.toFixed(digits || 2); }
  }
  function fmtUnits(n, lang) {
    try { return new Intl.NumberFormat({ en: 'en-IE', nl: 'nl-BE', fr: 'fr-BE', de: 'de-DE' }[lang] || 'en-IE').format(n); } catch (e) { return String(n); }
  }
  function fmtValue(v, lang) {
    if (v == null) return '';
    if (typeof v === 'object') {
      if (typeof v.amount === 'number') return fmtMoney(v, lang);
      try { return JSON.stringify(v); } catch (e) { return String(v); }
    }
    if (typeof v === 'boolean') return v ? 'yes' : 'no';
    return String(v);
  }
  function stopperOf(w) {
    if (!w) return null;
    if (typeof w === 'function') return w;
    if (typeof w.disconnect === 'function') return function () { w.disconnect(); };
    if (typeof w.destroy === 'function') return function () { w.destroy(); };
    if (typeof w.stop === 'function') return function () { w.stop(); };
    return null;
  }
  /* What changes the picture: ignore evidence wording (a ticking countdown changes it every second). */
  function signature(r) {
    if (!r) return '';
    try {
      return JSON.stringify([
        (r.findings || []).map(function (f) { return [f.pattern, f.code, f.severity, (f.elementIds || []).join(',')]; }),
        (r.truthGaps || []).map(function (g) { return g.kind; }),
        r.trueCost ? [r.trueCost.spend, r.trueCost.leftoverUnits, r.trueCost.plan] : null,
        r.decision ? [r.decision.action, r.decision.pauseSeconds, (r.decision.help || []).length] : null,
        r.pressure ? [r.pressure.score, r.pressure.level, r.pressure.stacked] : null,
        r.commitment ? COMMIT_FIELDS.map(function (f) { var c = r.commitment[f[0]]; return c ? c.value : null; }) : null
      ]);
    } catch (e) { return String(Math.random()); }
  }
  function selectText(el) {
    try {
      var range = document.createRange();
      range.selectNodeContents(el);
      var sel = root.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (e) { /* nothing more we can do */ }
  }
  function copyText(text, selectEl, statusEl) {
    function fallback() {
      selectText(selectEl);
      statusEl.textContent = 'Copying is blocked here. The text is selected: press Ctrl+C, or long-press on a phone.';
    }
    try {
      if (root.navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(function () { statusEl.textContent = 'Copied to the clipboard.'; }, fallback);
        return;
      }
    } catch (e) { /* use fallback */ }
    fallback();
  }

  /* ---------- the view ---------- */
  function mount(el, app) {
    app = app || {};
    var settings = app.settings || {};
    var icon = function (n, l) {
      try { return (app.icon || V.icon || function () { return ''; })(n, l) || ''; } catch (e) { return ''; }
    };
    injectStyle(STYLE_ID, CSS);

    var scenes = (app.scenes || V.scenes || []).filter(function (s) { return s && s.id && typeof s.html === 'function'; });
    var prefs = loadPrefs();
    /* Deep link: #playground:<scene-id> wins over the remembered scene. */
    var routeParam = String((app.route && app.route.param) || '').trim();
    if (routeParam && scenes.some(function (s) { return s.id === routeParam; })) prefs.scene = routeParam;
    var narrow = !!(root.matchMedia && root.matchMedia('(max-width: 600px)').matches);
    var optsShut = !!(root.matchMedia && root.matchMedia('(max-width: 640px)').matches);
    var state = {
      sceneId: (scenes.some(function (s) { return s.id === prefs.scene; }) ? prefs.scene
        : (scenes.some(function (s) { return s.id === 'shardfall'; }) ? 'shardfall' : (scenes[0] && scenes[0].id))),
      veto: prefs.veto !== false,
      lang: LANGS.indexOf(settings.lang) >= 0 ? settings.lang : 'en',
      mode: 'markup', /* the panel is the one place that explains; the page only gets numbered marks */
      minor: !!settings.minor,
      frame: prefs.frame === 'phone' || prefs.frame === 'desktop' ? prefs.frame : (narrow ? 'phone' : 'desktop')
    };

    var alive = true;
    var sceneCleanup = null, handle = null, stopWatch = null, resizeObs = null, lastWidth = 0;
    var report = null, snap = null, lastSig = '', runs = 0, lastTiming = null, actions = [];
    var timers = [];
    var later = function (fn, ms) { var t = setTimeout(function () { timers = timers.filter(function (x) { return x !== t; }); if (alive) fn(); }, ms); timers.push(t); return t; };

    var core = typeof V.analyze === 'function';
    var sensor = !!(V.sensor && typeof V.sensor.snapshot === 'function' && typeof V.sensor.mount === 'function');
    var htmlReader = typeof V.htmlToSnapshot === 'function';

    /* the scene as it is shown: its English version, or the original (app/scene-en.js decides) */
    function shown(s) { return V.sceneEn ? V.sceneEn.view(s, V.sceneEn.isOn(s, state.lang)) : s; }
    function sceneById(id) { for (var i = 0; i < scenes.length; i++) if (scenes[i].id === id) return shown(scenes[i]); return null; }
    /* a new notes language can change which version of the page is shown */
    function pageChanged() {
      var scene = sceneById(state.sceneId);
      return !!(scene && siteEl && siteEl.getAttribute('lang') !== (scene.lang || ''));
    }

    /* ----- skeleton ----- */
    el.innerHTML =
      '<div class="wrap pg">' +
        '<header class="page-head">' +
          '<h1>Try Veto on a fictional site</h1>' +
          '<p class="lede">Use the page as you would. Veto reads it on this device and marks what is pushing you. Tick or untick things and the result changes with you.</p>' +
        '</header>' +
        '<div class="pg-controls" role="group" aria-label="Playground controls" data-veto-ignore>' +
          '<div class="pg-pick" role="group" aria-label="Fictional sites to try"></div>' +
          '<div class="pg-row">' +
            '<label class="check"><input type="checkbox" role="switch" data-ctl="veto"> Veto on</label>' +
            '<details class="pg-opts"' + (optsShut ? '' : ' open') + '><summary>Language and view</summary><div class="pg-row">' +
            '<div class="pg-ctl"><span class="lbl" id="pg-lbl-lang">Veto speaks</span><div class="choice" role="group" aria-labelledby="pg-lbl-lang" data-ctl="lang">' +
              LANGS.map(function (l) { return '<button type="button" data-v="' + l + '" lang="' + l + '">' + LANG_OWN[l] + '</button>'; }).join('') +
            '</div></div>' +

            '<div class="pg-ctl"><span class="lbl" id="pg-lbl-frame">Screen</span><div class="choice" role="group" aria-labelledby="pg-lbl-frame" data-ctl="frame">' +
              '<button type="button" data-v="desktop">Desktop</button>' +
              '<button type="button" data-v="phone">Phone</button>' +
            '</div></div>' +
            '<label class="check"><input type="checkbox" role="switch" data-ctl="minor"> I am under 16</label>' +
          '</div></details></div>' +
        '</div>' +
        '<div class="pg-main">' +
          '<div class="pg-stage-wrap">' +
            '<p class="pg-cap" data-veto-ignore></p>' +
            '<p class="pg-own" data-veto-ignore hidden></p>' +
            '<p class="pg-jump" data-veto-ignore hidden><span class="pg-jump-t"></span><button type="button" data-act="jump">See what and why</button></p>' +
            '<div class="pg-stage"></div>' +
            '<p class="pg-note small" data-veto-ignore role="status"></p>' +
          '</div>' +
          '<aside class="pg-side" aria-label="What Veto saw" data-veto-ignore>' +
            '<h2>What Veto saw</h2>' +
            '<div class="pg-live" aria-live="polite" aria-atomic="true"></div>' +
            '<div class="pg-body"></div>' +
            '<p class="src pg-timing"></p>' +
            '<details class="pg-raw">' +
              '<summary>Show the raw report (for developers)</summary>' +
              '<div class="row"><button type="button" class="link" data-act="copy">Copy JSON</button><span class="small pg-copy-status" role="status"></span></div>' +
              '<pre tabindex="0" aria-label="Raw report JSON" data-gloss-exempt><code class="pg-json">No report yet.</code></pre>' +
            '</details>' +
            '<div class="pg-log" hidden><h3>What you chose</h3><ul class="pg-log-list"></ul></div>' +
          '</aside>' +
        '</div>' +
      '</div>';

    var $ = function (sel) { return el.querySelector(sel); };
    var stageEl = $('.pg-stage'), capEl = $('.pg-cap'), liveEl = $('.pg-live'), timingEl = $('.pg-timing'),
      bodyEl = $('.pg-body'), jsonEl = $('.pg-json'), listEl = $('.pg-pick'), jumpEl = $('.pg-jump'), logBox = $('.pg-log'), logList = $('.pg-log-list');
    var siteEl = null;
    var rawEl = $('.pg-raw');
    rawEl.addEventListener('toggle', fillJson);

    /* ----- scene picker ----- */
    function renderPicker() {
      if (!scenes.length) {
        listEl.innerHTML = '';
        return;
      }
      var item = function (s) {
        var stakes = stakesOf(s);
        var what = stakes.length ? 'At stake: ' + stakes.map(function (k) { return STAKE_OWN[k]; }).join(', ') : (CONTROL_WHAT[s.id] || 'Nothing to find');
        return '<li><button type="button" class="pg-scene" data-scene="' + esc(s.id) + '" aria-pressed="' + (s.id === state.sceneId) + '">' +
          '<span class="nm">' + esc(s.name || s.id) + '</span><span class="dm">' + esc(s.domain || '') + '</span><span class="st">' + esc(what) + '</span>' +
        '</button></li>';
      };
      var tricky = scenes.filter(function (s) { return stakesOf(s).length; }), honest = scenes.filter(function (s) { return !stakesOf(s).length; });
      listEl.innerHTML =
        '<div class="pg-group"><h2 class="lbl" id="pg-lbl-t">' + tricky.length + ' sites with a trick</h2><ul class="pg-scenes" aria-labelledby="pg-lbl-t">' + tricky.map(item).join('') + '</ul></div>' +
        (honest.length ? '<div class="pg-group honest"><h2 class="lbl" id="pg-lbl-h">' + honest.length + ' honest sites, for comparison</h2><ul class="pg-scenes" aria-labelledby="pg-lbl-h">' + honest.map(item).join('') + '</ul></div>' : '');
    }

    function syncControls() {
      var v = el.querySelector('[data-ctl=veto]'); if (v) v.checked = state.veto;
      var m = el.querySelector('[data-ctl=minor]'); if (m) m.checked = state.minor;
      ['lang', 'frame'].forEach(function (k) {
        var g = el.querySelector('[data-ctl=' + k + ']');
        if (!g) return;
        Array.prototype.forEach.call(g.querySelectorAll('button'), function (b) {
          b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === state[k]));
          if (k !== 'frame') b.disabled = !state.veto;
        });
      });
      Array.prototype.forEach.call(listEl.querySelectorAll('.pg-scene'), function (b) {
        b.setAttribute('aria-pressed', String(b.getAttribute('data-scene') === state.sceneId));
      });
      var vs = stageEl.querySelector('.vt-state');
      if (vs) { vs.textContent = state.veto ? 'Veto on' : 'Veto off'; vs.classList.toggle('on', state.veto); }
    }

    function persist() { savePrefs({ scene: state.sceneId, veto: live || state.veto, mode: state.mode, frame: state.frame }); }
    /* Keep the address shareable without re-routing: replaceState does not fire hashchange. */
    function syncHash() {
      try {
        var want = '#playground:' + encodeURIComponent(state.sceneId);
        if (root.location.hash !== want && root.history && typeof history.replaceState === 'function') history.replaceState(history.state, '', want);
      } catch (e) { /* sandboxed frame may refuse: the localStorage memory still works */ }
    }

    /* ----- Veto lifecycle ----- */
    function destroyOverlay() {
      if (handle) { try { handle.destroy(); } catch (e) { /* already gone */ } handle = null; }
    }
    function stopWatching() {
      if (stopWatch) { try { stopWatch(); } catch (e) { /* ignore */ } stopWatch = null; }
    }
    function teardownScene() {
      stopWatching();
      destroyOverlay();
      if (resizeObs) { try { resizeObs.disconnect(); } catch (e) { /* ignore */ } resizeObs = null; }
      if (sceneCleanup) { try { sceneCleanup(); } catch (e) { /* scene cleanup failed: nothing to keep */ } sceneCleanup = null; }
      report = null; snap = null; lastSig = ''; runs = 0; lastTiming = null;
    }

    /* On a wide screen the "What Veto saw" panel sits next to the frame, so the floating bottom sheet would
       only cover the shop and repeat the panel. The reader who picked "Card" still gets the card. */
    var sideMq = root.matchMedia ? root.matchMedia('(min-width: 1001px)') : null;
    function wantSheet() { return false; }
    function mountOpts() {
      return {
        lang: state.lang, mode: state.mode, minor: state.minor, sheet: wantSheet(),
        onAction: function (a) { if (alive) logAction(a); }
      };
    }
    var onSideMq = function () { if (alive && handle && report) { try { handle.update(report, { sheet: wantSheet() }); } catch (e) { mountOverlay(); } } };
    if (sideMq && sideMq.addEventListener) sideMq.addEventListener('change', onSideMq);

    function mountOverlay() {
      destroyOverlay();
      if (!state.veto || !report || !sensor || !siteEl) return;
      try { handle = V.sensor.mount(siteEl, report, mountOpts()); }
      catch (e) { handle = null; bodyEl.insertAdjacentHTML('afterbegin', '<p class="pg-err">The overlay could not be drawn: ' + esc(e && e.message) + '</p>'); }
    }

    function analyseNow(fromWatch) {
      if (!alive || !siteEl || !state.veto || !core) return;
      var scene = sceneById(state.sceneId);
      if (!scene) return;
      var meta = { trusted: true, url: 'https://' + (scene.domain || scene.id + '.example') + '/', title: scene.name || scene.id };
      var t0 = performance.now(), t1, t2, newSnap, newReport;
      try {
        if (sensor) newSnap = V.sensor.snapshot(siteEl, meta);
        else if (htmlReader) newSnap = V.htmlToSnapshot(siteEl.innerHTML, meta);
        else throw new Error('No sensor and no HTML reader are loaded.');
        t1 = performance.now();
        newReport = V.analyze(newSnap, { context: { minor: state.minor } });
        t2 = performance.now();
      } catch (e) {
        showError('Veto could not analyse this page: ' + (e && e.message ? e.message : String(e)));
        return;
      }
      runs++;
      snap = newSnap;
      lastTiming = { sense: t1 - t0, analyse: t2 - t1, source: sensor ? 'live page' : 'page HTML' };
      var sig = signature(newReport);
      var changed = sig !== lastSig;
      report = newReport;
      if (changed) {
        lastSig = sig;
        if (handle && typeof handle.update === 'function') {
          try { handle.update(report); } catch (e) { mountOverlay(); }
        } else {
          mountOverlay();
        }
        renderPanel(fromWatch);
      }
      renderTiming();
    }

    function startWatching() {
      stopWatching();
      if (!siteEl || !state.veto) return;
      var cb = function () { if (alive) analyseNow(true); };
      if (V.sensor && typeof V.sensor.watch === 'function') {
        try { stopWatch = stopperOf(V.sensor.watch(siteEl, cb)); } catch (e) { stopWatch = null; }
        if (stopWatch) return;
      }
      if (typeof MutationObserver === 'function') {
        var t = null;
        var mo = new MutationObserver(function () { clearTimeout(t); t = setTimeout(cb, 150); });
        mo.observe(siteEl, { subtree: true, childList: true, attributes: true, characterData: true });
        stopWatch = function () { clearTimeout(t); mo.disconnect(); };
      }
      /* Form state (a ticked box) does not always fire a mutation: listen to input/change too. */
      var onInput = function () { later(function () { analyseNow(true); }, 160); };
      siteEl.addEventListener('change', onInput, true);
      var prev = stopWatch;
      stopWatch = function () { siteEl.removeEventListener('change', onInput, true); if (prev) prev(); };
    }

    function startVeto() {
      if (!state.veto || !siteEl) return;
      if (!core) { showError('The Veto engine is not loaded, so nothing can be analysed. The scene still works without it.'); return; }
      analyseNow(false);
      startWatching();
      if (typeof ResizeObserver === 'function') {
        lastWidth = siteEl.getBoundingClientRect().width;
        resizeObs = new ResizeObserver(function () {
          if (!alive || !siteEl) return;
          var w = siteEl.getBoundingClientRect().width;
          if (Math.abs(w - lastWidth) < 1) return;
          lastWidth = w;
          later(function () { if (handle && report) { try { handle.update(report); } catch (e) { mountOverlay(); } } }, 120);
        });
        resizeObs.observe(siteEl);
      }
    }

    function stopVeto() {
      stopWatching();
      destroyOverlay();
      if (resizeObs) { try { resizeObs.disconnect(); } catch (e) { /* ignore */ } resizeObs = null; }
      report = null; lastSig = ''; runs = 0; lastTiming = null;
      renderPanel(false);
      renderTiming();
    }

    /* ----- scene rendering ----- */
    function renderScene() {
      teardownScene();
      var scene = sceneById(state.sceneId);
      if (!scene) {
        stageEl.innerHTML = '<div class="frame"><div class="frame-bar"><span class="url">about:blank</span></div>' +
          '<div class="site"><p class="pg-empty">' + (scenes.length ? 'Pick a site above.' : 'No fictional sites are loaded. Check that the scene files are included in index.html.') + '</p></div></div>';
        siteEl = null;
        capEl.innerHTML = '';
        renderPanel(false);
        renderTiming();
        return;
      }
      if (V.siteFooter && V.siteFooter.css) injectStyle('veto-site-chrome', V.siteFooter.css);
      injectStyle('veto-scene-css-' + scene.id, scene.css);
      stageEl.className = 'pg-stage' + (state.frame === 'phone' ? ' phone' : '');
      stageEl.innerHTML =
        '<div class="frame bw' + (state.frame === 'phone' ? ' phone' : '') + '">' +
          '<div class="bw-top" aria-hidden="true"><span class="bw-dots"><i></i><i></i><i></i></span>' +
            '<span class="bw-tab"><i class="bw-fav" style="background:' + esc(scene.accent || '#8a8a85') + '"></i><span>' + esc(scene.name || '') + '</span></span></div>' +
          '<div class="frame-bar">' +
            '<span class="addr"><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>' +
              '<span class="url" title="Fictional address">' + esc(scene.domain || '') + '</span></span>' +
            '<span class="fict">Fictional site</span>' +
          '</div>' +
          '<div class="site" lang="' + esc(scene.lang || '') + '"></div>' +
        '</div>';
      siteEl = stageEl.querySelector('.site');
      markStage();
      var ctx = { lang: scene.lang || 'en' };
      try {
        siteEl.innerHTML = scene.html(ctx);
      } catch (e) {
        siteEl.innerHTML = '<p class="pg-empty pg-err">This scene failed to render: ' + esc(e && e.message) + '</p>';
      }
      if (typeof scene.bind === 'function') {
        try { var c = scene.bind(siteEl, ctx); sceneCleanup = typeof c === 'function' ? c : null; }
        catch (e) { sceneCleanup = null; }
      }
      renderCaption();
      syncControls();
      renderPanel(false);
      renderTiming();
      waitForLayout(startVeto);
    }

    /* ----- the visitor's own Veto extension (app/companion.js) ----- */
    /* This site marks the page itself, so an extension stays off it: the stage carries data-veto-ignore. One that says hello can keep
       still by itself, so for that one the attribute goes and it may read the page. After a hand-over it shows everything itself. */
    var own = V.companion || null, ownEl = $('.pg-own'), live = false;
    function markStage() {
      var s = own && own.state();
      if (s && s.state === 'on') stageEl.removeAttribute('data-veto-ignore'); else stageEl.setAttribute('data-veto-ignore', '');
      stageEl.setAttribute('data-veto-stage', '');
    }
    function handOver(on) {
      if (!own || on === live) return;
      live = on;
      if (on) { state.veto = false; stopVeto(); } else { state.veto = true; startVeto(); }
      own.ask(on ? 'show' : 'quiet');
      syncControls();
      renderOwn();
    }
    function sameCodes(a, b) { return a.slice().sort().join('|') === b.slice().sort().join('|'); }
    function renderOwn() {
      var s = own && own.state();
      if (!ownEl) return;
      ownEl.hidden = !s;
      if (!s) return;
      var had = ownEl.contains(document.activeElement), h, act = '';
      if (s.state !== 'on') h = 'Your own Veto is switched off' + (s.state === 'paused' ? ' for this site' : '') + '. Switch it on from your toolbar to let it try this page.';
      else if (live) {
        h = '<b>Your own Veto has this page now.</b> ' + (s.found.length ? 'This is what you get on a real site' + (s.pause ? ': press the button that costs money to see its pause.' : '.')
          : s.kind ? 'It found no tricks, so all you get is a small note.' : s.chars ? 'It found no tricks, so it stays out of sight, as on a real site.' : 'It is looking.');
        act = 'Back to this site’s marks';
      } else {
        var n = s.found.length, codes = report ? (report.findings || []).map(function (f) { return f.code; }) : [], tricks = n === 1 ? 'one trick' : n + ' tricks';
        h = state.veto && report && n && sameCodes(s.found, codes) ? 'Your own Veto read this page too and found the same ' + (n === 1 ? 'trick' : tricks) + '.'
          : n ? 'Your own Veto read this page too and found ' + tricks + '.' : s.chars ? 'Your own Veto read this page too and found no tricks.' : 'Your own Veto is looking at this page.';
        act = 'Let it take over the page';
      }
      if (act) h += ' <button type="button" class="link" data-act="own">' + act + '</button>';
      if (ownEl.innerHTML !== h) { ownEl.innerHTML = h; if (had) { var b = ownEl.querySelector('button'); if (b) b.focus(); } }
    }
    var ownOff = own ? own.on(function (s) {
      var had = stageEl.hasAttribute('data-veto-ignore');
      markStage();
      if (had && !stageEl.hasAttribute('data-veto-ignore')) own.ask('hello');
      if (live && s.state !== 'on') { handOver(false); return; }
      if (s.live && !live) { handOver(true); return; }   // asked for from the toolbar
      if (own.wantShow && s.state === 'on') { own.wantShow = false; handOver(true); return; }
      renderOwn();
    }) : null;
    ownEl.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('[data-act=own]')) handOver(!live); });

    /* The view may be attached to the document a frame after mount: wait until it is laid out. */
    function waitForLayout(fn) {
      var tries = 0;
      var step = function () {
        if (!alive) return;
        if (siteEl && siteEl.isConnected && siteEl.getBoundingClientRect().width > 0) { fn(); return; }
        if (++tries > 30) { fn(); return; }
        raf(step);
      };
      raf(step);
    }
    var rafIds = [];
    function raf(fn) {
      if (typeof requestAnimationFrame !== 'function') { later(fn, 16); return; }
      var id = requestAnimationFrame(function () { rafIds = rafIds.filter(function (x) { return x !== id; }); if (alive) fn(); });
      rafIds.push(id);
    }

    /* ----- side panel: sentences, a list and two small tables ----- */
    function showError(msg) {
      liveEl.innerHTML = '<p class="pg-verdict off">Not analysed.</p>';
      bodyEl.innerHTML = '<p class="pg-err">' + esc(msg) + '</p>';
    }

    function verdictHtml(r) {
      var d = (r.decision && DECISION[r.decision.action]) || DECISION.flag;
      /* one count everywhere: the engine's own tally (tricks + gaps), the same number the card shows */
      var c = r.counts || {};
      var n = typeof c.tricks === 'number' ? c.tricks : (r.findings || []).length;
      var g = typeof c.gaps === 'number' ? c.gaps : (r.truthGaps || []).length;
      var count = n || g
        ? '<p><b>' + n + '</b> trick' + (n === 1 ? '' : 's') + (g ? ' and <b>' + g + '</b> gap' + (g === 1 ? '' : 's') + ' between the page and its fine print' : '') + ' on this page.</p>'
        : '';
      return '<p class="pg-verdict verdict ' + d.cls + '">' + esc(d.word) + '</p>' + count;
    }

    /* Narrow screens: the panel sits under the long page, so one line above the page says what Veto found. */
    function updateJump() {
      if (!jumpEl) return;
      var r = state.veto ? report : null;
      if (!r) { jumpEl.hidden = true; return; }
      var c = r.counts || {};
      var n = typeof c.tricks === 'number' ? c.tricks : (r.findings || []).length;
      var g = typeof c.gaps === 'number' ? c.gaps : (r.truthGaps || []).length;
      jumpEl.hidden = false;
      jumpEl.classList.toggle('off', !n && !g);
      jumpEl.querySelector('.pg-jump-t').textContent = n || g
        ? 'Veto found ' + n + ' trick' + (n === 1 ? '' : 's') + (g ? ' and ' + g + ' gap' + (g === 1 ? '' : 's') : '') + ' on this page. The numbers on the page match the list.'
        : 'Veto checked this page and found nothing.';
    }

    function renderPanel() {
      updateJump();
      renderOwn();
      var scene = sceneById(state.sceneId);
      if (!scene) { liveEl.innerHTML = ''; bodyEl.innerHTML = '<p class="small">No site selected.</p>'; jsonEl.textContent = 'No report yet.'; return; }
      if (live) {
        liveEl.innerHTML = '<p class="pg-verdict off">Your extension has this page now.</p>';
        bodyEl.innerHTML = '';
        jsonEl.textContent = 'This site is not reading the page: no report.';
        return;
      }
      if (!state.veto) {
        liveEl.innerHTML = '<p class="pg-verdict off">Veto is off.</p>';
        bodyEl.innerHTML = '<p>This is the page as anyone without Veto sees it. Would you have spotted the trick? Then switch Veto on.</p>';
        jsonEl.textContent = 'Veto is off: no report.';
        return;
      }
      if (!core) { showError('The Veto engine is not loaded.'); jsonEl.textContent = 'No report.'; return; }
      if (!report) { liveEl.innerHTML = '<p class="pg-verdict off">Reading the page.</p>'; bodyEl.innerHTML = ''; return; }

      var r = report, lang = state.lang, h = [];
      /* quotes from the page keep the page's own wording; an English gloss follows them (app/gloss.js) */
      var sceneLang = (sceneById(state.sceneId) || {}).lang;
      function qh(text, cls) { return V.gloss ? V.gloss.block(text, sceneLang, cls || 'q') : '<span class="' + (cls || 'q') + '">' + esc(text) + '</span>'; }
      liveEl.innerHTML = verdictHtml(r);

      /* why: decision reasons */
      var reasons = (r.decision && r.decision.reasons) || [];
      if (reasons.length) {
        h.push('<ul class="pg-reasons">' + reasons.map(function (x) { return '<li>' + esc(pick(x, lang)) + '</li>'; }).join('') + '</ul>');
      }

      /* pressure, as a sentence with a thin bar */
      if (r.pressure && typeof r.pressure.score === 'number' && r.pressure.level !== 'clear') {
        var high = r.pressure.level === 'high';
        var stakes = (r.pressure.stakes || []).map(function (k) { return STAKE_OWN[k] || k; });
        // the level is the message: a score of 38 can already be "high", so a bar out of 100 would contradict the word
        h.push('<div class="pg-press"><span>How hard this page pushes you: <b>' + esc(LEVEL_WORD[r.pressure.level] || r.pressure.level || '') + '</b>.' +
          (stakes.length ? ' At stake: ' + esc(stakes.join(', ')) + '.' : '') + '</span>' +
          '<span class="pg-steps' + (high ? ' find' : '') + '" role="img" aria-label="Level ' + (high ? 3 : 2) + ' of 3"><i class="on"></i><i class="on"></i><i' + (high ? ' class="on"' : '') + '></i></span></div>');
      }

      /* stacking is a summary, not a numbered trick: several pushes land on the same button */
      /* (when the decision's own reasons already say it, as they do at a pause, it is not repeated) */
      if (r.stacked && (r.stacked.codes || []).length > 1 && !reasons.length) {
        var commitEl = (r.stacked.elementIds || []).map(findEl).filter(Boolean)[0];
        var commitTxt = commitEl ? String(commitEl.textContent || '').replace(/\s+/g, ' ').trim() : '';
        var stTitle = pick(r.stacked.title, lang), stWhy = pick(r.stacked.explain, lang);
        h.push('<p class="pg-stacked">' + (stTitle && stWhy ? '<b>' + esc(stTitle) + '.</b> ' + esc(stWhy)
          : esc(r.stacked.codes.length + ' of these tricks push at the same moment' + (commitTxt ? ', at "' + commitTxt + '"' : '') + '. Together they push harder.')) + '</p>');
      }

      /* findings: numbered like the marks on the page */
      var fs = r.findings || [];
      h.push('<h3>Tricks on this page</h3>');
      if (!fs.length) {
        h.push('<p>None found.' + (scene.kind === 'control' ? ' This is one of our honest control pages: a clean result here is the point.' : '') + '</p>');
      } else {
        h.push('<ol class="found">' + fs.map(function (f, i) {
          var ev = (f.evidence || [])[0];
          var target = (f.elementIds || []).filter(function (id) { return siteEl && findEl(id); })[0];
          var meta = V.PATTERNS && V.PATTERNS[f.pattern];
          return '<li class="pg-f"' + (meta ? ' title="' + esc(pick(meta.name, 'en')) + '"' : '') + '>' +
            '<b>' + esc(pick(f.title, lang) || f.code) + '</b>' +
            (f.explain ? '<p>' + esc(pick(f.explain, lang)) + '</p>' : '') +
            (ev && ev.quote ? qh(ev.quote) : '') +
            (f.ask ? '<p class="ask">' + esc(pick(f.ask, lang)) + '</p>' : '') +
            (target ? '<button type="button" class="link pg-show" data-show="' + esc(target) + '" data-i="' + i + '">Show on the page</button>' : '') +
          '</li>';
        }).join('') + '</ol>');
      }

      /* truth gaps: claim vs fine print */
      var gs = r.truthGaps || [];
      if (gs.length) {
        h.push('<h3>Claim vs fine print</h3>' + gs.map(function (g) {
          return '<div class="pg-gap"><b>' + esc(GAP_WORD[g.kind] || g.kind) + '</b>' +
            (g.claim && g.claim.quote ? '<div class="callout claim"><small>The page says</small>' + qh(g.claim.quote) + '</div>' : '') +
            (g.fact && g.fact.quote ? '<div class="callout"><small>The ' + esc(g.fact.source || 'fine print') + ' says</small>' + qh(g.fact.quote) + '</div>' : '') +
            (g.explain ? '<p class="small">' + esc(pick(g.explain, lang)) + '</p>' : '') + '</div>';
        }).join(''));
      }

      /* true cost */
      var tc = r.trueCost;
      if (tc) {
        var unit = esc(tc.unit || 'units');
        var planTxt = (tc.plan || []).map(function (p) { return (p.count > 1 ? p.count + ' × ' : '') + fmtUnits(p.units, lang) + ' ' + unit; }).join(' + ');
        h.push('<details class="pg-more"><summary>What it really costs</summary><table><tbody>' +
          (tc.item ? '<tr><th scope="row">You want</th><td>' + (tc.item.name ? esc(tc.item.name) + ' (' : '') + esc(fmtUnits(tc.item.units, lang)) + ' ' + unit + (tc.item.name ? ')' : '') + '</td></tr>' : '') +
          (planTxt ? '<tr><th scope="row">' + (tc.covered ? 'Nothing to buy' : tc.approx ? 'A way (not every mix checked)' : 'Cheapest way') + '</th><td>' + esc(planTxt) + '</td></tr>' : '') +
          (tc.spend ? '<tr><th scope="row">' + (tc.approx ? 'You pay about' : 'You pay') + '</th><td><b>' + esc(fmtMoney(tc.spend, lang)) + '</b></td></tr>' : '') +
          (typeof tc.leftoverUnits === 'number' ? '<tr><th scope="row">Left over</th><td>' + esc(tc.leftoverUnits) + ' ' + unit + (tc.leftoverValue ? ' (' + esc(fmtMoney(tc.leftoverValue, lang)) + ' you cannot spend on this)' : '') + '</td></tr>' : '') +
          (tc.picked && !tc.picked.cheapest && typeof tc.picked.units === 'number' ? '<tr><th scope="row">The page picked</th><td>' + esc(fmtUnits(tc.picked.units, lang)) + ' ' + unit + ' for ' + esc(fmtMoney({ amount: tc.picked.price, currency: tc.picked.currency || (tc.spend && tc.spend.currency) || 'EUR' }, lang)) +
            (typeof tc.picked.leftoverUnits === 'number' ? ', ' + esc(fmtUnits(tc.picked.leftoverUnits, lang)) + ' left over' : '') +
            (tc.picked.covers !== false && tc.picked.overpay && tc.picked.overpay.amount > 0 ? ': <b>' + esc(fmtMoney(tc.picked.overpay, lang)) + ' more</b> than ' + (tc.approx ? 'the way above' : 'the cheapest way') : (tc.picked.covers === false ? ': it does not cover it' : '')) + '</td></tr>' : '') +
          (typeof tc.eurPerUnit === 'number' ? '<tr><th scope="row">Per ' + unit.replace(/s$/, '') + '</th><td>' + esc(fmtMoney({ amount: tc.eurPerUnit, currency: 'EUR' }, lang, 4)) + '</td></tr>' : '') +
        '</tbody></table></details>');
      }

      /* commitment X-ray */
      var cm = r.commitment;
      if (cm) {
        var nf = cm.notFound || [];
        h.push('<details class="pg-more"><summary>What you sign up for</summary><table><tbody>' + COMMIT_FIELDS.map(function (f) {
          var c = cm[f[0]];
          if (c && c.value != null) {
            var shown = f[0] === 'price' && c.shown && typeof c.shown.amount === 'number' && c.shown.amount !== c.value.amount
              ? ' <span class="small">(the page first showed ' + esc(fmtMoney(c.shown, lang)) + ')</span>' : '';
            var val = f[0] === 'minTerm' && typeof c.value === 'number' ? c.value + ' month' + (c.value === 1 ? '' : 's') : fmtValue(c.value, lang);
            return '<tr><th scope="row">' + f[1] + '</th><td>' + esc(val) + shown + (c.quote ? qh(c.quote, 'q small') : '') + '</td></tr>';
          }
          if (f[0] === 'price' && cm.priceVaries) return '<tr><th scope="row">' + f[1] + '</th><td>Depends on what you choose' + (cm.priceVaries.quote ? qh(cm.priceVaries.quote, 'q small') : '') + '</td></tr>';
          var miss = nf.indexOf(f[0]) >= 0;
          return '<tr><th scope="row">' + f[1] + '</th><td class="' + (miss ? 'nf' : '') + '">' + (miss ? 'Not stated anywhere on the page' : 'Not applicable') + '</td></tr>';
        }).join('') + '</tbody></table>' +
          (r.minimumCost && r.minimumCost.line ? '<p>' + esc(pick(r.minimumCost.line, lang)) + '</p>' : '') + '</details>');
      }

      /* help */
      var help = (r.decision && r.decision.help) || [];
      if (help.length) {
        h.push('<h3>Real people who can help</h3><ul class="pg-help">' + help.map(function (x) {
          return '<li><b>' + esc(x.name) + '</b>' + (x.contact ? ': ' + esc(x.contact) : '') + (x.url ? ' <span class="small">(' + esc(String(x.url).replace(/^https?:\/\//, '').replace(/\/$/, '')) + ')</span>' : '') + '</li>';
        }).join('') + '</ul>');
      }

      /* quotes check */
      var vq = null;
      if (typeof V.verifyQuotes === 'function' && snap) { try { vq = V.verifyQuotes(r, snap); } catch (e) { vq = null; } }
      var qok = vq ? vq.ok : r.quotesVerified;
      h.push('<p class="src" style="margin-top:16px">' +
        (qok === true ? 'Every quote above is copied word for word from the page or its fine print.'
          : (qok === false ? 'Warning: ' + (vq && vq.bad ? vq.bad.length : 'some') + ' quote(s) could not be found word for word on the page.' : 'Quote check not available.')) + '</p>');

      bodyEl.innerHTML = h.join('');
      fillJson();
    }
    /* The raw report is for developers: only serialise it when its section is open. */
    function fillJson() {
      if (!rawEl || !rawEl.open || !report) return;
      try { jsonEl.textContent = JSON.stringify(report, null, 2); } catch (e) { jsonEl.textContent = 'The report could not be serialised.'; }
    }

    function renderTiming() {
      if (!state.veto || !lastTiming) { timingEl.textContent = ''; return; }
      timingEl.textContent = 'Read the ' + lastTiming.source + ' in ' + fmtMs(lastTiming.sense) + ', analysed in ' + fmtMs(lastTiming.analyse) +
        ' on this device. Nothing left it.' + (runs > 1 ? ' Re-checked ' + (runs - 1) + ' time' + (runs === 2 ? '' : 's') + ' as the page changed.' : '');
    }

    function findEl(id) {
      if (!siteEl || !id) return null;
      try {
        var q = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : String(id).replace(/["\\]/g, '\\$&');
        return siteEl.querySelector('[data-veto-id="' + q + '"]') || siteEl.querySelector('#' + q);
      } catch (e) { return null; }
    }

    function logAction(a) {
      var txt = typeof a === 'string' ? a : (a && (a.label || a.type || a.action || a.choice)) || 'action';
      actions.unshift(new Date().toLocaleTimeString() + ': ' + txt);
      actions = actions.slice(0, 6);
      logBox.hidden = false;
      logList.innerHTML = actions.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('');
    }

    /* ----- events ----- */
    /* Buttons on the fictional pages that lead nowhere say so here; "Privacy settings" reopens the page's choices, so
       those are brought into view. The pages themselves are test fixtures and stay as they are. */
    function onSceneButton(e) {
      var b = siteEl && siteEl.contains(e.target) && e.target.closest ? e.target.closest('button') : null;
      var note = el.querySelector('.pg-note');
      if (!b) return;
      note.textContent = b.getAttribute('data-veto-id') === 'ml-subscribe' ? 'This is a demo page: the Subscribe button does nothing here.' : '';
      if (b.getAttribute('data-act') !== 'reopen') return;
      later(function () {
        var choice = Array.prototype.filter.call(siteEl.querySelectorAll('[data-veto-group="consent"]'), function (n) { return n.getClientRects().length; })[0];
        var box = choice, head = null;
        while (box && box !== siteEl && !head) {
          head = Array.prototype.filter.call(box.querySelectorAll('h2'), function (n) { return n.getClientRects().length; })[0] || null;
          box = box.parentElement;
        }
        V.showResult(head || choice, { focus: true });
      }, 0);
    }

    function onClick(e) {
      var t = e.target.closest ? e.target.closest('button') : null;
      if (!t || !el.contains(t) || (siteEl && siteEl.contains(t))) return;
      if (t.getAttribute('data-act') === 'page-en') {
        V.sceneEn.set(!sceneById(state.sceneId).original);
        renderScene();
        var again = capEl.querySelector('[data-act=page-en]');
        if (again) again.focus({ preventScroll: true });
        return;
      }
      var sceneBtn = t.getAttribute('data-scene');
      if (sceneBtn) {
        if (sceneBtn !== state.sceneId) { state.sceneId = sceneBtn; persist(); syncHash(); el.querySelector('.pg-note').textContent = ''; renderScene(); }
        return;
      }
      if (t.getAttribute('data-act') === 'jump') {
        var side = el.querySelector('.pg-side');
        if (side) { try { side.scrollIntoView({ block: 'start' }); } catch (x) { side.scrollIntoView(); } var hd = side.querySelector('h2'); if (hd) { hd.setAttribute('tabindex', '-1'); hd.focus({ preventScroll: true }); } }
        return;
      }
      if (t.getAttribute('data-act') === 'copy') {
        copyText(jsonEl.textContent, jsonEl, el.querySelector('.pg-copy-status'));
        return;
      }
      var show = t.getAttribute('data-show');
      if (show) { flash(show); return; }
      var group = t.parentNode && t.parentNode.getAttribute && t.parentNode.getAttribute('data-ctl');
      var v = t.getAttribute('data-v');
      if (!group || !v || state[group] === v) return;
      // Veto's language is one setting for the whole site: write it, and the settings listener redraws this view
      if (group === 'lang' && typeof app.set === 'function') { app.set({ lang: v }); return; }
      state[group] = v;
      persist();
      syncControls();
      if (group === 'frame') {
        stageEl.classList.toggle('phone', v === 'phone');
        var fr = stageEl.querySelector('.frame');
        if (fr) fr.classList.toggle('phone', v === 'phone');
        if (state.veto && report) waitForLayout(function () { analyseNow(false); mountOverlay(); });
      } else if (group === 'lang' && pageChanged()) {
        renderScene();
      } else if (group === 'lang' || group === 'mode') {
        mountOverlay();
        renderPanel(false);
        if (group === 'lang') renderCaptionGoal();
      }
    }

    /* One plain sentence under the frame; the agent goal follows the Veto language. */
    function renderCaption() {
      var scene = sceneById(state.sceneId);
      if (!scene) { capEl.innerHTML = ''; return; }
      capEl.innerHTML =
        (scene.who ? 'Picture ' + esc(scene.who.charAt(0).toLowerCase() + scene.who.slice(1)) + '. ' : '') +
        ((V.sceneEn && V.sceneEn.caption(scene)) || 'The page is in ' + esc(LANG_NAME[scene.lang] || scene.lang || 'an unknown language') + '.');
    }
    function renderCaptionGoal() { renderCaption(); }

    function flash(id) {
      var target = findEl(id);
      if (!target) return;
      var reduce = (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches) || document.documentElement.classList.contains('calm');
      try { target.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' }); } catch (e) { target.scrollIntoView(); }
      target.classList.add('pg-flash');
      later(function () { target.classList.remove('pg-flash'); }, 1800);
    }

    function onChange(e) {
      var t = e.target;
      if (!t || (siteEl && siteEl.contains(t))) return;
      var k = t.getAttribute && t.getAttribute('data-ctl');
      if (k === 'veto') {
        if (live) { handOver(false); return; }   // ticking the site's own switch takes the page back from the extension
        state.veto = t.checked;
        persist();
        syncControls();
        if (state.veto) { renderPanel(false); waitForLayout(startVeto); } else stopVeto();
      } else if (k === 'minor') {
        if (typeof app.set === 'function') { app.set({ minor: t.checked }); return; }   // the global setting, followed below
        state.minor = t.checked;
        syncControls();
        if (state.veto && siteEl) { lastSig = ''; destroyOverlay(); analyseNow(false); }
      }
    }

    el.addEventListener('click', onClick);
    el.addEventListener('click', onSceneButton);
    el.addEventListener('change', onChange);

    var optsEl = el.querySelector('.pg-opts'), wideMq = root.matchMedia ? root.matchMedia('(min-width: 641px)') : null;
    var onWide = function () { if (wideMq && wideMq.matches && optsEl) optsEl.open = true; };
    if (wideMq && wideMq.addEventListener) wideMq.addEventListener('change', onWide);

    var unsub = null;
    if (typeof app.onSettings === 'function') {
      try {
        unsub = app.onSettings(function (s, changed) {
          if (!alive) return;
          s = s || app.settings || {};
          var redo = false;
          if (changed && changed.indexOf('country') >= 0) { lastSig = ''; destroyOverlay(); if (state.veto) analyseNow(false); }
          if (LANGS.indexOf(s.lang) >= 0 && s.lang !== state.lang) { state.lang = s.lang; redo = true; }
          if (typeof s.minor === 'boolean' && s.minor !== state.minor) { state.minor = s.minor; lastSig = ''; destroyOverlay(); if (state.veto) analyseNow(false); }
          syncControls();
          if (redo && pageChanged()) renderScene();
          else if (redo) { mountOverlay(); renderPanel(false); renderCaptionGoal(); }
        });
      } catch (e) { unsub = null; }
    }

    renderPicker();
    syncControls();
    renderScene();


    return function cleanup() {
      alive = false;
      el.removeEventListener('click', onClick);
      el.removeEventListener('click', onSceneButton);
      el.removeEventListener('change', onChange);
      if (wideMq && wideMq.removeEventListener) wideMq.removeEventListener('change', onWide);
      if (sideMq && sideMq.removeEventListener) sideMq.removeEventListener('change', onSideMq);
      if (typeof unsub === 'function') { try { unsub(); } catch (e) { /* ignore */ } }
      if (ownOff) ownOff();
      if (live) { live = false; own.ask('quiet'); }
      timers.forEach(clearTimeout); timers = [];
      if (typeof cancelAnimationFrame === 'function') rafIds.forEach(cancelAnimationFrame);
      rafIds = [];
      teardownScene();
      siteEl = null;
      el.innerHTML = '';
    };
  }

  (V.views = V.views || []).push({ id: 'playground', title: 'Playground', order: 2, mount: mount });
})(typeof globalThis !== 'undefined' ? globalThis : this);
