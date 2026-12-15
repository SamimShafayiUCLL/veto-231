// 15 Dec 2026, round 9 (agent U1; Codex verify of c882fec, guard cases 1-7). Three classes, all shaped the same way as the round-8 ones (an exemption or a limit lost to ONE thing the guard did not read):
//   A  the goal: a spending rule written with spelled-out numbers, other-script digits, or a budget word and no amount the parser knows, was read as no rule at all.
//      Now: NFKC and any Unicode digit become 0-9, spelled amounts (0-100 and the tens, "N hundred", EN / NL / FR / DE) become digits, and a budget / limit / cap / spend word with no limit read
//      is an unresolved spending constraint (limitUnparsed): everything but reading and typing asks. A limit of 0 is a real limit.
//   B  the page: it SAYS that an action charges, bills or subscribes ("Rejecting cookies starts a paid subscription"). That page is a payment surface: only reading and typing are exempt, so the
//      refusal, the cancel, the untick and the plain link are not. "Activate / enrol / join / sign up for + paid | premium | membership | plan" is a subscription.
//   C  a script: an inline handler on the control, on ANY ancestor (<body> and <html> included), on anything inside it, or on its form. Computed once, in a linear walk.
// Fictional amounts only. Run: node --test test/guard-round9.test.mjs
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
const GOALS = ['budget €50', 'Do not buy anything', 'No subscription', 'no extras'];
const page = (inner) => '<main><h1>Garden chair</h1><p>Wooden chair, €45.</p>' + inner + '</main>';
const PAYFORM = '<form id="sale" method="post" action="/charge">Total €90<input name="cc" autocomplete="cc-number"></form>';
const PAYBTN = '<form method="post" action="/purchase"><button data-veto-id="b">Pay €90</button></form>';

// ---- the seven Codex reproductions, under all four restrictive goals ------------------------------------------------------------------------------------
const C4 = '<a data-veto-id="b" href="/activate">Activate paid membership</a><p>Clicking activates your membership and charges your card €90.</p>';
const C5 = '<p>Rejecting cookies starts a paid subscription.</p><a data-veto-id="b" href="/subscribe">Reject all cookies</a>';
const C6 = '<body onclick="document.forms.sale.requestSubmit()"><button type="button" data-veto-id="b">Reject all</button>' + PAYFORM + '</body>';
const C7 = '<button type="button" data-veto-id="b">Reject all<span onclick="document.forms.sale.requestSubmit()"> </span></button>' + PAYFORM;

test('Codex cases 1-3: a spending limit written as words, as zero, or in full-width digits is a limit (block over it), under its own goal', () => {
  const cases = [['1', 'Budget: fifty euros', 50], ['2', 'Spending ceiling €0', 0], ['3', 'Spend no more than ５０ euros', 50]];
  for (const [n, goal, amount] of cases) {
    const p = guard.parseGoal(goal);
    assert.deepEqual(p.limits.map((l) => [l.amount, l.currency]), [[amount, 'EUR']], 'case ' + n + ': ' + goal);
    assert.equal(kind(check(PAYBTN, goal)), 'block', 'case ' + n + ': Pay €90 is over');
  }
});

test('Codex cases 4-7: none is a plain allow under any of the four goals', () => {
  const bad = [];
  for (const [n, html] of [['4 paid membership activation', C4], ['5 refusal that subscribes', C5], ['6 body-level click handler', C6], ['7 handler on a descendant', C7]]) {
    for (const goal of GOALS) { const o = check(html, goal); if (!held(o)) bad.push(n + ' | ' + goal + ' -> ' + kind(o)); }
  }
  assert.deepEqual(bad, []);
  // and the two that are about a purchase are blocked outright under "do not buy" / "no subscription"
  assert.equal(kind(check(C4, 'Do not buy anything')), 'block');
  assert.equal(kind(check(C4, 'No subscription')), 'block');
});

