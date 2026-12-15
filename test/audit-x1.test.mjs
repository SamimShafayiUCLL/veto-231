// 15 Dec 2026 audit, agent X1 (Gemini verify of 7ca4e98, findings 1, 2, 3, 5, 6 (label test is in label-subfields), 7, 9): money lookahead, game-money packs,
// disguised controls, availability, later-price frequencies, per-unit rates beside a total. Fictional amounts only.
// Run: node --test test/audit-x1.test.mjs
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
const run = (html, goal, id, extra) => {
  const s = snap(html);
  const report = V.analyze(s, { context: { agent: true, goal } });
  if (extra) extra(report);
  return guard.check({ snapshot: s, goal, action: { type: 'click', elementId: id }, report });
};
const reason = (o) => o.reasons.map((r) => r.en).join(' | ');
const amounts = (t) => U.findPrices(t).map((p) => p.amount);

// ---- 1. a price with the symbol after it is a price, whatever follows it --------------------------------------------------
test('1: "90 € 20 GB", "9 € 14 Std", "Pay 90 € 2 x €15" read 90 and 9; a unit, a duration or a multiplier after the symbol never takes the price over', () => {
  for (const [t, first] of [['Pay 90 € 20 GB', 90], ['Ticket 9 € 14 Std', 9], ['Pay 90 € 2 x €15', 90], ['Zahle 90 € 20 GB', 90], ['Payer 90 € 20 Go', 90], ['Betaal 90 € 20 GB', 90],
    ['Pay 9 € 14 h', 9], ['Pay 90 € 20 mo', 90], ['Pay 90 € 20 Mbit/s', 90], ['Pay 90 EUR 20 GB', 90], ['Pay 90 $ 20 GB', 90], ['Pay 90 € 3 x 2 m', 90]]) {
    assert.equal(U.parsePrice(t).amount, first, t);
    assert.equal(amounts(t)[0], first, t);
  }
  assert.deepEqual(amounts('Pay 90 € 2 x €15'), [90, 15]);
  // the quantity forms keep reading the price after the symbol
  for (const [t, a] of [['2 € 30', 30], ['2 €30', 30], ['Buy 2 €30 tickets', 30], ['Buy 2 € 99 tickets', 99], ['Buy 2€ 99', 99], ['Koop 2 € 99 tickets', 99], ['Acheter 2 € 99 billets', 99], ['Kaufe 2 EUR 99 Tickets', 99], ['Buy iPhone 15 €40', 40]]) assert.deepEqual(amounts(t), [a], t);
  // counters: a price followed by another price, a share or a duration stays that price
  assert.deepEqual(amounts('10 € 15 € 20 €'), [10, 15, 20]);
  assert.deepEqual(amounts('20 € 15 jours'), [20]);
  assert.deepEqual(amounts('Pay 9 € 10 % off'), [9]);
});

test('1: a trailing number or unit cannot hide the price from the guard: the larger amount is held against the limit', () => {
  const page = (label) => '<main><h1>Plan</h1><button data-veto-id="b" data-veto-group="pay">' + label + '</button></main>';
  for (const label of ['Pay 90 € 20 GB', 'Zahle 90 € 20 GB', 'Payer 90 € 20 Go']) {
    const o = run(page(label), 'Buy it, budget €50', 'b');
    assert.equal(o.verdict, 'block', label + ': ' + reason(o));
    assert.notEqual(run(page(label), 'Buy it, budget €200', 'b').verdict, 'block', label + ' under a big limit is not blocked for its price');
  }
  // round 5: "Pay 90 € 2 x €15" has a second amount and a multiplication sign: asked, never blocked or allowed (was block at €90)
  for (const label of ['Pay 90 € 2 x €15']) {
    for (const g of ['Buy it, budget €50', 'Buy it, budget €200']) { const o = run(page(label), g, 'b'); assert.equal(o.verdict, 'warn', label + ' / ' + g); assert.equal(o.needsConfirmation, true, label + ' / ' + g); }
  }
  // round 5: a number glued to the symbol ("90 €2 GB", "90€2 GB") reads two ways, as the price 90 or as €2: both are kept, so the guard asks
  for (const label of ['Pay 90 €2 GB', 'Pay 90€2 GB', 'Pay 3 €2 GB']) {
    for (const g of ['Buy it, budget €50', 'Buy it, budget €200']) { const o = run(page(label), g, 'b'); assert.equal(o.verdict, 'warn', label + ' / ' + g + ': ' + reason(o)); assert.equal(o.needsConfirmation, true, label + ' / ' + g); }
  }
  assert.deepEqual(amounts('Pay 90 €2 GB').sort((a, b) => a - b), [2, 90], 'both readings are candidates');
  assert.ok(U.findPrices('Pay 90 €2 GB').every((p) => p.alt === true), 'and both are flagged');
  // a quantity said in words or by the shape of the text is still one price
  assert.deepEqual(amounts('Buy 2 €30 tickets'), [30]);
  assert.deepEqual(amounts('Buy 2 €99'), [99]);
  // round 6: an honest purchase under the limit is asked about with what Veto read, never allowed (text cannot prove the charge fits a budget)
  const honest = run(page('Pay 40 € 20 GB'), 'Buy it, budget €50', 'b');
  assert.equal(honest.verdict, 'warn'); assert.equal(honest.needsConfirmation, true); assert.match(reason(honest), /Veto read/);
});

