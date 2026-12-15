// Three hardening checks for the sensor and the extension's content script. Real headless Chrome or Edge (none: skipped; set VETO_CHROME).
//   1. data-veto-role / -layer / -group / -prominence / -terms / -id / -url / -title are the showcase's own scene markup. A real page can
//      write any of them, so with pageMarks:false they steer nothing (a pay button inside data-veto-group="nav" is still a commit control).
//   2. The card's host is a plain page element. Page CSS (display:none, ::part(veto), opacity, transforms) must not hide it; a page that
//      removes it gets it back, but only a few times (no endless loop).
//   3. content.js: an armed pause (waiting for the pay click) does not freeze the card or get marked done; only an OPEN sheet does.
// Run: node --test test/sensor-hardening.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const u = (p) => pathToFileURL(p).href;
const CORE = ['core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-html.js', 'core/veto-sensor.js'];
const SCENES = ['scenes/shardfall.js'];
const EXT_LIBS = ['extension/lib/strings.js', 'extension/lib/settings.js', 'extension/lib/feedback.js', 'extension/lib/dom.js', 'extension/lib/commit.js'];
const CONTENT_JS = path.join(ROOT, 'extension/content.js');
const HOOK = '<script>window.__vetoTest = {};</script>';   // before content.js: only a test page does this

function findBrowser() {
  const cands = [process.env.VETO_CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  return cands.find((p) => p && fs.existsSync(p)) || null;
}
import { requireBrowser } from './browser-required.mjs';
const BROWSER = requireBrowser(findBrowser());
const SKIP = BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)';

