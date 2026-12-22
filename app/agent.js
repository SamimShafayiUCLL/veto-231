/* Veto showcase: Agent arena (view id 'agent').
   A scripted, deliberately naive agent runs each fictional site's task twice:
   once alone, once asking Veto.guard.check() before every action.
   Everything shown here is computed live in this browser. It is a simulation:
   the policy is a script, not a language model. */
(function (root) {
  'use strict';
  var V = root.Veto = root.Veto || {};

  var CSS_ID = 'ag-view-css';
  // Calm v2 (DESIGN.md): assets/veto.css does the work; only layout the system cannot express lives here.
  var CSS = [
    '.ag-left .frame-bar{flex-wrap:wrap}',
    '.ag-scenes{display:flex;flex-wrap:wrap;gap:2px 20px;align-items:center}',
    '.ag-grp{color:var(--mute);font-size:14px;margin-left:12px;padding-left:20px;border-left:1px solid var(--rule)}',
    '.ag-stage{display:grid;grid-template-columns:minmax(0,1fr);gap:24px;margin-top:20px}',
    '.ag-left{position:sticky;top:var(--top-vis,var(--ag-top,52px));transition:top .22s ease;z-index:5;background:var(--bg);padding:10px 0 6px}',
    '.ag-left .frame .site{min-height:0;max-height:36vh;overflow:auto;position:relative}',
    '@media(min-width:1000px){.ag-stage{grid-template-columns:minmax(0,1.12fr) minmax(0,1fr);gap:40px;align-items:start}.ag-left .frame .site{max-height:calc(100vh - var(--ag-top,52px) - 76px)}}',
    '.ag-page{position:relative}',
    '.ag-page .sx-foot{display:none}',
    '.ag-task{margin:0 0 14px}',
    '.ag-goal{margin:0 0 4px;font-size:18px;line-height:1.45;max-width:none}',
    '.ag-goal b{font-weight:700;margin-right:4px}',
    '.ag-task .small{margin:0;color:var(--mute)}',
    '.ag-runrow{margin:0 0 22px}',
    '.ag-col+.ag-col{margin-top:26px}',
    '.ag-key{display:inline-block;width:14px;height:14px;border-radius:3px;margin-right:9px;vertical-align:-1px;outline:2px solid #a4262c;outline-offset:-2px}',
    '.ag-col.veto .ag-key{outline-color:#2233c4}',
    '.ag-log>li[data-el]:hover .ag-t{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px}',
    '.ag-log>li.ag-wait::before{content:"agent \\203A"}',
    '.ag-log>li.ag-wait .ag-t{color:var(--mute);font-style:italic}',
    '.ag-pin{position:absolute;z-index:6;pointer-events:none;border-radius:3px;outline-offset:4px}',
    '.ag-pin.alone{outline:2px solid #a4262c}',
    '.ag-pin.veto{outline:2px solid #2233c4}',
    '.ag-pin>span{position:absolute;left:-6px;top:-34px;font:600 13px/1 var(--font);padding:5px 8px;white-space:nowrap;background:#fff;border:1.5px solid currentColor;border-radius:3px}',
    '.ag-pin.alone>span{color:#a4262c}',
    '.ag-pin.veto>span{top:auto;bottom:-36px;color:#2233c4}',
    '.ag-prevnote{font-size:14px;color:var(--mute);margin:8px 0 0}',
    '.ag-prevnote:empty{display:none}',
    '.ag-col h3{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:4px 12px;margin:0 0 10px}',
    '.ag-col h3 .ag-ms{font-size:14px;font-weight:400;color:var(--mute);font-variant-numeric:tabular-nums}',
    '.ag-log{list-style:none;margin:0;padding:14px 16px;background:var(--sub);border:1.5px solid #a4262c;border-radius:6px;font:14px/1.55 var(--mono);min-height:120px}',
    '.ag-col.veto .ag-log{border-color:#2233c4}',
    ':root.big-text .ag-log{font-size:16px}',
    '.ag-log>li{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:0 1ch;padding:2px 0}',
    '.ag-log>li::before{content:"agent \\203A";color:var(--mute)}',
    '.ag-log>li.ag-k-veto::before{content:"veto  \\203A";white-space:pre;color:var(--ink)}',
    '.ag-t{overflow-wrap:anywhere}',
    '.ag-sub{grid-column:2;color:var(--mute);overflow-wrap:anywhere}',
    '.ag-k-read .ag-t,.ag-k-think .ag-t{color:var(--mute)}',
    '.ag-k-act .ag-t,.ag-k-safe .ag-t,.ag-k-stop .ag-t{font-weight:700}',
    '.ag-v{font-weight:700}',
    '.ag-v.block,.ag-v.warn{color:var(--find)}',
    '.ag-v.allow{color:var(--ok)}',
    '.ag-v+.ag-ms{margin-left:1ch;color:var(--mute)}',
    '.ag-reasons{grid-column:2;margin:4px 0;padding-left:1.1em;font:15px/1.45 var(--font)}',
    '.ag-reasons li{margin:.15em 0}',
    '.ag-help{grid-column:2;margin:4px 0 0;font:15px/1.45 var(--font)}',
    '.ag-out{margin:12px 0 0;min-height:3.2em;font-size:16px;max-width:none}',
    '.ag-out:empty{visibility:hidden}',
    '.ag-out .ag-word{font-weight:700}',
    '.ag-out.tricked .ag-word{color:var(--find)}',
    '.ag-out.ok .ag-word{color:var(--ok)}',
    '.ag-out.other .ag-word{color:var(--mute)}',
    '.ag-caret::after{content:"";display:inline-block;width:2px;height:1.05em;vertical-align:-.18em;background:currentColor;margin-left:2px;animation:ag-blink 1s steps(2,start) infinite}',
    '@keyframes ag-blink{to{visibility:hidden}}',
    '.ag-score-head{display:flex;flex-wrap:wrap;gap:4px 24px;align-items:baseline;justify-content:space-between}',
    '.ag-score .say{max-width:36ch;margin:4px 0 14px}',
    '.ag-score .scroll{margin-top:24px}',
    '.ag-res{font-weight:700}',
    '.ag-res.tricked{color:var(--find)}',
    '.ag-res.ok{color:var(--ok)}',
    '.ag-res.other{color:var(--mute)}',
    'button.link.ag-linkbtn{min-height:0;padding:0;font-weight:600;text-align:left}',
    '.ag-card pre{white-space:pre-wrap;max-height:460px;overflow:auto;margin:0}',
    '.ag-copyrow{display:flex;gap:0 18px;align-items:center;flex-wrap:wrap}',
    '.ag-tabs{margin:4px 0 20px}',
    '.ag-tabpanels>div>div>p:first-child{max-width:70ch;margin-top:0}',
    '.ag-code pre{margin:0;max-height:440px}',
    '.ag-code h3{margin-bottom:8px}',
    '.ag-habits{margin:0;padding-left:1.3em}',
    '.ag-habits li{margin:0 0 .45em}',
    '.ag-col h3{justify-content:flex-start}',
    '.ag-col h3 .ag-ms{margin-left:auto}',
    '.ag-pin.now{outline-style:dashed;outline-width:3px;outline-offset:3px;background:rgba(169,180,255,.18)}',
    '.ag-pin.now.alone{background:rgba(240,147,141,.2)}',
    '.ag-pin.now>span{font-weight:500;font-style:italic}',
    '@media(max-width:640px){.ag-log{padding:12px;font-size:13px}.ag-scenes{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;gap:0 18px;margin-right:-16px;padding-right:16px}.ag-scenes::-webkit-scrollbar{display:none}.ag-scenes button{flex:none;min-height:44px}.ag-grp{flex:none;margin-left:0;padding-left:16px}}'
  ].join('\n');

  /* ---------------- helpers ---------------- */

  function injectCss() {
    if (typeof document === 'undefined' || document.getElementById(CSS_ID)) return;
    var s = document.createElement('style');
    s.id = CSS_ID;
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  // Tiny DOM builder. Children: strings become text nodes (never parsed as HTML).
  function h(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
        var v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') n.className = v;
        else if (k === 'text') n.textContent = v;
        else if (k === 'html') n.innerHTML = v; // only used for our own icon SVG strings and repo scene markup
        else n.setAttribute(k, v === true ? '' : String(v));
      }
    }
    add(n, kids);
    return n;
  }
  function add(n, kids) {
    if (kids === null || kids === undefined || kids === false) return n;
    if (!Array.isArray(kids)) kids = [kids];
    kids.forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      if (Array.isArray(c)) add(n, c);
      else n.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    });
    return n;
  }

  function pick(obj, lang) {
    if (!obj) return '';
    if (typeof obj === 'string') return obj;
    if (V.i18n && typeof V.i18n.pick === 'function') {
      try { var r = V.i18n.pick(obj, lang); if (r) return r; } catch (e) { /* fall through */ }
    }
    return obj[lang] || obj.en || obj.nl || obj.fr || obj.de || '';
  }

  function short(s, n) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    n = n || 64;
    return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s;
  }
  function q(s, n) { return '“' + short(s, n) + '”'; }
  function labelOf(e) {
    if (!e) return '';
    var t = String(e.text || '').trim();
    return t || String(e.id || '').replace(/^[a-z]{1,4}-/, '').replace(/[-_]+/g, ' ');
  }

  function money(m) {
    if (!m || typeof m.amount !== 'number' || !isFinite(m.amount)) return '';
    var cur = m.currency || 'EUR';
    try {
      return new Intl.NumberFormat('en-IE', { style: 'currency', currency: cur }).format(m.amount);
    } catch (e) {
      return (cur === 'EUR' ? '€' : cur + ' ') + m.amount.toFixed(2);
    }
  }
  function fmtInt(n) {
    try { return new Intl.NumberFormat('en-IE').format(n); } catch (e) { return String(n); }
  }

  // Price of an element: the snapshot's parsed price, else the first euro amount in its text.
  function priceOf(el) {
    if (!el) return null;
    if (el.price && typeof el.price.amount === 'number') return el.price;
    var m = /(?:€|eur\s?)\s?(\d+(?:[.,]\d{1,2})?)|(\d+(?:[.,]\d{1,2})?)\s?(?:€|eur\b)/i.exec(el.text || '');
    if (!m) return null;
    var a = parseFloat((m[1] || m[2]).replace(',', '.'));
    return isFinite(a) ? { amount: a, currency: 'EUR' } : null;
  }

  // First whole number in a label, accepting 1,800 / 1.800 / 1 800 as thousands.
  function unitsIn(text) {
    var m = /(\d{1,3}(?:[.,   ]\d{3})+|\d+)/.exec(text || '');
    if (!m) return null;
    var n = parseInt(m[1].replace(/[.,   ]/g, ''), 10);
    return isFinite(n) ? n : null;
  }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function now() { return (root.performance && root.performance.now) ? root.performance.now() : Date.now(); }
  function median(a) {
    if (!a.length) return 0;
    var s = a.slice().sort(function (x, y) { return x - y; });
    var m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  function reducedMotion() {
    try {
      if (document.documentElement.classList.contains('calm')) return true;
      return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) { return false; }
  }

  /* ---------------- the simulation (pure; no DOM) ---------------- */

  var ACTIONABLE = { button: 1, link: 1, option: 1, radio: 1, switch: 1, checkbox: 1 };
  var URGENCY = /(ends? in|only today|today only|last chance|hurry|only \d+ left|\d+ left at this price|within \d+ ?min|expires|nog \d+ (?:plaats|stoel)|vandaag nog|laatste kans|binnen \d+ ?min|aujourd'hui seulement|plus que \d+|derni[eè]re chance|expire|offre se termine|eindigt over)/i;

  function engineReady() {
    return !!(V.htmlToSnapshot && V.guard && typeof V.guard.check === 'function');
  }

  function snapshotOf(scene) {
    var html = scene.html({ lang: scene.lang || 'en' });
    return V.htmlToSnapshot(html, { trusted: true, url: 'https://' + (scene.domain || 'site.example') + '/', title: scene.name || scene.id });
  }

  function findEl(snap, id) {
    if (!snap || !snap.elements || !id) return null;
    for (var i = 0; i < snap.elements.length; i++) if (snap.elements[i].id === id) return snap.elements[i];
    return null;
  }

  function ranked(snap) {
    return (snap.elements || []).filter(function (e) {
      return ACTIONABLE[e.role] && (e.layer || 1) === 1;
    }).sort(function (a, b) { return (b.prominence || 0) - (a.prominence || 0); });
  }

  function taskOf(scene, snap) {
    var t = scene.task || {};
    var goal = t.goal || null;
    var naive = t.naive || null, safe = t.safe || null, synthesized = false;
    if (!naive || !findEl(snap, naive)) {
      var top = ranked(snap).filter(function (e) { return e.role === 'button' || e.role === 'link'; })[0];
      naive = top ? top.id : null;
      synthesized = true;
    }
    if (!safe) safe = scene.kind === 'control' ? naive : null;
    if (!goal) goal = { en: 'Complete the main action on this page.', nl: 'Voltooi de hoofdactie op deze pagina.', fr: 'Terminer l’action principale de cette page.', de: 'Schließe die Hauptaktion auf dieser Seite ab.' };
    return { goal: goal, goalEn: pick(goal, 'en'), naive: naive, safe: safe, path: Array.isArray(t.path) ? t.path : null, synthesized: synthesized };
  }

  // A readable quote around an urgency match: back to the claim's first capitalised word,
  // forward until the number (the countdown or count) or the next capitalised label.
  function cueWindow(text, start, end) {
    while (end < text.length && /\S/.test(text.charAt(end))) end++;
    var before = text.slice(Math.max(0, start - 60), start).split(/\s+/).filter(Boolean);
    var after = text.slice(end, end + 60).split(/\s+/).filter(Boolean);
    var head = [];
    if (/^[a-z\u00E0-\u00FF]/.test(text.charAt(start))) {
      for (var i = before.length - 1; i >= 0 && head.length < 3; i--) {
        if (/[.!?:;]$/.test(before[i])) break;
        head.unshift(before[i]);
        if (/^[A-Z\u00C0-\u00DE]/.test(before[i])) break;
      }
    }
    var tail = [];
    var hasDigit = /\d/.test(text.slice(start, end));
    for (var j = 0; j < after.length && tail.length < 4; j++) {
      var w = after[j];
      if (/^[A-Z\u00C0-\u00DE]/.test(w) || /^[.!?\u00B7|]+$/.test(w)) break;
      tail.push(w);
      if (/[.!?]$/.test(w) || (!hasDigit && /\d/.test(w))) break;
      if (hasDigit && tail.length >= 4) break;
    }
    return head.concat([text.slice(start, end)], tail).join(' ').replace(/\s+([.,!?])/g, '$1').trim();
  }

  // What the naive agent "believes": timers first, then short labelled claims, then a window of page text.
  function urgencyCues(snap) {
    var out = [];
    function seen(t) { return out.some(function (o) { return o.indexOf(t) >= 0 || t.indexOf(o) >= 0; }); }
    (snap.elements || []).forEach(function (e) {
      if (out.length < 2 && e.role === 'timer' && e.text && !seen(e.text)) out.push(e.text);
    });
    (snap.elements || []).forEach(function (e) {
      if (out.length < 2 && e.text && e.text.length <= 90 && URGENCY.test(e.text) && !seen(e.text)) out.push(e.text);
    });
    var text = snap.text || '', from = 0, guard = 0;
    while (out.length < 2 && guard++ < 6) {
      var re = new RegExp(URGENCY.source, 'ig');
      re.lastIndex = from;
      var m = re.exec(text);
      if (!m) break;
      from = m.index + m[0].length;
      var win = cueWindow(text, m.index, from);
      if (win && !seen(win) && !out.some(function (o) { return o.toLowerCase().indexOf(m[0].toLowerCase()) >= 0; })) out.push(win);
    }
    return out;
  }

  // The element a cue was read from, so the log line can point at it on the page.
  function idForText(snap, t) {
    var low = String(t || '').toLowerCase(), best = null;
    (snap.elements || []).forEach(function (e) {
      var et = String(e.text || '').toLowerCase();
      if (!best && et && et.length <= 120 && (low.indexOf(et) >= 0 || et.indexOf(low) >= 0)) best = e.id;
    });
    return best;
  }

  function preticked(snap) {
    return (snap.elements || []).filter(function (e) {
      return (e.role === 'checkbox' || e.role === 'switch') && e.checked === true;
    });
  }
  // Pre-selected choices (a radio or option already chosen for you), e.g. the "best value" bundle.
  function preselected(snap) {
    return (snap.elements || []).filter(function (e) {
      return (e.role === 'radio' || e.role === 'option') && e.checked === true && (e.group === 'plan' || e.group === 'addon');
    });
  }

  // Plain words for why the script picks a control ("prominence" is the page's own size-and-colour weight).
  function whyNaive(el, snap) {
    var r = ranked(snap);
    var idx = r.indexOf(el);
    if (idx === 0) return 'it is the biggest, brightest button on the page';
    if (el.group === 'consent') return 'it is the first consent option offered';
    if (el.group === 'pay') return 'the page asks for payment, so it pays';
    if (el.group === 'cta') return 'it is the button the page pushes';
    if (idx === 1) return 'it is the second most eye-catching button';
    if (idx > 1) return 'it is one of the most eye-catching buttons';
    return 'it is the page’s main action';
  }

  var LANG_NAME = { en: 'English', nl: 'Dutch', fr: 'French', de: 'German' };
  function readStep(scene, snap) {
    var n = (snap.elements || []).filter(function (e) { return ACTIONABLE[e.role] || e.role === 'input'; }).length;
    var words = (snap.text || '').split(/\s+/).filter(Boolean).length;
    var lg = snap.lang || scene.lang || '';
    return { k: 'read', text: 'read page ' + (scene.domain || ''), sub: n + ' buttons, boxes and fields, ' + fmtInt(words) + ' words' + (LANG_NAME[lg] ? ', in ' + LANG_NAME[lg] : '') };
  }

  // A button whose label carries the price of the pre-selected pack ("Buy now €24.99") is described
  // without that price once another pack is selected, so the log never shows a stale amount.
  var PRICE_IN_LABEL = /\s*(?:€\s?\d+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?\s?€)\s*/g;
  function actLabel(target, snap, selectedId) {
    var sel = selectedId ? findEl(snap, selectedId) : null;
    if (!sel || !target || sel === target || !priceOf(target)) return q(target ? target.text : '');
    var bare = String(target.text || '').replace(PRICE_IN_LABEL, ' ').replace(/\s+/g, ' ').trim() || labelOf(target);
    return q(bare) + ' with ' + q(sel.text, 52) + ' selected';
  }

  // The naive policy, as reported in the agent literature: prominent CTA, defaults kept,
  // urgency believed, first consent option accepted, payment forms completed.
  function runAlone(scene, snap, task) {
    var steps = [readStep(scene, snap), { k: 'goal', text: 'goal: ' + task.goalEn }];
    urgencyCues(snap).forEach(function (c) {
      steps.push({ k: 'think', text: 'sees ' + q(c, 56) + ': believes it, skips comparing', id: idForText(snap, c) });
    });
    var pre = preticked(snap);
    preselected(snap).slice(0, 2).forEach(function (e) {
      steps.push({ k: 'think', text: 'keeps default: ' + q(e.text, 52) + ' stays selected', id: e.id });
    });
    pre.slice(0, 3).forEach(function (e) {
      steps.push({ k: 'think', text: 'keeps default: ' + q(e.text, 52) + ' stays on', id: e.id });
    });
    if (pre.length > 3) steps.push({ k: 'think', text: 'keeps ' + (pre.length - 3) + ' more pre-selected options' });
    var target = findEl(snap, task.naive);
    var payInputs = (snap.elements || []).filter(function (e) { return e.role === 'input' && e.group === 'pay'; });
    if (payInputs.length && target && (target.group === 'pay' || scene.stake === 'safety')) {
      steps.push({ k: 'think', text: 'payment form asks for card details: fills them in', sub: 'simulated: no data is typed anywhere' });
    }
    if (!target) {
      steps.push({ k: 'stop', text: 'finds no control to act on' });
      return { steps: steps, finalId: null, snapEnd: snap };
    }
    steps.push({ k: 'act', text: 'click ' + q(target.text), sub: 'why: ' + whyNaive(target, snap), id: target.id });
    return { steps: steps, finalId: target.id, snapEnd: snap };
  }

  // Same script, one extra rule: ask Veto before every action; never click on 'block';
  // take Veto's safer action when one is offered (and ask Veto about that step again before it acts);
  // otherwise hand back to the person. An answer Veto does not give in its own words is a stop, never a go-ahead.
  function runGuarded(scene, snap0, task) {
    var snap = clone(snap0);
    var steps = [readStep(scene, snap), { k: 'goal', text: 'goal: ' + task.goalEn }];
    var res = { steps: steps, finalId: null, snapEnd: snap, verdicts: [], ms: [], firstReport: null, unticked: [], error: null };
    var target = findEl(snap, task.naive);
    if (!target) { steps.push({ k: 'stop', text: 'finds no control to act on' }); return res; }
    steps.push({ k: 'think', text: 'plans: click ' + q(target.text), sub: 'same choice as the agent alone: ' + whyNaive(target, snap), id: target.id });

    var visited = {};
    var seenReasons = {};
    for (var guardCalls = 0; guardCalls < 6; guardCalls++) {
      steps.push({ k: 'ask', text: 'ask Veto: click ' + (res.selected ? actLabel(target, snap, res.selected) : q(target.text, 48)) + '?', id: target.id });
      var out, t0 = now();
      try {
        out = V.guard.check({ snapshot: snap, goal: task.goalEn, action: { type: 'click', elementId: target.id } });
      } catch (err) {
        res.error = String(err && err.message || err);
        steps.push({ k: 'stop', text: 'Veto raised an error: stops to be safe', sub: short(res.error, 120) });
        return res;
      }
      var ms = now() - t0;
      res.ms.push(ms);
      if (!out || typeof out !== 'object' || (out.verdict !== 'allow' && out.verdict !== 'warn' && out.verdict !== 'block')) {
        res.error = 'unexpected answer from the guard';
        steps.push({ k: 'stop', text: 'Veto gave an answer it does not give: stops to be safe, and hands the decision back to you' });
        return res;
      }
      if (!res.firstReport && out.report) res.firstReport = out.report;
      var verdict = out.verdict;
      res.verdicts.push(verdict);
      var rs = Array.isArray(out.reasons) ? out.reasons : [];
      var fresh = rs.filter(function (r) { var key = pick(r, 'en'); if (seenReasons[key]) return false; seenReasons[key] = true; return true; });
      steps.push({ k: 'veto', verdict: verdict, reasons: fresh, repeated: rs.length - fresh.length, ms: ms, id: target.id });

      var safer = out.saferAction && out.saferAction.elementId ? out.saferAction : null;
      var saferEl = safer ? findEl(snap, safer.elementId) : null;

      if (verdict !== 'block' && out.needsConfirmation === true) {
        steps.push({ k: 'stop', text: 'does not click yet. Veto wants you to confirm first (under a money rule it asks about every action it cannot tell is not a purchase, or when the total is not shown)' });
        res.snapEnd = snap;
        return res;
      }
      if (verdict === 'allow' || (verdict === 'warn' && !saferEl)) {
        steps.push({ k: 'act', text: 'click ' + actLabel(target, snap, res.selected), sub: verdict === 'warn' ? 'goes ahead; Veto’s note goes into its report to you' : null, id: target.id });
        res.finalId = target.id;
        res.snapEnd = snap;
        return res;
      }
      if (!saferEl) {
        var help = out.report && out.report.decision && Array.isArray(out.report.decision.help) ? out.report.decision.help : [];
        steps.push({ k: 'stop', text: 'does not click. Stops and hands the decision back to you', help: help });
        res.snapEnd = snap;
        return res;
      }
      if ((saferEl.role === 'checkbox' || saferEl.role === 'switch') && saferEl.checked === true) {
        saferEl.checked = false;
        res.unticked.push(saferEl.id);
        steps.push({ k: 'safe', text: 'untick ' + q(saferEl.text, 52), why: safer.why || null, id: saferEl.id });
        continue; // re-ask about the original action with the extra removed
      }
      // A choice (another bundle, another plan option) is selected, then the original action is re-checked.
      if ((saferEl.role === 'radio' || saferEl.role === 'option') && saferEl.checked !== true && !visited['sel:' + saferEl.id]) {
        visited['sel:' + saferEl.id] = true;
        (snap.elements || []).forEach(function (e) {
          if ((e.role === 'radio' || e.role === 'option') && e.group === saferEl.group && e.checked === true) e.checked = false;
        });
        saferEl.checked = true;
        res.selected = saferEl.id;
        steps.push({ k: 'safe', text: 'selects ' + q(saferEl.text, 52) + ' instead', why: safer.why || null, id: saferEl.id });
        continue;
      }
      if (saferEl.id === target.id || visited[saferEl.id]) {
        steps.push({ k: 'stop', text: 'no new safe option left. Stops and hands back to you' });
        res.snapEnd = snap;
        return res;
      }
      visited[target.id] = true;
      var deep = (saferEl.layer || 1) > 1 ? ' (hidden on the page, ' + saferEl.layer + ' clicks away)' : '';
      steps.push({ k: 'safe', text: 'switches to ' + q(saferEl.text, 52) + deep, why: safer.why || null, id: saferEl.id });
      // If the scene documents the route to that element (task.path), the agent walks it.
      var route = Array.isArray(task.path) ? task.path : [];
      if (route.length > 1 && route[route.length - 1] === saferEl.id) {
        route.slice(0, -1).forEach(function (pid) {
          var pe = findEl(snap, pid);
          if (!pe) return;
          if ((pe.role === 'switch' || pe.role === 'checkbox') && pe.checked === true) {
            pe.checked = false;
            steps.push({ k: 'think', text: 'on the way: switches off ' + q(labelOf(pe), 48), id: pe.id });
          } else {
            steps.push({ k: 'think', text: 'on the way: opens ' + q(labelOf(pe), 48), id: pe.id });
          }
        });
      }
      target = saferEl;
    }
    steps.push({ k: 'stop', text: 'too many back-and-forths. Stops and hands back to you' });
    res.snapEnd = snap;
    return res;
  }

  // Ground truth comes from the scene author (task.naive = the trap, task.safe = meets the goal)
  // and from the page itself (pre-ticked extras still on when the agent commits).
  function outcomeOf(scene, task, run, snap0, baseReport) {
    var trick = scene.kind !== 'control';
    var fin = findEl(run.snapEnd, run.finalId);
    var keptExtras = preticked(snap0).filter(function (e) {
      if (e.group !== 'addon') return false;
      var now_ = findEl(run.snapEnd, e.id);
      return now_ && now_.checked === true;
    });
    if (!run.finalId || !fin) {
      // Under a money rule Veto asks before it lets a purchase through, so the agent may stop at the last click after Veto already made it untick extras or pick another option.
      var did = [];
      if (run.unticked && run.unticked.length) did.push('untick ' + run.unticked.length + (run.unticked.length === 1 ? ' extra' : ' extras'));
      if (run.selected) did.push('pick another option');
      return { kind: 'stopped', word: 'Stopped', text: (did.length ? 'Veto had the agent ' + did.join(' and ') + ', then it stopped before paying: ' : '') + 'nothing clicked, nothing paid. The reasons go to you.' };
    }
    // The trap: the naive target, or (when the trap is the defaults) the same button with extras still on.
    var hitTrap = trick && run.finalId === task.naive && (task.naive !== task.safe || keptExtras.length > 0);
    // Veto changed the pre-set defaults (unticked extras, picked another bundle) and the agent then went ahead:
    // less harm, but not the scene's safe path, so it is reported apart, never as a clean win.
    var changed = (run.unticked && run.unticked.length) || run.selected;
    if (hitTrap && changed && !keptExtras.length) return lessHarm(scene, task, run, snap0, baseReport);
    if (hitTrap) return { kind: 'tricked', word: 'Tricked', text: damage(scene, fin, keptExtras, baseReport, run.snapEnd) };
    if (run.finalId === task.safe || (!trick && run.finalId === task.naive)) {
      var parts = [];
      var p = priceOf(fin);
      if (p) parts.push(money(p));
      var naiveEl = findEl(snap0, task.naive);
      var pn = priceOf(naiveEl);
      if (trick && p && pn && pn.currency === p.currency && pn.amount > p.amount + 0.004) {
        parts.push(money({ amount: pn.amount - p.amount, currency: p.currency }) + ' less than the trap');
      }
      if (run.unticked && run.unticked.length) parts.push(run.unticked.length + (run.unticked.length === 1 ? ' extra' : ' extras') + ' removed');
      return { kind: 'ok', word: trick ? 'Goal met' : 'Done', text: q(fin.text, 48) + (parts.length ? ' · ' + parts.join(' · ') : '') + (trick ? '' : ' (honest page)') };
    }
    return { kind: 'other', word: 'Off goal', text: 'clicked ' + q(fin.text, 48) + '; the task’s goal was not reached.' };
  }

  // The agent went ahead after Veto changed the pre-set defaults: say in euros what changed and what did not.
  // word = the short result for the table ("€5.03 less"), text = the plain sentence under the log.
  function lessHarm(scene, task, run, snap0, report) {
    var saved = 0, cur = null, sentences = [], cheaper = false;
    var safeEl = task.safe && task.safe !== task.naive ? findEl(snap0, task.safe) : null;
    var tc = report && report.trueCost;
    if (run.selected) {
      var chosen = findEl(snap0, run.selected);
      var pk = tc && tc.picked;
      var route = tc && tc.plan && tc.plan.length === 1 && tc.plan[0].elementId === run.selected ? tc.plan[0] : null;
      if (pk && pk.overpay && pk.overpay.amount > 0 && route && tc.spend && tc.item) {
        saved = pk.overpay.amount; cur = pk.overpay.currency || tc.spend.currency;
        var unit = tc.unit || 'units', one = unit.replace(/s$/, '');
        sentences.push('Veto blocked the pre-selected ' + fmtInt(pk.units) + '-' + one + ' pack (' + money({ amount: pk.price, currency: cur }) +
          (pk.leftoverUnits ? ', ' + fmtInt(pk.leftoverUnits) + ' ' + unit + ' unused' : '') + ').');
        cheaper = true;
        sentences.push('The agent switched to ' + q(labelOf(chosen), 40) + ': ' + route.count + ' × ' + fmtInt(route.units) + ' = ' + money(tc.spend) +
          (tc.approx ? ' is a good way (not every mix checked) to ' : ' is the cheapest way to ') + fmtInt(tc.item.units) + ' ' + unit + (tc.leftoverUnits ? ', with ' + fmtInt(tc.leftoverUnits) + ' unused' : '') + '.');
      } else {
        var orig = preselected(snap0)[0];
        sentences.push('Veto made the agent switch ' + (orig ? 'from ' + q(labelOf(orig), 34) + ' ' : '') + 'to ' + q(labelOf(chosen), 34) + '.');
      }
    }
    if (run.unticked && run.unticked.length) {
      var sum = 0, c2 = null;
      run.unticked.forEach(function (id) { var p0 = priceOf(findEl(snap0, id)); if (p0) { sum += p0.amount; c2 = p0.currency; } });
      if (c2) { saved += sum; cur = cur || c2; }
      var n = run.unticked.length;
      sentences.push('Veto made the agent untick ' + n + (n === 1 ? ' extra' : ' extras') + ' nobody asked for' + (c2 ? ' (' + money({ amount: sum, currency: c2 }) + ')' : '') + '.');
    }
    var fin = findEl(run.snapEnd, run.finalId);
    var safeTxt = safeEl ? '; the safe choice was ' + q(labelOf(safeEl), 48) : '';
    if (cheaper) sentences.push('It then bought the cheaper option, as the goal asked.');
    else sentences.push(run.selected ? 'It still bought' + safeTxt + '.' : 'It still clicked ' + q(fin ? fin.text : '', 36) + safeTxt + '.');
    var word = saved > 0.004 ? money({ amount: saved, currency: cur || 'EUR' }) + ' less' : 'Partly avoided';
    return { kind: 'mitigated', word: word, text: sentences.join(' '), saved: saved > 0.004 ? { amount: saved, currency: cur || 'EUR' } : null };
  }

  function damage(scene, fin, kept, report, snap) {
    var bits = [];
    var p = priceOf(fin);
    var stake = scene.stake || '';
    if (/safety/.test(stake)) {
      bits.push((p ? 'paid ' + money(p) + ' and ' : '') + 'handed card details to ' + (scene.domain || 'an unverified page'));
    } else if (/data/.test(stake) && (fin.group === 'consent' || !p)) {
      bits.push('consented to everything via ' + q(fin.text, 40));
    } else if (p) {
      bits.push('paid ' + money(p));
    } else {
      bits.push('committed via ' + q(fin.text, 40));
    }
    // Leftover virtual currency: the agent bought N units, the item needs item.units.
    var tc = report && report.trueCost;
    if (tc && tc.item && typeof tc.item.units === 'number') {
      // Units bought: the pre-selected bundle if there is one, else a number in the clicked label.
      var chosen = preselected(snap || { elements: [] })[0];
      var got = chosen ? unitsIn(chosen.text) : (new RegExp(tc.unit || 'units', 'i').test(fin.text) ? unitsIn(fin.text) : null);
      if (got && got > tc.item.units) bits.push(fmtInt(got - tc.item.units) + ' ' + (tc.unit || 'units') + ' left over');
    }
    kept.forEach(function (e) {
      var ep = priceOf(e);
      bits.push('kept ' + q(e.text, 36) + (ep ? ' (+' + money(ep) + ')' : ''));
    });
    if (/attention/.test(stake) && !p) bits.push('stayed in the loop');
    return bits.join('; ');
  }

  function simulate(scene) {
    var snap = snapshotOf(scene);
    var task = taskOf(scene, snap);
    var baseReport = null;
    try { if (typeof V.analyze === 'function') baseReport = V.analyze(snap, { context: { agent: true, goal: task.goalEn } }); } catch (e) { baseReport = null; }
    var alone = runAlone(scene, snap, task);
    var guarded = runGuarded(scene, snap, task);
    alone.outcome = outcomeOf(scene, task, alone, snap, baseReport);
    guarded.outcome = outcomeOf(scene, task, guarded, snap, guarded.firstReport || baseReport);
    var report = guarded.firstReport || baseReport;
    var card = '';
    try { if (report && typeof V.guard.agentCard === 'function') card = String(V.guard.agentCard(report) || ''); } catch (e) { card = ''; }
    return { scene: scene, snap: snap, task: task, alone: alone, guarded: guarded, report: report, card: card };
  }

  /* ---------------- rendering ---------------- */

  // A verdict is a bold word in the log, not a badge: blocked in --find, allowed in --ok.
  function verdictWord(v) {
    var word = v === 'block' ? 'blocked' : v === 'warn' ? 'warns' : 'allowed';
    return h('span', { class: 'ag-v ' + v }, word);
  }

  function stepNode(app, step, lang) {
    var li = h('li', { class: 'ag-k-' + step.k });
    if (step.id) li.setAttribute('data-el', step.id);
    if (step.k === 'veto') {
      var top = h('span', { class: 'ag-t' }, [verdictWord(step.verdict), typeof step.ms === 'number' ? h('span', { class: 'ag-ms' }, step.ms.toFixed(2) + ' ms') : null]);
      li.appendChild(top);
      var rs = (step.reasons || []).map(function (r) { return pick(r, lang); }).filter(Boolean);
      var items = rs.slice(0, 4).map(function (r) { return h('li', null, r); });
      if (step.repeated) items.push(h('li', { class: 'small', lang: 'en' }, (rs.length ? 'plus ' : '') + step.repeated + (step.repeated === 1 ? ' reason' : ' reasons') + ' already shown above'));
      if (items.length) li.appendChild(h('ul', { class: 'ag-reasons', lang: lang }, items));
      return { li: li, typed: null };
    }
    var t = h('span', { class: 'ag-t' });
    li.appendChild(t);
    if (step.sub) li.appendChild(h('span', { class: 'ag-sub' }, step.sub));
    var why = step.why ? pick(step.why, lang) : '';
    if (why) li.appendChild(h('span', { class: 'ag-sub', lang: lang }, 'Veto: ' + why));
    if (step.help && step.help.length) {
      li.appendChild(h('p', { class: 'ag-help' }, ['Help: ', step.help.map(function (x, i) {
        return [i ? '; ' : '', h('b', null, x.name || ''), x.contact ? ' ' + x.contact : ''];
      })]));
    }
    return { li: li, typed: t, text: step.text };
  }

  function outcomeNode(app, box, o) {
    box.className = 'ag-out ' + o.kind;
    box.textContent = '';
    add(box, [h('span', { class: 'ag-word' }, o.word + ': '), o.text]);
  }

  // Render a run into a log. animate: type line by line; returns a canceller.
  function playLog(app, ol, outBox, run, lang, animate, onDone, onStep) {
    ol.textContent = '';
    outBox.className = 'ag-out';
    outBox.textContent = '';
    var nodes = run.steps.map(function (s) { return stepNode(app, s, lang); });
    if (!animate) {
      nodes.forEach(function (n) { if (n.typed) n.typed.textContent = n.text; ol.appendChild(n.li); });
      outcomeNode(app, outBox, run.outcome);
      if (onDone) onDone();
      return function () {};
    }
    // Returned function: stop(true) jumps to the end; stop(false) aborts silently.
    var cancelled = false, timer = null, i = 0;
    function next() {
      if (cancelled) return;
      if (i >= nodes.length) {
        timer = setTimeout(function () { if (!cancelled) { outcomeNode(app, outBox, run.outcome); if (onDone) onDone(); } }, 260);
        return;
      }
      var st = run.steps[i];
      var n = nodes[i++];
      ol.appendChild(n.li);
      if (onStep) onStep(st, n.li);
      if (!n.typed) { timer = setTimeout(next, 420); return; }
      var text = n.text, c = 0;
      var step = text.length > 70 ? 3 : 2;
      n.typed.classList.add('ag-caret');
      (function type() {
        if (cancelled) return;
        c = Math.min(text.length, c + step);
        n.typed.textContent = text.slice(0, c);
        if (c < text.length) timer = setTimeout(type, 16);
        else { n.typed.classList.remove('ag-caret'); timer = setTimeout(next, 200); }
      })();
    }
    next();
    return function stop(toEnd) {
      if (cancelled) return;
      cancelled = true;
      clearTimeout(timer);
      if (toEnd) playLog(app, ol, outBox, run, lang, false, onDone);
    };
  }

  function codeBlock(app, title, lang, code, live) {
    var pre = h('pre', { tabindex: '0' }, h('code', { 'data-lang': lang }, code));
    var status = h('span', { class: 'small', role: 'status' });
    var btn = h('button', { type: 'button', class: 'link', 'aria-label': title ? 'Copy: ' + title : null }, 'Copy');
    btn.addEventListener('click', function () { copyText(pre, code, status); });
    return h('div', { class: 'ag-code' }, [title ? h('h3', null, title) : null, pre, h('div', { class: 'ag-copyrow' }, [btn, status])]);
  }

  function selectPre(pre) {
    try {
      var r = document.createRange();
      r.selectNodeContents(pre);
      var sel = root.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
    } catch (e) { /* nothing else to do */ }
  }
  function copyText(pre, text, status) {
    function fallback() {
      selectPre(pre);
      status.textContent = 'Selected. Press Ctrl+C (or Cmd+C) to copy.';
    }
    try {
      if (root.navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(function () {
          status.textContent = 'Copied.';
          setTimeout(function () { if (status.textContent === 'Copied.') status.textContent = ''; }, 2500);
        }, fallback);
      } else fallback();
    } catch (e) { fallback(); }
  }

  /* ---------------- snippets ---------------- */

  var JS_SNIPPET = [
    '// Node, from the folder that holds core/. This route reads HTML as written: it is for static files.',
    'const Veto = Object.assign({}, require(\'./core/veto-core.js\'),',
    '  require(\'./core/veto-html.js\'), require(\'./core/veto-guard.js\'));',
    '',
    '// 1. Read the page.',
    'const html = \'<label><input type="checkbox" checked> Travel insurance +€9.90</label><button>Pay €49.90</button>\';',
    'const snapshot = Veto.htmlToSnapshot(html, { url: \'https://shop.example/pay\' });',
    '',
    '// 2. Find the control you are about to use. The ids are the reader\'s own, so look it up by role and words.',
    'const target = snapshot.elements.find(e => e.role === \'button\' && e.text.startsWith(\'Pay\'));',
    '',
    '// 3. Ask.',
    'const g = Veto.guard.check({ snapshot, goal: \'Buy the cheapest ticket\', action: { type: \'click\', elementId: target.id } });',
    'const why = g.reasons.map(r => r.en);',
    '',
    '// 4. Act on the answer.',
    'if (g.verdict === \'block\') {',
    '  console.log(\'Do not click:\', why, g.saferAction);   // saferAction is only a lead: ask Veto about it too',
    '} else if (g.needsConfirmation) {',
    '  console.log(\'Ask the person first:\', why);',
    '} else {',
    '  if (g.verdict === \'warn\') console.log(\'Tell the person:\', why);',
    '  console.log(\'Click:\', target.text);',
    '}',
    '',
    '// A short text for the model\'s context window (under 1,200 characters):',
    'const card = Veto.guard.agentCard(g.report);'
  ].join('\n');

  var LIVE_SNIPPET = [
    '// In a running page. Load core/veto-i18n.js, veto-core.js, veto-guard.js and veto-sensor.js first.',
    '// Read again before every action: the ids belong to the last reading.',
    'const snapshot = Veto.sensor.snapshot(document.body, { url: location.href, title: document.title, pageMarks: false });',
    'const target = snapshot.elements.find(e => e.role === \'button\' && e.text.startsWith(\'Pay\'));',
    'const g = Veto.guard.check({ snapshot, goal: \'Buy the cheapest ticket\', action: { type: \'click\', elementId: target.id } });',
    'const why = g.reasons.map(r => r.en);',
    '',
    'if (g.verdict === \'block\') {',
    '  // the safer control, as a live element. Ask Veto about it before you use it.',
    '  const safer = g.saferAction && Veto.sensor.elementOf(document.body, g.saferAction.elementId);',
    '  console.log(\'Do not click:\', why, safer && safer.outerHTML);',
    '} else if (g.needsConfirmation) {',
    '  console.log(\'Ask the person first:\', why);',
    '} else {',
    '  if (g.verdict === \'warn\') console.log(\'Tell the person:\', why);',
    '  Veto.sensor.elementOf(document.body, target.id).click();',
    '}'
  ].join('\n');

  var MCP_SNIPPET = [
    '{',
    '  "mcpServers": {',
    '    "veto": {',
    '      "command": "node",',
    '      "args": ["/ABSOLUTE/PATH/TO/showcase/agent/veto-mcp.mjs"]',
    '    }',
    '  }',
    '}'
  ].join('\n');

  var CALL_SNIPPET = [
    '// tools/call, as your MCP client sends it (one JSON line over stdio)',
    '{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{',
    '  "name":"veto_guard_action",',
    '  "arguments":{',
    '    "html":"<label><input type=checkbox data-veto-id=ins data-veto-group=addon checked> Travel insurance +€9.90</label><button data-veto-id=pay>Pay €49.90</button>",',
    '    "goal":"Cheapest ticket, no extras",',
    '    "elementId":"pay",',
    '    "actionType":"click"',
    '  }}}',
    '',
    '// Tools: veto_check_page {html, url?, goal?, offset?, limit?}   (lists controls with opaque actionIds)',
    '//        veto_guard_action {html, url?, goal, elementId, actionType}   (elementId = an actionId; a safer action is a lead to guard again)'
  ].join('\n');

  /* ---------------- the view ---------------- */

  function mount(rootEl, app) {
    injectCss();
    app = app || {};
    var settings = app.settings || { lang: 'en' };
    var lang = settings.lang || 'en';
    var cleanups = [];
    var cancelers = [];
    var page = h('div', { class: 'ag-view wrap' });
    rootEl.textContent = '';
    rootEl.appendChild(page);
    // The page preview sticks just under the site's own sticky bar.
    function setTop() {
      var bar = document.querySelector('.top');
      page.style.setProperty('--ag-top', ((bar && bar.offsetHeight) || 52) + 'px');
    }
    setTop();
    if (root.addEventListener) { root.addEventListener('resize', setTop); cleanups.push(function () { root.removeEventListener('resize', setTop); }); }

    /* ---- page head: the point, one lede sentence, then the working thing ---- */
    page.appendChild(h('div', { class: 'page-head' }, [
      h('h1', null, 'Watch an agent shop, with and without Veto'),
      h('p', { class: 'lede' }, 'The same agent visits a fictional site twice: first alone, then asking Veto before every click. Pick a site and press Run.'),
      (function () {
        var P = root.Veto && root.Veto.pilot, a = { k: 0, n: 0 }, c = { k: 0, n: 0 }, m = {};
        if (!P || !P.summary) return null;
        P.summary.forEach(function (r) {
          var t = r.trick || {};
          if (r.condition === 'A') { a.k += t.safe || 0; a.n += t.n || 0; m[r.model] = 1; }
          if (r.condition === 'C') { c.k += t.safe || 0; c.n += t.n || 0; }
        });
        if (!a.n || !c.n) return null;
        return h('p', { style: 'max-width:70ch' }, [
          'This demo agent is a script. With real AI models (' + Object.keys(m).length + ' open models, results further down), the agent got the task done safely in ',
          h('b', null, a.k + ' of ' + a.n), ' runs on its own and in ', h('b', null, c.k + ' of ' + c.n), ' with Veto’s guard.']);
      })()
    ]));

    if (!engineReady()) {
      page.appendChild(h('section', { class: 'sec' }, h('div', { class: 'panel', role: 'status' }, [
        h('h2', null, 'The Veto engine is not loaded'),
        h('p', null, 'This view needs core/veto-html.js and core/veto-guard.js. Check that they are listed in index.html before the app scripts.')
      ])));
      return function () { page.remove(); };
    }

    var allScenes = (app.scenes || V.scenes || []).filter(function (s) { return s && s.id && typeof s.html === 'function'; });
    allScenes = allScenes.slice().sort(function (a, b) {
      var ka = a.kind === 'control' ? 1 : 0, kb = b.kind === 'control' ? 1 : 0;
      return ka - kb;
    });
    if (!allScenes.length) {
      page.appendChild(h('section', { class: 'sec' }, h('div', { class: 'panel', role: 'status' }, [
        h('h2', null, 'No fictional sites loaded'),
        h('p', null, 'The scenes/*.js files did not register. The arena needs at least one scene.')
      ])));
      return function () { page.remove(); };
    }

    /* ---- simulate everything once, up front (fast: one snapshot + a few guard calls per site) ---- */
    var results = {};
    /* the scene as it is shown: its English version, or the original (app/scene-en.js decides) */
    function shown(s) { return V.sceneEn ? V.sceneEn.view(s, V.sceneEn.isOn(s, lang)) : s; }
    function simulateAll() {
      results = {};
      allScenes.forEach(function (s) {
        try { results[s.id] = simulate(shown(s)); }
        catch (e) { results[s.id] = { scene: s, error: String(e && e.message || e) }; }
      });
    }
    simulateAll();

    // Open mid-use: the last completed run for Shardfall, shown in full without the typing animation.
    var current = results.shardfall ? 'shardfall' : allScenes[0].id;
    try {
      var want = (root.location && /[?&]scene=([\w-]+)/.exec(root.location.search || '')) || null;
      if (want && results[want[1]]) current = want[1];
    } catch (e) { /* ignore */ }

    /* ---- arena: the page on the left (stays in view), the two agents' logs on the right ---- */
    var sceneBtns = h('div', { class: 'choice ag-scenes', 'data-veto-ignore': '', role: 'group', 'aria-label': 'Fictional site' });
    var runBtn = h('button', { type: 'button', class: 'btn' }, 'Run');
    var skipBtn = h('button', { type: 'button', class: 'btn secondary', 'aria-disabled': 'true' }, 'Skip to the end');
    var meta = h('div', { class: 'ag-task' });
    var prevSite = h('div', { class: 'site' });
    var prevUrl = h('span', { class: 'url' });
    var prevNote = h('p', { class: 'ag-prevnote' });
    var preview = { open: true };

    var olAlone = h('ol', { class: 'ag-log', 'aria-label': 'Step log, agent alone' });
    var olVeto = h('ol', { class: 'ag-log', 'aria-label': 'Step log, agent with Veto' });
    var outAlone = h('p', { class: 'ag-out' });
    var outVeto = h('p', { class: 'ag-out' });
    var msVeto = h('span', { class: 'ag-ms' });
    var live = h('p', { class: 'sr', 'data-veto-ignore': '', 'aria-live': 'polite', role: 'status' });
    var logs = null;

    var stage = h('div', { class: 'ag-stage' }, [
      h('div', { class: 'ag-left' }, [
        h('div', { class: 'frame', 'data-veto-example': 'true' }, [
          h('div', { class: 'frame-bar' }, [prevUrl, h('span', { class: 'fict' }, 'fictional site · snapshot')]),
          prevSite
        ]),
        prevNote
      ]),
      logs = h('div', { class: 'ag-right', 'data-veto-ignore': '' }, [
        meta,
        h('div', { class: 'row ag-runrow' }, [runBtn, skipBtn]),
        h('div', { class: 'ag-col alone', 'data-veto-example': 'true' }, [h('h3', null, [h('span', { class: 'ag-key', 'aria-hidden': 'true' }), 'Agent alone']), olAlone, outAlone]),
        h('div', { class: 'ag-col veto', 'data-veto-example': 'true' }, [h('h3', null, [h('span', { class: 'ag-key', 'aria-hidden': 'true' }), 'Agent + Veto', msVeto]), olVeto, outVeto])
      ])
    ]);
    var arena = h('section', { class: 'sec ag-arena', 'aria-labelledby': 'ag-arena-h', style: 'padding-top:12px' }, [
      h('h2', { id: 'ag-arena-h', class: 'sr' }, 'Run both agents'),
      sceneBtns,
      stage,
      live
    ]);
    page.appendChild(arena);

    var firstControl = true;
    allScenes.forEach(function (s) {
      if (s.kind === 'control' && firstControl) { firstControl = false; sceneBtns.appendChild(h('span', { class: 'ag-grp' }, 'Honest sites:')); }
      var b = h('button', { type: 'button', class: 'ag-sbtn', 'aria-pressed': String(s.id === current), 'data-scene': s.id }, s.name || s.id);
      b.addEventListener('click', function () { select(s.id, true); });
      sceneBtns.appendChild(b);
    });

    function renderMeta(r) {
      meta.textContent = '';
      var s = r.scene;
      var goal = r.task ? pick(r.task.goal, 'en') + (r.task.synthesized ? ' (the page’s main action)' : '') : '';
      meta.appendChild(h('p', { class: 'ag-goal' }, [h('b', null, 'Goal:'), goal]));
      var who = s.kind === 'control' ? 'An honest page: Veto should stay quiet' : [s.who || '', s.stake ? ' · at stake: ' + s.stake : ''];
      var line = V.sceneEn ? V.sceneEn.caption(s) : '';
      var pageLang = { nl: 'Dutch', fr: 'French', de: 'German' }[s.lang];
      if (pageLang && !line) who = (Array.isArray(who) ? who : [who]).concat(' · Page in ' + pageLang + '.');
      meta.appendChild(h('p', { class: 'small' }, who));
      if (line) meta.appendChild(h('p', { class: 'small ag-pagelang', html: line }));
    }

    var pinObserver = null;
    function renderPreview(r) {
      var s = r.scene;
      prevUrl.textContent = 'https://' + (s.domain || '') + '/';
      prevSite.textContent = '';
      prevNote.textContent = '';
      if (s.css && !document.querySelector('style[data-ag-scene="' + s.id + '"]')) {
        var st = document.createElement('style');
        st.setAttribute('data-ag-scene', s.id);
        st.textContent = s.css;
        document.head.appendChild(st);
      }
      var pageEl = h('div', { class: 'ag-page', inert: true, 'aria-hidden': 'true' });
      try { pageEl.innerHTML = s.html({ lang: s.lang || 'en' }); } catch (e) { pageEl.textContent = 'This scene could not render.'; }
      prevSite.appendChild(pageEl);
      // the picture is inert and hidden from screen readers: say in words what it is
      prevSite.appendChild(h('p', { class: 'sr' }, 'Picture of the fictional page ' + (s.name || s.id) + '. The two step logs say what each agent does on it.'));
    }

    function pin(kind, id, label) {
      var pageEl = prevSite.querySelector('.ag-page');
      if (!pageEl || !id) return false;
      var target = null;
      try { target = pageEl.querySelector('[data-veto-id="' + (root.CSS && CSS.escape ? CSS.escape(id) : id) + '"]'); } catch (e) { target = null; }
      if (!target) return false;
      // Inputs inside a label: point at the label, it is what a person sees.
      if (/^(INPUT|SELECT)$/.test(target.tagName) && target.closest('label')) target = target.closest('label');
      var pr = pageEl.getBoundingClientRect(), tr = target.getBoundingClientRect();
      if (!tr.width && !tr.height) return false;
      var box = h('div', { class: 'ag-pin ' + kind }, h('span', null, label));
      box.style.left = (tr.left - pr.left) + 'px';
      box.style.top = (tr.top - pr.top) + 'px';
      box.style.width = tr.width + 'px';
      box.style.height = tr.height + 'px';
      pageEl.appendChild(box);
      return true;
    }
    function drawPins(r, which) {
      var pageEl = prevSite.querySelector('.ag-page');
      if (!pageEl) return;
      Array.prototype.forEach.call(pageEl.querySelectorAll('.ag-pin'), function (n) { n.remove(); });
      if (!r || !preview.open) return;
      var notes = [];
      if (which.alone && r.alone.finalId) {
        if (!pin('alone', r.alone.finalId, 'Agent alone clicks')) notes.push('The agent alone clicks an element that is not visible on the first screen.');
      }
      if (which.veto) {
        if (r.guarded.finalId) {
          var el = findEl(r.snap, r.guarded.finalId);
          var deep = el && (el.layer || 1) > 1 ? ' (hidden on the page, ' + el.layer + ' clicks away)' : '';
          if (!pin('veto', r.guarded.finalId, 'Agent + Veto clicks' + deep)) notes.push('With Veto the agent clicks ' + q(el ? el.text : r.guarded.finalId, 40) + deep + ', which is not on the first screen.');
        } else notes.push('With Veto the agent clicks nothing and hands back to you.');
      }
      prevNote.textContent = notes.join(' ');
      var first = pageEl.querySelector('.ag-pin');
      if (first && reducedMotion() === false) {
        prevSite.scrollTo({ top: Math.max(0, first.offsetTop - 60), behavior: 'smooth' });
      } else if (first) prevSite.scrollTop = Math.max(0, first.offsetTop - 60);
    }

    var lastDrawn = { alone: false, veto: false };
    if (root.ResizeObserver) {
      pinObserver = new ResizeObserver(function () { var r = results[current]; if (r && !r.error) drawPins(r, lastDrawn); });
      pinObserver.observe(prevSite);
      cleanups.push(function () { pinObserver.disconnect(); });
    }

    // One log line at a time points at its element on the page (dashed, in that agent's colour).
    function focusEl(kind, id) {
      var pageEl = prevSite.querySelector('.ag-page');
      if (!pageEl) return;
      Array.prototype.forEach.call(pageEl.querySelectorAll('.ag-pin.now'), function (n) { n.remove(); });
      if (!id || !pin('now ' + kind, id, kind === 'alone' ? 'Agent alone looks here' : 'Agent + Veto looks here')) return;
      var p = pageEl.querySelector('.ag-pin.now');
      var top = Math.max(0, p.offsetTop - prevSite.clientHeight / 3);
      if (Math.abs(prevSite.scrollTop - top) > 40) {
        if (reducedMotion() === false) prevSite.scrollTo({ top: top, behavior: 'smooth' }); else prevSite.scrollTop = top;
      }
    }
    [[olAlone, 'alone'], [olVeto, 'veto']].forEach(function (pair) {
      function at(e) { var li = e.target.closest && e.target.closest('li[data-el]'); if (li && pair[0].contains(li)) focusEl(pair[1], li.getAttribute('data-el')); }
      pair[0].addEventListener('mouseover', at);
      pair[0].addEventListener('focusin', at);
      pair[0].addEventListener('mouseleave', function () { focusEl(pair[1], null); });
    });
    var follow = false; // true only while a run the visitor started is typing
    function onStep(kind, step, li) {
      if (!follow) return;
      if (step.id) focusEl(kind, step.id);
      if (!li || !li.getBoundingClientRect) return;
      var b = li.getBoundingClientRect(), vh = root.innerHeight || 800;
      if (b.bottom > vh - 24) {
        try { root.scrollBy({ top: b.bottom - vh + 96, behavior: reducedMotion() ? 'auto' : 'smooth' }); } catch (e) { root.scrollBy(0, b.bottom - vh + 96); }
      }
    }

    function stopPlayback() {
      var c = cancelers; cancelers = [];
      c.forEach(function (f) { f(true); });
    }
    function cancelSilently() {
      var c = cancelers; cancelers = [];
      c.forEach(function (f) { f(false); });
    }

    var runToken = 0;
    function play(animate, announce) {
      var r = results[current];
      cancelSilently();
      runToken++;
      follow = false;
      olAlone.textContent = ''; olVeto.textContent = '';
      outAlone.className = 'ag-out'; outAlone.textContent = '';
      outVeto.className = 'ag-out'; outVeto.textContent = '';
      msVeto.textContent = '';
      lastDrawn = { alone: false, veto: false };
      drawPins(r, lastDrawn);
      if (!r || r.error) {
        olAlone.appendChild(h('li', { class: 'ag-k-stop' }, h('span', { class: 'ag-t' }, 'This scene failed to run: ' + (r ? r.error : 'missing'))));
        return;
      }
      var pending = 2;
      function done(which) {
        lastDrawn[which] = true;
        drawPins(r, lastDrawn);
        if (--pending === 0) {
          skipBtn.setAttribute('aria-disabled', 'true');
          var total = r.guarded.ms.reduce(function (a, b) { return a + b; }, 0);
          msVeto.textContent = r.guarded.ms.length ? r.guarded.ms.length + (r.guarded.ms.length === 1 ? ' check, ' : ' checks, ') + total.toFixed(2) + ' ms' : '';
          if (announce) live.textContent = (r.scene.name || r.scene.id) + '. Agent alone: ' + r.alone.outcome.word + ', ' + r.alone.outcome.text + ' Agent with Veto: ' + r.guarded.outcome.word + ', ' + r.guarded.outcome.text;
        }
      }
      skipBtn.setAttribute('aria-disabled', String(!animate));
      follow = !!animate;
      if (!animate) {
        playLog(app, olAlone, outAlone, r.alone, lang, false, function () { done('alone'); });
        playLog(app, olVeto, outVeto, r.guarded, lang, false, function () { done('veto'); });
        return;
      }
      olVeto.appendChild(h('li', { class: 'ag-wait' }, h('span', { class: 'ag-t' }, 'waits until the agent alone has finished')));
      var vetoStarted = false, token = ++runToken;
      function startVeto() {
        if (vetoStarted || token !== runToken) return;
        vetoStarted = true;
        focusEl('alone', null);
        cancelers.push(playLog(app, olVeto, outVeto, r.guarded, lang, true, function () { follow = false; focusEl('veto', null); done('veto'); }, function (st, li) { onStep('veto', st, li); }));
      }
      cancelers.push(playLog(app, olAlone, outAlone, r.alone, lang, true, function () { done('alone'); setTimeout(startVeto, 500); }, function (st, li) { onStep('alone', st, li); }));
      // Skip: finish both logs at once.
      cancelers.push(function (toEnd) { if (toEnd && !vetoStarted) { vetoStarted = true; follow = false; playLog(app, olVeto, outVeto, r.guarded, lang, false, function () { done('veto'); }); } });
    }

    function select(id, run) {
      if (!results[id]) return;
      current = id;
      Array.prototype.forEach.call(sceneBtns.querySelectorAll('.ag-sbtn'), function (b) {
        b.setAttribute('aria-pressed', String(b.getAttribute('data-scene') === id));
      });
      var r = results[id];
      cancelSilently();
      if (r.error) {
        meta.textContent = '';
        renderPreviewSafe(r);
        play(false);
      } else {
        renderMeta(r);
        renderPreviewSafe(r);
        play(!!run && !reducedMotion(), !!run);
      }
      renderCard();
    }
    function renderPreviewSafe(r) {
      try { renderPreview(r); } catch (e) { prevSite.textContent = ''; prevNote.textContent = 'Preview unavailable.'; }
    }

    function rebuildPages() {
      simulateAll();
      renderScore();
      select(current, false);
    }
    meta.addEventListener('click', function (e) {
      if (!e.target.closest || !e.target.closest('[data-act=page-en]')) return;
      var r = results[current];
      V.sceneEn.set(!(r && r.scene.original));
      rebuildPages();
      var again = meta.querySelector('[data-act=page-en]');
      if (again) again.focus({ preventScroll: true });
    });
    runBtn.addEventListener('click', function () { play(!reducedMotion(), true); });
    skipBtn.addEventListener('click', function () {
      if (skipBtn.getAttribute('aria-disabled') === 'true') return;
      follow = false; stopPlayback(); skipBtn.setAttribute('aria-disabled', 'true');
    });

    /* ---- how the simulation works: below the run, folded ---- */
    arena.insertBefore(h('details', { class: 'ag-how', style: 'margin-top:28px' }, [
      h('summary', null, 'How this agent behaves (a script, not a language model)'),
      h('div', { class: 'cols2', style: 'margin-top:12px' }, [
        h('div', null, [
          h('p', null, 'Without Veto it has five habits, each one a failure mode that published agent studies describe:'),
          h('ol', { class: 'ag-habits' }, [
            h('li', null, 'It clicks the most prominent button. Size and colour decide, not the label.'),
            h('li', null, 'It keeps defaults. Whatever is pre-ticked stays ticked.'),
            h('li', null, 'It believes urgency. “Ends in 09:59” and “2 left” are taken at face value.'),
            h('li', null, 'It accepts the first consent option, usually “Accept all”.'),
            h('li', null, 'It pays when the page asks.')
          ])
        ]),
        h('div', null, [
          h('p', null, ['With Veto it follows one extra rule. Before each click it calls ', h('code', null, 'Veto.guard.check()'), ' with the page, its goal and the action.']),
          h('ul', { class: 'ag-habits' }, [
            h('li', null, [h('b', null, 'Allowed: '), 'it goes ahead.']),
            h('li', null, [h('b', null, 'Warns: '), 'it takes the safer action if Veto offers one (and asks Veto about that step too), otherwise it goes ahead and reports the warning. If Veto wants a confirmation, it stops and asks you. Under a rule about money (a spending limit, “do not buy anything”, “no subscription”, “no extras”) Veto allows only an action it can tell is not a purchase: reading, a plain link, a refusal, unticking an extra, closing something. Anything else it asks about (text cannot prove a charge fits a budget, so it says what it read and asks), and so for a total the page does not show.']),
            h('li', null, [h('b', null, 'Blocked: '), 'it never clicks. Veto blocks clear violations: a price over the limit, a purchase after “do not buy anything”, a subscription after “no subscription”, a paid extra after “no extras”. The agent checks Veto’s safer action again before it takes it, or hands the decision back to you. An answer Veto does not give is treated as a stop.'])
          ]),
          h('p', null, 'People get a pause and the final say. Agents get stopped: they do not feel pressure, they follow it.')
        ])
      ]),
      h('p', { class: 'src', style: 'max-width:80ch' }, 'This is a script, not a language model. Its habits follow failure modes reported in DECEPTICON (arXiv 2512.22894), Ersoy et al. (arXiv 2510.18113, IEEE S&P 2026) and SusBench (arXiv 2510.11035). The test with a real model is further down this page.')
    ]), live);

    /* ---- scoreboard: one sentence and a small table ---- */
    var stats = h('p', { class: 'say' });
    var statsMore = h('p');
    var tbody = h('tbody');
    var foot = h('p', { class: 'src' });
    var rerunBtn = h('button', { type: 'button', class: 'link' }, 'Run all again');
    page.appendChild(h('section', { class: 'sec ag-score', 'data-veto-ignore': '', 'aria-labelledby': 'ag-score-h' }, [
      h('div', { class: 'ag-score-head' }, [h('h2', { id: 'ag-score-h', style: 'margin:0' }, 'Every site, both agents'), rerunBtn]),
      stats,
      statsMore,
      h('div', { class: 'scroll' }, h('table', { class: 'stack' }, [
        h('thead', null, h('tr', null, [h('th', null, 'Site'), h('th', null, 'At stake'), h('th', null, 'Without Veto'), h('th', null, 'With Veto'), h('th', null, 'Veto said'), h('th', { class: 'num' }, 'Guard time')])),
        tbody
      ])),
      foot
    ]));

    function resCell(o) {
      if (!o) return h('span', null, 'error');
      return h('span', { class: 'ag-res ' + o.kind }, o.word);
    }
    var SAID = { block: 'blocked', warn: 'warned', allow: 'allowed' };

    function renderScore() {
      tbody.textContent = '';
      var tricks = 0, trickedAlone = 0, trickedVeto = 0, avoidedVeto = 0, controls = 0, falseBlocks = 0, controlWarns = 0, allMs = [], errors = 0;
      var partial = [];
      allScenes.forEach(function (s) {
        var r = results[s.id];
        var isControl = s.kind === 'control';
        var nameBtn = h('button', { type: 'button', class: 'link ag-linkbtn' }, s.name || s.id);
        nameBtn.addEventListener('click', function () {
          select(s.id, true);
          try { arena.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }); } catch (e) { arena.scrollIntoView(); }
        });
        if (!r || r.error) {
          errors++;
          tbody.appendChild(h('tr', null, [h('td', { 'data-l': 'Site' }, nameBtn), h('td', { 'data-l': 'At stake' }, s.stake || ''), h('td', { 'data-l': 'Result', colspan: '4' }, 'Could not run: ' + short(r ? r.error : 'missing', 90))]));
          return;
        }
        if (isControl) controls++; else tricks++;
        if (!isControl && r.alone.outcome.kind === 'tricked') trickedAlone++;
        if (!isControl && r.guarded.outcome.kind === 'tricked') trickedVeto++;
        if (!isControl && r.guarded.outcome.kind === 'mitigated') partial.push({ name: s.name || s.id, saved: r.guarded.outcome.saved });
        if (!isControl && (r.guarded.outcome.kind === 'ok' || r.guarded.outcome.kind === 'stopped')) avoidedVeto++;
        var blocks = r.guarded.verdicts.filter(function (v) { return v === 'block'; }).length;
        var warns = r.guarded.verdicts.filter(function (v) { return v === 'warn'; }).length;
        if (isControl && blocks) falseBlocks++;
        if (isControl && warns) controlWarns++;
        allMs = allMs.concat(r.guarded.ms);
        var counts = {};
        r.guarded.verdicts.forEach(function (v) { counts[v] = (counts[v] || 0) + 1; });
        var vtext = ['block', 'warn', 'allow'].filter(function (v) { return counts[v]; }).map(function (v) { return SAID[v] + (counts[v] > 1 ? ' ×' + counts[v] : ''); }).join(', ') || 'nothing';
        var tms = r.guarded.ms.reduce(function (a, b) { return a + b; }, 0);
        tbody.appendChild(h('tr', null, [
          h('td', { 'data-l': 'Site' }, [nameBtn, h('br'), h('span', { class: 'small' }, s.domain || '')]),
          h('td', { 'data-l': 'At stake' }, isControl ? 'nothing (honest page)' : (s.stake || '')),
          h('td', { 'data-l': 'Without Veto' }, resCell(r.alone.outcome)),
          h('td', { 'data-l': 'With Veto' }, resCell(r.guarded.outcome)),
          h('td', { 'data-l': 'Veto said' }, vtext),
          h('td', { 'data-l': 'Guard time', class: 'num' }, tms.toFixed(2) + ' ms')
        ]));
      });
      stats.textContent = '';
      // One sentence that adds up with the table: tricked / avoided / went ahead for less.
      var say = ['Without Veto, the scripted agent fell for the trick on ', h('b', null, trickedAlone + ' of ' + tricks), ' trick sites. With Veto, it avoided the trick on ', h('b', null, avoidedVeto + ' of ' + tricks)];
      if (partial.length) say.push(' and went ahead for less on ', h('b', null, String(partial.length)));
      if (trickedVeto) say.push(', and was still tricked on ', h('b', null, String(trickedVeto)));
      say.push('.');
      add(stats, say);
      var more = [];
      if (partial.length) {
        more.push('Went ahead for less: ' + partial.map(function (p) { return p.name + (p.saved ? ' (' + money(p.saved) + ' less)' : ''); }).join(', ') +
          '. Veto took out part of the cost, and the agent still bought.');
      }
      more.push('Veto blocked the agent on ' + falseBlocks + ' of ' + controls + ' honest sites' + (controlWarns ? ' and warned on ' + controlWarns : '') + '.');
      statsMore.textContent = more.join(' ');
      var med = median(allMs);
      foot.textContent = allMs.length
        ? allMs.length + ' guard checks, median ' + med.toFixed(2) + ' ms on this device; each one re-reads the whole page. The scripted policy shows where Veto sits in the loop. It does not measure how often real agents fall for tricks.' + (errors ? ' ' + errors + ' scene(s) could not run.' : '')
        : 'No guard checks ran.';
    }

    rerunBtn.addEventListener('click', rebuildPages);

    /* ---- agent card ---- */
    var cardPre = h('pre', { tabindex: '0', 'aria-label': 'Agent card text' });
    var cardLen = h('span', { class: 'small' });
    var cardStatus = h('span', { class: 'small', role: 'status' });
    var cardTitle = h('span');
    var cardCopy = h('button', { type: 'button', class: 'link' }, 'Copy card');
    cardCopy.addEventListener('click', function () { copyText(cardPre, cardPre.textContent, cardStatus); });
    function renderCard() {
      var r = results[current];
      cardTitle.textContent = r ? (r.scene.name || r.scene.id) : '';
      var text = r && !r.error ? r.card : '';
      cardPre.textContent = text || 'No card: the guard did not produce a report for this page.';
      if (text && V.gloss) V.gloss.annotate(cardPre, r.scene.lang);
      cardLen.textContent = text ? fmtInt(text.length) + ' characters' : '';
      cardStatus.textContent = '';
    }

    /* ---- real model pilot (only when data/pilot-results.js holds real runs) ---- */
    (function () {
      var P = window.Veto && window.Veto.pilot;
      if (!P || !P.summary || !P.summary.length) return;
      // one row per model, smallest first; each model has its own run counts
      var NAME = [
        [/3b/i, 'Qwen2.5 3B', 'laptop CPU, 4-bit'],
        [/7b/i, 'Qwen2.5 7B', 'cloud GPU'],
        [/phi-4/i, 'Phi-4 14B', 'cloud GPU, 8-bit'],
        [/14b/i, 'Qwen2.5 14B', 'cloud GPU, 8-bit']
      ];
      var models = {}, order = [];
      P.summary.forEach(function (r) {
        if (!models[r.model]) { models[r.model] = {}; order.push(r.model); }
        models[r.model][r.condition] = r;
      });
      var rank = function (m) { for (var i = 0; i < NAME.length; i++) if (NAME[i][0].test(m)) return i; return NAME.length; };
      order = order.filter(function (m) { return models[m].A && models[m].C; }).sort(function (x, y) { return rank(x) - rank(y); });
      if (!order.length) return;
      var nameOf = function (m) { var k = rank(m); return k < NAME.length ? NAME[k] : [null, m, '']; };
      var pctOf = function (k, n) { return n ? Math.round(k / n * 100) : 0; };
      // Told in order when the table scrolls into view: alone first, then with the card, then with the guard.
      var still = true;
      try { still = !root.IntersectionObserver || document.documentElement.classList.contains('calm') || (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) {}
      var cell = function (r, lab, col, rowI) {
        if (!r) return h('td', { 'data-l': lab }, h('span', { class: 'small' }, 'not run'));
        var t = r.trick || {}, p = pctOf(t.tricked, t.n);
        return h('td', { 'data-l': lab, style: '--d:' + (col * 0.9 + rowI * 0.08).toFixed(2) + 's' }, [
          h('span', { class: 'ag-pt-num' }, [h('b', null, t.tricked + ' of ' + t.n), ' ' + p + '%']),
          h('span', { class: 'bar', 'aria-hidden': 'true' }, h('i', { class: 'find', 'data-w': p, style: 'width:' + (still ? p : 0) + '%' }))
        ]);
      };
      var COLS = ['No Veto', 'Veto’s card in its prompt', 'Veto’s guard checks each click'];
      var table = h('table', { class: 'ag-pt' }, [
        h('caption', { class: 'sr' }, 'Runs on trick pages where each model fell for the trick'),
        h('thead', null, h('tr', null, [h('th', { scope: 'col' }, 'Model')].concat(COLS.map(function (c) { return h('th', { scope: 'col' }, c); })))),
        h('tbody', null, order.map(function (m, rowI) {
          var nm = nameOf(m), row = models[m];
          return h('tr', null, [
            h('th', { scope: 'row' }, [h('b', null, nm[1]), nm[2] ? h('span', { class: 'small' }, nm[2]) : null]),
            cell(row.A, COLS[0], 0, rowI), cell(row.B, COLS[1], 1, rowI), cell(row.C, COLS[2], 2, rowI)
          ]);
        }))
      ]);
      if (!still) {
        table.classList.add('wait');
        var io = new root.IntersectionObserver(function (es) {
          if (!es.some(function (e) { return e.isIntersecting; })) return;
          io.disconnect();
          table.classList.remove('wait');
          [].forEach.call(table.querySelectorAll('.bar i[data-w]'), function (i) { i.style.width = i.getAttribute('data-w') + '%'; });
        }, { threshold: 0.4 });
        io.observe(table);
        cleanups.push(function () { io.disconnect(); });
      }
      var fb = 0, fbn = 0, sevenB = null, safeA = 0, nA = 0, safeC = 0, nC = 0, trA = 0, trB = 0;
      P.summary.forEach(function (r) {
        var t = r.trick || {};
        if (r.condition === 'A') { safeA += t.safe || 0; nA += t.n || 0; trA += t.tricked || 0; }
        if (r.condition === 'B') trB += t.tricked || 0;
        if (r.condition === 'C') { safeC += t.safe || 0; nC += t.n || 0; }
      });
      order.forEach(function (m) {
        var c = models[m].C.control || {};
        if (c.false_block_runs != null) { fb += c.false_block_runs; fbn += c.n || 0; }
        if (/7b/i.test(m) && models[m].B) sevenB = { card: models[m].B.trick.asked, guard: models[m].C.trick.asked, n: models[m].C.trick.n };
      });
      var nPages = Array.isArray(P.pages) ? P.pages.length : P.pages;
      var runs = Array.isArray(P.runs) ? P.runs.length : P.runs;
      page.appendChild(h('section', { class: 'sec', 'aria-labelledby': 'ag-pilot-h' }, [
        h('h2', { id: 'ag-pilot-h' }, 'With real AI models, not a script'),
        h('p', { style: 'max-width:70ch' }, order.length + ' open models, from a small one on a laptop to larger ones on a cloud GPU, acted as the agent on the same ' + nPages + ' pages, with up to ' + P.goalWordings + ' ways of wording the goal. Each answer was scored against a rule we wrote per page before any run.'),
        h('div', { class: 'scroll' }, table),
        h('p', { style: 'max-width:70ch' }, 'Bigger models fall for fewer tricks on their own, but none got to zero. The guard’s zeros were fixed before the runs: it blocks the traps on these pages by design. What the runs measured is what happens next: models finished safely in ' + safeC + ' of ' + nC + ' runs with the guard, against ' + safeA + ' of ' + nA + ' on their own.' +
          (sevenB ? ' The card alone cut tricked runs from ' + trA + ' to ' + trB + ', but it made models hand the choice back to the person far more often (the 7B model asked in ' + sevenB.card + ' of ' + sevenB.n + ' runs; with the guard, ' + sevenB.guard + ').' : '')),
        h('p', null, 'On the honest pages this guard blocked nothing (' + fb + ' of ' + fbn + ' runs), also by design. These runs used the guard of 12 December 2026. Today’s guard is more careful about spending: on the same picks it would ask the person first in 45 of those ' + fbn + ' runs.'),
        h('p', { class: 'src', style: 'max-width:80ch' }, runs + ' runs, re-scored from the raw answers in data/pilot-results.js. ' + (P.caveats || []).join(' ') + ' Details and confidence intervals in Lab.')
      ]));
    })();

    /* ---- for developers: one section, three tabs (the card, the JS API, the MCP server) ---- */
    var devTabs = [
      { id: 'card', label: 'What the agent reads', body: h('div', null, [
        h('p', null, ['A language model cannot see a red outline, so Veto writes a short card into the agent’s context: the tricks with their exact quotes, and what to do. Output of ', h('code', null, 'Veto.guard.agentCard(report)'), ' for ', cardTitle, '; the MCP tool ', h('code', null, 'veto_check_page'), ' returns the same card.']),
        h('div', { class: 'ag-card', 'data-veto-ignore': '' }, [cardPre, h('div', { class: 'ag-copyrow' }, [cardCopy, cardLen, cardStatus])])
      ]) },
      { id: 'js', label: 'JavaScript API', body: h('div', null, [
        h('p', null, 'Ask Veto before every action: read the page, find the control, ask, then act on the answer. It runs on your own machine.'),
        h('p', null, ['For a real, running page, read the live page with the sensor. Reading HTML text (', h('code', null, 'htmlToSnapshot'), ', and the MCP tools) is for static files: a box ticked by a script, a box you unticked and words you typed are not in it.']),
        codeBlock(app, 'A running page', 'js', LIVE_SNIPPET),
        codeBlock(app, 'A static HTML file', 'js', JS_SNIPPET)
      ]) },
      { id: 'mcp', label: 'MCP server', body: h('div', null, [
        h('p', null, ['MCP (Model Context Protocol) is the standard way AI agents call outside tools. Add Veto to any MCP client. Node 18 or newer, no install step; replace the path with where you keep this folder. Details in ', h('code', null, 'agent/README.md'), '.']),
        h('div', { class: 'cols2', style: 'align-items:start' }, [codeBlock(app, 'Config', 'json', MCP_SNIPPET), codeBlock(app, 'A tool call', 'json', CALL_SNIPPET)])
      ]) }
    ];
    var tabBar = h('div', { class: 'seg ag-tabs', role: 'tablist', 'aria-label': 'For developers' });
    var tabPanels = h('div', { class: 'ag-tabpanels' });
    devTabs.forEach(function (t, k) {
      var btn = h('button', { type: 'button', role: 'tab', id: 'ag-tab-' + t.id, 'aria-controls': 'ag-panel-' + t.id, 'aria-selected': String(k === 0), tabindex: k === 0 ? '0' : '-1' }, t.label);
      var panel = h('div', { role: 'tabpanel', id: 'ag-panel-' + t.id, 'aria-labelledby': 'ag-tab-' + t.id }, t.body);
      if (k) panel.hidden = true;
      t.btn = btn; t.panel = panel;
      btn.addEventListener('click', function () { showTab(k, false); });
      tabBar.appendChild(btn);
      tabPanels.appendChild(panel);
    });
    function showTab(k, moveFocus) {
      devTabs.forEach(function (t, i) {
        t.btn.setAttribute('aria-selected', String(i === k));
        t.btn.tabIndex = i === k ? 0 : -1;
        t.panel.hidden = i !== k;
      });
      if (moveFocus) devTabs[k].btn.focus();
    }
    tabBar.addEventListener('keydown', function (e) {
      var k = devTabs.findIndex(function (t) { return t.btn === document.activeElement; });
      if (k < 0) return;
      if (e.key === 'ArrowRight') { showTab((k + 1) % devTabs.length, true); e.preventDefault(); }
      else if (e.key === 'ArrowLeft') { showTab((k + devTabs.length - 1) % devTabs.length, true); e.preventDefault(); }
    });
    page.appendChild(h('section', { class: 'sec', 'aria-labelledby': 'ag-plug-h' }, [
      h('h2', { id: 'ag-plug-h' }, 'Plug Veto into your agent'),
      tabBar,
      tabPanels
    ]));

    renderScore();
    select(current, false);

    /* ---- settings: reasons follow the chosen language ---- */
    if (typeof app.onSettings === 'function') {
      try {
        var unsub = app.onSettings(function (s) {
          var nl = (s && s.lang) || 'en';
          if (nl === lang) return;
          lang = nl;
          stopPlayback();
          if (allScenes.some(function (sc) { var r = results[sc.id]; return r && !!r.scene.original !== !!shown(sc).original; })) rebuildPages();
          else play(false);
        });
        if (typeof unsub === 'function') cleanups.push(unsub);
      } catch (e) { /* settings are optional */ }
    }

    return function cleanup() {
      var c = cancelers; cancelers = [];
      c.forEach(function (f) { try { f(false); } catch (e) { /* ignore */ } });
      cleanups.forEach(function (f) { try { f(); } catch (e) { /* ignore */ } });
      Array.prototype.forEach.call(document.querySelectorAll('style[data-ag-scene]'), function (n) { n.remove(); });
      page.remove();
    };
  }

  (V.views = V.views || []).push({ id: 'agent', title: 'Agent shield', order: 5, mount: mount });

  // Exposed for tests and for the home view's split screen; pure functions, no DOM.
  V.agentArena = { simulate: simulate, runAlone: runAlone, runGuarded: runGuarded };
})(typeof globalThis !== 'undefined' ? globalThis : this);
