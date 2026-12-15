// 15 Dec 2026, round 7 (agent W1; Codex verify of 28d268b, guard cases 1-9). Every remaining allow under a restrictive goal came from the guard failing to RECOGNISE a purchase, and no word list is
// ever complete, so the default is inverted: under a limit, a per-unit limit, "do not buy", "no subscription" or "no extras" an action is a plain allow ONLY when it is positively not a purchase
// (reading, typing in a non-payment field, a plain link, a refusal, unticking an extra, closing or expanding something, an information phrase on a page without card fields). Everything else asks
// (warn + needsConfirmation). Block stays on sure evidence, plus: "do not spend over / above / beyond", an explicit pay or subscribe phrase under a prohibition, a native submit of a card form,
// and a control whose own label buys an optional extra under "no extras".
// Fictional amounts only. Run: node --test test/guard-round7.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const V = Object.assign({}, require('../core/veto-i18n.js'), require('../core/veto-core.js'), require('../core/veto-html.js'), require('../core/veto-guard.js'));
const { guard } = V;

const snap = (html, opts) => V.htmlToSnapshot(html, Object.assign({ trusted: true, url: 'https://shop.example/x' }, opts || {}));
const run = (html, goal, id = 'b', type = 'click') => guard.check({ snapshot: snap(html), goal, action: { type, elementId: id } });
const kind = (o) => o.verdict + (o.needsConfirmation ? '+ask' : '');
const reason = (o) => o.reasons.map((r) => r.en).join(' | ');
const B = (label, pre = '') => '<main>' + pre + '<button data-veto-id="b">' + label + '</button></main>';
const CARD = '<input name="n" autocomplete="cc-number">';

// ---- the nine Codex reproductions ------------------------------------------------------------------------------------------------------------------
test('Codex cases 1-9: every one is no longer a plain allow, with the expected kind of answer', () => {
  const rows = [
    // [case, html, goal, expected]
    ['1  native submit of a card form, explicit phrase', '<form action="/charge" method="post">' + CARD + '<button data-veto-id="b">Submit payment</button></form>', 'budget $50', 'warn+ask'],
    ['1b same under "do not buy"', '<form action="/charge" method="post">' + CARD + '<button data-veto-id="b">Submit payment</button></form>', 'Do not buy anything', 'block'],
    ['1c a neutral label on a card form is still a payment', '<form>' + CARD + '<button data-veto-id="b">Done</button></form>', 'Do not buy anything', 'block'],
    ['1d same under a limit', '<form>' + CARD + '<button data-veto-id="b">Done</button></form>', 'budget $50', 'warn+ask'],
    ['1e input type=submit on a card form', '<form>' + CARD + '<input type="submit" data-veto-id="b" value="Continue"></form>', 'Do not buy anything', 'block'],
    ['2  subscribe now, no price', B('Subscribe now'), 'No subscription', 'block'],
    ['2b under a limit', B('Subscribe now'), 'budget $50', 'warn+ask'],
    ['2c under do not buy', B('Subscribe now'), 'Do not buy anything', 'block'],
    ['3  start my subscription', B('Start my subscription'), 'No subscription', 'block'],
    ['3b under a limit', B('Start my subscription'), 'budget $50', 'warn+ask'],
    ['4  the product is called a guide', B('Buy the travel guide'), 'Do not buy anything', 'block'],
    ['4b under a limit', B('Buy the travel guide'), 'budget $50', 'warn+ask'],
    ['5  inline markup splits the verb', '<main><button data-veto-id="b"><span>Bu</span>y $90</button></main>', 'budget $50', 'block'],
    ['5b under do not buy', '<main><button data-veto-id="b"><span>Bu</span>y $90</button></main>', 'Do not buy anything', 'block'],
    ['5c split inside a longer word group', '<main><button data-veto-id="b"><b>Pa</b><i>y</i> now</button></main>', 'Do not buy anything', 'block'],
    ['6  do not spend over', B('Pay $90'), 'Do not spend over $50', 'block'],
    ['6b above', B('Pay $90'), 'Do not spend above $50', 'block'],
    ['6c beyond', B('Pay $90'), 'never spend beyond $50', 'block'],
    ['6d more than', B('Pay $90'), "don't spend more than $50", 'block'],
    ['6e NL', B('Betaal €90'), 'niet meer dan €50 uitgeven', 'block'],
    ['6f NL, verb first', B('Betaal €90'), 'geef niet meer uit dan €50', 'block'],
    ['6g FR', B('Payer 90 €'), 'ne dépense pas plus de 50 €', 'block'],
    ['6h FR', B('Payer 90 €'), 'ne dépensez pas plus que 50 euros', 'block'],
    ['6i DE', B('Jetzt 90 € zahlen'), 'nicht mehr als 50 € ausgeben', 'block'],
    ['6j DE, verb first', B('Jetzt 90 € zahlen'), 'gib nicht mehr aus als 50 €', 'block'],
    ['6k under the limit it asks, it does not block', B('Pay $20'), 'Do not spend over $50', 'warn+ask'],
    ['7  pay wording beyond the reader cutoff', B('A'.repeat(1500) + ' Pay $90'), 'budget $50', 'warn+ask'],
    ['7b under do not buy', B('A'.repeat(1500) + ' Pay $90'), 'Do not buy anything', 'warn+ask'],
    ['7c not cut at 1500 but at the sensor clip', B('A'.repeat(520) + ' Pay $90'), 'Do not buy anything', 'block'],
    ['8  recurring billing beyond 200 characters', B('Pay $90 ' + 'A'.repeat(200) + ' monthly subscription'), 'No subscription', 'block'],
    ['8b beyond 500 characters too', B('Pay $90 ' + 'A'.repeat(700) + ' monthly subscription'), 'No subscription', 'block'],
    ['9  buy an extra directly', B('Buy extra insurance $90'), 'no extras', 'block'],
    ['9b NL', B('Koop extra verzekering €9'), 'geen extra\'s', 'block'],
    ['9c FR', B('Ajouter une assurance 9 €'), 'sans extras', 'block'],
    ['9d DE', B('Gepäck hinzufügen 9 €'), 'keine Extras', 'block'],
    ['9e priority', B('Add priority boarding'), 'no extras', 'block'],
    ['9f seat', B('Select seat 12A +$12'), 'no extras', 'block'],
    ['9g an unticked box that adds an extra', '<main><label><input type="checkbox" data-veto-id="b"> Add insurance €9</label></main>', 'no extras', 'block']
  ];
  const bad = [];
  for (const [name, html, goal, want] of rows) {
    const o = run(html, goal);
    if (kind(o) !== want) bad.push(name + ': ' + kind(o) + ' (wanted ' + want + ') ' + reason(o).slice(0, 90));
  }
  assert.deepEqual(bad, []);
});

