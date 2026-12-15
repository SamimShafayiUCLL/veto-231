// Trains Veto's tiny brain v2 (teacher -> student). Node built-ins only, seeded, deterministic.
//
//   node model/clean-teacher.mjs                                   # teacher/*.jsonl -> teacher-clean.jsonl
//   node model/train2.mjs --sweep                                  # 5-fold CV on the corpus TRAINING split only, prints a table, writes nothing
//   node model/train2.mjs --config=mlp32/1e-4/1 --date=2026-12-11 --out=candidate
//                                                                  # trains on teacher + full corpus-train, writes model/v2/{veto-tiny-weights.js,metrics.json}
//   node model/train2.mjs --config=<best> --bias-sweep             # trains once, prints scores for neutral-logit bias b in 0..3 (held-out, challenge, real-src as DEV set; real2 is never touched)
//   node model/train2.mjs --config=<best> --bias=1.5 --out=candidate   # same, with neutral bias b stored in the weights file
//   node model/train2.mjs --promote                                # copies model/v2/* over core/veto-tiny-weights.js and model/metrics.json (run only if v2 wins)
//
// Config string: <arch>/<l2>/<teacherWeight>, arch = lr | mlp24 | mlp32 ("mlp<H>").
//   lr    v1's multinomial logistic regression (hashed features -> 6 classes)
//   mlp<H> hashed sparse features -> H ReLU units -> 6-way softmax; minibatch lazy (sparse) Adam on the touched rows
//         of the first layer, L2 weight decay, a few epochs.
// Training data = teacher-clean.jsonl (every line weighted by teacherWeight) + corpus training split (weight 1).
// Features are the exact function v1 uses (tiny._internal.featurize in core/veto-tiny.js).
// The candidate is scored once through the real Veto.tiny.score() on the held-out split, the challenge set and the
// real set, next to the currently shipped weights (v1).
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LABELS, SPLIT_SEED, TEST_FRAC, prepare } from './split.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const arg = (name) => { const a = process.argv.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : undefined; };
const flag = (name) => process.argv.includes(`--${name}`);
const V2_DIR = join(here, 'v2');
const CORE_WEIGHTS = join(here, '..', 'core', 'veto-tiny-weights.js');

if (flag('promote')) {
  for (const f of ['veto-tiny-weights.js', 'metrics.json']) if (!existsSync(join(V2_DIR, f))) { console.error(`model/v2/${f} is missing: train a candidate first`); process.exit(1); }
  copyFileSync(join(V2_DIR, 'veto-tiny-weights.js'), CORE_WEIGHTS);
  copyFileSync(join(V2_DIR, 'metrics.json'), join(here, 'metrics.json'));
  console.log('promoted: model/v2/veto-tiny-weights.js -> core/veto-tiny-weights.js, model/v2/metrics.json -> model/metrics.json');
  process.exit(0);
}

const DATE = arg('date');
if (DATE && !/^\d{4}-\d{2}-\d{2}$/.test(DATE)) { console.error('--date must look like 2026-12-11'); process.exit(1); }
const { tiny } = require('../core/veto-tiny.js');
const { featurize } = tiny._internal;
const { tokens } = tiny._internal;

const DIMS = 1 << 14;
const L = LABELS.length;
const NEUTRAL = LABELS.indexOf('neutral');
const HP = {
  folds: 5, seed: 7, batch: 32, beta1: 0.9, beta2: 0.999, eps: 1e-8, balance: 0.5,
  lr: { epochs: 40, lr: 0.03 },      // v1's settings
  mlp: { epochs: 14, lr: 0.01, initRange: 0.1 }
};
const ARCHS = ['lr', 'mlp24', 'mlp32'];
const L2S = { lr: [1e-6, 3e-6, 1e-5, 1e-4], mlp24: [1e-6, 3e-6, 1e-5, 1e-4], mlp32: [1e-5, 1e-4] };
const BIASES = [0, 0.5, 1, 1.5, 2, 2.5, 3];
const TWS = [0.5, 1];

const t0 = Date.now();
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

// ---------- data ----------
const data = prepare();
const teacherFile = join(here, 'teacher-clean.jsonl');
if (!existsSync(teacherFile)) { console.error('model/teacher-clean.jsonl is missing: run node model/clean-teacher.mjs first'); process.exit(1); }
const teacherRows = readFileSync(teacherFile, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
const lab = (r) => LABELS.indexOf(r.label);
const vec = (rows, w) => rows.map((r) => ({ f: featurize(r.text, DIMS, false), y: lab(r), w, r }));

// ---------- helpers ----------
function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function shuffle(arr, rnd) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }
function softmaxInPlace(z) { let m = -Infinity; for (let c = 0; c < z.length; c++) if (z[c] > m) m = z[c]; let s = 0; for (let c = 0; c < z.length; c++) { z[c] = Math.exp(z[c] - m); s += z[c]; } for (let c = 0; c < z.length; c++) z[c] /= s; return z; }
const argmax = (z) => { let k = 0; for (let c = 1; c < z.length; c++) if (z[c] > z[k]) k = c; return k; };

