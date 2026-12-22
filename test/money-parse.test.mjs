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
  for (const t of ['19,99', 'Version 12.5', 'in 2026', 'SEKRET 12', 'a ft of 5', 'I need 5 krants', 'the kr. abbreviation']) assert.equal(U.parsePrice(t), null, t);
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

// ---- 15 Dec follow-up audit (findings 6, 7, 21): grouped whole prices, quantity next to a price, currency words ------------
const { diffTerms } = require(path.join(ROOT, 'core/veto-diff.js'));

test('a grouped whole price keeps its thousands, with the currency on either side', () => {
  const WHOLE = [['1.200,- €', 1200, 'EUR'], ['€ 1.200,-', 1200, 'EUR'], ['€1.200,-', 1200, 'EUR'], ['1.200,-€', 1200, 'EUR'], ["CHF 1'200.–", 1200, 'CHF'], ["1'200.– CHF", 1200, 'CHF'],
    ['1 200,- €', 1200, 'EUR'], ['€ 1.200.–', 1200, 'EUR'], ['1.200.– €', 1200, 'EUR'], ['1,200.- $', 1200, 'USD'], ['12.345.678,- €', 12345678, 'EUR'], ['19,- €', 19, 'EUR'], ['€ 19.–', 19, 'EUR']];
  for (const [text, amount, currency] of WHOLE) {
    const p = U.parsePrice(text);
    assert.ok(p, text);
    assert.equal(p.amount, amount, text);
    assert.equal(p.currency, currency, text);
    assert.equal(p.index, 0, text + ': the match starts at the first digit or symbol, not inside the numeral');
    assert.equal(U.findPrices('Buy for ' + text + ' today').length, 1, text + ' is one price');
  }
});

test('a match never starts inside a numeral', () => {
  for (const s of ['1.2000 €', '12345.678.901 €', '1.200.00 €']) {
    for (const p of U.findPrices(s)) assert.ok(p.index === 0 || !/[\d.,]/.test(s[p.index - 1]), s + ' -> ' + JSON.stringify(p));
  }
  // an honest amount after a count still reads
  assert.deepEqual(U.findPrices('3 tickets: 12,50 €').map((p) => p.amount), [12.5]);
  assert.deepEqual(U.findPrices('Pay 5,- €, then 1.000,- €').map((p) => p.amount), [5, 1000]);
});

test('a quantity in front of a symbol is not the price: "Buy 2 €30 tickets for €60"', () => {
  assert.equal(U.parsePrice('Buy 2 €30 tickets for €60').amount, 30);
  assert.deepEqual(U.findPrices('Buy 2 €30 tickets for €60').map((p) => p.amount), [30, 60]);
  assert.deepEqual(U.findPrices('Buy 3 x €15 tickets').map((p) => p.amount), [15]);
  assert.deepEqual(U.findPrices('Kaufe 2 US$30 Tickets').map((p) => [p.amount, p.currency]), [[30, 'USD']]);
  // an amount with its symbol after it still reads, with a number after it
  assert.deepEqual(U.findPrices('19,99 € 12 Monate Laufzeit').map((p) => p.amount), [19.99]);
  assert.deepEqual(U.findPrices('€5 for 3 tickets').map((p) => p.amount), [5]);
});

test('payablePrices drops credits, savings, earlier prices and bonus amounts, and keeps what is paid', () => {
  assert.deepEqual(U.payablePrices('Pay €20 (was €50)').map((p) => p.amount), [20]);
  assert.deepEqual(U.payablePrices('Save €10 today: pay €40').map((p) => p.amount), [40]);
  assert.deepEqual(U.payablePrices('Statt 60 € nur 45 €').map((p) => p.amount), [45]);
  assert.deepEqual(U.payablePrices('Buy 2 €30 tickets for €60').map((p) => p.amount), [30, 60]);
  assert.deepEqual(U.payablePrices('-€5 credit, €12 due').map((p) => p.amount), [12]);
});