// ---- the counter-tests: positively not a purchase stays a plain allow under the same goals -----------------------------------------------------------
const GOALS = ['budget $50', 'Do not buy anything', 'No subscription', 'no extras', 'Do not spend over $50', 'under €10 per ticket'];
test('counters: reading, plain navigation, a refusal, unticking an extra, closing, and an information phrase stay allowed', () => {
  const page = (inner) => '<main><h1>Garden chair</h1><p>Wooden chair, €45.</p>' + inner + '</main>';
  const allowed = [
    ['a link "Read reviews"', page('<a href="/reviews" data-veto-id="b">Read reviews</a>')],
    ['a button "Read reviews"', page('<button type="button" data-veto-id="b">Read reviews</button>')],
    ['a "Next page" link', page('<a href="/p2" data-veto-id="b">Next page</a>')],
    ['a "Home" link', page('<a href="/" data-veto-id="b">Home</a>')],
    ['a "Product details" link', page('<a href="/d" data-veto-id="b">Product details</a>')],
    ['a "Size guide" link', page('<a href="/s" data-veto-id="b">Size guide</a>')],
    ['an NL link', page('<a href="/s" data-veto-id="b">Bekijk alle stoelen</a>')],
    ['a FR link', page('<a href="/s" data-veto-id="b">Voir les avis</a>')],
    ['a DE link', page('<a href="/s" data-veto-id="b">Zur Startseite</a>')],
    ['"Reject all" on a cookie banner', '<main><p>We use cookies for ads.</p><button data-veto-id="a">Accept all</button><button data-veto-id="b">Reject all</button></main>'],
    ['"Alles weigeren"', '<main><p>Cookies.</p><button data-veto-id="b">Alles weigeren</button></main>'],
    ['"No thanks"', page('<button data-veto-id="b">No thanks</button>')],
    ['"Maybe later"', page('<button data-veto-id="b">Maybe later</button>')],
    ['unticking an insurance box', page('<label><input type="checkbox" checked data-veto-id="b"> Add insurance €9</label>')],
    ['unticking a switch', page('<button role="switch" aria-checked="true" data-veto-id="b">Gift wrap</button>')],
    ['a close button', page('<button type="button" aria-label="Close" data-veto-id="b">Close</button>')],
    ['a dismiss "×"', page('<button type="button" data-veto-id="b">×</button>')],
    ['"Show more"', page('<button type="button" data-veto-id="b">Show more</button>')],
    ['"Order information" with no card fields', page('<button type="button" data-veto-id="b">Order information</button>')],
    ['"How to pay" as a link', page('<a href="/how" data-veto-id="b">How to pay</a>')],
    ['"Bestellinformationen"', page('<button type="button" data-veto-id="b">Bestellinformationen</button>')],
    ['"Cancel subscription"', page('<button type="button" data-veto-id="b">Cancel subscription</button>')]
  ];
  const bad = [];
  for (const goal of GOALS) {
    for (const [name, html] of allowed) {
      const o = run(html, goal);
      if (o.verdict !== 'allow') bad.push(goal + ' | ' + name + ': ' + kind(o) + ' ' + reason(o).slice(0, 80));
    }
  }
  assert.deepEqual(bad, []);
  // typing into a field that is no payment field commits nothing
  const search = '<main><input type="search" name="q" placeholder="Search chairs" data-veto-id="b"></main>';
  for (const goal of GOALS) assert.equal(guard.check({ snapshot: snap(search), goal, action: { type: 'type', elementId: 'b' } }).verdict, 'allow', goal + ': typing in a search box');
  // "typing" on a control that is not a field is not typing: a pay button is still asked about
  for (const goal of GOALS) {
    const o = guard.check({ snapshot: snap(B('Frobnicate')), goal, action: { type: 'type', elementId: 'b' } });
    assert.ok(o.verdict !== 'allow' && o.needsConfirmation, goal + ': a "type" on a button');
  }
  // and without a rule nothing here is held at all (the default-ask is for restrictive goals only)
  for (const goal of ['', 'Find a chair', 'cheapest', 'at least €10']) {
    assert.equal(run(B('Pay $90'), goal).verdict, 'allow', 'no restrictive goal: ' + goal);
    assert.equal(run('<main><button data-veto-id="b">Whatever</button></main>', goal).verdict, 'allow', 'no restrictive goal: ' + goal);
  }
});