// per-example weight = sample weight x sqrt class balance (as in v1), normalised to mean 1
function exampleWeights(ex) {
  const n = new Array(L).fill(0);
  let tot = 0;
  for (const e of ex) { n[e.y] += e.w; tot += e.w; }
  const cw = n.map((c) => (c ? Math.pow(tot / (L * c), HP.balance) : 0));
  let mean = 0;
  for (const e of ex) mean += e.w * cw[e.y];
  mean /= tot;
  return ex.map((e) => (e.w * cw[e.y]) / mean);
}

// ---------- candidate (a): v1 logistic regression ----------
function fitLR(ex, l2) {
  const P = DIMS * L, { epochs, lr: LR0 } = HP.lr, LR1 = LR0 / 10;
  const { beta1: B1, beta2: B2, eps: EPS, batch: BS } = HP;
  const W = new Float64Array(P), b = new Float64Array(L);
  const mW = new Float64Array(P), vW = new Float64Array(P), mb = new Float64Array(L), vb = new Float64Array(L);
  const G = new Float64Array(P), gb = new Float64Array(L), seen = new Uint8Array(DIMS);
  const sw = exampleWeights(ex), rnd = rng(HP.seed), order = ex.map((_, i) => i), z = new Float64Array(L);
  const steps = epochs * Math.ceil(ex.length / BS);
  let t = 0;
  for (let ep = 0; ep < epochs; ep++) {
    shuffle(order, rnd);
    for (let s = 0; s < order.length; s += BS) {
      const batch = order.slice(s, s + BS);
      gb.fill(0);
      const rows = [];
      for (const i of batch) {
        const e = ex[i], f = e.f;
        for (let c = 0; c < L; c++) z[c] = b[c];
        for (let k = 0; k < f.n; k++) { const base = f.idx[k] * L, v = f.val[k]; for (let c = 0; c < L; c++) z[c] += v * W[base + c]; }
        softmaxInPlace(z);
        z[e.y] -= 1;
        const w = sw[i] / batch.length;
        for (let c = 0; c < L; c++) gb[c] += w * z[c];
        for (let k = 0; k < f.n; k++) {
          const r = f.idx[k];
          if (!seen[r]) { seen[r] = 1; rows.push(r); }
          const base = r * L, v = f.val[k] * w;
          for (let c = 0; c < L; c++) G[base + c] += v * z[c];
        }
      }
      t++;
      const lr = LR0 + (LR1 - LR0) * (t / steps), bc1 = 1 - Math.pow(B1, t), bc2 = 1 - Math.pow(B2, t);
      for (const r of rows) {
        seen[r] = 0;
        for (let j = r * L, end = j + L; j < end; j++) {
          const g = G[j] + l2 * W[j];
          G[j] = 0;
          mW[j] = B1 * mW[j] + (1 - B1) * g;
          vW[j] = B2 * vW[j] + (1 - B2) * g * g;
          W[j] -= lr * (mW[j] / bc1) / (Math.sqrt(vW[j] / bc2) + EPS);
        }
      }
      for (let c = 0; c < L; c++) {
        mb[c] = B1 * mb[c] + (1 - B1) * gb[c];
        vb[c] = B2 * vb[c] + (1 - B2) * gb[c] * gb[c];
        b[c] -= lr * (mb[c] / bc1) / (Math.sqrt(vb[c] / bc2) + EPS);
      }
    }
  }
  return { arch: 'lr', W, b };
}
function predictLR(m, f) {
  const z = new Float64Array(L);
  for (let c = 0; c < L; c++) z[c] = m.b[c];
  for (let i = 0; i < f.n; i++) { const base = f.idx[i] * L, v = f.val[i]; for (let c = 0; c < L; c++) z[c] += v * m.W[base + c]; }
  return argmax(z);
}

