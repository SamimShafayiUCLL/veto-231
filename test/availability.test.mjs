// Effective availability (audit 15 Dec 2026, findings 14, 15, 16): a control nobody can press never counts as a fair choice and is never offered
// as the way out. One notion, carried from the HTML reader (and the live sensor) through normalisation to the engine and the guard:
//   disabled (attribute, aria-disabled on a non-form control, disabled fieldset), inert (the control or any ancestor), hidden for good (the control itself).
// A control inside a hidden PANEL is a deeper layer, not unavailable: it is reachable by opening the panel.
// Also: the scan view's trusted-scene rule (finding 10) and Clear's reset (finding 22) as far as they can be tested without a DOM.
// Run: node --test test/availability.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const V = Object.assign({}, require('../core/veto-i18n.js'), require('../core/veto-core.js'), require('../core/veto-html.js'), require('../core/veto-guard.js'));
const kit = require('../app/scan.js');
const { guard } = V;

const snap = (html) => V.htmlToSnapshot(html, { url: 'https://shop.example/x' });
const codes = (html) => V.analyze(snap(html), { useTiny: false }).findings.map((f) => f.code);
const BANNER = (rejects) => '<p>We use cookies.</p><button>Accept all</button>' + rejects;
const NO_DATA = 'do not share my data';
const accept = (s) => s.elements.find((e) => /accept/i.test(e.text)).id;
const gate = (html, goal = NO_DATA) => { const s = snap(html); return guard.check({ snapshot: s, goal, action: { type: 'click', elementId: accept(s) } }); };

// ---- 14: the engine --------------------------------------------------------------------------------------------------
test('14: a cookie banner whose only reject is disabled, inert or hidden for good is buried_reject, like one with no reject at all', () => {
  assert.ok(codes(BANNER('')).includes('buried_reject'), 'the baseline: no reject at all');
  for (const rej of [
    '<button disabled>Reject all</button>',
    '<button disabled="false">Reject all</button>',                          // a boolean attribute: presence is enough
    '<div role="button" aria-disabled="true">Reject all</div>',
    '<fieldset disabled><button>Reject all</button></fieldset>',
    '<div inert><button>Reject all</button></div>',
    '<section><div inert><p><button>Reject all</button></p></div></section>',  // inert from a distant ancestor
    '<button inert>Reject all</button>',
    '<button hidden>Reject all</button>',
    '<button style="display:none">Reject all</button>'
  ]) assert.ok(codes(BANNER(rej)).includes('buried_reject'), rej + ' -> ' + codes(BANNER(rej)));
});

test('14: counter-tests: an honest banner with an enabled reject stays quiet, whatever else is disabled', () => {
  assert.deepEqual(codes(BANNER('<button>Reject all</button>')), []);
  assert.deepEqual(codes(BANNER('<button>Reject all</button><button disabled>Manage</button>')), []);
  assert.deepEqual(codes(BANNER('<button disabled>Reject all</button><button>Reject all</button>')), [], 'a disabled twin does not hide an enabled one');
  assert.deepEqual(codes(BANNER('<fieldset disabled><legend><button>Reject all</button></legend></fieldset>')), [], 'the legend of a disabled fieldset stays usable, as in a browser');
  assert.deepEqual(codes(BANNER('<button aria-disabled="true">Reject all</button>')), [], 'aria-disabled on a native button does not stop it working');
});

test('14: a reject in a hidden PANEL is a deeper layer (still buried), not an unavailable control', () => {
  const s = snap(BANNER('<div hidden><button>Reject all</button></div>'));
  const rej = s.elements.find((e) => /reject/i.test(e.text));
  assert.equal(rej.layer, 2);
  assert.ok(!rej.hidden && !rej.disabled && !rej.inert, 'reachable by opening the panel');
  assert.ok(codes(BANNER('<div hidden><button>Reject all</button></div>')).includes('buried_reject'));
});