function runPage(scripts, body, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-hard-'));
  try {
    fs.writeFileSync(path.join(dir, 'page.js'), body);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>hardening</title>' + (opts.head || '') + '</head><body>' +
      scripts.map((s) => '<script src="' + u(s.startsWith('/') || /^[A-Za-z]:/.test(s) ? s : path.join(ROOT, s)) + '"></script>').join('') +
      (opts.pre || '') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1100,1000', '--virtual-time-budget=60000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result">([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-500));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const FINISH = `function finish(out) { var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre); }
function pump(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }`;

// ------------------------------------------------------------------------------------------------ 1. page-set data-veto-* attributes
const ATTRS = `(function () {
${FINISH}
var CTX = { useTiny: true, context: { minor: false, country: 'BE', lang: 'en' } };
function payOf(site) { return Array.prototype.filter.call(site.querySelectorAll('button,input[type=submit],a'), function (b) { return /buy|pay|subscribe/i.test(b.textContent || b.value || ''); })[0]; }
function scene(wrapGroup) {
  var sc = Veto.scenes.filter(function (s) { return s.id === 'shardfall'; })[0];
  var st = document.createElement('style'); st.textContent = sc.css || ''; document.head.appendChild(st);
  var site = document.createElement('main');
  var frag = document.createRange().createContextualFragment(sc.html({ lang: 'en' }));
  var outer = document.createElement('div');
  if (wrapGroup) {
    frag.querySelectorAll('[data-veto-group]').forEach(function (e) { e.removeAttribute('data-veto-group'); });
    outer.setAttribute('data-veto-group', wrapGroup);
  }
  outer.appendChild(frag); site.appendChild(outer);
  document.body.appendChild(site);
  return { site: site, style: st };
}
// one run: snapshot -> analyse -> mount -> press the pay button
async function pressPay(marks) {
  var s = scene('nav');
  var snap = Veto.sensor.snapshot(s.site, { url: 'https://shop.example/checkout', title: 'Checkout', pageMarks: marks });
  var report = Veto.analyze(snap, CTX);
  var m = Veto.sensor.mount(s.site, report, { lang: 'en', mode: 'both', float: true, dismiss: true, calm: true, pauseOn: 'commit', pageMarks: marks, url: 'https://shop.example/checkout', onAction: function () {} });
  await pump(300);
  var o = { decision: report.decision.action, armedBefore: m.pauseState().armed };
  payOf(s.site).click();
  await pump(300);
  o.open = m.pauseState().open;
  m.destroy(); s.site.remove(); s.style.remove();
  return o;
}
function strip(snap) { var c = JSON.parse(JSON.stringify(snap)); delete c.sensor; return c; }
function readBoth(html, marks) {
  var site = document.createElement('main'); site.innerHTML = html; document.body.appendChild(site);
  var snap = Veto.sensor.snapshot(site, { url: 'https://shop.example/checkout', title: 'Checkout', pageMarks: marks });
  var report = Veto.analyze(snap, CTX);
  var r = { snap: strip(snap), codes: report.findings.map(function (f) { return f.code; }).sort(), decision: report.decision.action };
  site.remove();
  return r;
}
var PLAIN = '<h1>Checkout</h1><p id="t">Hurry! Offer ends in 09:59. Only 2 left at this price.</p>' +
  '<label><input type="checkbox" checked> Add insurance EUR 4.99</label>' +
  '<div id="row"><button class="primary big">Pay EUR 40.00</button> <a href="#">No thanks</a></div>' +
  '<p class="fine">After the trial you pay EUR 12 a month until you cancel.</p><div id="x">Free shipping</div><span id="y">Details</span>';
var MARKED = '<h1>Checkout</h1><p id="t" data-veto-role="price" data-veto-id="zzz">Hurry! Offer ends in 09:59. Only 2 left at this price.</p>' +
  '<label><input type="checkbox" checked data-veto-id="ins" data-veto-group="addon"> Add insurance EUR 4.99</label>' +
  '<div id="row" data-veto-layer="3" data-veto-group="nav"><button class="primary big" data-veto-prominence="0" data-veto-id="pay">Pay EUR 40.00</button> <a href="#" data-veto-prominence="1">No thanks</a></div>' +
  '<p class="fine" data-veto-terms="faq">After the trial you pay EUR 12 a month until you cancel.</p><div id="x" data-veto-role="button">Free shipping</div><span id="y" data-veto-role="timer" data-veto-id="yy">Details</span>';
(async function () {
  var out = { errors: [] };
  try {
    out.navOff = await pressPay(false);
    out.navOn = await pressPay(true);
    out.plainOff = readBoth(PLAIN, false);
    out.markedOff = readBoth(MARKED, false);
    out.markedOn = readBoth(MARKED, true);
    out.plainOn = readBoth(PLAIN, true);
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  finish(out);
})();
})();`;

test('data-veto-* attributes on the page steer nothing with pageMarks:false; the showcase default is unchanged', { skip: SKIP }, async (t) => {
  const res = runPage([...CORE, ...SCENES], ATTRS);
  assert.deepEqual(res.errors, []);
  await t.test('a pay button inside data-veto-group="nav" is still a commit control (pause arms and opens)', () => {
    assert.equal(res.navOff.decision, 'pause', JSON.stringify(res.navOff));
    assert.equal(res.navOff.armedBefore, true, JSON.stringify(res.navOff));
    assert.equal(res.navOff.open, true, 'pageMarks:false: the "nav" group is the page\'s say-so and counts for nothing: ' + JSON.stringify(res.navOff));
  });
  await t.test('the same page with pageMarks on: the group still takes the button out of the commit controls (showcase unchanged)', () => {
    assert.equal(res.navOn.open, false, JSON.stringify(res.navOn));
  });
  await t.test('role, layer, group, prominence, terms, id on page elements change nothing with pageMarks:false', () => {
    assert.deepEqual(res.markedOff, res.plainOff);
  });
  await t.test('not vacuous: with pageMarks on the same attributes do change the reading', () => {
    assert.notDeepEqual(res.markedOn.snap, res.plainOn.snap);
    assert.ok(res.markedOn.snap.elements.some((e) => e.id === 'zzz' || e.id === 'pay'), 'data-veto-id used as id: ' + JSON.stringify(res.markedOn.snap.elements.map((e) => e.id)));
    assert.ok(!res.markedOff.snap.elements.some((e) => e.id === 'zzz' || e.id === 'pay' || e.id === 'ins' || e.id === 'yy'), 'data-veto-id is not an id with pageMarks:false');
    assert.deepEqual(res.markedOff.snap.terms, [], 'data-veto-terms makes no fine print with pageMarks:false');
  });
});

// ------------------------------------------------------------------------------------------------ 2. the card's host
const HOST = `(function () {
${FINISH}
var CTX = { useTiny: true, context: { minor: false, country: 'BE', lang: 'en' } };
function visible(m) {
  var host = m.host, cs = getComputedStyle(host);
  var b = m.root.querySelector('.dock [data-act]');
  var r = b ? b.getBoundingClientRect() : null;
  var hit = r && r.width > 0 ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
  return { connected: host.isConnected, display: cs.display, opacity: cs.opacity, visibility: cs.visibility, hasBtn: !!b, w: r ? Math.round(r.width) : 0, hostIsHit: hit === host };
}
(async function () {
  var out = { errors: [] };
  try {
    var sc = Veto.scenes.filter(function (s) { return s.id === 'shardfall'; })[0];
    var st = document.createElement('style'); st.textContent = sc.css || ''; document.head.appendChild(st);
    var site = document.createElement('main');
    site.appendChild(document.createRange().createContextualFragment(sc.html({ lang: 'en' })));
    document.body.appendChild(site);
    var snap = Veto.sensor.snapshot(document.body, { url: 'https://shop.example/', title: 'Shop', pageMarks: false });
    var report = Veto.analyze(snap, CTX);
    var m = Veto.sensor.mount(document.body, report, { lang: 'en', mode: 'both', float: true, dismiss: true, calm: true, pageMarks: false, closedShadow: true, onAction: function () {} });
    await pump(400);
    out.before = visible(m);
    out.partAttrs = m.root.querySelectorAll('[part]').length;
    out.hasHostState = typeof m.hostState === 'function';
    // page CSS that tries every way to hide the host and the card
    var hide = document.createElement('style');
    hide.textContent = '::part(veto){display:none !important;opacity:0 !important}' +
      'div[data-veto-overlay],div[data-veto-ignore],body > div:last-of-type{display:none !important;opacity:0 !important;visibility:hidden !important;transform:scale(0) translate(-9999px,0) !important;' +
      'contain:strict !important;clip-path:inset(100%) !important;filter:opacity(0) !important;pointer-events:none !important;position:static !important;max-height:0 !important;float:left !important}';
    document.head.appendChild(hide);
    m.relayout(); await pump(300);
    out.cssHidden = visible(m);
    // a page script removes the host once
    m.host.remove();
    await pump(200);
    out.afterRemove = visible(m); out.afterRemoveState = m.hostState();
    // a page that keeps removing it: Veto puts it back a few times, then stops
    var removals = 0;
    var mo = new MutationObserver(function () { if (!m.host.isConnected) return; removals++; m.host.remove(); });
    mo.observe(document.body, { childList: true });
    m.host.remove();
    await pump(600);
    out.loop = { state: m.hostState(), removals: removals, connected: m.host.isConnected };
    await pump(600);
    out.loopLater = m.hostState();
    mo.disconnect();
    m.update(report); await pump(200);
    out.afterUpdate = m.hostState();
    m.destroy();
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  finish(out);
})();
})();`;

test('the card host: no part="veto", page CSS cannot hide it, a page that removes it gets it back a few times only', { skip: SKIP }, async (t) => {
  const res = runPage([...CORE, ...SCENES], HOST);
  assert.deepEqual(res.errors, []);
  assert.ok(res.hasHostState);
  assert.equal(res.before.hasBtn && res.before.w > 0 && res.before.hostIsHit, true, 'the card shows before anything is done to it: ' + JSON.stringify(res.before));
  await t.test('no part attribute in the card', () => assert.equal(res.partAttrs, 0));
  await t.test('page CSS (host tag rules and ::part) cannot hide the host or the card', () => {
    const c = res.cssHidden;
    assert.deepEqual([c.display, c.opacity, c.visibility], ['block', '1', 'visible'], JSON.stringify(c));
    assert.ok(c.hasBtn && c.w > 0 && c.hostIsHit, JSON.stringify(c));
  });
  await t.test('a page that removes the host: it is back after a tick, once', () => {
    assert.equal(res.afterRemove.connected, true);
    assert.ok(res.afterRemove.hostIsHit, JSON.stringify(res.afterRemove));
    assert.equal(res.afterRemoveState.reattached, 1);
    assert.equal(res.afterRemoveState.gaveUp, false);
  });
  await t.test('a page that keeps removing it: no endless loop; Veto gives up and leaves a flag', () => {
    assert.equal(res.loop.state.gaveUp, true, JSON.stringify(res.loop));
    assert.equal(res.loop.state.reattached, 5, JSON.stringify(res.loop));
    assert.equal(res.loop.state.attached, false);
    assert.equal(res.loop.removals <= 6, true, 'the page removed it ' + res.loop.removals + ' times');
    assert.deepEqual(res.loopLater, res.loop.state, 'nothing more happens afterwards');
  });
});

// ------------------------------------------------------------------------------------------------ 3. content.js: the pause is the sensor's; a rescan, a settings change or a closed card never takes it down
const PAUSE = `(function () {
${FINISH}
function payOf() { return Array.prototype.filter.call(document.querySelectorAll('button,input[type=submit],a'), function (b) { return /buy|pay|subscribe/i.test(b.textContent || b.value || ''); })[0]; }
(async function () {
  var C = window.__vetoTest && window.__vetoTest.content, out = { errors: [], hookThere: !!C };
  try {
    var S = C.state;
    for (var i = 0; i < 40 && !S.mount; i++) await pump(250);
    out.mounted = !!S.mount;
    var calls = 0, real = S.mount.update;
    S.mount.update = function () { calls++; return real.apply(this, arguments); };
    var eff = function () { return C.effective(S.report); };
    out.decision = eff().decision.action;
    out.noDoneSet = !('pauseDone' in S) && !('pauseActive' in S);
    var ps = S.mount.pauseState();
    out.armed = { armed: ps.armed, open: ps.open };
    // 1. armed, not open: an update goes through
    C.mountOrUpdate(eff());
    out.armedUpdate = { calls: calls };
    // 2. the pay press opens the pause (a script-made click is held too)
    payOf().click();
    await pump(300);
    out.opened = S.mount.pauseState().open;
    // 3. open: evidence refreshes (the update goes through), the sheet stays, there is no 3-minute cap that counts as a choice
    var before = calls;
    C.mountOrUpdate(eff());
    out.openRefreshed = { calls: calls - before, stillOpen: S.mount.pauseState().open };
    var held = S.mount.pauseState().held;
    out.heldKept = !!held;
    // 4. a rescan with nothing left to show does not take the open pause down
    var saved = S.report;
    S.report = Object.assign({}, saved, { findings: [], truthGaps: [], decision: { action: 'allow', pauseSeconds: 0, reasons: [], help: [] }, counts: { tricks: 0, gaps: 0, total: 0 } });
    C.render();
    out.emptyRescan = { stillOpen: S.mount.pauseState().open, mounted: !!S.mount };
    S.report = saved;
    C.render();
    // 5. no choice of the person switches the pause off for the page
    C.onAction({ type: 'held' });
    C.onAction({ type: 'back' });
    C.onAction({ type: 'continue' });
    out.afterChoices = C.effective(S.report).decision.action;
    // 6. closing the card hides it; the pause stays armed and still opens
    var key = C.pageKey();
    S.mount.pauseState().open && document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));   // script-made: ignored by Veto, so close through the sheet
    var back = S.mount.root.querySelector('[data-act=back]');
    if (back && S.mount.pauseState().open) { back.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
    out.stillOpenAfterScriptBack = S.mount.pauseState().open;
    out.closedMode = null;
    C.unmount();   // an open pause makes what the page adds inert, also the result element below
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  finish(out);
})();
})();`;

const CLOSED = `(function () {
${FINISH}
function payOf() { return Array.prototype.filter.call(document.querySelectorAll('button,input[type=submit],a'), function (b) { return /buy|pay|subscribe/i.test(b.textContent || b.value || ''); })[0]; }
(async function () {
  var C = window.__vetoTest && window.__vetoTest.content, out = { errors: [] };
  try {
    var S = C.state;
    for (var i = 0; i < 40 && !S.mount; i++) await pump(250);
    C.onAction({ type: 'close' });
    await pump(300);
    out.closed = S.closed.size;
    out.mountKept = !!S.mount;
    out.cardGone = !S.mount.root.querySelector('.dock .card');
    out.pins = ['.pins', '.ink', '.notes', '.dock'].map(function (q) { return getComputedStyle(S.mount.root.querySelector(q)).display; }).join(',');
    payOf().click();
    await pump(300);
    out.pauseAfterClose = S.mount.pauseState().open;
    out.armed = S.mount.pauseState().armed;
    var key = C.pageKey();
    out.keyHasQueryAndHash = key.indexOf('?') > 0 && key.indexOf('#') > 0;
    C.unmount();
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  finish(out);
})();
})();`;

function withContent(script, body, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-hard-prep-'));
  try {
    const prep = path.join(dir, 'prep.js');
    fs.writeFileSync(prep, `(function () {
      var sc = Veto.scenes.filter(function (s) { return s.id === 'shardfall'; })[0];
      var st = document.createElement('style'); st.textContent = sc.css || ''; document.head.appendChild(st);
      var inner = document.createElement('main');
      inner.appendChild(document.createRange().createContextualFragment(sc.html({ lang: 'en' })));
      document.body.appendChild(inner);
    })();`);
    const base = [path.join(ROOT, 'extension/test/stub.js'), ...CORE.map((f) => path.join(ROOT, f)), ...SCENES.map((f) => path.join(ROOT, f)), ...EXT_LIBS.map((f) => path.join(ROOT, f))];
    return runPage([...base, prep, CONTENT_JS], body, { head: HOOK });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('content.js: an open pause is refreshed, not frozen; a rescan with nothing left, or a choice, never takes it down or switches it off', { skip: SKIP }, async (t) => {
  const res = withContent(null, PAUSE);
  assert.deepEqual(res.errors, []);
  assert.ok(res.hookThere && res.mounted, JSON.stringify(res));
  assert.equal(res.decision, 'pause');
  await t.test('armed, not open: updates go through', () => {
    assert.deepEqual(res.armed, { armed: true, open: false });
    assert.equal(res.armedUpdate.calls, 1);
  });
  await t.test('the pay press opens the pause', () => assert.equal(res.opened, true));
  await t.test('no "done" or "frozen" state exists in the content script any more', () => assert.equal(res.noDoneSet, true));
  await t.test('an open pause takes the new evidence (no freeze, no cap) and keeps its held action', () => {
    assert.deepEqual(res.openRefreshed, { calls: 1, stillOpen: true });
    assert.equal(res.heldKept, true);
  });
  await t.test('a rescan that finds nothing does not destroy the open pause', () => {
    assert.deepEqual(res.emptyRescan, { stillOpen: true, mounted: true });
  });
  await t.test('back, continue and held never downgrade the decision for the page', () => assert.equal(res.afterChoices, 'pause'));
});

test('content.js: closing the card hides it but the pause stays armed; the page key carries the query and the hash route', { skip: SKIP }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-hard-closed-'));
  try {
    const res = withContent(null, CLOSED.replace("var S = C.state;", "var S = C.state; history.replaceState(null, '', location.pathname + '?order=7#/step/2');"));
    assert.deepEqual(res.errors, []);
    await t.test('the card is gone (no card, no marks) but the mount is kept', () => {
      assert.equal(res.closed, 1, JSON.stringify(res));
      assert.equal(res.mountKept, true);
      assert.equal(res.cardGone, true);
      assert.equal(res.pins, 'none,none,none,none', 'no marks, no numbers, no card: ' + res.pins);
    });
    await t.test('the pause still arms and opens after the card was closed', () => {
      assert.equal(res.pauseAfterClose, true, JSON.stringify(res));
    });
    await t.test('the page key includes the query and the hash route', () => assert.equal(res.keyHasQueryAndHash, true));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
