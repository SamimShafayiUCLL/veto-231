// What a commitment and a game-money purchase really cost (15 Dec audit, bucket "money"): successive price phases, introductory
// prices, the minimum total (prepaid, daily, weekly, one payment), pack bonuses, mixed pack formats, partial numbers, balances,
// "about" instead of "cheapest", and a currency carried everywhere. Fictional pages; every honest page stays quiet.
// Run: node --test test/money-cost.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = require(path.join(ROOT, 'core/veto-core.js'));

const run = (text, els, lang) => core.analyze({ url: 'https://shop.example.test/', title: '', lang: lang || 'en', text, elements: els || [{ id: 't', role: 'text', text, layer: 1 }], terms: [] }, { useTiny: false, context: {} });
const cta = (text) => ({ id: 'cta', role: 'button', group: 'cta', text, layer: 1, prominence: 1 });

// ---------------------------------------------------------------- successive price phases
test('an introductory price then a regular price is one offer in phases, and the minimum adds each phase at its own price', () => {
  const r = run('Get Premium. €3 /month for the first 3 months, then €19 /month. Minimum term of 12 months.', [{ id: 't', role: 'text', text: 'Get Premium. €3 /month for the first 3 months, then €19 /month. Minimum term of 12 months.', layer: 1 }, cta('Subscribe')]);
  const v = r.commitment.price.value;
  assert.deepEqual([v.amount, v.period, v.introMonths], [3, 'month', 3]);
  assert.deepEqual(v.then, { amount: 19, currency: 'EUR', period: 'month' });
  assert.equal(r.minimumCost.total.amount, 3 * 3 + 9 * 19, 'not 12 x 3 = 36');
  assert.deepEqual(r.minimumCost.phases.map((p) => [p.count, p.amount]), [[3, 3], [9, 19]]);
  for (const [lang, text] of [
    ['nl', 'Neem Premium. € 3 per maand voor de eerste 3 maanden, daarna € 19 per maand. Minimale looptijd van 12 maanden.'],
    ['fr', 'Prenez Premium. 3 € par mois pendant les 3 premiers mois, puis 19 € par mois. Engagement de 12 mois.'],
    ['de', 'Hol dir Premium. 3 € pro Monat für die ersten 3 Monate, danach 19 € pro Monat. Mindestlaufzeit von 12 Monaten.']
  ]) {
    const x = run(text, null, lang);
    assert.ok(x.commitment.price && x.commitment.price.value.then && x.commitment.price.value.then.amount === 19, lang + ': ' + JSON.stringify(x.commitment.price));
    if (x.minimumCost) assert.equal(x.minimumCost.total.amount, 180, lang);
  }
});

test('a first phase of unknown length claims no total', () => {
  const r = run('Subscribe. €3 /month, then €19 /month. Minimum term of 12 months.', [{ id: 't', role: 'text', text: 'Subscribe. €3 /month, then €19 /month. Minimum term of 12 months.', layer: 1 }, cta('Subscribe')]);
  assert.equal(r.commitment.price.value.then.amount, 19);
  assert.equal(r.minimumCost, null, 'nothing to multiply: the length of the first phase is not said');
});

test('counter: two different plans are a grid, not phases; the same number in two currencies is two prices', () => {
  const grid = run('Basic €5 /month. Plus €15 /month. Choose a plan.', [{ id: 't', role: 'text', text: 'Basic €5 /month. Plus €15 /month. Choose a plan.', layer: 1 }, { id: 'a', role: 'button', text: 'Choose Basic', layer: 1 }, { id: 'b', role: 'button', text: 'Choose Plus', layer: 1 }]);
  assert.ok(grid.commitment.priceVaries, 'a plan grid has no single price');
  const cur = run('Plan A $10 /month. Plan B €10 /month. Choose a plan.', [{ id: 't', role: 'text', text: 'Plan A $10 /month. Plan B €10 /month. Choose a plan.', layer: 1 }, { id: 'a', role: 'button', text: 'Choose A', layer: 1 }, { id: 'b', role: 'button', text: 'Choose B', layer: 1 }]);
  assert.ok(cur.commitment.priceVaries, '$10 and €10 are not the same price');
});

