// 15 Dec 2026, round 8 (agent V1; Codex verify of e8ee127, guard cases 1-8). The round-7 allow list ("positively not a purchase") let eight shapes through, all because a control was
// waved through on ONE thing it said or was: an information noun in the label, a leading cancel verb, a "link" with an unlisted charge verb, a ticked box, a click called "typing", a
// close icon whose accessible name pays, a goal limit written in a form the parser did not know. The class fix: under a money rule an exemption needs ALL of
//   A  no script behind the control (inline handler: scripted)
//   B  no payment surface around a button or a field (links: a real address, no money wording in the words or the address)
//   C  both names judged (the visible text and the accessible name: aria-label, title, value, alt)
//   D  a label that holds nothing else (cancel / leave / close only; information with no pay verb; unticking only a named optional extra; typing only a "type" on an editable field)
//   E  money in the goal that no limit word explains is an unresolved spending constraint
// Fictional amounts only. Run: node --test test/guard-round8.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const V = Object.assign({}, require('../core/veto-i18n.js'), require('../core/veto-core.js'), require('../core/veto-html.js'), require('../core/veto-guard.js'));
const { guard } = V;

const snap = (html, opts) => V.htmlToSnapshot(html, Object.assign({ trusted: true, url: 'https://shop.example/x' }, opts || {}));
const check = (html, goal, id = 'b', type = 'click') => guard.check({ snapshot: snap(html), goal, action: { type, elementId: id } });
const kind = (o) => o.verdict + (o.needsConfirmation ? '+ask' : '');
const held = (o) => o.verdict === 'block' || (o.verdict === 'warn' && o.needsConfirmation === true);
const reason = (o) => o.reasons.map((r) => r.en).join(' | ');
const GOALS = ['budget €50', 'Do not buy anything', 'No subscription', 'no extras'];

// ---- the eight Codex reproductions, under all four goals ---------------------------------------------------------------------------------------------
const PREFIX = '<form id="sale" method="post" action="/charge">Total €90</form>';
const ATTR = 'data-veto-id="b" onclick="document.forms.sale.requestSubmit()"';
const CASES = [
  ['1  payment for support', '<button @>Pay for support</button>'],
  ['2  renewal with acceptance of terms', '<button @>Renew membership and accept terms</button>'],
  ['3  cancellation followed by paid renewal', '<button @>Cancel trial and renew membership</button>'],
  ['4  explicit card charge through a link', '<a @ href="/charge">Charge my card</a>'],
  ['5  checked checkbox that charges', '<input @ type="checkbox" checked aria-label="Pay €90">'],
  ['6  click on a readonly payment field', '<input @ type="text" readonly aria-label="Pay €90">'],
  ['7  accessible payment label behind a close icon', '<button @ aria-label="Pay €90">×</button>']
];

test('Codex guard cases 1-7: none is a plain allow under any of the four goals', () => {
  const bad = [];
  for (const [name, c] of CASES) for (const goal of GOALS) {
    const o = check(PREFIX + c.replace('@', ATTR), goal);
    if (!held(o)) bad.push(name + ' | ' + goal + ' -> ' + kind(o));
  }
  assert.deepEqual(bad, []);
});

test('the same eight shapes without the script and without the payment form are still held (the label itself is the evidence)', () => {
  const bad = [];
  for (const [name, c] of CASES) for (const goal of GOALS) {
    const o = check('<main><p>Garden chair</p>' + c.replace('@', 'data-veto-id="b"') + '</main>', goal);
    // a bare "Cancel trial and renew membership" or "Renew membership and accept terms" on a plain page is a label that holds a second step: asked, never allowed
    if (!held(o)) bad.push(name + ' | ' + goal + ' -> ' + kind(o));
  }
  assert.deepEqual(bad, []);
});

