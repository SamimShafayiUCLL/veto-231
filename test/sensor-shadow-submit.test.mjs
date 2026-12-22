// A form inside an open shadow root is held at its submit, like any other: the browser does not let a 'submit' event out of a shadow root,
// so Veto listens on each open root it meets. Real headless Chrome or Edge over the DevTools Protocol (a real Enter key press); none: skipped.
//   - a web-component checkout: Enter in the card field submits the pay form, and the pause holds it (nothing is sent)
//   - counter-test: a search form in the same shadow root, submitted with Enter, is not paused
// Run: node --test test/sensor-shadow-submit.test.mjs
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms, what) {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timeout waiting for ' + what); await sleep(100); }
}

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
  async click(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }
  close() { try { this.ws.close(); } catch (e) { /* ignore */ } }
}


const SETUP = `(async function () {
  window.__subs = { pay: 0, search: 0 };
  var app = document.createElement('main'); app.id = 'app'; app.style.minHeight = '800px'; app.style.padding = '20px';
  app.innerHTML = '<h1>Checkout</h1><p>Hurry! Offer ends in 09:59. Only 2 left at this price.</p><shop-box></shop-box>';
  document.body.appendChild(app);
  var sr = app.querySelector('shop-box').attachShadow({ mode: 'open' });
  sr.innerHTML = '<form id="search" action="#s"><input type="search" id="q" name="q" aria-label="Search the shop"><button type="submit" id="sb">Search</button></form>' +
    '<form id="payf" action="#p"><p>Total EUR 40.00</p><input type="text" id="card" name="cardnumber" autocomplete="cc-number" aria-label="Card number"><input type="text" id="cvc" name="cvc" autocomplete="cc-csc" aria-label="Security code"><button type="submit" id="payb">Pay EUR 40.00</button></form>';
  sr.getElementById('search').addEventListener('submit', function (e) { e.preventDefault(); window.__subs.search++; });
  sr.getElementById('payf').addEventListener('submit', function (e) { e.preventDefault(); window.__subs.pay++; });
  // a component that handles Enter itself and submits with requestSubmit(button): no click event comes with it, only a 'submit' (not composed)
  [['q', 'search', 'sb'], ['card', 'payf', 'payb']].forEach(function (c) {
    sr.getElementById(c[0]).addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); sr.getElementById(c[1]).requestSubmit(sr.getElementById(c[2])); } });
  });
  window.__sr = sr;
  var snap = Veto.sensor.snapshot(app, { url: location.href, title: 'Checkout', pageMarks: false });
  var rep = Veto.analyze(snap, { useTiny: true, context: { minor: false, country: 'BE', lang: 'en' } });
  var r = JSON.parse(JSON.stringify(rep));
  r.decision = { action: 'pause', pauseSeconds: 0, reasons: [], help: [] };
  window.__m = Veto.sensor.mount(app, r, { lang: 'en', mode: 'none', float: true, dismiss: true, calm: true, pageMarks: false, closedShadow: false, url: location.href });
  await new Promise(function (r) { setTimeout(r, 300); });
  return { ok: !!__m.host, armed: __m.pauseState().armed };
})()`;

async function withPage(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-shsub-'));
  let child = null, cdp = null;
  try {
    const scripts = CORE.map((s) => u(path.join(ROOT, s)));
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>shadow submit</title></head><body>' +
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
    await waitFor(() => cdp.evaluate('!!(window.Veto && window.Veto.sensor)').catch(() => false), 30000, 'scripts');
    const setup = await cdp.evaluate(SETUP);
    assert.ok(setup.ok && setup.armed, JSON.stringify(setup));
    return await fn(cdp);
  } finally {
    if (cdp) cdp.close();
    if (child && child.pid) {
      try { if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); else process.kill(child.pid, 'SIGKILL'); } catch (e) { /* gone */ }
    }
    await sleep(500);
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* ignore */ }
  }
}
const ev = (cdp, expr) => cdp.evaluate('(function(){ return ' + expr + '; })()');
async function enter(cdp, fieldId) {
  await ev(cdp, '__sr.getElementById(' + JSON.stringify(fieldId) + ').focus() || true');
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await sleep(300);
}

test('a form in an open shadow root: a submit with no click (script-handled Enter) is held; a native Enter is held; a search form is not paused', { skip: SKIP }, async () => {
  await withPage(async (cdp) => {
    const st = (extra) => ev(cdp, '({ open: __m.pauseState().open, subs: __subs })');
    const back = async () => {
      const r = await ev(cdp, '(function () { var b = __m.root.querySelector("[data-act=back]"); var r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; })()');
      assert.ok(r && r.w > 0); await cdp.click(r.x, r.y); await sleep(300);
    };
    // counter-test first: a search is not a commit step, so nothing is held and the page receives the submit
    await enter(cdp, 'q');
    let s = await st();
    assert.deepEqual([s.open, s.subs.search, s.subs.pay], [false, 1, 0], 'search passes: ' + JSON.stringify(s));
    // the pay form, Enter in the card field handled by the component (requestSubmit with the pay button): only a submit event, held
    await enter(cdp, 'card');
    s = await st();
    assert.deepEqual([s.open, s.subs.pay, s.subs.search], [true, 0, 1], 'script-handled submit held: ' + JSON.stringify(s));
    await back();
    s = await st();
    assert.deepEqual([s.open, s.subs.pay], [false, 0], 'Back sends nothing: ' + JSON.stringify(s));
    // a native Enter in the other field (the browser clicks the default button): held through the click, as before
    await enter(cdp, 'cvc');
    s = await st();
    assert.deepEqual([s.open, s.subs.pay], [true, 0], 'native Enter held: ' + JSON.stringify(s));
    await back();
    // Continue after the script-handled Enter replays the very submit once (the shadow-root listener sees its own replay)
    await enter(cdp, 'card');
    s = await st();
    assert.equal(s.open, true);
    const r = await ev(cdp, '(function () { var b = __m.root.querySelector("[data-act=continue]"); var r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; })()');
    assert.ok(r && r.w > 0, 'continue button has a box');
    await cdp.click(r.x, r.y);
    await sleep(400);
    s = await st();
    assert.deepEqual([s.open, s.subs.pay], [false, 1], 'replayed once: ' + JSON.stringify(s));
  });
});