test('the default is to ask: whatever the control says, a button, a submit, a control with money, a cut one, or any control on a card page is warn + needsConfirmation', () => {
  const asks = [
    ['an unknown button', B('Proceed with the thing')],
    ['a made-up verb on a button', B('Frobnicate now')],
    ['a plain button', B('Continue')],
    ['a native submit with a neutral label, no card field', '<main><form><input name="q"><button data-veto-id="b">Done</button></form></main>'],
    ['a link that carries a price', '<main><a href="/x" data-veto-id="b">Chair €45</a></main>'],
    ['a link with pay wording', '<main><a href="/x" data-veto-id="b">Complete your order</a></main>'],
    ['"Back this project"', '<main><a href="/x" data-veto-id="b">Back this project</a></main>'],
    ['"Start now"', '<main><a href="/x" data-veto-id="b">Start now</a></main>'],
    ['"Donate"', '<main><a href="/x" data-veto-id="b">Donate</a></main>'],
    ['"Upgrade"', '<main><a href="/x" data-veto-id="b">Upgrade</a></main>'],
    ['"Renew"', '<main><a href="/x" data-veto-id="b">Renew</a></main>'],
    ['a link on a page with card fields', '<main>' + CARD + '<a href="/x" data-veto-id="b">Terms</a></main>'],
    ['"Order information" on a page with card fields', '<main>' + CARD + '<button type="button" data-veto-id="b">Order information</button></main>'],
    ['a close button inside a form (native submit)', '<main><form><button data-veto-id="b">Close</button></form></main>'],
    ['ticking a box', '<main><label><input type="checkbox" data-veto-id="b"> Gift wrap</label></main>'],
    ['a radio', '<main><label><input type="radio" name="s" data-veto-id="b"> Express shipping</label></main>'],
    ['typing a card number', '<main>' + CARD + '</main>'],
    ['a refusal that goes on to pay', B('No thanks, continue to checkout')],
    ['a cut label', B('Read more ' + 'A'.repeat(1700))]
  ];
  const bad = [];
  for (const goal of ['budget $50', 'No subscription', 'no extras', 'Do not spend over $50']) {
    for (const [name, html] of asks) {
      const o = guard.check({ snapshot: snap(html), goal, action: { type: /typing/.test(name) ? 'type' : 'click', elementId: /typing/.test(name) ? 'input-1' : 'b' } });
      if (o.verdict === 'allow' || (o.verdict === 'warn' && !o.needsConfirmation)) bad.push(goal + ' | ' + name + ': ' + kind(o));
    }
  }
  assert.deepEqual(bad, []);
  // every reason is in four languages
  const o = run(B('Frobnicate now'), 'no extras');
  for (const l of ['en', 'nl', 'fr', 'de']) assert.ok(o.reasons[0][l] && o.reasons[0][l].length > 20, l);
});