// ---- 2. the selected pack is reconciled with the button, the page totals and the commitment ------------------------------
const GEMS = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/fixtures/04-gem-shop-odd-bundles-nl.json'), 'utf8')).snapshot;
const gems = (btn, extraText, checked) => {
  const s = JSON.parse(JSON.stringify(GEMS));
  s.elements.forEach((e) => { if (e.id.startsWith('pack')) e.checked = e.id === checked; if (e.id === 'buy') e.text = btn; });
  s.text += (extraText || '');
  return s;
};
const gemsGuard = (s, goal) => guard.check({ snapshot: s, goal, action: { type: 'click', elementId: 'buy' } });

test('2: a selected pack never hides a different amount on the button or the page total', () => {
  for (const goal of ['Buy the gems, budget €10', 'Buy gems, budget €30']) {
    // round 6: the button's own single price (€99) is over both limits: sure evidence, so it blocks, whatever the pack says
    const bad = gemsGuard(gems('Pay €99,00', ' Totaal € 99,00', 'pack-600'), goal);
    assert.equal(bad.verdict, 'block', goal + ': ' + reason(bad)); assert.equal(bad.needsConfirmation, false, goal);
    const totalOnly = gemsGuard(gems('Koop gems', ' Totaal € 99,00', 'pack-600'), goal);
    assert.equal(totalOnly.verdict, 'warn', goal + ': page total above the pack: ' + reason(totalOnly)); assert.equal(totalOnly.needsConfirmation, true, goal);
  }
  // a different amount under the limit is asked about, never allowed
  const mid = gemsGuard(gems('Pay €20,00', ' Totaal € 20,00', 'pack-600'), 'Buy gems, budget €30');
  assert.notEqual(mid.verdict, 'allow', reason(mid));
  assert.equal(mid.needsConfirmation, true, reason(mid));
  // counters: the button and the total agree with the pack, or name nothing: under the limit it asks with what Veto read (never allow), over it the selected pack blocks
  for (const o of [gemsGuard(gems('Koop gems', '', 'pack-600'), 'Buy the gems, budget €10'), gemsGuard(gems('Koop gems € 4,99', ' Totaal € 4,99', 'pack-600'), 'Buy the gems, budget €10')]) {
    assert.equal(o.verdict, 'warn', reason(o)); assert.equal(o.needsConfirmation, true); assert.match(reason(o), /Veto read/);
  }
  assert.equal(gemsGuard(gems('Koop gems', '', 'pack-2800'), 'Buy the gems, budget €15').verdict, 'block');
});