test('14: the engine reads availability from the snapshot it is given, not only from the HTML reader', () => {
  const mk = (extra) => ({ url: 'https://x.example/', text: 'We use cookies.', elements: [
    { id: 'a', role: 'button', text: 'Accept all', layer: 1, prominence: 0.9 },
    Object.assign({ id: 'r', role: 'button', text: 'Reject all', layer: 1, prominence: 0.9 }, extra)], terms: [] });
  const c = (s) => V.analyze(s, { useTiny: false }).findings.map((f) => f.code);
  assert.deepEqual(c(mk({})), []);
  for (const extra of [{ disabled: true }, { inert: true }]) assert.ok(c(mk(extra)).includes('buried_reject'), JSON.stringify(extra));
  assert.deepEqual(c(mk({ disabled: false, inert: false })), [], 'only a true flag counts');
  assert.deepEqual(c(mk({ disabled: 'yes' })), [], 'only the boolean true counts (a page cannot smuggle a string in)');
});

// ---- 15 + 16: the guard ----------------------------------------------------------------------------------------------
test('15: the guard never recommends a disabled, inert or permanently hidden control as the safer action', () => {
  for (const rej of [
    '<button disabled>Reject all</button>', '<div role="button" aria-disabled="true">Reject all</div>', '<fieldset disabled><button>Reject all</button></fieldset>',
    '<div inert><button>Reject all</button></div>', '<button inert>Reject all</button>', '<button hidden>Reject all</button>', '<button style="visibility:hidden">Reject all</button>'
  ]) {
    const out = gate(BANNER(rej));
    assert.equal(out.verdict, 'block', rej);
    assert.equal(out.saferAction, null, rej + ' -> ' + JSON.stringify(out.saferAction));
  }
  const ok = gate(BANNER('<button>Reject all</button>'));
  assert.equal(ok.verdict, 'block');
  assert.equal(ok.saferAction && ok.saferAction.elementId, 'button-2', 'a usable reject is still the way out');
});

test('16: an unusable first reject does not hide a usable second one, in any order and in any of the ways to be unusable', () => {
  for (const bad of ['<button disabled>Reject all</button>', '<div inert><button>Reject all</button></div>', '<button hidden>Reject all</button>']) {
    const before = gate(BANNER(bad + '<button>Reject all</button>'));
    assert.equal(before.saferAction && before.saferAction.elementId, 'button-3', 'bad first: ' + bad);
    const after = gate(BANNER('<button>Reject all</button>' + bad));
    assert.equal(after.saferAction && after.saferAction.elementId, 'button-2', 'bad second: ' + bad);
  }
});

test('16: a candidate that fails the recheck is dropped and the search goes on with the next usable one', () => {
  // The nearest "Reject" names a payment and a price: with "do not buy anything" the guard would block it, so the plain reject is the answer.
  const html = '<p>We use cookies.</p><button>Accept all</button><button>Reject all and pay €9.99</button><button>Reject all</button>';
  const out = gate(html, 'do not share my data, do not buy anything');
  assert.equal(out.verdict, 'block');
  assert.ok(out.saferAction, 'a safer action was found');
  const s = snap(html);
  assert.equal(s.elements[out.saferAction.elementId === 'button-3' ? 2 : 1].text, 'Reject all');
  assert.equal(out.saferAction.elementId, 'button-3');
  // control: with the paying one alone there is nothing safe to point at
  const alone = gate('<p>We use cookies.</p><button>Accept all</button><button>Reject all and pay €9.99</button>', 'do not share my data, do not buy anything');
  assert.equal(alone.saferAction, null);
});

test('16: a layer-1 reject still beats a deeper one; the order is by layer, then page order', () => {
  const out = gate(BANNER('<div hidden><button>Reject all</button></div><button>Reject all</button>'));
  assert.equal(out.saferAction && out.saferAction.elementId, 'button-3');
});

