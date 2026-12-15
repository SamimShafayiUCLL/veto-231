// The service worker must refuse to install when an essential file fails. Run: node --test test/sw.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const ctx = {};
const m = /\/\* PRECACHE:BEGIN[\s\S]*?\/\* PRECACHE:END \*\//.exec(sw);
const re = /const ESSENTIAL_SET = [^\n]+\nconst isEssential[^\n]+/.exec(sw);
test('sw.js has an essential list written by gen-precache, next to PRECACHE', () => {
  assert.ok(m && re, 'markers and isEssential present');
  assert.doesNotMatch(sw, /ESSENTIAL_RE/, 'no hand-written regex');
  vm.runInNewContext(m[0].replace(/const /g, 'var ') + '\n' + re[0].replace(/const /g, 'var '), ctx);
  assert.ok(ctx.PRECACHE.length > 10);
  assert.ok(Array.isArray(ctx.ESSENTIAL) && ctx.ESSENTIAL.length > 10);
});
test('every script and stylesheet index.html loads, and index.html itself, is essential and precached', () => {
  const srcs = [...html.matchAll(/<script\b[^>]*?\bsrc="([^"]+)"/g)].map((x) => x[1]);
  for (const t of html.matchAll(/<link\b[^>]*>/g)) if (/rel="stylesheet"/.test(t[0])) srcs.push(/href="([^"]+)"/.exec(t[0])[1]);
  const need = srcs.filter((s) => !/^([a-z]+:|\/\/)/i.test(s));
  need.push('index.html');
  assert.ok(need.filter((s) => s.startsWith('core/')).length >= 10);
  assert.ok(need.some((s) => s.startsWith('scenes/')) && need.some((s) => s.startsWith('data/')), 'scenes/ and data/ are loaded too');
  for (const f of need) { assert.ok(ctx.PRECACHE.includes(f), f + ' precached'); assert.ok(ctx.isEssential(f), f + ' essential'); }
  assert.deepEqual([...ctx.ESSENTIAL].sort(), [...new Set(need)].sort(), 'nothing else is essential');
});
test('every essential file is in PRECACHE; files index.html does not load stay optional', () => {
  for (const f of ctx.ESSENTIAL) assert.ok(ctx.PRECACHE.includes(f), f + ' precached');
  assert.ok(!ctx.isEssential('samples/a.png') && !ctx.isEssential('assets/fonts/x.woff2'));
  if (!/app\/ai-page\.js/.test(html) && ctx.PRECACHE.includes('app/ai-page.js')) assert.ok(!ctx.isEssential('app/ai-page.js'));
});

// ---- a small fake browser around sw.js: Cache Storage, fetch, clients and events ----
function makeSW(scope, { network = {}, clients = [], host = 'u.example' } = {}) {
  const stores = new Map();   // cache name -> Map(url -> Response)
  const mkCache = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    const key = (r) => (typeof r === 'string' ? r : r.url);
    return {
      match: async (r) => { const h = m.get(key(r)); return h ? h.clone() : undefined; },
      put: async (r, res) => { m.set(key(r), res); },
      delete: async (r) => m.delete(key(r)),
      keys: async () => [...m.keys()].map((u) => ({ url: u }))
    };
  };
  const caches = {
    keys: async () => [...stores.keys()], has: async (n) => stores.has(n), open: async (n) => mkCache(n),
    delete: async (n) => stores.delete(n)
  };
  const handlers = {};
  const fetched = [];
  const skips = { count: 0 };   // how many times the worker asked to skip waiting
  const self = {
    location: new URL(scope + 'sw.js', 'https://' + host + '/'), addEventListener: (t, f) => { handlers[t] = f; },
    clients: { claim: async () => {}, matchAll: async () => clients }, skipWaiting: async () => { skips.count++; }, crypto: globalThis.crypto
  };
  const fetchFn = async (req) => {
    const url = typeof req === 'string' ? req : req.url;
    fetched.push(url);
    const spec = network[new URL(url).pathname];
    if (!spec) return new Response('nope', { status: 404 });
    if (spec === 'offline') throw new TypeError('offline');
    const res = new Response(spec.body || 'ok', { status: 200, headers: spec.headers || {} });
    Object.defineProperty(res, 'type', { value: 'basic' });
    return res;
  };
  const ctx = { self, caches, fetch: fetchFn, URL, Request, Response, Headers, Blob, FormData, console: { warn() {}, log() {} }, Promise, Date, Map, Set, Math, Uint8Array, crypto: globalThis.crypto };
  vm.runInNewContext(sw, ctx);
  const send = async (req) => {
    const waits = []; let responded;
    handlers.fetch({ request: req, respondWith: (p) => { responded = p; }, waitUntil: (p) => waits.push(p) });
    const res = responded ? await responded : undefined;
    await Promise.all(waits);
    return res;
  };
  return { handlers, stores, caches, send, fetched, self, skips };
}
const req = (url, init = {}, mode) => { const r = new Request(url, init); if (mode) Object.defineProperty(r, 'mode', { value: mode }); return r; };
const ver = /const VERSION = '([0-9a-f]+)'/.exec(sw)[1];
const hashOf = (scope) => { const t = makeSW(scope); return [...t.stores.keys()]; };

