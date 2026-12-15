// The model's train/test split is frozen: adding phrases never moves an existing phrase between the two parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { prepare, split, dedupe, loadCorpus } from '../model/split.mjs';

test('split: adding new phrases never moves an old phrase between train and test', () => {
  const base = prepare();
  const rows = dedupe(loadCorpus()).rows;
  const extra = [];
  for (let i = 0; i < 400; i++) extra.push({ id: 'new-' + i, label: ['urgency', 'neutral', 'scarcity'][i % 3], lang: 'en', text: 'brand new phrase ' + (i * 7919 % 4001).toString(36).replace(/[0-9]/g, (d) => 'qwxzjkvbpy'[d]) + ' about the weather' });   // letters only: digits all tokenise to 0
  const grown = split(rows.concat(extra));
  const testIds = new Set(base.test.map((r) => r.id));
  for (const r of grown.test) if (!r.id.startsWith('new-')) assert.ok(testIds.has(r.id), r.id + ' moved into test');
  for (const r of grown.train) if (!r.id.startsWith('new-')) assert.ok(!testIds.has(r.id), r.id + ' moved into train');
  const newTest = grown.test.filter((r) => r.id.startsWith('new-')).length;
  assert.ok(newTest > 40 && newTest < 120, 'new phrases follow the 20% threshold, got ' + newTest + '/400');
});

test('split: the frozen split is the one the shipped model was measured on (387 held out)', () => {
  const s = prepare();
  assert.equal(s.test.length, 387);
  assert.equal(s.train.length, 1550);
});
