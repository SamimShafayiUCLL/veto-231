#!/usr/bin/env node
/* Decides which script index.html loads at once and which ones wait, and writes that into the script tags. Node built-ins only.
   - FIRST: what the overview needs to show itself, plus the shell. Ordinary <script defer>.
   - Everything else: <script type="text/veto-late" data-for="scan lab ...">. The browser ignores those tags; app/load.js reads them, fetches
     what the open page needs, and the rest after the first paint. data-for is worked out from the code: every Veto.* a view uses, and
     every Veto.* those files use in turn. Nobody keeps that list by hand.
   Usage: node tools-showcase/gen-load.mjs          (rewrites index.html)
          node tools-showcase/gen-load.mjs --check  (exit 1 if index.html is out of date) */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(ROOT, f), 'utf8');
const FIRST = ['core/veto-i18n.js', 'core/veto-core.js', 'core/veto-html.js', 'scenes/_site.js', 'scenes/wayline.js', 'data/audit-agg.js', 'data/pilot-results.js',
  'data/gloss.js', 'data/scene-en.js', 'app/gloss.js', 'app/scene-en.js', 'app/icons.js', 'app/store.js', 'app/load.js', 'app/companion.js', 'app/home.js', 'app/pwa.js', 'app/app.js'];
const NOT_A_VIEW = new Set(['gloss', 'scene-en', 'icons', 'store', 'load', 'pwa', 'app']);

const html = read('index.html');
const TAG = /<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>/g;
const files = [...html.matchAll(TAG)].map((m) => m[1]).filter((f) => f !== 'app/route.js');
for (const f of FIRST) if (!files.includes(f)) throw new Error(f + ' has no script tag in index.html');

// who gives which Veto.* : run every file in order in one empty context
const ctx = { console: { warn() {}, error() {}, log() {} }, navigator: { language: 'en' }, location: { hash: '', search: '', href: '', pathname: '/', protocol: 'https:' }, performance, setTimeout() {}, clearTimeout() {}, addEventListener() {}, Intl, URL };
ctx.globalThis = ctx; ctx.window = ctx; ctx.self = ctx;
vm.createContext(ctx);
const giver = {};
for (const f of files) {
  const before = new Set(Object.keys(ctx.Veto || {}));
  vm.runInContext(read(f), ctx, { filename: f });
  for (const k of Object.keys(ctx.Veto || {})) if (!before.has(k)) giver[k] = f;
}
delete giver.scenes; delete giver.views;   // lists that many files add to
const scenes = files.filter((f) => f.startsWith('scenes/'));
const uses = {};
for (const f of files) {
  const src = read(f).replace(/\/\*[\s\S]*?\*\//g, '');
  const set = new Set();
  for (const m of src.matchAll(/(?:\bV|\bVeto|\bC|\bcore)\.([A-Za-z]\w*)/g)) if (giver[m[1]] && giver[m[1]] !== f) set.add(giver[m[1]]);
  if (f.startsWith('app/') && /(?:\bV|\bVeto|\bapp)\.scenes\b/.test(src)) scenes.forEach((s) => set.add(s));
  uses[f] = set;
}
function closure(f) {
  const seen = new Set(), todo = [f];
  while (todo.length) { const x = todo.pop(); if (seen.has(x)) continue; seen.add(x); if (x !== 'app/app.js') uses[x].forEach((y) => todo.push(y)); }
  return seen;
}
const wanted = Object.fromEntries(files.map((f) => [f, []]));
for (const f of files) {
  const id = f.startsWith('app/') ? f.slice(4, -3) : '';
  if (id && !NOT_A_VIEW.has(id)) closure(f).forEach((x) => wanted[x].push(id));
}
const out = html.replace(TAG, (tag, f) => f === 'app/route.js' ? tag : FIRST.includes(f) ? `<script defer src="${f}"></script>`
  : `<script type="text/veto-late" src="${f}" data-for="${wanted[f].join(' ')}"></script>`);

if (process.argv.includes('--check')) {
  if (out !== html) { console.error('index.html: the script tags are out of date, run node tools-showcase/gen-load.mjs'); process.exit(1); }
  console.log('index.html: ' + FIRST.length + ' scripts at once, ' + (files.length - FIRST.length) + ' when needed');
} else {
  writeFileSync(join(ROOT, 'index.html'), out);
  console.log('wrote index.html: ' + FIRST.length + ' scripts at once, ' + (files.length - FIRST.length) + ' when needed');
}
