// Label verification, subfield by subfield (audit 15 Dec 2026, findings 19 and 20): a supported parent line proves nothing about a detail inside it
// that the page never gives, and the website and the CLI must say "not confirmed" instead of "matches" when anything is unverifiable.
// Run: node --test test/label-subfields.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { exitCodeFor } from '../cli/veto-scan.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const Veto = Object.assign({}, require('../core/veto-i18n.js'), require('../core/veto-core.js'), require('../core/veto-html.js'), require('../core/veto-label.js'));
const L = Veto.label;
const DATE = '2026-12-15';
const clone = (j) => JSON.parse(JSON.stringify(j));

const PAGE = '<main><h1>Join the club</h1><p>€10 per month. Renews automatically.</p><button>Join</button></main>';
const snapOf = (html) => Veto.htmlToSnapshot(html, { url: 'https://plain.example/' });
const build = (html) => {
  const snap = snapOf(html);
  const report = Veto.analyze(snap, { useTiny: false });
  return { snap, report, json: L.fromReport(report, { snapshot: snap, date: DATE }).json };
};
const check = (j, p) => L.verify(j, p.snap, { report: p.report });
const subs = (v) => v.unverifiable.map((u) => u.field + (u.subfield ? '.' + u.subfield : '')).sort();

test('20: the label of a page, checked against that page, is fully verified (nothing is unverifiable by construction)', () => {
  for (const html of [PAGE, '<main><p>€9,99 per month, minimum term 12 months, cancel by email or phone with 30 days notice. Renews every year.</p><p>Call us on 070 11 11 11.</p><button>Join</button></main>']) {
    const p = build(html);
    const v = check(p.json, p);
    assert.equal(v.ok, true, JSON.stringify(v.mismatches));
    assert.deepEqual(subs(v), []);
    assert.equal(v.verified, true);
  }
});

test('20: a renewal period the page never gives is unverifiable although the renewal itself is supported', () => {
  const p = build(PAGE);
  assert.equal(p.json.lines.autoRenew.status, 'stated');
  const j = clone(p.json);
  j.lines.autoRenew.value.periodMonths = 12;
  const v = check(j, p);
  assert.equal(v.ok, true, 'nothing on the page contradicts it');
  assert.equal(v.verified, false);
  assert.deepEqual(subs(v), ['autoRenew.periodMonths']);
  for (const l of ['en', 'nl', 'fr', 'de']) assert.ok(v.unverifiable[0].text[l]);
});

test('20: an unsupported price minimum, and the other price details, are unverifiable too', () => {
  const p = build(PAGE);
  const j = clone(p.json);
  j.lines.price.value.minimum = { count: 12, total: 120, currency: 'EUR' };
  let v = check(j, p);
  assert.equal(v.ok, true, JSON.stringify(v.mismatches));
  assert.equal(v.verified, false);
  assert.deepEqual(subs(v), ['price.minimum']);
  const k = clone(p.json);
  k.lines.price.value.includesEverything = true;
  v = check(k, p);
  assert.equal(v.verified, false);
  assert.deepEqual(subs(v), ['price.includesEverything']);
});

test('20: a contradicted subfield is a mismatch, not merely unverifiable; a supported one is verified', () => {
  const p = build(PAGE);
  const j = clone(p.json);
  j.lines.price.value.amount = 7;
  const v = check(j, p);
  assert.equal(v.ok, false);
  assert.ok(v.mismatches.some((m) => m.kind === 'price'));
  assert.ok(!v.unverifiable.some((u) => u.field === 'price'), 'a line that already fails is not also listed as unverifiable');
});

