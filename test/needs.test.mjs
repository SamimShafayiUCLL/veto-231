// The biggest patterns only read the text around a few key words they always contain (`gate` in core/veto-core.js). That is only safe when
// it finds exactly what reading everything finds. Checked here on all wording the tests, fixtures and examples hold.
//   node --test test/needs.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = createRequire(import.meta.url)(path.join(ROOT, 'core/veto-core.js'));
const texts = [];
const walk = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).forEach((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) { if (e.name !== 'dist') walk(p); } else if (/\.(?:mjs|js|json|html|md)$/.test(e.name)) texts.push([p, fs.readFileSync(path.join(ROOT, p), 'utf8')]);
});
['test', 'scenes', 'data', 'app'].forEach((d) => { if (fs.existsSync(path.join(ROOT, d))) walk(d); });

for (const [name, re] of core.util.gated) {
  test(name + ': reading only near its key words finds every match', () => {
    const all = new RegExp(re.source, 'gi');
    let n = 0, longest = 0;
    const wrong = [];
    for (const [file, text] of texts) {
      const near = [], full = [...text.matchAll(all)].filter((m) => m[0]).map((m) => m.index + ' ' + m[0]);
      core.util.eachMatch(re, text, (m) => { near.push(m.index + ' ' + m[0]); return m.index + m[0].length; });
      n += full.length;
      full.forEach((x) => { longest = Math.max(longest, x.length); });
      if (near.join('|') !== full.join('|')) wrong.push(file + ': ' + full.length + ' against ' + near.length + ', first missed: ' + (full.find((x) => !near.includes(x)) || '').slice(0, 90));
    }
    assert.ok(n >= 5, name + ' matched only ' + n + ' lines, too few to prove anything');
    assert.deepEqual(wrong.slice(0, 5), []);
    assert.ok(longest < 500, 'a match of ' + longest + ' characters comes close to the reach of the reader');
  });
}

test('several matches near each other, far apart and at both ends of a text', () => {
  const re = core.util.gated.find((g) => g[0] === 'min_term')[1], far = ' word'.repeat(900) + '. ';
  const text = 'Minimum term of 12 months.' + far + 'Minimum term: 24 months. Minimum term: 6 months.' + far + 'Minimum term of 3 months';
  const got = [];
  core.util.eachMatch(re, text, (m) => { got.push(text.slice(m.index, m.index + m[0].length) === m[0] && m[0]); return m.index + m[0].length; });
  assert.deepEqual(got, ['Minimum term of 12 months', 'Minimum term: 24 months', 'Minimum term: 6 months', 'Minimum term of 3 months']);
});