test('currency words: Franken, francs, Euro, Pfund, Kronen, złoty, forint', () => {
  const W = [['9 Franken pro Monat', 9, 'CHF'], ['9 Franken', 9, 'CHF'], ['9 francs par mois', 9, 'CHF'], ['9 franc', 9, 'CHF'], ['4,50 Euro', 4.5, 'EUR'], ['Euro 4,50', 4.5, 'EUR'], ['4,50 euros', 4.5, 'EUR'],
    ['5 Pfund pro Monat', 5, 'GBP'], ['Pfund 5', 5, 'GBP'], ['199 złoty', 199, 'PLN'], ['199 zloty', 199, 'PLN'], ['199 złotych', 199, 'PLN'], ['1200 forint', 1200, 'HUF']];
  for (const [text, amount, currency] of W) {
    const p = U.parsePrice(text);
    assert.ok(p, text);
    assert.deepEqual([p.amount, p.currency], [amount, currency], text);
    assert.ok(!p.ambiguous, text + ' is not ambiguous');
  }
  // a krone could be Swedish, Norwegian or Danish: read, and flagged
  for (const text of ['99 Kronen', '99 kroner', '99 kronor']) {
    const p = U.parsePrice(text);
    assert.ok(p && p.amount === 99 && p.ambiguous === true, text);
  }
  // counters: a weight, a name and a day are not money
  for (const s of ['1 Pfund Butter', '500 Pfund Kartoffeln', 'Frankenstein 5', 'a francophone 3', 'Fr. 10 Uhr']) assert.deepEqual(U.findPrices(s), [], s);
});

test('terms comparison: "Franken" prices and grouped whole prices are read (CHF 9 -> 15, 1.200,- €)', () => {
  const a = diffTerms('Das Abo kostet 9 Franken pro Monat.', 'Das Abo kostet 15 Franken pro Monat.');
  const price = a.commitmentChanges.find((c) => c.field === 'price');
  assert.ok(price, 'a price change is reported: ' + JSON.stringify(a.commitmentChanges));
  assert.match(JSON.stringify(price), /CHF|Franken/);
  const b = diffTerms('The plan costs 1.200,- € per month.', 'The plan costs 1.500,- € per month.');
  assert.ok(b.commitmentChanges.some((c) => c.field === 'price'), 'grouped whole price compared');
});

// ---- 15 Dec follow-up: every standalone fallback carries the core's grammar, checked on the same fixtures -----------------
function loadAlone(file) {
  const code = fs.readFileSync(path.join(ROOT, 'core', file), 'utf8');
  const sandbox = { console, setTimeout, clearTimeout };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: file });
  return sandbox.Veto;
}
const GROUPED = ['1.200,- €', '€ 1.200,-', '€1.200,-', '1.200,-€', "CHF 1'200.–", "1'200.– CHF", '1 200,- €', '€ 1.200.–', '1.200.– €', '1,200.- $', '12.345.678,- €', '19,- €', '€ 19.–'];
const WORDS = ['9 Franken', '9 francs', '4,50 Euro', 'Euro 4,50', '5 Pfund pro Monat', 'Pfund 5', '199 złoty', '199 zloty', '199 złotych', '1200 forint', '99 Kronen', '99 kroner', '99 kronor'];
const QTY = ['Buy 2 €30 tickets for €60', 'Buy 3 x €15 tickets', '19,99 € 12 Monate Laufzeit', '3 tickets: 12,50 €', '€5 for 3 tickets'];
// 15 Dec follow-up: compact notation, the quantity forms, a price with a unit or a multiplier after it (never read as a quantity), currency words
const COMPACT = ['19€99', 'Pay 19€99', 'Payer 5€50 maintenant', 'Nur 5£50', 'Buy 1.200€50', '2€30'];
const QTY_FORMS = ['2 € 30', '2 €30', 'Buy 2 € 99 tickets', 'Koop 2 € 99 tickets', 'Acheter 2 € 99 billets', 'Kaufe 2 EUR 99 Tickets', 'Buy 2€ 99', 'Buy iPhone 15 €40'];
const POSTFIX_THEN_NUMBER = ['Pay 90 € 20 GB', 'Pay 90 € 2 x €15', 'Ticket 9 € 14 Std', 'Zahle 90 € 20 GB', 'Payer 90 € 20 Go', 'Betaal 90 € 20 GB', 'Pay 9 € 14 h', 'Pay 90 € 20 mo', '10 € 15 € 20 €', '20 € 15 jours', 'Pay 9 € 10 % off'];
const WORDS_MORE = ['9 Pfund', '199 złoty', '1200 forint', 'Pay 99 kroner'];
const NOT_PRICES = ['19,99', 'Version 12.5', 'in 2026', 'SEKRET 12', '1 Pfund Butter', 'Fr. 10 Uhr', 'Frankenstein 5', '1.2000 items', 'BEUR 12', 'XEUR 12'];
const ALL_FIXTURES = CASES.map((c) => c[0]).concat(GROUPED, WORDS, QTY, COMPACT, QTY_FORMS, POSTFIX_THEN_NUMBER, WORDS_MORE);

const MODULES = ['veto-core.js', 'veto-sensor.js', 'veto-ocr.js', 'veto-html.js', 'veto-diff.js'];
const grammarOf = (file) => {
  const t = fs.readFileSync(path.join(ROOT, 'core', file), 'utf8');
  const i = t.indexOf('// money-grammar:begin'), j = t.indexOf('// money-grammar:end');
  assert.ok(i >= 0 && j > i, file + ': money-grammar markers');
  return t.slice(t.indexOf('\n', i) + 1, j).replace(/\r/g, '').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
};