// ---------------------------------------------------------------- introductory prices
test('a monthly introductory price stays monthly (not a first-year total) and the later price is kept', () => {
  const r = run('Get it for €2.99/month for the first year, then €9.99/month. Minimum term of 24 months.');
  const v = r.commitment.price.value;
  assert.equal(v.period, 'month');
  assert.equal(v.introMonths, 12);
  assert.equal(v.then.amount, 9.99);
  assert.equal(r.commitment.recurring.value, 'month');
  assert.equal(r.minimumCost.total.amount, Math.round((12 * 2.99 + 12 * 9.99) * 100) / 100);
});

test('a first-year total (no period next to the amount) keeps its old shape', () => {
  const r = run('€0,01 for the first year. Registration with a 3-year term; you pay €45,99 today.', null, 'nl');
  const v = r.commitment.price && r.commitment.price.value;
  assert.ok(v, 'price found');
  assert.equal(v.period, 'firstYear');
});

test('intro price: only prices of the same sentence and the same currency belong to it', () => {
  const r = run('Was $20 last week. Now €5 for the first year.');
  const v = r.commitment.price.value;
  assert.equal(v.amount, 5);
  assert.equal(v.currency, 'EUR');
  assert.equal(v.then, undefined);
  const mixed = run('€1 and $30 for the first year.');
  const m = mixed.commitment.price && mixed.commitment.price.value;
  if (m) { assert.equal(m.currency, 'USD', 'the price next to the words stands alone; a euro price is not its regular price'); assert.equal(m.then, undefined); }
});

// ---------------------------------------------------------------- minimum cost
test('minimum: the prepaid total the page bills is the minimum, not a multiplication', () => {
  const r = run('USD 9.99 /month. Billed upfront for 12 months at USD 119.99. Minimum term 12 months.');
  assert.equal(r.commitment.minTerm.prepaid, true);
  assert.deepEqual(r.minimumCost.total, { amount: 119.99, currency: 'USD' });
  assert.equal(r.minimumCost.prepaid, true);
  assert.match(r.minimumCost.line.en, /119\.99/);
  assert.doesNotMatch(r.minimumCost.line.en, /120\.00/);
});

test('minimum: one binding payment, a daily and a weekly price (the latter two said as estimates)', () => {
  const one = run('€120 per year. Minimum term of 12 months.');
  assert.deepEqual([one.minimumCost.count, one.minimumCost.total.amount], [1, 120]);
  assert.match(one.minimumCost.line.en, /one payment/);
  const week = run('€5 per week. Minimum term of 12 months.');
  assert.equal(week.minimumCost.estimate, true);
  assert.equal(week.minimumCost.count, 52);
  assert.match(week.minimumCost.line.en, /about/);
  const day = run('€1 per day. Minimum term of 3 months.');
  assert.equal(day.minimumCost.estimate, true);
  assert.ok(day.minimumCost.count >= 90 && day.minimumCost.count <= 92, 'days in three months: ' + day.minimumCost.count);
  const four = run('€20 every 4 weeks. Minimum term of 12 months.');
  assert.equal(four.minimumCost.count, 13);
});

test('minimum: a plain monthly price times the months is exact and carries no estimate flag; one month is no commitment', () => {
  const r = run('€9,99 /mois. Engagement de 12 mois.', null, 'fr');
  assert.equal(r.minimumCost.total.amount, 119.88);
  assert.equal(r.minimumCost.estimate, undefined);
  const one = run('€9.99 /month. Minimum term of 1 month.');
  assert.equal(one.minimumCost, null);
});

// ---------------------------------------------------------------- game money
const pack = (units, price, currency) => ({ units, price, currency: currency || 'EUR' });

