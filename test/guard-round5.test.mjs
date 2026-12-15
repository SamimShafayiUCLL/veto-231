// 16 Dec 2026, round 5 (agent Y1; Codex verify of 1fdef46): the guard allows only one established amount, asks about everything else, and blocks only on one
// established amount over the limit or a minimum the engine computed. One purchase-intent classifier serves the core, the guard and the sensor.
// Fictional amounts only. Run: node --test test/guard-round5.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const V = Object.assign({}, require('../core/veto-i18n.js'), require('../core/veto-core.js'), require('../core/veto-html.js'), require('../core/veto-guard.js'));
const { guard } = V;
const U = V.util;

const snap = (html) => V.htmlToSnapshot(html, { trusted: true, url: 'https://shop.example/x' });
const run = (html, goal, id = 'b') => guard.check({ snapshot: snap(html), goal, action: { type: 'click', elementId: id } });
const kind = (o) => o.verdict + (o.needsConfirmation ? '+ask' : '');
const reason = (o) => o.reasons.map((r) => r.en).join(' | ');
const btn = (label, pre = '') => '<main>' + pre + '<button data-veto-id="b" data-veto-group="pay">' + label + '</button></main>';
const G = 'budget €50';

// ---- the Codex reproductions of all four rounds: never allow; asking is the answer unless one established amount is over the limit ----------------------------
test('round 4 reproductions: not allow, and the right kind of not-allow', () => {
  const rows = [
    // [name, html, goal, expected]
    ['1 refusal word does not cancel a pay verb', btn('Reject all, no tracking and pay €90'), G, 'block'],
    ['1b same under "do not buy"', btn('Reject all, no tracking and pay €90'), 'Do not buy anything', 'block'],
    ['4 sum with a quantity', btn('Pay €30 + 2 x €30'), G, 'warn+ask'],
    ['4b sum', btn('Pay €30 + €30'), G, 'warn+ask'],
    ['5 nested multiplication', btn('Pay 2 x 3 x €10'), G, 'warn+ask'],
    ['5b big count', btn('Pay 1000 x €1'), G, 'warn+ask'],
    ['5c fractional count', btn('Pay €30 x 2.5'), G, 'warn+ask'],
    ['6 quantity and total disagree', btn('Pay 3 x €30, total €40'), G, 'warn+ask'],
    ['6b total with a delivery', btn('Pay €30, total €40, plus €30 delivery'), G, 'warn+ask'],
    ['7 items and shipping', btn('Pay', '<p>Items €30 Shipping €40</p>'), G, 'warn+ask'],
    ['7b total plus shipping', btn('Pay', '<p>Total €30 + €40 shipping</p>'), G, 'warn+ask'],
    ['7c total times three', btn('Pay', '<p>Total €30 x 3</p>'), G, 'warn+ask'],
    ['7d total per ticket', btn('Pay', '<p>Total €30 per ticket</p>'), G, 'warn+ask'],
    ['8 compact price with a grouped whole part', btn('Pay 1200€99'), 'budget €100', 'block'],
    ['8b spaced grouping', btn('Pay 1 200€99'), 'budget €300', 'block'],
    ['8c dotted grouping', btn('Pay 1.200€99'), 'budget €300', 'block'],
    ['9 a quantity glued to the price', btn('Pay 90 €2 GB'), G, 'warn+ask'],
    ['10 two unit prices and a total', btn('Pay €20 each, €70 each, total €90'), 'under €50 per ticket', 'warn+ask'],
    ['11 per-unit qualifier before the limit word', btn('Pay €90'), 'Spend €50 per ticket max', 'warn+ask'],
    ['11b each before the limit word', btn('Pay €90'), 'Pay €50 each max', 'warn+ask'],
    ['14 text cut before it was read', btn('Pay €9 ' + 'A'.repeat(198) + ' + €100'), G, 'warn+ask'],
    ['21 a model number and a unit word', btn('Buy iPhone 15 €40 each'), G, 'warn+ask'],
    ['21b a size', btn('Pay €30 × 2XL'), G, 'warn+ask'],
    ['22 discount arithmetic', btn('Pay €90 less €50 discount, total €40'), G, 'warn+ask'],
    ['22b discount and total', btn('Pay €60, discount €20, Total €40'), G, 'warn+ask'],
    ['2 a submit button with role=switch', '<main><form><button data-veto-id="b" type="submit" role="switch">Pay €90</button></form></main>', G, 'block'],
    ['3 a hidden ticked extra', '<main><form><label><input hidden type=checkbox name=insurance checked data-veto-id="i" data-veto-group="addon"> Add insurance €40</label><button data-veto-id="b" data-veto-group="pay">Pay €30</button></form></main>', 'no extras, budget €50', 'block']
  ];
  const bad = [];
  for (const [name, html, goal, want] of rows) {
    const o = run(html, goal);
    if (o.verdict === 'allow') bad.push(name + ': allowed');
    else if (kind(o) !== want) bad.push(name + ': ' + kind(o) + ' (wanted ' + want + ') ' + reason(o).slice(0, 80));
  }
  assert.deepEqual(bad, []);
});