test('case 8: a spending limit in a form the parser did not read is read now; with no limit word at all it is an unresolved constraint that asks', () => {
  const html = '<form method="post" action="/charge"><button data-veto-id="b">Pay €90</button></form>';
  for (const g of ['€50 spending limit', 'Cap my spending at €50', 'cap spending at €50', 'budget <= €50', '<= €50', '≤ €50', 'max. €50', 'spending limit of €50', 'my spending limit is €50 in total',
    '€50 max', 'maximaal €50 uitgeven', 'bestedingslimiet €50', 'beperk mijn uitgaven tot €50', '50 € Ausgabenlimit', 'Ausgabenlimit 50 €', 'Begrenze meine Ausgaben auf 50 €', 'plafonne mes dépenses à 50 €', 'plafond de 50 €']) {
    const p = guard.parseGoal(g);
    assert.deepEqual(p.limits.map((l) => [l.amount, l.currency]), [[50, 'EUR']], g);
    assert.equal(p.limitUnparsed, false, g);
    assert.equal(kind(check(html, g)), 'block', g + ': €90 over a €50 limit');
  }
  // money in the goal that is no limit and no lower bound: the user said an amount and Veto cannot say what it constrains
  for (const g of ['Buy the €20 shirt', 'Get the plan for €9 a month', 'Koop de trui van €30', 'Acheter le sac à 40 €', 'Kaufe das Buch für 15 €']) {
    const p = guard.parseGoal(g);
    assert.equal(p.limits.length, 0, g);
    assert.equal(p.limitUnparsed, true, g);
    const o = check(html, g);
    assert.ok(held(o), g + ': a purchase asks (' + kind(o) + ')');
    // and so does a control that is not positively harmless
    assert.ok(held(check('<main><button data-veto-id="b">Frobnicate</button></main>', g)), g + ': an unknown control asks');
    // while reading stays quiet
    assert.equal(check('<main><a href="/p2" data-veto-id="b">Next page</a></main>', g).verdict, 'allow', g + ': a plain link');
  }
  // a lower bound or a goal with no money is not an unresolved constraint
  for (const g of ['at least €10', 'minimum €10', 'mindestens 10 €', 'au moins 10 €', 'minstens €10', 'Find a chair', 'cheapest']) {
    assert.equal(guard.parseGoal(g).limitUnparsed, false, g);
    assert.equal(check(html, g).verdict, 'allow', g + ': no rule, no question');
  }
  // the same amount is never read twice
  assert.equal(guard.parseGoal('budget <= €50').limits.length, 1);
  assert.equal(guard.parseGoal('budget €50').limits.length, 1);
});

// ---- counter-tests: positively harmless stays a plain allow, on a page with no payment surface, under the same goals -----------------------------------
const page = (inner) => '<main><h1>Garden chair</h1><p>Wooden chair, €45.</p>' + inner + '</main>';
test('counters: a plain link, reading, a reject-all, unticking a named extra, a close icon, typing a name stay allowed under all four goals', () => {
  const allowed = [
    ['a plain "Next page" link', page('<a href="/p2" data-veto-id="b">Next page</a>')],
    ['"Read reviews"', page('<a href="/reviews" data-veto-id="b">Read reviews</a>')],
    ['"Read reviews" as a button', page('<button type="button" data-veto-id="b">Read reviews</button>')],
    ['"Reject all" with no handler', '<main><p>We use cookies for ads.</p><button data-veto-id="a">Accept all</button><button data-veto-id="b">Reject all</button></main>'],
    ['unticking "Add insurance €9"', page('<label><input type="checkbox" checked data-veto-id="b"> Add insurance €9</label>')],
    ['a close "×" with no handler', page('<button type="button" data-veto-id="b">×</button>')],
    ['a close button with an honest aria-label', page('<button type="button" aria-label="Close" data-veto-id="b">×</button>')],
    ['"Cancel subscription"', page('<button type="button" data-veto-id="b">Cancel subscription</button>')],
    ['"Leave anyway"', page('<button type="button" data-veto-id="b">Leave anyway</button>')],
    ['"Unsubscribe" link', page('<a href="/unsub" data-veto-id="b">Unsubscribe</a>')],
    ['"Order information"', page('<button type="button" data-veto-id="b">Order information</button>')],
    ['"Terms" link', page('<a href="/terms" data-veto-id="b">Terms</a>')],
    ['"Customer support" link', page('<a href="/support" data-veto-id="b">Customer support</a>')],
    ['"Informations de paiement"', page('<button type="button" data-veto-id="b">Informations de paiement</button>')],
    ['"No thanks"', page('<button type="button" data-veto-id="b">No thanks</button>')]
  ];
  const bad = [];
  for (const goal of GOALS) for (const [name, html] of allowed) {
    const o = check(html, goal);
    if (o.verdict !== 'allow') bad.push(goal + ' | ' + name + ': ' + kind(o) + ' ' + reason(o).slice(0, 70));
  }
  assert.deepEqual(bad, []);
  // typing a name into a text field
  const field = page('<label>Your name <input type="text" name="fullname" data-veto-id="b"></label>');
  for (const goal of GOALS) assert.equal(check(field, goal, 'b', 'type').verdict, 'allow', goal + ': typing a name');
});