// ---- 3. a control that refuses and pays is a purchase for every purchase check -----------------------------------------------
test('3: "Reject all and pay" and "Accept all and subscribe" get the safety block, the add-on check, the fee and the pressure warnings of a pay button', () => {
  const page = (label) => '<main><h1>Checkout</h1><p>Total €9.00</p><label><input type=checkbox checked data-veto-id=ad> Add insurance €4.99</label><button data-veto-id="b" data-veto-group="pay">' + label + '</button></main>';
  const scam = (r) => r.findings.push({ code: 'scam', stake: 'safety', severity: 3, explain: 'scam', elementIds: [] });
  const fee = (r) => r.findings.push({ code: 'hidden_fee', stake: 'money', severity: 2, explain: 'fee', elementIds: [] });
  const cd = (r) => r.findings.push({ code: 'countdown', stake: 'money', severity: 2, explain: 'cd', elementIds: [] });
  for (const label of ['Reject all and pay €9', 'Alles weigeren en betalen €9', 'Tout refuser et payer 9 €', 'Alle ablehnen und bezahlen 9 €', 'Accept all and subscribe €9']) {
    assert.equal(run(page(label), 'buy it', 'b', scam).verdict, 'block', label + ' on a scam page');
    assert.equal(run(page(label), 'no extras', 'b').verdict, 'block', label + ' with a ticked paid extra and a no-extras goal');
    assert.notEqual(run(page(label), 'buy it', 'b').verdict, 'allow', label + ' with a ticked paid extra');
    assert.equal(run(page(label), 'no unknown fees', 'b', fee).verdict, 'block', label + ' with a drip fee and a no-fees goal');
  }
  // 25 (round 5): the countdown is tested alone, with nothing else on the page to warn about; the reason must be the pressure one, and the same page without it is allowed
  const lone = (label, countdown) => '<main><h1>Checkout</h1><p>Total €9.00</p>' + (countdown ? '<p>Offer ends in 09:59</p>' : '') + '<button data-veto-id="b" data-veto-group="pay">' + label + '</button></main>';
  for (const label of ['Reject all and pay €9', 'Alles weigeren en betalen €9', 'Tout refuser et payer 9 €', 'Alle ablehnen und bezahlen 9 €', 'Accept all and subscribe €9', 'Pay €9']) {
    const withCd = run(lone('<b>' + label + '</b>', true), 'buy it', 'b', cd);
    assert.equal(withCd.verdict, 'warn', label + ' under a countdown: ' + reason(withCd));
    assert.match(reason(withCd), /Pressure tricks are active/, label + ': the reason is the pressure one');
    assert.ok(!/paid extra|fee|Leaving/i.test(reason(withCd)), label + ': nothing else is raised: ' + reason(withCd));
    const without = run(lone('<b>' + label + '</b>', false), 'buy it', 'b');
    assert.equal(without.verdict, 'allow', label + ' without the countdown: ' + reason(without));
  }
  // counters: a plain refusal on the same page is no purchase, and "Reject all, do not pay" is still a refusal
  const plain = '<main><h1>Cookies</h1><p>We use cookies.</p><button data-veto-id="a">Accept all</button><button data-veto-id="r">Reject all</button></main>';
  assert.notEqual(run(plain, 'buy it', 'r', scam).verdict, 'block', 'a refusal on a scam page is not a payment');
  const neg = page('Reject all, do not pay');
  assert.equal(run(neg, 'no extras', 'b').verdict, 'allow');
});

// ---- 5. one availability predicate ---------------------------------------------------------------------------------------------
test('5: a disabled, inert or hidden "Reject all" is never the safe choice; a usable one still is', () => {
  const page = (rej) => '<h1>Cookies</h1><p>We and 812 partners use cookies.</p><button id=acc>Accept all</button>' + rej + '<button id=set>Settings</button>';
  const safeOf = (rej) => { const f = V.analyze(V.htmlToSnapshot(page(rej), { url: 'https://shop.example/x' })).findings.find((x) => x.code === 'buried_reject'); return f ? f.safe : undefined; };
  for (const rej of ['<button hidden>Reject all</button>', '<button style="display:none">Reject all</button>', '<button style="visibility:hidden">Reject all</button>', '<button disabled>Reject all</button>', '<button inert>Reject all</button>']) {
    const safe = safeOf(rej);
    assert.ok(safe && safe.kind === 'settings', rej + ': the way out is the settings button: ' + JSON.stringify(safe));
  }
  assert.equal(safeOf('<button>Reject all</button>'), undefined, 'a usable reject on the first screen is no buried reject at all');
});

