// Cleans the teacher data: model/teacher/*.jsonl -> model/teacher-clean.jsonl (+ a report on stdout).
//
//   node model/clean-teacher.mjs
//
// Reasons a line is dropped (each line is counted under the FIRST reason that applies, in this order):
//   schema        invalid JSON, label not one of the 6, lang not en/nl/fr/de, empty text, > 300 chars
//   empty         the text has no tokens (only symbols or emoji)
//   brand         contains a real brand name (whole word, case-insensitive)
//   scene         shares 3+ words verbatim with the demo scenes (the test/tiny.test.mjs rule, plus any 3 words in a row)
//   dup-corpus    tokenises identically to a line of corpus.jsonl (any line, train or held-out)
//   near-eval     word-set Jaccard >= 0.7 with an evaluation phrase (corpus held-out split, challenge set, real set, real set 2)
//   conflict      the same tokens appear in teacher data under different labels (all copies dropped)
//   dup-teacher   exact duplicate, or tokenises identically to an earlier kept teacher line
// The output order is deterministic: files by name, lines in file order.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { LABELS, loadCorpus, prepare } from './split.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { tiny } = require('../core/veto-tiny.js');
const { tokens } = tiny._internal;

const LANGS = ['en', 'nl', 'fr', 'de'];
const MAX_LEN = 300;
const JACCARD = 0.7;
const BRANDS = ['amazon', 'bol', 'temu', 'ryanair', 'booking', 'netflix', 'disney', 'spotify', 'youtube', 'tiktok', 'instagram', 'snapchat', 'whatsapp', 'roblox', 'fortnite', 'minecraft', 'apple', 'google', 'paypal', 'bpost', 'postnl', 'dhl', 'ing', 'kbc', 'belfius', 'itsme', 'proximus', 'telenet', 'zalando', 'shein', 'uber', 'deliveroo', 'playstation', 'xbox', 'nintendo', 'steam', 'discord', 'twitch', 'duolingo', 'adobe', 'basic-fit'];
const BRAND_RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${BRANDS.map((b) => b).join('|')})(?![\\p{L}\\p{N}])`, 'iu');
const HAS_LETTER = /\p{L}/u;

const key = (text) => tokens(text).join(' ');
const wordSet = (text) => new Set(tokens(text).filter((t) => /[\p{L}\p{N}]/u.test(t)));
function jaccard(a, b) {
  if (!a.size && !b.size) return 1;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

// ---------- evaluation phrases ----------
function readSrc(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    .map((l) => { const [label, lang, ...rest] = l.split('|'); return { label, lang, text: rest.join('|') }; })
    .filter((x) => LABELS.includes(x.label));
}
const prep = prepare();
const evalTexts = [
  ...prep.test.map((r) => r.text),
  ...readSrc(join(here, 'challenge-src.txt')).map((r) => r.text),
  ...readSrc(join(here, 'real-src.txt')).map((r) => r.text),
  ...readSrc(join(here, 'real2-src.txt')).map((r) => r.text)
];
const evalSets = evalTexts.map(wordSet).filter((s) => s.size);
const corpusKeys = new Map();
for (const r of loadCorpus()) corpusKeys.set(key(r.text), r.label);

// ---------- scene text (same construction as test/tiny.test.mjs) ----------
function sceneText() {
  const dir = join(here, '..', 'scenes');
  let files = [];
  try { files = readdirSync(dir).filter((f) => f.endsWith('.js')); } catch { return ''; }
  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of files) { try { vm.runInContext(readFileSync(join(dir, f), 'utf8'), ctx, { filename: f }); } catch { /* skip */ } }
  const out = [];
  for (const s of (ctx.Veto && ctx.Veto.scenes) || []) {
    for (const lang of ['en', 'nl', 'fr']) {
      try { out.push(' ' + tokens(String(s.html({ lang })).replace(/<[^>]*>/g, ' ')).join(' ') + ' '); } catch { /* no html for this lang */ }
    }
  }
  return out.join('\n');
}
const SCENES = sceneText();
function sceneOverlap(text) {
  const t = tokens(text);
  if (t.filter((x) => HAS_LETTER.test(x)).length >= 3 && SCENES.includes(' ' + t.join(' ') + ' ')) return true; // the test's rule
  for (let i = 0; i + 3 <= t.length; i++) {
    if (HAS_LETTER.test(t[i]) && HAS_LETTER.test(t[i + 1]) && HAS_LETTER.test(t[i + 2]) && SCENES.includes(' ' + t[i] + ' ' + t[i + 1] + ' ' + t[i + 2] + ' ')) return true;
  }
  return false;
}

// ---------- read ----------
const dir = join(here, 'teacher');
const files = readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort();
const counts = { read: 0, schema: 0, empty: 0, brand: 0, scene: 0, 'dup-corpus': 0, 'near-eval': 0, conflict: 0, 'dup-teacher': 0 };
const examples = {};
const note = (reason, text) => { counts[reason]++; (examples[reason] = examples[reason] || []).length < 3 && examples[reason].push(text); };

let survivors = [];
for (const f of files) {
  const lines = readFileSync(join(dir, f), 'utf8').split(/\r?\n/);
  for (const line of lines) {
    if (!line.trim()) continue;
    counts.read++;
    let o;
    try { o = JSON.parse(line); } catch { note('schema', line.slice(0, 60)); continue; }
    if (!o || typeof o !== 'object' || typeof o.text !== 'string' || !LABELS.includes(o.label) || !LANGS.includes(o.lang)) { note('schema', line.slice(0, 60)); continue; }
    const text = o.text.trim();
    if (!text || text.length > MAX_LEN) { note('schema', line.slice(0, 60)); continue; }
    const k = key(text);
    if (!k) { note('empty', text); continue; }
    if (BRAND_RE.test(text)) { note('brand', text); continue; }
    if (sceneOverlap(text)) { note('scene', text); continue; }
    if (corpusKeys.has(k)) { note('dup-corpus', text); continue; }
    const ws = wordSet(text);
    if (evalSets.some((e) => jaccard(ws, e) >= JACCARD)) { note('near-eval', text); continue; }
    survivors.push({ text, label: o.label, lang: o.lang, hard: o.hard === true && o.label === 'neutral', k });
  }
}

// duplicates inside the teacher data
const groups = new Map();
for (const s of survivors) { if (!groups.has(s.k)) groups.set(s.k, []); groups.get(s.k).push(s); }
const kept = [];
for (const g of groups.values()) {
  if (new Set(g.map((x) => x.label)).size > 1) { g.forEach((x) => note('conflict', x.text)); continue; }
  for (let i = 1; i < g.length; i++) note('dup-teacher', g[i].text);
}
const keepSet = new Set();
for (const g of groups.values()) if (new Set(g.map((x) => x.label)).size === 1) keepSet.add(g[0]);
for (const s of survivors) if (keepSet.has(s)) kept.push({ text: s.text, label: s.label, lang: s.lang, hard: s.hard });

const out = kept.map((x) => JSON.stringify(x)).join('\n') + (kept.length ? '\n' : '');
writeFileSync(join(here, 'teacher-clean.jsonl'), out);

// ---------- report ----------
console.log(`teacher files ${files.length}, lines read ${counts.read}, kept ${kept.length}`);
for (const r of Object.keys(counts).filter((x) => x !== 'read')) {
  console.log(`  dropped ${r.padEnd(12)} ${String(counts[r]).padStart(5)}${examples[r] ? '   e.g. ' + examples[r].map((t) => JSON.stringify(t.slice(0, 50))).join(' | ') : ''}`);
}
console.log('\nkept, label x lang');
console.log('label'.padEnd(20) + LANGS.map((l) => l.padStart(6)).join('') + 'total'.padStart(7) + 'hard'.padStart(6));
const tot = Object.fromEntries(LANGS.map((l) => [l, 0]));
for (const lab of LABELS) {
  const row = LANGS.map((l) => kept.filter((x) => x.label === lab && x.lang === l).length);
  row.forEach((n, i) => (tot[LANGS[i]] += n));
  console.log(lab.padEnd(20) + row.map((n) => String(n).padStart(6)).join('') + String(row.reduce((a, b) => a + b, 0)).padStart(7) + String(kept.filter((x) => x.label === lab && x.hard).length).padStart(6));
}
console.log('total'.padEnd(20) + LANGS.map((l) => String(tot[l]).padStart(6)).join('') + String(kept.length).padStart(7) + String(kept.filter((x) => x.hard).length).padStart(6));
console.log(`\nsha256 ${createHash('sha256').update(out).digest('hex')}`);
