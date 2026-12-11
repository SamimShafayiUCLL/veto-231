// Trains Veto's tiny brain from scratch. Node built-ins only, deterministic, under a minute on a laptop.
//
//   node model/build-corpus.mjs              # corpus-src/*.txt -> corpus.jsonl
//   node model/train.mjs [--date=2026-12-10] # corpus.jsonl -> core/veto-tiny-weights.js + model/metrics.json
//   node model/train.mjs --sweep              # compare feature/training settings by 5-fold CV on the
//                                             # training part only (the test part is never read), then exit
//
// Pipeline: dedupe -> stratified 80/20 split (model/split.mjs) -> hashed features (the tokeniser in
// core/veto-tiny.js) -> 5-fold cross-validation on the training part to pick the L2 strength ->
// multinomial logistic regression with Adam -> int8 quantisation (one scale per class) -> the
// held-out 20% is scored once, through the exact Veto.tiny.score() path the browser uses.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LABELS, SPLIT_SEED, TEST_FRAC, prepare } from './split.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { tiny } = require('../core/veto-tiny.js');
const { featurize } = tiny._internal;

const arg = (name) => { const a = process.argv.find((x) => x.startsWith(`--${name}=`)); return a ? a.split('=')[1] : undefined; };
const DATE = arg('date');
if (DATE && !/^\d{4}-\d{2}-\d{2}$/.test(DATE)) { console.error('--date must look like 2026-12-10'); process.exit(1); }

const DIMS = 1 << 14;          // 16,384 hashed buckets x 6 classes = 98,304 int8 weights
const L = LABELS.length;
const HP = { epochs: 40, batch: 32, lr: 0.03, lrEnd: 0.003, beta1: 0.9, beta2: 0.999, eps: 1e-8, folds: 5, seed: 7, balance: 'sqrt' };
const L2_GRID = [0, 1e-5, 1e-4, 1e-3];

const t0 = Date.now();

// ---------- data ----------
const data = prepare();
const lab = (r) => LABELS.indexOf(r.label);
const vec = (rows) => rows.map((r) => ({ f: featurize(r.text, DIMS, false), y: lab(r), r }));
const train = vec(data.train), test = vec(data.test);

// ---------- helpers ----------
function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function shuffle(arr, rnd) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }

function classWeights(ex) {
  const n = new Array(L).fill(0);
  ex.forEach((e) => n[e.y]++);
  // balanced weighting, square-rooted: neutral is ~3x larger than each pressure class
  const pow = HP.balance === 'none' ? 0 : HP.balance === 'full' ? 1 : 0.5;
  const w = n.map((c) => (c ? Math.pow(ex.length / (L * c), pow) : 0));
  const mean = ex.reduce((s, e) => s + w[e.y], 0) / ex.length;
  return w.map((x) => x / mean);
}

function logits(Wt, b, f) {
  const z = new Float64Array(L);
  for (let c = 0; c < L; c++) z[c] = b[c];
  for (let i = 0; i < f.n; i++) { const base = f.idx[i] * L, v = f.val[i]; for (let c = 0; c < L; c++) z[c] += v * Wt[base + c]; }
  return z;
}
function softmaxInPlace(z) { let m = -Infinity; for (let c = 0; c < z.length; c++) if (z[c] > m) m = z[c]; let s = 0; for (let c = 0; c < z.length; c++) { z[c] = Math.exp(z[c] - m); s += z[c]; } for (let c = 0; c < z.length; c++) z[c] /= s; return z; }
const argmax = (z) => { let k = 0; for (let c = 1; c < z.length; c++) if (z[c] > z[k]) k = c; return k; };

