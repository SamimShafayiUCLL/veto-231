// Tests for Veto's tiny brain (core/veto-tiny.js + core/veto-tiny-weights.js).
// Run: node --test test/tiny.test.mjs   (or: node test/tiny.test.mjs)
// Works with either model: v1 (logistic regression) or v2 (MLP); model/metrics.json describes whichever is shipped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { LABELS, prepare } from '../model/split.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const require = createRequire(import.meta.url);
const { tiny } = require('../core/veto-tiny.js');
const metrics = JSON.parse(readFileSync(join(root, 'model', 'metrics.json'), 'utf8'));
const weightsPath = join(root, 'core', 'veto-tiny-weights.js');

test('loads weights in Node via require()', () => {
  assert.equal(tiny.ready, true);
  assert.deepEqual(tiny.labels, LABELS);
  const info = tiny.info;
  assert.ok(info, 'info present');
  for (const k of ['params', 'bytes', 'trainedOn', 'heldOutAccuracy', 'macroF1']) assert.ok(info[k] != null, `info.${k}`);
  const expected = info.arch === 'mlp' ? info.dims * info.hidden + info.hidden + info.hidden * LABELS.length + LABELS.length : info.dims * LABELS.length + LABELS.length;
  assert.equal(info.params, expected);
});

test('loads in a browser-like global without module/require (UMD path, load order of index.html)', () => {
  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(weightsPath, 'utf8'), ctx, { filename: 'veto-tiny-weights.js' });
  vm.runInContext(readFileSync(join(root, 'core', 'veto-tiny.js'), 'utf8'), ctx, { filename: 'veto-tiny.js' });
  assert.ok(ctx.Veto && ctx.Veto.tiny && ctx.Veto.tinyWeights, 'attached to Veto');
  const a = ctx.Veto.tiny.score('Only 2 left in stock');
  const b = tiny.score('Only 2 left in stock');
  assert.deepEqual(JSON.parse(JSON.stringify(a)), b, 'browser and Node give the same answer');
});

test('without weights the model reports itself unavailable instead of guessing', () => {
  const ctx = {};
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(readFileSync(join(root, 'core', 'veto-tiny.js'), 'utf8'), ctx);
  assert.equal(ctx.Veto.tiny.ready, false);
  assert.equal(ctx.Veto.tiny.score('Only 2 left'), null);
  assert.equal(ctx.Veto.tiny.info, null);
  assert.deepEqual(Array.from(ctx.Veto.tiny.scan('Hurry! Ends tonight.')), []);
});

test('score() shape: label, p, probs that sum to 1', () => {
  for (const t of ['Add to cart', 'Offer ends in 09:59', 'Résiliable à tout moment*', 'Nee, bedankt']) {
    const r = tiny.score(t);
    assert.ok(LABELS.includes(r.label), t);
    assert.deepEqual(Object.keys(r.probs).sort(), [...LABELS].sort());
    const sum = Object.values(r.probs).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-3, `probs sum ${sum}`);
    assert.equal(r.p, r.probs[r.label]);
    assert.equal(r.p, Math.max(...Object.values(r.probs)));
  }
});

test('edge cases never throw', () => {
  for (const t of ['', '   ', null, undefined, 42, '!!!', '€€€', '🙂🙂', 'Ω', '\u0000\u0001', 'x'.repeat(100000), { toString() { return 'Only 2 left'; } }]) {
    const r = tiny.score(t);
    assert.ok(r && LABELS.includes(r.label), String(t).slice(0, 20));
  }
  const e = tiny.score('');
  assert.equal(e.label, 'neutral');
  assert.equal(e.p, 1);
  assert.ok(tiny.score('Время ограничено, купите сейчас'), 'non-Latin scripts are tokenised, not dropped');
});

