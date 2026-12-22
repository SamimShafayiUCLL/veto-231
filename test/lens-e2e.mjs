// End-to-end test for the "Screenshot check" (#lens), in a real headless Chrome/Edge. Slow (OCR in a Web Worker).
//
//   node test/lens-e2e.mjs
//
// Serves showcase/ from a tiny static server on 127.0.0.1 (random port), launches headless Chrome/Edge with a temporary
// profile, drives it over the DevTools Protocol (Node's built-in WebSocket, Node 22+), clicks each of the 9 samples one
// after another and compares the findings (as a set) and a few numbers with what was measured by hand.
//
// Exit code 0 = all good (or skipped: no browser), 1 = at least one check failed. One line per check.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOTAL_MS = 5 * 60 * 1000;
const SAMPLE_MS = 120 * 1000;
const T0 = Date.now();

const EXPECT = {
  'shardfall': { codes: ['odd_bundles', 'countdown', 'fake_urgency', 'social_pressure', 'virtual_currency'], spend: 19.96 },
  'game-store': { codes: ['odd_bundles', 'countdown', 'false_scarcity', 'confirmshaming', 'social_pressure', 'virtual_currency'], spend: 11.98, units: 800, bundles: [120, 650, 1400, 3000] },
  'wayline': { codes: ['preticked_addon', 'false_scarcity', 'hidden_fee'] },
  'nightreel': { codes: ['cancel_friction'], truthGaps: 4 },
  // one gap of two: the reader takes the big condensed "4,99 €" for "199", so the yearly charge has no monthly price to compare with
  'hampelmann': { codes: ['false_scarcity', 'data_grab'], truthGaps: 1 },
  'mira': { codes: ['streak_pressure', 'autoplay', 'no_opt_out_loop'] },
  'parcel': { codes: ['cancel_friction', 'impersonation', 'payment_pressure', 'countdown'], truthGaps: 1 },
  'morning-ledger': { codes: ['buried_reject'] },
  'control-bakery': { codes: [], truthGaps: 0 }
};

let failed = 0, passed = 0;
const ok = (cond, label, detail) => {
  if (cond) { passed++; console.log('  ok    ' + label); }
  else { failed++; console.log('  FAIL  ' + label + (detail ? '\n          ' + detail : '')); }
};

function findBrowser() {
  const cands = [process.env.VETO_CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  return cands.find((p) => p && fs.existsSync(p)) || null;
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.txt': 'text/plain; charset=utf-8', '.gz': 'application/gzip' };

function startServer() {
  const server = http.createServer((req, res) => {
    let p;
    try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); return res.end(); }
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(ROOT, p);
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(buf);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, ms, what) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timeout waiting for ' + what);
    await sleep(150);
  }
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
  close() { try { this.ws.close(); } catch (e) { /* ignore */ } }
}

// Runs in the page: click one sample and wait for Veto.lensKit.last.
const runSample = (name, ms) => `(async () => {
  const V = window.Veto, name = ${JSON.stringify(name)}, end = Date.now() + ${ms};
  const b = document.querySelector('[data-sample="' + name + '"]');
  if (!b) return { error: 'no button for ' + name };
  V.lensKit.last = null;
  const t0 = performance.now();
  b.click();
  while (!V.lensKit.last) { if (Date.now() > end) return { error: 'timeout' }; await new Promise((r) => setTimeout(r, 100)); }
  const L = V.lensKit.last, r = L.report || {}, s = L.snapshot || {};
  const tc = r.trueCost || null;
  const gm = r.gameMoney || null;
  return {
    wall: Math.round(performance.now() - t0),
    times: L.times || null,
    codes: (r.findings || []).map((f) => f.code),
    spend: tc && tc.spend ? tc.spend.amount : null,
    units: tc && tc.item ? tc.item.units : null,
    bundles: gm && gm.bundles ? gm.bundles.map((x) => x.units) : null,
    truthGaps: (r.truthGaps || []).length
  };
})()`;