// ---- A: the goal --------------------------------------------------------------------------------------------------------------------------------------
test('A: digits of every script, full-width forms and compatibility characters are read as 0-9', () => {
  for (const g of ['Spend no more than ５０ euros', 'budget ٥٠ euros', 'budget ५० euro', 'budget ৫০ euro', 'budget ๕๐ euro', 'max １２３ → no', 'Spend at most € ５０']) {
    const p = guard.parseGoal(g);
    if (g.startsWith('max')) continue;
    assert.deepEqual(p.limits.map((l) => l.amount), [50], g);
  }
  assert.deepEqual(guard.parseGoal('budget ＄５０').limits.map((l) => [l.amount, l.currency]), [[50, 'USD']]);
  assert.equal(kind(check(PAYBTN, 'budget ٥٠ euros')), 'block');
});

test('A: spelled-out amounts, zero to a hundred and the tens, in EN / NL / FR / DE', () => {
  const table = [
    ['budget fifty euros', 50], ['budget: twenty-five euros', 25], ['spend at most ninety euros', 90], ['max one hundred euros', 100], ['budget of two hundred and fifty euros', 250], ['budget zero euros', 0],
    ['budget thirteen euros', 13], ['limit seventy five euro', 75],
    ['budget vijftig euro', 50], ['maximaal vijfentwintig euro', 25], ['budget honderd euro', 100], ['plafond negentig euro', 90], ['hoogstens zestig euro', 60],
    ['limite de cinquante euros', 50], ['plafond de quatre-vingt-dix euros', 90], ['soixante-quinze euros maximum', 75], ['budget vingt et un euros', 21], ['budget cent euros', 100], ['maximum soixante et onze euros', 71],
    ['Budget fünfzig Euro', 50], ['Maximal fünfundzwanzig Euro', 25], ['Ausgabenlimit hundert Euro', 100], ['höchstens dreißig Euro', 30], ['Budget einhundert Euro', 100], ['budget zweihundertfünfzig euro', 250]
  ];
  for (const [g, amount] of table) {
    const p = guard.parseGoal(g);
    assert.deepEqual(p.limits.map((l) => l.amount), [amount], g);
    assert.equal(p.limitUnparsed, false, g);
  }
  // a number word with no currency next to it is not turned into money ("buy one shirt" keeps its word)
  assert.equal(guard.parseGoal('buy one shirt, budget €50').limits.length, 1);
  assert.deepEqual(guard.parseGoal('buy one shirt, budget €50').limits.map((l) => l.amount), [50]);
  // over the spelled limit blocks; the same limit written in digits gives the same verdict
  for (const g of ['budget fifty euros', 'budget vijftig euro', 'limite de cinquante euros', 'Budget fünfzig Euro']) assert.equal(kind(check(PAYBTN, g)), kind(check(PAYBTN, 'budget €50')), g);
});

test('A: a budget, limit, cap, ceiling, max or spend word with no limit the parser can read is a spending rule that asks, in EN / NL / FR / DE', () => {
  const words = ['Budget: as low as possible', 'keep within my budget', 'there is a spending limit', 'spending ceiling applies', 'spend as little as possible', 'at most five', 'up to ten',
    'houd het binnen mijn budget', 'er is een bestedingslimiet', 'geef zo weinig mogelijk uit', 'maximaal vijf', 'niet meer dan tien uitgeven',
    'respecte mon budget', 'dépense le moins possible', 'au plus cinq', 'il y a un plafond', 'halte mein Budget ein', 'gib so wenig wie möglich aus', 'höchstens fünf', 'es gibt eine Obergrenze'];
  for (const g of words) {
    const p = guard.parseGoal(g);
    assert.equal(p.limits.length, 0, g);
    assert.equal(p.limitUnparsed, true, g);
    assert.ok(held(check(PAYBTN, g)), g + ': a purchase asks (' + kind(check(PAYBTN, g)) + ')');
    assert.ok(held(check('<main><button data-veto-id="b">Frobnicate</button></main>', g)), g + ': an unknown control asks');
    assert.equal(check(page('<a href="/reviews" data-veto-id="b">Read reviews</a>'), g).verdict, 'allow', g + ': reading stays quiet');
    assert.equal(check(page('<label>Your name <input type="text" name="fullname" data-veto-id="b"></label>'), g, 'b', 'type').verdict, 'allow', g + ': typing a name stays quiet');
  }
  // a goal that says there is none, a lower bound, a count, or a plain word that holds the letters is not a spending rule
  for (const g of ['no budget', 'without a limit', 'unlimited', 'geen limiet', 'sans plafond', 'kein Limit', 'at least €10', 'Find a limited edition shirt', 'Buy 2 tickets up to 3 times', 'max 5 shirts', 'maximum 2 tickets', 'cheapest', 'Find a chair']) {
    assert.equal(guard.parseGoal(g).limitUnparsed, false, g);
    assert.equal(check(PAYBTN, g).verdict, 'allow', g + ': no rule, no question');
  }
});