test('cache names come from a hash of the full scope: "/a-b/" and "/a/b/" never collide', async () => {
  const names = async (scope) => { const t = makeSW(scope, { network: { [scope + 'index.html']: { body: 'x' } } }); let p; t.handlers.install({ waitUntil: (x) => { p = x; } }); try { await p; } catch (e) { /* essential files missing is fine here */ } return [...t.stores.keys()]; };
  const a = await names('/a-b/'), b = await names('/a/b/');
  assert.ok(a.length && b.length && a[0] !== b[0], a + ' vs ' + b);
  assert.match(a[0], /^veto-app-[0-9a-f]{16}-[0-9a-f]{12}$/);
});

test('activate deletes only this scope\'s own old caches, never other scopes, unknown names or the share cache; and not while pages are open', async () => {
  // learn this scope's hash from a real install-less open: the cache name is derived the same way in the worker
  const t0 = makeSW('/veto-231/');
  let p0; t0.handlers.install({ waitUntil: (x) => { p0 = x; } }); try { await p0; } catch (e) {}
  const cur = [...t0.stores.keys()].find((n) => n.startsWith('veto-app-'));
  const id = /^veto-app-([0-9a-f]{16})-/.exec(cur)[1];
  const other = makeSW('/other/'); let po; other.handlers.install({ waitUntil: (x) => { po = x; } }); try { await po; } catch (e) {}
  const otherName = [...other.stores.keys()].find((n) => n.startsWith('veto-app-'));
  const seed = (t) => { for (const n of ['veto-app-' + id + '-' + 'a'.repeat(12), 'veto-runtime-' + id + '-' + 'b'.repeat(12), 'veto-share', otherName, 'veto-app-veto-231-' + 'c'.repeat(12), 'veto-other-thing', 'unrelated']) t.stores.set(n, new Map()); };
  const t1 = makeSW('/veto-231/'); seed(t1);
  let p; t1.handlers.activate({ waitUntil: (x) => { p = x; } }); await p;
  const left = [...t1.stores.keys()];
  assert.ok(!left.includes('veto-app-' + id + '-' + 'a'.repeat(12)) && !left.includes('veto-runtime-' + id + '-' + 'b'.repeat(12)), 'own old versions go');
  for (const n of ['veto-share', otherName, 'veto-app-veto-231-' + 'c'.repeat(12), 'veto-other-thing', 'unrelated']) assert.ok(left.includes(n), n + ' stays');
  const t2 = makeSW('/veto-231/', { clients: [{ id: 1 }] }); seed(t2);
  t2.handlers.activate({ waitUntil: (x) => { p = x; } }); await p;
  assert.ok(t2.stores.has('veto-app-' + id + '-' + 'a'.repeat(12)), 'old files stay while another page still runs on them');
});