test('20: every claimed detail inside a stated line is checked on its own: term, notice, channels, contact, address', () => {
  const html = '<main><p>€9,99 per month. Minimum term 12 months. Cancel by email with 30 days notice.</p><p>Write to help@club.example</p><button>Join</button></main>';
  const p = build(html);
  const base = check(p.json, p);
  assert.equal(base.verified, true, JSON.stringify(base.unverifiable) + JSON.stringify(base.mismatches));
  const flip = clone(p.json); flip.lines.cancel.value.only = !flip.lines.cancel.value.only;
  const fv = check(flip, p);
  assert.equal(fv.verified, false, 'a changed "only" detail is not verified');
  assert.equal(fv.ok, false, 'a contradicted "only" is a mismatch, not an unchecked detail: ' + JSON.stringify(fv));
  assert.ok(fv.mismatches.some((m) => m.field === 'cancel' && m.kind === 'cancel_only'), JSON.stringify(fv.mismatches));
  assert.ok(!fv.unverifiable.some((u) => u.field === 'cancel'), 'a line that already fails is not also listed as unverifiable');
  // the other way round: the page limits cancelling to one channel and the label hides it
  const strict = build('<main><p>€9,99 per month. Cancel by email only with 30 days notice.</p><button>Join</button></main>');
  assert.equal(check(strict.json, strict).verified, true, 'an honest "only" label is verified');
  const hide = clone(strict.json); hide.lines.cancel.value.only = false;
  const hv = check(hide, strict);
  assert.equal(hv.ok, false);
  assert.equal(hv.mismatches.find((m) => m.field === 'cancel').severity, 'high', 'hiding a limit is the serious direction');
  // in every language
  for (const t of ['<main><p>€9,99 par mois. Résiliation par e-mail uniquement, préavis de 30 jours.</p><button>Rejoindre</button></main>', '<main><p>€9,99 pro Monat. Kündigung nur per E-Mail, Frist 30 Tage.</p><button>Beitreten</button></main>', '<main><p>€9,99 per maand. Opzeggen enkel per e-mail, opzegtermijn 30 dagen.</p><button>Word lid</button></main>']) {
    const q = build(t);
    if (!(q.json.lines.cancel && q.json.lines.cancel.value && q.json.lines.cancel.value.only === true)) continue;
    const h2 = clone(q.json); h2.lines.cancel.value.only = false;
    assert.equal(check(h2, q).ok, false, t);
  }
  const addr = clone(p.json); addr.lines.humanContact.value.address = 'nobody@elsewhere.example';
  assert.equal(check(addr, p).verified, false, 'an address the page does not print is not verified');
  const ok = clone(p.json); ok.lines.humanContact.value.address = 'help@club.example';
  assert.equal(check(ok, p).verified, true, 'an address the page prints anywhere is supported');
});

test('20: a claim of "no" the page does not speak to stays unverifiable at the line level (unchanged behaviour)', () => {
  const p = build('<main><p>Join the club for €10 per month. Cancel any time.</p><button>Join</button></main>');
  const j = clone(p.json);
  j.lines.earlyCancelFee = { status: 'stated', value: { applies: false }, quote: null, finePrintOnly: false, ok: true, warnings: [] };
  j.lines.noticePeriod = { status: 'stated', value: { days: 0 }, quote: null, finePrintOnly: false, ok: true, warnings: [] };
  const v = check(j, p);
  assert.equal(v.ok, true);
  assert.deepEqual(subs(v), ['earlyCancelFee', 'noticePeriod']);
});

test('14: affirmative claims under fields the page marks not_applicable are unverifiable; "none" claims agree with it', () => {
  const p = build('<p>Total €30</p><button>Pay €30</button>');
  const N = { quote: null, finePrintOnly: false, ok: true, warnings: [] };
  for (const f of ['autoRenew', 'minimumTerm', 'earlyCancelFee', 'noticePeriod', 'cancel']) assert.equal(p.json.lines[f].status, 'not_applicable', f);
  const cases = {
    autoRenew: { renews: true, periodMonths: 12 }, minimumTerm: { months: 60 }, earlyCancelFee: { applies: true }, noticePeriod: { days: 30 }, cancel: { channels: ['email'] }
  };
  for (const [f, value] of Object.entries(cases)) {
    const j = clone(p.json);
    j.lines[f] = { status: 'stated', value, ...N };
    const v = check(j, p);
    assert.equal(v.verified, false, f + ' must not be verified');
    assert.ok(v.unverifiable.some((u) => u.field === f) || v.mismatches.some((m) => m.field === f), f);
  }
  // counter: the claim of "nothing" is consistent with a not applicable field
  const none = clone(p.json);
  none.lines.autoRenew = { status: 'stated', value: { renews: false }, ...N };
  none.lines.minimumTerm = { status: 'stated', value: { months: 0 }, ...N };
  none.lines.earlyCancelFee = { status: 'stated', value: { applies: false }, ...N };
  const v = check(none, p);
  assert.equal(v.verified, true, JSON.stringify(v.unverifiable) + JSON.stringify(v.mismatches));
});