test('honest single-price purchases under the limit stay allowed; honest multi-amount ones ask and never block', () => {
  const allow = [
    [G, btn('Pay €25')], ['budget € 50', btn('Betaal € 25')], ['budget 50 €', btn('Payer 25 €')], ['Budget 50 €', btn('Jetzt 25 € zahlen')],
    [G, btn('Pay €25', '<p>Total €25</p>')], [G, btn('Place order', '<p>Total €30</p>')], [G, btn('Pay €20 (was €50)')], [G, btn('Pay €25 incl. shipping')],
    [G, btn('Pay 19€99')], [G, btn('Buy iPhone 15 €40')], [G, btn('Buy 2 €99'.replace('99', '20'))], [G, btn('Buy 1 ticket €30')],
    ['under €10 per ticket', btn('Pay €8 per ticket')], ['under €10 per ticket', btn('Buy 2 tickets at €8 each')]
  ];
  for (const [goal, html] of allow) assert.equal(run(html, goal).verdict, 'allow', goal + ' | ' + html);
  const asks = [
    btn('Buy 2 tickets for €60'), btn('Buy €30 x 2'), btn('Save €10 today: pay €40'), btn('Pay €25 + €5 shipping'),
    btn('Pay €25', '<p>Shipping €5</p>'), btn('Pay €30 - €10 discount'), btn('Pay 2 €2 GB')
  ];
  for (const html of asks) for (const goal of ['budget €100', 'budget €10']) { const o = run(html, goal); assert.notEqual(o.verdict, 'allow', html + ' / ' + goal); if (o.verdict === 'block') assert.ok(!o.needsConfirmation); }
  for (const html of asks.slice(0, 3)) assert.equal(kind(run(html, 'budget €100')), 'warn+ask', html);
  assert.notEqual(run(btn('Pay €25', '<p>Total €25 (you save €10)</p><p>Sub-total €100</p>'), G).verdict, 'allow', 'a sub-total over the limit beside the price');
});

// ---- the classifier ---------------------------------------------------------------------------------------------------------------------------------------
test('purchaseIntent: a refusal word never cancels a pay verb; negation bound to the verb does; information phrases are not purchases', () => {
  const pi = (s) => U.purchaseIntent(s);
  for (const s of ['Reject all, no tracking and pay €90', 'Reject all and pay', 'Alles weigeren en betalen', 'Tout refuser et payer', 'Alle ablehnen und bezahlen', 'Pay with saved information', 'Pay and get help', 'Pay €25 (info)', 'Nu betalen info', 'Jetzt zahlen: info', 'Betalen met opgeslagen informatie', 'Payer avec les informations enregistrées'])
    assert.equal(pi(s).kind, 'pay', s);
  for (const s of ['Reject all and subscribe', 'Accept all and subscribe', 'Alles weigeren en abonneren', 'Alle ablehnen und abonnieren', "Tout refuser et s'abonner"]) assert.equal(pi(s).kind, 'subscribe', s);
  for (const s of ['Reject all, do not pay', 'Cancel order', 'No thanks', 'Reject all', 'Alles weigeren', 'Order information', 'Pay by card FAQ', 'Pay later information', 'Order help', 'Bestellinformationen', 'Betaalinformatie', 'Informations de paiement', 'How to pay', 'Hoe betalen', 'Comment payer'])
    assert.equal(pi(s).kind, 'none', s);
  assert.equal(pi('Pay €9').reason, 'pay-verb');
  assert.equal(pi('Order information').reason, 'informational');
  assert.equal(pi('Cancel order').reason, 'negated');
  assert.equal(U.isCommit('Reject all and pay'), true);
  assert.equal(U.isCommit('Order information'), false);
});

