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
test('install throws when an essential file fails', () => {
  assert.match(sw, /essential file missing/);
  assert.match(sw, /if \(fatal\.length\) throw/);
});
test('activate deletes only this app\'s own old caches (scope-namespaced), never other apps or the share cache', async () => {
  const run = async (scope, names) => {
    const deleted = [];
    let handler;
    const c = {
      self: { location: new URL(scope + 'sw.js', 'https://u.example/'), registration: { scope: 'https://u.example' + scope }, addEventListener: (t, f) => { if (t === 'activate') handler = f; }, clients: { claim: async () => {} }, skipWaiting: async () => {} },
      caches: { keys: async () => names, delete: async (n) => { deleted.push(n); return true; } },
      URL, Request, Response, console
    };
    vm.runInNewContext(sw, c);
    let p; handler({ waitUntil: (x) => { p = x; } }); await p;
    return { deleted, ver: /const VERSION = '([0-9a-f]+)'/.exec(sw)[1] };
  };
  const ver = /const VERSION = '([0-9a-f]+)'/.exec(sw)[1];
  const names = ['veto-app-veto-231-' + 'a'.repeat(12), 'veto-app-veto-231-' + ver, 'veto-runtime-veto-231-' + 'b'.repeat(12), 'veto-share', 'veto-app-other-' + 'c'.repeat(12), 'veto-app-veto-231-x-' + 'd'.repeat(12), 'veto-other-thing', 'unrelated'];
  const { deleted } = await run('/veto-231/', names);
  assert.deepEqual(deleted.sort(), ['veto-app-veto-231-' + 'a'.repeat(12), 'veto-runtime-veto-231-' + 'b'.repeat(12)].sort());
});