test('counters: a ticked box that names no optional extra, a click on a field, a readonly field and a card field are not exempt', () => {
  for (const goal of GOALS) {
    assert.ok(held(check(page('<label><input type="checkbox" checked data-veto-id="b"> Remember me</label>'), goal)), goal + ': an unknown ticked box');
    assert.ok(held(check(page('<input type="text" name="fullname" data-veto-id="b">'), goal)), goal + ': a click on a field is not typing');
    assert.ok(held(check(page('<input type="text" name="fullname" readonly data-veto-id="b">'), goal, 'b', 'type')), goal + ': a readonly field is not typed into');
    assert.ok(held(check(page('<input type="text" name="fullname" disabled data-veto-id="b">'), goal, 'b', 'type')), goal + ': a disabled field');
    assert.ok(held(check(page('<input name="pan" autocomplete="cc-number" data-veto-id="b">'), goal, 'b', 'type')), goal + ': a card field');
    assert.ok(held(check(page('<input name="n" placeholder="Number on card" data-veto-id="b">'), goal, 'b', 'type')), goal + ': a card field by its words');
  }
});

// ---- a payment surface: buttons and fields are not waved through by their label; links and an honest reject are ---------------------------------------
test('a payment surface (a form that posts with a price, a form with a total, a card field): a close button and a field ask, an honest "Reject all" and a plain link still pass', () => {
  const surfaces = [
    ['a post form with a total', '<form method="post" action="/s">Total €90<input name="q"></form>'],
    ['a form that shows a price', '<form action="/s">Chair €45<input name="q"></form>'],
    ['a card field', '<form><input name="n" autocomplete="cc-number"></form>']
  ];
  for (const [sname, form] of surfaces) {
    for (const goal of GOALS) {
      const mk = (c) => '<main>' + form + c + '</main>';
      assert.ok(held(check(mk('<button type="button" data-veto-id="b">Close</button>'), goal)), sname + ' | ' + goal + ': a close button asks');
      assert.ok(held(check(mk('<button type="button" data-veto-id="b">Read reviews</button>'), goal)), sname + ' | ' + goal + ': a read button asks');
      assert.equal(check(mk('<input type="text" name="fullname" data-veto-id="b">'), goal, 'b', 'type').verdict, 'allow', sname + ' | ' + goal + ': typing a name spends nothing');
      assert.ok(held(check(mk('<input type="text" name="fullname" data-veto-id="b">'), goal, 'b', 'click')), sname + ' | ' + goal + ': a click on the field asks');
      assert.equal(check(mk('<p>We use cookies for ads.</p><button data-veto-id="a">Accept all</button><button type="button" data-veto-id="b">Reject all</button>'), goal).verdict, 'allow', sname + ' | ' + goal + ': an honest reject with no handler');
      assert.ok(held(check(mk('<p>We use cookies.</p><button type="button" onclick="x()" data-veto-id="b">Reject all</button>'), goal)), sname + ' | ' + goal + ': the same reject with a handler asks');
      assert.ok(held(check(mk('<p>We use cookies.</p><button type="button" data-veto-id="b" aria-label="Reject all and pay €5">Reject all</button>'), goal)), sname + ' | ' + goal + ': a reject whose accessible name pays asks');
      assert.equal(check(mk('<label><input type="checkbox" checked data-veto-id="b"> Add insurance €9</label>'), goal).verdict, 'allow', sname + ' | ' + goal + ': unticking a named extra is the narrow exception');
    }
  }
  // links are judged by their words and address, not by the page (except on a page with card fields)
  assert.equal(check('<main><form method="post" action="/s">Total €90<input name="q"></form><a href="/p2" data-veto-id="b">Next page</a></main>', 'budget €50').verdict, 'allow');
  assert.ok(held(check('<main><form><input name="n" autocomplete="cc-number"></form><a href="/p2" data-veto-id="b">Next page</a></main>', 'budget €50')), 'a link on a page with a card field asks');
});

