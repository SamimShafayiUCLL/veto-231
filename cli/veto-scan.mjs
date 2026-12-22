#!/usr/bin/env node
// veto-scan: scan built HTML pages for dark patterns with the Veto core engine.
// No dependencies, no network. Node 18+ (tested on Node 24).
//
//   node cli/veto-scan.mjs <file-or-dir...> [--format text|json|md] [--fail-on flag|pause|high] [--lang en|nl|fr|de] [--minor] [--platform]
//                          [--country <code>] [--no-color] [--label [--business <name>]] [--verify-label <label.json>]
//
// Exit codes: 0 = scanned, threshold not reached; 1 = threshold reached or a published label does not match the page;
//             2 = usage error, or a file could not be scanned or read; 3 = --verify-label: some claims could not be confirmed.

import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const CORE_DIR = process.env.VETO_CORE_DIR ? path.resolve(process.env.VETO_CORE_DIR) : path.join(HERE, '..', 'core');
const KIT_FILE = path.join(HERE, '..', 'app', 'scan.js');
const TOOL_VERSION = '1.0.0';
const MAX_BYTES = 10 * 1024 * 1024;
const LABEL_SUFFIX = '.veto-label';
const SKIP_DIRS = new Set(['node_modules', '.git', '.hg', '.svn', '.next', '.cache', 'coverage']);
const FORMATS = ['text', 'json', 'md'];
const FAIL_ON = ['flag', 'pause', 'high'];
const LANGS = ['en', 'nl', 'fr', 'de'];

const HELP = `veto-scan ${TOOL_VERSION}: find dark patterns in HTML pages before your customers do.

Usage
  node cli/veto-scan.mjs <file-or-dir...> [options]

Scans every .html and .htm file it is given, recursing into folders
(node_modules and dot folders are skipped). Nothing is uploaded; the
pages are read as text and never executed.

Options
  -f, --format <text|json|md>   output format (default: text)
      --fail-on <flag|pause|high>
                                exit with code 1 when any page reaches it:
                                  flag   any finding or truth gap
                                  pause  a person would get a pause before paying
                                  high   the pressure level is high
                                (default: never fail, report only)
  -l, --lang <en|nl|fr|de>      language of finding titles and explanations (default: en)
      --minor                   the audience includes children (adds UCPD Annex I point 28)
      --platform                the pages are part of an online platform, such as a marketplace, social
                                network or app store (adds DSA Art. 25)
      --country <code>          two-letter country, such as AT or BE: names that country's scam desk and,
                                where Veto has them, adds its national articles (default: EU acts only)
      --no-color                plain text output (also honours NO_COLOR)
      --label                   write a Commitment Label next to each page:
                                <page>.veto-label.json (schema veto-commitment-label/0.1,
                                publish it at /.well-known/veto-label.json) and
                                <page>.veto-label.html (printable card, --lang sets its language)
      --business <name>         business name printed on the label
      --verify-label <file>     check a published label (JSON) against every page scanned;
                                exit code 1 when a line on the label does not match the page,
                                exit code 3 when it matches but some claim cannot be confirmed
  -h, --help                    show this help
  -v, --version                 show versions

Exit codes
  0  scanned; threshold not reached (or no --fail-on), label (if any) matches and is fully confirmed
  1  at least one page reached the --fail-on threshold, or --verify-label found a mismatch
  2  usage error, no HTML found, a file could not be scanned, the label file is not valid, or a page is
     "not readable": empty, binary, an app shell, without visible content or in a language Veto cannot read. No label is written for it
     and no label is confirmed against it
  3  --verify-label: nothing on the pages contradicts the label, but some of its claims cannot be
     confirmed from them (unverifiable). Not a match: it is listed per claim. A mismatch (1) or an
     error (2) in the same run takes precedence

Examples
  node cli/veto-scan.mjs cli/examples
  node cli/veto-scan.mjs ./dist --fail-on high
  node cli/veto-scan.mjs ./dist --format md --lang nl >> "$GITHUB_STEP_SUMMARY"
  node cli/veto-scan.mjs checkout.html --format json > veto.json
  node cli/veto-scan.mjs plan.html --label --business "Your brand" --lang nl
  node cli/veto-scan.mjs plan.html --verify-label public/.well-known/veto-label.json

This is not legal advice. Rule references show where a finding may
conflict with EU law (directives as put into national law in your
country); check with counsel.
`;

class UsageError extends Error {}

