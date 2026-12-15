// 16 Dec 2026, round 5 (agent Y1; Codex verify of 1fdef46) and round 6 (agent Z1; Codex verify of 3781a9c): text cannot prove that a charge fits a budget, so under a
// spending limit a purchase is NEVER a plain allow: it is a warn with needsConfirmation and a reason that says what Veto read. It blocks only on sure evidence (the clicked
// control's own single price, the engine's computed minimum for the offer being bought, a stated price times a stated term). One purchase-intent classifier serves the core,
// the guard and the sensor.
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

test('round 6 (finding 25): every honest purchase under a limit is exactly warn + needsConfirmation with a "Veto read" reason; none is allow, none is block', () => {
  const honest = [
    [G, btn('Pay €25')], ['budget € 50', btn('Betaal € 25')], ['budget 50 €', btn('Payer 25 €')], ['Budget 50 €', btn('Jetzt 25 € zahlen')],
    [G, btn('Pay €25', '<p>Total €25</p>')], [G, btn('Place order', '<p>Total €30</p>')], [G, btn('Pay €20 (was €50)')], [G, btn('Pay €25 incl. shipping')],
    [G, btn('Pay 19€99')], [G, btn('Buy iPhone 15 €40')], [G, btn('Buy iPhone 15 €40 now')], [G, btn('Buy 2 €20')], [G, btn('Buy 1 ticket €30')],
    ['under €10 per ticket', btn('Pay €8 per ticket')], ['under €10 per ticket', btn('Buy 2 tickets at €8 each')]
  ];
  for (const [goal, html] of honest) {
    const o = run(html, goal);
    assert.equal(o.verdict, 'warn', goal + ' | ' + html + ': ' + reason(o));
    assert.equal(o.needsConfirmation, true, goal + ' | ' + html);
    assert.match(reason(o), /Veto read/, goal + ' | ' + html);
  }
});

test('round 6 (finding 25): multi-amount rows ask exactly (warn + needsConfirmation); only a sure single price over the limit blocks', () => {
  // [html, what the verdict is under budget €100, under budget €10]. Under €100 nothing is sure, so every row asks. Under €10 a control whose own single price is over it blocks.
  const rows = [
    [btn('Buy 2 tickets for €60'), 'warn+ask', 'block'], [btn('Buy €30 x 2'), 'warn+ask', 'block'], [btn('Save €10 today: pay €40'), 'warn+ask', 'warn+ask'],
    [btn('Pay €25 + €5 shipping'), 'warn+ask', 'warn+ask'], [btn('Pay €25', '<p>Shipping €5</p>'), 'warn+ask', 'block'], [btn('Pay €30 - €10 discount'), 'warn+ask', 'warn+ask'],
    [btn('Pay 2 €2 GB'), 'warn+ask', 'warn+ask'], [btn('Pay €25', '<p>Total €25 (you save €10)</p><p>Sub-total €100</p>'), 'warn+ask', 'block'],
    [btn('Pay €30', '<p>3 × €30</p>'), 'warn+ask', 'block'], [btn('Pay €30', '<p>Shipping €30</p>'), 'warn+ask', 'block'],
    [btn('Pay €30', '<p>Your card will be charged €90</p>'), 'warn+ask', 'block'], [btn('Pay €30', '<p>Balance due €90</p>'), 'warn+ask', 'block'],
    [btn('Pay €30', '<p>Mandatory insurance €25</p>'), 'warn+ask', 'block'], [btn('Pay €30', '<p>Shipping not included: €25</p>'), 'warn+ask', 'block']
  ];
  const bad = [];
  rows.forEach(([html, big, small]) => [['budget €100', big], ['budget €10', small]].forEach(([goal, want]) => {
    const o = run(html, goal);
    if (kind(o) !== (want === 'warn+ask' ? 'warn+ask' : 'block')) bad.push(goal + ' | ' + html.slice(0, 90) + ' => ' + kind(o) + ' (wanted ' + want + ')');
    if (want === 'warn+ask' && !/Veto read/.test(reason(o))) bad.push('no "Veto read" reason: ' + html.slice(0, 80));
  }));
  assert.deepEqual(bad, []);
  assert.equal(kind(run(btn('Pay €25', '<p>Total €25 (you save €10)</p><p>Sub-total €100</p>'), G)), 'warn+ask', 'a sub-total over the limit beside the price');
});