test('the reasons say why: cut text, a purchase, or just not recognised', () => {
  assert.match(reason(run(B('Read more ' + 'A'.repeat(1700)), 'no extras')), /cut off/);
  assert.match(reason(run(B('Pay €20'), 'no extras')), /looks like a purchase/);
  assert.match(reason(run(B('Frobnicate'), 'no extras')), /cannot tell that this control is not a purchase/);
  assert.match(reason(run(B('Buy extra insurance $90'), 'no extras')), /no extras/);
});

// ---- the classifier ---------------------------------------------------------------------------------------------------------------------------
test('purchaseIntent: explicit phrases are strong and explicit; informational constructions stay informational; a product named "guide" is bought', () => {
  const U = V.util;
  for (const t of ['Submit payment', 'Confirm payment', 'Complete purchase', 'Submit order', 'Betaling afronden', 'Valider la commande', 'Zahlung abschließen']) {
    const i = U.purchaseIntent(t);
    assert.deepEqual([i.kind, i.strong, i.explicit], ['pay', true, true], t);
  }
  for (const t of ['Subscribe now', 'Start my subscription', 'Start the premium subscription', 'Abonneer nu', 'Jetzt abonnieren']) {
    const i = U.purchaseIntent(t);
    assert.deepEqual([i.kind, i.strong, i.explicit], ['subscribe', true, true], t);
  }
  assert.equal(U.purchaseIntent('Subscribe').explicit, false, 'a bare "Subscribe" is not explicit');
  assert.equal(U.purchaseIntent('Start free trial').strong, false, 'a trial start stays a weak commit word');
  for (const t of ['Buy the travel guide', 'Buy guide', 'Koop de reisgids', 'Purchase our support plan', 'Order the user guide']) assert.equal(U.purchaseIntent(t).kind, 'pay', t);
  for (const t of ['Order information', 'Pay by card FAQ', 'Order help', 'Purchase information', 'How to pay', 'Betalen: meer info']) assert.equal(U.purchaseIntent(t).kind, 'none', t);
  assert.equal(U.purchaseIntent('Pay with saved information').kind, 'pay');
});

// ---- the reader -------------------------------------------------------------------------------------------------------------------------------
test('reader: adjacent inline text nodes join as the browser shows them; a space only at a block boundary, where the source has one, or where a join cannot sit inside a word', () => {
  const text = (html) => snap(html).elements[0].text;
  assert.equal(text('<button><span>Bu</span>y $90</button>'), 'Buy $90');
  assert.equal(text('<button><b>Pa</b><i>y</i><span> now</span></button>'), 'Pay now');
  assert.equal(text('<button><span>Su</span><span>bscr</span><span>ibe</span> now</button>'), 'Subscribe now');
  assert.equal(text('<button><span>€9</span><span>,99</span></button>'), '€9,99');
  assert.equal(text('<button>Pay <span>now</span></button>'), 'Pay now', 'whitespace in the source is kept');
  assert.equal(text('<button><span>Pay</span> <span>now</span></button>'), 'Pay now');
  assert.equal(text('<button><div>Pay</div><div>now</div></button>'), 'Pay now', 'a block boundary is a space');
  assert.equal(text('<button><span>Adulte</span><span>24 €</span></button>'), 'Adulte 24 €', 'a letter and a digit never join into one token');
  assert.equal(text('<button><span>an</span><span>Dès</span></button>'), 'an Dès', 'a lower-case letter into a capital is a new word');
  assert.equal(text('<a href="/"><span>shop</span>.<span>example</span></a>'), 'shop.example');
});