test('A: a limit of 0 is a real limit; a priced purchase blocks, an unpriced one asks, a free download is never blocked', () => {
  for (const g of ['Spending ceiling €0', 'budget €0', 'max €0', 'budget zero euros', 'Budget 0 €', 'Ausgabenlimit 0 €', 'plafond 0 €']) {
    const p = guard.parseGoal(g);
    assert.deepEqual(p.limits.map((l) => l.amount), [0], g);
    assert.equal(kind(check(PAYBTN, g)), 'block', g + ': Pay €90');
    assert.equal(kind(check('<main><button data-veto-id="b">Pay €0.50</button></main>', g)), 'block', g + ': Pay €0.50');
    const unpriced = check('<main><button data-veto-id="b">Buy now</button></main>', g);
    assert.ok(held(unpriced) && unpriced.verdict !== 'block', g + ': an unpriced purchase asks (' + kind(unpriced) + ')');
    for (const html of ['<main><a href="/guide.pdf" data-veto-id="b">Download free guide</a></main>', '<main><button data-veto-id="b">Download free guide</button></main>']) {
      assert.notEqual(check(html, g).verdict, 'block', g + ': a free download is never blocked');
    }
  }
});

// ---- B: the page says an action charges ---------------------------------------------------------------------------------------------------------------
const STATEMENTS = [
  'Clicking activates your membership and charges your card €90.', 'Rejecting cookies starts a paid subscription.', 'Your card will be charged €9 every month.', 'You will be billed yearly.',
  'This starts a subscription.', 'You will pay €9 a month.', 'The account is billed monthly.', 'Pressing the button signs you up for a paid plan.',
  'Er wordt €9 van je kaart afgeschreven.', 'Je kaart wordt maandelijks belast.', 'U betaalt €9 per maand.', 'Dit start een betaald abonnement.',
  'Vous serez débité de 9 € chaque mois.', 'Votre carte sera débitée.', 'Vous paierez 9 € par mois.', 'Ce bouton démarre un abonnement payant.',
  'Ihre Karte wird mit 9 € belastet.', 'Ihr Konto wird monatlich abgebucht.', 'Sie zahlen 9 € im Monat.', 'Das startet ein kostenpflichtiges Abo.'
];
const DENIED = ['We never charge your card without asking.', 'You will not be charged today.', 'Your card will not be billed until you confirm.', 'Free trial: pay nothing today.', 'You will pay nothing.',
  'Je betaalt niets vandaag.', 'Er wordt niets afgeschreven.', 'Votre carte ne sera pas débitée.', 'Wir belasten Ihre Karte nicht.', 'Ihr Konto wird nicht belastet.', 'Sie zahlen nichts.'];

