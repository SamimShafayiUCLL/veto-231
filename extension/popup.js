/* Veto toolbar popup: asks the content script in the active tab what Veto found, shows it in the
   user's language, and holds the four quick settings. Talks only to the tab; no network (CSP: connect-src 'none'). */
(function () {
  'use strict';
  var X = globalThis.Veto.ext;
  var S = X.settings;
  var api = S.api();
  var h = X.h;

  var app = document.getElementById('app');
  var live = document.getElementById('live');
  var st = { settings: null, tab: null, url: '', host: '', summary: null, asked: false, busy: false, msgText: '', msgExtra: 0, msgRes: null, miss: null };

  function L() { return st.settings ? st.settings.lang : X.uiLang(); }
  function t(k, v) { return X.t(k, L(), v); }
  function say(msg) { live.textContent = ''; setTimeout(function () { live.textContent = msg; }, 30); }

  function isWeb(url) { return /^https?:/i.test(url || ''); }   // the only pages the manifest lets Veto run on
  var REPORT_URL = 'https://github.com/samimshafayiucll/veto-231/issues/new';

  function ask(type) {
    if (!st.tab || st.tab.id == null) return Promise.resolve(null);
    return Promise.resolve(api.tabs.sendMessage(st.tab.id, { type: type })).then(function (r) {
      return r && r.v === 1 ? r : null;
    }, function () { return null; });   // no content script in this tab
  }

  // ---------- rendering (calm v2: words, thin rules, one red for what Veto found) ----------
  function head() {
    var host = (st.summary && st.summary.host) || st.host;
    return h('header', { class: 'p-head' },
      h('span', { class: 'name', text: 'Veto' }),
      host ? h('span', { class: 'host', title: host, text: host }) : null);
  }

  function stateBlock(title, lines, extra) {
    return h('section', { class: 'p-sec' },
      h('h1', { text: title }),
      lines.map(function (l) { return h('p', { class: 'small', text: l }); }),
      extra || null);
  }

  // Another language, or next to no text: never "nothing found". The ink colour, because this is no finding either.
  function unreadBlock(sum) {
    var r = sum && sum.report, u = r && r.unread && globalThis.Veto.UNREAD && globalThis.Veto.UNREAD[r.unread.why];
    if (!u || r.findings.length || r.truthGaps.length) return null;
    var title = X.pick(u.title, L()), line = X.pick(u.page, L());
    return { el: stateBlock(title, [line], h('div', { class: 'row mt' },
      h('button', { class: 'btn secondary small', type: 'button', 'data-k': 'recheck', on: { click: onRecheck } }, t('recheck')))), text: title + '. ' + line };
  }

  function verdict(sum) {
    var r = sum.report;
    var nF = r.findings.length, nG = r.truthGaps.length;
    var p = r.pressure || { score: 0, level: nF ? 'caution' : 'clear', stakes: [] };
    var level = nF + nG === 0 ? 'clear' : (p.level === 'high' ? 'high' : 'caution');
    var dec = r.decision || {};
    var subs = [];
    if (nF) subs.push(X.tn('tricks', nF, L()));
    if (nG) subs.push(X.tn('gaps', nG, L()));
    var score = Math.max(0, Math.min(100, Math.round(p.score || 0)));

    var sec = h('section', { class: 'p-sec' },
      h('div', { class: 'verdict ' + level },
        h('h1', { class: 'word', text: t('level.' + level) }),
        level === 'clear'
          ? h('p', { class: 'small', text: t('nothingFound') + ' ' + t('nothingFoundSub') })
          : h('p', { class: 'small', text: subs.join(' · ') })),
      level === 'clear' ? null : h('div', { class: 'meter' },
        h('span', { text: t('pressure') }),
        h('div', { class: 'bar', role: 'img', 'aria-label': t('pressure') + ' ' + score + '/100' },
          h('i', { class: level === 'high' ? 'find' : '' })),
        h('b', { text: score + '/100' })));
    // width set through CSSOM (extension CSP has no style-src restrictions, but this keeps markup clean)
    var bar = sec.querySelector('.bar > i');
    if (bar) bar.style.width = Math.max(score, 3) + '%';

    // what kind of moment, what is at stake, what Veto will do: one plain line, not a row of badges
    var facts = [];
    if (sum.commit) facts.push(t('commit.' + sum.commit));
    if ((p.stakes || []).length) facts.push(t('atStake') + X.colon(L()) + p.stakes.map(function (s) { var w = t('stake.' + s); return L() === 'de' ? w : w.toLowerCase(); }).join(', '));
    if (dec.action === 'pause' && !r.pauseSkipped) facts.push(t('pauseFor', { s: dec.pauseSeconds || 30 }));
    else if (level !== 'clear') facts.push(t('decision.' + (!dec.action || dec.action === 'pause' ? 'flag' : dec.action)));
    if (facts.length) sec.appendChild(h('p', { class: 'facts', text: facts.join(' · ') }));

    if (dec.action === 'pause' && Array.isArray(dec.reasons) && dec.reasons.length) {
      sec.appendChild(h('ul', { class: 'reasons' }, dec.reasons.map(function (x) { return h('li', { text: X.pick(x, L()) }); })));
    }
    if (level !== 'clear' && r.unread && r.unread.why === 'language') sec.appendChild(h('p', { class: 'small mt', text: X.pick(globalThis.Veto.UNREAD.more, L()) }));
    if (r.pauseSkipped) sec.appendChild(h('p', { class: 'small mt', text: t('pauseOffNote') }));

    var actions = h('div', { class: 'row mt' });
    if (level !== 'clear') {
      actions.appendChild(h('button', { class: 'btn small', type: 'button', 'data-k': 'show', on: { click: onShow } }, t('showOnPage')));
    }
    actions.appendChild(h('button', { class: 'btn secondary small', type: 'button', 'data-k': 'recheck', on: { click: onRecheck } }, t('recheck')));
    sec.appendChild(actions);

    var meta = t('checkedIn', { ms: X.num(sum.ms, L()) });
    if (!sum.auto) meta += ' ' + t('slowNote');
    sec.appendChild(h('p', { class: 'small mt', text: meta }));
    sec.lastChild.style.marginBottom = '0';
    return { el: sec, text: t('level.' + level) + '. ' + subs.join('. ') };
  }

  // A page that teaches about tricks: one calm line in the ink colour (red is only for real findings), and a way to see which parts are examples.
  function teachesBlock(sum) {
    var ex = sum && sum.report && sum.report.examples;
    if (!ex || !ex.teaches || sum.report.findings.length || sum.report.truthGaps.length) return null;
    var line = t('teachesLine', { n: ex.count });
    var sec = h('section', { class: 'p-sec' },
      h('h1', { text: t('teachesHead') }),
      h('p', { class: 'small', text: line }),
      h('div', { class: 'row mt' },
        h('button', { class: 'link', type: 'button', 'data-k': 'examples', on: { click: onExamples } }, t('showExamples')),
        h('button', { class: 'link', type: 'button', 'data-k': 'recheck', on: { click: onRecheck } }, t('recheck'))));
    return { el: sec, text: t('teachesHead') + '. ' + line };
  }
  function onExamples() {
    ask('veto:examples').then(function () { try { globalThis.close(); } catch (e) { /* mobile popups stay open */ } });
  }

  // numbered like the markers on the page: title, one sentence, the quote, the question in italic
  function findingsBlock(r) {
    if (!r.findings.length) return null;
    return h('section', { class: 'p-sec' }, h('h2', { text: t('tricksHead') }),
      h('ol', { class: 'found' }, r.findings.map(function (f) {
        return h('li', null,
          h('p', { class: 'tt', text: X.pick(f.title, L()) }),
          f.explain ? h('p', { text: X.pick(f.explain, L()) }) : null,
          f.quote ? h('span', { class: 'q', text: f.quote }) : null,
          f.ask ? h('p', { class: 'ask' }, h('span', { class: 'sr', text: t('askYourself') + X.colon(L()) }), X.pick(f.ask, L())) : null,
          f.todo ? h('p', { class: 'do' }, h('b', { text: t('whatToDo') + X.colon(L()) }), X.pick(f.todo, L())) : null,
          h('div', { class: 'f-acts' },
            f.stake === 'safety' ? null : h('button', { class: 'link', type: 'button', 'data-k': 'not-' + f.code,
              'aria-label': t('notTrick') + X.colon(L()) + X.pick(f.title, L()), on: { click: function () { onNotTrick(f); } } }, t('notTrick')),
            h('button', { class: 'link', type: 'button', 'data-k': 'copy-' + f.code, on: { click: function (ev) { onCopy(f, ev.currentTarget); } } }, t('copyDetails'))));
      })),
      hiddenLine());
  }
  // Auto-quiet left hurry signs out because nothing on this page costs money; one tap shows them anyway.
  function quietBlock(sum) {
    if (!sum || !sum.quiet) return null;
    return h('section', { class: 'p-sec' }, h('p', { class: 'small' }, t('quietHere', { n: sum.quiet }) + ' ',
      h('button', { class: 'link', type: 'button', 'data-k': 'loud', on: { click: onLoud } }, t('quietShow'))));
  }
  function onLoud() { ask('veto:show').then(function (sum) { if (sum) st.summary = sum; render(true); }); }
  function hiddenLine() {
    var n = st.summary && st.summary.hidden;
    if (!n) return null;
    return h('p', { class: 'small mt' }, t('hiddenHere', { n: n }) + ' ',
      h('button', { class: 'link', type: 'button', 'data-k': 'unhide', on: { click: onUnhide } }, t('showHidden')));
  }
  function hostNow() { return (st.summary && st.summary.host) || st.host || ''; }
  function onNotTrick(f) {
    var logged = st.settings.feedbackLog && X.feedback;   // opt-in log; the log checks the setting again itself
    var wrote = Promise.resolve('off');
    if (logged) {
      // wait for the write before anything else: the popup can close the moment the person clicks
      wrote = Promise.resolve(X.feedback.addEx({ type: 'false_alarm', host: hostNow(), code: f.code, pattern: f.pattern, quote: f.quote,
        severity: f.severity, stake: f.stake, lang: (st.summary && st.summary.report && st.summary.report.lang) || L() })).catch(function () { return 'error'; });
    }
    return wrote.then(function (res) {
      // say "noted" only when the note really is in the log (a note that was already there counts); a failed write is told as failed
      var noted = res === 'saved' || res === 'duplicate';
      return change(S.withNotTrick(st.settings, hostNow(), f.code, true), true).then(function (ok) {
        if (ok === false) return;   // change() already said the settings were not saved
        say(t('notTrickDone') + (logged ? ' ' + (noted ? t('fbNoted') : t('fbNoteFail')) : ''));
      });
    });
  }
  function onUnhide() { change(S.withoutHostNotTricks(st.settings, hostNow())); }
  // Details for the Veto team, copied only when the person asks; they choose whether and where to send them.
  function onCopy(f, btn) {
    var r = st.summary && st.summary.report;
    // The same privacy scrub as the feedback log: the site is reduced to its domain and the quote is cleaned, so what is copied
    // never holds more than what the opt-in log would keep.
    var F = X.feedback;
    var site = F ? (F.plainHost(hostNow()) || '-') : '-';
    var quote = F ? F.scrub(f.quote || '', 300) : '';
    var text = ['Veto report: possible false alarm', 'Site: ' + site, 'Finding: ' + String(f.code || '').replace(/[^a-z_]/g, '') + ' (' + String(f.pattern || '').replace(/[^A-Za-z0-9]/g, '') + ')',
      'Quote: ' + (quote || '-'), 'Engine: ' + String((r && r.engine) || '?').replace(/[^\w. -]/g, '') + ', extension ' + api.runtime.getManifest().version].join('\n');
    var cb = navigator.clipboard;
    if (!F || !cb || typeof cb.writeText !== 'function') { say(t('copyNone')); return; }   // never report a copy that cannot happen
    Promise.resolve().then(function () { return cb.writeText(text); }).then(function () {
      if (btn) {
        btn.textContent = t('copied');
        var acts = btn.parentNode;
        if (acts && acts.parentNode && !acts.parentNode.querySelector('.f-where')) acts.parentNode.appendChild(h('p', { class: 'small f-where' },
          h('a', { href: REPORT_URL, target: '_blank', rel: 'noopener noreferrer', text: t('reportWhere') }), '. ' + t('reportPublic')));
      }
      say(t('copied'));
    }, function () { say(t('copyFailed')); });
  }

  // One promise is often broken several ways ("cancel any time*": minimum term, fee, auto-renewal):
  // show each claim once, with every fine-print fact that contradicts it.
  function gapsBlock(r) {
    if (!r.truthGaps.length) return null;
    var groups = [], byClaim = {};
    r.truthGaps.forEach(function (g) {
      var k = g.claim || '';
      if (!byClaim[k]) { byClaim[k] = { claim: g.claim, facts: [], seen: {} }; groups.push(byClaim[k]); }
      var gr = byClaim[k], f = gr.seen[g.fact];
      if (!f) { f = gr.seen[g.fact] = { fact: g.fact, explains: [] }; gr.facts.push(f); }
      if (g.explain) f.explains.push(g.explain);
    });
    return h('section', { class: 'p-sec' }, h('h2', { text: t('gapsHead') }),
      groups.map(function (gr) {
        return h('div', { class: 'cvf' },
          gr.claim ? [h('span', { class: 'lbl', text: t('claimLabel') }), h('span', { class: 'q', text: gr.claim })] : null,
          gr.facts.map(function (g) {
            return [h('span', { class: 'lbl', text: t('factLabel') }), h('span', { class: 'q', text: g.fact }),
              g.explains.slice(0, 1).map(function (x) { return h('span', { class: 'exp', text: X.pick(x, L()) }); })];
          }));
      }));
  }

  var FIELDS = ['price', 'recurring', 'minTerm', 'trialEnds', 'exitFee', 'cancelPath', 'humanContact'];
  function xrayBlock(r, commit) {
    var c = r.commitment;
    if (!c) return null;
    var nf = Array.isArray(c.notFound) ? c.notFound : [];
    // On a one-off purchase "no renewal found" is good news, not a warning: list the subscription rows only
    // when the page sells a subscription (something recurs or binds you) or asks you to sign up.
    var subscription = !!(c.recurring || c.minTerm || commit === 'signup' || commit === 'cancel');
    // several things at different prices: no single price, but not "missing" either
    var varies = !c.price && !!c.priceVaries;
    var rows = FIELDS.filter(function (f) {
      if (c[f]) return true;
      if (f === 'price' && varies) return true;
      if (nf.indexOf(f) < 0) return false;
      return subscription || f === 'price' || f === 'humanContact';
    });
    var anyFound = rows.some(function (f) { return !!c[f] || (f === 'price' && varies); });
    if (!rows.length || (!anyFound && !commit && !r.findings.length)) return null;   // nothing to say on a plain article page
    return h('section', { class: 'p-sec' }, h('h2', { text: t('xray') }),
      h('dl', { class: 'xr' }, rows.map(function (f) {
        var v = c[f];
        return [h('dt', { text: t('x.' + f) }),
          v ? h('dd', { text: X.fmtEntry(f, v, L()) || t('yes') })
            : (f === 'price' && varies) ? h('dd', { text: t('x.priceVaries') }) : h('dd', { class: 'nf', text: t('notFound') })];
      })));
  }

  function costBlock(r) {
    var c = r.trueCost;
    if (!c || !c.spend) return null;
    var spend = X.money(c.spend, L());
    var line = c.leftoverUnits > 0
      ? t('trueCostLine', { spend: spend, left: X.num(c.leftoverUnits, L()), unit: c.unit || '', value: X.money(c.leftoverValue, L()) })
      : t('trueCostSpend', { spend: spend });
    return h('section', { class: 'p-sec' }, h('h2', { text: t('trueCost') }), h('p', { text: line }));
  }

  function helpBlock(r) {
    var help = (r.decision && r.decision.help) || [];
    if (!help.length) return null;
    return h('section', { class: 'p-sec' }, h('h2', { text: t('helpHead') }),
      h('ul', { class: 'help' }, help.map(function (x) {
        return h('li', null, h('b', { text: x.name || '' }), x.contact ? X.colon(L()) + x.contact : '',
          x.note ? h('div', { class: 'small', text: X.pick(x.note, L()) }) : null,
          x.url && /^https:\/\//.test(x.url) ? h('div', null, h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer', text: x.url.replace(/^https:\/\/(?:www\.)?([^/]+).*$/, '$1') })) : null);
      })));
  }

  // ---------- "Veto missed a trick": one small button, only while the opt-in feedback log is on ----------
  function missBlock() {
    if (!X.feedback || !st.settings.feedbackLog) return null;
    var m = st.miss;
    if (!m) {
      return h('section', { class: 'p-sec miss' },
        h('button', { class: 'btn secondary small', type: 'button', 'data-k': 'miss-open', on: { click: onMissOpen } }, t('fbMissBtn')));
    }
    if (m.done) return h('section', { class: 'p-sec miss' }, h('p', { class: 'small', role: 'status', text: t('fbMissDone') }));
    var kids = [h('h2', { text: t('fbMissBtn') })];
    if (m.inField) kids.push(h('p', { class: 'small', text: t('fbMissInField') }));
    else if (!m.text) kids.push(h('p', { class: 'small', text: t('fbMissNone') }));
    else {
      // what will be saved: the selection after the privacy scrub, so the person sees it before it is kept
      kids.push(h('p', { class: 'small', id: 'miss-q-l', text: t('fbMissField') }),
        h('span', { class: 'q miss-q', 'aria-labelledby': 'miss-q-l', text: X.feedback.scrub(m.text, 500) }),
        h('label', { for: 'miss-kind', class: 'small mt', text: t('fbKindLabel') }),
        h('select', { id: 'miss-kind', 'data-k': 'miss-kind', on: { change: function (e) { m.kind = e.target.value; } } },
          [''].concat(X.feedback.KINDS).map(function (k) {
            var o = h('option', { value: k, text: t('fbKind.' + (k || 'none')) });
            if (k === (m.kind || '')) o.selected = true;
            return o;
          })),
        h('div', { class: 'row mt' },
          h('button', { class: 'btn small', type: 'button', 'data-k': 'miss-save', on: { click: onMissSave } }, t('fbMissSave')),
          h('button', { class: 'link', type: 'button', 'data-k': 'miss-cancel', on: { click: function () { st.miss = null; render(); } } }, t('fbCancel'))));
    }
    if (m.inField || !m.text) kids.push(h('div', { class: 'row mt' },
      h('button', { class: 'link', type: 'button', 'data-k': 'miss-cancel', on: { click: function () { st.miss = null; render(); } } }, t('fbCancel'))));
    kids.push(h('p', { class: 'small mt', text: t('fbMissPriv') }));
    return h('section', { class: 'p-sec miss' }, kids);
  }
  function onMissOpen() {
    ask('veto:miss').then(function (r) {
      st.miss = { text: (r && r.text) || '', inField: !!(r && r.inField), found: (r && r.found) || [], lang: (r && r.lang) || '', kind: '' };
      render(true);
      var f = app.querySelector('[data-k="miss-kind"]') || app.querySelector('[data-k="miss-cancel"]');
      if (f) f.focus();
    });
  }
  function onMissSave() {
    var m = st.miss;
    if (!m || !m.text) return;
    X.feedback.addEx({ type: 'missed', host: hostNow(), quote: m.text, kind: m.kind || '', found: m.found, lang: m.lang || L() }).then(function (res) {
      if (res === 'saved' || res === 'duplicate') { m.done = true; render(t('fbMissDone')); }
      else say(t('fbMissFail'));
    });
  }

  // ---------- check a message (text the user pasted or selected on the page) ----------
  var MSG_MAX = 8000;   // the checker's own limit (core/veto-msg.js MAX_CHARS); a longer text is counted as left out, never cut silently
  // The text to check and how many characters are NOT in it: the part past the limit, plus whatever the page selection cut before it got here.
  function msgInput() {
    var full = String(st.msgText || '').trim();
    var over = Math.max(0, full.length - MSG_MAX);
    return { text: over ? full.slice(0, MSG_MAX) : full, omitted: over + (st.msgExtra || 0) };
  }
  // Was the text replaced, or only edited? Decided from the edit itself, not from how alike the texts look: `beforeinput` records whether
  // ALL of the current text was selected (selectionStart 0, selectionEnd at the end), and an insert (a paste, a drop, typing) over such a
  // selection is a replacement. Anything else (a deletion, a typo fix, a paste into the middle, a replaced middle part) is an edit: the
  // characters that never reached the box are still unread. Undo and redo restore the count that belonged to the text they bring back;
  // with no record the count stays (the safe side). (Same helper as in app/messages.js; test/ext-msg-omit.test.mjs runs both.)
  function omitGuard() {
    // One record per editing-history state: { k: the text's signature, n: the omitted count that went with it }. The box's own undo stack is
    // not readable, so this one mirrors it: a committed edit drops the states after the current one and adds its own; undo and redo look for the
    // text they brought back in THEIR direction from the current state, so the same text reached twice (an 8 000-character prefix before a cut
    // and again after a paste) keeps the count of the state it really is. A text found in no state, or only on the wrong side, keeps the larger count.
    var whole = false, armedFor = null, states = [], pos = -1;
    function sig(v) { var h = 2166136261; for (var i = 0; i < v.length; i++) { h ^= v.charCodeAt(i); h = Math.imul(h, 16777619); } return v.length + ':' + (h >>> 0); }
    function sync(before, extra) { var k = sig(before); if (pos < 0 || !states[pos] || states[pos].k !== k) { states = [{ k: k, n: extra }]; pos = 0; } }   // a text set by a script starts a new history
    function push(v, n) { states = states.slice(0, pos + 1); states.push({ k: sig(v), n: n }); if (states.length > 200) states.shift(); pos = states.length - 1; }
    return {
      arm: function (box) { var v = String(box.value); whole = v.length > 0 && box.selectionStart === 0 && box.selectionEnd === v.length; armedFor = v; },
      next: function (box, e, prev, extra) {
        var type = String((e && e.inputType) || ''), v = String(box.value), before = String(prev || '');
        var all = whole && armedFor === before;
        whole = false; armedFor = null;
        if (/^history/.test(type)) {
          var k = sig(v), dir = /redo/i.test(type) ? 1 : -1, big = extra;
          for (var i = pos + dir; i >= 0 && i < states.length; i += dir) if (states[i].k === k) { pos = i; return states[i].n; }
          for (var j = 0; j < states.length; j++) if (states[j].k === k && states[j].n > big) big = states[j].n;
          return big;
        }
        sync(before, extra);
        var n = extra;
        if (!v.trim()) n = 0;
        else if (extra && all && /^insert/.test(type)) n = 0;
        push(v, n);
        return n;
      },
      forget: function () { whole = false; armedFor = null; states = []; pos = -1; }
    };
  }
  var omit = omitGuard();
  function onMsgClear() { st.msgText = ''; st.msgExtra = 0; omit.forget(); st.msgRes = null; render(); var f = app.querySelector('[data-k="msg-in"]'); if (f) f.focus(); }
  function omitNote(n) { return n > 0 ? t('msgOmit', { n: MSG_MAX, m: n }) : ''; }
  function checker() { var V = globalThis.Veto; return V && typeof V.checkMessage === 'function' ? V.checkMessage : null; }
  function msgBlock() {
    if (!checker()) return null;
    var useSel = h('button', { type: 'button', class: 'btn secondary small', 'data-k': 'msg-sel', on: { click: onUseSelection } }, t('msgUseSel'));
    var ta = h('textarea', { id: 'msg-in', 'data-k': 'msg-in', rows: 4, spellcheck: 'false', value: st.msgText,
      'aria-describedby': 'msg-priv', on: { beforeinput: function () { omit.arm(ta); }, input: function (e) {
        // the omission count belongs to the selection that was cut: editing the part that was kept does not make the rest readable
        var before = st.msgText; st.msgText = ta.value;
        st.msgExtra = omit.next(ta, e, before, st.msgExtra || 0);
        clearMsgResult();
        var note = app.querySelector('.msg-omit'); var m = omitNote(msgInput().omitted);
        if (note) { note.textContent = m; note.hidden = !m; }
      } } });
    return h('section', { class: 'p-sec msg' }, h('h2', { text: t('msgHead') }),
      h('label', { for: 'msg-in', class: 'small', text: t('msgLabel') }), ta,
      h('div', { class: 'row' }, useSel, h('button', { type: 'button', class: 'btn secondary small', 'data-k': 'msg-clear', on: { click: onMsgClear } }, t('msgClear'))),
      (function () { var m = omitNote(msgInput().omitted); return h('p', { class: 'small msg-omit', role: 'status', hidden: !m, text: m }); })(),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn small', 'data-k': 'msg-go', on: { click: onMsg } }, t('msgCheck'))),
      h('p', { class: 'small', id: 'msg-priv', text: t('msgPrivacy') }),
      st.msgRes ? msgResult(st.msgRes) : null);
  }
  function msgResult(r) {
    var lang = L();
    var care = r.verdict === 'care';   // the writer spoke of wanting to die: calm, no question and no steps
    var unread = r.verdict === 'unread';   // a language Veto does not read: neither green nor red
    var more = r.unread && !unread && globalThis.Veto.UNREAD ? X.pick(globalThis.Veto.UNREAD.moreMessage, lang) : '';
    var level = unread ? 'unread' : r.verdict === 'safe' || care ? 'clear' : (r.verdict === 'suspicious' ? 'caution' : 'high');
    var steps = Array.isArray(r.steps) ? r.steps : ((r.steps && (r.steps[lang] || r.steps.en)) || []);
    var risky = (r.links || []).filter(function (l) { return l.risk && l.risk !== 'low'; });
    var cut = omitNote(msgInput().omitted);
    return h('div', { class: 'msg-out' },
      h('div', { class: 'verdict ' + level },
        h('p', { class: 'word', text: unread ? X.pick(r.title, lang) : t('msg.' + r.verdict) }),
        cut ? h('p', { class: 'small msg-cut', text: cut }) : null,
        r.lead ? h('p', { text: X.pick(r.lead, lang) }) : null,
        care || unread ? h('p', { text: X.pick(r.summary, lang) }) : null,
        more ? h('p', { text: more }) : null,
        r.ask && r.verdict !== 'safe' && !care ? h('p', { class: 'small q', text: X.pick(r.ask, lang) }) : null),
      (r.findings || []).length ? h('ol', { class: 'found mt' }, r.findings.map(function (f) {
        var q = f.evidence && f.evidence[0] && f.evidence[0].quote;
        return h('li', null, h('p', { class: 'tt', text: X.pick(f.title, lang) }),
          f.explain ? h('p', { text: X.pick(f.explain, lang) }) : null, q ? h('span', { class: 'q', text: q }) : null);
      })) : null,
      risky.length ? h('div', null, h('h3', { text: t('msgLinks') }), h('ul', { class: 'reasons' }, risky.map(function (l) {
        return h('li', null, h('code', { text: l.host || '' }), ' \u00b7 ' + t('risk.' + l.risk) + (l.why && l.why[0] ? X.colon(lang) + X.pick(l.why[0], lang) : ''));
      }))) : null,
      r.verdict !== 'safe' && !care && steps.length ? h('div', null, h('h3', { text: t('msgSteps') }), h('ol', { class: 'reasons' }, steps.map(function (s) { return h('li', { text: s }); }))) : null,
      r.verdict !== 'safe' && (r.help || []).length ? h('ul', { class: 'help mt' }, r.help.map(function (x) {
        return h('li', null, h('b', { text: x.name || '' }), x.contact ? X.colon(L()) + x.contact : '');
      })) : null);
  }
  // The verdict belongs to the text it was made for: editing the text takes it away until the person checks again.
  function clearMsgResult() {
    if (!st.msgRes) return;
    st.msgRes = null;
    var out = app.querySelector('.msg-out');
    if (out && out.parentNode) out.parentNode.removeChild(out);
  }
  // Run the message check with the current settings (used on the button and again when a setting changes).
  function recheckMsg() {
    var inp = msgInput(), text = inp.text;
    var run = checker();
    if (!run || !text || !st.msgRes) return;
    var ctry = st.settings && st.settings.country && st.settings.country !== 'auto' ? st.settings.country : undefined;
    try { st.msgRes = run(text, { minor: !!(st.settings && st.settings.minor), country: ctry, lang: L(), omitted: inp.omitted }); } catch (e) { st.msgRes = null; }
  }
  // The only place the page's selected text is read: a press on this button (explicit: true). Never from a field (the content script checks).
  function onUseSelection() {
    if (!st.tab || st.tab.id == null) return;
    Promise.resolve(api.tabs.sendMessage(st.tab.id, { type: 'veto:selection', explicit: true })).then(function (r) {
      if (r && r.v === 1 && typeof r.text === 'string' && r.text) { st.msgText = r.text; st.msgRes = null; omit.forget(); st.msgExtra = Math.max(0, (Number(r.total) || 0) - r.text.length); }
      render();
    }, function () { render(); });
  }
  function onMsg() {
    var inp = msgInput(), text = inp.text;
    var run = checker();
    if (!run) return;
    if (!text) { st.msgRes = null; render(t('msgEmpty')); return; }
    var ctry = st.settings && st.settings.country && st.settings.country !== 'auto' ? st.settings.country : undefined;
    try { st.msgRes = run(text, { minor: !!(st.settings && st.settings.minor), country: ctry, lang: L(), omitted: inp.omitted }); } catch (e) { st.msgRes = null; render(t('errorHead')); return; }
    render((inp.omitted > 0 ? omitNote(inp.omitted) + ' ' : '') + t('msg.' + st.msgRes.verdict));
  }

  function settingsBlock() {
    var s = st.settings;
    var host = (st.summary && st.summary.host) || st.host;
    var canSite = !!S.hostKey(host);
    var langSeg = h('div', { class: 'choice', role: 'group', 'aria-label': t('language') }, X.LANGS.map(function (l) {
      return h('button', { type: 'button', lang: l, 'data-k': 'lang-' + l, 'aria-pressed': String(s.lang === l), on: { click: function () { change({ lang: l }); } } }, l.toUpperCase());
    }));
    return h('section', { class: 'p-sec settings' }, h('h2', { text: t('settingsHead') }),
      h('div', { class: 'lang' }, h('span', { text: t('language') }), langSeg),
      canSite ? sw('site', t('siteOn'), !S.isPaused(s, host), null, function (on) {
        return change(S.withHost(s, host, !on));
      }) : null,
      sw('minor', t('minor'), s.minor, t('minorHint'), function (on) { return change({ minor: on }); }),
      sw('pause', t('pauseScreen'), s.pauseScreen, t('pauseHint'), function (on) { return change({ pauseScreen: on }); }));
  }

  // a plain checkbox with its label and an optional hint
  function sw(key, label, checked, hint, onChange) {
    var id = 'sw-' + key;
    var input = h('input', { type: 'checkbox', id: id, 'data-k': key, checked: !!checked,
      'aria-describedby': hint ? id + '-h' : null,
      on: { change: function () { onChange(input.checked); } } });
    return h('label', { class: 'check', for: id }, input,
      h('span', { class: 'lab', id: id + '-l', text: label }), hint ? h('span', { class: 'hint', id: id + '-h', text: hint }) : null);
  }

  function foot() {
    return h('footer', { class: 'foot' }, h('span', { text: t('privacyLine') }),
      h('a', { href: '#', 'data-k': 'opts', on: { click: function (e) { e.preventDefault(); api.runtime.openOptionsPage(); } }, text: t('allSettings') }));
  }

  function render(announce) {
    var focusKey = document.activeElement && document.activeElement.getAttribute('data-k');
    document.documentElement.lang = L();
    X.clear(app);
    app.appendChild(head());
    var sum = st.summary;
    var spoken = '';
    // The page keeps removing Veto's own note: say so first (there is no toolbar badge, Veto has no background script)
    if (sum && sum.protection === 'lost') {
      app.appendChild(h('section', { class: 'p-sec', role: 'alert', 'data-k': 'protection-lost' },
        h('h1', { text: t('protectionLostHead') }), h('p', { class: 'small', text: t('protectionLost') })));
    }
    // Reduced protection (a heavy page not watched, a limit hit, a card that could not be drawn): said before anything else, never hidden
    if (sum && Array.isArray(sum.degraded) && sum.degraded.length) {
      app.appendChild(h('section', { class: 'p-sec', role: 'alert', 'data-k': 'degraded' },
        h('h1', { text: t('degradedHead') }),
        sum.degraded.map(function (d) { return d === 'slow' ? h('p', { class: 'small', text: t('degradedSlow') }) : d === 'partial' ? h('p', { class: 'small', text: t('degradedPartial') }) : d === 'render' ? h('p', { class: 'small', text: t('degradedRender') }) : null; })));
    }
    if (sum && sum.limitHit) app.appendChild(h('p', { class: 'small', role: 'alert', 'data-k': 'list-full', text: t('listFull') }));
    if (!sum) {
      var lines = [(!st.url || isWeb(st.url)) ? t('unreachableReload') : t('unreachableBrowser')];
      app.appendChild(stateBlock(t('unreachableHead'), lines));
      spoken = t('unreachableHead');
    } else if (sum.state === 'nocore') {
      app.appendChild(stateBlock(t('errorHead'), [t('noCore')]));
      spoken = t('errorHead');
    } else if (sum.state === 'off') {
      app.appendChild(stateBlock(t('allOffHead'), [t('everywhereHint')],
        sw('all', t('everywhere'), false, null, function (on) { return change({ enabled: on }); })));
      spoken = t('allOffHead');
    } else if (sum.state === 'paused') {
      app.appendChild(stateBlock(t('siteOffHead'), [t('siteOffSub', { host: sum.host })]));
      spoken = t('siteOffHead');
    } else if (sum.state === 'error' || sum.state === 'pending' || !sum.report) {
      var err = sum.state === 'error';
      app.appendChild(stateBlock(t(err ? 'errorHead' : 'pendingHead'), err && sum.error ? [sum.error] : [],
        h('button', { class: 'btn secondary small', type: 'button', 'data-k': 'recheck', on: { click: onRecheck } }, t('recheck'))));
      spoken = t(err ? 'errorHead' : 'pendingHead');
    } else {
      var r = sum.report;
      var v = teachesBlock(sum) || unreadBlock(sum) || verdict(sum);
      app.appendChild(v.el);
      spoken = v.text;
      [findingsBlock(r), quietBlock(sum), gapsBlock(r), xrayBlock(r, sum.commit), costBlock(r), helpBlock(r), missBlock()].forEach(function (b) { if (b) app.appendChild(b); });
    }
    var mb = msgBlock();
    if (mb) app.appendChild(mb);
    if (st.settings && st.settings.loadError) app.appendChild(h('p', { class: 'small', role: 'alert', 'data-k': 'read-fail', text: t('settingsReadFail') }));
    if (!sum || sum.state !== 'off') app.appendChild(settingsBlock());
    app.appendChild(foot());
    if (focusKey) {
      var f = app.querySelector('[data-k="' + focusKey + '"]');
      if (f) f.focus();
    }
    if (announce) say(announce === true ? spoken : announce);
  }

  // ---------- actions ----------
  // Resolves true when saved, false when not (and says so). save() is serialized and reads the stored settings itself, so quick
  // clicks never overwrite each other. quietOK = the caller announces the result itself.
  function change(patch, quietOK) {
    return S.save(patch).then(function (next) {
      st.settings = next;
      recheckMsg();   // a message verdict made under the old settings (minor, language, country) is made again under the new ones
      return ask('veto:rerun');
    }).then(function (sum) {
      if (sum) st.summary = sum;
      render(quietOK ? false : t('saved'));
      return true;
    }, function (err) { render(t(err && err.code === 'limit' ? 'listFull' : 'saveFailed')); return false; });
  }

  function onRecheck() {
    ask('veto:rerun').then(function (sum) { st.summary = sum; render(true); });
  }

  function onShow() {
    ask('veto:show').then(function (sum) {
      if (sum) st.summary = sum;
      // Close the popup so the card on the page is visible (desktop). Mobile popups are full-screen tabs.
      try { globalThis.close(); } catch (e) { render(); }
    });
  }

  // ---------- start ----------
  S.load().then(function (s) {
    st.settings = s;
    return Promise.resolve(api.tabs.query({ active: true, currentWindow: true }));
  }).then(function (tabs) {
    st.tab = tabs && tabs[0] || null;
    st.url = st.tab && st.tab.url || '';
    try { st.host = st.url ? new URL(st.url).hostname : ''; } catch (e) { st.host = ''; }
    return ask('veto:get');
  }).then(function (sum) {
    st.summary = sum;
    render(true);   // the page's selection is NOT read here: opening the popup reads nothing from the page (see useSelection)
  }).catch(function () {
    st.summary = null;
    render(true);
  });
})();