test('the whole money grammar (numeral, currencies, compact, quantity, price) is the same code in the core and in every standalone copy', () => {
  const want = grammarOf('veto-core.js');
  for (const name of ['NUM', 'CUR_SYM', 'CUR_CODE', 'CUR', 'PRICE_COMPACT', 'PLAIN_INT', 'QTY_NOUN_AFTER', 'QTY_FORM', 'PRICE']) assert.ok(want.includes('const ' + name + ' = '), 'core has ' + name);
  for (const file of MODULES.slice(1)) assert.equal(grammarOf(file), want, file + ' money grammar drifted from veto-core.js');
});

test('the assembled price regex of each standalone copy is the core\'s', () => {
  const src = (file) => new Function(grammarOf(file) + '; return PRICE;')();
  const want = src('veto-core.js');
  for (const file of MODULES.slice(1)) assert.equal(src(file), want, file);
});

test('standalone sensor: the full fixture list reads like the core', () => {
  const alone = loadAlone('veto-sensor.js').sensor;
  for (const s of ALL_FIXTURES) {
    const want = U.parsePrice(s);
    const p = alone.parsePrice(s);
    assert.ok(p, 'sensor alone: ' + s);
    assert.deepEqual([p.amount, p.currency, !!p.ambiguous], [want.amount, want.currency, !!want.ambiguous], 'sensor alone: ' + s);
  }
  for (const s of NOT_PRICES) assert.equal(alone.parsePrice(s), undefined, 'sensor alone, not a price: ' + s);
});

test('standalone diff reader: the full fixture list reads like the core', () => {
  const alone = loadAlone('veto-diff.js').termsDiff;
  assert.equal(typeof alone._moneyIn, 'function');
  for (const s of ALL_FIXTURES) assert.equal(JSON.stringify(alone._moneyIn(s).map((p) => [p.amount, p.currency])), JSON.stringify(U.findPrices(s).map((p) => [p.amount, p.currency])), 'diff alone: ' + s);
  for (const s of NOT_PRICES) assert.equal(alone._moneyIn(s).length, 0, 'diff alone, not a price: ' + s);
});

test('standalone HTML reader: the full fixture list reads like the core', () => {
  const V = loadAlone('veto-html.js');
  const price = (s) => { const b = V.htmlToSnapshot('<main><button>' + s + '</button></main>', { url: 'https://shop.example/' }).elements.find((e) => e.role === 'button'); return b && b.price; };
  for (const s of ALL_FIXTURES) {
    const want = U.parsePrice(s), p = price(s);
    assert.ok(p, 'html alone: ' + s);
    assert.deepEqual([p.amount, p.currency], [want.amount, want.currency], 'html alone: ' + s);
  }
  for (const s of NOT_PRICES) assert.ok(!price(s), 'html alone, not a price: ' + s);
});

test('standalone OCR reader: the full fixture list reads like the core', () => {
  const alone = loadAlone('veto-ocr.js').ocr;
  assert.equal(typeof alone._parsePrice, 'function');
  for (const s of ALL_FIXTURES) {
    const want = U.parsePrice(s), p = alone._parsePrice(s);
    assert.ok(p, 'ocr alone: ' + s);
    assert.deepEqual([p.amount, p.currency], [want.amount, want.currency], 'ocr alone: ' + s);
  }
  for (const s of NOT_PRICES) assert.equal(alone._parsePrice(s), null, 'ocr alone, not a price: ' + s);
  // price discovery in a line of words, alone: a grouped whole price and a currency word
  const words = (text) => { const w = []; let cx = 60; for (const t of text.split(' ')) { const wd = Math.max(1, Math.round(t.length * 0.55 * 30)); w.push({ text: t, bbox: { x0: cx, y0: 100, x1: cx + wd, y1: 130 }, conf: 92 }); cx += wd + 9; } return w; };
  for (const s of ['Total 1.200,- €', 'Only 9 Franken', 'Now CHF 1\'200.–']) {
    const snap = alone.toSnapshot(words(s), { width: 780, height: 400, lang: 'en' });
    const want = U.parsePrice(s);
    assert.ok(snap.elements.some((e) => e.price && e.price.amount === want.amount && e.price.currency === want.currency), 'ocr alone line: ' + s + ' ' + JSON.stringify(snap.elements.map((e) => e.price)));
  }
});

