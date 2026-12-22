// Who may press Veto's buttons, and who may hide a page from Veto. Real headless Chrome or Edge (no browser: skipped; set VETO_CHROME).
//   1. A script on the page can reach the open shadow root and .click() "Not a trick here" (a lasting, site-wide silence) or
//      "Continue anyway". Script-made events (isTrusted false) must do nothing; a real mouse click (DevTools input) must work.
//   2. A website can write data-veto-ignore / data-veto-overlay on its checkout. With pageMarks:false (what the extension uses on
//      real sites) that hides nothing; only the hosts Veto itself made are skipped, by identity, never by attribute.
//   3. The extension's content script: where page marks are honoured, what its cleanup removes, and when a digits-only change
//      (a price, not a ticking clock) counts as a page change.
// Run: node --test test/sensor-trust.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const u = (p) => pathToFileURL(p).href;
const CORE = ['core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-html.js', 'core/veto-sensor.js'];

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

// Load the given scripts into a blank page, run `body` (page script source), read back the JSON it leaves in #veto-result.
function runPage(scripts, body, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-trust-'));
  try {
    fs.writeFileSync(path.join(dir, 'page.js'), body);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>trust</title>' + (opts.head || '') + '</head><body>' +
      scripts.map((s) => '<script src="' + u(s.startsWith('/') || /^[A-Za-z]:/.test(s) ? s : path.join(ROOT, s)) + '"></script>').join('') +
      (opts.pre || '') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1100,1000', '--virtual-time-budget=60000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result">([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-500));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
// Shared by the page scripts: leave the result where the test reads it.
const FINISH = `function finish(out) { var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre); }
function pump(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }`;

// ------------------------------------------------------------------------------------------------ 1. forged clicks (script-made events)
const FORGED = `(function () {
${FINISH}
function scene(id) {
  var sc = Veto.scenes.filter(function (s) { return s.id === id; })[0];
  var site = document.createElement('main');
  var st = document.createElement('style'); st.textContent = sc.css || ''; document.head.appendChild(st);
  site.appendChild(document.createRange().createContextualFragment(sc.html({ lang: 'en' })));
  document.body.appendChild(site);
  return site;
}
function payBtn(site) { return Array.prototype.filter.call(site.querySelectorAll('button,input[type=submit],a'), function (b) { return /buy|pay|subscribe/i.test(b.textContent || b.value || ''); })[0]; }
function forge(el) { el.click(); el.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, cancelable: true })); }
async function round(trust) {
  var site = scene('shardfall');
  var snap = Veto.sensor.snapshot(site, { url: 'https://shop.example/checkout', title: 'Checkout' });
  var report = Veto.analyze(snap, { useTiny: true, context: { minor: false, country: 'BE', lang: 'en' } });
  var actions = [];
  var m = Veto.sensor.mount(site, report, { lang: 'en', mode: 'both', dismiss: true, calm: true, pauseOn: 'commit', url: 'https://shop.example/checkout',
    trustSynthetic: trust, onAction: function (a) { if (a.type !== 'held') actions.push(a.type); /* 'held' = the page's own pay click was caught: not a choice */ } });
  await pump(300);
  var sr = m.host.shadowRoot, o = { trust: trust, notTrickButtons: sr.querySelectorAll('[data-act=nottrick]').length, findings: report.findings.length };
  // the page script reaches into the shadow root and presses "Not a trick here"
  sr.querySelectorAll('[data-act=nottrick]').forEach(forge);
  await pump(100);
  o.afterNotTrick = actions.slice();
  // the pay button of the page is held (the page's own click is not Veto's UI: it is still held)
  var pay = payBtn(site); pay.click();
  await pump(300);
  o.pauseOpened = m.pauseState().open;
  var cont = sr.querySelector('[data-act=continue]'), back = sr.querySelector('[data-act=back]');
  o.hasContinue = !!cont; o.hasBack = !!back;
  if (cont) forge(cont);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await pump(100);
  o.afterContinueAndEscape = actions.slice();
  o.stillOpenAfterThose = m.pauseState().open;
  if (back) forge(back);
  await pump(100);
  o.afterBack = actions.slice();
  o.openAfterBack = m.pauseState().open;
  m.destroy(); site.remove();
  return o;
}
(async function () {
  var out = { errors: [] };
  try { out.guarded = await round(false); out.control = await round(true); } catch (e) { out.errors.push(String(e && e.stack || e)); }
  finish(out);
})();
})();`;

// ------------------------------------------------------------------------------------------------ 2. page marks and Veto's own hosts
const MARKS = `(function () {
${FINISH}
function mkScene(wrapAttr) {
  var sc = Veto.scenes.filter(function (s) { return s.id === 'shardfall'; })[0];
  var site = document.createElement('main');
  var st = document.createElement('style'); st.textContent = sc.css || ''; document.head.appendChild(st);
  var inner = document.createElement('div');
  if (wrapAttr) inner.setAttribute(wrapAttr, '');
  inner.appendChild(document.createRange().createContextualFragment(sc.html({ lang: 'en' })));
  site.appendChild(inner);
  document.body.appendChild(site);
  return site;
}
function read(site, o) {
  var snap = Veto.sensor.snapshot(site, Object.assign({ url: 'https://shop.example/checkout', title: 'Checkout' }, o || {}));
  var report = Veto.analyze(snap, { useTiny: true, context: { minor: false, country: 'BE', lang: 'en' } });
  return { elements: snap.elements.length, text: snap.text.length, codes: report.findings.map(function (f) { return f.code; }).sort() };
}
(async function () {
  var out = { errors: [] };
  try {
    var plain = mkScene(''); out.plain = read(plain); out.plainOff = read(plain, { pageMarks: false }); plain.remove();
    ['data-veto-ignore', 'data-veto-overlay'].forEach(function (attr) {
      var site = mkScene(attr);
      out[attr] = { dflt: read(site), marksOn: read(site, { pageMarks: true }), marksOff: read(site, { pageMarks: false }) };
      site.remove();
    });
    // Veto's own host is skipped whatever pageMarks says, and a lookalike made by the page is not Veto's
    var site = mkScene('');
    var before = read(site, { pageMarks: false });
    var snap0 = Veto.sensor.snapshot(site, { pageMarks: false });
    var report = Veto.analyze(snap0, { useTiny: true, context: { minor: false, country: 'BE', lang: 'en' } });
    var m = Veto.sensor.mount(site, report, { lang: 'en', mode: 'both', dismiss: true, calm: true, pageMarks: false, onAction: function () {} });
    await pump(300);
    var sameWithHost = read(site, { pageMarks: false });
    m.update(report);   // a re-render keeps the host out of the reading too
    await pump(200);
    var afterUpdate = read(site, { pageMarks: false });
    var fake = document.createElement('div'); fake.setAttribute('data-veto-overlay', ''); fake.setAttribute('data-veto-ignore', ''); fake.textContent = 'Total EUR 7.77 per month, cancel any time';
    site.appendChild(fake);
    var snapFake = Veto.sensor.snapshot(site, { pageMarks: false });
    out.own = { hostOwned: Veto.sensor.owned(m.host), hostHasAttr: m.host.hasAttribute('data-veto-overlay'), fakeOwned: Veto.sensor.owned(fake),
      sameWithHost: sameWithHost, before: before,
      fakeText: snapFake.text.indexOf('7.77') >= 0,
      fakeTextDefault: Veto.sensor.snapshot(site).text.indexOf('7.77') >= 0,
      hostTextLeak: Veto.sensor.snapshot(site, { pageMarks: false }).text.indexOf('Not a trick') >= 0 };
    out.own.afterUpdate = afterUpdate;
    // watch(): a change inside Veto's host is ours; a change inside a page-set overlay div is the page's
    var hits = 0;
    var stop = Veto.sensor.watch(site, function () { hits++; }, { delay: 20 });
    var tn = document.createTextNode('x'); m.host.appendChild(tn); tn.data = 'y';
    await pump(200); out.own.watchHostHits = hits;
    fake.textContent = 'Total EUR 19.99 per month'; await pump(300); out.own.watchFakeHits = hits;
    stop();
    m.destroy();
    out.own.fakeSurvivesDestroy = document.body.contains(fake) || site.contains(fake);
    site.remove();
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  finish(out);
})();
})();`;

const SCENES = ['scenes/shardfall.js'];

test('script-made clicks on Veto\'s own card and pause sheet do nothing', { skip: SKIP }, () => {
  const res = runPage([...CORE, ...SCENES], FORGED);
  assert.deepEqual(res.errors, []);
  const g = res.guarded, c = res.control;
  // not a vacuous pass: the buttons exist and the same forged events DO work when a test opts in
  assert.ok(g.findings > 0 && g.notTrickButtons > 0, 'the card has "Not a trick here" buttons: ' + JSON.stringify(g));
  assert.ok(g.pauseOpened && g.hasContinue && g.hasBack, 'the pause sheet opened when the page\'s pay button was pressed: ' + JSON.stringify(g));
  assert.ok(c.afterNotTrick.includes('not-a-trick'), 'control (trustSynthetic): the forged click reaches the card: ' + JSON.stringify(c));
  assert.ok(c.afterBack.includes('back') && !c.openAfterBack, 'control (trustSynthetic): a forged "Take me back" closes the pause: ' + JSON.stringify(c));
  // the guard
  assert.deepEqual(g.afterNotTrick, [], 'forged "Not a trick here" did something');
  assert.deepEqual(g.afterContinueAndEscape, [], 'forged continue or Escape did something');
  assert.equal(g.stillOpenAfterThose, true, 'the pause sheet was closed by a script');
  assert.deepEqual(g.afterBack, [], 'forged "Take me back" did something');
  assert.equal(g.openAfterBack, true);
});

test('page-set data-veto-ignore / data-veto-overlay: honoured by default, ignored with pageMarks:false; Veto\'s own host always skipped', { skip: SKIP }, async (t) => {
  const res = runPage([...CORE, ...SCENES], MARKS);
  assert.deepEqual(res.errors, []);
  assert.ok(res.plain.elements > 5 && res.plain.codes.length > 0, 'the plain scene has findings: ' + JSON.stringify(res.plain));
  for (const attr of ['data-veto-ignore', 'data-veto-overlay']) {
    await t.test(attr + ' on the whole checkout', () => {
      const r = res[attr];
      assert.equal(r.dflt.elements, 0, 'default: the showcase\'s own marks still hide it');
      assert.deepEqual(r.dflt.codes, []);
      assert.equal(r.marksOn.elements, 0);
      assert.deepEqual(r.marksOff, res.plainOff, 'pageMarks:false reads the checkout as if it was not wrapped');
    });
  }
  await t.test('Veto\'s own host', () => {
    const o = res.own;
    assert.equal(o.hostOwned, true);
    assert.equal(o.hostHasAttr, true);
    assert.equal(o.fakeOwned, false, 'a div the page marked itself is not Veto\'s');
    assert.deepEqual(o.sameWithHost, o.before, 'mounting Veto over the page changes nothing about what Veto reads');
    assert.deepEqual(o.afterUpdate, o.before);
    assert.equal(o.hostTextLeak, false, 'the card\'s own text is never read as page text');
    assert.equal(o.fakeText, true, 'pageMarks:false reads a page-made lookalike');
    assert.equal(o.fakeTextDefault, false, 'default: the page-made mark hides it (showcase use)');
    assert.equal(o.watchHostHits, 0, 'a change inside Veto\'s host is not a page change');
    assert.ok(o.watchFakeHits > 0, 'a change inside a page-made overlay div is a page change');
    assert.equal(o.fakeSurvivesDestroy, true, 'destroy() removes Veto\'s host only');
  });
});

// ------------------------------------------------------------------------------------------------ 2b. data-veto-example is a page mark too
// A shop could wrap its countdown in data-veto-example to move it out of snapshot.text. With pageMarks:false (the extension on a real
// site) the attribute, either value, counts for nothing; the generic signals (blockquote, aria-label "Example", ...) still do.
const EXAMPLES = `(function () {
${FINISH}
var COUNTDOWN = 'Hurry, offer ends in 09:59 and only 2 left at this price';
function read(html, o) {
  var site = document.createElement('main');
  site.innerHTML = html;
  document.body.appendChild(site);
  var snap = Veto.sensor.snapshot(site, Object.assign({ url: 'https://shop.example/checkout', title: 'Checkout' }, o || {}));
  var r = {
    inText: snap.text.indexOf('09:59') >= 0,
    inExamples: (snap.examples || []).some(function (e) { return e.text.indexOf('09:59') >= 0; }),
    exCount: Veto.sensor.examples(site, o || {}).length
  };
  site.remove();
  return r;
}
(function () {
  var out = { errors: [] };
  try {
    var wrapped = '<h1>Checkout</h1><div data-veto-example><p>' + COUNTDOWN + '</p></div><p>Total EUR 40.00</p>';
    out.wrappedOff = read(wrapped, { pageMarks: false });
    out.wrappedOn = read(wrapped, { pageMarks: true });
    out.wrappedDefault = read(wrapped);
    var falseAttr = '<h1>Lesson</h1><blockquote data-veto-example="false"><p>' + COUNTDOWN + '</p></blockquote>';
    out.falseOff = read(falseAttr, { pageMarks: false });
    out.falseDefault = read(falseAttr);
    var quote = '<h1>Lesson</h1><blockquote><p>' + COUNTDOWN + '</p></blockquote>';
    out.quoteOff = read(quote, { pageMarks: false });
    out.quoteDefault = read(quote);
    var labelled = '<h1>Lesson</h1><section aria-label="Example of a fake offer"><p>' + COUNTDOWN + '</p></section>';
    out.labelledOff = read(labelled, { pageMarks: false });
    var mock = '<h1>Lesson</h1><div class="checkout-mockup" aria-hidden="true"><p>' + COUNTDOWN + '</p></div>';
    out.mockOff = read(mock, { pageMarks: false });
    // the attribute is still honoured as a plain example when pageMarks comes back on after an off call (no leaked state)
    out.afterOff = read(wrapped, { pageMarks: false }); out.afterOn = read(wrapped);
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  finish(out);
})();
})();`;

test('data-veto-example: a page-set attribute teaches nothing with pageMarks:false; generic example signals still do', { skip: SKIP }, async (t) => {
  const res = runPage([...CORE], EXAMPLES);
  assert.deepEqual(res.errors, []);
  await t.test('pageMarks:false: a countdown inside <div data-veto-example> stays page text', () => {
    assert.deepEqual(res.wrappedOff, { inText: true, inExamples: false, exCount: 0 });
  });
  await t.test('pageMarks on or default: it is an example (showcase behaviour unchanged)', () => {
    for (const r of [res.wrappedOn, res.wrappedDefault]) assert.deepEqual(r, { inText: false, inExamples: true, exCount: 1 });
  });
  await t.test('<blockquote> is still an example with pageMarks:false', () => {
    for (const r of [res.quoteOff, res.quoteDefault]) assert.deepEqual(r, { inText: false, inExamples: true, exCount: 1 });
  });
  await t.test('data-veto-example="false" opts out only where page marks are honoured', () => {
    assert.deepEqual(res.falseDefault, { inText: true, inExamples: false, exCount: 0 });
    assert.deepEqual(res.falseOff, { inText: false, inExamples: true, exCount: 1 }, 'a page cannot un-example a real quote either way it likes');
  });
  await t.test('an aria-label naming an example and a decorative mock-up still count with pageMarks:false', () => {
    assert.deepEqual(res.labelledOff, { inText: false, inExamples: true, exCount: 1 });
    assert.deepEqual(res.mockOff, { inText: false, inExamples: true, exCount: 1 });
  });
  await t.test('no state leaks between calls', () => {
    assert.deepEqual(res.afterOff, res.wrappedOff);
    assert.deepEqual(res.afterOn, res.wrappedOn);
  });
});

// ------------------------------------------------------------------------------------------------ 3. the extension's content script
const EXT_LIBS = ['extension/lib/strings.js', 'extension/lib/settings.js', 'extension/lib/feedback.js', 'extension/lib/dom.js', 'extension/lib/commit.js', 'extension/content.js'];
const CONTENT = `(function () {
${FINISH}
var C = window.__vetoTest && window.__vetoTest.content;
(async function () {
  var out = { errors: [], hookThere: !!C };
  try {
    var L = function (h, p) { return { hostname: h, pathname: p || '/', origin: 'https://' + h }; };
    var home = 'samimshafayiucll.github.io';
    out.marks = {
      home: C.pageMarksFor({ hostname: home, pathname: '/veto-231/index.html', origin: 'https://' + home }),
      homeRoot: C.pageMarksFor({ hostname: home, pathname: '/veto-231/', origin: 'https://' + home }),
      homeNoSlash: C.pageMarksFor({ hostname: home, pathname: '/veto-231', origin: 'https://' + home }),
      homeOtherPath: C.pageMarksFor({ hostname: home, pathname: '/other-project/', origin: 'https://' + home }),
      homeHttp: C.pageMarksFor({ hostname: home, pathname: '/veto-231/', origin: 'http://' + home }),
      lookalike: C.pageMarksFor({ hostname: 'evil.example', pathname: '/veto-231/', origin: 'https://evil.example' }),
      lookalike2: C.pageMarksFor({ hostname: home + '.evil.example', pathname: '/veto-231/', origin: 'https://' + home + '.evil.example' }),
      localhost: C.pageMarksFor({ hostname: 'localhost', pathname: '/', origin: 'http://localhost:8080' }),
      loop4: C.pageMarksFor({ hostname: '127.0.0.1', pathname: '/', origin: 'http://127.0.0.1:3000' }),
      loop6: C.pageMarksFor({ hostname: '[::1]', pathname: '/', origin: 'http://[::1]:3000' }),
      localhostLookalike: C.pageMarksFor({ hostname: 'localhost.evil.example', pathname: '/', origin: 'https://localhost.evil.example' }),
      shop: C.pageMarksFor(L('shop.example', '/checkout')),
      none: C.pageMarksFor(null),
      thisPage: C.pageMarks
    };

    // meaningful(): digits-only changes
    var host = document.createElement('p'); document.body.appendChild(host);
    function textRec(node, was, now) { var old = node.data; node.data = now; return { type: 'characterData', target: node, oldValue: was }; }
    var price = document.createTextNode('Total: EUR 10.00'); host.appendChild(price);
    out.price = {
      first: C.meaningful([textRec(price, 'Total: EUR 10.00', 'Total: EUR 90.00')], 1000),
      secondQuick: C.meaningful([textRec(price, 'Total: EUR 90.00', 'Total: EUR 70.00')], 2000),
      afterQuiet: C.meaningful([textRec(price, 'Total: EUR 70.00', 'Total: EUR 20.00')], 9000)
    };
    var clockEl = document.createElement('span'); document.body.appendChild(clockEl);
    var clock = document.createTextNode('Ends in 09:59'); clockEl.appendChild(clock);
    var ticks = [];
    for (var i = 0; i < 12; i++) ticks.push(C.meaningful([textRec(clock, 'Ends in 09:' + String(59 - i), 'Ends in 09:' + String(58 - i))], 20000 + i * 1000));
    out.clock = ticks;
    // a clock that re-creates its text node each second (same parent) and one in a batch of many ticks
    var el2 = document.createElement('span'); document.body.appendChild(el2);
    var swaps = [];
    for (var k = 0; k < 6; k++) {
      var oldN = document.createTextNode('00:0' + (9 - k)), newN = document.createTextNode('00:0' + (8 - k > 0 ? 8 - k : 0));
      swaps.push(C.meaningful([{ type: 'childList', target: el2, addedNodes: [newN], removedNodes: [oldN] }], 40000 + k * 1000));
    }
    out.swaps = swaps;
    // a countdown and a price as sibling text nodes in one parent: the countdown ticking must not hide the price change
    var shared = document.createElement('div'); document.body.appendChild(shared);
    var cd = document.createTextNode('Ends in 09:59 '), pr = document.createTextNode('Total: EUR 10.00');
    shared.appendChild(cd); shared.appendChild(pr);
    out.sibling = [
      C.meaningful([textRec(cd, 'Ends in 09:59 ', 'Ends in 09:58 ')], 80000),
      C.meaningful([textRec(cd, 'Ends in 09:58 ', 'Ends in 09:57 ')], 81000),
      C.meaningful([textRec(pr, 'Total: EUR 10.00', 'Total: EUR 90.00')], 82000)
    ];
    // the same, but every change replaces the text node (the parent stays): the countdown must not hide the price
    var shared2 = document.createElement('div'); document.body.appendChild(shared2);
    var cd2 = document.createTextNode('Ends in 09:59 '), pr2 = document.createTextNode('Total: EUR 10.00');
    shared2.appendChild(cd2); shared2.appendChild(pr2);
    function replaceRec(oldN, text) {
      var nn = document.createTextNode(text), prev = oldN.previousSibling, next = oldN.nextSibling;
      shared2.replaceChild(nn, oldN);
      return { rec: { type: 'childList', target: shared2, addedNodes: [nn], removedNodes: [oldN], previousSibling: prev, nextSibling: next }, node: nn };
    }
    var rc1 = replaceRec(cd2, 'Ends in 09:58 '), rc2 = replaceRec(rc1.node, 'Ends in 09:57 '), rp = replaceRec(pr2, 'Total: EUR 90.00');
    out.replaced = [C.meaningful([rc1.rec], 90000), C.meaningful([rc2.rec], 91000), C.meaningful([rp.rec], 92000)];
    // a real text change is meaningful at once, digits or not
    var words = document.createTextNode('Only 3 left'); host.appendChild(words);
    out.words = C.meaningful([textRec(words, 'Only 3 left', 'Sold out')], 60000);
    // the other records are unchanged: an element added, an attribute
    var added = document.createElement('div');
    out.added = C.meaningful([{ type: 'childList', target: host, addedNodes: [added], removedNodes: [] }], 70000);
    out.attr = C.meaningful([{ type: 'attributes', target: host, addedNodes: [], removedNodes: [] }], 70000);
    out.stylesOnly = C.meaningful([{ type: 'childList', target: host, addedNodes: [document.createElement('style')], removedNodes: [] }], 70000);

    // sweep() and isOwn()
    var pageOwn = document.createElement('div'); pageOwn.setAttribute('data-veto-overlay', ''); pageOwn.id = 'page-own'; pageOwn.textContent = 'the shop\\'s own element';
    document.body.appendChild(pageOwn);
    var rep = { lang: 'en', findings: [], truthGaps: [], decision: { action: 'allow', pauseSeconds: 0, reasons: [], help: [] } };
    var m = Veto.sensor.mount(document.body, rep, { lang: 'en' });
    await pump(100);
    out.sweep = { hostMade: !!m.host && m.host.hasAttribute('data-veto-overlay'), overlays: document.querySelectorAll('[data-veto-overlay]').length };
    out.isOwn = { page: C.isOwn(pageOwn), pageChild: C.isOwn(pageOwn.firstChild), host: C.isOwn(m.host) };
    C.sweep();
    out.sweep.after = document.querySelectorAll('[data-veto-overlay]').length;
    out.sweep.pageOwnLeft = !!document.getElementById('page-own');
    out.sweep.hostLeft = document.body.contains(m.host);
    m.destroy();
    pageOwn.remove();

  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  finish(out);
})();
})();`;

// An end-to-end page: the shop wraps its whole checkout in data-veto-ignore. The page script waits for the content script's own run.
const E2E = `(function () {
${FINISH}
(async function () {
  var C = window.__vetoTest && window.__vetoTest.content, out = { errors: [], hookThere: !!C };
  try {
    await pump(4000);
    var S = C.state;
    out.e2e = { snapshotOpts: window.__snapOpts, findings: S.report ? S.report.findings.length : -1, error: S.error, runs: S.runs, elCount: S.elCount, shown: !!S.mount };
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  finish(out);
})();
})();`;

const HOOK = '<script>window.__vetoTest = {};</script>';   // before content.js: only a test page does this; a web page cannot reach the isolated world
const EXT_BASE = [path.join(ROOT, 'extension/test/stub.js'), ...CORE.map((f) => path.join(ROOT, f)), path.join(ROOT, 'scenes/shardfall.js'), ...EXT_LIBS.slice(0, -1).map((f) => path.join(ROOT, f))];
const CONTENT_JS = path.join(ROOT, 'extension/content.js');

test('extension content script: page marks only at home, sweep removes only Veto\'s hosts, digits-only changes', { skip: SKIP }, async (t) => {
  const res = runPage([...EXT_BASE, CONTENT_JS], CONTENT, { head: HOOK });
  assert.deepEqual(res.errors, []);
  assert.ok(res.hookThere, 'the content script exposes its test hook');

  await t.test('pageMarks: true only on Veto\'s own site and loopback', () => {
    const m = res.marks;
    assert.deepEqual([m.home, m.homeRoot, m.localhost, m.loop4, m.loop6], [true, true, true, true, true]);
    assert.deepEqual([m.homeNoSlash, m.homeOtherPath, m.homeHttp, m.lookalike, m.lookalike2, m.localhostLookalike, m.shop, m.none, m.thisPage], [false, false, false, false, false, false, false, false, false]);
  });
  await t.test('a one-off digits change is a page change; a ticking clock is not', () => {
    assert.equal(res.price.first, true, 'EUR 10 -> EUR 90 re-checks');
    assert.equal(res.price.secondQuick, true, 'a price that keeps changing is never noise: only a positively identified timer is (see test/sensor-reading.test.mjs)');
    assert.equal(res.price.afterQuiet, true, 'a change after a quiet spell re-checks again');
    assert.deepEqual(res.clock, [true, ...Array(11).fill(false)], 'first tick looked at, the rest ignored (even past 5 s of ticking)');
    assert.deepEqual(res.swaps, [true, ...Array(5).fill(false)], 'a clock that replaces its text node is noise through its parent element');
    assert.deepEqual(res.sibling, [true, false, true], 'a ticking sibling text node does not hide a price change under the same parent');
    assert.deepEqual(res.replaced, [true, false, true], 'replaced text nodes: a ticking countdown does not hide a replaced price under the same parent');
    assert.equal(res.words, true);
    assert.equal(res.added, true);
    assert.equal(res.attr, true);
    assert.equal(res.stylesOnly, false);
  });
  await t.test('sweep() removes Veto\'s own host, not an element the page marked', () => {
    assert.equal(res.sweep.hostMade, true);
    assert.ok(res.sweep.overlays >= 2, 'both the page element and Veto\'s host carry the attribute');
    assert.equal(res.sweep.pageOwnLeft, true);
    assert.equal(res.sweep.hostLeft, false);
    assert.equal(res.sweep.after, 1);
  });
  await t.test('isOwn() is by identity', () => {
    assert.deepEqual(res.isOwn, { page: false, pageChild: false, host: true });
  });
});

test('extension end to end: a checkout wrapped in data-veto-ignore is still analysed off Veto\'s home', { skip: SKIP }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-trust-prep-'));
  try {
    const prep = path.join(dir, 'prep.js');
    fs.writeFileSync(prep, `(function () {
      var sc = Veto.scenes.filter(function (s) { return s.id === 'shardfall'; })[0];
      var st = document.createElement('style'); st.textContent = sc.css || ''; document.head.appendChild(st);
      var inner = document.createElement('main'); inner.setAttribute('data-veto-ignore', '');
      inner.appendChild(document.createRange().createContextualFragment(sc.html({ lang: 'en' })));
      document.body.appendChild(inner);
      var real = Veto.sensor.snapshot;
      Veto.sensor.snapshot = function (el, o) { window.__snapOpts = o && { pageMarks: o.pageMarks }; return real.apply(this, arguments); };
    })();`);
    const res = runPage([...EXT_BASE, prep, CONTENT_JS], E2E, { head: HOOK });
    assert.deepEqual(res.errors, []);
    assert.deepEqual(res.e2e.snapshotOpts, { pageMarks: false });
    assert.equal(res.e2e.error, null);
    assert.ok(res.e2e.elCount > 5, 'elements read: ' + res.e2e.elCount);
    assert.ok(res.e2e.findings > 0, 'findings: ' + res.e2e.findings);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ------------------------------------------------------------------------------------------------ 4. a real mouse click still works
// Drive the page over the DevTools Protocol (Input.dispatchMouseEvent makes isTrusted events), node's built-in WebSocket (Node 22+).
class Cdp {
  constructor(url) {
    this.id = 0; this.pending = new Map();
    this.ws = new WebSocket(url);
    this.ready = new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = () => rej(new Error('websocket error')); });
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) { const p = this.pending.get(m.id); this.pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
    };
  }
  send(method, params) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      // a browser that stays silent fails the test instead of holding it for ever
      setTimeout(() => { if (this.pending.delete(id)) rej(new Error('the browser gave no answer to ' + method + ' within 2 minutes')); }, 120000).unref();
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('page error: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
    return r.result.value;
  }
  close() { try { this.ws.close(); } catch (e) { /* ignore */ } }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms, what) {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timeout waiting for ' + what); await sleep(100); }
}

test('a real (trusted) mouse click on "Not a trick here" still reaches the host', { skip: SKIP }, async () => {
  const r = await realClick(false);
  assert.equal(r.shadowRootIsNull, false);
});

// closedShadow: a page script finds no root to relabel or restyle the buttons through; the card still renders and a real click still works.
test('closedShadow: host.shadowRoot is null, the card still renders, and a real mouse click on "Not a trick here" reaches onAction', { skip: SKIP }, async () => {
  const r = await realClick(true);
  assert.equal(r.shadowRootIsNull, true, 'a page script reads host.shadowRoot: ' + JSON.stringify(r));
  assert.ok(r.cardButtons > 0, 'the card rendered its buttons');
  assert.equal(r.pageReach, 0, 'a page script cannot find the card\'s buttons through the host');
});

async function realClick(closed) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-trust-cdp-'));
  let child = null, cdp = null;
  try {
    const scripts = [...CORE, ...SCENES].map((s) => u(path.join(ROOT, s)));
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>real click</title></head><body style="margin:0">' +
      scripts.map((s) => '<script src="' + s + '"></script>').join('') + '</body></html>');
    const profile = path.join(dir, 'profile');
    child = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check',
      '--disable-gpu', '--disable-extensions', '--remote-allow-origins=*', '--window-size=1200,1000', 'about:blank'], { stdio: 'ignore' });
    child.on('error', () => {});
    const port = await waitFor(() => { try { return Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]) || null; } catch (e) { return null; } }, 30000, 'DevToolsActivePort');
    const target = await waitFor(async () => { try { return (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find((t) => t.type === 'page') || null; } catch (e) { return null; } }, 15000, 'page target');
    cdp = new Cdp(target.webSocketDebuggerUrl);
    await cdp.ready;
    await cdp.send('Page.enable');
    await cdp.send('Page.navigate', { url: u(path.join(dir, 'page.html')) });
    await waitFor(() => cdp.evaluate('!!(window.Veto && window.Veto.sensor && window.Veto.scenes)').catch(() => false), 30000, 'scripts');
    const ready = await cdp.evaluate(`(async function () {
      var sc = Veto.scenes.filter(function (s) { return s.id === 'shardfall'; })[0];
      var st = document.createElement('style'); st.textContent = sc.css || ''; document.head.appendChild(st);
      var site = document.createElement('main');
      site.appendChild(document.createRange().createContextualFragment(sc.html({ lang: 'en' })));
      document.body.appendChild(site);
      var snap = Veto.sensor.snapshot(document.body, { url: 'https://shop.example/', title: 'Shop', pageMarks: false });
      var report = Veto.analyze(snap, { useTiny: true, context: { minor: false, country: 'BE', lang: 'en' } });
      window.__actions = [];
      window.__m = Veto.sensor.mount(document.body, report, { lang: 'en', mode: 'both', float: true, dismiss: true, calm: true, pageMarks: false, closedShadow: ${closed ? 'true' : 'false'}, onAction: function (a) { window.__actions.push(a.type); } });
      await new Promise(function (r) { setTimeout(r, 400); });
      var sr = __m.root, b = sr.querySelector('.dock [data-act=nottrick]');
      if (!b) return { error: 'no button in the card', findings: report.findings.length, dock: sr.querySelector('.dock') ? sr.querySelector('.dock').outerHTML.slice(0, 600) : null };
      var r = b.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { shadowRootIsNull: __m.host.shadowRoot === null, cardButtons: sr.querySelectorAll('[data-act]').length, pageReach: __m.host.shadowRoot ? __m.host.shadowRoot.querySelectorAll('[data-act]').length : 0, x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, hit: hit && hit.tagName, hostIsHit: hit === __m.host, win: [innerWidth, innerHeight], dock: sr.querySelector('.dock').className, dockRect: JSON.stringify(sr.querySelector('.dock').getBoundingClientRect()) };
    })()`);
    assert.ok(!ready.error, JSON.stringify(ready));
    assert.ok(ready.w > 0 && ready.h > 0, 'the button has a box: ' + JSON.stringify(ready));
    assert.equal(ready.hostIsHit, true, 'the button is on top at its centre: ' + JSON.stringify(ready));
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: ready.x, y: ready.y });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: ready.x, y: ready.y, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: ready.x, y: ready.y, button: 'left', clickCount: 1 });
    const actions = await waitFor(async () => { const a = await cdp.evaluate('window.__actions'); return a && a.length ? a : null; }, 5000, 'the click to reach onAction');
    assert.ok(actions.includes('not-a-trick'), JSON.stringify(actions));
    return ready;
  } finally {
    if (cdp) cdp.close();
    if (child && child.pid) {
      try { if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); else process.kill(child.pid, 'SIGKILL'); } catch (e) { /* gone */ }
    }
    await sleep(500);
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* ignore */ }
  }
}
