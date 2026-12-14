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
const re = /const ESSENTIAL_RE = [^\n]+\nconst isEssential[^\n]+/.exec(sw);
test('sw.js has an essential list derived from PRECACHE', () => {
  assert.ok(m && re, 'markers and ESSENTIAL_RE present');
  assert.match(sw, /const ESSENTIAL = PRECACHE\.filter\(isEssential\)/);
  vm.runInNewContext(m[0].replace(/const /g, 'var ') + '\n' + re[0].replace(/const /g, 'var '), ctx);
  assert.ok(ctx.PRECACHE.length > 10);
});
test('every core/*.js, the CSS, app.js and index.html from index.html are essential and precached', () => {
  const srcs = [...html.matchAll(/<(?:script|link)[^>]*\b(?:src|href)="([^":]+)"/g)].map((x) => x[1]);
  const need = srcs.filter((s) => /^core\/.+\.js$/.test(s) || /\.css$/.test(s) || s === 'app/app.js');
  need.push('index.html');
  assert.ok(need.filter((s) => s.startsWith('core/')).length >= 10);
  for (const f of need) { assert.ok(ctx.PRECACHE.includes(f), f + ' precached'); assert.ok(ctx.isEssential(f), f + ' essential'); }
  assert.ok(!ctx.isEssential('samples/a.png') && !ctx.isEssential('assets/fonts/x.woff2'));
});
test('install throws when an essential file fails', () => {
  assert.match(sw, /essential file missing/);
  assert.match(sw, /if \(fatal\.length\) throw/);
});
