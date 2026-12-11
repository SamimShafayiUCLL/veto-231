// Deterministic corpus handling shared by model/train.mjs and test/tiny.test.mjs:
// load -> dedupe on the normalised form -> stratified 80/20 split by a seeded hash.
// The split depends only on each phrase's own text, so adding new phrases never reshuffles old ones.
import { readFileSync } from 'node:fs';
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

export function split(rows, seed = SPLIT_SEED, testFrac = TEST_FRAC) {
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

export function prepare() {
  const all = loadCorpus();
  const d = dedupe(all);
  const s = split(d.rows);
  return { all, ...d, ...s };
}
