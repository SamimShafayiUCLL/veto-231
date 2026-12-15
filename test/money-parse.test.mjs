// One money parser for the whole engine (15 Dec audit, bucket "money"): every EU currency + USD/GBP/CHF/CAD, space/dot/comma/apostrophe
// grouping, either decimal separator, signs, a bare dollar that stays ambiguous. The core owns the grammar (Veto.util.parsePrice /
// findPrices); the static HTML reader, the OCR reader and the live-page sensor use it when it is loaded and carry the same grammar
// as a stand-in when it is not. Fictional amounts only.
// Run: node --test test/money-parse.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = require(path.join(ROOT, 'core/veto-core.js'));
const html = require(path.join(ROOT, 'core/veto-html.js'));
const { ocr } = require(path.join(ROOT, 'core/veto-ocr.js'));
const U = core.util;

// text -> [amount, currency]
const CASES = [
  // grouping x decimal separator, symbol before or after
  ['USD 1 234.56', 1234.56, 'USD'], ['USD 1 234,56', 1234.56, 'USD'], ['1 234,56 EUR', 1234.56, 'EUR'], ['€ 1.234,56', 1234.56, 'EUR'],
  ['€1,234.56', 1234.56, 'EUR'], ['1,234.56 USD', 1234.56, 'USD'], ["CHF 1'234.50", 1234.5, 'CHF'], ["1'234.50 CHF", 1234.5, 'CHF'], ["CHF 1'234,50", 1234.5, 'CHF'],
  ['1 299,99 EUR', 1299.99, 'EUR'], ['1 299,99 €', 1299.99, 'EUR'], ['12345 EUR', 12345, 'EUR'], ['€12345.5', 12345.5, 'EUR'],
  ['€1.800', 1800, 'EUR'], ['€12,345', 12345, 'EUR'], ['€0,500', 0.5, 'EUR'], ['€19,99', 19.99, 'EUR'], ['19,99€', 19.99, 'EUR'], ['€ 19,-', 19, 'EUR'], ['19.– €', 19, 'EUR'],
  // currencies
  ['£3.50', 3.5, 'GBP'], ['3,50 £', 3.5, 'GBP'], ['GBP 12', 12, 'GBP'], ['CHF 12.50', 12.5, 'CHF'], ['12.50 CHF', 12.5, 'CHF'], ['CA$ 5.00', 5, 'CAD'], ['C$5', 5, 'CAD'], ['CAD 5.00', 5, 'CAD'],
  ['US$9.99', 9.99, 'USD'], ['A$7', 7, 'AUD'], ['199 zł', 199, 'PLN'], ['199,90 PLN', 199.9, 'PLN'], ['Kč 99', 99, 'CZK'], ['2 499 CZK', 2499, 'CZK'], ['1 299 SEK', 1299, 'SEK'],
  ['NOK 349', 349, 'NOK'], ['DKK 249,00', 249, 'DKK'], ['45 lei', 45, 'RON'], ['RON 45', 45, 'RON'], ['12 990 HUF', 12990, 'HUF'], ['euro 4,50', 4.5, 'EUR'], ['4,50 euros', 4.5, 'EUR']
];

test('core parser: every format and currency (EN/NL/FR/DE shapes)', () => {
  for (const [text, amount, currency] of CASES) {
    const p = U.parsePrice(text);
    assert.ok(p, 'parsed: ' + text);
    assert.equal(p.amount, amount, text + ' amount');
    assert.equal(p.currency, currency, text + ' currency');
  }
});

test('a bare dollar is flagged ambiguous; a qualified one is not; nothing else is', () => {
  const bare = U.parsePrice('$12');
  assert.equal(bare.amount, 12);
  assert.equal(bare.ambiguous, true, 'a bare $ may be US, Canadian or Australian');
  assert.equal(U.parsePrice('12 $').ambiguous, true);
  for (const t of ['US$12', 'USD 12', 'CA$12', 'C$12', 'CAD 12', 'A$12', '€12', '£12', 'CHF 12']) assert.equal(U.parsePrice(t).ambiguous, undefined, t);
  assert.equal(U.parsePrice('CA$12').currency, 'CAD', 'an explicit Canadian dollar is not reported as USD');
  assert.equal(U.parsePrice('A$12').currency, 'AUD');
});

test('signs: a credit or discount is negative, a plain amount and a range are not', () => {
  for (const [t, v] of [['-€5', -5], ['−€5,00', -5], ['€-5', -5], ['€ -5.50', -5.5], ['-5,00 €', -5], ['−12 CHF', -12], ['(-$3.00)', -3]]) {
    const p = U.parsePrice(t);
    assert.equal(p.amount, v, t);
    assert.equal(p.negative, true, t);
  }
  for (const [t, v] of [['€5', 5], ['+€5', 5], ['Plan – €5', 5], ['10-15 €', 15], ['Basic - €5', 5], ['2-3 days, €7', 7]]) {
    const p = U.parsePrice(t);
    assert.equal(p.amount, v, t);
    assert.equal(p.negative, undefined, t);
  }
});

