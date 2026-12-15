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

// ---- Audit fixes: exact cheapest plan for any pack size, one currency per plan ----
const tc = (b, u, bal = 0) => core.util.trueCostFor(b, u, bal);

test('cheapest plan: a huge pack does not beat a small exact one', () => {
  const r = tc([{ units: 99, price: 1, currency: 'EUR' }, { units: 500000, price: 99, currency: 'EUR' }], 99);
  assert.equal(r.spend.amount, 1);
  assert.deepEqual(r.plan.map((p) => [p.units, p.count]), [[99, 1]]);
  assert.equal(r.leftoverUnits, 0);
});

test('cheapest plan: a pack bigger than the need is still an option', () => {
  const r = tc([{ units: 100, price: 5 }, { units: 100000, price: 6 }], 150);
  assert.equal(r.spend.amount, 6);
  assert.deepEqual(r.plan.map((p) => [p.units, p.count]), [[100000, 1]]);
});

test('cheapest plan: matches exhaustive search on 200 seeded random pack sets (1..300 units)', () => {
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  for (let t = 0; t < 200; t++) {
    const n = ri(2, 4);
    const bundles = [];
    const used = new Set();
    while (bundles.length < n) { const u = ri(5, 400); if (!used.has(u)) { used.add(u); bundles.push({ units: u, price: ri(1, 60) / 4 + 0.25, currency: 'EUR' }); } }
    // exhaustive: best (cost, leftover, packs) over all counts, each count up to ceil(300/units)+1
    const cents = bundles.map((b) => Math.round(b.price * 100));
    for (let want = 1; want <= 300; want += 1 + (want > 40 ? ri(0, 6) : 0)) {
      let best = null;
      const rec = (i, units, cost, packs) => {
        if (i === bundles.length) {
          if (units < want) return;
          const key = [cost, units - want, packs];
          if (!best || key[0] < best[0] || (key[0] === best[0] && (key[1] < best[1] || (key[1] === best[1] && key[2] < best[2])))) best = key;
          return;
        }
        const max = Math.ceil(want / bundles[i].units) + 1;
        for (let k = 0; k <= max; k++) rec(i + 1, units + k * bundles[i].units, cost + k * cents[i], packs + k);
      };
      rec(0, 0, 0, 0);
      const r = tc(bundles, want);
      const packs = r.plan.reduce((a, p) => a + p.count, 0);
      assert.equal(Math.round(r.spend.amount * 100), best[0], `case ${t} want ${want}: cost`);
      assert.equal(r.leftoverUnits, best[1], `case ${t} want ${want}: leftover`);
      assert.equal(packs, best[2], `case ${t} want ${want}: packs`);
    }
  }
});

test('cheapest plan: mixed currencies are never summed (main currency wins, EUR on a tie)', () => {
  const mixed = [{ units: 100, price: 2, currency: 'EUR' }, { units: 200, price: 3, currency: 'USD' }];
  const r = tc(mixed, 200);
  assert.equal(r.spend.currency, 'EUR');
  assert.deepEqual(r.plan.map((p) => [p.units, p.count, p.currency]), [[100, 2, 'EUR']]);
  assert.equal(r.spend.amount, 4);
  const usdMajor = [{ units: 100, price: 2, currency: 'USD' }, { units: 300, price: 5, currency: 'USD' }, { units: 100, price: 1.5, currency: 'EUR' }];
  const r2 = tc(usdMajor, 300);
  assert.equal(r2.spend.currency, 'USD');
  assert.equal(r2.spend.amount, 5);
});

test('report: packs in two currencies give a one-currency plan and keep each bundle currency', () => {
  const txt = 'Top up shards: 500 shards €4.99. 1,100 shards €9.99. 2,800 shards $24.99. Mythic Skin 1,000 shards.';
  const r = core.analyze({ url: 'https://shop.game.example.test/', title: '', lang: 'en', text: txt, elements: [{ id: 't', role: 'text', text: txt, layer: 1 }], terms: [] }, { useTiny: false, context: {} });
  assert.ok(r.gameMoney);
  assert.deepEqual(r.gameMoney.bundles.map((b) => b.currency), ['EUR', 'EUR', 'USD']);
  if (r.trueCost) {
    assert.equal(r.trueCost.spend.currency, 'EUR');
    assert.ok(r.trueCost.plan.every((p) => p.currency === 'EUR'));
  }
});

