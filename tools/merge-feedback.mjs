#!/usr/bin/env node
/* Merge exported feedback files into test cases. Node built-ins only; reads files, writes one file, no network.

   node tools/merge-feedback.mjs <export.json | folder> [more files or folders] [--out data/feedback-cases.json] [--dry-run]

   Input: files written by the extension's "Export feedback" button ({ schema: 'veto-feedback/1', extVersion, exported, entries }).
   A folder is read for every *.json file in it (not in sub-folders); files with another schema are skipped and named.
   Output (default data/feedback-cases.json, always rebuilt from the inputs, so running it twice gives the same file):
     { schema: 'veto-feedback-cases/1', cases: [...] } with cases shaped like data/real-wording.js:
       { id, split, source: 'feedback', sector, pattern, lang, claim, terms, termsSource, buttons, expect }
     - a miss ("Veto missed a trick") becomes a case whose claim is the selected wording and whose expect.codes come from
       the kind the person chose (P1..P8, scam), or any finding when they chose nothing or "other";
     - a false alarm ("Not a trick here") becomes an honest case: { clean: true, notCodes: [the code that was wrong] },
       judged by test/feedback.test.mjs.
     split: 'tune' (70%) or 'held' (30%), decided by a hash of the registrable domain of the page (digits normalised), so every
       note from one site, and every near-copy of its wording, lands in the same half.
   WHAT THIS IS: a regression backlog (things teammates hit, kept so they do not come back). It is NOT a recall measure:
       people report what annoyed them or what they happened to notice, so the misses are a biased sample.
   The cases carry no host name. A quote can still name a company: read data/feedback-cases.json before it goes in public
   material (Art. 12: no brand names). The file is not wired into the existing test floors. */
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const require = createRequire(import.meta.url);
const core = require(join(ROOT, 'core/veto-core.js'));

export const IN_SCHEMA = 'veto-feedback/1';
export const OUT_SCHEMA = 'veto-feedback-cases/1';
export const DEFAULT_OUT = join(ROOT, 'data', 'feedback-cases.json');
const GAP_KINDS = ['min_term', 'cancel_fee', 'auto_renew', 'notice_period', 'hidden_fee', 'free_trial_converts', 'cancel_channel', 'price_change', 'billed_upfront'];

// The extension's own scrubber, run again here: a file edited by hand, or written by an older version, is cleaned too.
const sandbox = { Veto: { ext: {} } };
vm.runInNewContext(readFileSync(join(ROOT, 'extension/lib/feedback.js'), 'utf8'), sandbox);
const FB = sandbox.Veto.ext.feedback;

// P-code (or 'scam') -> the finding codes that count as "Veto saw it".
export function codesForKind(kind) {
  const all = Object.keys(core.CODES);
  if (/^P[1-8]$/.test(kind)) return all.filter((c) => core.CODES[c].p === kind);
  if (kind === 'scam') return all.filter((c) => core.CODES[c].stake === 'safety');
  return all;   // 'other' or nothing chosen: any finding at all
}

const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
const sha = (s) => createHash('sha256').update(s).digest('hex');
// The site a note comes from: the registrable domain (the extension's own rule), digits normalised so shop1.example and shop2.example match.
export const siteOf = (host) => FB.registrable(String(host || '').toLowerCase().replace(/^www\./, '')).replace(/\d/g, '0');
// 70% tune, 30% held, from the site only (not the wording, the order of files or the date): same-site templates never straddle the split.
export function splitOf(host) { return parseInt(sha(siteOf(host)).slice(0, 8), 16) % 10 < 7 ? 'tune' : 'held'; }
export const PURPOSE = 'regression backlog from teammates\' own notes; not a recall measure (people report what they notice, so misses are a biased sample)';

export function toCase(e) {
  const quote = e.quote;
  if (e.type === 'missed') {
    const known = /^P[1-8]$/.test(e.kind) || e.kind === 'scam';
    const expect = { codes: codesForKind(e.kind) };
    if (e.kind === 'P2' || e.kind === 'P5') expect.gaps = GAP_KINDS;
    return { id: 'fb-miss-' + sha('missed|' + e.kind + '|' + norm(quote)).slice(0, 8), split: splitOf(e.host), source: 'feedback',
      sector: 'feedback', pattern: /^P[1-8]$/.test(e.kind) ? e.kind : '', lang: e.lang || 'en', claim: quote, terms: null,
      kindKnown: known, expect };
  }
  const expect = { clean: true, notCodes: [e.code] };
  return { id: 'fb-ok-' + sha('false_alarm|' + e.code + '|' + norm(quote)).slice(0, 8), split: splitOf(e.host), source: 'feedback',
    sector: 'feedback', pattern: e.pattern || '', lang: e.lang || 'en', claim: quote, terms: null, expect };
}