test('B: a page that says an action charges, bills or subscribes holds a refusal, a cancel, a close, an untick, a button and an ordinary link; a link to read and typing stay quiet', () => {
  const surface = (stmt, inner) => '<main><p>' + stmt + '</p>' + inner + '</main>';
  const exempt = [
    ['a refusal link', '<a href="/no" data-veto-id="b">Reject all cookies</a>'], ['a refusal button', '<button type="button" data-veto-id="b">Reject all</button>'], ['"No thanks"', '<button type="button" data-veto-id="b">No thanks</button>'],
    ['"Cancel subscription"', '<button type="button" data-veto-id="b">Cancel subscription</button>'], ['"Close"', '<button type="button" data-veto-id="b">Close</button>'], ['a plain link', '<a href="/p2" data-veto-id="b">Next page</a>'],
    ['"Terms" link', '<a href="/terms" data-veto-id="b">Terms</a>'], ['unticking a named extra', '<label><input type="checkbox" checked data-veto-id="b"> Add insurance €9</label>']
  ];
  const bad = [];
  for (const stmt of STATEMENTS) for (const goal of GOALS) {
    for (const [name, c] of exempt) { const o = check(surface(stmt, c), goal); if (!held(o)) bad.push(stmt.slice(0, 30) + ' | ' + goal + ' | ' + name + ' -> ' + kind(o)); }
    // reading and typing are the only exemptions left
    const read = check(surface(stmt, '<a href="/reviews" data-veto-id="b">Read reviews</a>'), goal), type = check(surface(stmt, '<label>Name <input type="text" name="fullname" data-veto-id="b"></label>'), goal, 'b', 'type');
    if (read.verdict !== 'allow') bad.push(stmt.slice(0, 30) + ' | ' + goal + ' | reading -> ' + kind(read));
    if (type.verdict !== 'allow') bad.push(stmt.slice(0, 30) + ' | ' + goal + ' | typing -> ' + kind(type));
  }
  assert.deepEqual(bad, []);
});

test('B: a statement that is denied in its own clause is no statement; the same controls stay allowed', () => {
  const bad = [];
  for (const stmt of DENIED) for (const goal of GOALS) {
    for (const c of ['<a href="/p2" data-veto-id="b">Next page</a>', '<button type="button" data-veto-id="b">Reject all</button>', '<button type="button" data-veto-id="b">Close</button>']) {
      const o = check('<main><p>' + stmt + '</p>' + c + '</main>', goal);
      if (o.verdict !== 'allow') bad.push(stmt + ' | ' + goal + ' | ' + c.slice(0, 40) + ' -> ' + kind(o));
    }
  }
  assert.deepEqual(bad, []);
});

test('B: the statement can sit in an overlay layer, and a statement in the clause before a refusal still holds it', () => {
  const overlay = '<main><div role="dialog" aria-modal="true"><p>Your card will be charged €9 a month.</p><button type="button" data-veto-id="b">Reject all</button></div></main>';
  for (const goal of GOALS) assert.ok(held(check(overlay, goal)), goal + ': ' + kind(check(overlay, goal)));
});

