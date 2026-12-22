// How the showcase behaves as software, in one real headless Chrome or Edge: the answer is never left off screen, focus is
// not thrown away, the language and age switches are one setting, class mode survives a reload, an address alone gets an
// answer, Back returns to where you were, a file dropped beside the box stays put, and a new version arrives quietly.
// Its own server on 127.0.0.1; no network. Without a browser it is skipped (VETO_REQUIRE_BROWSER=1 makes that a failure).
// Run: node --test test/web-behaviour.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { requireBrowser } from './browser-required.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BROWSER = requireBrowser([process.env.VETO_CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
  .find((p) => p && fs.existsSync(p)) || null);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml' };
// A second name for this machine, so the service worker behaves as it does when published (not as on localhost).
const PUBLISHED = 'veto.example';
const served = { release: '', noReader: false, slow: null };   // slow: { file, ms } answers one file late
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startServer() {
  const server = http.createServer((req, res) => {
    let p;
    try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); return res.end(); }
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT + path.sep) || (served.noReader && p.startsWith('/vendor/ocr/'))) { res.writeHead(404); return res.end(); }
    const late = served.slow && p === served.slow.file ? served.slow.ms : 0;
    setTimeout(() => fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      if (p === '/sw.js' && served.release) buf = Buffer.from(String(buf).replace(/const VERSION = '[0-9a-f]+';/, "const VERSION = '" + served.release + "';"));
      res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(buf);
    }), late);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

class Cdp {
  constructor(url) {
    this.id = 0; this.pending = new Map(); this.log = [];
    this.ws = new WebSocket(url);
    this.ready = new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = () => rej(new Error('websocket error')); });
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') this.log.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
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
  // byPerson: as after a click. Without it Chrome lets a script that changes the address of a page still loading replace the
  // history entry instead of adding one, and Back would leave the site.
  async eval(expression, byPerson = false) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: byPerson });
    if (r.exceptionDetails) throw new Error('page error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }
  async until(expression, what, ms = 15000) {
    const end = Date.now() + ms;
    for (;;) {
      const v = await this.eval(expression).catch(() => null);
      if (v) return v;
      if (Date.now() > end) throw new Error('timeout waiting for ' + what);
      await sleep(80);
    }
  }
}

let server, child, cdp, profile, base;

// A fresh page: storage cleared unless keep is set.
async function open(hash, { keep = false, width = 1280, height = 720 } = {}) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  if (!keep) {
    await cdp.send('Page.navigate', { url: base + 'manifest.webmanifest' });
    await cdp.until('location.pathname === "/manifest.webmanifest" && document.readyState === "complete"', 'blank page');
    await cdp.eval('localStorage.clear(); sessionStorage.clear(); 1');
  }
  await cdp.send('Page.navigate', { url: 'about:blank' });
  await cdp.until('location.href === "about:blank"', 'about:blank');
  await cdp.send('Page.navigate', { url: base + '#' + hash });
  await cdp.until('!!(window.Veto && Veto.app && document.querySelector("#view .view"))', hash);
  await sleep(250);
}
const go = async (hash) => { await cdp.eval(`location.hash = '#${hash}'; 1`, true); await cdp.until('!document.querySelector("#view[aria-busy=true]")', hash + ' loaded'); await sleep(400); };
// press a button the way a keyboard user does: focus it, then Enter
async function press(selector) {
  await cdp.eval(`(() => { const b = document.querySelector(${JSON.stringify(selector)}); if (!b) throw new Error('no ' + ${JSON.stringify(selector)}); b.focus(); })()`);
  const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...key });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
  await sleep(150);
}
const active = () => cdp.eval('(() => { const a = document.activeElement; return a === document.body ? "BODY" : a.tagName + " " + (a.getAttribute("data-act") || a.getAttribute("data-cls") || a.id || a.className) + " | " + a.textContent.trim().slice(0, 80); })()');
// is the element fully inside the window, below the sticky bar; waits for a smooth scroll to end
async function assertInWindow(selector, what) {
  await cdp.until(`(() => { const n = document.querySelector(${JSON.stringify(selector)}); if (!n) return false;
    const r = n.getBoundingClientRect(), t = document.querySelector('.top');
    const bar = t && !t.classList.contains('away') && !t.classList.contains('on-brand') ? t.getBoundingClientRect().bottom : 0;
    return r.height > 0 && r.top >= bar - 1 && r.bottom <= innerHeight + 1; })()`, what + ' in the window', 4000);
}
async function assertFocus(selector, what) {
  await cdp.until(`(() => { const n = document.querySelector(${JSON.stringify(selector)}); return !!n && (document.activeElement === n); })()`, what + ' focused', 4000)
    .catch(async (e) => { throw new Error(e.message + '; focus is on ' + await active()); });
}

