// The fine-print X-ray price: one offer gives a price, several offers give "it depends", no offer gives nothing,
// and bonuses, savings and shipping thresholds are never a price. Run: node --test test/xray-price.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const core = require('../core/veto-core.js');
const { htmlToSnapshot } = require('../core/veto-html.js');

function run(body, url) {
  const snap = htmlToSnapshot('<html><body>' + body + '</body></html>', { url: url || 'https://shop.example/' });
  return core.analyze(snap, { useTiny: false });
}
const amount = (r) => (r.commitment.price ? r.commitment.price.value.amount : null);

test('shop homepage: a "€5 bonus" and several product prices give no price and no "not stated"', () => {
  const r = run(`<nav><a href="/">Home</a> <a href="/cart">Winkelmand</a></nav>
    <h1>Welkom bij Kleurrijk</h1>
    <p>Registreer nu en ontvang een extra € 5 bonus</p>
    <ul><li><a href="/a">Houten speelgoedtrein</a> <span>€ 24,95</span></li>
    <li><a href="/b">Puzzel 500 stukjes</a> <span>€ 12,50</span></li>
    <li><a href="/c">Knuffelbeer</a> <span>€ 18,00</span></li></ul>
    <p>Gratis verzending vanaf € 50</p>`);
  const c = r.commitment;
  assert.equal(c.price, null);
  assert.equal(c.priceVaries, undefined);
  assert.ok(!c.notFound.includes('price'), 'no single thing to buy: "not stated" would be wrong');
  assert.equal(c.recurring, null);
  assert.equal(c.minTerm, null);
});

test('domain search results: five "Add to cart" buttons with different prices depend on the choice', () => {
  const rows = [['voorbeeld.be', '€ 12,99'], ['voorbeeld.com', '€ 24,50'], ['voorbeeld.shop', '€ 3,00'], ['voorbeeld.nl', '€ 9,95'], ['voorbeeld.eu', '€ 7,49']];
  const r = run('<h1>Zoek een domeinnaam</h1><ul>' + rows.map((x) => `<li><span>${x[0]}</span> <span class="price">${x[1]}</span> <button>Add to cart</button></li>`).join('') + '</ul>');
  const c = r.commitment;
  assert.equal(c.price, null);
  assert.ok(c.priceVaries && rows.some((x) => x[1] === c.priceVaries.quote), 'a verbatim price as the quote: ' + JSON.stringify(c.priceVaries));
  assert.equal(c.priceVaries.source, 'page');
  assert.ok(!c.notFound.includes('price'));
  assert.equal(r.minimumCost, null);
});

test('a plan grid with different monthly prices depends on the plan, and no true cost is worked out', () => {
  const r = run(`<h1>Choose your plan</h1>
    <section><h2>Basic</h2><p>€4.99/month</p><button>Choose Basic</button></section>
    <section><h2>Plus</h2><p>€9.99/month</p><button>Choose Plus</button></section>
    <section><h2>Pro</h2><p>€19.99/month</p><button>Choose Pro</button></section>
    <p>All plans have a minimum term of 12 months.</p>`);
  const c = r.commitment;
  assert.equal(c.price, null);
  assert.ok(c.priceVaries && /€(?:4\.99|9\.99|19\.99)\/month/.test(c.priceVaries.quote));
  assert.ok(!c.notFound.includes('price'));
  assert.equal(c.recurring && c.recurring.value, 'month', 'all plans renew monthly');
  assert.equal(r.minimumCost, null);
});

test('one product page: the strikethrough old price is not the price', () => {
  for (const html of [
    '<h1>Trailschoen</h1><p><s>€ 89,00</s> <b>€ 64,00</b></p><p>Gratis verzending vanaf € 50</p><button>Add to cart</button>',
    '<h1>Trailschoen</h1><p><b>€ 64,00</b> <del>€ 89,00</del></p><p>Free shipping over €50</p><button>Add to cart</button>',
    '<h1>Trailschoen</h1><p>Was € 89,00 <b>€ 64,00</b></p><button>In winkelwagen</button>'
  ]) {
    const r = run(html);
    assert.equal(amount(r), 64, html);
    assert.equal(r.commitment.priceVaries, undefined);
  }
});

test('a cart with a total: the total is the price', () => {
  const r = run(`<h1>Winkelwagen</h1><ul><li>Boek <span>€ 14,00</span></li><li>Pen <span>€ 3,50</span></li><li>Notitieblok <span>€ 6,25</span></li></ul>
    <p>Totaal € 23,75</p><button>Afrekenen</button>`);
  assert.equal(amount(r), 23.75);
  assert.equal(r.commitment.priceVaries, undefined);
});

test('a plan page with one plan and a 24-month term: price and true cost as before', () => {
  const r = run(`<h1>Fibre Home</h1><p>Internet for €9.99/month</p><p>Minimum term: 24 months. Cancel in writing with 1 month notice.</p><button>Subscribe</button>`);
  const c = r.commitment;
  assert.equal(amount(r), 9.99);
  assert.equal(c.price.value.period, 'month');
  assert.equal(c.minTerm.value, 24);
  assert.equal(r.minimumCost.total.amount, 239.76);
});

test('bonus, discount, saving and shipping-threshold amounts are never the price (EN, NL, FR, DE)', () => {
  const lines = [
    'Sign up and get an extra €5 bonus', 'Registreer en ontvang € 5 korting', 'Save €10 on your first order', 'Spare 10 € beim ersten Einkauf',
    'Profitez de 10 € de réduction', 'Gutschein über 10 € für neue Kunden', 'Je hebt nog € 7,50 tegoed', 'Get €5 cashback', 'Gratis verzending vanaf €20',
    'Free shipping over €50', 'Ab 29 € versandkostenfrei', 'Livraison offerte dès 40 €', '€ 5 extra bonus'
  ];
  for (const line of lines) {
    const r = run(`<h1>Lamp</h1><p>${line}</p><p>Prijs: € 35,00</p><button>Add to cart</button>`);
    assert.equal(amount(r), 35, line);
  }
  // alone, none of them is a price at all
  for (const line of lines) {
    const r = run(`<h1>Welcome</h1><p>${line}</p>`);
    assert.equal(r.commitment.price, null, line);
  }
});