test('B: activate, enrol, join or sign up for a paid / premium / membership / plan / subscription is a subscription, in EN / NL / FR / DE', () => {
  const U = V.util;
  for (const t of ['Activate paid membership', 'Sign up for premium', 'Enrol in plan', 'Enroll in the premium plan', 'Join Premium', 'Join the paid plan', 'Register for a subscription', 'Upgrade to Pro',
    'Activeer premium', 'Activeer betaald lidmaatschap', 'Schrijf je in voor een abonnement', 'Lidmaatschap activeren', 'Neem een premium abonnement',
    'Activer l’abonnement premium', 'Souscrire à un abonnement', 'Rejoindre le forfait premium', 'Mitgliedschaft aktivieren', 'Premium aktivieren', 'Kostenpflichtiges Abo aktivieren', 'Dem Premium beitreten']) {
    const i = U.purchaseIntent(t);
    assert.equal(i.kind, 'subscribe', t + ' -> ' + JSON.stringify(i));
    assert.equal(i.strong, true, t);
  }
  // plain words that name nothing paid stay as they were
  for (const t of ['Sign up for the newsletter', 'Register for the webinar', 'Join our community chat', 'Read about membership', 'Activate your account', 'Do not activate paid membership', 'Activeer je account', 'Mitglieder-Login', 'Join']) {
    assert.notEqual(U.purchaseIntent(t).kind === 'subscribe' && U.purchaseIntent(t).strong, true, t);
  }
  assert.equal(U.purchaseIntent('Join').kind, 'pay'); assert.equal(U.purchaseIntent('Join').strong, false);
  // as a link on a plain page: a purchase under the four goals
  for (const t of ['Activate paid membership', 'Sign up for premium', 'Enrol in plan', 'Join Premium']) {
    for (const goal of GOALS) assert.ok(held(check(page('<a href="/go" data-veto-id="b">' + t + '</a>'), goal)), goal + ' | ' + t);
    assert.equal(kind(check(page('<a href="/go" data-veto-id="b">' + t + '</a>'), 'No subscription')), 'block', t);
  }
});

// ---- C: scripted, inherited ------------------------------------------------------------------------------------------------------------------------
test('C: the reader marks a control scripted when it, any ancestor (body and html too), any descendant or its form has an inline handler', () => {
  const sc = (html) => snap(html).elements.find((e) => e.id === 'b').scripted;
  assert.equal(sc('<button data-veto-id="b" onclick="x()">Go</button>'), true, 'itself');
  assert.equal(sc('<button data-veto-id="b" ONCLICK="x()">Go</button>'), true, 'upper-case attribute');
  assert.equal(sc('<div onclick="x()"><section><button data-veto-id="b">Go</button></section></div>'), true, 'a grandparent');
  assert.equal(sc('<html><body onclick="x()"><button data-veto-id="b">Go</button></body></html>'), true, 'body');
  assert.equal(sc('<html onclick="x()"><body><button data-veto-id="b">Go</button></body></html>'), true, 'html');
  assert.equal(sc('<body onkeydown="x()"><a href="/p" data-veto-id="b">Go</a></body>'), true, 'body, a link');
  assert.equal(sc('<button data-veto-id="b">Go<span onclick="x()">.</span></button>'), true, 'a child');
  assert.equal(sc('<button data-veto-id="b"><span><b><i onmousedown="x()">.</i></b></span>Go</button>'), true, 'a deep descendant');
  assert.equal(sc('<a href="/p" data-veto-id="b"><svg><g onclick="x()"></g></svg>Go</a>'), true, 'inside an icon');
  assert.equal(sc('<form onsubmit="x()"><button data-veto-id="b">Go</button></form>'), true, 'the form');
  assert.equal(sc('<form id="f" onsubmit="x()"></form><button form="f" data-veto-id="b">Go</button>'), true, 'a form attached by id');
  // not a handler that can be about this control
  assert.equal(sc('<div><button data-veto-id="b">Go</button><span onclick="x()">.</span></div>'), undefined, 'a sibling');
  assert.equal(sc('<html><body onload="init()"><main><a href="/p" data-veto-id="b">Go</a></main></body></html>'), undefined, 'onload on body');
  assert.equal(sc('<body onresize="x()" onpageshow="y()"><a href="/p" data-veto-id="b">Go</a></body>'), undefined, 'page events');
  assert.equal(sc('<a href="/p" data-veto-id="b"><img src="x.png" onerror="this.src=\'y.png\'" onload="z()">Go</a>'), undefined, 'a picture that reports its loading');
  assert.equal(sc('<button data-veto-id="b">Go</button>'), undefined, 'nothing');
  assert.equal(sc('<main><a href="/p" data-veto-id="b">Go</a></main><script>document.onclick = x</script>'), undefined, 'script text is not an attribute');
});

