// The extension's field checks (extension/content.js hasPaymentField / hasPasswordField, which decide whether a page "has something at stake",
// so whether the quiet mode may hide money tricks) read the composed tree: a card field inside an open shadow root counts, like one in the
// page's own tree. A field that a person cannot use does not count, in either tree: a hidden, aria-hidden, inert or display:none ancestor,
// including one that sits ABOVE the shadow root. Every page is invented. Real headless Chrome or Edge (none: skipped; set VETO_CHROME).
// Run: node --test test/ext-composed-fields.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { requireBrowser } from './browser-required.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const u = (p) => pathToFileURL(p).href;
const SCRIPTS = ['extension/test/stub.js', 'core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-html.js', 'core/veto-sensor.js',
  'extension/lib/strings.js', 'extension/lib/settings.js', 'extension/lib/feedback.js', 'extension/lib/dom.js', 'extension/lib/commit.js', 'extension/content.js'];
function findBrowser() {
  const cands = [process.env.VETO_CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  return cands.find((p) => p && fs.existsSync(p)) || null;
}
const BROWSER = requireBrowser(findBrowser());
const SKIP = BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)';

const PAGE = `(function () {
function finish(out) { var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre); }
function pump(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
(async function () {
  var out = { errors: [], pay: {}, pw: {} };
  try {
    var C = window.__vetoTest.content, S = C.state;
    for (var i = 0; i < 40 && !S.started; i++) await pump(100);
    C.unmount();
    var CARD = '<input type="text" name="num" autocomplete="cc-number" aria-label="Card number">';
    function sh(host, html) { host.attachShadow({ mode: 'open' }).innerHTML = html; }
    // [name, builder(main)], each on a page of its own
    var CASES = {
      lightCard: function (m) { m.innerHTML = '<form>' + CARD + '</form>'; },
      lightCardByName: function (m) { m.innerHTML = '<input type="text" name="cardnumber" aria-label="Number">'; },
      shadowCard: function (m) { m.innerHTML = '<card-box></card-box>'; sh(m.firstChild, CARD); },
      shadowCardByName: function (m) { m.innerHTML = '<card-box></card-box>'; sh(m.firstChild, '<input type="text" name="card_number" aria-label="Number">'); },
      shadowCardNested: function (m) { m.innerHTML = '<outer-box></outer-box>'; sh(m.firstChild, '<div><inner-box></inner-box></div>'); sh(m.firstChild.shadowRoot.querySelector('inner-box'), CARD); },
      shadowCardInForm: function (m) { m.innerHTML = '<form><card-box></card-box></form>'; sh(m.querySelector('card-box'), CARD); },
      shadowIban: function (m) { m.innerHTML = '<card-box></card-box>'; sh(m.firstChild, '<input type="text" name="iban" aria-label="Account">'); },
      // not usable
      shadowCardHiddenInside: function (m) { m.innerHTML = '<card-box></card-box>'; sh(m.firstChild, '<div hidden>' + CARD + '</div>'); },
      shadowCardAriaHiddenInside: function (m) { m.innerHTML = '<card-box></card-box>'; sh(m.firstChild, '<div aria-hidden="true">' + CARD + '</div>'); },
      shadowCardInertInside: function (m) { m.innerHTML = '<card-box></card-box>'; sh(m.firstChild, '<div inert>' + CARD + '</div>'); },
      shadowCardDisabled: function (m) { m.innerHTML = '<card-box></card-box>'; sh(m.firstChild, '<input type="text" disabled name="num" autocomplete="cc-number" aria-label="Card number">'); },
      shadowCardHostHidden: function (m) { m.innerHTML = '<card-box hidden></card-box>'; sh(m.firstChild, CARD); },
      shadowCardHostAriaHidden: function (m) { m.innerHTML = '<div aria-hidden="true"><card-box></card-box></div>'; sh(m.querySelector('card-box'), CARD); },
      shadowCardHostInert: function (m) { m.innerHTML = '<div inert><card-box></card-box></div>'; sh(m.querySelector('card-box'), CARD); },
      shadowCardHostNone: function (m) { m.innerHTML = '<card-box style="display:none"></card-box>'; sh(m.firstChild, CARD); },
      shadowCardHostFaded: function (m) { m.innerHTML = '<card-box style="opacity:0"></card-box>'; sh(m.firstChild, CARD); },
      lightCardHidden: function (m) { m.innerHTML = '<div hidden>' + CARD + '</div>'; },
      shadowPlainField: function (m) { m.innerHTML = '<note-box></note-box>'; sh(m.firstChild, '<input type="text" name="nickname" aria-label="Your nickname">'); },
      noShadowNoCard: function (m) { m.innerHTML = '<p>Nothing to pay here.</p><input type="text" name="nickname" aria-label="Your nickname">'; }
    };
    var PW = {
      lightPw: function (m) { m.innerHTML = '<input type="password" aria-label="Password">'; },
      shadowPw: function (m) { m.innerHTML = '<login-box></login-box>'; sh(m.firstChild, '<input type="password" aria-label="Password">'); },
      shadowPwHidden: function (m) { m.innerHTML = '<login-box hidden></login-box>'; sh(m.firstChild, '<input type="password" aria-label="Password">'); },
      shadowNoPw: function (m) { m.innerHTML = '<login-box></login-box>'; sh(m.firstChild, '<input type="text" aria-label="User">'); }
    };
    function each(table, key, fn) {
      Object.keys(table).forEach(function (k) {
        var m = document.createElement('main'); document.body.appendChild(m);
        try { table[k](m); out[key][k] = fn(); } catch (e) { out.errors.push(k + ': ' + String(e && e.stack || e)); }
        m.remove();
      });
    }
    each(CASES, 'pay', function () { return C.hasPaymentField(); });
    each(PW, 'pw', function () { return C.hasPasswordField(); });
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  finish(out);
})();
})();`;