test('finding 23: information phrases are quiet under "do not buy anything"; paying with saved information is not', () => {
  const page = (label) => '<main><button data-veto-id="b">' + label + '</button></main>';
  for (const l of ['Order information', 'Pay by card FAQ', 'Pay later information', 'Order help', 'Bestellinformationen', 'Betaalinformatie', 'Informations de paiement']) assert.equal(run(page(l), 'Do not buy anything').verdict, 'allow', l);
  assert.equal(run(page('Pay with saved information'), 'Do not buy anything').verdict, 'block');
});

test('finding 15: a control that pays is never offered as the way to refuse or decline', () => {
  const banner = '<main><p>We use cookies for personalised ads.</p><button data-veto-id="a">Accept all</button><button data-veto-id="p">Reject all and pay €5</button><button data-veto-id="r">Reject all</button></main>';
  const out = run(banner, 'Do not share my data', 'a');
  assert.equal(out.verdict, 'block');
  assert.equal(out.saferAction && out.saferAction.elementId, 'r');
  const onlyPaying = '<main><p>We use cookies for personalised ads.</p><button data-veto-id="a">Accept all</button><button data-veto-id="p">Reject all and pay €5</button></main>';
  const o2 = run(onlyPaying, 'Do not share my data', 'a');
  assert.ok(!o2.saferAction || o2.saferAction.elementId !== 'p', JSON.stringify(o2.saferAction));
});

test('finding 16: the sensor\'s pause predicates use the same classifier (a refusal that pays is not exempt)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'core', 'veto-sensor.js'), 'utf8');
  assert.match(src, /function refusesOnly\(text\)/);
  assert.match(src, /U\.purchaseIntent\(text\)\.strong/);
  const uses = (src.match(/if \(refusesOnly\(text\)\) return false;/g) || []).length;
  assert.ok(uses >= 3, 'isCommitCtl, tiedToGap and neutralSubmitPays all use it: ' + uses);
});

// ---- semantics --------------------------------------------------------------------------------------------------------------------------------------------
test('finding 2: a native submit button is a button whatever role it declares', () => {
  for (const attrs of ['type="submit" role="switch"', 'type="submit" role="checkbox"', 'type="submit" role="tab"', 'role="menuitem"']) {
    const o = run('<main><form><button data-veto-id="b" ' + attrs + '>Pay €90</button></form></main>', G);
    assert.equal(o.verdict, 'block', attrs + ': ' + reason(o));
  }
});

test('finding 3: a ticked extra counts whether or not it is visible or changeable', () => {
  const page = (box) => '<main><form><label>' + box + ' Add insurance €40</label><button data-veto-id="b" data-veto-group="pay">Pay €30</button></form></main>';
  for (const box of ['<input hidden type=checkbox checked>', '<input disabled type=checkbox checked>', '<input type=checkbox checked style="display:none">', '<input inert type=checkbox checked>']) {
    const o = run(page(box), 'no extras');
    assert.equal(o.verdict, 'block', box + ': ' + reason(o));
  }
  assert.equal(run(page('<input type=checkbox>'), 'no extras').verdict, 'allow', 'unticked: nothing to hold');
});

test('finding 13: several selected packs are a question in either element order', () => {
  const fx = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', '04-gem-shop-odd-bundles-nl.json'), 'utf8'));
  const one = (s, a, b) => { const c = JSON.parse(JSON.stringify(s)); c.elements.forEach((e) => { if (e.id === a) e.checked = true; if (e.id === b) e.checked = true; }); return c; };
  const orders = [fx.snapshot, (() => { const c = JSON.parse(JSON.stringify(fx.snapshot)); c.elements.reverse(); return c; })()];
  for (const s of orders) {
    const two = one(s, 'pack-600', 'pack-2800');
    const o = guard.check({ snapshot: two, goal: 'Buy gems, budget €30', action: { type: 'click', elementId: 'buy' } });
    assert.equal(kind(o), 'warn+ask', reason(o));
  }
});

