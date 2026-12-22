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
const CORE = ['core/veto-i18n.js', 'core/veto-tiny-weights.js', 'core/veto-tiny.js', 'core/veto-core.js', 'core/veto-html.js', process.env.VETO_SENSOR_FILE || 'core/veto-sensor.js'];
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
  window.__subs = { shadow: 0, outer: 0 };
  var app = document.createElement('main'); app.id = 'app'; app.style.minHeight = '800px'; app.style.padding = '20px';
  app.innerHTML = '<h1>Checkout</h1><p>Hurry! Offer ends in 09:59. Only 2 left at this price.</p><shop-box></shop-box>' +
    '<form id="outerf" action="#o"><p>Total EUR 40.00</p><input type="text" id="ocard" name="cardnumber" autocomplete="cc-number" aria-label="Card number"><label><input type="checkbox" id="ogift" name="gift"> Gift wrap</label><input type="text" id="oqty" name="quantity" value="1" aria-label="Quantity"><input type="text" id="oord" name="orderQuantity" value="1"><label for="olab">Aantal</label><input type="text" id="olab" name="f9" value="1"><input type="text" id="onote" name="amount" value="">' +
    '<button type="submit" id="outerb">Pay EUR 40.00</button></form>' +
    '<select id="extq" name="extq" form="outerf"><option value="1" selected>1</option><option value="2">2</option></select>' +
    '<input type="search" id="side" name="side" aria-label="Search the shop">';
  document.body.appendChild(app);
  var sr = app.querySelector('shop-box').attachShadow({ mode: 'open' });
  sr.innerHTML = '<form id="payf" action="#p"><p>Total EUR 40.00</p><input type="text" id="card" name="cardnumber" autocomplete="cc-number" aria-label="Card number">' +
    '<qty-box></qty-box>' +
    '<button type="submit" id="payb">Pay EUR 40.00</button></form>';
  // the quantity lives in a component of its own (a second open shadow root under the form)
  sr.querySelector('qty-box').attachShadow({ mode: 'open' }).innerHTML = '<select id="qty" name="qty" aria-label="Tickets"><option value="1" selected>1 ticket</option><option value="3">3 tickets</option></select>';
  sr.getElementById('payf').addEventListener('submit', function (e) { e.preventDefault(); window.__subs.shadow++; });
  document.getElementById('outerf').addEventListener('submit', function (e) { e.preventDefault(); window.__subs.outer++; });
  window.__sr = sr;
  var snap = Veto.sensor.snapshot(app, { url: location.href, title: 'Checkout', pageMarks: false });
  var rep = Veto.analyze(snap, { useTiny: true, context: { minor: false, country: 'BE', lang: 'en' } });
  var r = JSON.parse(JSON.stringify(rep));
  r.decision = { action: 'pause', pauseSeconds: 0, reasons: [], help: [] };
  window.__actions = [];
  window.__m = Veto.sensor.mount(app, r, { lang: 'en', mode: 'none', float: true, dismiss: true, calm: true, pageMarks: false, closedShadow: false, url: location.href,
    onAction: function (a) { window.__actions.push(a.type + (a.outcome ? ':' + a.outcome : '')); } });
  await new Promise(function (r) { setTimeout(r, 300); });
  return { ok: !!__m.host, armed: __m.pauseState().armed };
})()`;

async function withPage(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-chfp-'));
  let child = null, cdp = null;
  try {
    const scripts = CORE.map((s) => u(path.isAbsolute(s) ? s : path.join(ROOT, s)));
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>choices</title></head><body>' +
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
const RECT = '(function (el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; })';
async function clickAt(cdp, finder) {
  const r = await ev(cdp, RECT + '(' + finder + ')');
  assert.ok(r && r.w > 0, 'no box for ' + finder);
  await cdp.click(r.x, r.y); await sleep(300);
}
const state = (cdp) => ev(cdp, '({ open: __m.pauseState().open, subs: __subs, actions: __actions.slice() })');
const SHADOW_PAY = '__sr.getElementById("payb")', OUTER_PAY = 'document.getElementById("outerb")';
const CONTINUE = '__m.root.querySelector("[data-act=continue]")', BACK = '__m.root.querySelector("[data-act=back]")';

// each: [name, how the held step's options are changed, which pay button, which form counts the submit, expect changed]
const CASES = [
  ['a quantity select in a component (open shadow root) under the form', '__sr.querySelector("qty-box").shadowRoot.getElementById("qty").value = "3";', SHADOW_PAY, 'shadow', true],
  ['a select that belongs to the form from outside it (form="id")', 'document.getElementById("extq").value = "2";', OUTER_PAY, 'outer', true],
  ['a checkbox in the form', 'document.getElementById("ogift").checked = true;', OUTER_PAY, 'outer', true],
  ['a typed quantity field', 'document.getElementById("oqty").value = "5";', OUTER_PAY, 'outer', true],
  ['a camel-case quantity field (orderQuantity) changed from 1 to 5', 'document.getElementById("oord").value = "5";', OUTER_PAY, 'outer', true],
  ['a quantity field known only by its label (Aantal)', 'document.getElementById("olab").value = "4";', OUTER_PAY, 'outer', true],
  ['counter-test: a free-text field named amount holding personal text', 'document.getElementById("onote").value = "call me at the usual place after six";', OUTER_PAY, 'outer', false],
  ['counter-test: an unrelated search box in the page', 'document.getElementById("side").value = "shoes";', SHADOW_PAY, 'shadow', false],
  ['counter-test: nothing changed', '', SHADOW_PAY, 'shadow', false]
];
for (const [name, change, pay, which, changed] of CASES) {
  test('held step, ' + name + (changed ? ': changing it asks again and sends nothing' : ': Continue replays the same step once'), { skip: SKIP }, async () => {
    await withPage(async (cdp) => {
      await clickAt(cdp, pay);
      let s = await state(cdp);
      assert.equal(s.open, true, 'held: ' + JSON.stringify(s));
      assert.equal(s.subs[which], 0);
      if (change) await ev(cdp, '(function () { ' + change + ' return 1; })()');
      await clickAt(cdp, CONTINUE);
      s = await state(cdp);
      if (changed) {
        assert.deepEqual([s.open, s.subs[which]], [true, 0], 'still held, nothing sent: ' + JSON.stringify(s));
        assert.ok(s.actions.includes('changed'), JSON.stringify(s.actions));
      } else {
        assert.deepEqual([s.open, s.subs[which]], [false, 1], 'replayed once: ' + JSON.stringify(s));
      }
    });
  });
}

test('the editable-state memo lives for one read: a second synchronous read sees what the page did in between', { skip: SKIP }, async () => {
  await withPage(async (cdp) => {
    const r = await ev(cdp, `(function () {
      var el = document.createElement('div'); el.textContent = 'Private draft'; document.body.appendChild(el);
      var out = {};
      out.first = Veto.sensor.textOf(el);
      el.setAttribute('contenteditable', 'true');
      out.second = Veto.sensor.textOf(el);           // same task, no microtask in between
      el.removeAttribute('contenteditable');
      out.third = Veto.sensor.textOf(el);
      var child = document.createElement('p'); child.textContent = 'Inner words'; el.appendChild(child);
      out.childFirst = Veto.sensor.textOf(child);
      el.setAttribute('contenteditable', 'true');
      out.childSecond = Veto.sensor.textOf(child);   // an ancestor became editable: the child's memo must not survive
      el.removeAttribute('contenteditable');
      var s1 = Veto.sensor.snapshot(el, { url: location.href, pageMarks: false }).text;
      el.setAttribute('contenteditable', 'true');
      var s2 = Veto.sensor.snapshot(el, { url: location.href, pageMarks: false }).text;
      out.snap = [s1.indexOf('Inner words') >= 0, s2.indexOf('Inner words') >= 0];
      return out;
    })()`);
    assert.equal(r.first, 'Private draft');
    assert.equal(r.second, '', 'a node that became editable reads as empty at once');
    assert.equal(r.third, 'Private draft', 'and reads again when it stops being editable');
    assert.equal(r.childFirst, 'Inner words');
    assert.equal(r.childSecond, '', 'an editable ancestor is seen by the very next read');
    assert.deepEqual(r.snap, [true, false], 'snapshots are independent reads too');
  });
});