// ---------------------------------------------------------------- arguments
export function parseArgs(argv) {
  const o = { format: 'text', failOn: null, lang: 'en', minor: false, platform: false, country: null, color: null, help: false, version: false, label: false, business: null, verifyLabel: null, paths: [] };
  const takeValue = (flag, inline, i) => {
    if (inline !== undefined) return [inline, i];
    const v = argv[i + 1];
    if (v === undefined || (v.startsWith('-') && v.length > 1)) throw new UsageError(`${flag} needs a value`);
    return [v, i + 1];
  };
  let onlyPaths = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (onlyPaths || a === '-' || !a.startsWith('-')) { if (a === '-') throw new UsageError('reading from stdin is not supported; pass a file or folder'); o.paths.push(a); continue; }
    if (a === '--') { onlyPaths = true; continue; }
    const eq = a.indexOf('=');
    const flag = a.startsWith('--') && eq > 0 ? a.slice(0, eq) : a;
    const inline = a.startsWith('--') && eq > 0 ? a.slice(eq + 1) : undefined;
    let v;
    switch (flag) {
      case '-h': case '--help': o.help = true; break;
      case '-v': case '--version': o.version = true; break;
      case '--minor': o.minor = true; break;
      case '--platform': o.platform = true; break;
      case '--country':
        [v, i] = takeValue(flag, inline, i);
        if (!/^[a-z]{2}$/i.test(v)) throw new UsageError(`--country must be a two-letter country code (got "${v}")`);
        o.country = v.toUpperCase(); break;
      case '--no-color': o.color = false; break;
      case '--color': o.color = true; break;
      case '--label': o.label = true; break;
      case '--business':
        [v, i] = takeValue(flag, inline, i); o.business = v.trim() || null; break;
      case '--verify-label':
        [v, i] = takeValue(flag, inline, i); o.verifyLabel = v; break;
      case '-f': case '--format':
        [v, i] = takeValue(flag, inline, i); v = v.toLowerCase();
        if (v === 'markdown') v = 'md';
        if (!FORMATS.includes(v)) throw new UsageError(`--format must be one of ${FORMATS.join(', ')} (got "${v}")`);
        o.format = v; break;
      case '--fail-on':
        [v, i] = takeValue(flag, inline, i); v = v.toLowerCase();
        if (v === 'none') { o.failOn = null; break; }
        if (!FAIL_ON.includes(v)) throw new UsageError(`--fail-on must be one of ${FAIL_ON.join(', ')} (got "${v}")`);
        o.failOn = v; break;
      case '-l': case '--lang':
        [v, i] = takeValue(flag, inline, i); v = v.toLowerCase();
        if (!LANGS.includes(v)) throw new UsageError(`--lang must be one of ${LANGS.join(', ')} (got "${v}")`);
        o.lang = v; break;
      default:
        throw new UsageError(`unknown option ${a}`);
    }
  }
  return o;
}

// ---------------------------------------------------------------- files
function isHtml(p) { return /\.html?$/i.test(p) && !/\.veto-label\.html?$/i.test(p); }

export function collectFiles(inputs, cwd = process.cwd()) {
  const seen = new Set();
  const files = [];
  const add = (abs) => { const key = process.platform === 'win32' ? abs.toLowerCase() : abs; if (!seen.has(key)) { seen.add(key); files.push(abs); } };
  const walk = (dir, depth) => {
    if (depth > 40) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { throw new UsageError(`cannot read folder ${dir}: ${e.code || e.message}`); }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const d of entries) {
      const abs = path.join(dir, d.name);
      if (d.isDirectory()) { if (!SKIP_DIRS.has(d.name) && !d.name.startsWith('.')) walk(abs, depth + 1); }
      else if (d.isFile() && isHtml(d.name)) add(abs);
      else if (d.isSymbolicLink() && isHtml(d.name)) { try { if (fs.statSync(abs).isFile()) add(abs); } catch { /* dangling link */ } }
      // symlinked folders are not followed, so a link loop cannot hang the scan
    }
  };
  for (const input of inputs) {
    const abs = path.resolve(cwd, input);
    let st;
    try { st = fs.statSync(abs); } catch (e) { throw new UsageError(`no such file or folder: ${input}`); }
    if (st.isDirectory()) walk(abs, 0);
    else if (st.isFile()) { if (!isHtml(abs)) throw new UsageError(`not an .html or .htm file: ${input}`); add(abs); }
    else throw new UsageError(`not a file or folder: ${input}`);
  }
  return files;
}

// ---------------------------------------------------------------- character set
// windows-1252 for the bytes 0x80 to 0x9F; the rest is the same as Latin-1. Written out: some Node versions decode it as Latin-1.
const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
const from1252 = (buf) => buf.toString('latin1').replace(/[\x80-\x9f]/g, (c) => CP1252[c.charCodeAt(0) - 0x80]);
const utf16be = (buf) => Buffer.from(buf.subarray(0, buf.length - (buf.length % 2))).swap16().toString('utf16le');