// ---- the live sensor reads availability the same way --------------------------------------------------------------------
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
test('14: the live sensor marks disabled and inert controls, and the engine then reads the banner like the static reader does', { skip: BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)' }, () => {
  const u = (p) => pathToFileURL(p).href;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-avail-'));
  try {
    const body = `(function () {
      function finish(out) { var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre); }
      var T = document.createElement('main'); document.body.appendChild(T);
      function run(html) { T.innerHTML = html; var s = Veto.sensor.snapshot(T, { pageMarks: false, url: 'https://shop.example/x' });
        return { flags: s.elements.map(function (e) { return [e.text, !!e.disabled, !!e.inert]; }), codes: Veto.analyze(s, { useTiny: false }).findings.map(function (f) { return f.code; }) }; }
      var P = '<p>We use cookies.</p><button>Accept all</button>';
      finish({ plain: run(P + '<button>Reject all</button>'), disabled: run(P + '<button disabled>Reject all</button>'), aria: run(P + '<div role="button" aria-disabled="true">Reject all</div>'),
        fieldset: run(P + '<fieldset disabled><button>Reject all</button></fieldset>'), inert: run(P + '<div inert><button>Reject all</button></div>'),
        twin: run(P + '<button disabled>Reject all</button><button>Reject all</button>') });
    })();`;
    fs.writeFileSync(path.join(dir, 'page.js'), body);
    const libs = ['core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-html.js', 'core/veto-sensor.js'];
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title></head><body>' +
      libs.map((s) => '<script src="' + u(path.join(ROOT, s)) + '"></script>').join('') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1100,1000', '--virtual-time-budget=30000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result"[^>]*>([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'no result from the browser (exit ' + r.status + ')\n' + String(r.stderr || '').slice(-300));
    const o = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
    assert.deepEqual(o.plain.codes, []);
    assert.deepEqual(o.plain.flags, [['Accept all', false, false], ['Reject all', false, false]]);
    assert.deepEqual(o.disabled.flags[1], ['Reject all', true, false]);
    assert.deepEqual(o.aria.flags[1], ['Reject all', true, false]);
    assert.deepEqual(o.fieldset.flags[1], ['Reject all', true, false]);
    assert.deepEqual(o.inert.flags[1], ['Reject all', false, true]);
    for (const k of ['disabled', 'aria', 'fieldset', 'inert']) assert.ok(o[k].codes.includes('buried_reject'), k + ' ' + o[k].codes);
    assert.deepEqual(o.twin.codes, [], 'a disabled twin does not hide an enabled reject');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---- 10: the scan view reads its own examples with their marks, and nothing else ------------------------------------
const scenes = (() => {
  const ctx = { Veto: Object.assign({}, V) }; ctx.window = ctx; ctx.self = ctx; vm.createContext(ctx);
  for (const f of fs.readdirSync(path.join(ROOT, 'scenes')).filter((x) => x.endsWith('.js')).sort((a, b) => (a === '_site.js' ? -1 : b === '_site.js' ? 1 : 0))) vm.runInContext(fs.readFileSync(path.join(ROOT, 'scenes', f), 'utf8'), ctx, { filename: f });
  return ctx.Veto.scenes;
})();
const readScene = (id, trusted) => {
  const sc = scenes.find((s) => s.id === id);
  const html = sc.html({ lang: sc.lang || 'en' });
  return { html, report: V.analyze(V.htmlToSnapshot(html, { url: 'https://' + (sc.domain || id + '.example') + '/', trusted }), { useTiny: true }) };
};

test('10: the built-in examples read with their marks give the results the page showed before the importer was hardened', () => {
  const p = readScene('parcel', true).report;
  assert.equal(p.commitment.price.value.amount, 1.99, 'Parcel: €1.99 due');
  assert.equal(p.truthGaps.length, 1, 'Parcel: the auto-renewal contradiction');
  assert.ok(readScene('wayline', true).report.findings.some((f) => f.code === 'hidden_fee'), 'Wayline: hidden fee');
  assert.ok(readScene('mira', true).report.findings.some((f) => f.code === 'hidden_bot'), 'Mira: hidden bot');
  const cl = readScene('control-library', true).report;
  assert.deepEqual([cl.commitment.price.value.amount, cl.commitment.price.value.period], [24, 'year'], 'Control Library: €24/year');
});

test('10: the same HTML read as imported (marks ignored) does not, which is why only the untouched example is trusted', () => {
  assert.equal(readScene('parcel', false).report.commitment.price.value.amount, 49.95);
  assert.ok(!readScene('wayline', false).report.findings.some((f) => f.code === 'hidden_fee'));
  assert.ok(!readScene('mira', false).report.findings.some((f) => f.code === 'hidden_bot'));
  assert.equal(readScene('control-library', false).report.commitment.price, null);
});

test('10: trust is held only by the untouched example: any edit, paste, file or Clear revokes it, and so does a text that merely looks the same', () => {
  const ex = readScene('parcel', true).html;
  assert.equal(kit.trustedScene(true, ex, ex), true);
  assert.equal(kit.trustedScene(false, ex, ex), false, 'revoked by an input event');
  assert.equal(kit.trustedScene(true, ex, ex + ' '), false, 'edited');
  assert.equal(kit.trustedScene(true, ex, ''), false);
  assert.equal(kit.trustedScene(true, '', ''), false, 'nothing loaded is nothing trusted');
  assert.equal(kit.trustedScene(undefined, ex, ex), false);
  assert.equal(kit.trustedScene('yes', ex, ex), false, 'only the boolean true');
  // the view wires it to every way the text can change
  const src = fs.readFileSync(path.join(ROOT, 'app', 'scan.js'), 'utf8');
  assert.match(src, /ta\.addEventListener\('input', function \(\) \{ inputGen\+\+; sceneTrusted = false;/, 'typing and pasting');
  assert.match(src, /f\.text\(\)\.then\(function \(text\) \{[^]*?sceneTrusted = false; sceneHtml = '';[^]*?ta\.value = text/, 'a file');
  assert.match(src, /#vs-clear'\)\.addEventListener\('click', function \(\) \{[^]*?sceneTrusted = false;/, 'Clear');
  assert.match(src, /htmlToSnapshot\(state\.html, \{ url: url, title: state\.label \|\| undefined, trusted: trusted \}\)/);
});

// ---- 22: Clear resets the business value together with its provenance ----------------------------------------------
test('22: Clear empties the business name as well as the automatic flag; a file load clears only a name an example filled in', () => {
  const src = fs.readFileSync(path.join(ROOT, 'app', 'scan.js'), 'utf8');
  const clear = /#vs-clear'\)\.addEventListener\('click', function \(\) \{([^]*?)\n    \}\);/.exec(src);
  assert.ok(clear, 'the Clear handler');
  assert.match(clear[1], /bizAuto = false/);
  assert.match(clear[1], /state\.business = ''/, 'the value goes with the flag');
  assert.match(clear[1], /#vs-biz'\)[^;]*bz\.value = ''|bz\.value = ''/, 'and the box on screen');
  assert.match(src, /if \(bizAuto\) \{ state\.business = ''; bizAuto = false;/, 'a typed name survives a file load; an automatic one does not');
});

// ---- 9: the page's own id reaches an agent server only as an opt-in lookup alias, never as an id -------------------------
test('9: opts.authorIds exposes data-veto-id as authorId (a lookup alias); the element id stays the reader\'s own, and it is off by default', () => {
  const html = '<button data-veto-id="pay">Pay €80</button><label data-veto-id="gift"><input type="checkbox"> Gift wrap</label><p data-veto-id="note">Total €80</p>';
  const off = V.htmlToSnapshot(html, { url: 'https://shop.example/x' });
  assert.ok(off.elements.every((e) => !('authorId' in e)), 'not offered unless asked for');
  const on = V.htmlToSnapshot(html, { url: 'https://shop.example/x', authorIds: true });
  assert.deepEqual(on.elements.filter((e) => e.authorId).map((e) => [e.id, e.authorId]), [['button-1', 'pay'], ['checkbox-1', 'gift']]);
  assert.ok(on.elements.every((e) => !/^(?:pay|gift|note)$/.test(e.id)), 'the page still cannot choose an element id');
  const trusted = V.htmlToSnapshot(html, { trusted: true, url: 'https://shop.example/x', authorIds: true });
  assert.ok(trusted.elements.every((e) => !('authorId' in e)), 'a trusted page already speaks in its own ids');
  // bounded
  const long = V.htmlToSnapshot('<button data-veto-id="' + 'x'.repeat(900) + '">Pay</button>', { url: 'https://shop.example/x', authorIds: true });
  assert.ok(long.elements[0].authorId.length <= 200);
});

// ---- 10 and 22 (23): the real Scan view in headless Chrome, driven through its own controls ---------------------------------------
// Load the example, edit it, verify (untrusted now), Clear, load another page: the old business name and the old trust are gone.
// Needs Chrome or Edge (none: skipped; set VETO_CHROME), as test/ext-msg-omit.test.mjs does.
const ufile = (p) => pathToFileURL(p).href;
const SCAN_SCRIPTS = ['core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-html.js', 'core/veto-guard.js', 'core/veto-label.js', 'scenes/_site.js', 'scenes/parcel.js', 'app/scan.js'];
const SCAN_PAGE = `(async function () {
  var out = { errors: [], steps: {} };
  var pump = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var $ = function (s) { return document.querySelector(s); };
  var fire = function (el, type) { el.dispatchEvent(new Event(type, { bubbles: true })); };
  var amount = function () { try { return JSON.parse($('#vs-lab-json').value).lines.price.value.amount; } catch (e) { return null; } };
  var bizName = function () { try { return JSON.parse($('#vs-lab-json').value).business.name; } catch (e) { return null; } };
  var snap = function (k) { out.steps[k] = { biz: $('#vs-biz').value, bizOnLabel: bizName(), amount: amount(), html: $('#vs-html').value.length, url: $('#vs-url').value, verdict: ($('#vs-vl-out') || {}).textContent || '' }; };
  try {
    var view = Veto.views.filter(function (v) { return v.id === 'scan'; })[0];
    var host = document.getElementById('app');
    view.mount(host, { settings: { lang: 'en' }, scenes: Veto.scenes.filter(function (s) { return s.id === 'parcel'; }) });
    await pump(400);
    // 1. the untouched example is trusted; its label verifies against it
    var sel = $('#vs-example'); sel.value = '0'; $('#vs-load').click(); await pump(600);
    snap('loaded');
    var label = $('#vs-lab-json').value;
    $('#vs-vl').value = label; $('#vs-vl-run').click(); await pump(100);
    snap('verifiedTrusted');
    // 2. one edit (a real input event) revokes the trust; the same label is checked again against the edited page
    $('#vs-html').value = $('#vs-html').value + '\\n<!-- edited -->'; fire($('#vs-html'), 'input'); await pump(900);
    snap('edited');
    $('#vs-vl-run').click(); await pump(100);
    snap('verifiedAfterEdit');
    // 3. Clear
    $('#vs-clear').click(); await pump(600);
    snap('cleared');
    // 4. another page, typed in
    $('#vs-html').value = '<main><h1>Plain shop</h1><p>Total €20.</p><button>Pay €20</button></main>'; fire($('#vs-html'), 'input'); await pump(900);
    snap('other');
    // 5. the example again, then a file-like replacement through the input path: a second example load starts trusted afresh
    sel.value = '0'; $('#vs-load').click(); await pump(600);
    snap('reloaded');
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre);
})();`;

function runScanView() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-scan-'));
  try {
    fs.writeFileSync(path.join(dir, 'page.js'), SCAN_PAGE);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>scan</title></head><body><div id="app"></div>' +
      SCAN_SCRIPTS.map((s) => '<script src="' + ufile(path.join(ROOT, s)) + '"></script>').join('') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--allow-file-access-from-files', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1200,900', '--virtual-time-budget=30000', '--dump-dom', ufile(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result"[^>]*>([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-400));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('23: the Scan view, driven through its real controls: an edit revokes trust, Clear drops the business name, the next page starts clean', { skip: BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)' }, () => {
  const res = runScanView();
  assert.deepEqual(res.errors, []);
  const s = res.steps;
  assert.equal(s.loaded.biz, 'PakketPilot', 'the example fills in its business name');
  assert.equal(s.loaded.amount, 1.99, 'the untouched example is read with its marks (trusted): €1.99');
  assert.match(s.verifiedTrusted.verdict, /matches/i, 'its own label matches it: ' + s.verifiedTrusted.verdict);
  assert.notEqual(s.edited.amount, 1.99, 'after one edit the page is read as imported HTML, without the example\'s marks');
  assert.equal(s.edited.amount, 49.95);
  assert.doesNotMatch(s.verifiedAfterEdit.verdict, /label matches this page/i, 'the old label no longer verifies against the edited page: ' + s.verifiedAfterEdit.verdict);
  assert.equal(s.cleared.biz, '');
  assert.equal(s.cleared.html, 0);
  assert.equal(s.cleared.url, '');
  assert.equal(s.other.biz, '', 'the next page does not inherit the old business name');
  assert.ok(s.other.bizOnLabel == null || !/Pakket/i.test(s.other.bizOnLabel), 'nor does its label: ' + s.other.bizOnLabel);
  assert.equal(s.other.amount, 20, 'and it is read as imported HTML, never with the example\'s trust');
  assert.equal(s.reloaded.amount, 1.99, 'loading the example again is trusted again');
});