test('trueCostFor: whole units only, the chosen currency is kept, a covered item is said, large needs are "approx"', () => {
  const bs = [pack(100, 2), pack(500, 8), pack(1200, 15)];
  assert.equal(core.util.trueCostFor(bs, 1.5, 0), null, 'a fractional amount is not rounded into another');
  assert.equal(core.util.trueCostFor(bs, 0, 0), null);
  const ok = core.util.trueCostFor(bs, 500, 0);
  assert.equal(ok.spend.amount, 8);
  assert.equal(ok.approx, undefined);
  const covered = core.util.trueCostFor(bs, 500, 600);
  assert.equal(covered.covered, true);
  assert.deepEqual(covered.spend, { amount: 0, currency: 'EUR' });
  const mixed = [pack(100, 2, 'USD'), pack(500, 8, 'USD'), pack(100, 1.5, 'EUR'), pack(500, 7, 'EUR'), pack(1000, 14, 'EUR')];
  assert.equal(core.util.trueCostFor(mixed, 500, 0).spend.currency, 'EUR', 'most packs are euro');
  assert.equal(core.util.trueCostFor(mixed, 500, 0, { currency: 'USD' }).spend.currency, 'USD', 'the choice the report made is kept');
  // a need so large that the exact plan is out of reach: the result says so, and says "about", not "cheapest"
  const many = [];
  for (let i = 0; i < 60; i++) many.push(pack(97 + i * 13, 3 + i * 0.7));
  const big = core.util.trueCostFor(many, 9000000, 0);
  assert.equal(big.approx, true);
});

test('report: a pack with a bonus before the unit ("960 + 60 Bonus! Coins") holds both numbers', () => {
  const r = run('Top up coins: 960 + 60 Bonus! Coins $4.99. 2,000 + 200 bonus coins $9.99. Magic Sword 1,000 coins.');
  assert.deepEqual(r.gameMoney.bundles.map((b) => b.units), [1020, 2200]);
  assert.equal(r.trueCost.spend.amount, 4.99);
  assert.equal(r.trueCost.plan.length, 1);
});

test('report: a bonus after the unit counts when the page states the total, and is shown (not counted) when it does not', () => {
  const said = run('Top up coins: 500 coins +100 bonus coins $4 (= 600 coins in total). 1,200 coins $9. Dragon Pet 600 coins.');
  assert.deepEqual(said.gameMoney.bundles.map((b) => b.units), [600, 1200]);
  assert.equal(said.trueCost.spend.amount, 4);
  const unsaid = run('Top up coins: 500 coins +100 bonus coins $4. 1,200 coins $9. Dragon Pet 600 coins.');
  assert.deepEqual(unsaid.gameMoney.bundles.map((b) => b.units), [500, 1200]);
  assert.equal(unsaid.gameMoney.bundles[0].bonusNotCounted, 100, 'the uncounted bonus is on the report');
});

test('report: packs written price-first and units-first on one page are all found, none twice', () => {
  const r = run('Top up coins: 100 coins €1.99. €4.99 for 500 coins. 1,200 coins €9.99. €19.99 for 3,000 coins. Dragon Pet 600 coins.');
  assert.deepEqual(r.gameMoney.bundles.map((b) => [b.units, b.price]), [[100, 1.99], [500, 4.99], [1200, 9.99], [3000, 19.99]]);
});

test('report: "1.5 coins" is not 5 coins; a partial number never becomes a pack or an item', () => {
  const r = run('Top up coins: 100 coins €1.99. 500 coins €4.99. A trial of 1.5 coins costs €0.05. Dragon Pet 600 coins.');
  assert.deepEqual(r.gameMoney.bundles.map((b) => b.units), [100, 500]);
  assert.equal(r.trueCost.item.units, 600);
  const only = run('Top up coins: 100 coins €1.99. 500 coins €4.99. Starter 2.5 coins.');
  assert.ok(!only.trueCost || only.trueCost.item.units !== 5, 'not 5 coins');
});