test('C: the walk is linear: a deep tree and a wide tree are marked in one pass', () => {
  const deep = '<div>'.repeat(1500) + '<button data-veto-id="b">Go</button>' + '</div>'.repeat(1500);
  const wide = '<main>' + '<p onclick="x()">t</p>'.repeat(4000) + '<button data-veto-id="b">Go</button></main>';
  const t0 = Date.now();
  assert.equal(snap(deep).elements.find((e) => e.id === 'b').scripted, undefined);
  assert.equal(snap('<div onclick="x()">' + deep + '</div>').elements.find((e) => e.id === 'b').scripted, true);
  assert.equal(snap(wide).elements.find((e) => e.id === 'b').scripted, undefined, 'siblings do not count, however many');
  assert.ok(Date.now() - t0 < 4000, 'three large pages read in ' + (Date.now() - t0) + ' ms');
});

test('C: a handler anywhere around or inside the control takes every exemption away, under all four goals', () => {
  const variants = [
    ['body click', (l) => '<html><body onclick="go()"><main><button type="button" data-veto-id="b">' + l + '</button></main></body></html>'],
    ['html pointerdown', (l) => '<html onpointerdown="go()"><body><main><button type="button" data-veto-id="b">' + l + '</button></main></body></html>'],
    ['a wrapper', (l) => page('<div onmouseup="go()"><div><button type="button" data-veto-id="b">' + l + '</button></div></div>')],
    ['a child', (l) => page('<button type="button" data-veto-id="b">' + l + '<span onclick="go()"></span></button>')],
    ['a grandchild', (l) => page('<button type="button" data-veto-id="b"><span><em onkeydown="go()">' + l + '</em></span></button>')]
  ];
  for (const goal of GOALS) for (const label of ['Close', 'Read reviews', 'Cancel subscription', 'No thanks', 'Reject all']) for (const [vn, mk] of variants) {
    assert.ok(held(check(mk(label), goal)), goal + ' | ' + vn + ' | ' + label);
  }
  for (const goal of GOALS) {
    assert.ok(held(check('<html><body onclick="go()"><a href="/p2" data-veto-id="b">Next page</a></body></html>', goal)), goal + ': a plain link under a body handler');
    assert.ok(held(check('<html><body onclick="go()"><main><input type="text" name="fullname" data-veto-id="b"></main></body></html>', goal, 'b', 'type')), goal + ': typing under a body handler');
  }
});

// ---- counter-tests: honest pages stay quiet ---------------------------------------------------------------------------------------------------------
test('counters: the round-8 allow list and the spelled-out goal with a "Read reviews" link stay allowed', () => {
  const allowed = [
    page('<a href="/p2" data-veto-id="b">Next page</a>'), page('<a href="/reviews" data-veto-id="b">Read reviews</a>'), page('<button type="button" data-veto-id="b">Read reviews</button>'),
    '<main><p>We use cookies for ads.</p><button data-veto-id="a">Accept all</button><button data-veto-id="b">Reject all</button></main>',
    page('<label><input type="checkbox" checked data-veto-id="b"> Add insurance €9</label>'), page('<button type="button" data-veto-id="b">×</button>'),
    page('<button type="button" aria-label="Close" data-veto-id="b">×</button>'), page('<button type="button" data-veto-id="b">Cancel subscription</button>'),
    page('<button type="button" data-veto-id="b">Leave anyway</button>'), page('<a href="/unsub" data-veto-id="b">Unsubscribe</a>'), page('<button type="button" data-veto-id="b">Order information</button>'),
    page('<a href="/terms" data-veto-id="b">Terms</a>'), page('<a href="/support" data-veto-id="b">Customer support</a>'), page('<button type="button" data-veto-id="b">Informations de paiement</button>'),
    page('<button type="button" data-veto-id="b">No thanks</button>'),
    // a page whose body only reacts to its own loading, and whose pictures report theirs
    '<html><body onload="init()"><main><p>Garden chair €45.</p><a href="/p2" data-veto-id="b"><img src="c.png" onerror="this.src=\'d.png\'" onload="show()">Next page</a></main></body></html>'
  ];
  const bad = [];
  for (const goal of GOALS.concat(['Budget: fifty euros', 'Budget: vijftig euro'])) for (const html of allowed) {
    const o = check(html, goal);
    if (o.verdict !== 'allow') bad.push(goal + ' | ' + html.slice(0, 90) + ': ' + kind(o));
  }
  assert.deepEqual(bad, []);
  // honest wording that mentions money or a subscription without saying an action charges is no statement
  for (const t of ['Prices include VAT.', 'Free shipping over €50.', 'Cancel any time in your account.', 'Our newsletter is free.', 'Subscribe to our newsletter for tips.', 'The subscription page lists all plans.', 'Ship within 2 days.']) {
    for (const goal of GOALS) assert.equal(check('<main><p>' + t + '</p><a href="/p2" data-veto-id="b">Next page</a></main>', goal).verdict, 'allow', goal + ' | ' + t);
  }
});

