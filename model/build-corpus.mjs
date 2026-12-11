// Builds model/corpus.jsonl from the human-editable sources in model/corpus-src/<label>.txt.
// Source line format: "lang|text", where lang may carry flags: "*" = adapted from wording seen in our
// audit notes (source "audit-inspired"), "!" = hard negative (neutral text that shares words with a class).
// Usage: node model/build-corpus.mjs
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const LABELS = ['urgency', 'scarcity', 'confirmshaming', 'reassurance_claim', 'coercion', 'neutral'];
const LANGS = new Set(['en', 'nl', 'fr', 'de']);

const rows = [];
const seen = new Map();
const problems = [];
for (const label of LABELS) {
  const file = join(here, 'corpus-src', label + '.txt');
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  let n = 0;
  lines.forEach((line, i) => {
    const t = line.trim();
    if (!t || t.startsWith('#')) return;
    const bar = t.indexOf('|');
    if (bar < 0) { problems.push(`${label}.txt:${i + 1} no "|"`); return; }
    const head = t.slice(0, bar).trim();
    const text = t.slice(bar + 1).trim();
    const lang = head.replace(/[*!]/g, '');
    if (!LANGS.has(lang)) { problems.push(`${label}.txt:${i + 1} unknown lang "${lang}"`); return; }
    if (!text) { problems.push(`${label}.txt:${i + 1} empty text`); return; }
    const key = text.toLowerCase();
    if (seen.has(key)) { problems.push(`${label}.txt:${i + 1} exact duplicate of ${seen.get(key)}`); return; }
    n++;
    const id = `${label.slice(0, 3)}-${lang}-${String(n).padStart(3, '0')}`;
    seen.set(key, id);
    const row = { id, text, label, lang, source: head.includes('*') ? 'audit-inspired' : 'handwritten' };
    if (head.includes('!')) row.hard = true;
    rows.push(row);
  });
}

writeFileSync(join(here, 'corpus.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
const by = (k) => rows.reduce((a, r) => (a[r[k]] = (a[r[k]] || 0) + 1, a), {});
console.log(`corpus.jsonl: ${rows.length} rows`);
console.log('by label ', by('label'));
console.log('by lang  ', by('lang'));
console.log('by source', by('source'));
console.log('hard negatives', rows.filter(r => r.hard).length);
if (problems.length) { console.log('skipped:\n  ' + problems.join('\n  ')); }