// ---- 19: the CLI says "not confirmed", with its own exit code ----------------------------------------------------------
const CLI = path.join(ROOT, 'cli', 'veto-scan.mjs');
const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });

test('19: exit code 3 means "contradicted by nothing, but not everything confirmed"; mismatches and errors outrank it', () => {
  assert.equal(exitCodeFor({ errors: 0, thresholdReached: 0, labelUnverified: 1 }), 3);
  assert.equal(exitCodeFor({ errors: 0, thresholdReached: 0, labelUnverified: 0 }), 0);
  assert.equal(exitCodeFor({ errors: 0, thresholdReached: 1, labelUnverified: 1 }), 1);
  assert.equal(exitCodeFor({ errors: 0, thresholdReached: 0, labelMismatches: 1, labelUnverified: 1 }), 1);
  assert.equal(exitCodeFor({ errors: 1, thresholdReached: 0, labelUnverified: 1 }), 2);
  assert.equal(exitCodeFor({ errors: 0, labelUnchecked: 1, labelUnverified: 1 }), 2);
});

test('19: the CLI reports an unverifiable label in text, JSON and Markdown, and exits 3; a fully confirmed label still exits 0', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veto-unverif-'));
  try {
    const page = path.join(dir, 'plan.html');
    fs.writeFileSync(page, PAGE);
    const p = build(PAGE);
    const good = path.join(dir, 'good.json'); fs.writeFileSync(good, JSON.stringify(p.json));
    const ok = run(page, '--verify-label', good);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /matches every page scanned/);

    const claim = clone(p.json);
    claim.lines.earlyCancelFee = { status: 'stated', value: { applies: false }, quote: null, finePrintOnly: false, ok: true, warnings: [] };
    claim.lines.autoRenew.value.periodMonths = 12;
    const unv = path.join(dir, 'unverified.json'); fs.writeFileSync(unv, JSON.stringify(claim));

    const t = run(page, '--verify-label', unv);
    assert.equal(t.status, 3, t.stdout + t.stderr);
    assert.doesNotMatch(t.stdout, /matches this page|matches every page/, 'it is not called a match');
    assert.match(t.stdout, /cannot be confirmed from the page/);
    assert.match(t.stdout, /earlyCancelFee/);
    assert.match(t.stdout, /autoRenew\.periodMonths/);
    assert.match(t.stdout, /Exit code 3/);

    const j = JSON.parse(run(page, '--verify-label', unv, '--format', 'json').stdout);
    assert.equal(j.files[0].labelCheck.ok, true);
    assert.equal(j.files[0].labelCheck.verified, false);
    assert.deepEqual(j.files[0].labelCheck.unverifiable.map((u) => u.field + (u.subfield ? '.' + u.subfield : '')).sort(), ['autoRenew.periodMonths', 'earlyCancelFee']);
    assert.equal(j.summary.labelUnverified, 1);
    assert.equal(j.summary.exitCode, 3);

    const md = run(page, '--verify-label', unv, '--format', 'md');
    assert.equal(md.status, 3);
    assert.match(md.stdout, /not confirmed/);
    assert.doesNotMatch(md.stdout, /the label matches the page/);

    // a real mismatch in the same run wins
    const bad = clone(claim); bad.lines.price.value.amount = 7;
    const badPath = path.join(dir, 'bad.json'); fs.writeFileSync(badPath, JSON.stringify(bad));
    assert.equal(run(page, '--verify-label', badPath).status, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('19: the help text and the README document exit code 3', () => {
  assert.match(run('--help').stdout, /\n\s+3\s+--verify-label/);
  assert.match(fs.readFileSync(path.join(ROOT, 'cli', 'README.md'), 'utf8'), /\| `3` \|/);
});

// ---- 19: the website's verify view ------------------------------------------------------------------------------------
test('19: the website verify view tells "not confirmed" apart from "matches" and "does not match"', () => {
  const src = fs.readFileSync(path.join(ROOT, 'app', 'scan.js'), 'utf8');
  const at = src.indexOf('function runVerify');
  const body = src.slice(at, src.indexOf('const TABS', at));
  const unverified = body.indexOf('res.ok && !res.verified');
  const matches = body.indexOf('The label matches this page.');
  assert.ok(unverified > 0 && matches > unverified, 'the unverified branch comes before the "matches" branch');
  assert.match(body, /Not confirmed: the page does not contradict the label/);
  assert.match(body, /res\.unverifiable/);
});