// ---- install behaviour: run the real handler against a network where chosen files fail ----
const everyFile = (scope, except = {}) => Object.fromEntries(ctx.PRECACHE.map((f) => ['/' + scope.replace(/^\/|\/$/g, '') + '/' + f, except[f] || { body: 'ok' }]).map(([k, v]) => [k.replace('//', '/'), v]));
const runInstall = async (t) => {
  let p; t.handlers.install({ waitUntil: (x) => { p = x; } });
  try { await p; return { ok: true }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
};
const optionalFile = () => ctx.PRECACHE.find((f) => !ctx.isEssential(f));

test('install: every file arrives, so the install succeeds and caches the shell (control)', async () => {
  const t = makeSW('/app/', { network: everyFile('/app/') });
  const r = await runInstall(t);
  assert.equal(r.ok, true, r.error);
  const appCache = [...t.stores.entries()].find(([n]) => n.startsWith('veto-app-'))[1];
  assert.ok(appCache.has('https://u.example/app/index.html'), 'index.html is cached');
});

test('install: a failed ESSENTIAL file (404, offline or a bad status) rejects the install, whichever file it is', async () => {
  const essentials = [...ctx.ESSENTIAL];
  assert.ok(essentials.length > 10);
  for (const f of [essentials[0], essentials[Math.floor(essentials.length / 2)], essentials[essentials.length - 1], 'index.html']) {
    for (const how of ['missing', 'offline']) {
      const net = everyFile('/app/');
      if (how === 'missing') delete net['/app/' + f]; else net['/app/' + f] = 'offline';
      const t = makeSW('/app/', { network: net });
      const r = await runInstall(t);
      assert.equal(r.ok, false, f + ' ' + how + ' must fail the install');
      assert.match(r.error, /essential file missing/);
      assert.ok(r.error.includes(f), 'the error names ' + f);
    }
  }
  // several at once: all are named
  const net = everyFile('/app/'); delete net['/app/' + ctx.ESSENTIAL[1]]; delete net['/app/' + ctx.ESSENTIAL[2]];
  const r = await runInstall(makeSW('/app/', { network: net }));
  assert.equal(r.ok, false); assert.ok(r.error.includes(ctx.ESSENTIAL[1]) && r.error.includes(ctx.ESSENTIAL[2]));
});

test('install: a failed OPTIONAL file does not reject the install and the rest is still cached', async () => {
  const opt = optionalFile();
  assert.ok(opt, 'there is at least one optional precached file');
  for (const how of ['missing', 'offline']) {
    const net = everyFile('/app/');
    if (how === 'missing') delete net['/app/' + opt]; else net['/app/' + opt] = 'offline';
    const t = makeSW('/app/', { network: net });
    const r = await runInstall(t);
    assert.equal(r.ok, true, opt + ' ' + how + ': ' + r.error);
    const appCache = [...t.stores.entries()].find(([n]) => n.startsWith('veto-app-'))[1];
    assert.ok(!appCache.has('https://u.example/app/' + opt), 'the failed file is not cached');
    assert.ok(appCache.has('https://u.example/app/index.html') && appCache.has('https://u.example/app/' + ctx.ESSENTIAL[1]), 'the others are');
  }
});

test('install: skipWaiting is called by the update message only, never by install or other messages (not on a normal host)', async () => {
  const t = makeSW('/app/', { network: everyFile('/app/') });
  assert.equal((await runInstall(t)).ok, true);
  assert.equal(t.skips.count, 0, 'install does not skip waiting: an update waits for the person');
  // activation and unrelated messages do not do it either
  let p; t.handlers.activate({ waitUntil: (x) => { p = x; } }); await p;
  const msg = async (data, ports) => { const w = []; t.handlers.message({ data, ports, waitUntil: (x) => w.push(x) }); await Promise.all(w); };
  await msg(undefined); await msg('veto:skip-waiting'); await msg({ type: 'veto:other' }); await msg({ type: 'veto:version' });
  assert.equal(t.skips.count, 0, 'other messages do not skip waiting');
  await msg({ type: 'veto:skip-waiting' });
  assert.equal(t.skips.count, 1, 'the update message does');
  // a failed install never reaches skipWaiting either
  const net = everyFile('/app/'); delete net['/app/index.html'];
  const bad = makeSW('/app/', { network: net });
  assert.equal((await runInstall(bad)).ok, false); assert.equal(bad.skips.count, 0);
});

test('install: on a localhost dev host, edits show straight away (install skips waiting there)', async () => {
  const t = makeSW('/app/', { host: 'localhost', network: everyFile('/app/') });
  assert.equal((await runInstall(t)).ok, true);
  assert.equal(t.skips.count, 1);
});

test('only public app assets are cached on first use, and never no-store or private responses', async () => {
  const scope = '/app/';
  const t = makeSW(scope, { network: {
    '/app/data/audit-agg.js': { body: 'ok', headers: { 'cache-control': 'no-store' } },
    '/app/app/home.js': { body: 'ok', headers: { 'cache-control': 'public, max-age=60' } },
    '/app/app/scan.js': { body: 'ok', headers: { 'cache-control': 'private' } },
    '/app/account/me.json': { body: '{"secret":1}' },
    '/app/vendor/ocr/lang/eng.traineddata': { body: 'ok' },
    '/app/vendor/llm/model.bin': { body: 'big' },
    '/other/x.js': { body: 'ok' }
  } });
  const cached = () => [...t.stores.entries()].flatMap(([n, m]) => [...m.keys()]);
  await t.send(req('https://u.example/app/account/me.json'));
  assert.deepEqual(cached(), [], 'an arbitrary same-origin file is passed through, not stored');
  await t.send(req('https://u.example/app/data/audit-agg.js'));
  await t.send(req('https://u.example/app/app/scan.js'));
  assert.deepEqual(cached(), [], 'no-store and private are respected');
  await t.send(req('https://u.example/app/app/home.js'));
  assert.deepEqual(cached(), ['https://u.example/app/app/home.js']);
  await t.send(req('https://u.example/app/vendor/ocr/lang/eng.traineddata'));
  assert.ok(cached().includes('https://u.example/app/vendor/ocr/lang/eng.traineddata'), 'OCR language files are public app assets');
  const before = cached().length;
  assert.equal(await t.send(req('https://u.example/app/vendor/llm/model.bin')), undefined, 'weights are not touched');
  assert.equal(await t.send(req('https://u.example/other/x.js')), undefined, 'out-of-scope same-origin requests are not answered');
  assert.equal(cached().length, before);
});

test('navigation: the query is ignored for the app shell only', async () => {
  const scope = '/app/';
  const t = makeSW(scope, { network: { '/app/index.html': { body: 'shell' }, '/app/demo/game.html': { body: 'game' } } });
  let p; t.handlers.install({ waitUntil: (x) => { p = x; } }); try { await p; } catch (e) {}
  const app = [...t.stores.keys()].find((n) => n.startsWith('veto-app-'));
  (await t.caches.open(app)); t.stores.get(app).set('https://u.example/app/index.html', new Response('shell-cached'));
  t.stores.get(app).set('https://u.example/app/demo/game.html', new Response('game-cached'));
  const nav = (u) => t.send(req(u, {}, 'navigate'));
  assert.equal(await (await nav('https://u.example/app/index.html?share=abc')).text(), 'shell-cached');
  assert.equal(await (await nav('https://u.example/app/demo/game.html')).text(), 'game-cached');
  const other = await nav('https://u.example/app/demo/game.html?level=2');
  assert.notEqual(await other.text(), 'game-cached', 'a non-shell page with another query is a different resource');
});

test('shares: every share has its own id, nothing is mixed, old shares expire, and big bodies are refused early', async () => {
  const t = makeSW('/app/');
  const post = async (fields, headers = {}) => {
    const fd = new FormData(); for (const [k, v] of fields) fd.append(k, v);
    const r = new Request('https://u.example/app/share', { method: 'POST', body: fd, headers });
    return t.send(r);
  };
  const r1 = await post([['text', 'first message']]);
  const r2 = await post([['text', 'second message'], ['image', new Blob(['png'], { type: 'image/png' })]]);
  const id = (r) => new URL(r.headers.get('location')).searchParams.get('share');
  assert.equal(r1.status, 303); assert.ok(id(r1) && id(r2) && id(r1) !== id(r2), 'unique ids');
  assert.match(r1.headers.get('location'), /#messages$/); assert.match(r2.headers.get('location'), /#lens$/);
  const share = t.stores.get('veto-share');
  const keys = [...share.keys()];
  assert.ok(keys.includes('https://u.example/app/__veto-share/' + id(r1) + '/text'));
  assert.equal(keys.filter((k) => k.includes(id(r1))).length, 1, 'the first share has no image');
  assert.equal(JSON.parse(await share.get('https://u.example/app/__veto-share/' + id(r1) + '/text').clone().text()).text, 'first message');
  // an old share is deleted by the next purge
  const old = new Response('{}', { headers: { 'x-veto-at': String(Date.now() - 3600 * 1000) } });
  share.set('https://u.example/app/__veto-share/old-old-old-old-old/text', old);
  await t.send(req('https://u.example/app/index.html', {}, 'navigate'));
  assert.ok(![...share.keys()].some((k) => k.includes('old-old')), 'an abandoned share is deleted');
  // too big a request is refused before it is read, and nothing is stored
  const n = share.size;
  const big = await post([['text', 'x']], { 'content-length': String(500 * 1024 * 1024) });
  assert.match(big.headers.get('location'), /#home$/);
  assert.equal(share.size, n);
  // a text longer than the limit says so
  const long = await post([['text', 'y'.repeat(25000)]]);
  const rec = JSON.parse(await share.get('https://u.example/app/__veto-share/' + id(long) + '/text').clone().text());
  assert.equal(rec.text.length, 20000); assert.equal(rec.truncated, true); assert.equal(rec.length, 25000);
});