function fit(ex, l2) {
  const NC = L, P = DIMS * NC;
  const B1 = HP.beta1, B2 = HP.beta2, EPS = HP.eps, LR0 = HP.lr, LR1 = HP.lr / 10;
  const W = new Float64Array(P), b = new Float64Array(L);
  const mW = new Float64Array(P), vW = new Float64Array(P), mb = new Float64Array(L), vb = new Float64Array(L);
  const G = new Float64Array(P), gb = new Float64Array(L), seen = new Uint8Array(DIMS);
  const cw = classWeights(ex);
  const rnd = rng(HP.seed);
  const order = ex.map((_, i) => i);
  const steps = HP.epochs * Math.ceil(ex.length / HP.batch);
  let t = 0;
  for (let ep = 0; ep < HP.epochs; ep++) {
    shuffle(order, rnd);
    for (let s = 0; s < order.length; s += HP.batch) {
      const batch = order.slice(s, s + HP.batch);
      gb.fill(0);
      const rows = [];
      for (const i of batch) {
        const e = ex[i];
        const p = softmaxInPlace(logits(W, b, e.f));
        p[e.y] -= 1;
        const w = cw[e.y] / batch.length;
        for (let c = 0; c < NC; c++) gb[c] += w * p[c];
        for (let k = 0; k < e.f.n; k++) {
          const r = e.f.idx[k];
          if (!seen[r]) { seen[r] = 1; rows.push(r); }
          const base = r * NC, v = e.f.val[k] * w;
          for (let c = 0; c < NC; c++) G[base + c] += v * p[c];
        }
      }
      t++;
      const lr = LR0 + (LR1 - LR0) * (t / steps);
      const bc1 = 1 - Math.pow(B1, t), bc2 = 1 - Math.pow(B2, t);
      // lazy (sparse) Adam: only rows that occur in this batch move; L2 acts on those rows
      for (const r of rows) {
        seen[r] = 0;
        for (let j = r * NC, end = j + NC; j < end; j++) {
          const g = G[j] + l2 * W[j];
          G[j] = 0;
          mW[j] = B1 * mW[j] + (1 - B1) * g;
          vW[j] = B2 * vW[j] + (1 - B2) * g * g;
          W[j] -= lr * (mW[j] / bc1) / (Math.sqrt(vW[j] / bc2) + EPS);
        }
      }
      for (let c = 0; c < NC; c++) {
        mb[c] = B1 * mb[c] + (1 - B1) * gb[c];
        vb[c] = B2 * vb[c] + (1 - B2) * gb[c] * gb[c];
        b[c] -= lr * (mb[c] / bc1) / (Math.sqrt(vb[c] / bc2) + EPS);
      }
    }
  }
  return { W, b };
}

function evaluate(predict, ex) {
  const conf = LABELS.map(() => new Array(L).fill(0));
  let ok = 0;
  const errors = [];
  ex.forEach((e) => {
    const k = predict(e);
    conf[e.y][k]++;
    if (k === e.y) ok++; else errors.push(e);
  });
  const perClass = {};
  let f1sum = 0;
  LABELS.forEach((name, c) => {
    const tp = conf[c][c];
    const fp = conf.reduce((s, row, r) => s + (r === c ? 0 : row[c]), 0);
    const fn = conf[c].reduce((s, x, k) => s + (k === c ? 0 : x), 0);
    const precision = tp + fp ? tp / (tp + fp) : 0, recall = tp + fn ? tp / (tp + fn) : 0;
    const f1 = precision + recall ? 2 * precision * recall / (precision + recall) : 0;
    f1sum += f1;
    perClass[name] = { precision: r4(precision), recall: r4(recall), f1: r4(f1), support: tp + fn };
  });
  return { accuracy: r4(ok / ex.length), macroF1: r4(f1sum / L), confusion: conf, perClass, errors, n: ex.length, correct: ok };
}
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const floatPredict = (m) => (e) => argmax(logits(m.W, m.b, e.f));

// ---------- 5-fold cross-validation on the training part only ----------
const foldOf = train.map((_, i) => i % HP.folds); // train is grouped by label, so i % k stratifies
function cvScore(ex, l2) {
  let f1 = 0, acc = 0;
  for (let k = 0; k < HP.folds; k++) {
    const ev = evaluate(floatPredict(fit(ex.filter((_, i) => foldOf[i] !== k), l2)), ex.filter((_, i) => foldOf[i] === k));
    f1 += ev.macroF1 / HP.folds; acc += ev.accuracy / HP.folds;
  }
  return { macroF1: r4(f1), accuracy: r4(acc) };
}