function filesOf(inputs) {
  const out = [];
  for (const p of inputs) {
    const abs = resolve(p);
    if (!existsSync(abs)) throw new Error('not found: ' + p);
    if (statSync(abs).isDirectory()) {
      for (const f of readdirSync(abs).sort()) if (extname(f).toLowerCase() === '.json') out.push(join(abs, f));
    } else out.push(abs);
  }
  return out;
}

// Read the files; return the valid, scrubbed, de-duplicated entries and what was dropped.
export function readEntries(inputs) {
  const stats = { files: 0, skippedFiles: [], entries: 0, invalid: 0, duplicates: 0 };
  const seen = new Set(), list = [];
  for (const f of filesOf(inputs)) {
    let doc;
    try { doc = JSON.parse(readFileSync(f, 'utf8')); } catch (err) { stats.skippedFiles.push(f + ' (not JSON)'); continue; }
    if (!doc || doc.schema !== IN_SCHEMA || !Array.isArray(doc.entries)) { stats.skippedFiles.push(f + ' (not a ' + IN_SCHEMA + ' file)'); continue; }
    stats.files++;
    for (const raw of doc.entries) {
      stats.entries++;
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(raw && raw.date)) ? raw.date : '';
      const e = FB.clean(raw, { date, version: String((raw && raw.extVersion) || '') });
      if (!e || !e.quote || !date || (e.type === 'missed' && e.quote.length < 3)) { stats.invalid++; continue; }
      const key = [e.type, e.type === 'missed' ? e.kind : e.code, norm(e.quote)].join('|');   // the same wording from two people is one case
      if (seen.has(key)) { stats.duplicates++; continue; }
      seen.add(key);
      list.push(e);
    }
  }
  return { entries: list, stats };
}

export function merge(inputs) {
  const { entries, stats } = readEntries(inputs);
  const cases = entries.map(toCase).sort((a, b) => (a.id < b.id ? -1 : 1));
  const tally = (xs, f) => xs.reduce((m, x) => { const k = f(x) || '(none)'; m[k] = (m[k] || 0) + 1; return m; }, {});
  const summary = {
    files: stats.files, entriesRead: stats.entries, invalid: stats.invalid, duplicates: stats.duplicates, cases: cases.length,
    byType: tally(entries, (e) => e.type),
    byLang: tally(entries, (e) => e.lang),
    falseAlarmsByCode: tally(entries.filter((e) => e.type === 'false_alarm'), (e) => e.code),
    missesByKind: tally(entries.filter((e) => e.type === 'missed'), (e) => e.kind),
    foundOnMissedPages: tally(entries.filter((e) => e.type === 'missed').flatMap((e) => e.found.map((c) => ({ c }))), (x) => x.c),
    bySplit: tally(cases, (c) => c.split),
    skippedFiles: stats.skippedFiles
  };
  summary.purpose = PURPOSE;
  return { doc: { schema: OUT_SCHEMA, purpose: PURPOSE, cases }, summary };
}

function printSummary(s, out, dry) {
  const line = (title, m) => console.log('  ' + title.padEnd(26) + (Object.keys(m).length ? Object.entries(m).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([k, v]) => k + ' ' + v).join(', ') : '-'));
  console.log('Veto feedback merge: a REGRESSION BACKLOG, not a recall measure (' + s.purpose + ')');
  console.log('  files read                ' + s.files + (s.skippedFiles.length ? ' (skipped: ' + s.skippedFiles.join('; ') + ')' : ''));
  console.log('  entries                   ' + s.entriesRead + ' read, ' + s.invalid + ' invalid, ' + s.duplicates + ' duplicates, ' + s.cases + ' cases');
  line('by type', s.byType);
  line('by language', s.byLang);
  line('false alarms by code', s.falseAlarmsByCode);
  line('misses by chosen kind', s.missesByKind);
  line('codes Veto found there', s.foundOnMissedPages);
  line('split (by site)', s.bySplit);
  console.log(dry ? '  dry run: nothing written' : '  wrote ' + out);
  if (s.cases && !dry) console.log('  Read the quotes for company names before any of this goes in public material.');
}

const isMain = !!process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) {
  const args = process.argv.slice(2), inputs = [];
  let out = DEFAULT_OUT, dry = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out') out = resolve(args[++i] || '');
    else if (args[i] === '--dry-run') dry = true;
    else if (args[i].startsWith('--')) { console.error('unknown option ' + args[i]); process.exit(2); }
    else inputs.push(args[i]);
  }
  if (!inputs.length) { console.error('usage: node tools/merge-feedback.mjs <export.json | folder> [...] [--out file] [--dry-run]'); process.exit(2); }
  try {
    const { doc, summary } = merge(inputs);
    if (!dry) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify(doc, null, 2) + '\n'); }
    printSummary(summary, out, dry);
  } catch (err) { console.error(String(err.message || err)); process.exit(1); }
}
