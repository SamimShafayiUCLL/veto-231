// Deterministic corpus handling shared by model/train.mjs and test/tiny.test.mjs:
// load -> dedupe on the normalised form -> stratified 80/20 split by a seeded hash.
// Membership of every phrase in the shipped split is frozen in split-frozen.json (written once from the rank-based
// split the v1 model was trained on). A phrase not in that file goes by a fixed hash threshold, so adding phrases
// never moves an old phrase between train and test. (The rank-based rule alone did not guarantee that.)
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { tiny } = require('../core/veto-tiny.js');
const { tokens, hashStr } = tiny._internal;

export const LABELS = ['urgency', 'scarcity', 'confirmshaming', 'reassurance_claim', 'coercion', 'neutral'];
export const SPLIT_SEED = 20261210;
export const TEST_FRAC = 0.2;

export function loadCorpus(file = join(here, 'corpus.jsonl')) {
  return readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
}

// Two phrases that tokenise identically ("Only 2 left" / "Only 3 left": digits become 0) are one
// example. Keep the first; if the copies disagree on the label, drop all of them.
export function dedupe(rows) {
  const groups = new Map();
  for (const r of rows) {
    const key = tokens(r.text).join(' ');
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const kept = [], dropped = [], conflicts = [];
  for (const g of groups.values()) {
    const labels = new Set(g.map((r) => r.label));
    if (labels.size > 1) { conflicts.push(...g); continue; }
    kept.push(g[0]);
    dropped.push(...g.slice(1));
  }
  return { rows: kept, dropped, conflicts };
}

const FROZEN_FILE = join(here, 'split-frozen.json');
function rankSplit(rows, seed, testFrac) {
  const train = [], test = [];
  for (const label of LABELS) {
    const cls = rows.filter((r) => r.label === label)
      .map((r) => ({ r, h: hashStr(seed, tokens(r.text).join(' ')) }))
      .sort((a, b) => a.h - b.h || (a.r.id < b.r.id ? -1 : 1));
    const nTest = Math.round(cls.length * testFrac);
    cls.forEach((x, i) => (i < nTest ? test : train).push(x.r));
  }
  return { train, test };
}
export function split(rows, seed = SPLIT_SEED, testFrac = TEST_FRAC) {
  if (!existsSync(FROZEN_FILE) || seed !== SPLIT_SEED || testFrac !== TEST_FRAC) return rankSplit(rows, seed, testFrac);
  const frozen = JSON.parse(readFileSync(FROZEN_FILE, 'utf8'));
  const inTest = new Set(frozen.test), inTrain = new Set(frozen.train);
  const train = [], test = [];
  // same order as the rank split (label, then hash, then id), so retraining stays byte-identical
  const ordered = rows.map((r) => ({ r, li: LABELS.indexOf(r.label), h: hashStr(seed, tokens(r.text).join(' ')) }))
    .filter((x) => x.li >= 0)
    .sort((a, b) => a.li - b.li || a.h - b.h || (a.r.id < b.r.id ? -1 : 1)).map((x) => x.r);
  for (const r of ordered) {
    const k = tokens(r.text).join(' ');
    if (inTest.has(k)) test.push(r);
    else if (inTrain.has(k)) train.push(r);
    else (hashStr(seed, k) / 4294967296 < testFrac ? test : train).push(r);   // new phrase: fixed threshold, never rank
  }
  return { train, test };
}
/** Write split-frozen.json from the rank-based split (run once; the v1 model was trained on exactly this split). */
export function freeze() {
  const d = dedupe(loadCorpus());
  const s = rankSplit(d.rows, SPLIT_SEED, TEST_FRAC);
  const key = (r) => tokens(r.text).join(' ');
  writeFileSync(FROZEN_FILE, JSON.stringify({ seed: SPLIT_SEED, testFrac: TEST_FRAC, test: s.test.map(key).sort(), train: s.train.map(key).sort() }) + '\n');
  return { test: s.test.length, train: s.train.length };
}

export function prepare() {
  const all = loadCorpus();
  const d = dedupe(all);
  const s = split(d.rows);
  return { all, ...d, ...s };
}