test('deterministic: same text, same answer, every time', () => {
  const t = 'Hurry, only 3 seats left at this price!';
  const first = JSON.stringify(tiny.score(t));
  for (let i = 0; i < 50; i++) assert.equal(JSON.stringify(tiny.score(t)), first);
  assert.equal(JSON.stringify(tiny.score('ONLY TODAY')), JSON.stringify(tiny.score('ONLY TODAY')));
});

test('accents, case and digits are normalised the same way the trainer saw them', () => {
  const { normalize } = tiny._internal;
  assert.equal(normalize('Résiliable À tout moment'), 'resiliable a tout moment');
  assert.equal(normalize('Ends in 09:59'), 'ends in 00:00');
  assert.equal(normalize('Straße'), 'strasse');
  assert.deepEqual(tiny.score('Only 2 left'), tiny.score('Only 7 left'));
});

test('explain() names the features behind a verdict', () => {
  const r = tiny.explain('Only 2 left in stock', 5);
  assert.equal(r.label, tiny.score('Only 2 left in stock').label);
  assert.ok(Array.isArray(r.because) && r.because.length > 0 && r.because.length <= 5);
  for (const b of r.because) {
    assert.ok(typeof b.feature === 'string' && b.feature.length > 0);
    assert.ok(['word', 'bigram', 'char', 'shape'].includes(b.kind));
    assert.ok(b.weight > 0);
  }
});

test('scan() returns only non-neutral sentences, each quoted verbatim from the input', () => {
  const page = 'Welcome to our shop. Only 2 left in stock! Free returns within 30 days of delivery. Offer ends in 09:59.';
  const hits = tiny.scan(page, { min: 0.5 });
  for (const h of hits) {
    assert.notEqual(h.label, 'neutral');
    assert.ok(page.includes(h.text), `verbatim: ${h.text}`);
    assert.ok(h.p >= 0.5);
  }
  assert.ok(hits.length >= 1, 'finds at least one pressure sentence');
});

test('speed: under 0.3 ms per phrase', () => {
  const rows = prepare().rows.map((r) => r.text);
  for (let i = 0; i < 300; i++) tiny.score(rows[i % rows.length]); // warm up
  const n = 3000;
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < n; i++) tiny.score(rows[i % rows.length]);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / n;
  console.log(`  tiny.score: ${(ms * 1000).toFixed(1)} µs per phrase over ${n} phrases`);
  assert.ok(ms < 0.3, `${ms.toFixed(4)} ms per phrase`);
});

test('held-out accuracy recomputed now equals metrics.json and Veto.tiny.info', () => {
  const { test: held, train } = prepare();
  assert.equal(held.length, metrics.n_test);
  assert.equal(train.length, metrics.n_train);
  let ok = 0;
  const conf = LABELS.map(() => new Array(LABELS.length).fill(0));
  for (const r of held) {
    const p = tiny.score(r.text).label;
    conf[LABELS.indexOf(r.label)][LABELS.indexOf(p)]++;
    if (p === r.label) ok++;
  }
  const acc = Math.round((ok / held.length) * 1e4) / 1e4;
  assert.equal(acc, metrics.accuracy);
  assert.equal(acc, metrics.heldOutAccuracy);
  assert.equal(acc, tiny.info.heldOutAccuracy);
  assert.equal(metrics.macroF1, tiny.info.macroF1);
  assert.deepEqual(conf, metrics.confusion.matrix);
  console.log(`  held-out accuracy ${acc} on ${held.length} phrases (macro-F1 ${metrics.macroF1})`);
});

test('no phrase is in both the training and the held-out part', () => {
  const { test: held, train } = prepare();
  const { tokens } = tiny._internal;
  const seen = new Set(train.map((r) => tokens(r.text).join(' ')));
  for (const r of held) assert.ok(!seen.has(tokens(r.text).join(' ')), r.text);
});

test('weights file: within its size budget (250 KB v1, 800 KB v2) and its self-reported size is true', () => {
  const size = statSync(weightsPath).size;
  const budget = tiny.info.arch === 'mlp' ? 800 : 250;
  assert.ok(size < budget * 1024, `${size} bytes, budget ${budget} KB`);
  assert.equal(tiny.info.bytes, size);
  assert.equal(metrics.bytes, size);
});