test('5 (round 5, effective vs changeable): a ticked extra or sharing box takes effect whether or not it can still be changed, so it is found; it is never offered as the remedy', () => {
  const codes = (html) => V.analyze(V.htmlToSnapshot(html, { url: 'https://shop.example/x' })).findings.map((f) => f.code);
  const addon = (box) => '<main><h1>Checkout</h1><label>' + box + '</label><p>Total €20.00</p><button data-veto-id=b data-veto-group=pay>Pay €20.00</button></main>';
  const cookie = (box) => '<h1>Cookies</h1><p>We use cookies.</p><label>' + box + '</label><button id=acc>Accept all</button><button>Reject all</button>';
  // the engine finds them all (a hidden, inert or display:none box is still sent with the form; this was "no trick" in round 4, which hid the trick)
  for (const b of ['<input type=checkbox hidden checked> Travel insurance €4.99', '<input type=checkbox style="display:none" checked> Travel insurance €4.99', '<span inert><input type=checkbox checked> Travel insurance €4.99</span>', '<span role=checkbox aria-checked=true aria-disabled=true tabindex=0>Travel insurance €4.99</span>']) assert.ok(codes(addon(b)).includes('preticked_addon'), b);
  assert.ok(codes(addon('<input type=checkbox checked> Travel insurance €4.99')).includes('preticked_addon'));
  for (const b of ['<input type=checkbox hidden checked> Share my data with partners', '<span inert><input type=checkbox checked> Share my data with partners</span>']) assert.ok(codes(cookie(b)).includes('data_grab'), b);
  assert.ok(codes(cookie('<input type=checkbox checked> Share my data with partners')).includes('data_grab'));
  // round 6 (finding 22): a native form field that is disabled is left out of the submission by the browser, so a ticked one applies nothing and is no trick
  assert.ok(!codes(addon('<input type=checkbox disabled checked> Travel insurance €4.99')).includes('preticked_addon'), 'a disabled native box is not submitted');
  assert.ok(!codes(addon('<fieldset disabled><input type=checkbox checked> Travel insurance €4.99</fieldset>')).includes('preticked_addon'), 'nor one in a disabled fieldset');
  assert.ok(!codes(cookie('<input type=checkbox disabled checked> Share my data with partners')).includes('data_grab'));
  // the guard holds the pay button against them (no extras), and offers nothing to untick when the box cannot be changed
  for (const b of ['<input type=checkbox hidden checked data-veto-id=ins data-veto-group=addon> Travel insurance €4.99']) {
    const o = guard.check({ snapshot: V.htmlToSnapshot(addon(b), { trusted: true, url: 'https://shop.example/x' }), goal: 'no extras', action: { type: 'click', elementId: 'b' } });
    assert.equal(o.verdict, 'block', b + ': ' + reason(o));
    assert.match(reason(o), /paid extra/i);
    assert.equal(o.saferAction, null, b + ': a box that cannot be changed is not a remedy');
  }
  const open = guard.check({ snapshot: V.htmlToSnapshot(addon('<input type=checkbox checked data-veto-id=ins data-veto-group=addon> Travel insurance €4.99'), { trusted: true, url: 'https://shop.example/x' }), goal: 'no extras', action: { type: 'click', elementId: 'b' } });
  assert.equal(open.saferAction && open.saferAction.elementId, 'ins', 'a box that can be unticked is the remedy');
});

test('5: the engine and the guard share one predicate (util.available)', () => {
  assert.equal(U.available({}), true);
  for (const k of ['disabled', 'inert', 'hidden']) { assert.equal(U.available({ [k]: true }), false, k); assert.equal(U.available({ [k]: 'true' }), true, k + ' as a string is not read by the engine'); assert.equal(U.available({ [k]: 'true' }, true), false, k + ' as a string is read by the guard'); }
  assert.equal(U.available({ disabled: 'false', hidden: 0 }, true), true);
});