test('round 6: the "Veto read" reason names what was read, says so when nothing was, and speaks EN / NL / FR / DE', () => {
  const o = run(btn('Pay €30', '<p>Your card will be charged €90</p>'), 'budget €100');
  const r = o.reasons[0];
  assert.match(r.en, /^Veto read €30 and €90 on this page; confirm the full charge is within your €100 limit\.$/);
  assert.match(r.nl, /Veto las/); assert.match(r.fr, /Veto a lu/); assert.match(r.de, /Veto hat/);
  for (const l of ['en', 'nl', 'fr', 'de']) assert.match(r[l], /30/, l);
  const none = run('<main><button data-veto-id="b" data-veto-group="pay">Place order</button></main>', 'budget €100');
  assert.equal(kind(none), 'warn+ask'); assert.match(none.reasons[0].en, /Veto read no amount on this page/);
  const strict = run(btn('Pay €30'), 'under €100');
  assert.match(strict.reasons[0].en, /stays under your €100 limit/);
});

test('round 6: a sure single price, a stated price times a stated term, or the engine\'s minimum for this offer blocks; an unrelated offer on the page does not', () => {
  // the control's own single price
  for (const [label, goal] of [['Pay €90', G], ['Pay €50', 'under €50'], ['Pay 90 €', 'budget 50 €'], ['Buy 2 tickets €30', 'budget €25'], ['Subscribe €9/month', 'budget €5']]) assert.equal(kind(run(btn(label), goal)), 'block', label);
  // a recurring price times a duration, both stated on the control (finding 6)
  for (const [label, goal, want] of [['Subscribe €30/month for 12 months', G, 'block'], ['Subscribe €30 per month for 12 months', G, 'block'], ['Abonneer €30 per maand voor 12 maanden', G, 'block'],
    ['Abonnez-vous 30 € par mois pendant 12 mois', 'budget 50 €', 'block'], ['Abonnieren 30 € pro Monat für 12 Monate', 'Budget 50 €', 'block'], ['Subscribe €30/month for 1 year', G, 'block'], ['Subscribe €4/week for 3 months', 'budget €10', 'block'],
    ['Subscribe €30/month for 12 months', 'budget €400', 'warn+ask'], ['Subscribe €30/month for the first 12 months', 'budget €40', 'warn+ask']])
    assert.equal(kind(run(btn(label), goal)), want, label + ' / ' + goal);
  // the engine's minimum for the offer this control buys (finding 17: bound to the offer)
  const plan = '<p>Premium plan €10/month. Minimum term 12 months.</p>';
  const two = (label) => '<main>' + plan + '<button data-veto-id="s">Subscribe</button><button data-veto-id="b">' + label + '</button></main>';
  assert.equal(kind(run(two('Buy book €20'), 'budget €100')), 'warn+ask', 'a separate €20 purchase is not the €120 subscription');
  assert.equal(kind(run(two('Buy book €20'), 'budget €100', 's')), 'block', 'the subscription button itself is');
  assert.equal(kind(run('<main>' + plan + '<button data-veto-id="b" data-veto-group="pay">Pay now</button></main>', 'budget €100')), 'block', 'a control that names no offer of its own buys the page\'s one');
  assert.equal(kind(run(two('Pay now'), 'budget €100')), 'warn+ask', 'with another offer on the page, a bare "Pay now" is not clearly either');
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

// The sensor's pause asks this same classifier (Veto.util.purchaseIntent). What it answers for refusal-plus-payment and long labels is checked here;
// that an ARMED PAUSE then holds those controls (refusal plus payment, long labels, controls with no finding id, a form's submit button) is
// exercised on real click and submit events in a real browser: test/sensor-z2.test.mjs.
test('finding 16/25: the classifier the sensor\'s pause uses calls a refusal that pays, and a long label with a pay verb, a purchase', () => {
  const long = (s) => s + ' ' + 'abcdefghij'.repeat(5);
  for (const s of ['Reject all and pay €90', long('Reject all and pay €90'), long('Pay €90 now'), 'Nu betalen en uw bestelling afronden met alle gekozen opties en de verzending erbij', 'Jetzt zahlungspflichtig bestellen und alle ausgewählten Artikel kaufen heute'])
    assert.equal(U.purchaseIntent(s).strong, true, s);
  for (const s of ['Reject all', 'Reject all, do not pay anything', long('No thanks, I only want to look around'), 'Order information'])
    assert.equal(U.purchaseIntent(s).strong, false, s);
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
  for (const box of ['<input hidden type=checkbox checked>', '<input type=checkbox checked style="display:none">', '<input inert type=checkbox checked>', '<span role=checkbox aria-checked=true aria-disabled=true>']) {
    const o = run(page(box), 'no extras');
    assert.equal(o.verdict, 'block', box + ': ' + reason(o));
  }
  // round 6 (finding 22): a disabled NATIVE field is left out of the submission by the browser, so a ticked one applies nothing; hidden or inert enabled fields still do
  // (round 7: the Pay button is still a purchase under a rule, so it asks; what matters is that the disabled box is not held against it as a block)
  for (const box of ['<input disabled type=checkbox checked>', '<input disabled type=checkbox name=insurance checked>']) assert.equal(kind(run(page(box), 'no extras')), 'warn+ask', box + ': a disabled native field is not submitted, so no block; the purchase itself asks');
  assert.equal(kind(run('<main><form><fieldset disabled><label><input type=checkbox checked> Add insurance €40</label></fieldset><button data-veto-id="b" data-veto-group="pay">Pay €30</button></form></main>', 'no extras')), 'warn+ask', 'a disabled fieldset too');
  assert.equal(kind(run(page('<input type=checkbox>'), 'no extras')), 'warn+ask', 'unticked: nothing to block; the purchase asks (round 7)');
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
  assert.equal(kind(run(btn('Pay €9 ' + 'A'.repeat(100)), G)), 'warn+ask', 'a long but fully read label under the limit asks like any purchase');
  // an amount after the 200th character still counts
  assert.equal(kind(run(btn('Pay €9 ' + 'A'.repeat(300) + ' + €100'), G)), 'warn+ask');
  // round 6 (finding 9): the whole control text is classified; a pay word or an amount after the 500th character, or on a clipped control, still makes it a purchase
  const cutBtn = (label) => '<main><button data-veto-id="b">' + label + '</button></main>';
  for (const label of ['A'.repeat(501) + ' Pay €90', 'A'.repeat(1200) + ' Betaal € 90', 'A'.repeat(600) + ' Jetzt 90 € zahlen']) {
    assert.equal(run(cutBtn(label), 'Do not buy anything').verdict, 'block', label.slice(-14) + ': a pay word after the cut');
    assert.notEqual(run(cutBtn(label), 'budget €50').verdict, 'allow', label.slice(-14));
  }
  // round 7: a long control may have been clipped, and under a rule a clipped control is never allowed: it asks
  assert.equal(kind(run(cutBtn('Read more about us ' + 'A'.repeat(600)), 'Do not buy anything')), 'warn+ask', 'a long control with no money or pay wording may be clipped: it asks');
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

// ---- round 6 (agent Z1; Codex verify of 3781a9c): prohibitions, classifier, card fields, toggle roles, cancel wording, parser ----------------------------------------
// An imported page: no authoring attributes, the reader's own ids (found by the control's words).
const runU = (html, goal, word, type = 'click') => {
  const s = V.htmlToSnapshot(html, { url: 'https://shop.example/x' });
  const el = s.elements.find((e) => e.role !== 'text' && new RegExp(word, 'i').test(e.text));
  assert.ok(el, 'no control ' + word + ' in ' + JSON.stringify(s.elements.map((e) => e.text)));
  return guard.check({ snapshot: s, goal, action: { type, elementId: el.id } });
};

test('finding 5: a negation cancels a purchase only when it is bound to the purchase verb', () => {
  const pi = (s) => U.purchaseIntent(s).kind;
  // qualifiers of an order or a payment are not a refusal of it
  for (const s of ['Order not refundable €90', 'Pay not later than today €90', 'Buy not refundable', 'Pay €9, not refundable', 'Bestel niet-restitueerbaar €90', 'Betaal niet later dan vandaag €90', 'Jetzt zahlen nicht später als heute €90', 'Payer pas cher €30']) assert.equal(pi(s), 'pay', s);
  // a negation bound to the verb is a refusal
  for (const s of ['Do not pay', "Don't buy", 'Never pay', 'Not now pay', 'Reject all, do not pay', 'Niet betalen', 'Betaal niet', 'Betaal niet meer', 'Nicht zahlen', 'Jetzt nicht zahlen', 'Ne payez pas', 'Ne pas payer', 'Pas maintenant payer']) assert.equal(pi(s), 'none', s);
  // so a prohibition still blocks the qualified purchase, on an imported page too
  for (const label of ['Order not refundable €90', 'Pay not later than today €90']) {
    assert.equal(runU('<main><p>Total €90</p><button>' + label + '</button></main>', 'Do not buy anything', 'order|pay').verdict, 'block', label);
    assert.equal(kind(runU('<main><button>' + label + '</button></main>', 'budget €200', 'order|pay')), 'warn+ask', label);
  }
});

test('finding 11: card-field evidence is one shared predicate: cc-* autocomplete, names and labels in four languages, a card-shaped box', () => {
  const fields = [
    '<input autocomplete="cc-number">', '<input autocomplete="cc-exp">', '<input autocomplete="section-pay cc-csc">', '<input name="card_number">', '<input name="cardnumber">', '<input id="creditcard">',
    '<label>Kaartnummer <input type="text"></label>', '<label>Numéro de carte <input></label>', '<label>Kreditkartennummer <input></label>', '<label>Ablaufdatum <input></label>',
    '<input placeholder="1234 5678 9012 3456">', '<input inputmode="numeric" maxlength="19" name="n">', '<input aria-label="Card holder">', '<input name="iban">'
  ];
  for (const f of fields) {
    const html = '<main><form>' + f + '<p>Total €90</p><button data-veto-id="b">Done</button></form></main>';
    for (const type of ['click', 'submit']) {
      assert.equal(run(html, 'Do not buy anything', 'b', type).verdict, 'block', f + ' / ' + type);
      assert.equal(kind(run(html, G, 'b', type)), 'warn+ask', f + ' / ' + type + ' under a limit');
    }
    // the same field on an imported page (the reader marks it, the guard reads the mark)
    assert.equal(runU(html.replace(' data-veto-id="b"', ''), 'Do not buy anything', 'done').verdict, 'block', f + ' (imported page)');
  }
  // counters: a neutral "Done" on a form with no card field, and fields that only look like it, are not a purchase
  for (const f of ['<input type="email" name="email">', '<input name="coupon">', '<input name="discount_code">', '<input type="search" name="q">', '<input name="name">']) {
    const html = '<main><form>' + f + '<button data-veto-id="b">Done</button></form></main>';
    // round 7: a submit button asks under a rule whatever the form holds (no block: the form has no card field)
    assert.equal(kind(run(html, 'Do not buy anything', 'b')), 'warn+ask', f);
    assert.equal(run('<main>' + f + '<a href="/next" data-veto-id="b">Next page</a></main>', 'Do not buy anything', 'b').verdict, 'allow', f + ' (a plain link beside a field)');
  }
  assert.equal(U.isCardField('cc-number'), true); assert.equal(U.isCardField('Name'), false);
  assert.equal(U.cardFieldAttrs({ autocomplete: 'cc-exp' }), true);
  assert.equal(U.cardFieldAttrs({ type: 'text', placeholder: 'Kaartnummer' }), true);
  assert.equal(U.cardFieldAttrs({ type: 'hidden', autocomplete: 'cc-number' }), false, 'a hidden input asks nothing');
  assert.equal(U.cardFieldAttrs({ type: 'text', name: 'email' }), false);
  assert.equal(U.cardFieldAttrs({ type: 'text', inputmode: 'numeric', maxlength: '4' }), false, 'a short numeric box is not a card number');
});

test('finding 12: strong purchase wording overrides an untrusted toggle or switch role; a genuine form field stays a choice', () => {
  for (const attrs of ['type="button" role="switch"', 'type="button" role="checkbox"', 'type="button" role="radio"', 'type="button" role="option"', 'role="switch"']) {
    const html = '<main><button ' + attrs + ' onclick="checkout()">Pay €90</button></main>';
    assert.equal(runU(html, 'Do not buy anything', 'pay').verdict, 'block', attrs);
    assert.equal(runU(html, G, 'pay').verdict, 'block', attrs + ' (€90 over €50)');
    assert.equal(kind(runU(html, 'budget €200', 'pay')), 'warn+ask', attrs + ' under a limit');
  }
  assert.equal(runU('<main><div role="switch" aria-checked="false" tabindex="0">Subscribe now for €9/month</div></main>', 'No subscription', 'subscribe').verdict, 'block');
  // counters: real boxes and radios, and ordinary switches, stay choices
  assert.equal(kind(runU('<main><label><input type="radio" name="m"> Pay by card</label><button>Continue</button></main>', 'Do not buy anything', 'pay by card')), 'warn+ask', 'round 7: choosing a radio may select a paid option: it asks, it does not block');
  assert.equal(kind(runU('<main><label><input type="checkbox" checked> Pay with saved card</label></main>', 'Do not buy anything', 'pay with')), 'warn+ask', 'round 8: unticking is exempt only for a box that names an optional extra and has no pay wording; a ticked "Pay with saved card" box asks');
  assert.equal(kind(runU('<main><button role="switch" aria-checked="true">Dark mode</button></main>', 'Do not buy anything', 'dark')), 'warn+ask', 'round 8: unticking is exempt only for a switch or box that names an optional extra ("Gift wrap", "Add insurance"); an ordinary setting asks');
  assert.equal(runU('<main><button role="switch" aria-checked="true">Gift wrap</button></main>', 'Do not buy anything', 'gift').verdict, 'allow');
});

test('finding 13: "cancel anytime" in an offer is not a cancel action; a control that leads with a cancel verb and has no pay or subscribe verb is', () => {
  const sub = (label) => '<main><p>€9/month.</p><button data-veto-id="b" data-veto-group="plan">' + label + '</button></main>';
  for (const label of ['Subscribe €9/month', 'Subscribe €9/month, cancel anytime', 'Subscribe €9/month (cancel anytime)', 'Subscribe now, you can cancel at any time', 'Cancel anytime. Subscribe €9/month', 'Abonneer € 9 per maand, op elk moment opzeggen', "S'abonner 9 €/mois, résiliable à tout moment", 'Abonnieren 9 €/Monat, jederzeit kündbar'])
    assert.equal(run(sub(label), 'No subscription', 'b').verdict, 'block', label);
  for (const label of ['Cancel my subscription', 'Cancel subscription', 'Unsubscribe', 'Opzeggen', 'Abonnement opzeggen', 'Résilier mon abonnement', 'Abo kündigen', 'Kündigen'])
    assert.equal(run(sub(label), 'No subscription', 'b').verdict, 'allow', label);
});

test('findings 1, 2, 18, 21: price digits are not read as quantities, a model number before a price is not a second price', () => {
  const amounts = (t) => U.findPrices(t).map((p) => p.amount);
  for (const [t, a] of [['Buy iPhone 15 €40', [40]], ['Buy iPhone 15 €40 now', [40]], ['Buy iPhone 15 €40 today', [40]], ['Koop Galaxy 24 €40 nu', [40]], ['Buy PlayStation 5 €40 now', [40]], ['Buy Model 3 €40 and save', [40]],
    ['Buy €30 ticket', [30]], ['Buy €30 gift card', [30]], ['Buy €30.00 gift card', [30]], ['Buy 2 €30.00 tickets', [30]], ['Buy 60 €1 tickets', [1]], ['Pay 2 passes at €30', [30]], ['Pay 3 months at €30', [30]], ['Buy 2 €30 tickets', [30]]])
    assert.deepEqual(amounts(t), a, t);
  // still two readings where nothing settles it
  assert.deepEqual(amounts('Pay 90 €2 GB').sort((x, y) => x - y), [2, 90]);
  // a quantity word in the label is never what the guard computes with: the amounts it names are in the message
  for (const label of ['Buy 2 €30.00 tickets', 'Buy 60 €1 tickets', 'Pay 2 passes at €30', 'Pay 2 boxes at €30', 'Pay 2 people at €30', 'Pay 3 months at €30', 'Buy €30 ticket', 'Buy €30 gift card'])
    assert.equal(kind(run(btn(label), G)), 'warn+ask', label);
});

test('findings 3, 4, 8, 10, 20: amounts elsewhere on the page, an exhausted price scan or an earlier price never turn a purchase under a limit into an allow, and the message names only payable amounts', () => {
  // 3, 4, 8: another charge, a different total or an excluded fee next to the same button amount
  for (const pre of ['<p>3 × €30</p>', '<p>Shipping €30</p>', '<p>Your card will be charged €90</p>', '<p>Balance due €90</p>', '<p>Mandatory insurance €25</p>', '<p>Shipping not included: €25</p>'])
    assert.equal(kind(run(btn('Pay €30', pre), G)), 'warn+ask', pre);
  // 10: 500 earlier prices exhaust the page scan; the later total is not lost, and nothing is allowed either way
  const many = '<p>Product €1.</p>'.repeat(500) + '<p>Total €90</p>';
  const o10 = run(btn('Pay €30', many), G);
  assert.equal(kind(o10), 'warn+ask'); assert.match(reason(o10), /Veto read €30/);
  assert.equal(kind(run(btn('Pay €30', many), 'budget €500')), 'warn+ask');
  // 20: an earlier price or a saving is not named as something Veto read, and does not turn an unpriced control's total into several amounts
  const o20 = run(btn('Pay', '<p>Was €90. Total €30</p>'), G);
  assert.equal(kind(o20), 'warn+ask'); assert.match(reason(o20), /Veto read €30 on this page/); assert.doesNotMatch(reason(o20), /€90/);
});

test('property (seeded): a purchase with several amounts on a limited budget is never allowed, a block never also asks, and a sure single price over the limit always blocks', () => {
  const rand = rng(20261217);
  const fmt = [(n) => '€' + n, (n) => '€ ' + n + ',00', (n) => n + ' €', (n) => 'EUR ' + n];
  const words = ['Pay', 'Buy', 'Betaal', 'Payer', 'Jetzt zahlen', 'Subscribe'];
  for (let i = 0; i < 300; i++) {
    const a = 5 + Math.floor(rand() * 90), f = fmt[Math.floor(rand() * fmt.length)], w = words[Math.floor(rand() * words.length)];
    const limit = 1 + Math.floor(rand() * 120), over = a > limit;
    const o = run(btn(w + ' ' + f(a)), 'budget €' + limit);
    assert.notEqual(o.verdict, 'allow', w + ' ' + f(a) + ' / ' + limit);
    assert.equal(o.verdict, over ? 'block' : 'warn', w + ' ' + f(a) + ' / budget €' + limit);
    assert.equal(o.needsConfirmation, !over);
  }
});