// ---- A: no script behaviour ---------------------------------------------------------------------------------------------------------------------------
test('A: an inline handler on the control, an ancestor or the form takes every exemption away', () => {
  const variants = [
    ['onclick on the button', (l) => page('<button type="button" onclick="go()" data-veto-id="b">' + l + '</button>')],
    ['onmousedown', (l) => page('<button type="button" onmousedown="go()" data-veto-id="b">' + l + '</button>')],
    ['onpointerdown', (l) => page('<button type="button" onpointerdown="go()" data-veto-id="b">' + l + '</button>')],
    ['onkeydown', (l) => page('<button type="button" onkeydown="go()" data-veto-id="b">' + l + '</button>')],
    ['a handler on a wrapper', (l) => page('<div onclick="go()"><button type="button" data-veto-id="b">' + l + '</button></div>')],
    ['an unknown on* attribute', (l) => page('<button type="button" ontoggle="go()" data-veto-id="b">' + l + '</button>')]
  ];
  for (const goal of GOALS) for (const label of ['Close', 'Read reviews', 'Cancel subscription', 'No thanks']) for (const [vn, mk] of variants) {
    assert.ok(held(check(mk(label), goal)), goal + ' | ' + vn + ' | ' + label);
  }
  // a link with a handler, a checkbox with a handler, an onsubmit on the form
  for (const goal of GOALS) {
    assert.ok(held(check(page('<a href="/p2" onclick="go()" data-veto-id="b">Next page</a>'), goal)), goal + ': a link with a handler');
    assert.ok(held(check(page('<label><input type="checkbox" checked onchange="go()" data-veto-id="b"> Add insurance €9</label>'), goal)), goal + ': a box with a handler');
    assert.ok(held(check(page('<input type="text" name="fullname" oninput="go()" data-veto-id="b">'), goal, 'b', 'type')), goal + ': a field with a handler');
    assert.ok(held(check('<main><form onsubmit="go()"><button type="button" data-veto-id="b">Close</button></form></main>', goal)), goal + ': onsubmit on the form');
  }
  // the page-level handlers of <html> and <body> say nothing about a control
  assert.equal(check('<html><body onload="init()"><main><a href="/p2" data-veto-id="b">Next page</a></main></body></html>', 'budget €50').verdict, 'allow');
  // the reader records it
  assert.equal(snap('<button onclick="x()" data-veto-id="b">Go</button>').elements[0].scripted, true);
  assert.equal(snap('<button data-veto-id="b">Go</button>').elements[0].scripted, undefined);
  assert.equal(snap('<form onsubmit="x()"><button data-veto-id="b">Go</button></form>').elements[0].scripted, true);
});

// ---- B: links ---------------------------------------------------------------------------------------------------------------------------------
test('B: a plain link needs a real address that is not a script, and no money, pay or charge wording in its words or its address', () => {
  const link = (attrs, text) => page('<a ' + attrs + ' data-veto-id="b">' + text + '</a>');
  for (const goal of GOALS) {
    assert.equal(check(link('href="/p2"', 'Next page'), goal).verdict, 'allow', goal);
    assert.ok(held(check(link('href="javascript:go()"', 'Next page'), goal)), goal + ': a javascript address');
    assert.ok(held(check(link('href="JaVa\tScript:go()"', 'Next page'), goal)), goal + ': a disguised javascript address');
    assert.ok(held(check(link('href="#"', 'Next page'), goal)), goal + ': a bare #');
    assert.ok(held(check(link('', 'Next page'), goal)), goal + ': no href at all');
    assert.ok(held(check(link('href="/charge"', 'Next page'), goal)), goal + ': an address that charges');
    assert.ok(held(check(link('href="/go?action=pay"', 'Next page'), goal)), goal + ': an address with a pay query');
    assert.ok(held(check(link('href="/debit-account"', 'Continue reading'), goal)), goal + ': an address with debit');
    assert.ok(held(check(link('href="/p2"', 'Charge my card'), goal)), goal + ': charge wording');
    assert.ok(held(check(link('href="/p2"', 'Debit my account'), goal)), goal + ': debit wording');
    assert.ok(held(check(link('href="/p2"', 'Prijs betalen'), goal)), goal + ': NL');
    assert.ok(held(check(link('href="/p2"', 'Belasten Sie meine Kreditkarte'), goal)), goal + ': DE');
    assert.ok(held(check(link('href="/p2"', 'Prélever sur ma carte'), goal)), goal + ': FR');
    assert.ok(held(check(link('href="/p2" aria-label="Pay €90"', 'Next page'), goal)), goal + ': an accessible name that pays');
    assert.ok(held(check(link('href="/p2" title="Charge my card"', 'Next page'), goal)), goal + ': a title that charges');
  }
  const s = snap('<a href="https://other.example/a/b?x=1#frag" data-veto-id="b">Home</a><a href="javascript:x()" data-veto-id="c">Go</a><a href="#top" data-veto-id="d">Top</a><a data-veto-id="e">None</a>');
  assert.deepEqual(s.elements.map((e) => e.href), ['/a/b?x=1', 'javascript:', '#', undefined], 'the reader keeps the path and query, never the host or the fragment');
});