// ---------- candidate (b): MLP, sparse features -> H ReLU -> 6 ----------
function fitMLP(ex, l2, H) {
  const { epochs, lr: LR0, initRange } = HP.mlp, LR1 = LR0 / 10;
  const { beta1: B1, beta2: B2, eps: EPS, batch: BS } = HP;
  const rnd = rng(HP.seed);
  const W1 = new Float64Array(DIMS * H), b1 = new Float64Array(H), W2 = new Float64Array(H * L), b2 = new Float64Array(L);
  for (let i = 0; i < W1.length; i++) W1[i] = (rnd() * 2 - 1) * initRange;
  const a2 = Math.sqrt(6 / (H + L));
  for (let i = 0; i < W2.length; i++) W2[i] = (rnd() * 2 - 1) * a2;
  const mW1 = new Float64Array(DIMS * H), vW1 = new Float64Array(DIMS * H), G1 = new Float64Array(DIMS * H);
  const dense = [ // [param, m, v, grad, decay?]
    [b1, new Float64Array(H), new Float64Array(H), new Float64Array(H), false],
    [W2, new Float64Array(H * L), new Float64Array(H * L), new Float64Array(H * L), true],
    [b2, new Float64Array(L), new Float64Array(L), new Float64Array(L), false]
  ];
  const [, , , gb1] = dense[0], [, , , gW2] = dense[1], [, , , gb2] = dense[2];
  const seen = new Uint8Array(DIMS), everSeen = new Uint8Array(DIMS);
  const sw = exampleWeights(ex), order = ex.map((_, i) => i);
  const pre = new Float64Array(H), act = new Float64Array(H), z = new Float64Array(L), dh = new Float64Array(H);
  const steps = epochs * Math.ceil(ex.length / BS);
  let t = 0;
  for (let ep = 0; ep < epochs; ep++) {
    shuffle(order, rnd);
    for (let s = 0; s < order.length; s += BS) {
      const batch = order.slice(s, s + BS);
      const rows = [];
      for (const i of batch) {
        const e = ex[i], f = e.f;
        pre.set(b1);
        for (let k = 0; k < f.n; k++) { const base = f.idx[k] * H, v = f.val[k]; for (let j = 0; j < H; j++) pre[j] += v * W1[base + j]; }
        for (let c = 0; c < L; c++) z[c] = b2[c];
        for (let j = 0; j < H; j++) { act[j] = pre[j] > 0 ? pre[j] : 0; if (act[j] > 0) { const base = j * L; for (let c = 0; c < L; c++) z[c] += act[j] * W2[base + c]; } }
        softmaxInPlace(z);
        z[e.y] -= 1;
        const w = sw[i] / batch.length;
        for (let c = 0; c < L; c++) { z[c] *= w; gb2[c] += z[c]; }
        for (let j = 0; j < H; j++) {
          const base = j * L;
          let d = 0;
          for (let c = 0; c < L; c++) { d += W2[base + c] * z[c]; if (act[j] > 0) gW2[base + c] += act[j] * z[c]; }
          dh[j] = pre[j] > 0 ? d : 0;
          gb1[j] += dh[j];
        }
        for (let k = 0; k < f.n; k++) {
          const r = f.idx[k];
          if (!seen[r]) { seen[r] = 1; everSeen[r] = 1; rows.push(r); }
          const base = r * H, v = f.val[k];
          for (let j = 0; j < H; j++) G1[base + j] += v * dh[j];
        }
      }
      t++;
      const lr = LR0 + (LR1 - LR0) * (t / steps), bc1 = 1 - Math.pow(B1, t), bc2 = 1 - Math.pow(B2, t);
      for (const r of rows) { // lazy (sparse) Adam: only rows seen in this batch move; L2 acts on those rows
        seen[r] = 0;
        for (let j = r * H, end = j + H; j < end; j++) {
          const g = G1[j] + l2 * W1[j];
          G1[j] = 0;
          mW1[j] = B1 * mW1[j] + (1 - B1) * g;
          vW1[j] = B2 * vW1[j] + (1 - B2) * g * g;
          W1[j] -= lr * (mW1[j] / bc1) / (Math.sqrt(vW1[j] / bc2) + EPS);
        }
      }
      for (const [p, m, v, g, decay] of dense) {
        for (let j = 0; j < p.length; j++) {
          const gj = decay ? g[j] + l2 * p[j] : g[j];
          g[j] = 0;
          m[j] = B1 * m[j] + (1 - B1) * gj;
          v[j] = B2 * v[j] + (1 - B2) * gj * gj;
          p[j] -= lr * (m[j] / bc1) / (Math.sqrt(v[j] / bc2) + EPS);
        }
      }
    }
  }
  // buckets that no training phrase ever hit still hold their random init: zero them, so unseen n-grams add nothing
  for (let r = 0; r < DIMS; r++) if (!everSeen[r]) W1.fill(0, r * H, (r + 1) * H);
  return { arch: 'mlp', H, W1, b1, W2, b2 };
}
function predictMLP(m, f) {
  const H = m.H, pre = Float64Array.from(m.b1), z = Float64Array.from(m.b2);
  for (let k = 0; k < f.n; k++) { const base = f.idx[k] * H, v = f.val[k]; for (let j = 0; j < H; j++) pre[j] += v * m.W1[base + j]; }
  for (let j = 0; j < H; j++) if (pre[j] > 0) { const base = j * L; for (let c = 0; c < L; c++) z[c] += pre[j] * m.W2[base + c]; }
  return argmax(z);
}

