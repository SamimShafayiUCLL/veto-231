// The pure pieces behind the showcase's behaviour: pocket money parsing, the stored class and the scroll memory.
// Run: node --test test/web-pure.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
function load(file) {
  const ctx = vm.createContext({ Veto: {} });
  vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx, { filename: file });
  return ctx.Veto;
}

test('pocket money: a comma and a point are the same; what cannot be kept is refused, not cleared', () => {
  const { parsePocket } = load('app/app.js').shellKit;
  const value = (s) => { const r = parsePocket(s); return r.ok ? r.value : 'refused'; };
  assert.equal(value('12,5'), 12.5);
  assert.equal(value('12.5'), 12.5);
  assert.equal(value(' € 10 '), 10);
  assert.equal(value('1000'), 1000);
  assert.equal(value('0'), null);
  assert.equal(value(''), null);
  for (const bad of ['-5', '5000', '1000,01', '1.000,50', '1 000 000', 'ten', '12,5,0']) assert.equal(value(bad), 'refused', bad);
});

test('class state: counts only, checked on the way back', () => {
  const kit = load('app/learn.js').learnKit;
  const cls = { code: 'amber-kite-reed', x: 'one', y: 'two', order: 'B', phase: 'revealed', round: 1, t0: 5, restored: true, name: 'Sam',
    results: [{ scene: 'two', found: 2, missed: 1, wrong: 0, total: 3, secs: 40 }, null], confPre: '3', confPost: '', wouldUse: '' };
  const text = kit.packClass(cls);
  assert.ok(!/Sam|restored|t0/.test(text), text);
  const back = JSON.parse(JSON.stringify(kit.unpackClass(text, ['one', 'two'])));
  assert.deepEqual(back.results, cls.results);
  assert.deepEqual([back.code, back.order, back.phase, back.round, back.confPre], ['amber-kite-reed', 'B', 'revealed', 1, '3']);
  assert.equal(kit.unpackClass(text, ['one']), null, 'a site that no longer exists');
  for (const bad of ['', 'x', 'null', '{}', text.replace('revealed', 'setup'), text.replace('amber-kite-reed', '<b>')]) {
    assert.equal(kit.unpackClass(bad, ['one', 'two']), null, bad);
  }
});

test('scroll memory: each entry has its own place; an unknown one is the top', () => {
  const { scrollMemory } = load('app/app.js').shellKit;
  const m = scrollMemory(), a = m.key(), b = m.key();
  assert.notEqual(a, b);
  m.save(a, 1500);
  m.save(b, -3);
  assert.deepEqual([m.get(a), m.get(b), m.get('nothing'), m.get(undefined)], [1500, 0, 0, 0]);
});