const killTree = (pid) => {
  if (!pid) return;
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(pid, 'SIGKILL');
  } catch (e) { /* already gone */ }
};

const setEq = (a, b) => a.length === b.length && new Set(a).size === a.length && b.every((x) => a.includes(x));

async function main() {
  const browser = findBrowser();
  if (!browser) { console.log('skipped: no browser'); return 0; }

  const server = await startServer();
  const port = server.address().port;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-lens-e2e-'));
  let child = null, cdp = null;
  const cleanup = async () => {
    if (cdp) cdp.close();
    if (child) killTree(child.pid);
    await sleep(500);
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { /* ignore */ }
  };
  const guard = setTimeout(async () => { console.log('  FAIL  total timeout (5 min)'); await cleanup(); process.exit(1); }, TOTAL_MS);

  try {
    child = spawn(browser, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check',
      '--disable-gpu', '--disable-extensions', '--remote-allow-origins=*', 'about:blank'], { stdio: 'ignore' });
    child.on('error', () => {});
    const dbgPort = await waitFor(() => {
      try { return Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]) || null; } catch (e) { return null; }
    }, 30000, 'DevToolsActivePort');
    const target = await waitFor(async () => {
      try {
        const list = await (await fetch('http://127.0.0.1:' + dbgPort + '/json/list')).json();
        return list.find((t) => t.type === 'page') || null;
      } catch (e) { return null; }
    }, 15000, 'page target');
    cdp = new Cdp(target.webSocketDebuggerUrl);
    await cdp.ready;
    await cdp.send('Page.enable');
    await cdp.send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/#lens' });
    await waitFor(() => cdp.evaluate('!!(window.Veto && window.Veto.lensKit && document.querySelector("[data-sample]"))').catch(() => false), 30000, 'lens view');
    ok(true, 'lens view loaded');

    const names = await cdp.evaluate('Array.from(document.querySelectorAll("[data-sample]")).map((b) => b.getAttribute("data-sample"))');
    ok(setEq(names, Object.keys(EXPECT)), 'the 8 sample buttons', 'got ' + names.join(', '));

    for (const [name, exp] of Object.entries(EXPECT)) {
      const left = TOTAL_MS - (Date.now() - T0);
      const r = await cdp.evaluate(runSample(name, Math.min(SAMPLE_MS, Math.max(5000, left - 5000))));
      if (r.error) { ok(false, name + ': ran', r.error); continue; }
      const ocr = r.times && (r.times.ocr != null ? r.times.ocr : r.times.read);
      console.log('        ' + name + ': ' + (r.wall / 1000).toFixed(1) + ' s total, times ' + JSON.stringify(r.times) + (ocr != null ? ' (ocr ' + ocr + ')' : ''));
      ok(setEq(r.codes, exp.codes), name + ': findings', 'expected [' + exp.codes.join(', ') + '] actual [' + r.codes.join(', ') + ']');
      if (exp.spend != null) ok(r.spend != null && Math.abs(r.spend - exp.spend) < 0.005, name + ': trueCost.spend.amount ' + exp.spend, 'actual ' + r.spend);
      if (exp.units != null) ok(r.units === exp.units, name + ': trueCost.item.units ' + exp.units, 'actual ' + r.units);
      if (exp.bundles) ok(Array.isArray(r.bundles) && JSON.stringify(r.bundles) === JSON.stringify(exp.bundles), name + ': gameMoney.bundles units [' + exp.bundles.join(', ') + ']', 'actual ' + JSON.stringify(r.bundles));
      if (exp.truthGaps != null) ok(r.truthGaps === exp.truthGaps, name + ': ' + exp.truthGaps + ' truthGaps', 'actual ' + r.truthGaps);
    }
  } catch (e) {
    ok(false, 'e2e run', e && e.message || String(e));
  } finally {
    clearTimeout(guard);
    await cleanup();
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed in ' + ((Date.now() - T0) / 1000).toFixed(1) + ' s');
  return failed ? 1 : 0;
}

main().then((c) => process.exit(c), (e) => { console.error(e); process.exit(1); });