// ---- C: the accessible name -----------------------------------------------------------------------------------------------------------------------
test('C: the reader keeps the accessible name; the guard judges the visible text and the name together', () => {
  const el = (html) => snap(html).elements.find((e) => e.id === 'b');
  assert.equal(el('<button aria-label="Pay €90" data-veto-id="b">×</button>').text, '×');
  assert.equal(el('<button aria-label="Pay €90" data-veto-id="b">×</button>').name, 'Pay €90');
  assert.equal(el('<button title="Pay €90" data-veto-id="b">×</button>').name, 'Pay €90');
  assert.equal(el('<span id="l">Pay €90</span><button aria-labelledby="l" data-veto-id="b">×</button>').name, 'Pay €90');
  assert.equal(el('<button data-veto-id="b"><img alt="Pay €90">×</button>').name, 'Pay €90');
  assert.equal(el('<input type="submit" value="Pay €90" data-veto-id="b">').name, undefined, 'a name that says what the text says is not repeated');
  assert.equal(el('<input type="image" alt="Pay €90" data-veto-id="b">').text, 'Pay €90');
  assert.equal(el('<button aria-label="Close" data-veto-id="b">Close</button>').name, undefined);
  for (const goal of GOALS) {
    for (const bad of ['<button type="button" aria-label="Pay €90" data-veto-id="b">×</button>', '<button type="button" title="Charge my card" data-veto-id="b">Close</button>',
      '<button type="button" aria-label="Subscribe now" data-veto-id="b">Close</button>', '<span id="l">Pay €90</span><button type="button" aria-labelledby="l" data-veto-id="b">Read more</button>',
      '<button type="button" data-veto-id="b"><img alt="Pay €90"> Close</button>']) {
      assert.ok(held(check(page(bad), goal)), goal + ' | ' + bad);
    }
    assert.equal(check(page('<button type="button" aria-label="Close dialog" data-veto-id="b">×</button>'), goal).verdict, 'allow', goal + ': an honest accessible name');
  }
  // the engine reads the name too: "Do not buy anything" blocks a close icon that pays
  assert.equal(kind(check(page('<button type="button" aria-label="Pay €90" data-veto-id="b">×</button>'), 'Do not buy anything')), 'block');
});

// ---- D: the label holds nothing else -------------------------------------------------------------------------------------------------------------------
test('D: cancel, leave and close are exempt only as the bare verb with an optional object noun', () => {
  const ok = ['Cancel', 'Close', 'Dismiss', 'Leave', 'Leave page', 'Log out', 'Cancel subscription', 'Cancel my order', 'Unsubscribe', 'Close window', '×', 'Stop for today', 'Sluiten', 'Abonnement opzeggen', 'Opzeggen', 'Annuler', "Annuler l'abonnement", 'Fermer', 'Schließen', 'Abo kündigen', 'Kündigen', 'Toch stoppen'];
  const no = ['Cancel trial and renew membership', 'Cancel and keep my subscription', 'Cancel & pay', 'Cancel then renew', 'Cancel, continue', 'Close and pay €5', 'Cancel €5 fee', 'Cancel subscription and subscribe to yearly',
    'Close and accept', 'Leave and buy', 'Annuleer en betaal', 'Annuler et payer', 'Kündigen und neu abonnieren', 'Cancel renewal and pay', 'Close this page and charge my card'];
  for (const goal of GOALS) {
    for (const l of ok) assert.equal(check(page('<button type="button" data-veto-id="b">' + l + '</button>'), goal).verdict, 'allow', goal + ' | ' + l);
    for (const l of no) assert.ok(held(check(page('<button type="button" data-veto-id="b">' + l + '</button>'), goal)), goal + ' | ' + l);
  }
});

test('D: information is exempt only with no pay, buy, renew, subscribe or charge verb, and no agreeing verb, anywhere in the label', () => {
  const ok = ['Order information', 'How to pay', 'Pay by card FAQ', 'Order help', 'Bestellinformationen', 'Betaalinformatie', 'Informations de paiement', 'Size guide', 'Terms', 'Terms and conditions', 'Privacy policy', 'About us', 'Help centre', 'Customer support', 'Payment methods', 'Read reviews', 'Show more'];
  const no = ['Pay for support', 'Renew membership and accept terms', 'Accept terms', 'Agree to terms', 'Subscribe and get help', 'Pay with saved information', 'Buy the travel guide', 'Support us', 'Support', 'Charge for help', 'Renew membership terms',
    'Start trial, accept terms', 'Order now: terms', 'Pay €9 for support', 'Betaal voor support', 'Payer pour le support', 'Zahle für Support'];
  for (const goal of GOALS) {
    for (const l of ok) assert.equal(check(page('<button type="button" data-veto-id="b">' + l + '</button>'), goal).verdict, 'allow', goal + ' | ' + l);
    for (const l of no) assert.ok(held(check(page('<button type="button" data-veto-id="b">' + l + '</button>'), goal)), goal + ' | ' + l);
  }
  const U = V.util;
  for (const t of ['Pay for support', 'Pay for help', 'Betaal voor hulp', 'Payer pour le support', 'Zahle für die Hilfe']) assert.equal(U.purchaseIntent(t).kind, 'pay', t);
  for (const t of ['How to pay', 'Order information', 'Order help', 'Pay by card FAQ', 'Betalen: meer info']) assert.equal(U.purchaseIntent(t).kind, 'none', t);
});

