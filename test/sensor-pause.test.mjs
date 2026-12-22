// The pause is a strong prompt that is bound to one step: what Veto holds, what it lets through, and what it never carries over.
// Real headless Chrome or Edge over the DevTools Protocol (Input.dispatchMouseEvent makes isTrusted clicks); none found: skipped (set VETO_CHROME).
//   - a held step is replayed once, exactly (same form, same submitter) and only if a person started it; a script-made click is held but never repeated
//   - "Take me back" and Escape cancel: nothing goes through, nothing is remembered; the next press is held again
//   - the pass is for one step: another price, another option, another address, another button asks again
//   - while a pause is open, another step is held back, not queued and not let through
//   - a replay that cannot be done exactly sends nothing, says so, and keeps protection on
//   - what the page calls the button is quoted, never the label of Veto's own buttons
//   - everything the page inserts during a pause is inert, and Veto only undoes what it did
//   - the host: back where it belongs after a body swap; the page's theme and fonts do not reach the card
// Run: node --test test/sensor-pause.test.mjs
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

const PAGE = `
<style>body{margin:0;font:16px sans-serif} main{padding:20px;max-width:700px} button{padding:12px 20px;font-size:18px}
@font-face{font-family:Atkinson;src:local("Courier New")}</style>
<main id="app">
  <h1>Checkout</h1>
  <p>Hurry! Offer ends in 09:59. Only 2 left at this price.</p>
  <form id="ff" action="#sent" method="get">
    <label><input type="checkbox" id="gift" name="gift"> Gift wrap EUR 3.00</label>
    <p><button type="submit" id="payb">Pay EUR 40.00</button> <button type="submit" id="payc" formaction="#other">Pay EUR 40.00</button></p>
  </form>
  <p><button type="button" id="plain" role="button">Subscribe now EUR 9.99</button></p>
</main>`;

// Everything below runs in the page. P is the harness the tests talk to.
const SETUP = `(async function () {
  window.__subs = 0; window.__clicks = 0; window.__actions = [];
  document.body.insertAdjacentHTML('afterbegin', ${JSON.stringify(PAGE)});
  var ff = document.getElementById('ff');
  ff.addEventListener('submit', function (e) { e.preventDefault(); window.__subs++; window.__lastSubmitter = e.submitter && e.submitter.id; });
  document.getElementById('plain').addEventListener('click', function () { window.__clicks++; });
  var snap = Veto.sensor.snapshot(document.body, { url: location.href, title: 'Checkout', pageMarks: false });
  window.__report = Veto.analyze(snap, { useTiny: true, context: { minor: false, country: 'BE', lang: 'en' } });
  window.__mk = function (secs) {
    var r = JSON.parse(JSON.stringify(window.__report));
    r.decision = { action: 'pause', pauseSeconds: secs || 0, reasons: [], help: [] };
    return r;
  };
  window.__m = Veto.sensor.mount(document.body, window.__mk(0), { lang: 'en', mode: 'none', float: true, dismiss: true, calm: true, pageMarks: false, closedShadow: false,
    url: location.href, onAction: function (a) { window.__actions.push({ type: a.type, replayed: a.replayed, outcome: a.outcome }); } });
  window.__rect = function (sel, inRoot) {
    var el = inRoot ? __m.root.querySelector(sel) : document.querySelector(sel);
    if (!el) return null;
    var b = el.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width, h: b.height };
  };
  window.__st = function () { var s = __m.pauseState(); return { open: s.open, armed: s.armed, passed: s.passed, ready: s.ready, held: s.held, replayable: s.replayable, failed: s.failed, subs: __subs, clicks: __clicks, actions: __actions.map(function (a) { return a.type + (a.outcome ? ':' + a.outcome : ''); }) }; };
  await new Promise(function (r) { setTimeout(r, 300); });
  return { ok: !!__m.host, decision: __report.decision.action };
})()`;

