// Live availability (audit 15 Dec 2026, finding 21): the live sensor reads "can a person use this control now" the way the HTML reader does.
//   - hidden for good (the control itself: hidden attribute, display:none, visibility:hidden, also inherited) -> row.hidden
//   - inert through the composed tree (an ancestor, a shadow host, a slot's host) -> row.inert
//   - a control inside a closed panel (an ancestor with `hidden`, a closed <details> or <dialog>) is a deeper layer, NOT hidden
//   - the guard then never points at an unusable control as the safer action
// Real headless Chrome or Edge (none: skipped; set VETO_CHROME). Every page is invented. Run: node --test test/sensor-availability.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const u = (p) => pathToFileURL(p).href;
const CORE = ['core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-html.js', 'core/veto-guard.js', 'core/veto-sensor.js'];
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

function runPage(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-savail-'));
  try {
    fs.writeFileSync(path.join(dir, 'page.js'), body);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>avail</title></head><body>' +
      CORE.map((s) => '<script src="' + u(path.join(ROOT, s)) + '"></script>').join('') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1100,1000', '--virtual-time-budget=30000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result"[^>]*>([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-400));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

const PAGE = `(function () {
function finish(out) { var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre); }
var T = document.createElement('main'); document.body.appendChild(T);
var P = '<p>We use cookies to show you ads.</p><button>Accept all</button>';
// [html (light DOM), shadow-host markup or null]: the reject sits in the light DOM, or inside an open shadow root
var CASES = {
  plain:           { html: P + '<button>Reject all</button>' },
  hiddenAttr:      { html: P + '<button hidden>Reject all</button>' },
  displayNone:     { html: P + '<button style="display:none">Reject all</button>' },
  visibilityHidden: { html: P + '<button style="visibility:hidden">Reject all</button>' },
  ancestorVisHidden: { html: P + '<div style="visibility:hidden"><button>Reject all</button></div>' },
  ancestorVisHiddenOverridden: { html: P + '<div style="visibility:hidden"><button style="visibility:visible">Reject all</button></div>' },
  inertSelf:       { html: P + '<button inert>Reject all</button>' },
  inertAncestor:   { html: P + '<section><div inert><p><button>Reject all</button></p></div></section>' },
  inertHostShadow: { html: P + '<cmp-box inert></cmp-box>', shadow: '<button>Reject all</button>' },
  inertFarHostShadow: { html: P + '<div inert><section><cmp-box></cmp-box></section></div>', shadow: '<div><button>Reject all</button></div>' },
  shadowPlain:     { html: P + '<cmp-box></cmp-box>', shadow: '<button>Reject all</button>' },
  shadowHiddenAttr: { html: P + '<cmp-box></cmp-box>', shadow: '<button hidden>Reject all</button>' },
  panelHidden:     { html: P + '<div hidden><button>Reject all</button></div>' },
  panelDisplayNone: { html: P + '<div style="display:none"><button>Reject all</button></div>' },
  panelDetails:    { html: P + '<details><summary>More options</summary><button>Reject all</button></details>' },
  panelDialog:     { html: P + '<dialog><button>Reject all</button></dialog>' }
};
var out = { errors: [], cases: {} };
Object.keys(CASES).forEach(function (k) {
  try {
    var c = CASES[k];
    T.innerHTML = c.html;
    if (c.shadow) T.querySelector('cmp-box').attachShadow({ mode: 'open' }).innerHTML = c.shadow;
    var s = Veto.sensor.snapshot(T, { pageMarks: false, url: 'https://shop.example/x' });
    var rej = s.elements.filter(function (e) { return /Reject all/.test(e.text); })[0];
    var acc = s.elements.filter(function (e) { return /Accept all/.test(e.text); })[0];
    var g = Veto.guard.check({ snapshot: s, goal: 'do not share my data', action: { type: 'click', elementId: acc.id } });
    out.cases[k] = { row: rej ? { hidden: !!rej.hidden, inert: !!rej.inert, disabled: !!rej.disabled, layer: rej.layer } : null, accept: acc && { hidden: !!acc.hidden, inert: !!acc.inert },
      verdict: g.verdict, safer: g.saferAction ? g.saferAction.elementId : null, rejId: rej && rej.id };
  } catch (e) { out.errors.push(k + ': ' + String(e && e.stack || e)); }
});
finish(out);
})();`;

test('the live sensor reads hidden-for-good and inert (through the composed tree) like the HTML reader; closed panels stay deeper layers', { skip: SKIP }, () => {
  const res = runPage(PAGE);
  assert.deepEqual(res.errors, []);
  const c = res.cases;
  // usable controls: the baseline, and every way of being a normal control
  for (const k of ['plain', 'shadowPlain', 'ancestorVisHiddenOverridden']) {
    assert.deepEqual([c[k].row.hidden, c[k].row.inert, c[k].row.disabled], [false, false, false], k + ' is a normal control: ' + JSON.stringify(c[k]));
    assert.equal(c[k].safer, c[k].rejId, k + ': the reject is the way out: ' + JSON.stringify(c[k]));
    assert.equal(c[k].accept.hidden || c[k].accept.inert, false);
  }
  // hidden for good: row.hidden, and never the safer action
  for (const k of ['hiddenAttr', 'displayNone', 'visibilityHidden', 'ancestorVisHidden', 'shadowHiddenAttr']) {
    assert.equal(c[k].row.hidden, true, k + ' is hidden for good: ' + JSON.stringify(c[k]));
    assert.equal(c[k].safer, null, k + ' is never offered as the way out: ' + JSON.stringify(c[k]));
    assert.equal(c[k].verdict, 'block', k);
  }
  // inert, also from an ancestor and through a shadow boundary
  for (const k of ['inertSelf', 'inertAncestor', 'inertHostShadow', 'inertFarHostShadow']) {
    assert.equal(c[k].row.inert, true, k + ' is inert: ' + JSON.stringify(c[k]));
    assert.equal(c[k].safer, null, k + ' is never offered as the way out: ' + JSON.stringify(c[k]));
  }
  // a control inside a closed panel is a deeper layer, reachable by opening the panel: not hidden, not inert
  for (const k of ['panelHidden', 'panelDisplayNone', 'panelDetails', 'panelDialog']) {
    assert.ok(c[k].row.layer > 1, k + ' is a deeper layer: ' + JSON.stringify(c[k]));
    assert.deepEqual([c[k].row.hidden, c[k].row.inert], [false, false], k + ' is not "hidden for good": ' + JSON.stringify(c[k]));
  }
});

test('the guard refuses to suggest a hidden, inert or disabled control in any form of the flag, and keeps usable ones', () => {
  const V = Object.assign({}, require('../core/veto-i18n.js'), require('../core/veto-core.js'), require('../core/veto-guard.js'));
  const mk = (extra) => ({ url: 'https://x.example/', text: 'We use cookies.', elements: [
    { id: 'a', role: 'button', text: 'Accept all', layer: 1, prominence: 0.9 },
    Object.assign({ id: 'r', role: 'button', text: 'Reject all', layer: 1, prominence: 0.9 }, extra),
    { id: 'r2', role: 'button', text: 'Reject all', layer: 2, prominence: 0.1 }], terms: [] });
  const safer = (extra) => V.guard.check({ snapshot: mk(extra), goal: 'do not share my data', action: { type: 'click', elementId: 'a' } }).saferAction;
  assert.equal((safer({}) || {}).elementId, 'r', 'a usable layer-1 reject wins');
  for (const extra of [{ hidden: true }, { inert: true }, { disabled: true }, { hidden: 1 }, { hidden: 'true' }, { inert: 'yes' }, { visible: false }]) {
    const s = safer(extra);
    assert.ok(!s || s.elementId !== 'r', JSON.stringify(extra) + ' is never the answer: ' + JSON.stringify(s));
  }
  for (const extra of [{ hidden: false }, { inert: false }, { disabled: false }, { hidden: 'false' }]) assert.equal((safer(extra) || {}).elementId, 'r', JSON.stringify(extra) + ' is still usable');
});