test('corpus hygiene: labels, languages, sources, no real brand names', () => {
  const lines = readFileSync(join(root, 'model', 'corpus.jsonl'), 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  assert.ok(lines.length >= 1200, `${lines.length} rows`);
  const ids = new Set();
  for (const r of lines) {
    assert.ok(LABELS.includes(r.label), r.id);
    assert.ok(['en', 'nl', 'fr', 'de'].includes(r.lang), r.id);
    assert.ok(['handwritten', 'audit-inspired'].includes(r.source), r.id);
    assert.ok(!ids.has(r.id), `unique id ${r.id}`);
    ids.add(r.id);
  }
  // brands seen in the audit notes must never leak into the corpus
  const banned = /\b(amazon|bol\.com|temu|aliexpress|zalando|ryanair|shein|netflix|spotify|youtube|google|tiktok|snapchat|instagram|discord|roblox|fortnite|epic games|steam|nintendo|playstation|xbox|duolingo|replika|basic-fit|flixbus|itsme|twitch|chatgpt|openai)\b/i;
  for (const r of lines) assert.ok(!banned.test(r.text), `brand name in ${r.id}: ${r.text}`);
});

test('leakage check: no corpus phrase of 3+ words appears verbatim in the scenes', (t) => {
  const dir = join(root, 'scenes');
  // every scene file except the shared _site.js registers one scene: a missing folder, a file that fails to load or a scene that does not
  // register is a failure, not a pass on an empty list
  const files = readdirSync(dir).filter((f) => f.endsWith('.js') && f !== '_site.js');
  assert.ok(files.length > 0, 'scenes/ has no scene files');
  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  const loadErrors = [];
  for (const f of ['_site.js', ...files]) {
    try { vm.runInContext(readFileSync(join(dir, f), 'utf8'), ctx, { filename: f }); } catch (e) { loadErrors.push(`${f}: ${e.message}`); }
  }
  assert.deepEqual(loadErrors, [], 'scene files that failed to load');
  const scenes = (ctx.Veto && ctx.Veto.scenes) || [];
  assert.equal(scenes.length, files.length, `${files.length} scene files but ${scenes.length} scenes registered`);
  const { tokens } = tiny._internal;
  // the languages the product supports; a scene that cannot render in one of them is reported, never skipped
  const LANGS = ['en', 'nl', 'fr', 'de'];
  const sceneText = [], renderErrors = [];
  for (const s of scenes) {
    for (const lang of LANGS) {
      try {
        const html = String(s.html({ lang }));
        if (!html.replace(/<[^>]*>/g, ' ').trim()) throw new Error('empty');
        sceneText.push(' ' + tokens(html.replace(/<[^>]*>/g, ' ')).join(' ') + ' ');
      } catch (e) { renderErrors.push(`${s.id}/${lang}: ${e.message}`); }
    }
  }
  assert.deepEqual(renderErrors, [], 'scenes that did not render in every supported language');
  assert.equal(sceneText.length, scenes.length * LANGS.length);
  const all = sceneText.join('\n');
  const corpus = prepare().rows;
  const hits = corpus.filter((r) => { const k = tokens(r.text); return k.filter((x) => /\p{L}/u.test(x)).length >= 3 && all.includes(' ' + k.join(' ') + ' '); });
  t.diagnostic(`${scenes.length} scenes read in ${LANGS.join('/')}; ${hits.length} corpus phrases (3+ words) appear verbatim in scene text`);
  for (const h of hits.slice(0, 20)) t.diagnostic(`  ${h.id} ${h.label}: ${h.text}`);
  assert.equal(hits.length, 0, 'remove these phrases from model/corpus-src/, then rebuild and retrain, so the Lab measures generalisation and not memory');
});