if (process.argv.includes('--sweep')) {
  const base = { epochs: HP.epochs, lr: HP.lr, balance: HP.balance };
  const configs = [
    { name: 'default', feat: {}, hp: {} },
    { name: 'char 0.25', feat: { wChar: 0.25 }, hp: {} },
    { name: 'char 2-4', feat: { nMin: 2, nMax: 4 }, hp: {} },
    { name: 'char 0.25, 2-4', feat: { wChar: 0.25, nMin: 2, nMax: 4 }, hp: {} },
    { name: 'char 0.35, 3-4', feat: { wChar: 0.35, nMin: 3, nMax: 4 }, hp: {} },
    { name: 'char 0.25, 2-4, full', feat: { wChar: 0.25, nMin: 2, nMax: 4 }, hp: { balance: 'full' } },
    { name: 'no class balance', feat: {}, hp: { balance: 'none' } }
  ];
  for (const c of configs) {
    Object.assign(HP, base, c.hp);
    const ex = data.train.map((r) => ({ f: featurize(r.text, DIMS, false, c.feat), y: lab(r), r }));
    const t1 = Date.now();
    const res = cvScore(ex, 1e-5);
    console.log(`${c.name.padEnd(20)} cv macroF1 ${res.macroF1}  acc ${res.accuracy}  (${((Date.now() - t1) / 1000).toFixed(0)} s)`);
  }
  process.exit(0);
}

const cv = [];
for (const l2 of L2_GRID) {
  const res = cvScore(train, l2);
  cv.push({ l2, ...res });
  console.log(`cv l2=${l2}: macroF1 ${res.macroF1} acc ${res.accuracy}`);
}
const best = cv.reduce((a, c) => (c.macroF1 > a.macroF1 ? c : a));

// ---------- final model on the full training part ----------
const model = fit(train, best.l2);
const floatTest = evaluate(floatPredict(model), test);

// int8, one scale per class; the bias stays float (6 numbers)
const scale = new Array(L).fill(0);
for (let j = 0; j < model.W.length; j++) { const c = j % L, a = Math.abs(model.W[j]); if (a > scale[c]) scale[c] = a; }
for (let c = 0; c < L; c++) scale[c] = scale[c] > 0 ? scale[c] / 127 : 1;
const q = new Int8Array(model.W.length);
let nonzero = 0;
for (let j = 0; j < q.length; j++) { q[j] = Math.max(-127, Math.min(127, Math.round(model.W[j] / scale[j % L]))); if (q[j]) nonzero++; }
const b64 = Buffer.from(q.buffer, q.byteOffset, q.byteLength).toString('base64');

const params = DIMS * L + L;
const langs = [...new Set(data.rows.map((r) => r.lang))].sort();
const weights = {
  dims: DIMS,
  labels: LABELS,
  scale: scale.map((x) => +x.toPrecision(9)),
  bias: Array.from(model.b, (x) => +x.toPrecision(9)),
  meta: {
    params,
    bytes: 0,                       // filled in below: size of core/veto-tiny-weights.js
    trainedOn: `${train.length} labelled phrases (${langs.join(', ').toUpperCase()}) written for Veto (see model/corpus.jsonl)`,
    nTrain: train.length,
    nTest: test.length,
    heldOutAccuracy: 0,             // filled in below, from the int8 model through Veto.tiny.score()
    macroF1: 0,
    langs,
    date: DATE || null
  },
  w: b64
};

// ---------- score the held-out part through the real inference path ----------
globalThis.Veto = { tinyWeights: weights };
const pred = (e) => LABELS.indexOf(tiny.score(e.r.text).label);
const testEval = evaluate(pred, test);
const trainEval = evaluate(pred, train);
weights.meta.heldOutAccuracy = testEval.accuracy;
weights.meta.macroF1 = testEval.macroF1;

const subset = (filter) => { const ex = test.filter(filter); const ok = ex.filter((e) => pred(e) === e.y).length; return { n: ex.length, accuracy: ex.length ? r4(ok / ex.length) : null }; };
const perLang = Object.fromEntries(langs.map((l) => [l, subset((e) => e.r.lang === l)]));
const hard = subset((e) => !!e.r.hard);
const audit = subset((e) => e.r.source === 'audit-inspired');
// Challenge set: written after the final model was trained, scored once, never used for tuning.
function challengeEval() {
  const file = join(here, 'challenge-src.txt');
  if (!existsSync(file)) return null;
  const items = readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    .map((l) => { const [label, lang, ...rest] = l.split('|'); return { label, lang, text: rest.join('|') }; })
    .filter((x) => LABELS.includes(x.label));
  const ex = items.map((x) => ({ y: LABELS.indexOf(x.label), r: x }));
  const ev = evaluate(pred, ex);
  return {
    note: 'written after training, scored once, not used for any choice',
    n: ev.n, accuracy: ev.accuracy, macroF1: ev.macroF1, perClass: ev.perClass,
    errors: ev.errors.map((e) => ({ text: e.r.text, lang: e.r.lang, truth: e.r.label, predicted: tiny.score(e.r.text).label }))
  };
}
const challenge = challengeEval();
const majority = LABELS.indexOf('neutral');
const baseline = r4(test.filter((e) => e.y === majority).length / test.length);

