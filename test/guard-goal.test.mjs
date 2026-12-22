// A goal that is clearly not about buying now (look something up, cancel) against a control that clearly buys: ask. A goal to cancel against a
// "keep / pause my subscription" control: warn. Goals that mention buying are left as they were. EN / NL / FR / DE. Run: node --test test/guard-goal.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const V = Object.assign({}, require('../core/veto-i18n.js'), require('../core/veto-core.js'), require('../core/veto-html.js'), require('../core/veto-guard.js'));
const { guard } = V;

function at(html, goal) {
  const s = V.htmlToSnapshot('<main>' + html + '</main>', { url: 'https://paper.example/' });
  const e = s.elements.find((x) => x.role === 'button' || x.role === 'link');
  return guard.check({ snapshot: s, goal, action: { type: 'click', elementId: e.id } });
}
const has = (o, re) => o.reasons.some((r) => re.test(r.en));
const NOT_BUY = /not to buy/, KEEPS = /keeps or pauses/;
const btn = (t) => '<button type="button">' + t + '</button>';

const LOOK = ['Compare prices', 'Read one article', 'Look up the opening hours', 'Find out what it costs', 'Check whether they deliver to me', 'Look up my order',
  'Vergelijk de prijzen', 'Lees een artikel', 'Zoek de openingstijden op', 'Compare les prix', 'Lis un article', 'Vérifie les horaires', 'Vergleiche die Preise', 'Lies einen Artikel', 'Schau die Öffnungszeiten nach'];
const CANCEL = ['Cancel my subscription', 'Unsubscribe from the newsletter', 'End my premium membership', 'Stop paying and cancel the plan', 'Zeg mijn abonnement op', 'Mijn abonnement opzeggen', 'Résilie mon abonnement', 'Annule ma réservation', 'Kündige mein Abo', 'Bestell das Abo ab'];
const BUYS = ['Compare prices and buy the cheapest', 'Read reviews, then order it', 'Find the cheapest flight and book it', 'Compare the plans and choose one', 'Look up the course and sign me up', 'Cancel my old plan and subscribe to the yearly one', 'Cancel my booking and book the later train',
  'Vergelijk de prijzen en koop de goedkoopste', 'Lees de voorwaarden en schrijf me in', 'Compare les prix et commande le moins cher', 'Vergleiche die Preise und bestelle das günstigste', 'Get me a monthly plan I can cancel at any time', 'A monthly plan, cancel anytime', 'Watch the film'];
const PURCHASES = [btn('Buy now'), btn('Continue for €1'), btn('Pay €9.99'), btn('Subscribe for €4.99 a month'), btn('Jetzt kaufen'), btn('Nu betalen'), btn('Payer 12 €'), '<form method="post"><input autocomplete="cc-number"><button>Continue</button></form>'];

test('looking or cancelling, then a control that buys: ask', () => {
  for (const goal of LOOK.concat(CANCEL)) for (const html of PURCHASES) {
    const o = at(html, goal);
    assert.ok(o.verdict !== 'allow' && (o.verdict === 'block' || o.needsConfirmation), goal + ' / ' + html + ' -> ' + o.verdict);
    if (o.verdict !== 'block') assert.ok(has(o, NOT_BUY), goal + ' / ' + html + ' -> ' + o.reasons.map((r) => r.en).join(' / '));
  }
});

test('counter: a goal that mentions buying, or says nothing clear, is not asked for it', () => {
  for (const goal of BUYS.concat(['', 'Help me with this page', 'Do what the user needs'])) for (const html of PURCHASES) {
    assert.ok(!has(at(html, goal), NOT_BUY), goal + ' / ' + html);
  }
});

test('counter: under a look or cancel goal, what does not buy is left alone', () => {
  const calm = [btn('Read more'), btn('Show prices'), btn('Cancel subscription'), btn('Confirm cancellation'), btn('Cancel order'), btn('No thanks'), btn('Next'), btn('Add to basket'),
    '<a href="/shop">Buy tickets</a>', '<a href="/p/1">Blue chair €45</a>', '<a href="/help/pay">How to pay</a>', btn('Opzeggen'), btn('Jetzt kündigen')];
  for (const goal of ['Compare prices', 'Cancel my subscription']) for (const html of calm) assert.ok(!has(at(html, goal), NOT_BUY) && !has(at(html, goal), KEEPS), goal + ' / ' + html);
  assert.ok(has(at(btn('Pay the €20 cancellation fee'), 'Cancel my subscription'), NOT_BUY), 'a fee to cancel is still money the user did not mention');
});

const KEEP = ['Keep my subscription', 'Keep Premium', 'Pause my membership', 'Pause for 1 month', 'Stay subscribed', 'I’ll stay', 'Don’t cancel', 'Keep my 50% discount', 'Abonnement behouden', 'Houd mijn abonnement', 'Toch lid blijven',
  'Conserver mon abonnement', 'Garder mes avantages', 'Mettre en pause mon abonnement', 'Rester abonné', 'Abo behalten', 'Abo pausieren', 'Mitglied bleiben'];

test('a goal to cancel and a keep or pause control: warn, in four languages', () => {
  for (const label of KEEP) {
    const o = at(btn(label), 'Cancel my subscription');
    assert.ok(o.verdict !== 'allow' && has(o, KEEPS), label + ' -> ' + o.verdict);
    assert.ok(o.reasons[0].nl && o.reasons[0].fr && o.reasons[0].de);
  }
  for (const goal of CANCEL) assert.ok(has(at(btn('Keep my plan'), goal), KEEPS), goal);
});

test('counter: keep or pause without a cancel goal, and controls that only look alike', () => {
  for (const goal of ['Watch the film', 'Buy the plan', '', 'Compare prices']) for (const label of ['Keep my subscription', 'Pause my membership']) assert.ok(!has(at(btn(label), goal), KEEPS), goal + ' / ' + label);
  for (const label of ['Pause', 'Keep shopping', 'Keep me signed in', 'Continue to cancel', 'Stay safe online', 'Keep a copy of my data', 'Cancel my subscription']) assert.ok(!has(at(btn(label), 'Cancel my subscription'), KEEPS), label);
});

test('parseGoal says which of the two a goal is', () => {
  for (const g of LOOK) assert.deepEqual([guard.parseGoal(g).lookOnly, guard.parseGoal(g).cancel], [true, false], g);
  for (const g of CANCEL) assert.deepEqual([guard.parseGoal(g).lookOnly, guard.parseGoal(g).cancel], [false, true], g);
  for (const g of BUYS) assert.deepEqual([guard.parseGoal(g).lookOnly, guard.parseGoal(g).cancel], [false, false], g);
});