function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-extf-'));
  try {
    fs.writeFileSync(path.join(dir, 'page.js'), PAGE);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>fields</title><script>window.__vetoTest = {};</script></head><body>' +
      SCRIPTS.map((s) => '<script src="' + u(path.join(ROOT, s)) + '"></script>').join('') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1100,1000', '--virtual-time-budget=60000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result"[^>]*>([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-500));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('extension field checks read the composed tree: a card or password field in an open shadow root counts, an unusable one never does', { skip: SKIP }, async (t) => {
  const res = run();
  assert.deepEqual(res.errors, []);
  await t.test('a card field counts in the page tree and in a shadow root (also nested, also inside a form)', () => {
    for (const k of ['lightCard', 'lightCardByName', 'shadowCard', 'shadowCardByName', 'shadowCardNested', 'shadowCardInForm', 'shadowIban']) assert.equal(res.pay[k], true, k);
  });
  await t.test('a field nobody can use does not count: hidden, aria-hidden, inert, disabled, display:none or faded, inside the shadow root or above it', () => {
    for (const k of ['shadowCardHiddenInside', 'shadowCardAriaHiddenInside', 'shadowCardInertInside', 'shadowCardDisabled', 'shadowCardHostHidden', 'shadowCardHostAriaHidden',
      'shadowCardHostInert', 'shadowCardHostNone', 'shadowCardHostFaded', 'lightCardHidden']) assert.equal(res.pay[k], false, k);
  });
  await t.test('a plain field, or no field, is not a payment field', () => {
    assert.equal(res.pay.shadowPlainField, false); assert.equal(res.pay.noShadowNoCard, false);
  });
  await t.test('a password field: the same', () => {
    assert.equal(res.pw.lightPw, true); assert.equal(res.pw.shadowPw, true);
    assert.equal(res.pw.shadowPwHidden, false); assert.equal(res.pw.shadowNoPw, false);
  });
});