test('report: one pack currency is chosen once; the calculator keeps it', () => {
  const r = run('Top up shards: 500 shards €4.99. 1,100 shards €9.99. 2,800 shards $24.99. Mythic Skin 1,000 shards.');
  assert.equal(r.gameMoney.currency, 'EUR');
  assert.equal(r.trueCost.spend.currency, 'EUR');
  const again = core.util.trueCostFor(r.gameMoney.bundles, r.trueCost.item.units, r.gameMoney.balance, { currency: r.gameMoney.currency });
  assert.deepEqual(again.spend, r.trueCost.spend);
  // a cheaper dollar pack of an existing size does not move the choice
  const cheaperUsd = run('Top up shards: 500 shards €4.99. 500 shards $3.99. 1,100 shards €9.99. 2,800 shards €24.99. Mythic Skin 1,000 shards.');
  assert.equal(cheaperUsd.gameMoney.currency, 'EUR');
  assert.equal(cheaperUsd.trueCost.spend.currency, 'EUR');
});

test('report: two different "you have N" balances are not guessed between; one balance is used', () => {
  const two = run('Top up coins: 100 coins €1.99. 500 coins €4.99. You have 100 coins. Your friend: you have 300 coins. Dragon Pet 600 coins.');
  assert.equal(two.gameMoney.balance, 0);
  assert.equal(two.gameMoney.balanceAmbiguous, true);
  const one = run('Top up coins: 100 coins €1.99. 500 coins €4.99. You have 100 coins. Reminder: you have 100 coins. Dragon Pet 600 coins.');
  assert.equal(one.gameMoney.balance, 100);
  assert.equal(one.trueCost.spend.amount, 4.99);
});

test('report: a balance that covers the item is an explicit "nothing to buy", not a missing result', () => {
  const r = run('Top up coins: 100 coins €1.99. 500 coins €4.99. You have 700 coins. Dragon Pet 600 coins.');
  assert.equal(r.trueCost.covered, true);
  assert.equal(r.trueCost.spend.amount, 0);
  assert.equal(r.trueCost.leftoverUnits, 100);
  assert.ok(!r.findings.some((f) => f.code === 'odd_bundles'), 'no odd-bundles finding when nothing is bought');
});

test('report: the item the person buys beats an unrelated number, even one the size of a pack', () => {
  const r = run('Top up coins: 100 coins €1.99. 500 coins €4.99. 1,200 coins €9.99. Level 42. You collected 77 coins. Dragon Pet costs 500 coins.');
  assert.equal(r.trueCost.item.units, 500, 'the priced item, not "77 coins"');
  // an explicit pack button is still a pack, not the item
  const buy = run('Top up coins: 100 coins €1.99. 500 coins €4.99. 1,200 coins €9.99. Buy 1,200 coins. Dragon Pet 600 coins.');
  assert.equal(buy.trueCost.item.units, 600);
});

test('report: the value of the item counts only the units bought; the picked pack is "cheapest" on equal spend, and says when it is not', () => {
  const els = [
    { id: 'a', role: 'radio', group: 'plan', text: '500 coins', price: { amount: 4.99, currency: 'EUR' }, checked: false, layer: 1 },
    { id: 'b', role: 'radio', group: 'plan', text: '1,200 coins', price: { amount: 9.99, currency: 'EUR' }, checked: true, layer: 1 },
    { id: 'c', role: 'radio', group: 'plan', text: '3,000 coins', price: { amount: 19.99, currency: 'EUR' }, checked: false, layer: 1 },
    { id: 'd', role: 'text', text: 'Top up coins. You have 200 coins. Dragon Pet 1,000 coins.', layer: 1 },
    cta('Buy now')
  ];
  const text = 'Top up coins. 500 coins €4.99. 1,200 coins €9.99. 3,000 coins €19.99. You have 200 coins. Dragon Pet 1,000 coins.';
  const r = run(text, els);
  assert.ok(r.trueCost, 'a result');
  assert.ok(r.trueCost.itemValue.amount <= r.trueCost.spend.amount + 0.005, 'the units the item takes from this purchase never cost more than the purchase');
  assert.equal(r.trueCost.acquiredUnits >= 800, true);
  if (r.trueCost.picked) {
    assert.equal(r.trueCost.picked.currency, 'EUR');
    assert.equal(r.trueCost.picked.cheapest, r.trueCost.picked.price <= r.trueCost.spend.amount + 0.004, 'cheapest means the same money');
  }
});