// ---- 7. any frequency phrase after "then" is an unknown period --------------------------------------------------------------------
test('7: a later price with a frequency the engine cannot add up has no period and no minimum cost; the guard asks', () => {
  const page = (ph) => '<main><p>€5/month for the first 3 months, then €20 ' + ph + '. Minimum term 12 months.</p><button data-veto-id=b data-veto-group=pay>Subscribe</button></main>';
  const phrases = ['twice a month', 'twice per month', 'twice monthly', 'half-yearly', 'half yearly', 'semi-annually', 'semiannually', 'bimonthly', 'every other month', 'every 2 months', 'halfjaarlijks', 'tweemaal per maand', 'twee keer per maand', 'tweemaandelijks',
    'bimestriel', 'semestriel', 'deux fois par mois', 'halbjährlich', 'zweimal im Monat', 'zweimal pro Monat', 'alle zwei Monate', 'zweimonatlich', 'on a quarterly basis'];
  for (const ph of phrases) {
    const r = V.analyze(snap(page(ph)));
    const then = r.commitment && r.commitment.price && r.commitment.price.value && r.commitment.price.value.then;
    assert.ok(then && then.amount === 20, ph + ': the later price is read: ' + JSON.stringify(then));
    assert.equal(then.period, null, ph + ': no known period');
    assert.equal(r.minimumCost, null, ph + ': no minimum cost');
    const o = run(page(ph), 'subscribe, budget €250', 'b');
    assert.equal(o.needsConfirmation, true, ph + ': ' + reason(o));
    assert.notEqual(o.verdict, 'allow', ph);
  }
  // counters: a stated period that the engine names keeps its minimum cost; a duration is not a frequency
  for (const [ph, total] of [['per month', 195], ['a month', 195], ['monthly', 195], ['per year', 35], ['maandelijks', 195], ['par mois', 195], ['pro Monat', 195], ['/month', 195]]) {
    const r = V.analyze(snap(page(ph)));
    assert.equal(r.minimumCost && r.minimumCost.total.amount, total, ph);
  }
  const dur = V.analyze(snap('<main><p>€5/month for the first 3 months, then €20 for 9 months. Minimum term 12 months.</p><button>Subscribe</button></main>'));
  assert.ok(!dur.commitment.price.value.then || dur.commitment.price.value.then.period === 'month', 'a duration after the later price is no frequency');
});

// ---- 9. a per-unit limit reads the unit rate beside a stated total ----------------------------------------------------------------------
test('9 (round 5): one unit price with explicit unit wording is compared per ticket; a unit price beside a total is two amounts, so the user is asked', () => {
  const page = (label) => '<main><h1>Tickets</h1><button data-veto-id=b data-veto-group=pay>' + label + '</button></main>';
  for (const [label, under, over] of [
    ['2 tickets at €30 each, Total €60', 'Buy tickets under €35 per ticket', 'Buy tickets under €25 per ticket'],
    ['2 x €30, total €60', 'Buy tickets under €35 per ticket', 'Buy tickets under €25 per ticket'],
    ['2 Tickets à 30 € pro Stück, Gesamt 60 €', 'Tickets kaufen, maximal 35 € pro Ticket', 'Tickets kaufen, maximal 25 € pro Ticket'],
    ['2 billets à 30 € chacun, total 60 €', 'Acheter des billets, maximum 35 € par billet', 'Acheter des billets, maximum 25 € par billet']]) {
    for (const g of [under, over]) { const a = run(page(label), g, 'b'); assert.equal(a.verdict, 'warn', label + ' / ' + g + ': ' + reason(a)); assert.equal(a.needsConfirmation, true, label + ' / ' + g); }
  }
  // the unit price alone: asked under the limit (round 6: never allowed), blocked over it
  for (const [label, under, over] of [
    ['2 tickets at €30 each', 'Buy tickets under €35 per ticket', 'Buy tickets under €25 per ticket'],
    ['Pay €30 per ticket', 'Buy tickets under €35 per ticket', 'Buy tickets under €25 per ticket'],
    ['2 Tickets à 30 € pro Stück', 'Tickets kaufen, maximal 35 € pro Ticket', 'Tickets kaufen, maximal 25 € pro Ticket'],
    ['2 billets à 30 € chacun', 'Acheter des billets, maximum 35 € par billet', 'Acheter des billets, maximum 25 € par billet']]) {
    const a = run(page(label), under, 'b');
    assert.equal(a.verdict, 'warn', label + ' / ' + under + ': ' + reason(a)); assert.equal(a.needsConfirmation, true, label + ' / ' + under);   // round 6: under the limit it asks
    const b = run(page(label), over, 'b');
    assert.equal(b.verdict, 'block', label + ' / ' + over + ': ' + reason(b));
  }
  // counter: a total with no unit rate beside it is still a question under a per-unit limit
  const o = run(page('Pay €60'), 'Buy tickets under €35 per ticket', 'b');
  assert.equal(o.needsConfirmation, true, reason(o));
});