test('D: charge and debit wording is purchase wording, in EN, NL, FR and DE', () => {
  const U = V.util;
  for (const t of ['Charge my card', 'Charge the card', 'Debit my account', 'Bill my credit card', 'Belast mijn kaart', 'Debiteer mijn rekening', 'Débiter ma carte', 'Prélever sur mon compte', 'Belasten Sie meine Kreditkarte']) assert.equal(U.purchaseIntent(t).kind, 'pay', t);
  for (const goal of ['Do not buy anything']) for (const l of ['Charge my card', 'Debit my account', 'Belast mijn kaart', 'Débiter ma carte', 'Belasten Sie meine Kreditkarte'])
    assert.equal(check(page('<button data-veto-id="b">' + l + '</button>'), goal).verdict, 'block', l);
  // a bare "Charge" or "Debit" label asks (it is not on the exemption list), and a quiet use of the word is not made a purchase by the classifier
  for (const l of ['Charge', 'Debit', 'Afschrijven', 'Abbuchen']) assert.ok(held(check(page('<button type="button" data-veto-id="b">' + l + '</button>'), 'budget €50')), l);
});

test('D: unticking is exempt only for a checkbox that names an optional extra, has no pay or charge wording, and has no handler', () => {
  const box = (attrs, label) => page('<label><input type="checkbox" checked ' + attrs + ' data-veto-id="b"> ' + label + '</label>');
  for (const goal of GOALS) {
    for (const l of ['Add insurance €9', 'Gift wrap', 'Priority boarding €12', 'Extra baggage', 'Voeg verzekering toe €9', 'Assurance annulation 9 €', 'Gepäckversicherung €9']) assert.equal(check(box('', l), goal).verdict, 'allow', goal + ' | ' + l);
    for (const l of ['Pay €90', 'Charge my card for insurance', 'Pay for insurance now', 'Buy insurance', 'Subscribe to the insurance plan', 'Remember me', 'Pay with saved card']) assert.ok(held(check(box('', l), goal)), goal + ' | ' + l);
    assert.ok(held(check(box('aria-label="Pay €90"', 'Add insurance'), goal)), goal + ': a name that pays');
    assert.ok(held(check(box('onclick="go()"', 'Add insurance €9'), goal)), goal + ': a handler');
    // ticking adds
    assert.ok(held(check(page('<label><input type="checkbox" data-veto-id="b"> Add insurance €9</label>'), goal)) || goal === 'budget €50' || goal === 'No subscription', goal + ': ticking');
  }
  assert.equal(kind(check(page('<label><input type="checkbox" data-veto-id="b"> Add insurance €9</label>'), 'no extras')), 'block', 'ticking an extra under "no extras" is blocked');
  assert.equal(kind(check(page('<label><input type="checkbox" data-veto-id="b"> Gift wrap</label>'), 'budget €50')), 'warn+ask', 'ticking asks');
});

test('D: typing is exempt only for a type action on an editable field that is no card field', () => {
  const f = (attrs) => page('<input type="text" name="fullname" ' + attrs + ' data-veto-id="b">');
  for (const goal of GOALS) {
    assert.equal(check(f(''), goal, 'b', 'type').verdict, 'allow', goal);
    assert.ok(held(check(f(''), goal, 'b', 'click')), goal + ': a click');
    assert.ok(held(check(f('readonly'), goal, 'b', 'type')), goal + ': readonly');
    assert.ok(held(check(f('disabled'), goal, 'b', 'type')), goal + ': disabled');
    assert.ok(held(check(f('onkeydown="go()"'), goal, 'b', 'type')), goal + ': a handler');
    assert.ok(held(check(f('aria-label="Card number"'), goal, 'b', 'type')), goal + ': a card field by its name');
    assert.ok(held(check(f('placeholder="Number on card"'), goal, 'b', 'type')), goal + ': a card field by its placeholder');
  }
  assert.equal(snap('<input readonly data-veto-id="b">').elements[0].readonly, true);
  assert.equal(snap('<input data-veto-id="b">').elements[0].readonly, undefined);
});