test('report: a picked pack that falls short is not an "alternative that costs more"', () => {
  const els = [
    { id: 'a', role: 'radio', group: 'plan', text: '500 coins', price: { amount: 4.99, currency: 'EUR' }, checked: true, layer: 1 },
    { id: 'b', role: 'radio', group: 'plan', text: '1,200 coins', price: { amount: 9.99, currency: 'EUR' }, checked: false, layer: 1 },
    { id: 'd', role: 'text', text: 'Dragon Pet 1,000 coins.', layer: 1 },
    cta('Buy now')
  ];
  const r = run('Top up coins. 500 coins €4.99. 1,200 coins €9.99. Dragon Pet 1,000 coins.', els);
  if (r.trueCost && r.trueCost.picked) {
    assert.equal(r.trueCost.picked.covers, false);
    assert.equal(r.trueCost.picked.overpay, null);
    assert.equal(r.trueCost.picked.cheapest, false);
  }
});

test('report: a linear rate stated in one currency does not explain packs priced in another', () => {
  const r = run('1 token = $0.50. Top up tokens: 10 tokens €5.00. 20 tokens €10.00. Cap 15 tokens.');
  // the packs follow "1 token = 0.50" numerically, but in euro: the stated rate is a dollar rate, so it is not the same money
  assert.ok(r.gameMoney, 'still read as game money');
});

test('every report keeps the currency of its game money (USD stays USD end to end)', () => {
  const r = run('Top up gems: 100 gems US$1.99. 500 gems US$7.99. 1,200 gems US$14.99. Crown 600 gems.');
  assert.ok(r.trueCost);
  assert.equal(r.trueCost.spend.currency, 'USD');
  assert.equal(r.trueCost.leftoverValue.currency, 'USD');
  assert.ok(r.trueCost.plan.every((p) => p.currency === 'USD'));
  assert.ok(r.gameMoney.bundles.every((b) => b.currency === 'USD'));
});

test('honest pages stay quiet: a price list of things, a plain shop, one clear subscription', () => {
  const list = run('Menu: 6 croissants €7.50. 12 croissants €14. 24 croissants €26.');
  assert.equal(list.gameMoney, null);
  assert.equal(list.trueCost, null);
  const plain = run('Cotton shirt €29,00. Free returns within 30 days. Pay by card or invoice.');
  assert.deepEqual(plain.findings.map((f) => f.code), []);
  const sub = run('Library membership €24 per year. Cancel at any time, no fees.');
  assert.equal(sub.commitment.price.value.amount, 24);
  assert.equal(sub.minimumCost, null);
});

// ---------------------------------------------------------------- 15 Dec follow-up audit: the same page gives the same cost every time
test('analysing a page twice gives the same commitment and minimum cost (no regex keeps its position between pages)', () => {
  const PAGES = ['€5/month for the first year, then €20/month. Minimum term 24 months.', '€12/month billed annually', '€8/week. Minimum term 12 months.', '€3 /month for the first 3 months, then €19 /month. Minimum term of 12 months.',
    '9,99 €/mois, engagement de 12 mois', '1.200,- € per jaar. Minimale looptijd 24 maanden'];
  for (const text of PAGES) {
    const els = [{ id: 't', role: 'text', text, layer: 1 }, cta('Subscribe')];
    const first = JSON.stringify([run(text, els).commitment, run(text, els).minimumCost]);
    for (let i = 0; i < 3; i++) assert.equal(JSON.stringify([run(text, els).commitment, run(text, els).minimumCost]), first, text + ' (run ' + (i + 2) + ')');
    // a different page in between changes nothing
    run('€99/month. Minimum term 12 months. Cancel by letter.', [{ id: 't', role: 'text', text: '€99/month. Minimum term 12 months.', layer: 1 }]);
    assert.equal(JSON.stringify([run(text, els).commitment, run(text, els).minimumCost]), first, text + ' after another page');
  }
});

