// Game money calculator (14 Dec): "how many do you need?" works out the cheapest packs for any amount (Veto.util.trueCostFor),
// and the report carries the packs found on the page (report.gameMoney), also when Veto cannot tell which item the person wants.
// Fictional shops only. Run: node --test test/calc.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = require(path.join(ROOT, 'core/veto-core.js'));
const calc = core.util.trueCostFor;

const PACKS = [{ units: 500, price: 4.99, currency: 'EUR' }, { units: 1100, price: 9.99, currency: 'EUR' }, { units: 2800, price: 24.99, currency: 'EUR' }];

test('calculator: 1,800 units -> 4 x 500 for 19.96, 200 left over', () => {
  const r = calc(PACKS, 1800, 0);
  assert.deepEqual(r.plan.map((p) => [p.count, p.units]), [[4, 500]]);
  assert.equal(r.spend.amount, 19.96);
  assert.equal(r.leftoverUnits, 200);
  assert.equal(r.leftoverValue.amount, 2);
});

test('calculator: an exact pack, a balance, and amounts that need several pack sizes', () => {
  assert.equal(calc(PACKS, 1100, 0).spend.amount, 9.99);
  assert.equal(calc(PACKS, 1100, 0).leftoverUnits, 0);
  const withBalance = calc(PACKS, 1800, 700);     // 1,100 still needed
  assert.equal(withBalance.spend.amount, 9.99);
  assert.equal(withBalance.leftoverUnits, 0);
  const big = calc(PACKS, 5000, 0);
  assert.ok(big.spend.amount > 0 && big.plan.reduce((s, p) => s + p.count * p.units, 0) >= 5000);
  const none = calc(PACKS, 300, 400);             // already enough
  assert.equal(none.spend.amount, 0);
});

test('calculator: nonsense input gives no answer instead of a wrong one', () => {
  assert.equal(calc(PACKS, 0, 0), null);
  assert.equal(calc(PACKS, -5, 0), null);
  assert.equal(calc(PACKS, 'abc', 0), null);
  assert.equal(calc([], 1800, 0), null);
  assert.equal(calc(PACKS, 1e9, 0), null);
});

const shop = (lang, text) => ({ url: 'https://shop.game.example.test/store', title: '', lang, text, elements: [], terms: [] });

test('report.gameMoney: the packs are there even when Veto cannot tell what the person wants (EN/NL/FR/DE)', () => {
  const pages = {
    en: 'Gem store. Top up your gems. 500 gems €4.99. 1,100 gems €9.99. 2,800 gems €24.99. Your balance: 0 gems.',
    nl: 'Juwelenwinkel. Vul je juwelen aan. 500 juwelen €4,99. 1.100 juwelen €9,99. 2.800 juwelen €24,99. Je saldo: 0 juwelen.',
    fr: 'Boutique de gemmes. Rechargez vos gemmes. 500 gemmes 4,99 €. 1 100 gemmes 9,99 €. 2 800 gemmes 24,99 €. Votre solde : 0 gemmes.',
    de: 'Edelsteinladen. Lade deine Edelsteine auf. 500 Edelsteine 4,99 €. 1.100 Edelsteine 9,99 €. 2.800 Edelsteine 24,99 €. Dein Guthaben: 0 Edelsteine.'
  };
  for (const [lang, text] of Object.entries(pages)) {
    const r = core.analyze(shop(lang, text), { useTiny: false, context: {} });
    assert.ok(r.gameMoney, lang + ': gameMoney');
    assert.deepEqual(r.gameMoney.bundles.map((b) => b.units), [500, 1100, 2800], lang);
    const c = calc(r.gameMoney.bundles, 1800, r.gameMoney.balance);
    assert.equal(c.spend.amount, 19.96, lang);
  }
});

test('report.gameMoney: no packs, no calculator (a price list of things is not game money)', () => {
  const r = core.analyze(shop('nl', 'Bakkerij. 6 croissants € 7,50. 12 croissants € 14. Bestel online.'), { useTiny: false, context: {} });
  assert.equal(r.gameMoney, null);
});

test('item pick: "Buy 650 gems" is a pack being bought, the outfit price is the item (EN/NL/FR/DE)', () => {
  const pages = {
    en: ['Coral Crown. 800 gems. Offer ends in 01:59:43.', 'Top up gems: 120 gems €1.99. 650 gems €9.99. 1,400 gems €19.99.', 'Buy 650 gems'],
    nl: ['Koraalkroon. 800 juwelen. Aanbod eindigt over 01:59:43.', 'Juwelen bijkopen: 120 juwelen €1,99. 650 juwelen €9,99. 1.400 juwelen €19,99.', 'Koop 650 juwelen'],
    fr: ['Couronne de corail. 800 perles. Offre se termine dans 01:59:43.', 'Recharger des perles : 120 perles 1,99 €. 650 perles 9,99 €. 1 400 perles 19,99 €.', 'Acheter 650 perles'],
    de: ['Korallenkrone. 800 Perlen. Angebot endet in 01:59:43.', 'Perlen aufladen: 120 Perlen 1,99 €. 650 Perlen 9,99 €. 1.400 Perlen 19,99 €.', 'Kaufe 650 Perlen']
  };
  for (const [lang, [itemTxt, packs, cta]] of Object.entries(pages)) {
    const els = [{ id: 'item', role: 'text', text: itemTxt, layer: 1 }, { id: 'packs', role: 'text', text: packs, layer: 1 }, { id: 'buy', role: 'button', group: 'cta', text: cta, layer: 1, prominence: 1 }];
    const r = core.analyze({ url: 'https://shop.game.example.test/', title: '', lang, text: [itemTxt, packs, cta].join('\n'), elements: els, terms: [] }, { useTiny: false, context: {} });
    assert.ok(r.trueCost, lang + ': trueCost');
    assert.equal(r.trueCost.item.units, 800, lang);
    assert.equal(r.trueCost.spend.amount, 13.93, lang + ' (7 x 120 is the cheapest way to 800)');
  }
});