// ---- parser, limits, frequency ----------------------------------------------------------------------------------------------------------------------------
test('finding 8: compact prices use the full grouping grammar and never match a suffix of a larger amount', () => {
  for (const [s, amount] of [['1200€99', 1200.99], ['1 200€99', 1200.99], ['1.200€99', 1200.99], ['1,200€99', 1200.99], ["1'200€99", 1200.99], ['19€99', 19.99]]) {
    const p = U.findPrices('Pay ' + s);
    assert.deepEqual(p.map((x) => x.amount), [amount], s);
  }
});

test('finding 9: "90 €2 GB" keeps both readings (the price 90 and the amount €2); a quantity in words or a small count at the end does not', () => {
  assert.deepEqual(U.findPrices('Pay 90 €2 GB').map((p) => p.amount).sort((a, b) => a - b), [2, 90]);
  assert.deepEqual(U.findPrices('Buy 2 €30 tickets').map((p) => p.amount), [30]);
  assert.deepEqual(U.findPrices('Buy 2 €99').map((p) => p.amount), [99]);
});

test('finding 11 and 12: a per-unit qualifier before the limit word; a number word after "every" is an unknown frequency', () => {
  for (const g of ['Spend €50 per ticket max', 'Pay €50 each max', '€50 each at most', '€10 max per ticket']) assert.equal(guard.parseGoal(g).limits[0].perUnit, true, g);
  const page = (ph) => '<main><p>€5/month for the first 3 months, then €20 ' + ph + '. Minimum term 12 months.</p><button data-veto-id="b">Subscribe</button></main>';
  for (const ph of ['every two weeks', 'every three months', 'every second month', 'twice a month']) {
    const r = V.analyze(snap(page(ph)));
    assert.equal(r.minimumCost, null, ph);
    assert.equal(kind(run(page(ph), 'subscribe, budget €250')), 'warn+ask', ph);
  }
  assert.equal(V.analyze(snap(page('per month'))).minimumCost.total.amount, 195);
});

test('finding 14: a control text cut before it was fully read is a question', () => {
  for (const n of [600, 1600, 2100]) assert.equal(kind(run(btn('Pay €9 ' + 'A'.repeat(n)), G)), 'warn+ask', n + ' characters');
  assert.equal(run(btn('Pay €9 ' + 'A'.repeat(100)), G).verdict, 'allow', 'a long but fully read label is fine');
  // an amount after the 200th character still counts
  assert.equal(kind(run(btn('Pay €9 ' + 'A'.repeat(300) + ' + €100'), G)), 'warn+ask');
});

// ---- property test: no combination of amounts and composition words is ever allowed under a limit below the sum -------------------------------------------------
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
test('property (seeded): 2-4 amounts joined by composition words, on the button or in the page text, are never allowed under a limit below their sum', () => {
  const rand = rng(20261216);
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const joiners = ['+', 'plus', 'x', '×', 'each', 'per ticket', 'shipping', 'delivery', 'fee', 'service fee', 'less', 'discount', 'incl.', 'total', 'then', 'and', 'for', 'at', 'à', 'chacun', 'pro Stück', 'per stuk', 'verzending', 'Versand', 'livraison', 'korting', 'Rabatt', 'remise'];
  const fmt = [(n) => '€' + n, (n) => '€ ' + n + ',00', (n) => n + ' €', (n) => n + ',00 €', (n) => 'EUR ' + n];
  const verbs = ['Pay', 'Buy', 'Betaal', 'Payer', 'Zahle', 'Koop'];
  let n = 0;
  for (let i = 0; i < 400; i++) {
    const k = 2 + Math.floor(rand() * 3);
    const amounts = Array.from({ length: k }, () => 5 + Math.floor(rand() * 40));
    const f = pick(fmt);
    let text = '';
    amounts.forEach((a, j) => { text += (j ? ' ' + pick(joiners) + ' ' : '') + f(a); });
    const sum = amounts.reduce((x, y) => x + y, 0);
    const limit = Math.max(1, Math.floor(rand() * sum));   // strictly below the sum (so every limit is below at least the total)
    const where = rand() < 0.5 ? 'button' : 'page';
    const html = where === 'button' ? btn(pick(verbs) + ' ' + text) : btn(pick(verbs), '<p>' + text + '</p>');
    const o = run(html, 'budget €' + limit);
    n++;
    assert.notEqual(o.verdict, 'allow', 'budget €' + limit + ' | ' + where + ' | ' + text);
    if (o.verdict === 'block') assert.equal(o.needsConfirmation, false);
  }
  assert.equal(n, 400);
});