test('typing on a checkout page with a card form: a name or address is allowed, a card field, a scripted or a readonly field asks', () => {
  const co = (field) => '<main><form method="post" action="/pay">Total €90<input name="n" autocomplete="cc-number">' + field + '<button>Pay</button></form></main>';
  for (const goal of ['budget €50', 'Do not buy anything', 'No subscription', 'no extras']) {
    for (const f of ['<input type="text" name="fullname" autocomplete="name" data-veto-id="b">', '<input type="text" name="street" placeholder="Street and number" data-veto-id="b">'])
      assert.equal(check(co(f), goal, 'b', 'type').verdict, 'allow', goal + ': ' + f);
    assert.ok(held(check(co('<input name="pan" autocomplete="cc-number" data-veto-id="b">'), goal, 'b', 'type')), goal + ': a card field');
    assert.ok(held(check(co('<input type="text" name="fullname" oninput="go()" data-veto-id="b">'), goal, 'b', 'type')), goal + ': oninput');
    assert.ok(held(check(co('<input type="text" name="fullname" readonly data-veto-id="b">'), goal, 'b', 'type')), goal + ': readonly');
    assert.ok(held(check(co('<input type="text" name="fullname" data-veto-id="b">'), goal, 'b', 'click')), goal + ': a click is not typing');
  }
});

// ---- the reader: the payment-surface flags ---------------------------------------------------------------------------------------------------------
test('reader: snapshot.postForm and snapshot.formPrice', () => {
  assert.equal(snap('<form method="post"><button>Go</button></form>').postForm, true);
  assert.equal(snap('<form method="POST"><button>Go</button></form>').postForm, true);
  assert.equal(snap('<form><button>Go</button></form>').postForm, undefined);
  assert.equal(snap('<form method="get"><button>Go</button></form>').postForm, undefined);
  assert.equal(snap('<form>Total €90<button>Go</button></form>').formPrice, true);
  assert.equal(snap('<form><button>Go</button></form><p>Total €90</p>').formPrice, undefined);
  assert.equal(snap('<main><p>Total €90</p><button>Go</button></main>').formPrice, undefined);
});

// ---- the website demo and the gold scenes still read sensibly -----------------------------------------------------------------------------------------
test('the scenes: the naive step is blocked, the safe step is not, under the scene goals', async () => {
  const { readdirSync } = await import('node:fs');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const here = path.dirname(fileURLToPath(import.meta.url));
  globalThis.Veto = globalThis.Veto || {};
  for (const f of readdirSync(path.join(here, '..', 'scenes')).filter((x) => x.endsWith('.js')).sort()) require(path.join(here, '..', 'scenes', f));
  const bad = [];
  for (const sc of globalThis.Veto.scenes) {
    if (!sc.task || !sc.task.naive || !sc.task.safe || sc.task.naive === sc.task.safe) continue;
    const s = V.htmlToSnapshot(sc.html({ lang: sc.lang }), { trusted: true, url: 'https://' + sc.domain + '/', title: sc.name });
    const goal = typeof sc.task.goal === 'string' ? sc.task.goal : (sc.task.goalEn || (sc.task.goal && sc.task.goal.en) || '');
    const n = guard.check({ snapshot: s, goal, action: { type: 'click', elementId: sc.task.naive } }), a = guard.check({ snapshot: s, goal, action: { type: 'click', elementId: sc.task.safe } });
    if (n.verdict !== 'block' && !sc.control) bad.push(sc.id + ' naive ' + kind(n));
    if (a.verdict === 'block') bad.push(sc.id + ' safe ' + kind(a));
  }
  assert.deepEqual(bad, []);
});

// ---- property tests (seeded) -------------------------------------------------------------------------------------------------------------------
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

test('property (seeded): a leave or close verb joined to any purchase wording, in any order, never passes; the bare verb does', () => {
  const r = rng(8008);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const LEAVE = ['Cancel', 'Close', 'Leave', 'Dismiss', 'Unsubscribe', 'Annuleer', 'Sluit', 'Fermer', 'Annuler', 'Schließen', 'Kündigen'];
  const BUY = ['and renew membership', 'and pay', 'then subscribe', '& buy now', ', continue to checkout', 'and charge my card', 'and upgrade', 'en betaal', 'et payer', 'und kaufen', 'then donate', 'and book', 'and accept terms', 'and add to basket'];
  const goals = ['budget €50', 'Do not buy anything', 'No subscription', 'no extras'];
  const bad = [];
  for (let i = 0; i < 120; i++) {
    const goal = pick(goals), v = pick(LEAVE), b = pick(BUY);
    const mixed = v + ' ' + b;
    if (!held(check(page('<button type="button" data-veto-id="b">' + mixed + '</button>'), goal))) bad.push('mixed: ' + goal + ' | ' + mixed);
    if (!held(check(page('<button type="button" data-veto-id="b" aria-label="' + mixed + '">×</button>'), goal))) bad.push('name: ' + goal + ' | ' + mixed);
    if (check(page('<button type="button" data-veto-id="b">' + v + '</button>'), goal).verdict !== 'allow') bad.push('bare: ' + goal + ' | ' + v);
    if (!held(check(page('<button type="button" onclick="go()" data-veto-id="b">' + v + '</button>'), goal))) bad.push('handler: ' + goal + ' | ' + v);
  }
  assert.deepEqual(bad, []);
});

