// What holds a page from OUTSIDE the scanned root is not the page's own say. The Veto Lab (#lab) renders each fictional scene into a host that
// is kept off screen, inert and aria-hidden, then reads it with Veto.sensor.snapshot(site): every control used to come back "inert", the engine
// skipped them as unavailable, and the cookie-wall tricks were missed. The sensor's availability walks (inert on a control or an ancestor,
// aria-hidden on a region that calls itself an example) now end at the scanned root. Inert INSIDE the root (or on the root) still counts.
// Real headless Chrome or Edge (none: skipped; set VETO_CHROME). Run: node --test test/sensor-inert-root.test.mjs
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
const CORE = ['core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-html.js', 'core/veto-guard.js', 'core/veto-sensor.js'];
const SCENES = ['scenes/_site.js'].concat(fs.readdirSync(path.join(ROOT, 'scenes')).filter((f) => /\.js$/.test(f) && f[0] !== '_').map((f) => 'scenes/' + f));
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
var out = { errors: [], scenes: {}, cases: {} };
// the lab's own host: off screen, inert, aria-hidden, around a .site that is the scanned root
function makeHost(held) {
  var h = document.createElement('div');
  if (held) { h.setAttribute('aria-hidden', 'true'); h.inert = true; }
  h.style.cssText = 'position:absolute;left:-10000px;top:0;width:1000px;pointer-events:none;contain:layout style';
  h.innerHTML = '<div class="browser"><div class="site"></div></div>';
  document.body.appendChild(h);
  return h;
}
function read(site, sc) {
  site.setAttribute('lang', sc.lang || '');
  site.innerHTML = sc.html({ lang: sc.lang || 'en' });
  var cleanup = typeof sc.bind === 'function' ? sc.bind(site, { lang: sc.lang || 'en' }) : null;
  var snap = Veto.sensor.snapshot(site, { trusted: true, url: 'https://' + (sc.domain || sc.id + '.example') + '/', title: sc.name });
  var rep = Veto.analyze(snap, { context: { minor: false } });
  if (typeof cleanup === 'function') cleanup();
  site.innerHTML = '';
  return { inert: snap.elements.filter(function (e) { return e.inert; }).length, n: snap.elements.length,
    rows: snap.elements.map(function (e) { return [e.role, e.text, !!e.inert, !!e.hidden, !!e.disabled, e.layer].join('|'); }),
    codes: rep.findings.map(function (f) { return f.code; }).sort().join(',') };
}
try {
  var held = makeHost(true), plain = makeHost(false);
  Veto.scenes.forEach(function (sc) {
    var st = document.createElement('style'); st.textContent = sc.css || ''; document.head.appendChild(st);
    out.scenes[sc.id] = { held: read(held.querySelector('.site'), sc), plain: read(plain.querySelector('.site'), sc) };
  });
  // inert that belongs to the page still counts: on a wrapper inside the root, and on the root itself
  var site = held.querySelector('.site');
  function snapOf(html, rootInert) {
    site.innerHTML = html; if (rootInert) site.setAttribute('inert', ''); else site.removeAttribute('inert');
    var s = Veto.sensor.snapshot(site, { url: 'https://shop.example/', title: 'x', pageMarks: false });
    site.removeAttribute('inert'); site.innerHTML = '';
    return s.elements.filter(function (e) { return e.role === 'button'; }).map(function (e) { return e.text + ':' + (e.inert ? 'inert' : 'live'); });
  }
  out.cases.insideWrapper = snapOf('<div inert><button>Accept all</button></div><button>Reject all</button>', false);
  out.cases.onRoot = snapOf('<button>Accept all</button><button>Reject all</button>', true);
  out.cases.plain = snapOf('<button>Accept all</button><button>Reject all</button>', false);
  // a shadow tree under an inert host OUTSIDE the root is live; inert inside the shadow tree is inert
  site.innerHTML = '<my-box></my-box>';
  site.firstChild.attachShadow({ mode: 'open' }).innerHTML = '<button>Accept all</button><div inert><button>Reject all</button></div>';
  var ss = Veto.sensor.snapshot(site, { url: 'https://shop.example/', title: 'x', pageMarks: false });
  out.cases.shadow = ss.elements.filter(function (e) { return e.role === 'button'; }).map(function (e) { return e.text + ':' + (e.inert ? 'inert' : 'live'); });
  site.innerHTML = '';
} catch (e) { out.errors.push(String(e && e.stack || e)); }
finish(out);
})();`;

function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-inert-'));
  try {
    fs.writeFileSync(path.join(dir, 'page.js'), PAGE);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>inert</title></head><body>' +
      CORE.concat(SCENES).map((s) => '<script src="' + u(path.join(ROOT, s)) + '"></script>').join('') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1100,1000', '--virtual-time-budget=60000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result"[^>]*>([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-500));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('a snapshot reads the same wherever the page sits: in an inert, aria-hidden, off-screen host (the Lab) or on a plain one', { skip: SKIP }, async (t) => {
  const res = run();
  assert.deepEqual(res.errors, []);
  const ids = Object.keys(res.scenes);
  assert.ok(ids.length >= 9, 'every scene ran: ' + ids);
  await t.test('no control of a scene is marked inert because of the host around the root', () => {
    for (const id of ids) assert.equal(res.scenes[id].held.inert, 0, id + ' has ' + res.scenes[id].held.inert + ' inert rows');
  });
  await t.test('rows and findings are the same in the held host and the plain one (every scene)', () => {
    for (const id of ids) {
      assert.deepEqual(res.scenes[id].held.rows, res.scenes[id].plain.rows, id + ': rows');
      assert.equal(res.scenes[id].held.codes, res.scenes[id].plain.codes, id + ': findings');
    }
  });
  await t.test('the cookie-wall scene still shows its asymmetric choice and buried reject button (the Lab\'s live run)', () => {
    assert.match(res.scenes['morning-ledger'].held.codes, /asymmetric_choice/);
    assert.match(res.scenes['morning-ledger'].held.codes, /buried_reject/);
  });
  await t.test('inert that belongs to the page still counts: inside the root, on the root, inside a shadow tree', () => {
    assert.deepEqual(res.cases.insideWrapper, ['Accept all:inert', 'Reject all:live']);
    assert.deepEqual(res.cases.onRoot, ['Accept all:inert', 'Reject all:inert']);
    assert.deepEqual(res.cases.plain, ['Accept all:live', 'Reject all:live']);
    assert.deepEqual(res.cases.shadow, ['Accept all:live', 'Reject all:inert']);
  });
});
