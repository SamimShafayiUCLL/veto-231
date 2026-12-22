/* Tests for sw.js, run in a Node vm with a fake Cache Storage and a switchable network.
   Covers what a browser test cannot easily force: a real network failure for the worker's own fetches.
   Run: node --test icons/sw.test.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = readFileSync(join(ROOT, 'sw.js'), 'utf8');
const LIST = JSON.parse(SRC.match(/const PRECACHE = (\[[\s\S]*?\]);/)[1].replace(/,\s*\]/, ']'));

function fakeCaches() {
  const store = new Map();   // name -> Map(url -> Response)
  const key = (r) => (typeof r === 'string' ? r : r.url).split('#')[0];
  const strip = (u) => u.split('?')[0];
  function cache(name) {
    if (!store.has(name)) store.set(name, new Map());
    const m = store.get(name);
    return {
      async put(r, res) { m.set(key(r), res.clone ? res.clone() : res); },
      async match(r, o) {
        const k = key(r);
        if (m.has(k)) return m.get(k).clone();
        if (o && o.ignoreSearch) for (const [u, v] of m) if (strip(u) === strip(k)) return v.clone();
        return undefined;
      },
      async delete(r) { return m.delete(key(r)); },
      async keys() { return [...m.keys()].map((url) => ({ url })); }
    };
  }
  return {
    store,
    async open(n) { return cache(n); },
    async has(n) { return store.has(n); },
    async keys() { return [...store.keys()]; },
    async delete(n) { return store.delete(n); },
    async match(r, o) { for (const n of store.keys()) { const hit = await cache(n).match(r, o); if (hit) return hit; } }
  };
}

function load({ host = 'veto.example' } = {}) {
  const listeners = {};
  const net = { online: true, calls: [] };
  const caches = fakeCaches();
  const origin = 'https://' + host;
  async function fetch(req) {
    const url = typeof req === 'string' ? req : req.url;
    net.calls.push(url);
    if (!net.online) throw new TypeError('Failed to fetch');
    const path = new URL(url).pathname;
    const body = path.endsWith('/') || path.endsWith('index.html') ? '<!doctype html><title>Veto</title>' : 'file ' + path;
    const res = new Response(body, { status: 200 });
    Object.defineProperty(res, 'type', { value: 'basic' });
    return res;
  }
  const self = {
    location: { href: origin + '/sw.js', hostname: host, origin },
    addEventListener: (t, f) => { listeners[t] = f; },
    skipWaiting: async () => {},
    crypto: globalThis.crypto,
    clients: { claim: async () => {}, matchAll: async () => [] }
  };
  const ctx = vm.createContext({ self, caches, fetch, Request, Response, Headers, URL, FormData, File, Blob,
    console: { warn() {}, log() {} }, Promise, Date, JSON, encodeURIComponent });
  vm.runInContext(SRC, ctx);
  async function fire(type, init) {
    let waited = null, responded = null;
    const ev = Object.assign({ waitUntil(p) { waited = p; }, respondWith(p) { responded = p; } }, init);
    listeners[type](ev);
    if (waited) await waited;
    return responded ? await responded : undefined;
  }
  const req = (path, extra = {}) => ({ url: new URL(path, origin + '/').href, method: 'GET', mode: 'no-cors', headers: new Headers(), ...extra });
  return { fire, net, caches, req, origin };
}

test('install precaches every listed file and activates', async () => {
  const w = load();
  await w.fire('install');
  await w.fire('activate');
  const name = [...w.caches.store.keys()].find((n) => n.startsWith('veto-app-'));
  assert.ok(name, 'app cache exists');
  assert.equal(w.caches.store.get(name).size, LIST.length);
  assert.ok(LIST.includes('index.html') && LIST.includes('manifest.webmanifest'));
});

test('own files are served from the cache with no network (cache-first)', async () => {
  const w = load();
  await w.fire('install');
  w.net.calls.length = 0;
  w.net.online = false;
  const res = await w.fire('fetch', { request: w.req('core/veto-core.js') });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'file /core/veto-core.js');
  assert.equal(w.net.calls.length, 0, 'no network call for a precached file');
});

test('offline navigation gets index.html, also with a share id; an unknown page says so instead of posing as the app', async () => {
  const w = load();
  await w.fire('install');
  w.net.online = false;
  for (const p of ['./', './?share=abc']) {
    const res = await w.fire('fetch', { request: w.req(p, { mode: 'navigate' }) });
    assert.equal(res.status, 200, p);
    assert.match(await res.text(), /<title>Veto<\/title>/, p);
  }
  const other = await w.fire('fetch', { request: w.req('icons/not-cached.html', { mode: 'navigate' }) });
  assert.equal(other.status, 503);
  assert.doesNotMatch(await other.text(), /<title>Veto<\/title>/);
});

test('an uncached same-origin file is cached on first use, then works offline', async () => {
  const w = load();
  await w.fire('install');
  const first = await w.fire('fetch', { request: w.req('vendor/ocr/eng.traineddata') });
  assert.equal(first.status, 200);
  await new Promise((r) => setTimeout(r, 10));
  w.net.online = false;
  const again = await w.fire('fetch', { request: w.req('vendor/ocr/eng.traineddata') });
  assert.equal(again.status, 200);
  const miss = await w.fire('fetch', { request: w.req('vendor/ocr/fra.traineddata') });
  assert.equal(miss.status, 504);
});

test('cross-origin, vendor/llm and non-GET requests are left alone', async () => {
  const w = load();
  await w.fire('install');
  assert.equal(await w.fire('fetch', { request: { url: 'https://cdn.other.example/x.js', method: 'GET', mode: 'cors', headers: new Headers() } }), undefined);
  assert.equal(await w.fire('fetch', { request: w.req('vendor/llm/model.bin') }), undefined);
  assert.equal(await w.fire('fetch', { request: w.req('data/x.js', { method: 'PUT' }) }), undefined);
  assert.ok(![...w.caches.store.values()].some((m) => [...m.keys()].some((u) => u.includes('other.example') || u.includes('/vendor/llm/'))));
});

test('localhost is network-first so edits show up, and still falls back offline', async () => {
  const w = load({ host: 'localhost' });
  await w.fire('install');
  w.net.calls.length = 0;
  await w.fire('fetch', { request: w.req('app/app.js') });
  assert.equal(w.net.calls.length, 1);
  w.net.online = false;
  const res = await w.fire('fetch', { request: w.req('app/app.js') });
  assert.equal(res.status, 200);
});

// a real request, as the phone's share sheet sends it: the worker reads the body in pieces and gives up when it is too large
function shareRequest(w, form) { return new Request(w.origin + '/share', { method: 'POST', body: form }); }
const shareId = (res) => new URL(res.headers.get('location')).searchParams.get('share');

test('share target: title, text and address become one message, the address only once; the private key is not a page', async () => {
  const w = load();
  await w.fire('install');
  const fd = new FormData();
  fd.append('title', 'Parcel');
  fd.append('text', 'Pay 1.99 within 30 minutes https://pay.parcel.example');
  fd.append('url', 'https://pay.parcel.example');
  const res = await w.fire('fetch', { request: shareRequest(w, fd) });
  assert.equal(res.status, 303);
  const id = shareId(res);
  assert.equal(res.headers.get('location'), w.origin + '/?share=' + id + '#messages');
  const c = await w.caches.open('veto-share');
  const saved = await (await c.match(w.origin + '/__veto-share/' + id + '/text')).json();
  assert.equal(saved.text, 'Parcel\nPay 1.99 within 30 minutes https://pay.parcel.example');
  assert.equal(await c.match(w.origin + '/__veto-share/' + id + '/image'), undefined);
  const blocked = await w.fire('fetch', { request: w.req('__veto-share/' + id + '/text') });
  assert.equal(blocked.status, 404, 'the private key is not readable as a normal URL');
});

test('share target: an image goes to #lens with its name; a file that is not an image is not kept', async () => {
  const w = load();
  const fd = new FormData();
  fd.append('image', new File([new Uint8Array([1, 2, 3])], 'shot.png', { type: 'image/png' }));
  let res = await w.fire('fetch', { request: shareRequest(w, fd) });
  assert.equal(res.headers.get('location'), w.origin + '/?share=' + shareId(res) + '#lens');
  const c = await w.caches.open('veto-share');
  const img = await c.match(w.origin + '/__veto-share/' + shareId(res) + '/image');
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.equal(decodeURIComponent(img.headers.get('x-veto-name')), 'shot.png');

  const before = (await c.keys()).length;
  const bad = new FormData();
  bad.append('image', new File(['x'], 'a.txt', { type: 'text/plain' }));
  res = await w.fire('fetch', { request: shareRequest(w, bad) });
  assert.match(res.headers.get('location'), /#home$/);
  assert.ok(!(await c.keys()).slice(before).some((k) => /\/image$/.test(k.url)), 'the text file is not stored as an image');
});

test('activate removes older versions of this app only', async () => {
  const w = load();
  await w.fire('install');
  const current = [...w.caches.store.keys()].find((n) => /^veto-app-/.test(n));
  const old = current.replace(/[0-9a-f]{12}$/, '0'.repeat(12));
  assert.notEqual(old, current);
  (await w.caches.open(old)).put(w.origin + '/x', new Response('x'));
  (await w.caches.open('someone-else')).put(w.origin + '/y', new Response('y'));
  await w.fire('activate');
  const names = [...w.caches.store.keys()];
  assert.ok(!names.includes(old));
  assert.ok(names.includes('someone-else') && names.includes(current));
});