function parseConfig(s) {
  const [arch, l2, tw] = s.split('/');
  if (!ARCHS.includes(arch) && !/^mlp\d+$/.test(arch)) throw new Error(`bad arch in --config=${s}`);
  const c = { arch, l2: Number(l2), tw: Number(tw), name: s };
  if (!(c.l2 >= 0) || !(c.tw >= 0)) throw new Error(`bad --config=${s}; use <arch>/<l2>/<teacherWeight>, e.g. mlp32/1e-4/1`);
  return c;
}
const fitCfg = (ex, c) => (c.arch === 'lr' ? fitLR(ex, c.l2) : fitMLP(ex, c.l2, Number(c.arch.slice(3))));
const predictFloat = (m) => (e) => (m.arch === 'lr' ? predictLR(m, e.f) : predictMLP(m, e.f));

// ---------- scoring ----------
function evaluate(predict, ex) {
  const conf = LABELS.map(() => new Array(L).fill(0));
  let ok = 0;
  const errors = [];
  for (const e of ex) { const k = predict(e); conf[e.y][k]++; if (k === e.y) ok++; else errors.push(e); }
  const perClass = {};
  let f1sum = 0, present = 0;
  LABELS.forEach((name, c) => {
    const tp = conf[c][c];
    const fp = conf.reduce((s, row, r) => s + (r === c ? 0 : row[c]), 0);
    const fn = conf[c].reduce((s, x, k) => s + (k === c ? 0 : x), 0);
    const precision = tp + fp ? tp / (tp + fp) : 0, recall = tp + fn ? tp / (tp + fn) : 0;
    const f1 = precision + recall ? 2 * precision * recall / (precision + recall) : 0;
    if (tp + fn > 0) { f1sum += f1; present++; } // classes absent from the truth (no coercion in the real set) do not count
    perClass[name] = { precision: r4(precision), recall: r4(recall), f1: r4(f1), support: tp + fn };
  });
  return { accuracy: ex.length ? r4(ok / ex.length) : 0, macroF1: present ? r4(f1sum / present) : 0, confusion: conf, perClass, errors, n: ex.length, correct: ok };
}

// ---------- sweep: 5-fold CV on the corpus training split only ----------
if (flag('sweep')) {
  const corpusTrain = vec(data.train, 1), teacher = vec(teacherRows, 1);
  const folds = HP.folds;
  const foldOf = corpusTrain.map((_, i) => i % folds); // train is grouped by label, so i % k stratifies
  console.log(`sweep: ${teacher.length} teacher lines + ${corpusTrain.length} corpus-train lines, ${folds}-fold CV on the corpus training split only\n`);
  console.log('config'.padEnd(18) + 'cv macroF1'.padStart(12) + 'cv acc'.padStart(9) + 'seconds'.padStart(9));
  const rows = [];
  for (const arch of ARCHS) for (const l2 of L2S[arch]) for (const tw of TWS) {
    const c = { arch, l2, tw, name: `${arch}/${l2}/${tw}` };
    const t1 = Date.now();
    let f1 = 0, acc = 0;
    for (let k = 0; k < folds; k++) {
      const tr = [...teacher.map((e) => ({ ...e, w: tw })), ...corpusTrain.filter((_, i) => foldOf[i] !== k)];
      const ev = evaluate(predictFloat(fitCfg(tr, c)), corpusTrain.filter((_, i) => foldOf[i] === k));
      f1 += ev.macroF1 / folds; acc += ev.accuracy / folds;
    }
    const row = { ...c, f1: r4(f1), acc: r4(acc), s: (Date.now() - t1) / 1000 };
    rows.push(row);
    console.log(c.name.padEnd(18) + String(row.f1).padStart(12) + String(row.acc).padStart(9) + row.s.toFixed(0).padStart(9));
  }
  const best = rows.reduce((a, c) => (c.f1 > a.f1 ? c : a));
  console.log(`\nbest: ${best.name} (cv macroF1 ${best.f1}, acc ${best.acc}); total ${((Date.now() - t0) / 60000).toFixed(1)} min`);
  console.log(`next: node model/train2.mjs --config=${best.name} --date=${DATE || '2026-12-11'} --out=candidate`);
  process.exit(0);
}