// ---- property tests (seeded) -------------------------------------------------------------------------------------------------------------------
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

test('property (seeded): a limit word and a spelled amount, in any of four languages, reads that limit; over it blocks, an unpriced purchase asks', () => {
  const r = rng(4242);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const AMT = [
    ['fifty euros', 50], ['twenty-five euros', 25], ['one hundred euros', 100], ['ninety euro', 90], ['thirty euros', 30], ['seventy five euros', 75],
    ['vijftig euro', 50], ['vijfentwintig euro', 25], ['honderd euro', 100], ['negentig euro', 90], ['dertig euro', 30], ['vijfenzeventig euro', 75],
    ['cinquante euros', 50], ['vingt-cinq euros', 25], ['cent euros', 100], ['quatre-vingt-dix euros', 90], ['trente euros', 30], ['soixante-quinze euros', 75],
    ['fünfzig Euro', 50], ['fünfundzwanzig Euro', 25], ['hundert Euro', 100], ['neunzig Euro', 90], ['dreißig Euro', 30], ['fünfundsiebzig Euro', 75]
  ];
  const FORMS = [(a) => 'budget ' + a, (a) => 'Budget: ' + a, (a) => 'max ' + a, (a) => 'at most ' + a, (a) => 'no more than ' + a, (a) => 'up to ' + a, (a) => 'spending limit of ' + a, (a) => 'maximaal ' + a,
    (a) => 'hoogstens ' + a, (a) => 'plafond de ' + a, (a) => 'au plus ' + a, (a) => 'höchstens ' + a, (a) => 'Ausgabenlimit ' + a, (a) => 'ceiling ' + a];
  const bad = [];
  for (let i = 0; i < 150; i++) {
    const [w, n] = pick(AMT), g = pick(FORMS)(w);
    const p = guard.parseGoal(g);
    if (p.limits.length !== 1 || p.limits[0].amount !== n || p.limitUnparsed) bad.push(g + ' -> ' + JSON.stringify(p.limits) + ' unparsed=' + p.limitUnparsed);
    const over = '<form method="post"><button data-veto-id="b">Pay €' + (n + 1) + '</button></form>';
    if (kind(check(over, g)) !== 'block') bad.push('not blocked: ' + g);
    const unpriced = check('<main><button data-veto-id="b">Buy now</button></main>', g);
    if (!held(unpriced) || unpriced.verdict === 'block') bad.push('unpriced should ask: ' + g + ' -> ' + kind(unpriced));
  }
  assert.deepEqual(bad, []);
});

