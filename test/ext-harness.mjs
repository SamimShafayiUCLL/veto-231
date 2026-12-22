// Shared by ext-speed and ext-behaviour: one headless Chrome or Edge driven over its debugging port, pages served from 127.0.0.1,
// and the extension's content scripts (the manifest's own list and order) run in an isolated world of a page or a frame, with a
// stand-in for the two browser APIs they use. No build is needed: vendor/ files are read from core/, where they are copied from.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { requireBrowser } from './browser-required.mjs';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findBrowser() {
  const cands = [process.env.VETO_CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  return cands.find((p) => p && fs.existsSync(p)) || null;
}
const BROWSER = requireBrowser(typeof WebSocket === 'function' ? findBrowser() : null);
export const SKIP = BROWSER ? false : 'no Chrome or Edge found (set VETO_CHROME), or a Node without WebSocket';

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'extension/manifest.json'), 'utf8'));
// VETO_SPEED_SENSOR=<file> swaps the sensor, to show that a time limit really fails on an older one
function sourceOf(name) {
  if (name === 'vendor/veto-sensor.js' && process.env.VETO_SPEED_SENSOR) return fs.readFileSync(process.env.VETO_SPEED_SENSOR, 'utf8');
  const file = name.startsWith('vendor/') ? path.join(ROOT, 'core', name.slice(7)) : path.join(ROOT, 'extension', name);
  return fs.readFileSync(file, 'utf8');
}
const SCRIPTS = manifest.content_scripts[0].js.map((n) => ({ name: n, source: sourceOf(n) + '\n//# sourceURL=veto-ext/' + n }));

const stub = (stored, flags) => `(function () {
  var listeners = [], changed = [], store = ${JSON.stringify(stored || {})};
  var copy = function (v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); };
  function tell(changes) { changed.forEach(function (f) { f(changes, 'local'); }); }
  globalThis.chrome = {
    runtime: { id: 'veto-harness', getManifest: function () { return { version: 'harness' }; }, onMessage: { addListener: function (f) { listeners.push(f); } } },
    storage: { local: {
      get: function (k) { var o = {}; if (k == null) o = copy(store); else if (store[k] !== undefined) o[k] = copy(store[k]); return Promise.resolve(o); },
      set: function (o) { var c = {}; Object.keys(o).forEach(function (k) { c[k] = { oldValue: store[k], newValue: copy(o[k]) }; store[k] = copy(o[k]); }); setTimeout(function () { tell(c); }, 0); return Promise.resolve(); },
      remove: function (k) { var c = {}; c[k] = { oldValue: store[k] }; delete store[k]; setTimeout(function () { tell(c); }, 0); return Promise.resolve(); }
    }, onChanged: { addListener: function (f) { changed.push(f); } } }
  };
  globalThis.__vetoStore = store;
  globalThis.__vetoSend = function (m) { return new Promise(function (done) { var later = false; listeners.forEach(function (f) { if (f(m, { id: 'veto-harness' }, done) === true) later = true; }); if (!later) setTimeout(done, 0); }); };
  globalThis.__vetoTest = ${JSON.stringify(flags || {})};
})();`;