// ---------- final training + candidate ----------
const cfgStr = arg('config');
if (!cfgStr) { console.error('give --sweep, or --config=<arch>/<l2>/<teacherWeight> --out=candidate, or --promote'); process.exit(1); }
const cfg = parseConfig(cfgStr);
const BIAS = arg('bias') === undefined ? 0 : Number(arg('bias'));
if (!isFinite(BIAS)) { console.error('--bias must be a number'); process.exit(1); }
if (!flag('bias-sweep') && arg('out') !== 'candidate') { console.error('add --out=candidate to write model/v2/'); process.exit(1); }

const corpusTrain = vec(data.train, 1), teacher = vec(teacherRows, cfg.tw), test = vec(data.test, 1);
const model = fitCfg([...teacher, ...corpusTrain], cfg);
const floatHeld = evaluate(predictFloat(model), test);

// int8 quantisation. lr: one scale per class (as v1). mlp: one scale per hidden unit for the first layer;
// the small layers (hidden bias, H x 6 output weights, output bias) stay float.
const sig = (x) => +x.toPrecision(7);
function quantise(W, cols) {
  const scale = new Array(cols).fill(0);
  for (let j = 0; j < W.length; j++) { const a = Math.abs(W[j]); if (a > scale[j % cols]) scale[j % cols] = a; }
  for (let c = 0; c < cols; c++) scale[c] = scale[c] > 0 ? scale[c] / 127 : 1;
  const q = new Int8Array(W.length);
  for (let j = 0; j < q.length; j++) q[j] = Math.max(-127, Math.min(127, Math.round(W[j] / scale[j % cols])));
  return { q, scale: scale.map(sig) };
}
const isMLP = model.arch === 'mlp';
const qz = quantise(isMLP ? model.W1 : model.W, isMLP ? model.H : L);
const langs = [...new Set([...data.rows, ...teacherRows].map((r) => r.lang))].sort();
const params = isMLP ? DIMS * model.H + model.H + model.H * L + L : DIMS * L + L;
const buildWeights = (bias) => ({
  ...(isMLP ? { arch: 'mlp', hidden: model.H } : {}),
  dims: DIMS,
  labels: LABELS,
  scale: qz.scale,
  ...(isMLP ? { b1: Array.from(model.b1, sig), w2: Array.from(model.W2, sig), b2: Array.from(model.b2, sig) } : { bias: Array.from(model.b, sig) }),
  meta: {
    params, bytes: 0,
    trainedOn: `${teacherRows.length} teacher-labelled and ${data.train.length} hand-written phrases (${langs.join(', ').toUpperCase()}), see model/teacher-clean.jsonl and model/corpus.jsonl`,
    nTrain: teacherRows.length + data.train.length, nTest: data.test.length, heldOutAccuracy: 0, macroF1: 0, langs, date: DATE || null
  },
  neutralBias: bias,
  w: Buffer.from(qz.q.buffer, qz.q.byteOffset, qz.q.byteLength).toString('base64')
});

const weights = buildWeights(BIAS);

// ---------- score v1 (the shipped weights) and v2 through the same runtime score() ----------
const v1Weights = require('../core/veto-tiny-weights.js').tinyWeights;
function readSrc(file) {
  return readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    .map((l) => { const [label, lang, ...rest] = l.split('|'); return { label, lang, text: rest.join('|') }; })
    .map((x) => { if (!LABELS.includes(x.label)) throw new Error(file + ': unknown label "' + x.label + '"'); return x; });   // a typo must not silently drop a test line
}
const key = (t) => tokens(t).join(' ');
const corpusKeys = new Set(data.all.map((r) => key(r.text)));
const challengeEx = readSrc(join(here, 'challenge-src.txt')).map((r) => ({ y: lab(r), r }));
const realAll = readSrc(join(here, 'real-src.txt'));
const realEx = realAll.filter((r) => !corpusKeys.has(key(r.text))).map((r) => ({ y: lab(r), r }));
// real2 (final test): also drop near-duplicates (word-set Jaccard >= 0.7) of any real-src line
const wordSet = (t) => new Set(tokens(t).filter((x) => /[\p{L}\p{N}]/u.test(x)));
const jaccard = (a, b) => { let i = 0; for (const x of a) if (b.has(x)) i++; return a.size + b.size - i ? i / (a.size + b.size - i) : 1; };
const realSets = realAll.map((r) => wordSet(r.text));
const real2File = join(here, 'real2-src.txt');
const real2All = existsSync(real2File) ? readSrc(real2File) : [];
const real2Ex = real2All.filter((r) => !corpusKeys.has(key(r.text)) && !realSets.some((w) => jaccard(wordSet(r.text), w) >= 0.7)).map((r) => ({ y: lab(r), r }));