// ---- Audit fixes (second pass): very large needs, packs deduplicated per currency, invalid prices ----
// Reference: cheapest cost (cents) to cover at least `want` units, plain DP over 0..want.
function refCost(bundles, want) {
  const c = bundles.map((b) => Math.round(b.price * 100));
  const f = new Float64Array(want + 1);
  for (let x = 1; x <= want; x++) {
    let best = Infinity;
    for (let i = 0; i < bundles.length; i++) { const v = c[i] + f[Math.max(0, x - bundles[i].units)]; if (v < best) best = v; }
    f[x] = best;
  }
  return f[want];
}
function bOnlyCost(bundles, want) {
  let b = bundles[0];
  for (const p of bundles) if (p.price * b.units < b.price * p.units || (p.price * b.units === b.price * p.units && p.units > b.units)) b = p;
  return Math.ceil(want / b.units) * Math.round(b.price * 100);
}

test('cheapest plan: 2,000,001 units from a 1-unit and a 2-unit pack costs 2,000,001 (the bad coarse grid gave 100,000,100)', () => {
  const r = tc([{ units: 1, price: 1, currency: 'EUR' }, { units: 2, price: 100, currency: 'EUR' }], 2000001);
  assert.equal(r.spend.amount, 2000001);
  assert.equal(r.leftoverUnits, 0);
  assert.deepEqual(r.plan.map((p) => [p.units, p.count]), [[1, 2000001]]);
});

test('cheapest plan: needs up to 5e6 match the reference DP, never beat or exceed the best-value-only plan, never fall short', () => {
  let seed = 777;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  for (let t = 0; t < 12; t++) {
    const n = ri(2, 4);
    const bundles = [];
    const used = new Set();
    while (bundles.length < n) { const u = ri(1, 40); if (!used.has(u)) { used.add(u); bundles.push({ units: u, price: ri(1, 400) / 100 + 0.01 * u / 4, currency: 'EUR' }); } }
    const want = ri(2000001, 5000000);
    const r = tc(bundles, want);
    const got = Math.round(r.spend.amount * 100);
    const gotUnits = r.plan.reduce((a, p) => a + p.units * p.count, 0);
    assert.ok(gotUnits >= want, `case ${t}: never short`);
    assert.equal(r.leftoverUnits, gotUnits - want);
    assert.ok(got <= bOnlyCost(bundles, want), `case ${t}: not dearer than best-value-only`);
    assert.equal(got, refCost(bundles, want), `case ${t}: equals the DP`);
  }
});

test('cheapest plan: huge pack sizes fall back to best-value packs and never come out short', () => {
  const r = tc([{ units: 1500000, price: 10, currency: 'EUR' }, { units: 2000000, price: 14, currency: 'EUR' }], 9999999);
  const units = r.plan.reduce((a, p) => a + p.units * p.count, 0);
  assert.ok(units >= 9999999 && r.spend.amount > 0 && Number.isFinite(r.spend.amount));
});

test('invalid packs (NaN, zero, negative price; fractional or zero units) are ignored, never poison the total', () => {
  const good = [{ units: 100, price: 2, currency: 'EUR' }, { units: 300, price: 5, currency: 'EUR' }];
  const bad = [{ units: 50, price: NaN, currency: 'EUR' }, { units: 60, price: 0, currency: 'EUR' }, { units: 70, price: -1, currency: 'EUR' }, { units: 80, price: Infinity, currency: 'EUR' }, { units: 1.5, price: 1, currency: 'EUR' }, { units: 0, price: 1, currency: 'EUR' }];
  const clean = tc(good, 400);
  const dirty = tc([...bad, ...good], 400);
  assert.ok(dirty && Number.isFinite(dirty.spend.amount));
  assert.deepEqual(dirty.plan, clean.plan);
  assert.equal(dirty.spend.amount, clean.spend.amount);
  assert.equal(core.util.cheapestPlan(bad, 100), null);
  assert.equal(tc(bad, 100), null);
  const direct = core.util.cheapestPlan([bad[0], ...good], 400);
  assert.deepEqual(direct.counts, [0, 1, 1]);
  assert.ok(Number.isFinite(direct.cents));
});

