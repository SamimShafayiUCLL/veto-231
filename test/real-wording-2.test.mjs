// Real wording 2: a second, larger set of real sentences, split by site into tune2 (rules may be improved on it)
// and held2 (never looked at while tuning; text and label frozen, see docs/research/real-wording-2-freeze.md in the audit folder).
// Run: node --test test/real-wording-2.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = require(path.join(ROOT, 'core/veto-core.js'));
const { htmlToSnapshot } = require(path.join(ROOT, 'core/veto-html.js'));
const { CASES } = require(path.join(ROOT, 'data/real-wording-2.js'));

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function pageOf(c) {
  let html = '<html lang="' + (c.lang || 'en') + '"><body><main><p>' + esc(c.claim) + '</p>';
  if (c.buttons) html += '<div>' + c.buttons.map((b) => '<button type="button">' + esc(b) + '</button>').join('') + '</div>';
  html += '</main>';
  if (c.terms) html += '<section data-veto-terms="' + (c.termsSource || 'terms') + '"><p>' + esc(c.terms) + '</p></section>';
  return html + '</body></html>';
}
function judge(c) {
  const snap = htmlToSnapshot(pageOf(c), { trusted: true, url: 'https://example.test/' + c.id });
  const r = core.analyze(snap, { useTiny: false });
  const kinds = r.truthGaps.map((g) => g.kind), codes = r.findings.map((f) => f.code);
  let ok;
  if (c.expect.clean) ok = kinds.length === 0 && !r.findings.some((f) => f.severity >= 2);
  else if (c.expect.noGap) ok = kinds.length === 0;
  else if (c.expect.gaps) ok = kinds.some((k) => c.expect.gaps.includes(k));
  else ok = codes.some((k) => c.expect.codes.includes(k));
  return { ok, kinds, codes, sev1: !!c.expect.clean && r.findings.some((f) => f.severity === 1), quotesVerified: r.quotesVerified };
}
const results = CASES.map((c) => Object.assign({ c }, judge(c)));
const half = (s) => results.filter((x) => x.c.split === s);
const isTrick = (x) => !x.c.expect.clean && !x.c.expect.noGap;
function wilson(k, n) { const z = 1.96, p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), a = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [Math.round(100 * (c - a) / d), Math.round(100 * (c + a) / d)]; }
const line = (xs) => { const k = xs.filter((x) => x.ok).length; return k + ' of ' + xs.length + ' (CI ' + wilson(k, xs.length).join('-') + '%)'; };

test('the set is well formed: 60+ tricks, 60+ honest, no site key, held2 text and labels frozen', () => {
  assert.ok(results.filter(isTrick).length >= 60);
  assert.ok(results.filter((x) => !isTrick(x)).length >= 60);
  const ids = new Set();
  for (const x of results) {
    const c = x.c;
    assert.ok(!ids.has(c.id), 'duplicate ' + c.id); ids.add(c.id);
    assert.ok(['tune2', 'held2'].includes(c.split), c.id);
    assert.ok(['human', 'claude'].includes(c.labelBy), c.id);
    assert.ok(c.claim && c.expect && c.reason && c.lang, c.id);
    assert.equal(c.site, undefined, 'site keys stay private: ' + c.id);
    assert.equal(x.quotesVerified, true, c.id);
  }
  const sha = crypto.createHash('sha256').update(JSON.stringify(CASES.filter((c) => c.split === 'held2'))).digest('hex');
  assert.equal(sha, 'c0a31f5a1c692a4589cb36ed065d5bf3f814dd5e7b650457c167fa05d2b7ef84', 'held2 cases were edited after the freeze');
});

test('tune2: holds the level reached after tuning', () => {
  const t = half('tune2'), tricks = t.filter(isTrick), honest = t.filter((x) => !isTrick(x));
  console.log('real wording 2, tune2: tricks ' + line(tricks) + ', honest ' + line(honest));
  assert.ok(tricks.filter((x) => x.ok).length >= 17, 'tune2 tricks: ' + line(tricks));
  assert.ok(honest.filter((x) => x.ok).length >= 71, 'tune2 honest: ' + line(honest));
});

test('held2: reported as is, with a floor a few points below the final result', () => {
  const h = half('held2'), tricks = h.filter(isTrick), honest = h.filter((x) => !isTrick(x));
  const human = tricks.filter((x) => x.c.labelBy === 'human');
  console.log('real wording 2, held2: tricks ' + line(tricks) + ' (human-labelled ' + line(human) + '), honest ' + line(honest) + ', honest with a severity-1 flag: ' + honest.filter((x) => x.sev1).length);
  assert.ok(tricks.filter((x) => x.ok).length >= 7, 'held2 tricks: ' + line(tricks));
  // The site shows the first, frozen result ("Our weakest result"). Later rules may do better here, but these lines are no longer unseen, so the
  // number on the site is not raised. It may never be better than what the engine does today.
  const { realResults } = require(path.join(ROOT, 'data/real-results.js')), pub = realResults.sentences;
  assert.deepEqual([pub.tricks, pub.byPerson, pub.honest], [tricks.length, human.length, honest.length], 'data/real-results.js: sentences');
  for (const [name, said, now] of [['caught', pub.caught, tricks], ['byPersonCaught', pub.byPersonCaught, human], ['honestOk', pub.honestOk, honest]]) {
    const n = now.filter((x) => x.ok).length;
    assert.ok(n >= said, name + ': the site says ' + said + ', the engine now does ' + n);
  }
  assert.ok(honest.filter((x) => x.ok).length >= 62, 'held2 honest: ' + line(honest));
});