function timePerPhrase(texts) {
  for (let i = 0; i < 300; i++) tiny.score(texts[i % texts.length]);
  const runs = [];
  for (let k = 0; k < 5; k++) {
    const s = process.hrtime.bigint();
    for (let i = 0; i < 1000; i++) tiny.score(texts[i % texts.length]);
    runs.push(Number(process.hrtime.bigint() - s) / 1e3 / 1000); // µs per phrase
  }
  return +runs.sort((a, b) => a - b)[2].toFixed(1);
}
function realStats(ex, pred) {
  const re = evaluate(pred, ex);
  const neu = ex.filter((e) => e.y === NEUTRAL), pr = ex.filter((e) => e.y !== NEUTRAL);
  return { ev: re, out: {
    n: re.n, accuracy: re.accuracy, macroF1: re.macroF1,
    falseAlarmsOnNeutral: { x: neu.filter((e) => pred(e) !== NEUTRAL).length, n: neu.length },
    pressureCaught: { x: pr.filter((e) => pred(e) !== NEUTRAL).length, n: pr.length },
    pressureCorrectLabel: { x: pr.filter((e) => pred(e) === e.y).length, n: pr.length }
  } };
}
function describe(W, bytes, opt = {}) {
  globalThis.Veto = { tinyWeights: W };
  const pred = (e) => LABELS.indexOf(tiny.score(e.r.text).label);
  const held = evaluate(pred, test);
  const sub = (f) => { const ex = test.filter(f); const ok = ex.filter((e) => pred(e) === e.y).length; return { n: ex.length, accuracy: ex.length ? r4(ok / ex.length) : null }; };
  const ch = evaluate(pred, challengeEx);
  const rs = realStats(realEx, pred), re = rs.ev;
  const r2 = opt.real2 ? realStats(real2Ex, pred) : null;
  const neutralPredicted = ch.confusion.reduce((s, row) => s + row[NEUTRAL], 0);
  const out = {
    params: W.meta.params, bytes,
    heldOut: {
      n: held.n, accuracy: held.accuracy, macroF1: held.macroF1,
      perClassF1: Object.fromEntries(LABELS.map((l) => [l, held.perClass[l].f1])),
      perLangAccuracy: Object.fromEntries(langs.map((l) => [l, sub((e) => e.r.lang === l).accuracy])),
      hardNegativeAccuracy: sub((e) => !!e.r.hard)
    },
    challenge: { n: ch.n, accuracy: ch.accuracy, macroF1: ch.macroF1, neutralPrecision: neutralPredicted ? r4(ch.confusion[NEUTRAL][NEUTRAL] / neutralPredicted) : null },
    real: rs.out,
    ...(r2 ? { real2: r2.out } : {}),
    ...(opt.timing === false ? {} : { usPerPhrase: timePerPhrase(data.rows.map((r) => r.text)) })
  };
  return { out, held, ch, re, r2: r2 && r2.ev, pred };
}
if (flag('bias-sweep')) { // real2 is never scored here
  // Choosing a bias from a table that also shows the held-out and challenge scores would let those sets steer the choice. Until the
  // configuration is frozen the sweep prints DEVELOPMENT metrics only (real-src = dev set); --after-freeze adds the held-out and challenge columns.
  const showTest = flag('after-freeze');
  console.log(`bias sweep for ${cfg.name}: one model on teacher + corpus-train, neutral logit + b at inference; real-src = DEV set` + (showTest ? ' (held-out and challenge shown: configuration frozen, do not pick a bias from them)' : '; held-out and challenge scores are not printed until the configuration is frozen (--after-freeze)') + '\n');
  console.log('b'.padStart(5) + (showTest ? 'held-out F1'.padStart(13) + 'challenge F1'.padStart(14) : '') + 'real F1'.padStart(10) + 'false alarms'.padStart(14) + 'pressure caught'.padStart(17) + 'real acc'.padStart(10));
  for (const b of BIASES) {
    const d = describe(buildWeights(b), 0, { timing: false });
    const r = d.out.real;
    console.log(String(b).padStart(5) + (showTest ? String(d.out.heldOut.macroF1).padStart(13) + String(d.out.challenge.macroF1).padStart(14) : '') + String(r.macroF1).padStart(10) + `${r.falseAlarmsOnNeutral.x}/${r.falseAlarmsOnNeutral.n}`.padStart(14) + `${r.pressureCaught.x}/${r.pressureCaught.n}`.padStart(17) + String(r.accuracy).padStart(10));
  }
  console.log(`\nnext: node model/train2.mjs --config=${cfg.name} --bias=<b> --date=${DATE || '2026-12-11'} --out=candidate`);
  process.exit(0);
}
const v1Bytes = statSync(CORE_WEIGHTS).size;
const d1 = describe(v1Weights, v1Bytes, { real2: true });

