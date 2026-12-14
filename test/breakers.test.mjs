// Adversarial false-alarm fixtures: honest pages that must produce no finding and no truthGap.
// Each file in test/fixtures/breakers/ is { why_honest, lang, snapshot, fired } where `fired` is what the engine
// wrongly reported when the fixture was written. Expected to fail until the rules are fixed.
// Run: node --test test/breakers.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = require(path.join(ROOT, 'core/veto-core.js'));
const DIR = path.join(ROOT, 'test/fixtures/breakers');

for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.json')).sort()) {
  const fx = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
  test('breaker ' + f + ': ' + fx.why_honest, () => {
    const r = core.analyze(fx.snapshot, { useTiny: false, context: {} });
    const codes = r.findings.map((x) => x.code);
    const gaps = r.truthGaps.map((g) => g.kind);
    assert.deepEqual(codes, [], 'false findings: ' + codes.join(', '));
    assert.deepEqual(gaps, [], 'false truthGaps: ' + gaps.join(', '));
  });
}