test('not a price: no currency, a cut-off number, a year or a code in a word', () => {
  for (const t of ['19,99', 'Version 12.5', 'in 2026', 'SEKRET 12', 'a ft of 5', 'I need 5 kr']) assert.equal(U.parsePrice(t), null, t);
  assert.equal(U.parsePrice('€1.234.567').amount, 1234567, 'groups of three, however many');
  assert.equal(U.parsePrice('€12.345,6789').amount, 12345, 'a numeral is never cut in the middle of a digit run: the decimals stay out');
});

test('findPrices reads every amount with its own currency, in order', () => {
  const list = U.findPrices('Buy for $4.99 or CHF 5.50 (was €6,00). Save -€1,00.');
  assert.deepEqual(list.map((p) => [p.amount, p.currency]), [[4.99, 'USD'], [5.5, 'CHF'], [6, 'EUR'], [-1, 'EUR']]);
  assert.deepEqual(U.findPrices('no money here'), []);
});

test('parseAmount keeps its old shape', () => {
  assert.equal(U.parseAmount('1.234,56'), 1234.56);
  assert.equal(U.parseAmount('1,234.56'), 1234.56);
  assert.equal(U.parseAmount('1 234,5'), 1234.5);
  assert.equal(U.parseAmount('1.800'), 1800);
  assert.equal(U.parseAmount('19,-'), 19);
  assert.equal(U.parseAmount('1,5'), 1.5);
});

// ---- the other readers use the same grammar ----
const SAMPLES = ['Pay USD 1 234.56', 'Buy CHF 1’234.50', 'Total 1 299,99 EUR', 'Only 199 zł', 'CA$ 5.00 today', 'Add 3,50 £', 'Save -€5,00', 'Price: 12,50 CHF', 'Just 12345 EUR', 'Kč 99'];

test('static HTML reader: same amounts and currencies as the core', () => {
  for (const s of SAMPLES) {
    const snap = html.htmlToSnapshot('<main><button>' + s + '</button></main>', { url: 'https://shop.example/' });
    const b = snap.elements.find((e) => e.role === 'button');
    const want = U.parsePrice(s);
    assert.ok(b && b.price, s);
    assert.deepEqual([b.price.amount, b.price.currency], [want.amount, want.currency], s);
  }
});

test('OCR reader: price discovery covers the same currencies', () => {
  const lines = SAMPLES.map((s, i) => [60, 100 + i * 70, 30, s]);
  const w = [];
  for (const [x, y, h, text] of lines) { let cx = x; for (const t of text.split(' ')) { const wd = Math.max(1, Math.round(t.length * 0.55 * h)); w.push({ text: t, bbox: { x0: cx, y0: y, x1: cx + wd, y1: y + h }, conf: 92 }); cx += wd + 9; } }
  const snap = ocr.toSnapshot(w, { width: 780, height: 1600, lang: 'en' });
  const priced = snap.elements.filter((e) => e.price);
  const want = SAMPLES.map((s) => U.parsePrice(s));
  assert.ok(priced.length >= SAMPLES.length - 1, 'priced elements: ' + priced.length);
  for (const wnt of want) {
    assert.ok(priced.some((e) => e.price.currency === wnt.currency && Math.abs(Math.abs(e.price.amount) - Math.abs(wnt.amount)) < 0.005), JSON.stringify(wnt));
  }
});

// The sensor: with the core present it asks the core; alone, its stand-in follows the same grammar (run the file in a bare context, no require).
function loadSensorAlone() {
  const code = fs.readFileSync(path.join(ROOT, 'core/veto-sensor.js'), 'utf8');
  const sandbox = { console, setTimeout, clearTimeout };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'veto-sensor.js' });
  return sandbox.Veto && sandbox.Veto.sensor;
}

test('sensor: with the core and alone, same amounts, currencies and signs', () => {
  const withCore = require(path.join(ROOT, 'core/veto-sensor.js')).sensor;
  const alone = loadSensorAlone();
  assert.ok(alone && typeof alone.parsePrice === 'function', 'sensor loads without the core');
  for (const s of SAMPLES.concat(['-€5', '€-5', '$12', 'US$9.99', "CHF 1'234.50"])) {
    const want = U.parsePrice(s);
    for (const [name, sensor] of [['with core', withCore], ['alone', alone]]) {
      const p = sensor.parsePrice(s);
      assert.ok(p, name + ': ' + s);
      assert.deepEqual([p.amount, p.currency], [want.amount, want.currency], name + ': ' + s);
    }
  }
  assert.equal(alone.parsePrice('-€5').amount, -5, 'a credit is not turned into a charge');
  assert.equal(alone.parsePrice('no price'), undefined);
});