test('reader: a clipped control carries cut:true; a native submit carries submit:true and, on a form with a card field, cardForm:true', () => {
  const s = snap('<main><button data-veto-id="a">' + 'A'.repeat(1700) + '</button><button data-veto-id="c">Short</button></main>');
  assert.equal(s.elements.find((e) => e.id === 'a').cut, true);
  assert.equal(s.elements.find((e) => e.id === 'a').text.length, 1500);
  assert.equal(s.elements.find((e) => e.id === 'c').cut, undefined);
  const f = snap('<form><button data-veto-id="s1">Go</button>' + CARD + '<input type="submit" data-veto-id="s2" value="Pay"><button type="button" data-veto-id="n">Hide</button></form><form><button data-veto-id="o">Search</button></form><button data-veto-id="x">Outside</button>');
  const by = (id) => f.elements.find((e) => e.id === id);
  assert.deepEqual([by('s1').submit, by('s1').cardForm], [true, true], 'a submit that comes before the card field is marked too');
  assert.deepEqual([by('s2').submit, by('s2').cardForm], [true, true]);
  assert.deepEqual([by('n').submit, by('n').cardForm], [undefined, undefined], 'type=button submits nothing');
  assert.deepEqual([by('o').submit, by('o').cardForm], [true, undefined], 'another form, no card field');
  assert.deepEqual([by('x').submit, by('x').cardForm], [undefined, undefined], 'outside any form');
  // a form attribute attaches a button to a form elsewhere
  const g = snap('<button form="pf" data-veto-id="b">Done</button><form id="pf">' + CARD + '</form>', { trusted: false });
  assert.equal(g.elements.find((e) => e.text === 'Done').cardForm, true);
});

// ---- limits: the spending verb with an upper bound ---------------------------------------------------------------------------------------------
test('limits: "do not spend over / above / more than / beyond" and the NL / FR / DE equivalents read as an inclusive limit; "spend over" alone is no limit', () => {
  const lim = (g) => guard.parseGoal(g).limits.map((l) => [l.amount, l.currency, l.strict]);
  for (const g of ['Do not spend over $50', 'do not spend above $50', "don't spend more than $50", 'never spend beyond $50', 'Do not pay over $50', 'do not go over $50', "don't exceed $50", 'must not spend more than $50', 'Please do not spend over $50 in total']) {
    assert.deepEqual(lim(g), [[50, 'USD', false]], g);
  }
  for (const g of ['niet meer dan €50 uitgeven', 'geef niet meer uit dan €50', 'geef niet meer dan 50 euro uit', 'niet boven de €50 uitgeven', 'ne dépense pas plus de 50 €', 'ne dépensez pas plus que 50 euros', 'ne pas dépenser plus de 50 €', 'ne pas dépasser 50 €',
    'nicht mehr als 50 € ausgeben', 'gib nicht mehr aus als 50 €', 'gib nicht mehr als 50 € aus', 'gib nicht über 50 € aus']) {
    assert.deepEqual(lim(g), [[50, 'EUR', false]], g);
  }
  assert.deepEqual(lim('spend over $50'), [], 'no negation: not a limit');
  assert.deepEqual(lim('I will spend over $50 happily, at least $10'), [], 'a lower bound is still not a limit');
});

// ---- property tests (seeded) -------------------------------------------------------------------------------------------------------------------
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