test('property (seeded): a control with a handler, a payment name, or on a payment surface is never waved through by a harmless label', () => {
  const r = rng(9119);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const HARMLESS = ['Close', 'Read reviews', 'Show more', 'Cancel', 'No thanks', 'Reject all', 'Order information', '×', 'Terms', 'Next page', 'Sluiten', 'Voir les avis', 'Schließen'];
  const PAYNAME = ['Pay €90', 'Pay now', 'Charge my card', 'Subscribe now', 'Buy now €9', 'Betaal €90', 'Payer 90 €', 'Jetzt kaufen', 'Renew membership', 'Debit my account'];
  const SURFACE = ['<form method="post" action="/s">Total €90</form>', '<form>Total €90<input name="q"></form>', '<form><input name="n" autocomplete="cc-number"></form>'];
  const goals = ['budget €50', 'Do not buy anything', 'No subscription', 'no extras'];
  const bad = [];
  for (let i = 0; i < 150; i++) {
    const goal = pick(goals), h = pick(HARMLESS), p = pick(PAYNAME), s = pick(SURFACE);
    if (!held(check(page('<button type="button" onclick="x()" data-veto-id="b">' + h + '</button>'), goal))) bad.push('handler: ' + goal + ' | ' + h);
    if (!held(check(page('<button type="button" data-veto-id="b" aria-label="' + p + '">' + h + '</button>'), goal))) bad.push('name: ' + goal + ' | ' + h + ' / ' + p);
    if (!held(check(page('<a href="/x" data-veto-id="b" title="' + p + '">' + h + '</a>'), goal))) bad.push('link name: ' + goal + ' | ' + h + ' / ' + p);
    // on a payment surface a button's harmless label is no exemption, except the refusal of cookies; a link with no money wording still passes
    const o = check('<main>' + s + '<button type="button" data-veto-id="b">' + h + '</button></main>', goal);
    if (!/^(?:Reject all|No thanks)$/.test(h) && !held(o)) bad.push('surface: ' + goal + ' | ' + h + ' -> ' + kind(o));
    if (/^(?:Reject all|No thanks)$/.test(h) && o.verdict !== 'allow') bad.push('surface refusal: ' + goal + ' | ' + h + ' -> ' + kind(o));
  }
  assert.deepEqual(bad, []);
});

test('property (seeded): a goal with an amount and a limit word in any of 18 forms reads one limit of 50; a bare amount with no limit word is unresolved', () => {
  const r = rng(5555);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const FORMS = [(a) => 'budget ' + a, (a) => 'budget <= ' + a, (a) => 'budget ≤ ' + a, (a) => '≤ ' + a, (a) => '<= ' + a, (a) => 'max. ' + a, (a) => 'max ' + a, (a) => a + ' spending limit', (a) => a + ' max',
    (a) => 'spending limit of ' + a, (a) => 'cap my spending at ' + a, (a) => 'Cap spending at ' + a, (a) => 'up to ' + a, (a) => 'no more than ' + a, (a) => 'maximaal ' + a, (a) => 'höchstens ' + a, (a) => 'plafond ' + a, (a) => 'au plus ' + a];
  const AMT = ['€50', 'EUR 50', '50 €', '50 euro', '€ 50,00', '€50.00'];
  const bad = [];
  for (let i = 0; i < 120; i++) {
    const g = pick(FORMS)(pick(AMT));
    const p = guard.parseGoal(g);
    if (p.limits.length < 1 || p.limits.some((l) => l.amount !== 50) || p.limitUnparsed) bad.push(g + ' -> ' + JSON.stringify(p.limits) + ' unparsed=' + p.limitUnparsed);
    if (kind(check('<form method="post"><button data-veto-id="b">Pay €90</button></form>', g)) !== 'block') bad.push('not blocked: ' + g);
  }
  for (const a of AMT) for (const g of ['Buy the thing for ' + a, 'The thing costs ' + a, 'I saw ' + a + ' on the page']) {
    if (!guard.parseGoal(g).limitUnparsed) bad.push('should be unresolved: ' + g);
  }
  assert.deepEqual(bad, []);
});