// Veto's own website, for the tests of what the extension does there: /site/... is the showcase folder
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png' };
function own(req, res) {
  const at = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(ROOT, at.replace(/^\/site\//, ''));
  if (!at.startsWith('/site/') || !file.startsWith(path.resolve(ROOT) + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(fs.readFileSync(file));
}

export async function launch() {
  const routes = new Map();
  const server = http.createServer((req, res) => {
    const r = routes.get(new URL(req.url, 'http://x').pathname);
    if (r === undefined) return own(req, res);
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(r);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-cdp-'));
  const proc = spawn(BROWSER, ['--headless=new', '--disable-gpu', '--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run',
    '--no-default-browser-check', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--window-size=1280,900'],
    { stdio: ['ignore', 'ignore', 'pipe'] });
  const address = await new Promise((resolve, reject) => {
    let err = '';
    const timer = setTimeout(() => reject(new Error('the browser gave no debugging address: ' + err.slice(-400))), 60000);
    proc.stderr.on('data', (d) => { err += d; const m = /ws:\/\/\S+/.exec(err); if (m) { clearTimeout(timer); resolve(m[0]); } });
    proc.on('exit', () => { clearTimeout(timer); reject(new Error('the browser ended: ' + err.slice(-400))); });
  });
  const ws = new WebSocket(address);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const waiting = new Map(), handlers = new Set();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (!d.id) { for (const h of handlers) h(d); return; }
    const w = waiting.get(d.id);
    waiting.delete(d.id);
    if (w) { if (d.error) w.reject(new Error(d.error.message)); else w.resolve(d.result); }
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    waiting.set(++id, { resolve, reject });
    const mine = id;   // a browser that stays silent fails the test instead of holding it for ever
    setTimeout(() => { if (waiting.delete(mine)) reject(new Error('the browser gave no answer to ' + method + ' within 2 minutes')); }, 120000).unref();
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  let n = 0;

  async function open(html, { width = 1280, height = 800, mobile = false, frames = {}, site = '' } = {}) {
    const at = site ? '/site/' + site : '/p' + (++n);
    if (!site) routes.set(at, html);
    for (const [p, body] of Object.entries(frames)) routes.set(p, body);
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const cdp = (m, p) => send(m, p, sessionId);
    await cdp('Page.enable');
    await cdp('Runtime.enable');
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    const loaded = new Promise((resolve) => {
      const h = (d) => { if (d.sessionId === sessionId && d.method === 'Page.loadEventFired') { handlers.delete(h); resolve(); } };
      handlers.add(h);
      setTimeout(resolve, 20000);
    });
    await cdp('Page.navigate', { url: origin + at });
    await loaded;

    const evaluate = async (expression, contextId) => {
      const r = await cdp('Runtime.evaluate', { expression, contextId, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
      return r.result.value;
    };
    const page = {
      cdp,
      eval: (expression) => evaluate(expression),
      async frameIds() {
        const { frameTree } = await cdp('Page.getFrameTree');
        return [frameTree.frame.id, ...(frameTree.childFrames || []).map((f) => f.frame.id)];
      },
      // Veto's content scripts in one frame (default: the page itself): returns an eval() bound to their isolated world
      async inject(frameId, stored, flags) {
        const world = await cdp('Page.createIsolatedWorld', { frameId: frameId || (await page.frameIds())[0], worldName: 'veto-test' });
        const run = (expression) => evaluate(expression, world.executionContextId);
        await run(stub(stored, flags));
        for (const s of SCRIPTS) await run(s.source);
        return run;
      },
      // the first pass runs when the page is idle
      async looked(run) {
        for (let k = 0; k < 400; k++) {
          if (await run('!!(globalThis.__vetoTest.content && (__vetoTest.content.state.runs || __vetoTest.content.state.error))')) {
            const error = await run('__vetoTest.content.state.error');
            assert.equal(error, null, 'Veto failed on the page');
            return;
          }
          await sleep(50);
        }
        throw new Error('Veto never looked at the page');
      },
      // an element of Veto's own UI (its shadow roots are closed): the first one whose attributes hold `has`, with its box when drawn
      async own(has) {
        const { root } = await cdp('DOM.getDocument', { depth: -1, pierce: true });
        const find = (node) => {
          const a = node.attributes || [];
          for (let i = 0; i < a.length; i += 2) if ((a[i] + '=' + a[i + 1]) === has) return node;
          for (const k of [...(node.children || []), ...(node.shadowRoots || [])]) { const f = find(k); if (f) return f; }
          return null;
        };
        const node = find(root);
        if (!node) return null;
        try {
          const { model } = await cdp('DOM.getBoxModel', { nodeId: node.nodeId });
          const q = model.border;
          return { drawn: true, left: q[0], top: q[1], right: q[4], bottom: q[5], width: q[4] - q[0], height: q[5] - q[1] };
        } catch { return { drawn: false }; }
      },
      async click(x, y) {
        for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      },
      async clickOwn(has) {
        const b = await page.own(has);
        assert.ok(b && b.drawn, 'on screen: ' + has);
        await page.click((b.left + b.right) / 2, (b.top + b.bottom) / 2);
      },
      async key(key) {
        const code = key === ' ' ? 'Space' : key === 'Enter' ? 'Enter' : 'Key' + key.toUpperCase();
        const vk = key === 'Enter' ? 13 : key.toUpperCase().charCodeAt(0);
        await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, text: key === 'Enter' ? '\r' : key });
        await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk });
      },
      close: () => send('Target.closeTarget', { targetId })
    };
    return page;
  }

  return {
    open,
    async close() {
      const gone = new Promise((r) => proc.once('exit', r));
      try { await send('Browser.close'); } catch { /* already gone */ }
      await Promise.race([gone, sleep(5000)]);
      if (proc.exitCode === null) proc.kill();
      server.close();
      try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the browser may hold it a moment */ }
    }
  };
}