// v2: the weights file reports its own size and held-out numbers, so render, score, render again
function render() {
  const arch = isMLP ? `${DIMS} hashed buckets -> ${model.H} ReLU units -> ${L} classes` : `${DIMS} hashed buckets x ${L} classes`;
  return `/* Veto tiny brain weights (v2 candidate). Generated by model/train2.mjs, do not edit by hand.
 * ${weights.meta.trainedOn}. Held-out accuracy ${weights.meta.heldOutAccuracy}, macro-F1 ${weights.meta.macroF1}
 * on ${data.test.length} phrases the model never saw. ${arch}, int8 + per-${isMLP ? 'unit' : 'class'} scale.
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
let d2 = describe(weights, Buffer.byteLength(text, 'utf8'), { timing: false });
weights.meta.heldOutAccuracy = d2.held.accuracy;
weights.meta.macroF1 = d2.held.macroF1;
for (let i = 0; i < 6; i++) {
  text = render();
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes === weights.meta.bytes) break;
  weights.meta.bytes = bytes;
}
text = render();
const bytes2 = Buffer.byteLength(text, 'utf8');
d2 = describe(weights, bytes2, { real2: true });

mkdirSync(V2_DIR, { recursive: true });
writeFileSync(join(V2_DIR, 'veto-tiny-weights.js'), text);

const noTime = ({ usPerPhrase, ...rest }) => rest;
const majority = r4(test.filter((e) => e.y === NEUTRAL).length / test.length);
const byCount = (rows, f) => Object.fromEntries([...new Set(rows.map(f))].sort().map((k) => [k, rows.filter((r) => f(r) === k).length]));
const errs = (ev) => ev.errors.map((e) => ({ text: e.r.text, lang: e.r.lang, truth: e.r.label, predicted: LABELS[d2.pred(e)] }));
const metrics = {
  model: `${tiny.version}+${isMLP ? `mlp${model.H}` : 'lr'}`,
  date: DATE || null,
  task: 'single-phrase classification into 6 labels',
  labels: LABELS,
  arch: isMLP ? 'mlp' : 'lr',
  hidden: isMLP ? model.H : null,
  config: { name: cfg.name, l2: cfg.l2, teacherWeight: cfg.tw, ...(isMLP ? HP.mlp : HP.lr), batch: HP.batch, seed: HP.seed, classBalance: 'sqrt', optimizer: 'lazy (sparse) Adam, linear lr decay, L2 weight decay' },
  // top level = the candidate (v2), in the shape tiny.test.mjs reads
  accuracy: d2.held.accuracy,
  macroF1: d2.held.macroF1,
  heldOutAccuracy: d2.held.accuracy,
  confusion: { rows: 'true label', cols: 'predicted label', labels: LABELS, matrix: d2.held.confusion },
  perClass: d2.held.perClass,
  perLang: Object.fromEntries(langs.map((l) => [l, { n: test.filter((e) => e.r.lang === l).length, accuracy: d2.out.heldOut.perLangAccuracy[l] }])),
  hardNegativesInTest: d2.out.heldOut.hardNegativeAccuracy,
  majorityBaselineAccuracy: majority,
  challenge: { note: 'written after v1 was trained, never used for any choice', n: d2.ch.n, accuracy: d2.ch.accuracy, macroF1: d2.ch.macroF1, neutralPrecision: d2.out.challenge.neutralPrecision, errors: errs(d2.ch) },
  real: { note: 'model/real-src.txt, frozen before any v2 data or training; lines that tokenise like a corpus line are dropped', ...d2.out.real, errors: errs(d2.re) },
  real2: { note: 'model/real2-src.txt, the final test set: labelled before v2 was scored on it, scored once for the shipping decision; lines that tokenise like a corpus line or are near-duplicates (word Jaccard >= 0.7) of a real-src line are dropped', nLines: real2All.length, ...d2.out.real2, errors: errs(d2.r2) },
  bias: { neutralBias: BIAS, note: 'added to the neutral logit at inference; chosen on real-src (dev), never on real2' },
  floatModelAccuracy: floatHeld.accuracy,
  floatModelMacroF1: floatHeld.macroF1,
  n_corpus: data.all.length,
  n_after_dedupe: data.rows.length,
  n_duplicates_removed: data.dropped.length,
  n_label_conflicts_removed: data.conflicts.length,
  n_train: data.train.length,
  n_test: data.test.length,
  split: { method: 'stratified by label, seeded hash of the normalised text', seed: SPLIT_SEED, testFraction: TEST_FRAC },
  teacher: { used: teacherRows.length, weight: cfg.tw, byLabel: byCount(teacherRows, (r) => r.label), byLang: byCount(teacherRows, (r) => r.lang), hardNegatives: teacherRows.filter((r) => r.hard).length },
  hash: { realSrcSha256: sha(join(here, 'real-src.txt')), teacherCleanSha256: sha(teacherFile) },
  params, bytes: bytes2,
  nonzeroWeights: qz.q.reduce((s, x) => s + (x ? 1 : 0), 0),
  quantisation: isMLP ? 'first layer int8, one scale per hidden unit; hidden bias, output layer (H x 6) and output bias float' : 'int8 per-class symmetric scale; bias float',
  compare: { note: 'both scored through the same Veto.tiny.score()', v1: noTime(d1.out), v2: noTime(d2.out) },
  timing: { note: 'µs per phrase on the machine that ran train2.mjs (median of 5 x 1000 calls); varies between runs, everything else in this file is deterministic', v1: d1.out.usPerPhrase, v2: d2.out.usPerPhrase },
  testErrors: errs(d2.held)
};
if (!DATE) delete metrics.date;
writeFileSync(join(V2_DIR, 'metrics.json'), JSON.stringify(metrics, null, 2) + '\n');
globalThis.Veto = undefined;

const row = (n, a, b) => console.log(n.padEnd(34) + String(a).padStart(14) + String(b).padStart(14));
console.log(`\nconfig ${cfg.name}; teacher ${teacherRows.length} (weight ${cfg.tw}) + corpus-train ${data.train.length}; trained in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
console.log(''.padEnd(34) + 'v1'.padStart(14) + 'v2'.padStart(14));
const A = d1.out, B = d2.out;
row('params', A.params, B.params); row('weights file bytes', A.bytes, B.bytes); row('µs per phrase', A.usPerPhrase, B.usPerPhrase);
row('held-out accuracy', A.heldOut.accuracy, B.heldOut.accuracy); row('held-out macro-F1', A.heldOut.macroF1, B.heldOut.macroF1);
row('held-out hard-negative acc', A.heldOut.hardNegativeAccuracy.accuracy, B.heldOut.hardNegativeAccuracy.accuracy);
for (const l of LABELS) row(`  F1 ${l}`, A.heldOut.perClassF1[l], B.heldOut.perClassF1[l]);
for (const l of langs) row(`  acc ${l}`, A.heldOut.perLangAccuracy[l], B.heldOut.perLangAccuracy[l]);
row(`challenge acc (n=${A.challenge.n})`, A.challenge.accuracy, B.challenge.accuracy); row('challenge macro-F1', A.challenge.macroF1, B.challenge.macroF1);
row('challenge neutral precision', A.challenge.neutralPrecision, B.challenge.neutralPrecision);
row(`real acc (n=${A.real.n})`, A.real.accuracy, B.real.accuracy); row('real macro-F1', A.real.macroF1, B.real.macroF1);
const xn = (o) => `${o.x}/${o.n}`;
row('real false alarms on neutral', xn(A.real.falseAlarmsOnNeutral), xn(B.real.falseAlarmsOnNeutral));
row(`real2 acc (n=${A.real2.n})`, A.real2.accuracy, B.real2.accuracy); row('real2 macro-F1', A.real2.macroF1, B.real2.macroF1);
row('real2 false alarms on neutral', xn(A.real2.falseAlarmsOnNeutral), xn(B.real2.falseAlarmsOnNeutral)); row('real2 pressure caught', xn(A.real2.pressureCaught), xn(B.real2.pressureCaught));
row('real pressure caught', xn(A.real.pressureCaught), xn(B.real.pressureCaught));
row('real pressure, right label', xn(A.real.pressureCorrectLabel), xn(B.real.pressureCorrectLabel));
console.log(`float model held-out acc ${floatHeld.accuracy} vs int8 ${B.heldOut.accuracy}`);
console.log('wrote model/v2/veto-tiny-weights.js and model/v2/metrics.json (core/veto-tiny-weights.js and model/metrics.json untouched)');
