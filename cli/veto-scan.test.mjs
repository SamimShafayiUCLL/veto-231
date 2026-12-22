// Tests for veto-scan and the shared rule map. Run: node --test cli/veto-scan.test.mjs
// The end-to-end part runs only when the core engine is present in ../core (or VETO_CORE_DIR).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { parseArgs, collectFiles, exitCodeFor, labelPaths } from './veto-scan.mjs';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(HERE, 'veto-scan.mjs');
const kit = require('../app/scan.js');
const CORE = process.env.VETO_CORE_DIR ? path.resolve(process.env.VETO_CORE_DIR) : path.join(HERE, '..', 'core');
const haveCore = fs.existsSync(path.join(CORE, 'veto-core.js')) && fs.existsSync(path.join(CORE, 'veto-html.js'));
const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });

test('parseArgs: defaults, long, short and inline forms', () => {
  assert.deepEqual(parseArgs(['a.html']), { format: 'text', failOn: null, lang: 'en', minor: false, platform: false, country: null, color: null, help: false, version: false, label: false, business: null, verifyLabel: null, paths: ['a.html'] });
  const lb = parseArgs(['--label', '--business', 'Hollowfern', '--verify-label=pub.json', 'x.html']);
  assert.equal(lb.label, true); assert.equal(lb.business, 'Hollowfern'); assert.equal(lb.verifyLabel, 'pub.json'); assert.deepEqual(lb.paths, ['x.html']);
  assert.throws(() => parseArgs(['--verify-label']), /needs a value/);
  const o = parseArgs(['-f', 'json', '--fail-on=high', '--lang', 'NL', '--minor', 'dist', '--', '--weird.html']);
  assert.equal(o.format, 'json'); assert.equal(o.failOn, 'high'); assert.equal(o.lang, 'nl'); assert.equal(o.minor, true);
  assert.deepEqual(o.paths, ['dist', '--weird.html']);
  assert.equal(parseArgs(['--format=markdown', 'x']).format, 'md');
  assert.equal(parseArgs(['--fail-on', 'none', 'x']).failOn, null);
});

test('parseArgs: usage errors', () => {
  assert.throws(() => parseArgs(['--format', 'xml']), /--format must be/);
  assert.throws(() => parseArgs(['--fail-on']), /needs a value/);
  assert.throws(() => parseArgs(['--lang', '--minor']), /needs a value/);
  assert.throws(() => parseArgs(['--lang', 'es']), /--lang must be/);
  assert.throws(() => parseArgs(['--nope']), /unknown option/);
  assert.throws(() => parseArgs(['-']), /stdin/);
});

test('collectFiles: recurses, filters, dedupes, rejects non-HTML', () => {
  const files = collectFiles([path.join(HERE, 'examples'), path.join(HERE, 'examples', 'honest-booking.html')]);
  assert.equal(files.length, 2);
  assert.ok(files.every((f) => /\.html?$/i.test(f)));
  assert.throws(() => collectFiles([path.join(HERE, 'README.md')]), /not an \.html/);
  assert.throws(() => collectFiles([path.join(HERE, 'does-not-exist')]), /no such file/);
});

test('exit codes: errors beat threshold', () => {
  assert.equal(exitCodeFor({ errors: 0, thresholdReached: 0 }), 0);
  assert.equal(exitCodeFor({ errors: 0, thresholdReached: 2 }), 1);
  assert.equal(exitCodeFor({ errors: 1, thresholdReached: 2 }), 2);
  assert.equal(exitCodeFor({ errors: 0, thresholdReached: 0, labelMismatches: 1 }), 1);
  assert.equal(exitCodeFor({ errors: 1, thresholdReached: 0, labelMismatches: 1 }), 2);
});

test('CLI: --help exits 0, bad usage exits 2', () => {
  const h = run('--help');
  assert.equal(h.status, 0); assert.match(h.stdout, /Usage/); assert.match(h.stdout, /not legal advice/i);
  assert.equal(run().status, 2);
  assert.equal(run('--format', 'xml', 'x').status, 2);
  assert.equal(run(path.join(HERE, 'README.md')).status, 2);
});