// The charset a page declares, by <meta charset> or <meta http-equiv="Content-Type">, or ''.
function declaredCharset(head) {
  for (const tag of head.replace(/<!--[\s\S]*?(?:-->|$)/g, '').match(/<meta\b[^>]*>/gi) || []) {
    if (/\bcontent\s*=/i.test(tag) && !/http-equiv\s*=\s*["']?\s*content-type/i.test(tag)) continue;
    const m = /charset\s*=\s*["']?\s*([\w.:-]+)/i.exec(tag);
    if (m) return m[1].toLowerCase();
  }
  return '';
}

/** The page's text: byte order mark first, then the declared charset, else UTF-8, else windows-1252 when the bytes are not valid UTF-8. */
export function decodeHtml(buf) {
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.toString('utf8', 3);
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.toString('utf16le', 2);
  if (buf[0] === 0xfe && buf[1] === 0xff) return utf16be(buf.subarray(2));
  if (buf[0] === 0x3c && buf[1] === 0) return buf.toString('utf16le');   // UTF-16 without a mark, starting with "<"
  if (buf[0] === 0 && buf[1] === 0x3c) return utf16be(buf);
  const declared = declaredCharset(buf.toString('latin1', 0, 4096));
  if (/^(?:windows-1252|cp1252|x-cp1252|iso-?8859-1|latin1|us-ascii|ascii)$/.test(declared)) return from1252(buf);
  // a page that says UTF-16 but was readable enough to say so is not UTF-16
  if (declared && !/^(?:utf-?8|utf-?16)/.test(declared)) {
    try { return new TextDecoder(declared).decode(buf); } catch { /* unknown name: read it as below */ }
  }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return from1252(buf); }
}

// ---------------------------------------------------------------- engine
export function loadEngine(coreDir = CORE_DIR) {
  const need = ['veto-core.js', 'veto-html.js'];
  const missing = need.filter((f) => !fs.existsSync(path.join(coreDir, f)));
  if (missing.length) throw new UsageError(`the Veto core is missing (${missing.join(', ')} not found in ${coreDir})`);
  const Veto = {};
  for (const f of ['veto-i18n.js', 'veto-core.js', 'veto-html.js', 'veto-label.js']) {
    const p = path.join(coreDir, f);
    if (!fs.existsSync(p)) continue;
    const api = require(p);
    if (api && typeof api === 'object') Object.assign(Veto, api);
  }
  if (typeof Veto.analyze !== 'function' || typeof Veto.htmlToSnapshot !== 'function') throw new UsageError(`the Veto core in ${coreDir} does not export analyze() and htmlToSnapshot()`);
  if (!fs.existsSync(KIT_FILE)) throw new UsageError(`the scan rule map is missing (${KIT_FILE})`);
  const kit = require(KIT_FILE);
  return { Veto, kit };
}

function engineName(Veto) {
  try { return Veto.analyze({ url: 'about:blank', text: '', elements: [], terms: [] }).engine || 'veto-core'; } catch { return 'veto-core'; }
}

export function scanFile(abs, { Veto, kit }, opts, cwd = process.cwd(), published = null) {
  const rel = path.relative(cwd, abs).split(path.sep).join('/') || path.basename(abs);
  const res = { file: rel, bytes: 0, ms: 0, engineMs: null, error: null, unreadable: null, report: null, summary: null, thresholdReached: false, label: null, labelCheck: null };
  try {
    const st = fs.statSync(abs);
    res.bytes = st.size;
    if (st.size > MAX_BYTES) throw new Error(`file is larger than ${MAX_BYTES / 1024 / 1024} MB; scan one page at a time`);
    const html = decodeHtml(fs.readFileSync(abs));
    const t0 = performance.now();
    const snap = Veto.htmlToSnapshot(html, { url: rel });
    const report = Veto.analyze(snap, { useTiny: true, context: { minor: !!opts.minor } });
    res.ms = performance.now() - t0;
    // a page that could not be read gets no level, no label and no label check
    const why = kit.unreadable(html, snap, report);
    if (why) { res.unreadable = { reason: why, message: kit.UNREADABLE[why] }; return res; }
    if (typeof Veto.verifyQuotes === 'function') {
      try { const vq = Veto.verifyQuotes(report, snap); if (vq && vq.ok === false) report.quotesVerified = false; } catch { /* keep engine flag */ }
    }
    res.engineMs = typeof report.ms === 'number' ? report.ms : null;
    res.report = report;
    res.summary = kit.summarize(report);
    res.thresholdReached = kit.meetsThreshold(report, opts.failOn);
    if (opts.label) res.label = writeLabel(abs, report, snap, Veto, opts);
    if (published) {
      const v = Veto.label.verify(published, snap, { report });
      res.labelCheck = { ok: v.ok, verified: v.verified === true,
        // claims on the label that the page gives nothing to check (a whole line, or a detail inside a supported line): not a contradiction, not confirmed either
        unverifiable: (v.unverifiable || []).map((u) => ({ field: u.field, subfield: u.subfield || null, kind: 'unverifiable', severity: u.severity || 'low', label: u.label === undefined ? null : u.label,
          text: kit.pick(u.text, opts.lang), labelSays: u.labelSays ? kit.pick(u.labelSays, opts.lang) : null })),
        mismatches: v.mismatches.map((m) => ({ field: m.field, kind: m.kind, severity: m.severity || 'high', label: m.label, page: m.page,
        text: kit.pick(m.text, opts.lang), labelSays: m.labelSays ? kit.pick(m.labelSays, opts.lang) : null, pageSays: m.pageSays ? kit.pick(m.pageSays, opts.lang) : null, pageQuote: m.pageQuote || null })) };
    }
  } catch (e) {
    res.error = e && e.message ? e.message : String(e);
  }
  return res;
}

// ---------------------------------------------------------------- the Commitment Label
export function labelPaths(abs) {
  const base = abs.replace(/\.html?$/i, '');
  return { json: base + LABEL_SUFFIX + '.json', html: base + LABEL_SUFFIX + '.html' };
}

// A path as the file system sees it, for comparing two paths that might name the same file.
function samePathKey(p) {
  let r = path.resolve(p);
  try { r = fs.realpathSync(r); } catch { try { r = path.join(fs.realpathSync(path.dirname(r)), path.basename(r)); } catch { /* keep the resolved path */ } }
  return process.platform === 'win32' || process.platform === 'darwin' ? r.toLowerCase() : r;
}

// --label names its files from the page name without the extension, so page.htm and page.html would write the same
// label; and --label must never write the file --verify-label is about to read.
export function checkLabelTargets(files, verifyLabel, cwd = process.cwd()) {
  const rel = (f) => path.relative(cwd, f).split(path.sep).join('/') || path.basename(f);
  const seen = new Map();
  const verify = verifyLabel ? samePathKey(path.resolve(cwd, verifyLabel)) : null;
  for (const f of files) {
    const out = labelPaths(f);
    for (const target of [out.json, out.html]) {
      const key = samePathKey(target);
      if (seen.has(key) && seen.get(key) !== f) throw new UsageError(safe(`--label would write ${rel(target)} for both ${rel(seen.get(key))} and ${rel(f)}; scan one of them or rename it`));
      seen.set(key, f);
      if (verify && key === verify) throw new UsageError(safe(`--label would overwrite ${rel(target)}, which is the label --verify-label is checking; verify a label that is not written in the same run`));
    }
  }
}

function labelDocument(fragment, json, lang) {
  const name = (json.business && (json.business.name || json.business.domain)) || (json.offer && json.offer.title) || 'this offer';
  const e = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Commitment label: ${e(name)}</title>
<style>body{margin:0;padding:24px 16px;background:#fff;color:#111}@media print{body{padding:0}}</style>
</head>
<body>
${fragment}
</body>
</html>
`;
}

function writeLabel(abs, report, snap, Veto, opts) {
  if (!Veto.label || typeof Veto.label.fromReport !== 'function') throw new Error('the Commitment Label module (core/veto-label.js) is missing');
  const out = Veto.label.fromReport(report, { snapshot: snap, business: { name: opts.business || null }, lang: opts.lang, date: opts.date || undefined });
  const p = labelPaths(abs);
  fs.writeFileSync(p.json, JSON.stringify(out.json, null, 2) + '\n', 'utf8');
  fs.writeFileSync(p.html, labelDocument(out.html, out.json, opts.lang), 'utf8');
  return { json: p.json, html: p.html, warnings: out.json.warnings };
}

export function readPublishedLabel(file, cwd = process.cwd()) {
  const abs = path.resolve(cwd, file);
  let text;
  try { text = fs.readFileSync(abs, 'utf8').replace(/^\uFEFF/, ''); } catch (e) { throw new UsageError(`cannot read label file ${file}: ${e.code || e.message}`); }
  let json;
  try { json = JSON.parse(text); } catch (e) { throw new UsageError(`label file ${file} is not valid JSON: ${e.message}`); }
  if (!json || json.schema !== 'veto-commitment-label/0.1' || !json.lines || typeof json.lines !== 'object') throw new UsageError(`label file ${file} is not a Veto commitment label (expected "schema": "veto-commitment-label/0.1")`);
  return json;
}

// ---------------------------------------------------------------- output helpers
function makePaint(on) {
  const w = (code) => (s) => (on ? `\x1b[${code}m${s}\x1b[0m` : String(s));
  return { red: w('31'), yellow: w('33'), green: w('32'), dim: w('2'), bold: w('1') };
}
// Text from a page, a file name or a label file goes to a terminal or a Markdown viewer. A terminal obeys escape
// sequences (colours, cursor moves, window titles, clipboard writes) and bidi controls reorder what a person reads, so
// both are removed first, then every other control and invisible character; whitespace is folded to single spaces.
const ESC_SEQ = /\u001b\[[0-?]*[ -\/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[P^_X][^\u001b]*(?:\u001b\\)?|\u001b[ -\/]*[0-~]|\u009b[0-?]*[ -\/]*[@-~]/g;
const BAD_CH = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]|[\u{e0000}-\u{e007f}]/gu;
export function safe(s) { return String(s == null ? '' : s).replace(ESC_SEQ, '').replace(BAD_CH, '').replace(/[\s\u2028\u2029]+/g, ' ').trim(); }
const one = safe;
// Same, for text that already has its own line structure (the shared Markdown report): lines and indentation stay.
export function stripControls(s) { return String(s == null ? '' : s).replace(ESC_SEQ, '').replace(BAD_CH, '').replace(/\r/g, ''); }
const clip = (s, n) => { s = one(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const clipLeft = (s, n) => (s.length > n ? '…' + s.slice(s.length - n + 1) : s);
const ms = (x) => (x < 10 ? x.toFixed(2) : x.toFixed(1));

function table(rows, aligns) {
  const w = rows[0].map((_, c) => Math.max(...rows.map((r) => r[c].plain.length)));
  return rows.map((r) => r.map((cell, c) => {
    const pad = ' '.repeat(w[c] - cell.plain.length);
    return aligns[c] === 'r' ? pad + cell.out : cell.out + (c === r.length - 1 ? '' : pad);
  }).join('  ').replace(/\s+$/, '')).join('\n');
}
const cell = (plain, out) => ({ plain: String(plain), out: out === undefined ? String(plain) : out });

function levelCell(r, paint, kit) {
  if (r.error) return cell('error', paint.red('error'));
  if (r.unreadable) return cell('Not readable', paint.red('Not readable'));
  const s = r.summary, label = kit.LEVEL_LABEL[s.level] || s.level;
  const col = s.level === 'high' ? paint.red : s.level === 'caution' ? paint.yellow : paint.green;
  return cell(label, col(label));
}

function totals(results, opts) {
  const ok = results.filter((r) => !r.error && !r.unreadable);
  const total = ok.reduce((a, r) => a + r.ms, 0);
  return {
    files: results.length,
    scanned: ok.length,
    clean: ok.filter((r) => r.summary.findings + r.summary.truthGaps === 0).length,
    withFindings: ok.filter((r) => r.summary.findings + r.summary.truthGaps > 0).length,
    errors: results.filter((r) => r.error).length,
    notReadable: results.filter((r) => r.unreadable).length,
    findings: ok.reduce((a, r) => a + r.summary.findings, 0),
    truthGaps: ok.reduce((a, r) => a + r.summary.truthGaps, 0),
    thresholdReached: results.filter((r) => r.thresholdReached).length,
    labelMismatches: results.filter((r) => r.labelCheck && !r.labelCheck.ok).length,
    labelChecked: results.filter((r) => r.labelCheck).length,
    labelUnverified: results.filter((r) => r.labelCheck && r.labelCheck.ok && !r.labelCheck.verified).length,
    labelUnchecked: opts.verifyLabel ? results.filter((r) => !r.labelCheck).length : 0,
    failOn: opts.failOn,
    totalMs: total,
    avgMs: ok.length ? total / ok.length : 0,
    maxMs: ok.reduce((a, r) => Math.max(a, r.ms), 0)
  };
}

// 2 = errors, a page that could not be read (or a page the label could not be checked against), 1 = a threshold reached or a label mismatch, 3 = nothing wrong but part of the
// label could not be confirmed from the page, 0 = everything checked and matching.
export function exitCodeFor(t) { return (t.errors || t.notReadable || t.labelUnchecked) ? 2 : (t.thresholdReached || t.labelMismatches) ? 1 : t.labelUnverified ? 3 : 0; }

// ---------------------------------------------------------------- formats
function formatText(results, ctx) {
  const { kit, opts, engine, paint } = ctx;
  const t = totals(results, opts);
  const ruleCtx = { minor: opts.minor, platform: opts.platform, country: opts.country };
  const L = [];
  L.push(paint.bold(`Veto Scan ${TOOL_VERSION}`) + paint.dim(` · ${engine} · ${t.files} file${t.files === 1 ? '' : 's'} · threshold: ${opts.failOn || 'none'} · texts: ${opts.lang}${opts.minor ? ' · audience includes children' : ''}${opts.platform ? ' · online platform' : ''}${opts.country ? ` · country: ${opts.country}` : ''}`));
  L.push('');
  const rows = [[cell('FILE'), cell('LEVEL'), cell('SCORE'), cell('FINDINGS'), cell('GAPS'), cell('PATTERNS'), cell('MS'), cell('')]];
  for (const r of results) {
    const s = r.summary;
    rows.push([
      cell(clipLeft(safe(r.file), 52)), levelCell(r, paint, kit),
      cell(s ? s.score : '-'), cell(s ? s.findings : '-'), cell(s ? s.truthGaps : '-'),
      cell(s && s.patterns.length ? s.patterns.join(' ') : '-'), cell(r.error ? '-' : ms(r.ms)),
      r.thresholdReached ? cell('FAIL', paint.red('FAIL')) : cell('')
    ]);
  }
  rows[0] = rows[0].map((c) => cell(c.plain, paint.dim(c.plain)));
  L.push(table(rows, ['l', 'l', 'r', 'r', 'r', 'l', 'r', 'l']));

  for (const r of results) {
    if (r.error) { L.push(''); L.push(paint.bold(safe(r.file))); L.push('  ' + paint.red('could not scan: ') + safe(r.error)); continue; }
    if (r.unreadable) { L.push(''); L.push(paint.bold(safe(r.file))); L.push('  ' + paint.red('not readable: ') + safe(r.unreadable.message)); if (kit.hintFor(r.unreadable.reason)) L.push('  ' + paint.dim(safe(kit.hintFor(r.unreadable.reason)))); continue; }
    const rep = kit.safeReport(r.report);
    const extra = labelLines(r, ctx);
    if (!rep.findings.length && !rep.truthGaps.length) {
      if (extra.length) { L.push(''); L.push(paint.bold(safe(r.file)) + paint.dim('  no dark pattern found')); L.push(...extra); }
      continue;
    }
    L.push('');
    L.push(paint.bold(safe(r.file)) + paint.dim(`  ${kit.LEVEL_LABEL[r.summary.level]}, score ${r.summary.score}/100, a person would see ${kit.ACTION_LABEL[r.summary.action]}${r.summary.action === 'pause' && r.summary.pauseSeconds ? ` (${r.summary.pauseSeconds} s)` : ''}`));
    const groups = kit.groupByStake(rep.findings);
    let n = 0;
    for (const st of kit.STAKES) {
      for (const f of groups[st]) {
        n++;
        const sev = kit.SEVERITY_LABEL[f.severity] || f.severity;
        const sevOut = f.severity >= 3 ? paint.red(sev) : sev;
        L.push(`  ${String(n).padStart(2)}. ${paint.bold(clip(kit.pick(f.title, opts.lang) || f.code, 70))}  ${paint.dim(`${safe(f.pattern)} · ${kit.STAKE_LABEL[st].toLowerCase()} · severity`)} ${sevOut}`);
        for (const q of (f.evidence || []).slice(0, 2)) L.push(`      “${clip(q.quote, 110)}” ${paint.dim(q.source === 'page' ? '(page)' : `(${safe(q.source)})`)}`);
        L.push(`      ${paint.dim('may conflict with:')} ${safe(kit.rulesFor(f, ruleCtx).map((ru) => ru.short).join('; '))}`);
        L.push(`      ${paint.dim('fix:')} ${safe(kit.fixFor(f, ruleCtx))}`);
      }
    }
    rep.truthGaps.forEach((g, i) => {
      L.push(`  ${paint.red('gap')} ${i + 1}. ${paint.bold(safe(kit.GAP_LABEL[g.kind] || g.kind))}`);
      if (g.claim) L.push(`      ${paint.dim('page says:')}       “${clip(g.claim.quote, 100)}”`);
      if (g.fact) L.push(`      ${paint.dim('fine print says:')} “${clip(g.fact.quote, 100)}”`);
      L.push(`      ${paint.dim('may conflict with:')} ${safe(kit.gapRulesFor(g, ruleCtx).map((ru) => ru.short).join('; '))}`);
      L.push(`      ${paint.dim('fix:')} ${safe(kit.gapFixFor(g))}`);
    });
    if (kit.foreign(r.report)) L.push('  ' + paint.yellow('partly read: ') + safe(kit.FOREIGN_NOTE));
    if (!rep.quotesVerified) L.push('  ' + paint.yellow('warning: some quotes could not be verified verbatim'));
    L.push(...extra);
  }

  L.push('');
  const code = exitCodeFor(t);
  let line = `${t.scanned} of ${t.files} file${t.files === 1 ? '' : 's'} scanned in ${ms(t.totalMs)} ms (${ms(t.avgMs)} ms per page, slowest ${ms(t.maxMs)} ms). ` +
    `${t.withFindings} with findings, ${t.clean} clean${t.errors ? `, ${paint.red(t.errors + ' could not be scanned')}` : ''}${t.notReadable ? `, ${paint.red(t.notReadable + ' not readable')}` : ''}. ` +
    `${t.findings} finding${t.findings === 1 ? '' : 's'}, ${t.truthGaps} truth gap${t.truthGaps === 1 ? '' : 's'}.`;
  L.push(line);
  if (opts.verifyLabel) {
    const vl = safe(opts.verifyLabel);
    if (t.labelMismatches) L.push(paint.red(`The label ${vl} does not match ${t.labelMismatches} page${t.labelMismatches === 1 ? '' : 's'}. Exit code ${code}.`));
    else if (t.labelUnchecked) L.push(paint.red(`The label ${vl} could not be checked against ${t.labelUnchecked} of ${t.files} page${t.files === 1 ? '' : 's'} (not scanned or not readable). Exit code ${code}.`));
    else if (t.labelUnverified) L.push(paint.yellow(`The label ${vl} contradicts no page, but ${t.labelUnverified} page${t.labelUnverified === 1 ? '' : 's'} give${t.labelUnverified === 1 ? 's' : ''} nothing to confirm some of its claims (unverifiable, not a match). Exit code ${code}.`));
    else L.push(paint.green(`The label ${vl} matches every page scanned and every claim on it is confirmed.`));
  }
  if (opts.failOn) L.push(t.thresholdReached ? paint.red(`${t.thresholdReached} page${t.thresholdReached === 1 ? '' : 's'} reached --fail-on ${opts.failOn}. Exit code ${code}.`) : (t.errors || t.notReadable ? paint.yellow : paint.green)(`No page${t.errors || t.notReadable ? ' that was read' : ''} reached --fail-on ${opts.failOn}. Exit code ${code}.`));
  else if (code && !opts.verifyLabel) L.push(`Exit code ${code}.`);
  L.push(paint.dim('Not legal advice: rule references show where a finding may conflict with EU law. ' + kit.DIRECTIVE_NOTE));
  return L.join('\n') + '\n';
}

function labelLines(r, ctx) {
  const { paint, opts } = ctx;
  const out = [];
  const rel = (p) => safe(path.relative(opts.cwd || process.cwd(), p).split(path.sep).join('/'));
  if (r.label) out.push(`  ${paint.dim('commitment label:')} ${rel(r.label.json)}, ${rel(r.label.html)} ${paint.dim(`(${r.label.warnings} warning${r.label.warnings === 1 ? '' : 's'} on the label)`)}`);
  if (r.labelCheck) {
    if (r.labelCheck.ok && r.labelCheck.verified) out.push(`  ${paint.dim('published label:')} ${paint.green('matches this page')}`);
    else if (r.labelCheck.ok) {
      const un = r.labelCheck.unverifiable || [];
      out.push(`  ${paint.dim('published label:')} ${paint.yellow(`not contradicted, but ${un.length} claim${un.length === 1 ? '' : 's'} cannot be confirmed from the page`)}`);
      for (const u of un) out.push(`    ${paint.yellow('?')} ${paint.bold(safe(u.field + (u.subfield ? '.' + u.subfield : '')))}: ${safe(u.text)}${u.labelSays ? ` ${paint.dim('label says:')} ${safe(u.labelSays)}` : ''}`);
    } else {
      out.push(`  ${paint.dim('published label:')} ${paint.red(`${r.labelCheck.mismatches.length} mismatch${r.labelCheck.mismatches.length === 1 ? '' : 'es'}`)}`);
      for (const m of r.labelCheck.mismatches) {
        out.push(`    ${paint.red('x')} ${paint.bold(safe(m.field))}: ${safe(m.text)}`);
        if (m.labelSays || m.pageSays) out.push(`      ${paint.dim('label says:')} ${safe(m.labelSays) || '-'}  ${paint.dim('page says:')} ${safe(m.pageSays) || '-'}`);
        if (m.pageQuote && m.pageQuote.quote) out.push(`      “${clip(m.pageQuote.quote, 110)}” ${paint.dim(`(${safe(m.pageQuote.source)})`)}`);
        else if (m.kind === 'quote_not_found') out.push(`      “${clip(m.label, 110)}” ${paint.dim('(on the label, not found on the page)')}`);
      }
    }
  }
  return out;
}

function formatJson(results, ctx) {
  const { kit, opts, engine } = ctx;
  const t = totals(results, opts);
  const ruleCtx = { minor: opts.minor, platform: opts.platform, country: opts.country };
  const out = {
    tool: 'veto-scan', version: TOOL_VERSION, engine,
    options: { failOn: opts.failOn, lang: opts.lang, minor: opts.minor, platform: opts.platform, country: opts.country, label: opts.label, verifyLabel: opts.verifyLabel },
    files: results.map((r) => ({
      file: r.file, bytes: r.bytes, ms: Number(r.ms.toFixed(3)), engineMs: r.engineMs, error: r.error,
      status: r.error ? 'error' : r.unreadable ? 'not_readable' : 'scanned', notReadable: r.unreadable,
      thresholdReached: r.thresholdReached, summary: r.summary,
      label: r.label ? { json: path.relative(opts.cwd || process.cwd(), r.label.json).split(path.sep).join('/'), html: path.relative(opts.cwd || process.cwd(), r.label.html).split(path.sep).join('/'), warnings: r.label.warnings } : null,
      labelCheck: r.labelCheck,
      findings: r.report ? kit.safeReport(r.report).findings.map((f) => ({
        pattern: f.pattern, code: f.code, stake: f.stake, severity: f.severity,
        title: kit.pick(f.title, opts.lang), explain: kit.pick(f.explain, opts.lang),
        evidence: f.evidence || [], elementIds: f.elementIds || [],
        rules: kit.rulesFor(f, ruleCtx).map((ru) => ({ id: ru.id, cite: kit.ruleCite(ru), status: ru.status, url: ru.url || null })),
        fix: kit.fixFor(f, ruleCtx)
      })) : [],
      truthGaps: r.report ? kit.safeReport(r.report).truthGaps.map((g) => ({
        kind: g.kind, claim: g.claim || null, fact: g.fact || null, explain: kit.pick(g.explain, opts.lang),
        rules: kit.gapRulesFor(g, ruleCtx).map((ru) => ({ id: ru.id, cite: kit.ruleCite(ru), status: ru.status, url: ru.url || null })),
        fix: kit.gapFixFor(g)
      })) : [],
      report: r.report
    })),
    summary: { ...t, totalMs: Number(t.totalMs.toFixed(3)), avgMs: Number(t.avgMs.toFixed(3)), maxMs: Number(t.maxMs.toFixed(3)), exitCode: exitCodeFor(t) },
    disclaimer: 'Not legal advice. Rule references show where a finding may conflict with EU law. ' + kit.DIRECTIVE_NOTE
  };
  // JSON escapes control characters on its own; bidi and invisible ones are written as \uXXXX too, so a viewer cannot reorder them.
  return JSON.stringify(out, null, 2).replace(/[\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) + '\n';
}

function formatMd(results, ctx) {
  const { kit, opts, engine } = ctx;
  const t = totals(results, opts);
  const esc = (s) => one(s).replace(/([\\`*_\[\]<>|&~])/g, '\\$1').replace(/^([#>+-]|\d+[.)])(?=\s|$)/, '\\$1');
  // File names are page-controlled: a code span with a fence longer than any backtick run inside it.
  const code = (s) => { const t = one(s); const run = (t.match(/`+/g) || []).reduce((m, x) => Math.max(m, x.length), 0); const f = '`'.repeat(run + 1); const pad = /^`|`$/.test(t) ? ' ' : ''; return f + pad + t + pad + f; };
  const L = [];
  L.push('# Veto Scan');
  L.push('');
  L.push(`_${t.files} file${t.files === 1 ? '' : 's'} · ${engine} · ${ms(t.totalMs)} ms in total (${ms(t.avgMs)} ms per page) · threshold: ${opts.failOn || 'none'}_`);
  L.push('');
  L.push('| File | Level | Score | Findings | Truth gaps | Patterns | ms |' + (opts.failOn ? ' Threshold |' : ''));
  L.push('|---|---|---:|---:|---:|---|---:|' + (opts.failOn ? '---|' : ''));
  for (const r of results) {
    const s = r.summary;
    L.push(`| ${code(r.file).replace(/\|/g, '\\|')} | ${r.error ? '**error**' : r.unreadable ? '**Not readable**' : (s.level === 'high' ? '**' + kit.LEVEL_LABEL[s.level] + '**' : kit.LEVEL_LABEL[s.level])} | ${s ? s.score : '-'} | ${s ? s.findings : '-'} | ${s ? s.truthGaps : '-'} | ${s && s.patterns.length ? s.patterns.join(' ') : '-'} | ${r.error ? '-' : ms(r.ms)} |` +
      (opts.failOn ? (r.thresholdReached ? ' **reached** |' : ' ok |') : ''));
  }
  L.push('');
  L.push(`${t.withFindings} with findings, ${t.clean} clean${t.errors ? `, ${t.errors} could not be scanned` : ''}${t.notReadable ? `, ${t.notReadable} not readable` : ''}.` + (opts.failOn ? ` ${t.thresholdReached} reached \`--fail-on ${opts.failOn}\`.` : ''));
  if (opts.verifyLabel) {
    L.push('');
    L.push(`## Published label: ${code(opts.verifyLabel)}`);
    L.push('');
    for (const r of results) {
      if (!r.labelCheck) { L.push(`- ${code(r.file)}: **could not be checked** (${r.unreadable ? 'not readable' : 'scan error'}).`); continue; }
      if (r.labelCheck.ok && r.labelCheck.verified) { L.push(`- ${code(r.file)}: the label matches the page.`); continue; }
      if (r.labelCheck.ok) {
        const un = r.labelCheck.unverifiable || [];
        L.push(`- ${code(r.file)}: **not confirmed**: nothing on the page contradicts the label, but ${un.length} claim${un.length === 1 ? '' : 's'} cannot be verified from it.`);
        for (const u of un) L.push(`  - **${esc(u.field + (u.subfield ? '.' + u.subfield : ''))}**: ${esc(u.text)}` + (u.labelSays ? ` Label: ${esc(u.labelSays)}.` : ''));
        continue;
      }
      L.push(`- ${code(r.file)}: **${r.labelCheck.mismatches.length} mismatch${r.labelCheck.mismatches.length === 1 ? '' : 'es'}**`);
      for (const m of r.labelCheck.mismatches) {
        L.push(`  - **${esc(m.field)}**: ${esc(m.text)}` + (m.labelSays || m.pageSays ? ` Label: ${esc(m.labelSays || '-')}. Page: ${esc(m.pageSays || '-')}.` : ''));
        if (m.pageQuote && m.pageQuote.quote) L.push(`    > “${esc(m.pageQuote.quote)}”`);
      }
    }
  }
  if (opts.label) {
    const written = results.filter((r) => r.label);
    if (written.length) {
      L.push('');
      L.push('## Commitment labels written');
      L.push('');
      for (const r of written) L.push(`- ${code(path.relative(opts.cwd || process.cwd(), r.label.json).split(path.sep).join('/'))} (${r.label.warnings} warning${r.label.warnings === 1 ? '' : 's'}) and ${code(path.relative(opts.cwd || process.cwd(), r.label.html).split(path.sep).join('/'))}`);
    }
  }
  for (const r of results) {
    L.push('');
    if (r.error) { L.push(`## ${code(r.file)}`); L.push(''); L.push(`Could not scan: ${esc(r.error)}`); continue; }
    if (r.unreadable) { L.push(`## ${code(r.file)}`); L.push(''); L.push(`Not readable: ${esc(r.unreadable.message)} ${esc(kit.hintFor(r.unreadable.reason))}`.trim()); continue; }
    if (r.summary.findings + r.summary.truthGaps === 0) continue;
    L.push(stripControls(kit.toMarkdown(r.report, { label: one(r.file), lang: opts.lang, minor: opts.minor, platform: opts.platform, country: opts.country, bytes: r.bytes, level: 2, footer: false })));
  }
  L.push('');
  L.push('---');
  L.push(kit.FOOTER);
  return L.join('\n') + '\n';
}

// ---------------------------------------------------------------- main
export function main(argv = process.argv.slice(2), io = { out: process.stdout, err: process.stderr, env: process.env, cwd: process.cwd() }) {
  let opts;
  try { opts = parseArgs(argv); } catch (e) {
    if (e instanceof UsageError) { io.err.write(`veto-scan: ${e.message}\nRun with --help for usage.\n`); return 2; }
    throw e;
  }
  if (opts.help) { io.out.write(HELP); return 0; }
  let engine;
  try {
    if (opts.version) {
      let eng = 'core not found';
      try { const e = loadEngine(); eng = engineName(e.Veto); } catch { /* report below */ }
      io.out.write(`veto-scan ${TOOL_VERSION} (${eng}, node ${process.versions.node})\n`);
      return 0;
    }
    if (!opts.paths.length) throw new UsageError('give at least one .html file or folder to scan');
    const files = collectFiles(opts.paths, io.cwd);
    if (!files.length) throw new UsageError(`no .html or .htm files found in ${opts.paths.join(', ')}`);
    engine = loadEngine();
    if ((opts.label || opts.verifyLabel) && !(engine.Veto.label && typeof engine.Veto.label.fromReport === 'function')) throw new UsageError('--label and --verify-label need core/veto-label.js next to the core');
    if (opts.label) checkLabelTargets(files, opts.verifyLabel, io.cwd);
    const published = opts.verifyLabel ? readPublishedLabel(opts.verifyLabel, io.cwd) : null;
    opts.cwd = io.cwd;
    const engName = engineName(engine.Veto);
    const results = files.map((f) => scanFile(f, engine, opts, io.cwd, published));
    const color = opts.color !== null ? opts.color : !!(io.out.isTTY && !('NO_COLOR' in io.env) && io.env.TERM !== 'dumb');
    const ctx = { kit: engine.kit, opts, engine: engName, paint: makePaint(color && opts.format === 'text') };
    const text = opts.format === 'json' ? formatJson(results, ctx) : opts.format === 'md' ? formatMd(results, ctx) : formatText(results, ctx);
    io.out.write(text);
    return exitCodeFor(totals(results, opts));
  } catch (e) {
    if (e instanceof UsageError) { io.err.write(`veto-scan: ${e.message}\n`); return 2; }
    io.err.write(`veto-scan: unexpected error: ${e && e.stack ? e.stack : e}\n`);
    return 2;
  }
}

const invokedDirectly = (() => {
  try { return process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; }
})();
if (invokedDirectly) {
  process.stdout.on('error', (e) => { if (e && e.code === 'EPIPE') process.exit(process.exitCode || 0); });
  process.exitCode = main();
}