test('report: a cheaper dollar pack does not replace the same-size euro pack before the currency is chosen', () => {
  const txt = 'Top up shards: 500 shards €4.99. 1,100 shards €9.99. 2,800 shards €24.99. 1,100 shards $5.99. Mythic Skin 1,200 shards.';
  const r = core.analyze({ url: 'https://shop.game.example.test/', title: '', lang: 'en', text: txt, elements: [{ id: 't', role: 'text', text: txt, layer: 1 }], terms: [] }, { useTiny: false, context: {} });
  assert.ok(r.trueCost, 'a plan exists');
  assert.equal(r.trueCost.plan[0].currency, 'EUR');
  assert.ok(r.trueCost.plan.every((p) => p.currency === 'EUR'));
  const eur1100 = r.trueCost.bundles.find((b) => b.units === 1100 && b.currency === 'EUR');
  assert.ok(eur1100 && eur1100.price === 9.99, 'the euro 1,100 pack keeps its own price');
  assert.ok(r.trueCost.bundles.some((b) => b.units === 1100 && b.currency === 'USD'));
});

// ---- Audit fixes: bounded work, a fallback close to the optimum, the balance survives a missing trueCost ----

test('cheapest plan: {2,000,000 for 100, 1 for 1} for 2,000,001 units costs 101 (not 200), marked approx or exact', () => {
  const r = tc([{ units: 1, price: 1, currency: 'EUR' }, { units: 2000000, price: 100, currency: 'EUR' }], 2000001);
  assert.equal(r.spend.amount, 101);
  assert.equal(r.leftoverUnits, 0);
});

test('cheapest plan: 120 random packs and a need of 2e6 finish in under 300 ms and are never short', () => {
  let seed = 777;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const packs = [];
  for (let i = 0; i < 120; i++) packs.push({ units: 50 + Math.floor(rnd() * 5000), price: Math.round((1 + rnd() * 200) * 100) / 100, currency: 'EUR' });
  const t0 = Date.now();
  const p = core.util.cheapestPlan(packs, 2e6);
  const ms = Date.now() - t0;
  assert.ok(p && p.units >= 2e6, 'never short');
  assert.ok(ms < 300, 'took ' + ms + ' ms');
});

test('report.gameMoney.balance: a balance that already covers the item is kept, and trueCost says outright that nothing is to be bought', () => {
  const txt = ['Coral Crown. 120 gems.', 'You have 150 gems.', 'Top up gems: 120 gems €1.99. 650 gems €9.99. 1,400 gems €19.99.', 'Buy now'].join('\n');
  const els = [{ id: 'a', role: 'text', text: 'Coral Crown. 120 gems.', layer: 1 }, { id: 'b', role: 'text', text: 'You have 150 gems.', layer: 1 }, { id: 'c', role: 'text', text: 'Top up gems: 120 gems €1.99. 650 gems €9.99. 1,400 gems €19.99.', layer: 1 }, { id: 'd', role: 'button', group: 'cta', text: 'Buy now', layer: 1, prominence: 1 }];
  const r = core.analyze({ url: 'https://shop.game.example.test/', title: '', lang: 'en', text: txt, elements: els, terms: [] }, { useTiny: false, context: {} });
  assert.ok(r.gameMoney, 'gameMoney');
  assert.ok(r.trueCost, 'covered result');
  assert.equal(r.trueCost.covered, true);
  assert.deepEqual(r.trueCost.spend, { amount: 0, currency: 'EUR' });
  assert.deepEqual(r.trueCost.plan, []);
  assert.equal(r.trueCost.leftoverUnits, 30);
  assert.equal(r.gameMoney.balance, 150);
});