async function withPage(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-pause-'));
  let child = null, cdp = null;
  try {
    const scripts = CORE.map((s) => u(path.join(ROOT, s)));
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>pause</title></head><body>' +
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
    assert.ok(setup.ok, JSON.stringify(setup));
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
async function clickPage(cdp, sel) { const r = await ev(cdp, '__rect(' + JSON.stringify(sel) + ')'); assert.ok(r && r.w > 0, 'no box for ' + sel); await cdp.click(r.x, r.y); await sleep(250); }
async function clickVeto(cdp, sel) { const r = await ev(cdp, '__rect(' + JSON.stringify(sel) + ', true)'); assert.ok(r && r.w > 0, 'no Veto box for ' + sel); await cdp.click(r.x, r.y); await sleep(250); }
const state = (cdp) => ev(cdp, '__st()');

test('a held step is replayed once, exactly; the same step then passes; Back cancels and the next press is held again', { skip: SKIP }, async () => {
  await withPage(async (cdp) => {
    let s = await state(cdp);
    assert.equal(s.armed, true, JSON.stringify(s));
    // a real click on the pay button: held, not submitted
    await clickPage(cdp, '#payb');
    s = await state(cdp);
    assert.deepEqual([s.open, s.subs, s.replayable], [true, 0, true], 'held, not sent: ' + JSON.stringify(s));
    // Take me back: nothing goes through, nothing is remembered
    await clickVeto(cdp, '[data-act=back]');
    s = await state(cdp);
    assert.deepEqual([s.open, s.subs, s.passed], [false, 0, false], JSON.stringify(s));
    assert.ok(!s.actions.some((a) => /^continue/.test(a)), 'Back is not an approval: ' + JSON.stringify(s.actions));
    // the next real press is held again (a closed pause does not switch later pauses off)
    await clickPage(cdp, '#payb');
    s = await state(cdp);
    assert.equal(s.open, true, 'held again after Back: ' + JSON.stringify(s));
    // Continue: replayed exactly once, with the submitter the person pressed
    await clickVeto(cdp, '[data-act=continue]');
    s = await state(cdp);
    assert.deepEqual([s.open, s.subs], [false, 1], JSON.stringify(s));
    assert.equal(await ev(cdp, '__lastSubmitter'), 'payb', 'the replay carried the original submitter');
    assert.ok(s.actions.includes('continue:replayed'), JSON.stringify(s.actions));
    // the same unchanged step is not held again; another step (the second pay button goes to another address) is
    await clickPage(cdp, '#payb');
    s = await state(cdp);
    assert.deepEqual([s.open, s.subs], [false, 2], 'same step passes: ' + JSON.stringify(s));
    await clickPage(cdp, '#payc');
    s = await state(cdp);
    assert.deepEqual([s.open, s.subs], [true, 2], 'another address is another step, held: ' + JSON.stringify(s));
    await clickVeto(cdp, '[data-act=back]');
  });
});

test('Escape cancels like Back', { skip: SKIP }, async () => {
  await withPage(async (cdp) => {
    await clickPage(cdp, '#payb');
    assert.equal((await state(cdp)).open, true);
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await sleep(250);
    const s = await state(cdp);
    assert.deepEqual([s.open, s.subs, s.passed], [false, 0, false], JSON.stringify(s));
    await clickPage(cdp, '#payb');
    assert.equal((await state(cdp)).open, true, 'held again after Escape');
  });
});

test('a change between the press and Continue (an option) asks again and replays nothing; the old Continue does not carry over', { skip: SKIP }, async () => {
  await withPage(async (cdp) => {
    await clickPage(cdp, '#payb');
    assert.equal((await state(cdp)).open, true);
    // the person (or the page) ticks the gift wrap while the pause is open: the step is not the one that was held
    await ev(cdp, "(function(){ var g = document.getElementById('gift'); g.checked = true; return 1; })()");
    await clickVeto(cdp, '[data-act=continue]');
    let s = await state(cdp);
    assert.deepEqual([s.open, s.subs], [true, 0], 'still open, nothing sent: ' + JSON.stringify(s));
    assert.ok(s.actions.includes('changed'), JSON.stringify(s.actions));
    const note = await ev(cdp, "!!__m.root.querySelector('.note2')");
    assert.equal(note, true, 'the sheet says the page changed');
    // choosing again on the new step goes through
    await clickVeto(cdp, '[data-act=continue]');
    s = await state(cdp);
    assert.deepEqual([s.open, s.subs], [false, 1], JSON.stringify(s));
    // and the price changed in the report: an old pass does not cover it
    await ev(cdp, "(function(){ var r = __mk(0); r.commitment = r.commitment || {}; r.commitment.price = { value: { amount: 400, currency: 'EUR' }, quote: 'EUR 400.00' }; __m.update(r); return 1; })()");
    await sleep(200);
    await clickPage(cdp, '#payb');
    assert.equal((await state(cdp)).open, true, 'a different price is a different step');
    await clickVeto(cdp, '[data-act=back]');
  });
});

test('a script-made click is held but never repeated; the person presses the button themselves afterwards', { skip: SKIP }, async () => {
  await withPage(async (cdp) => {
    await ev(cdp, "document.getElementById('payb').click()");   // a page script, not a person
    await sleep(250);
    let s = await state(cdp);
    assert.deepEqual([s.open, s.subs, s.replayable], [true, 0, false], 'held, and not replayable: ' + JSON.stringify(s));
    const said = await ev(cdp, "(__m.root.querySelector('.note2') || {}).textContent || ''");
    assert.match(said, /script/i, said);
    await clickVeto(cdp, '[data-act=continue]');
    s = await state(cdp);
    assert.equal(s.subs, 0, 'nothing was repeated for a script: ' + JSON.stringify(s));
    assert.ok(s.actions.includes('continue:manual'), JSON.stringify(s.actions));
    await clickPage(cdp, '#payb');
    s = await state(cdp);
    assert.deepEqual([s.open, s.subs], [false, 1], 'the person pressed it themselves, and it was let through: ' + JSON.stringify(s));
  });
});

test('while a pause is open, another step is held back (not queued, not let through)', { skip: SKIP }, async () => {
  await withPage(async (cdp) => {
    await clickPage(cdp, '#payb');
    assert.equal((await state(cdp)).open, true);
    await ev(cdp, "(function(){ document.getElementById('payc').click(); document.getElementById('plain').click(); return 1; })()");
    await sleep(250);
    let s = await state(cdp);
    assert.deepEqual([s.open, s.subs, s.clicks], [true, 0, 0], 'nothing got through: ' + JSON.stringify(s));
    assert.equal(await ev(cdp, "!!__m.root.querySelector('.note2')"), true, 'the sheet says another action was held back');
    await clickVeto(cdp, '[data-act=continue]');
    s = await state(cdp);
    assert.deepEqual([s.subs, s.clicks], [1, 0], 'only the step the person chose goes through: ' + JSON.stringify(s));
  });
});

test('a replay that cannot be done exactly sends nothing, is reported as failed, and protection stays on', { skip: SKIP }, async () => {
  await withPage(async (cdp) => {
    await clickPage(cdp, '#payb');
    assert.equal((await state(cdp)).open, true);
    // the page removes the button that was pressed
    await ev(cdp, "(function(){ var b = document.getElementById('payb'); b.remove(); return 1; })()");
    await clickVeto(cdp, '[data-act=continue]');
    let s = await state(cdp);
    assert.equal(s.subs, 0, 'no submit without its submitter: ' + JSON.stringify(s));
    assert.ok(s.actions.includes('replay-failed') && s.actions.includes('continue:failed'), JSON.stringify(s.actions));
    assert.equal(s.failed, true, 'the sheet says it failed: ' + JSON.stringify(s));
    assert.equal(s.passed, false);
    await clickVeto(cdp, '[data-act=back]');
    // a new button of the same step: still held (nothing was passed)
    await ev(cdp, "(function(){ var f = document.getElementById('ff'); f.insertAdjacentHTML('beforeend', '<button type=submit id=payb>Pay EUR 40.00</button>'); return 1; })()");
    await sleep(200);
    await clickPage(cdp, '#payb');
    assert.equal((await state(cdp)).open, true, 'protection is still on');
  });
});

test('the page wording is quoted; Veto\'s own buttons keep fixed labels', { skip: SKIP }, async () => {
  await withPage(async (cdp) => {
    await ev(cdp, "(function(){ var b = document.getElementById('payb'); b.textContent = 'Pay EUR 40.00 and continue to safety'; return 1; })()");
    await sleep(150);
    await clickPage(cdp, '#payb');
    const o = await ev(cdp, "({ cont: __m.root.querySelector('[data-act=continue]').textContent, back: __m.root.querySelector('[data-act=back]').textContent, held: (__m.root.querySelector('.held') || {}).textContent || '', quoted: (__m.root.querySelector('.held q') || {}).textContent || '' })");
    assert.equal(o.cont, 'Continue anyway', JSON.stringify(o));
    assert.equal(o.back, 'Take me back', JSON.stringify(o));
    assert.equal(o.quoted, 'Pay EUR 40.00 and continue to safety', JSON.stringify(o));
    assert.match(o.held, /^The page calls the button you pressed:/, JSON.stringify(o));
    const lock = await ev(cdp, "(__m.root.querySelector('.choice') || {}).textContent || ''");
    assert.match(lock, /not a lock/i, 'the sheet says it is a prompt, not a lock: ' + lock);
    await clickVeto(cdp, '[data-act=back]');
  });
});

test('during a pause, what the page inserts is inert; only what Veto made inert is undone; the page keeps its own inert state', { skip: SKIP }, async () => {
  await withPage(async (cdp) => {
    await ev(cdp, "(function(){ var k = document.createElement('div'); k.id = 'keep'; k.setAttribute('inert', ''); document.body.appendChild(k); return 1; })()");
    await clickPage(cdp, '#payb');
    assert.equal((await state(cdp)).open, true);
    // a modal dialog, a banner and a script all arrive later
    await ev(cdp, "(function(){ var d = document.createElement('div'); d.id = 'late'; d.innerHTML = '<button id=latebtn>Pay now</button>'; document.body.appendChild(d); return 1; })()");
    await sleep(200);
    const mid = await ev(cdp, "({ late: document.getElementById('late').hasAttribute('inert'), app: document.getElementById('app').hasAttribute('inert') })");
    assert.deepEqual(mid, { late: true, app: true }, 'later content is inert too: ' + JSON.stringify(mid));
    // the page makes #late's state its own while the sheet is up (it sets inert itself): that is the page's choice afterwards
    await ev(cdp, "(function(){ document.getElementById('late').setAttribute('inert', ''); return 1; })()");
    await sleep(150);
    await clickVeto(cdp, '[data-act=back]');
    const after = await ev(cdp, "({ late: document.getElementById('late').hasAttribute('inert'), app: document.getElementById('app').hasAttribute('inert'), keep: document.getElementById('keep').hasAttribute('inert') })");
    assert.deepEqual(after, { late: true, app: false, keep: true }, 'undone only where Veto set it and the page did not claim it: ' + JSON.stringify(after));
  });
});

test('the host: back after a replaced <body>; the page\'s theme attribute and fonts do not reach the card', { skip: SKIP }, async () => {
  await withPage(async (cdp) => {
    const r = await ev(cdp, `(async function(){
      var out = {};
      var osDark = matchMedia('(prefers-color-scheme: dark)').matches;
      out.osDark = osDark;
      document.documentElement.setAttribute('data-theme', osDark ? 'light' : 'dark');   // the opposite of the person's own preference
      document.documentElement.classList.add('big-text');
      __m.update(__mk(0)); await new Promise(function (r) { setTimeout(r, 100); });
      var cls = __m.root.querySelector('.vt').className.split(' ');
      out.themed = cls.indexOf('dark') >= 0; out.big = cls.indexOf('big') >= 0; out.sys = cls.indexOf('sys') >= 0;
      var nb = document.createElement('body'); nb.innerHTML = '<p>new</p>';
      document.documentElement.replaceChild(nb, document.body);
      await new Promise(function (r) { setTimeout(r, 300); });
      out.host = __m.hostState();
      out.inNewBody = __m.host.parentNode === document.body;
      return out;
    })()`);
    assert.deepEqual([r.themed, r.big], [r.osDark, false], 'the page cannot set the theme or text size of the card: ' + JSON.stringify(r));
    assert.equal(r.sys, true, 'system type, not the page\'s font: ' + JSON.stringify(r));
    assert.equal(r.inNewBody, true, 'Veto put its host in the current body: ' + JSON.stringify(r));
    assert.equal(r.host.attached, true, JSON.stringify(r));
  });
});

test('a host that is moved under another parent is put back, and Veto says when it cannot hold on', { skip: SKIP }, async () => {
  await withPage(async (cdp) => {
    const r = await ev(cdp, `(async function(){
      var out = { acts: [] };
      var m = __m, wrap = document.createElement('div'); document.body.appendChild(wrap);
      wrap.appendChild(m.host);   // still connected, wrong place
      await new Promise(function (r) { setTimeout(r, 150); });
      out.moved = m.host.parentNode === document.body;
      // a page that keeps taking it away: Veto gives up for now and says so (once)
      var mo = new MutationObserver(function () { if (m.host.isConnected) m.host.remove(); });
      mo.observe(document.body, { childList: true });
      m.host.remove();
      await new Promise(function (r) { setTimeout(r, 500); });
      mo.disconnect();
      out.state = m.hostState();
      out.lost = __actions.filter(function (a) { return a.type === 'protection-lost'; }).length;
      return out;
    })()`);
    assert.equal(r.moved, true, 'back under the body: ' + JSON.stringify(r));
    assert.equal(r.state.gaveUp, true, JSON.stringify(r));
    assert.equal(r.lost, 1, 'told once: ' + JSON.stringify(r));
  });
});

// ------------------------------------------------------------------------------------------------ which controls are held (plain page, script-made clicks are enough: they are held too)
function runPage(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-pause-ctl-'));
  try {
    fs.writeFileSync(path.join(dir, 'page.js'), body);
    fs.writeFileSync(path.join(dir, 'page.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>controls</title></head><body>' +
      CORE.map((s) => '<script src="' + u(path.join(ROOT, s)) + '"></script>').join('') + '<script src="page.js"></script></body></html>');
    const r = spawnSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'profile'),
      '--window-size=1100,1000', '--virtual-time-budget=60000', '--dump-dom', u(path.join(dir, 'page.html'))], { encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    const m = /<pre id="veto-result">([^<]*)<\/pre>/.exec(r.stdout || '');
    assert.ok(m, 'the page produced no result (browser exit ' + r.status + ')\n' + String(r.stderr || '').slice(-500));
    return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const CTL = `(function () {
function finish(out) { var pre = document.createElement('pre'); pre.id = 'veto-result'; pre.textContent = btoa(unescape(encodeURIComponent(JSON.stringify(out)))); document.body.appendChild(pre); }
function pump(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
(async function () {
  var out = { errors: [] };
  try {
    var site = document.createElement('main');
    site.innerHTML = '<h1>Shop</h1><p>Hurry! Only 2 left. EUR 40.00</p>' +
      '<button id="a">Subscribe</button>' +
      '<button id="long">Subscribe to receive our weekly offers, tips and news by email every single week</button>' +
      '<button id="aria" aria-disabled="true">Pay EUR 40.00</button>' +
      '<button id="dis" disabled>Pay EUR 40.00</button>' +
      '<div id="fake" role="button" aria-disabled="true">Pay EUR 40.00</div>' +
      '<fieldset disabled><button id="fs">Pay EUR 40.00</button></fieldset>' +
      '<button id="go1">Go</button>';
    document.body.appendChild(site);
    var snap = Veto.sensor.snapshot(site, { url: 'https://shop.example/c', title: 'Shop', pageMarks: false });
    var report = Veto.analyze(snap, { useTiny: true, context: { minor: false, country: 'BE', lang: 'en' } });
    function mk(stacked) {
      var r = JSON.parse(JSON.stringify(report));
      r.decision = { action: 'pause', pauseSeconds: 0, reasons: [], help: [] };
      r.stacked = stacked || null;
      return r;
    }
    async function pressAll(stacked) {
      var m = Veto.sensor.mount(site, mk(stacked), { lang: 'en', mode: 'none', float: true, calm: true, pageMarks: false, url: 'https://shop.example/c', onAction: function () {} });
      await pump(200);
      var res = {};
      var ids = ['a', 'long', 'aria', 'dis', 'fake', 'fs', 'go1'];
      for (var i = 0; i < ids.length; i++) {
        document.getElementById(ids[i]).click();
        await pump(60);
        res[ids[i]] = m.pauseState().open;
        if (m.pauseState().open) { m.host.shadowRoot ? 0 : 0; var b = m.root.querySelector('[data-act=back]'); b.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
        if (m.pauseState().open) { m.destroy(); m = Veto.sensor.mount(site, mk(stacked), { lang: 'en', mode: 'none', float: true, calm: true, pageMarks: false, url: 'https://shop.example/c', trustSynthetic: true, onAction: function () {} }); await pump(100); }
      }
      m.destroy();
      return res;
    }
    out.plain = await pressAll(null);
    out.stacked = await pressAll({ pattern: 'P8', codes: ['countdown', 'false_scarcity'], stake: 'money', elementIds: ['go1'] });
  } catch (e) { out.errors.push(String(e && e.stack || e)); }
  finish(out);
})();
})();`;

test('which controls are held: full label decides (long sentence is not a commit), native disabled is exempt, aria-disabled alone is not, the stacked-pressure control is held', { skip: SKIP }, async (t) => {
  const res = runPage(CTL);
  assert.deepEqual(res.errors, []);
  await t.test('a short commit word is held; a long sentence that starts with one is not', () => {
    assert.equal(res.plain.a, true, JSON.stringify(res.plain));
    assert.equal(res.plain.long, false, JSON.stringify(res.plain));
  });
  await t.test('natively disabled controls (also inside a disabled fieldset) are exempt; a working button that says aria-disabled is still held', () => {
    assert.equal(res.plain.dis, false, JSON.stringify(res.plain));
    assert.equal(res.plain.fs, false, JSON.stringify(res.plain));
    assert.equal(res.plain.aria, true, JSON.stringify(res.plain));
  });
  await t.test('a non-native role=button with aria-disabled is inert', () => {
    assert.equal(res.plain.fake, false, JSON.stringify(res.plain));
  });
  await t.test('a control without a commit word is held when the engine names it in report.stacked.elementIds', () => {
    assert.equal(res.plain.go1, false, 'not held without the stacked summary: ' + JSON.stringify(res.plain));
    assert.equal(res.stacked.go1, true, JSON.stringify(res.stacked));
  });
});