// the weights file reports its own size: iterate until the number is stable
function render() {
  return `/* Veto tiny brain weights. Generated by model/train.mjs, do not edit by hand.
 * ${weights.meta.trainedOn}. Held-out accuracy ${weights.meta.heldOutAccuracy}, macro-F1 ${weights.meta.macroF1}
 * on ${test.length} phrases the model never saw. ${DIMS} hashed buckets x ${L} classes, int8 + per-class scale.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Veto = root.Veto || {}; Object.assign(root.Veto, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  return { tinyWeights: ${JSON.stringify(weights)} };
});
`;
}
let text = render();
for (let i = 0; i < 5; i++) {
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes === weights.meta.bytes) break;
  weights.meta.bytes = bytes;
  text = render();
}
const outWeights = join(here, '..', 'core', 'veto-tiny-weights.js');
writeFileSync(outWeights, text);

const metrics = {
  model: tiny.version,
  date: DATE || null,
  task: 'single-phrase classification into 6 labels',
  labels: LABELS,
  accuracy: testEval.accuracy,
  macroF1: testEval.macroF1,
  heldOutAccuracy: testEval.accuracy,
  confusion: { rows: 'true label', cols: 'predicted label', labels: LABELS, matrix: testEval.confusion },
  perClass: testEval.perClass,
  perLang,
  hardNegativesInTest: hard,
  auditInspiredInTest: audit,
  majorityBaselineAccuracy: baseline,
  challenge,
  floatModelAccuracy: floatTest.accuracy,
  floatModelMacroF1: floatTest.macroF1,
  trainAccuracy: trainEval.accuracy,
  n_corpus: data.all.length,
  n_after_dedupe: data.rows.length,
  n_duplicates_removed: data.dropped.length,
  n_label_conflicts_removed: data.conflicts.length,
  n_train: train.length,
  n_test: test.length,
  split: { method: 'stratified by label, seeded hash of the normalised text', seed: SPLIT_SEED, testFraction: TEST_FRAC },
  cv: { folds: HP.folds, grid: cv, chosenL2: best.l2 },
  hyper: { dims: DIMS, features: 'word 1-2 grams, char 2-4 grams per word (weight 0.25), [timer] and [caps] shape flags; L2-normalised', ...HP, optimizer: 'lazy (sparse) Adam, linear lr decay, class-balanced (sqrt) loss' },
  params,
  nonzeroWeights: nonzero,
  bytes: weights.meta.bytes,
  quantisation: 'int8 per-class symmetric scale; bias float',
  trainSeconds: r4((Date.now() - t0) / 1000),
  testErrors: testEval.errors.map((e) => ({ text: e.r.text, lang: e.r.lang, truth: e.r.label, predicted: tiny.score(e.r.text).label }))
};
if (!DATE) delete metrics.date;
delete metrics.trainSeconds; // keep metrics.json byte-identical across runs; timing is printed instead
writeFileSync(join(here, 'metrics.json'), JSON.stringify(metrics, null, 2) + '\n');

console.log(`\ncorpus ${data.all.length} -> ${data.rows.length} after dedupe (${data.dropped.length} near-duplicates, ${data.conflicts.length} label conflicts removed)`);
console.log(`train ${train.length}, test ${test.length}, chosen L2 ${best.l2}`);
console.log(`held-out accuracy ${testEval.accuracy} (float ${floatTest.accuracy}), macro-F1 ${testEval.macroF1}, majority baseline ${baseline}`);
console.log('per class', testEval.perClass);
console.log('per language', perLang, 'hard negatives', hard);
if (challenge) console.log(`challenge set (written after training): ${challenge.n} phrases, accuracy ${challenge.accuracy}, macro-F1 ${challenge.macroF1}`);
console.log(`weights ${weights.meta.bytes} bytes, ${params} params (${nonzero} nonzero), ${((Date.now() - t0) / 1000).toFixed(1)} s`);