test('the showcase behaves', { skip: BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME)', timeout: 9 * 60 * 1000 }, async (t) => {
  server = await startServer();
  const port = server.address().port;
  base = 'http://127.0.0.1:' + port + '/';
  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-web-'));
  try {
    child = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check',
      '--disable-gpu', '--disable-extensions', '--remote-allow-origins=*', '--host-resolver-rules=MAP ' + PUBLISHED + ' 127.0.0.1',
      '--unsafely-treat-insecure-origin-as-secure=http://' + PUBLISHED + ':' + port, 'about:blank'], { stdio: 'ignore' });
    let dbg = 0, target = null;
    for (let i = 0; i < 300 && !target; i++) {
      await sleep(100);
      try {
        dbg = dbg || Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
        target = (await (await fetch('http://127.0.0.1:' + dbg + '/json/list')).json()).find((x) => x.type === 'page') || null;
      } catch (e) { /* not up yet */ }
    }
    assert.ok(target, 'browser did not start');
    cdp = new Cdp(target.webSocketDebuggerUrl);
    await cdp.ready;
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    await t.test('3: a screenshot that cannot be read says so where you can see it', async () => {
      for (const [name, type] of [['notes.txt', 'text/plain'], ['broken.png', 'image/png']]) {
        await open('lens');
        await cdp.eval(`(() => { const i = document.querySelector('#ln-file'), d = new DataTransfer();
          d.items.add(new File(['not an image'], '${name}', { type: '${type}' })); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
        await cdp.until('!!document.querySelector(".ln-err[role=alert]")', 'error for ' + name);
        await assertInWindow('.ln-err[role=alert]', 'error for ' + name);
        await assertFocus('.ln-err[role=alert]', 'error for ' + name);
      }
    });

    await t.test('3 and 13: a screenshot result is in view; another text language offers to read it again', async () => {
      await open('lens');
      await press('[data-sample="control-bakery"]');
      await cdp.until('!!document.querySelector(".ln-sum .verdict")', 'verdict', 90000);
      await assertInWindow('.ln-sum .verdict', 'verdict');
      await assertFocus('.ln-sum .verdict', 'verdict');
      assert.equal(await cdp.eval('document.querySelector(".ln-again").hidden'), true);
      await press('[data-ctl=tl] button[data-v="fr"]');
      assert.equal(await cdp.eval('document.querySelector(".ln-again").hidden'), false);
    });

    await t.test('13: the text reader offline asks you to connect once', async () => {
      served.noReader = true;
      try {
        await open('lens');
        await press('[data-sample="control-bakery"]');
        await cdp.until('/Connect once/.test(document.querySelector(".ln-body").textContent)', 'offline message');
      } finally { served.noReader = false; }
    });

    await t.test('13: the words shared with an image are kept and can be checked', async () => {
      await open('home');
      await cdp.eval(`(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 200;
        return new Promise((res) => c.toBlob((blob) => { Veto.pwa.share = { image: blob, imageName: 'shot.png', text: 'Pay the fee today' }; Veto.app.go('lens'); res(1); })); })()`);
      await cdp.until('/came with the image/.test(document.querySelector(".ln-main").textContent) && !!document.querySelector(".ln-sum .verdict")', 'caption', 90000);
      await press('[data-act=caption]');
      await cdp.until('location.hash === "#messages" && [...document.querySelectorAll("#view textarea")].some((t) => t.value === "Pay the fee today")', 'message check');
    });

    await t.test('3 and 4: Terms watch brings the answer into view', async () => {
      await open('watch:paste');
      await cdp.eval(`(() => { document.querySelector('#wt-a').value = 'You pay 5 euro a month. You can cancel at any time.';
        document.querySelector('#wt-b').value = 'You pay 9 euro a month. The minimum term is 12 months. Cancel by letter.';
        document.querySelector('[data-act=compare]').scrollIntoView({ block: 'center' }); })()`);
      await press('[data-act=compare]');
      await assertInWindow('#wt-res-h', 'result heading');
      await assertFocus('#wt-res-h', 'result heading');
      await open('watch:paste');
      await press('[data-act=example]');
      await assertInWindow('#wt-res-h', 'result heading');
      await assertFocus('#wt-res-h', 'result heading');
    });

    await t.test('3: Scan brings the report into view', async () => {
      await open('scan');
      await cdp.eval(`(() => { const a = document.querySelector('#vs-html'); a.value = '<main><h1>Shop</h1><p>Only 2 left! Offer ends in 09:59.</p><button>Buy now</button></main>';
        document.querySelector('#vs-run').scrollIntoView({ block: 'start' }); window.scrollBy(0, 300); })()`);
      await press('#vs-run');
      await assertInWindow('#vs-report .vs-sum', 'report');
      await assertFocus('#vs-report .vs-sum', 'report');
    });

    await t.test('11: an address alone is answered in place', async () => {
      await open('scan');
      await press('#vs-clear');
      await cdp.eval(`(() => { document.querySelector('#vs-url').value = 'https://shop.brand.example/checkout'; })()`);
      await press('#vs-run');
      await cdp.until('/Veto does not fetch pages/.test(document.querySelector("#vs-report").textContent)', 'answer');
      await assertInWindow('#vs-report .vs-sum', 'answer');
      assert.match(await cdp.eval('document.querySelector("label[for=vs-url]").textContent'), /optional/);
    });

    await t.test('4: Learn keeps the focus, and can skip the site', async () => {
      await open('learn');
      assert.equal(await cdp.eval('document.querySelector("a.ln-skip").getBoundingClientRect().width < 2'), true);
      await press('a.ln-skip');
      await assertFocus('#ln-reveal', 'Reveal after skipping');
      await press('#ln-reveal');
      await assertFocus('#ln-res > p', 'result');
      await assertInWindow('#ln-res > p', 'result');
      await press('[data-act=again]');
      await assertFocus('.ln-btns [data-act=again]', 'Start again');
      await press('[data-act=next]');
      await assertFocus('.ln-btns [data-act=next]', 'Next site');
      await cdp.eval('(() => { const d = document.querySelector(".ln-deck"); d.scrollLeft = d.scrollWidth; })()');
      await sleep(300);
      await press('[data-deck="1"]');
      assert.notEqual(await active(), 'BODY');
    });

    await t.test('4: Lab, How, AI agents keep the focus', async () => {
      await open('lab');
      await cdp.until('!document.querySelector("[data-act=run]").disabled && !document.querySelector("[data-act=run][aria-disabled]")', 'first run', 90000);
      await press('[data-act=run]');
      assert.equal(await cdp.eval('document.activeElement.getAttribute("data-act")'), 'run', await active());
      await cdp.until('!document.querySelector("[data-act=run][aria-disabled]")', 'run finished', 90000);
      assert.equal(await cdp.eval('document.activeElement.getAttribute("data-act")'), 'run');
      await open('how');
      await press('#hw-bench');
      assert.equal(await cdp.eval('document.activeElement.id'), 'hw-bench', await active());
      await cdp.until('!document.querySelector("#hw-bench[aria-disabled]") && !document.querySelector("#hw-bench").disabled', 'benchmark finished', 120000);
      assert.equal(await cdp.eval('document.activeElement.id'), 'hw-bench');
      await open('agent');
      await press('.ag-runrow .btn:first-child');
      await press('.ag-runrow .btn.secondary');
      assert.equal(await cdp.eval('document.activeElement.textContent'), 'Skip to the end', await active());
    });

    await t.test('5: language and age are one setting; Scan\'s audience box stays its own', async () => {
      const setting = (k) => cdp.eval('Veto.app.settings.' + k);
      await open('playground');
      await press('[data-ctl=lang] button[data-v="fr"]');
      assert.equal(await setting('lang'), 'fr');
      await cdp.eval('document.querySelector("[data-ctl=minor]").click()');
      assert.equal(await setting('minor'), true);
      assert.equal(await cdp.eval('document.querySelector("#set-minor").checked'), true);
      await cdp.eval('Veto.app.set({ lang: "de", minor: false })');
      await cdp.until('document.querySelector("[data-ctl=lang] button[data-v=de]").getAttribute("aria-pressed") === "true" && !document.querySelector("[data-ctl=minor]").checked', 'Try it follows');
      await open('scan');
      await cdp.eval('document.querySelector("#vs-lang [data-lang=nl]").click()');
      assert.equal(await setting('lang'), 'nl');
      await cdp.eval('document.querySelector("#vs-minor").click()');
      assert.equal(await setting('minor'), false);
      await open('ai');
      await cdp.eval('document.querySelector("[data-ctl=lang] button[data-v=fr]").click()');
      assert.equal(await setting('lang'), 'fr');
      await cdp.eval('document.querySelector("[data-ctl=minor]").click()');
      assert.equal(await setting('minor'), true);
    });

    await t.test('8: a class survives a reload and ends when asked', async () => {
      await open('learn:class');
      await press('[data-cls=start]');
      assert.notEqual(await active(), 'BODY');
      const code = await cdp.eval('JSON.parse(sessionStorage.getItem("veto.class")).code');
      await press('#ln-reveal');
      await cdp.send('Page.reload');
      await cdp.until('!!document.querySelector("[data-cls=resume]")', 'Continue class');
      assert.equal(await cdp.eval('document.querySelector("[data-cls=resume]").textContent'), 'Continue class ' + code);
      await press('[data-cls=resume]');
      assert.match(await cdp.eval('document.querySelector("#ln-class").textContent'), /Start round 2/);
      assert.notEqual(await active(), 'BODY');
      await press('[data-cls=next]');
      await press('#ln-reveal');
      await cdp.until('!!document.querySelector("[data-cls=end]")', 'final');
      assert.equal(await cdp.eval('JSON.parse(sessionStorage.getItem("veto.class")).results.filter(Boolean).length'), 2);
      await press('[data-cls=end]');
      assert.equal(await cdp.eval('sessionStorage.getItem("veto.class")'), null);
      await press('[data-cls=start]');
      await go('how');
      await press('#hw-forget');
      assert.equal(await cdp.eval('sessionStorage.getItem("veto.class")'), null);
      await go('learn:class');
      assert.equal(await cdp.eval('!!document.querySelector("[data-cls=start]") && !document.querySelector("[data-cls=resume]")'), true);
    });

    await t.test('12: Back returns to the same place; a new page starts at the top', async () => {
      await open('home');
      await cdp.eval('window.scrollTo(0, 1500); 1');
      await sleep(150);
      await go('scan');
      assert.equal(await cdp.eval('scrollY'), 0);
      await cdp.eval('window.scrollTo(0, 900); 1');
      await sleep(150);
      await cdp.eval('history.back(); 1');
      await cdp.until('location.hash === "#home" && Math.abs(scrollY - 1500) < 3', 'Back to 1500', 4000);
      await cdp.eval('history.forward(); 1');
      await cdp.until('location.hash === "#scan" && Math.abs(scrollY - 900) < 3', 'Forward to 900', 4000);
      await go('home');
      assert.equal(await cdp.eval('scrollY'), 0);
    });

    await t.test('12b: on a slow connection Back still returns to the same place, before and after the page has come', async () => {
      const at = (y) => 'location.hash === "#home" && !document.querySelector("#view[aria-busy=true]") && !!document.querySelector("#view .view-home") && Math.abs(scrollY - ' + y + ') < 3';
      try {
        for (const [wait, ms] of [[true, 1500], [false, 1500]]) {
          served.slow = { file: '/app/scan.js', ms };
          await open('home');
          await cdp.eval('window.scrollTo(0, 1500); 1');
          await sleep(150);
          await cdp.eval('location.hash = "#scan"; 1', true);
          await cdp.until('/Loading/.test(document.querySelector("#view").textContent)', 'the loading line', 5000);
          if (wait) {
            await cdp.until('!!document.querySelector("#view .view-scan")', 'the page');
            assert.equal(await cdp.eval('scrollY'), 0);
          }
          await cdp.eval('history.back(); 1');
          await cdp.until(at(1500), 'Back to 1500, ' + (wait ? 'after' : 'before') + ' the page came', 4000);
        }
      } finally { served.slow = null; }
    });

    await t.test('13: pocket money takes a comma and says its limits', async () => {
      await open('home');
      const type = async (v) => {
        await cdp.eval(`(() => { const i = document.querySelector('#set-pocket'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
        return cdp.eval('[Veto.app.settings.pocketMoney, document.querySelector("#set-pocket").value, document.querySelector("#set-pocket-err").textContent]');
      };
      assert.deepEqual((await type('12,5'))[0], 12.5);
      assert.deepEqual((await type('7.25'))[0], 7.25);
      for (const bad of ['-5', '5000', 'ten']) {
        const [value, shown, why] = await type(bad);
        assert.deepEqual([value, shown], [7.25, bad]);
        assert.match(why, /up to 1000 euro/);
      }
      assert.equal((await type(''))[0], null);
    });

    await t.test('13: the AI agents page fits a phone, and its picture of a page is inert', async () => {
      for (const width of [360, 320]) {
        await open('agent', { width, height: 740 });
        await sleep(600);
        assert.ok(await cdp.eval('document.documentElement.scrollWidth') <= width, width + ': ' + await cdp.eval('document.documentElement.scrollWidth'));
      }
      await open('agent');
      assert.equal(await cdp.eval(`(() => { const s = document.querySelector('.ag-left .frame .site');
        return Array.from(s.querySelectorAll('button,input,a[href],select,[tabindex]')).filter((n) => { n.focus(); return document.activeElement === n; }).length; })()`), 0);
      assert.match(await cdp.eval('document.querySelector(".ag-left .frame .sr")?.textContent || ""'), /Picture of/);
    });

    await t.test('13: a button on a fictional page that goes nowhere says so', async () => {
      await open('playground:morning-ledger');
      await cdp.eval('document.querySelector("[data-veto-id=ml-subscribe]").click()');
      await cdp.until('/does nothing/.test(document.querySelector(".pg-note").textContent)', 'note');
      await cdp.eval('document.querySelector("[data-veto-id=ml-privacy-settings]").click()');
      await assertInWindow('[data-ml-layer="1"] h2', 'the privacy choices');
    });

    await t.test('13: Chrome\'s model is not asked about Dutch', async () => {
      const s = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__asked = []; window.LanguageModel = { create: function () {}, availability: function (o) { window.__asked.push(o.expectedOutputs[0].languages[0]); return Promise.resolve("available"); } };' });
      try {
        await open('ai');
        await cdp.eval('window.__asked.length = 0; Veto.app.set({ lang: "nl" }); 1');
        await sleep(300);
        assert.deepEqual(await cdp.eval('window.__asked'), ['en']);
      } finally { await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: s.identifier }); }
    });

    await t.test('14: a file dropped beside the box does not leave the page, only on the screenshot view', async () => {
      const dropped = () => cdp.eval(`['dragover', 'drop'].map((n) => { const e = new DragEvent(n, { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() });
        document.querySelector('.foot').dispatchEvent(e); return e.defaultPrevented; })`);
      await open('lens');
      assert.deepEqual(await dropped(), [true, true]);
      await go('home');
      assert.deepEqual(await dropped(), [false, false]);
    });

    // last: it installs a service worker under the published name
    await t.test('6: a new version comes by itself to someone who has done nothing, and asks everyone else', async () => {
      const own = base;
      base = 'http://' + PUBLISHED + ':' + port + '/';
      try {
        const controlled = 'navigator.serviceWorker.ready.then(() => !!navigator.serviceWorker.controller)';
        const release = async (version) => {
          served.release = version;
          await cdp.eval('navigator.serviceWorker.getRegistration().then((r) => r.update()).then(() => 1)');
          await cdp.until('Veto.pwa.status().updateReady', 'update ' + version, 60000);
        };
        const top = () => cdp.eval('(() => { const b = document.querySelector("#veto-update-top"); return !!b && !b.hidden; })()');
        served.release = 'aaaaaaaaaaaa';
        await open('home');
        await cdp.until(controlled, 'first install', 60000);
        await open('home', { keep: true });
        await release('bbbbbbbbbbbb');
        assert.equal(await top(), false, 'nothing to say yet');
        await cdp.eval('window.__old = 1; 1');
        await go('how');
        await cdp.until('!window.__old && location.hash === "#how" && !!window.Veto && !!Veto.app', 'switched by itself', 30000);
        await open('playground', { keep: true });
        await cdp.until('!!document.querySelector("[data-ctl=lang] button")', 'playground');
        await press('[data-ctl=frame] button[data-v="phone"]');
        const before = await cdp.eval('document.querySelector("h1").getBoundingClientRect().top');
        await release('cccccccccccc');
        assert.equal(await top(), true, 'notice at the top after something was run');
        assert.equal(await cdp.eval('document.querySelector("h1").getBoundingClientRect().top'), before, 'no layout jump');
        await cdp.eval('window.__old = 1; 1');
        await go('how');
        await sleep(1500);
        assert.equal(await cdp.eval('window.__old'), 1, 'not switched under someone who is using it');
        assert.equal(await top(), true);
      } finally { base = own; served.release = ''; }
    });

    assert.deepEqual(cdp.log, [], 'no page errors');
  } finally {
    try { cdp?.ws.close(); } catch (e) { /* gone */ }
    if (child?.pid) {
      if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      else child.kill('SIGKILL');
    }
    await sleep(500);
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* ignore */ }
  }
});