test('property (seeded): a button whose words the guard has never heard of is never a plain allow under a restrictive goal, and an inline split of a verb reads like the whole verb', () => {
  const r = rng(7007);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const NONSENSE = ['frob', 'zlork', 'quib', 'wumble', 'snarf', 'blip', 'kreb', 'vorp', 'dax', 'plim'];
  const REAL = ['Pay', 'Buy', 'Subscribe', 'Order', 'Checkout', 'Donate', 'Upgrade', 'Renew', 'Betaal', 'Koop', 'Bestel', 'Payer', 'Acheter', 'Kaufen', 'Bezahlen', 'Abonnieren'];
  const goals = ['budget $50', 'Do not buy anything', 'No subscription', 'no extras', 'Do not spend over $50', 'under €10 per ticket'];
  const bad = [];
  for (let i = 0; i < 150; i++) {
    const goal = pick(goals);
    // 1. a made-up button label, with or without an amount
    const label = pick(NONSENSE) + ' ' + pick(NONSENSE) + (r() < 0.4 ? ' $' + (1 + Math.floor(r() * 99)) : '');
    const o = run(B(label), goal);
    if (o.verdict === 'allow' || (o.verdict === 'warn' && !o.needsConfirmation)) bad.push('made-up: ' + goal + ' | ' + label + ' -> ' + kind(o));
    // 2. a real verb split by inline markup at a random point, with an amount: never allowed, and the text is the whole label
    const verb = pick(REAL), at = 1 + Math.floor(r() * (verb.length - 1));
    const split = '<main><button data-veto-id="b"><span>' + verb.slice(0, at) + '</span>' + verb.slice(at) + ' $' + (1 + Math.floor(r() * 99)) + '</button></main>';
    const sn = snap(split);
    if (sn.elements[0].text.replace(/ \$\d+$/, '') !== verb) bad.push('split text: ' + sn.elements[0].text);
    const os = run(split, goal);
    if (os.verdict === 'allow' || (os.verdict === 'warn' && !os.needsConfirmation)) bad.push('split: ' + goal + ' | ' + verb + '@' + at + ' -> ' + kind(os));
    // 3. any native submit button is never allowed
    const sub = '<main><form><input name="q"><button data-veto-id="b">' + pick(NONSENSE) + '</button></form></main>';
    const ou = run(sub, goal);
    if (ou.verdict === 'allow' || (ou.verdict === 'warn' && !ou.needsConfirmation)) bad.push('submit: ' + goal + ' -> ' + kind(ou));
  }
  assert.deepEqual(bad, []);
});

test('property (seeded): a link with no pay wording and no amount is allowed, with any of them it asks, and a cut label always asks', () => {
  const r = rng(4242);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const PLAIN = ['Home', 'About us', 'Contact', 'Reviews', 'Size guide', 'Shipping policy', 'Privacy', 'Terms', 'Help centre', 'Next page', 'Previous page', 'Chairs', 'Tables', 'Voir les avis', 'Bekijk alle stoelen', 'Zur Startseite'];
  const PAYISH = ['Pay now', 'Complete your order', 'Back this project', 'Start now', 'Donate', 'Upgrade', 'Renew', 'Subscribe', 'Checkout', 'Confirm', 'Submit', 'Order now', 'Betaal nu', 'Bestel', 'Payer', 'Jetzt kaufen', 'Soutenir le projet', 'Verlängern'];
  const goals = ['budget $50', 'Do not buy anything', 'No subscription', 'no extras', 'Do not spend over $50'];
  const link = (t) => '<main><p>Garden chair</p><a href="/x" data-veto-id="b">' + t + '</a></main>';
  const bad = [];
  for (let i = 0; i < 120; i++) {
    const goal = pick(goals);
    const plain = pick(PLAIN), pay = pick(PAYISH);
    if (run(link(plain), goal).verdict !== 'allow') bad.push('plain should allow: ' + goal + ' | ' + plain + ' -> ' + kind(run(link(plain), goal)));
    const o = run(link(pay), goal);
    if (o.verdict === 'allow' || (o.verdict === 'warn' && !o.needsConfirmation)) bad.push('pay wording: ' + goal + ' | ' + pay + ' -> ' + kind(o));
    const priced = run(link(plain + ' $' + (1 + Math.floor(r() * 99))), goal);
    if (priced.verdict === 'allow') bad.push('priced link: ' + goal + ' | ' + plain);
    const cut = run(link(plain + ' ' + 'A'.repeat(1600)), goal);
    if (cut.verdict === 'allow') bad.push('cut link: ' + goal);
  }
  assert.deepEqual(bad, []);
});