// ---- 15 Dec round 3 (Codex verify of 9747890, findings 10, 17, 18): compact notation, spacing variants, grouped German amounts ------------------
test('compact "19€99" is major and minor units; a spaced "2 € 99" is a quantity and a price', () => {
  for (const [t, amount, currency] of [['Pay 19€99', 19.99, 'EUR'], ['Payer 5€50 maintenant', 5.5, 'EUR'], ['Nur 5£50', 5.5, 'GBP'], ['Buy 1.200€50', 1200.5, 'EUR'], ['19,99€', 19.99, 'EUR'], ['2€30', 2.3, 'EUR']]) {
    const p = U.parsePrice(t);
    assert.ok(p, t);
    assert.deepEqual([p.amount, p.currency], [amount, currency], t);
    assert.deepEqual(U.findPrices(t).map((x) => x.amount), [amount], t + ': one price');
  }
  // the quantity in front of the symbol is not the price, with a space on either side of the symbol or none after the number
  for (const [t, amount] of [['Buy 2 €30 tickets', 30], ['Buy 2 € 99 tickets', 99], ['Buy 2 €99', 99], ['Buy 2€ 99', 99], ['Koop 2 € 99 tickets', 99], ['Acheter 2 € 99 billets', 99], ['Kaufe 2 EUR 99 Tickets', 99], ['Buy iPhone 15 €40', 40]]) {
    assert.deepEqual(U.findPrices(t).map((x) => x.amount), [amount], t);
  }
  // counters: a price with a symbol after it, followed by a number, a share, a duration or another price, is still that price
  assert.deepEqual(U.findPrices('10 € 15 € 20 €').map((x) => x.amount), [10, 15, 20]);
  assert.deepEqual(U.findPrices('20 € 15 jours').map((x) => x.amount), [20]);
  assert.deepEqual(U.findPrices('Pay 9 € 10 % off').map((x) => x.amount), [9]);
  assert.deepEqual(U.findPrices('9,99 € 15 jours').map((x) => x.amount), [9.99]);
  assert.deepEqual(U.findPrices('2 000 € 15 jours').map((x) => x.amount), [2000]);
  assert.deepEqual(U.findPrices('€5 for 3 tickets').map((x) => x.amount), [5]);
});

test('pay verbs: German "Jetzt 1.200,00 € zahlen" is a payment; "Zahlen und Fakten" and an info phrase are not; "information" inside a pay label does not make it info', () => {
  for (const t of ['Jetzt 1.200,00 € zahlen', 'Sofort 1.200,00 € zahlen', 'Jetzt 25,00 € zahlen', 'Jetzt per Karte zahlen', 'Zahle 1.200,00 € jetzt', 'Zahle 25 €', 'Jetzt zahlen']) assert.equal(U.isCommit(t), true, t);
  for (const t of ['Zahlen und Fakten', 'Jetzt Zahlen und Fakten entdecken', 'Jetzt. Zahlen im Überblick']) assert.equal(U.isCommit(t), false, t);
  for (const t of ['Pay with saved information', 'Pay and get help', 'Pay with saved info', 'Betalen met opgeslagen informatie', 'Payer avec les informations enregistrées', 'Jetzt mit gespeicherten Informationen zahlen', 'Pay €25 (info)']) assert.equal(U.isCommit(t), true, t);
  for (const t of ['How to pay', 'Hoe betalen', 'Comment payer', 'Comment payer ?', 'Wie zahle ich', 'Betalen: meer info', 'Pay (info)', 'Pay: learn more', 'Payer par virement : info', 'Learn more about how to pay', 'payment information']) assert.equal(U.isCommit(t), false, t);
});

test('billing-period adjectives (weekly, monthly, wekelijks, hebdomadaire, wöchentlich) are periods in every language', () => {
  const per = (t) => { const s = core.analyze({ text: t, elements: [{ id: 'b', role: 'button', text: 'Pay now', group: 'pay', layer: 1, prominence: 1 }], terms: [] }); return s.commitment && s.commitment.price && s.commitment.price.value && s.commitment.price.value.period; };
  for (const [t, p] of [['€9.99 monthly. Minimum term 12 months.', 'month'], ['€9.99 weekly. Minimum term 12 months.', 'week'], ['€ 9,99 maandelijks. Minimale looptijd 12 maanden.', 'month'], ['€ 9,99 wekelijks. Minimale looptijd 12 maanden.', 'week'],
    ['9,99 € mensuel. Engagement de 12 mois.', 'month'], ['9,99 € hebdomadaire. Engagement de 12 mois.', 'week'], ['9,99 € wöchentlich. Mindestlaufzeit 12 Monate.', 'week'], ['9,99 € vierwöchentlich. Mindestlaufzeit 12 Monate.', '4 weeks']]) assert.equal(per(t), p, t);
});