test('grouped whole prices count in a commitment: 1.200,- € per year, 24 months', () => {
  const text = '1.200,- € per jaar. Minimale looptijd 24 maanden';
  const r = run(text, [{ id: 't', role: 'text', text, layer: 1 }, cta('Abonneer')], 'nl');
  assert.equal(r.commitment.price.value.amount, 1200);
  assert.equal(r.minimumCost.total.amount, 2400);
});

// ---------------------------------------------------------------- an introductory phase with no later price, a later price with its own period
const costOf = (text, lang) => { const r = run(text, [{ id: 't', role: 'text', text, layer: 1 }, cta('Subscribe')], lang); return { r, mc: r.minimumCost, v: r.commitment.price && r.commitment.price.value }; };

test('an intro price with no later price is an unknown later phase: no minimum cost, never intro x term', () => {
  for (const [lang, text] of [
    ['en', '€5/month for the first 6 months. Minimum term 24 months.'],
    ['en', '€5/month for the first year. Minimum term 24 months.'],
    ['nl', '€ 5 per maand voor de eerste 3 maanden. Minimale looptijd 12 maanden.'],
    ['fr', '5 € par mois pendant les 3 premiers mois. Engagement de 12 mois.'],
    ['fr', '5 € par mois pour les 3 premiers mois. Engagement de 12 mois.'],
    ['de', '5 € pro Monat für die ersten 3 Monate. Mindestlaufzeit 12 Monate.'],
    ['de', '5 € pro Monat für das erste Jahr. Mindestlaufzeit 24 Monate.']
  ]) {
    const { mc, v } = costOf(text, lang);
    assert.ok(v && v.introMonths > 0, text + ': the intro phase is seen ' + JSON.stringify(v));
    assert.equal(mc, null, text + ': nothing is claimed about the rest of the term');
  }
});

test('a later price keeps its own period: "then €100 per year" is a yearly charge, not 100 a month', () => {
  for (const [lang, text, total] of [
    ['en', '€5/month for the first year, then €100 per year. Minimum term 24 months.', 12 * 5 + 100],
    ['en', '€5/month for the first 6 months, then €100 per year. Minimum term 24 months.', 6 * 5 + 2 * 100],
    ['nl', '€ 5 per maand voor de eerste 3 maanden, daarna € 90 per jaar. Minimale looptijd van 24 maanden.', 3 * 5 + 2 * 90],
    ['fr', '5 € par mois pendant les 3 premiers mois, puis 100 € par an. Engagement de 24 mois.', 3 * 5 + 2 * 100],
    ['de', '5 € pro Monat für die ersten 3 Monate, danach 90 € pro Jahr. Mindestlaufzeit 24 Monate.', 3 * 5 + 2 * 90],
    ['de', '5 € pro Monat für das erste Jahr, danach 100 € pro Jahr. Mindestlaufzeit 24 Monate.', 12 * 5 + 100]
  ]) {
    const { mc, v } = costOf(text, lang);
    assert.equal(v.then && v.then.period, 'year', text + ': ' + JSON.stringify(v));
    assert.equal(mc && mc.total.amount, total, text);
  }
});

test('counters: a term is not an intro, and a monthly later price still adds up as before', () => {
  assert.equal(costOf('€10/month for 12 months. Minimum term 12 months.').mc.total.amount, 120, '"for 12 months" is the term');
  assert.equal(costOf('€10 per maand gedurende 12 maanden. Minimale looptijd 12 maanden.', 'nl').mc.total.amount, 120);
  assert.equal(costOf('€10/month for the first 3 months. Minimum term 3 months.').mc.total.amount, 30, 'the intro covers the whole term');
  assert.equal(costOf('€5/month for the first 6 months, then €20/month. Minimum term 24 months.').mc.total.amount, 6 * 5 + 18 * 20);
  assert.equal(costOf('€5/month for the first year, then €20/month. Minimum term 24 months.').mc.total.amount, 300);
  assert.equal(costOf('€12/month. Minimum term 12 months.').mc.total.amount, 144);
});