test('kit: every code and gap kind maps to known rules with a fix', () => {
  const codes = ['fake_urgency', 'countdown', 'false_scarcity', 'social_pressure', 'preticked_addon', 'drip_pricing', 'hidden_fee', 'asymmetric_choice',
    'confirmshaming', 'buried_reject', 'virtual_currency', 'odd_bundles', 'cancel_friction', 'no_opt_out_loop', 'streak_pressure', 'autoplay', 'hidden_bot',
    'contact_gated', 'stacked_pressure', 'payment_pressure', 'impersonation', 'secrecy_request', 'data_grab', 'scam_signs'];
  for (const code of codes) {
    const rules = kit.rulesFor({ code, pattern: 'P1' });
    assert.ok(rules.length > 0, code);
    for (const r of rules) { assert.ok(r.act && r.what && r.short && kit.STATUS_LABEL[r.status], `${code} -> ${r.id}`); if (r.url) assert.match(r.url, /^https:\/\//); }
    assert.ok(kit.FIXES[code], `fix for ${code}`);
  }
  for (const kind of ['min_term', 'cancel_fee', 'auto_renew', 'notice_period', 'hidden_fee', 'free_trial_converts', 'cancel_channel', 'price_change', 'billed_upfront']) {
    assert.ok(kit.gapRulesFor({ kind }).length > 0, kind); assert.ok(kit.GAP_FIXES[kind], kind); assert.ok(kit.GAP_LABEL[kind], kind);
  }
  assert.equal(kit.rulesFor({ code: 'virtual_currency' }, { minor: true })[0].id, 'ucpd_a1_28');
  assert.ok(!kit.rulesFor({ code: 'virtual_currency' }).some((r) => r.id === 'ucpd_a1_28'));
  assert.ok(kit.rulesFor({ code: 'something_new', pattern: 'P5' }).length > 0);
});

test('kit: thresholds and Markdown on a hand-made report', () => {
  const report = {
    engine: 'test', ms: 1, findings: [{ pattern: 'P2', code: 'preticked_addon', stake: 'money', severity: 3, evidence: [{ quote: 'Insurance | <b>+€9.90</b>', source: 'page' }], title: { en: 'Extra ticked for you', nl: 'Extra aangevinkt' }, explain: { en: 'x' } }],
    truthGaps: [], commitment: null, pressure: { score: 40, level: 'caution', stacked: false, stakes: ['money'] }, decision: { action: 'flag', pauseSeconds: 0 }, quotesVerified: true
  };
  assert.equal(kit.meetsThreshold(report, 'flag'), true);
  assert.equal(kit.meetsThreshold(report, 'pause'), false);
  assert.equal(kit.meetsThreshold(report, 'high'), false);
  assert.equal(kit.meetsThreshold(report, null), false);
  const md = kit.toMarkdown(report, { label: 'checkout', lang: 'nl' });
  assert.match(md, /Extra aangevinkt/);
  assert.match(md, /CRD|Consumer Rights Directive 2011\/83\/EU/);
  assert.ok(!md.includes('<b>'), 'HTML in quotes is escaped');
  assert.match(md, /Insurance \\\| \\<b\\>/);
  assert.match(md, /Not legal advice/);
  const clean = kit.toMarkdown({ findings: [], truthGaps: [], pressure: { score: 0, level: 'clear' }, decision: { action: 'allow' } }, {});
  assert.match(clean, /No dark pattern found/);
  assert.doesNotThrow(() => kit.toMarkdown(null, {}));
});

test('CLI end-to-end on cli/examples', { skip: !haveCore && 'core engine not present yet' }, () => {
  const t = run(path.join(HERE, 'examples'));
  assert.equal(t.status, 0, t.stderr);
  const j = run(path.join(HERE, 'examples'), '--format', 'json');
  assert.equal(j.status, 0, j.stderr);
  const data = JSON.parse(j.stdout);
  const tricky = data.files.find((f) => f.file.endsWith('tricky-checkout.html'));
  const honest = data.files.find((f) => f.file.endsWith('honest-booking.html'));
  assert.equal(tricky.error, null); assert.equal(honest.error, null);
  assert.ok(tricky.summary.findings + tricky.summary.truthGaps > 0, 'tricky page has findings');
  assert.equal(honest.summary.findings + honest.summary.truthGaps, 0, 'honest page is clean: ' + JSON.stringify(honest.findings.map((f) => f.code)));
  const f = run(path.join(HERE, 'examples'), '--fail-on', 'flag');
  assert.equal(f.status, 1);
  const md = run(path.join(HERE, 'examples'), '--format', 'md', '--lang', 'fr');
  assert.equal(md.status, 0); assert.match(md.stdout, /^# Veto Scan/);
});

test('CLI --label writes JSON and HTML next to each page, and skips them on the next scan', { skip: !haveCore && 'core engine not present yet' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-label-'));
  try {
    for (const f of ['tricky-checkout.html', 'honest-booking.html']) fs.copyFileSync(path.join(HERE, 'examples', f), path.join(dir, f));
    const r = run(dir, '--label', '--business', 'Hollowfern Outdoor', '--format', 'json');
    assert.equal(r.status, 0, r.stderr);
    const data = JSON.parse(r.stdout);
    for (const f of data.files) { assert.ok(f.label, f.file); assert.match(f.label.json, /\.veto-label\.json$/); }
    const p = labelPaths(path.join(dir, 'tricky-checkout.html'));
    const label = JSON.parse(fs.readFileSync(p.json, 'utf8'));
    assert.equal(label.schema, 'veto-commitment-label/0.1');
    assert.equal(label.business.name, 'Hollowfern Outdoor');
    assert.ok(label.warnings > 0, 'the tricky page carries warnings on its label');
    const html = fs.readFileSync(p.html, 'utf8');
    assert.match(html, /^<!doctype html>/); assert.match(html, /class="vcl"/); assert.ok(!/<script/i.test(html), 'no script in the label');
    const honest = JSON.parse(fs.readFileSync(labelPaths(path.join(dir, 'honest-booking.html')).json, 'utf8'));
    assert.equal(honest.warnings, 0);
    // A second scan of the same folder must not treat the written labels as pages.
    const again = JSON.parse(run(dir, '--format', 'json').stdout);
    assert.equal(again.files.length, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('CLI --verify-label: matching label exits 0, a label copied from the ad copy exits 1, a bad file exits 2', { skip: !haveCore && 'core engine not present yet' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-verify-'));
  try {
    const page = path.join(dir, 'tricky-checkout.html');
    fs.copyFileSync(path.join(HERE, 'examples', 'tricky-checkout.html'), page);
    assert.equal(run(page, '--label').status, 0);
    const good = labelPaths(page).json;
    const ok = run(page, '--verify-label', good);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /matches/);
    const lie = JSON.parse(fs.readFileSync(good, 'utf8'));
    lie.lines.cancel.value = { channels: ['online'], only: false, steps: null };
    lie.lines.minimumTerm.value = { months: 0 };
    const liePath = path.join(dir, 'lie.json');
    fs.writeFileSync(liePath, JSON.stringify(lie));
    const bad = run(page, '--verify-label', liePath, '--format', 'json');
    assert.equal(bad.status, 1, bad.stderr);
    const fields = JSON.parse(bad.stdout).files[0].labelCheck.mismatches.map((m) => m.field);
    assert.ok(fields.includes('cancel') && fields.includes('minimumTerm'), fields.join(','));
    const md = run(page, '--verify-label', liePath, '--format', 'md');
    assert.equal(md.status, 1); assert.match(md.stdout, /Published label/);
    fs.writeFileSync(path.join(dir, 'broken.json'), '{ not json');
    assert.equal(run(page, '--verify-label', path.join(dir, 'broken.json')).status, 2);
    fs.writeFileSync(path.join(dir, 'other.json'), JSON.stringify({ schema: 'something-else' }));
    assert.equal(run(page, '--verify-label', path.join(dir, 'other.json')).status, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---- output safety and label files ------------------------------------------------------------------------------
import { safe, checkLabelTargets } from './veto-scan.mjs';

test('safe(): terminal escapes, bidi and control characters are removed from imported text', () => {
  assert.equal(safe('a\u001b[31mred\u001b[0m b'), 'ared b');
  assert.equal(safe('x\u001b]0;owned title\u0007y'), 'xy');
  assert.equal(safe('x\u001b]52;c;ZXZpbA==\u001b\\y'), 'xy');
  assert.equal(safe('\u202eevil\u2066 text\u2069\u200b'), 'evil text');
  assert.equal(safe('line one\r\nline two\tend\u0000\u0007'), 'line one line two end');
  assert.equal(safe('tag\u{e0041}\u{e0042}s'), 'tags');
  assert.equal(safe(null), '');
  assert.equal(safe('plain, “curly”, ünïcode and 日本語 stay'), 'plain, “curly”, ünïcode and 日本語 stay');
});

const HOSTILE = '<main><p>Offer ends in 09:59. Only 2 left!</p><label><input type="checkbox" checked> Insurance \u202e\u001b[2J\u001b]0;pwned\u0007 +€9.90</label><button>Pay €19.90</button></main>';
test('CLI text and Markdown output carry no escape, bidi or control characters from the page', { skip: !haveCore && 'core engine not present yet' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-hostile-'));
  try {
    fs.writeFileSync(path.join(dir, 'page.html'), HOSTILE);
    for (const fmt of ['text', 'md']) {
      const r = run(dir, '--format', fmt, '--no-color');
      assert.equal(r.status, 0, r.stderr);
      assert.ok(!/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\u200b-\u200f]/.test(r.stdout), fmt + ' output has a control or bidi character');
    }
    const j = run(dir, '--format', 'json');
    assert.ok(!/[\u202a-\u202e\u2066-\u2069\u200b-\u200f]/.test(j.stdout), 'json output has a raw bidi character');
    assert.doesNotThrow(() => JSON.parse(j.stdout));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('CLI Markdown: file names with backticks, pipes and brackets stay inside code spans', { skip: !haveCore && 'core engine not present yet' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-md-'));
  try {
    const name = process.platform === 'win32' ? 'we`ird [x] `` name.html' : 'we`ird [x] | `` name.html';
    fs.copyFileSync(path.join(HERE, 'examples', 'honest-booking.html'), path.join(dir, name));
    const md = run(dir, '--format', 'md').stdout;
    const row = md.split('\n').find((l) => l.includes('ird'));
    assert.ok(row, md);
    // a fence of three backticks (longer than the longest run inside the name), the pipe escaped for the table
    assert.match(row, /^\| ``` ?\S*we`ird \[x\] (?:\\\| )?`` name\.html ?``` \|/, row);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('--label: two inputs that would write the same label are refused before anything is written', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-coll-'));
  try {
    const a = path.join(dir, 'page.html'), b = path.join(dir, 'page.htm');
    fs.writeFileSync(a, '<p>one</p>'); fs.writeFileSync(b, '<p>two</p>');
    assert.throws(() => checkLabelTargets([a, b], null, dir), /both page\.html and page\.htm|both page\.htm and page\.html/);
    assert.doesNotThrow(() => checkLabelTargets([a, path.join(dir, 'other.html')], null, dir));
    if (haveCore) {
      const r = run(dir, '--label');
      assert.equal(r.status, 2, r.stdout + r.stderr);
      assert.deepEqual(fs.readdirSync(dir).sort(), ['page.htm', 'page.html'], 'nothing was written');
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('--label with --verify-label is refused when the label to verify is one the same run would write', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-overlap-'));
  try {
    const page = path.join(dir, 'page.html');
    fs.writeFileSync(page, '<p>x</p>');
    const out = labelPaths(page).json;
    assert.throws(() => checkLabelTargets([page], out, dir), /would overwrite/);
    assert.throws(() => checkLabelTargets([page], path.join(dir, '.', 'sub', '..', 'page.veto-label.json'), dir), /would overwrite/);
    assert.doesNotThrow(() => checkLabelTargets([page], path.join(dir, 'published.json'), dir));
    if (haveCore) {
      fs.writeFileSync(out, JSON.stringify({ schema: 'veto-commitment-label/0.1', lines: {} }));
      const before = fs.readFileSync(out, 'utf8');
      const r = run(page, '--label', '--verify-label', out);
      assert.equal(r.status, 2, r.stdout + r.stderr);
      assert.equal(fs.readFileSync(out, 'utf8'), before, 'the published label was not overwritten');
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('--verify-label never says "matches every page" when a page could not be scanned', { skip: !haveCore && 'core engine not present yet' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-unchecked-'));
  try {
    const good = path.join(dir, 'a.html');
    fs.copyFileSync(path.join(HERE, 'examples', 'honest-booking.html'), good);
    assert.equal(run(good, '--label').status, 0);
    const pub = labelPaths(good).json;
    // a page too large to scan
    fs.writeFileSync(path.join(dir, 'b.html'), Buffer.alloc(10 * 1024 * 1024 + 1, 32));
    const r = run(dir, '--verify-label', pub);
    assert.equal(r.status, 2, r.stdout);
    assert.ok(!/matches every page/.test(r.stdout), r.stdout);
    assert.match(r.stdout, /could not be checked against 1 of 2 pages/);
    const md = run(dir, '--verify-label', pub, '--format', 'md');
    assert.equal(md.status, 2);
    assert.match(md.stdout, /could not be checked/);
    const j = JSON.parse(run(dir, '--verify-label', pub, '--format', 'json').stdout);
    assert.equal(j.summary.labelUnchecked, 1); assert.equal(j.summary.exitCode, 2);
    // and with every page checked it still says so
    fs.rmSync(path.join(dir, 'b.html'));
    const ok = run(dir, '--verify-label', pub);
    assert.equal(ok.status, 0, ok.stdout); assert.match(ok.stdout, /matches every page scanned/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('exit codes: an unchecked label is an error', () => {
  assert.equal(exitCodeFor({ errors: 0, thresholdReached: 0, labelMismatches: 0, labelUnchecked: 1 }), 2);
});
