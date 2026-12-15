// Real wording: does the engine re-find what our audit found, on the audit's own sentences (brand names removed)?
// Run: node --test test/real-wording.test.mjs
//
// Cases live in data/real-wording.js, split into 'dev' (in front of us while we wrote the wording families) and
// 'held' (pulled from the audit notes afterwards; the rules were not changed for them). Both halves are reported.
// The dev half must pass in full. The held half is reported, with a floor, so a later change that loses ground shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = require(path.join(ROOT, 'core/veto-core.js'));
const { htmlToSnapshot } = require(path.join(ROOT, 'core/veto-html.js'));
const { CASES } = require(path.join(ROOT, 'data/real-wording.js'));

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// A plain page: the claim as page text, any controls as plain buttons (no data-veto hints: a real page has none),
// and the fine print as a terms block or a footnote.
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
  return { ok, kinds, codes, quotesVerified: r.quotesVerified };
}

const results = CASES.map((c) => Object.assign({ c }, judge(c)));
const half = (split) => results.filter((x) => x.c.split === split);
const line = (xs) => xs.filter((x) => x.ok).length + ' of ' + xs.length;

test('the cases name no brand and every quote the engine shows is verbatim', () => {
  assert.ok(CASES.length >= 30);
  const ids = new Set();
  for (const c of CASES) {
    assert.ok(!ids.has(c.id), 'duplicate ' + c.id); ids.add(c.id);
    assert.ok(['dev', 'held'].includes(c.split), c.id);
    assert.ok(c.sector && c.pattern && c.claim && c.expect, c.id);
  }
  for (const x of results) assert.equal(x.quotesVerified, true, x.c.id);
});

test('dev half: every case is re-found (or left alone when honest)', () => {
  const dev = half('dev');
  const missed = dev.filter((x) => !x.ok).map((x) => x.c.id + ' found gaps [' + x.kinds + '] codes [' + x.codes + ']');
  console.log('real wording, dev half: ' + line(dev) + ' (' + line(dev.filter((x) => !x.c.expect.clean && !x.c.expect.noGap)) + ' tricks, ' + line(dev.filter((x) => x.c.expect.clean || x.c.expect.noGap)) + ' honest)');
  assert.deepEqual(missed, []);
});

test('held-out half: reported as is, with a floor', () => {
  const held = half('held');
  const tricks = held.filter((x) => !x.c.expect.clean && !x.c.expect.noGap), honest = held.filter((x) => x.c.expect.clean);
  console.log('real wording, held-out half: ' + line(held) + ' (' + line(tricks) + ' tricks, ' + line(honest) + ' honest)');
  for (const x of held.filter((y) => !y.ok)) console.log('  held-out miss: ' + x.c.id + ' (expected ' + JSON.stringify(x.c.expect) + ', found gaps [' + x.kinds + '] codes [' + x.codes + '])');
  // Floors, not targets: set from the first run, so a change that loses ground fails here.
  assert.ok(tricks.filter((x) => x.ok).length >= 4, 'held-out tricks re-found: ' + line(tricks));
  assert.ok(honest.filter((x) => x.ok).length >= honest.length - 1, 'held-out honest pages left alone: ' + line(honest));
});