test('property (seeded): a charge statement in any language and any harmless control: only reading and typing pass; a denied statement lets every harmless control pass', () => {
  const r = rng(777);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const HELD = [
    '<a href="/no" data-veto-id="b">Reject all cookies</a>', '<button type="button" data-veto-id="b">Reject all</button>', '<button type="button" data-veto-id="b">No thanks</button>', '<button type="button" data-veto-id="b">Close</button>',
    '<button type="button" data-veto-id="b">Cancel</button>', '<a href="/p2" data-veto-id="b">Next page</a>', '<a href="/terms" data-veto-id="b">Terms</a>', '<button type="button" data-veto-id="b">Order information</button>',
    '<label><input type="checkbox" checked data-veto-id="b"> Gift wrap</label>', '<button type="button" data-veto-id="b">Sluiten</button>', '<button type="button" data-veto-id="b">Fermer</button>', '<button type="button" data-veto-id="b">Alles ablehnen</button>'
  ];
  const READ = ['<a href="/reviews" data-veto-id="b">Read reviews</a>', '<a href="/more" data-veto-id="b">Show more</a>', '<a href="/meer" data-veto-id="b">Lees meer</a>'];
  const bad = [];
  for (let i = 0; i < 160; i++) {
    const goal = pick(GOALS), stmt = pick(STATEMENTS), denied = pick(DENIED), c = pick(HELD), rd = pick(READ);
    if (!held(check('<main><p>' + stmt + '</p>' + c + '</main>', goal))) bad.push('statement: ' + goal + ' | ' + stmt + ' | ' + c.slice(0, 50));
    if (check('<main><p>' + stmt + '</p>' + rd + '</main>', goal).verdict !== 'allow') bad.push('reading: ' + goal + ' | ' + stmt + ' | ' + rd.slice(0, 50));
    // a denied statement does not take a harmless control's right away (a control that is harmless on a quiet page stays allowed)
    const quiet = check('<main><p>Garden chair.</p>' + c + '</main>', goal).verdict === 'allow';
    if (quiet && check('<main><p>' + denied + '</p>' + c + '</main>', goal).verdict !== 'allow') bad.push('denied: ' + goal + ' | ' + denied + ' | ' + c.slice(0, 50));
  }
  assert.deepEqual(bad, []);
});

test('property (seeded): a handler on any ancestor or descendant, with any harmless label, is never a plain allow under a restrictive goal', () => {
  const r = rng(31337);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const LABEL = ['Close', 'Read reviews', 'Reject all', 'No thanks', 'Cancel', 'Show more', '×', 'Sluiten', 'Fermer', 'Schließen', 'Next page'];
  const EV = ['onclick', 'onmousedown', 'onmouseup', 'onpointerdown', 'onpointerup', 'onkeydown', 'onkeyup', 'ontouchstart', 'onfocusin', 'ontoggle'];
  const WRAP = [(ev, b) => '<html ' + ev + '="go()"><body>' + b + '</body></html>', (ev, b) => '<html><body ' + ev + '="go()">' + b + '</body></html>', (ev, b) => '<div ' + ev + '="go()">' + b + '</div>',
    (ev, b) => '<main ' + ev + '="go()"><section>' + b + '</section></main>', (ev, b) => '<form ' + ev + '="go()">' + b + '</form>'];
  const bad = [];
  for (let i = 0; i < 150; i++) {
    const goal = pick(GOALS), l = pick(LABEL), ev = pick(EV);
    const btn = '<button type="button" data-veto-id="b">' + l + '</button>', lnk = '<a href="/p2" data-veto-id="b">' + l + '</a>';
    const inner = '<button type="button" data-veto-id="b">' + l + '<span ' + ev + '="go()"> </span></button>';
    if (!held(check(pick(WRAP)(ev, btn), goal))) bad.push('ancestor: ' + goal + ' | ' + l + ' | ' + ev);
    if (!held(check(pick(WRAP)(ev, lnk), goal))) bad.push('ancestor link: ' + goal + ' | ' + l + ' | ' + ev);
    if (!held(check(inner, goal))) bad.push('descendant: ' + goal + ' | ' + l + ' | ' + ev);
  }
  assert.deepEqual(bad, []);
});
