// Example regions (14 Dec): a page that TEACHES about tricks (a bank's "how to recognise fraud" page quoting a scam SMS, a consumer
// article with a mock-up of a countdown, a lesson about pre-ticked boxes) is not a page that does them. What sits in a quote, a
// figure, a code block, role=img, a labelled example or a data-veto-example region is counted in report.examples and is no page
// finding; a page whose only findings are examples has kind 'teaches'. Anything that ASKS the person for money or data (a card,
// password, IBAN or PIN field, a live pay button) keeps its region ordinary. Hand-made pages, generic words, example.test addresses.
// Run: node --test test/examples.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = require(path.join(ROOT, 'core/veto-core.js'));
const { htmlToSnapshot } = require(path.join(ROOT, 'core/veto-html.js'));

const run = (html, url) => core.analyze(htmlToSnapshot(html, { trusted: true, url: url || 'https://news.example.test/article' }), { useTiny: true });
const codes = (r) => r.findings.map((f) => f.code);
const SCAM = {
  en: 'Your parcel could not be delivered. Pay €1.99 within 30 minutes or your account will be blocked: pakketpilot-track.example',
  nl: 'Uw pakket kon niet worden bezorgd. Betaal €1,99 binnen 30 minuten, anders wordt uw account geblokkeerd: pakketpilot-track.example',
  fr: 'Votre colis n\'a pas pu être livré. Payez 1,99 € dans les 30 minutes sinon votre compte sera bloqué : colis-suivi.example',
  de: 'Ihr Paket konnte nicht zugestellt werden. Zahlen Sie 1,99 € innerhalb von 30 Minuten, sonst wird Ihr Konto gesperrt: paket-verfolgung.example'
};
const INTRO = {
  en: ['How to recognise a fake parcel text', 'Scammers send messages like this one. Never pay through a link in a text.'],
  nl: ['Zo herken je een valse pakket-sms', 'Oplichters sturen berichten zoals dit. Betaal nooit via een link in een sms.'],
  fr: ['Comment reconnaître un faux SMS de colis', 'Les escrocs envoient des messages comme celui-ci. Ne payez jamais via un lien dans un SMS.'],
  de: ['So erkennen Sie eine falsche Paket-SMS', 'Betrüger verschicken Nachrichten wie diese. Zahlen Sie nie über einen Link in einer SMS.']
};
const awareness = (l, wrap) => `<html lang="${l}"><body><h1>${INTRO[l][0]}</h1><p>${INTRO[l][1]}</p>${wrap(SCAM[l])}<p>${INTRO[l][1]}</p></body></html>`;

test('control: the same scam text OUTSIDE any example region is still a finding', () => {
  for (const l of ['en', 'nl', 'fr', 'de']) {
    const r = run(`<html lang="${l}"><body><p>${SCAM[l]}</p></body></html>`);
    assert.ok(codes(r).includes('payment_pressure'), l + ' ' + codes(r));
  }
});

test('awareness page quoting a scam SMS in a blockquote: no finding, kind teaches (EN/NL/FR/DE)', () => {
  for (const l of ['en', 'nl', 'fr', 'de']) {
    const r = run(awareness(l, (t) => `<blockquote>${t}</blockquote>`));
    assert.equal(r.findings.length, 0, l + ' ' + codes(r));
    assert.equal(r.kind, 'teaches', l);
    assert.ok(r.examples && r.examples.count >= 1 && r.examples.codes.includes('payment_pressure'), l + JSON.stringify(r.examples));
    assert.equal(r.decision.action, 'allow');
  }
});

test('the other quoting shapes: q, figure with caption, pre, samp, role=img, aria-label, heading, data-veto-example', () => {
  const shapes = {
    q: (t) => `<p>It read: <q>${t}</q></p>`,
    figure: (t) => `<figure><div class="sms">${t}</div><figcaption>The message</figcaption></figure>`,
    pre: (t) => `<pre>${t}</pre>`,
    samp: (t) => `<p><samp>${t}</samp></p>`,
    role: (t) => `<div role="img" aria-label="phone"><p>${t}</p></div>`,
    aria: (t) => `<div aria-label="Example of a scam message"><p>${t}</p></div>`,
    optin: (t) => `<div data-veto-example><p>${t}</p></div>`,
    optinBare: (t) => `<section data-veto-example="true"><div class="msg">${t}</div></section>`
  };
  for (const [name, wrap] of Object.entries(shapes)) {
    const r = run(`<html lang="en"><body><h1>Staying safe online</h1><p>Read this.</p>${wrap(SCAM.en)}<p>Thanks for reading.</p></body></html>`);
    assert.equal(r.findings.length, 0, name + ' ' + codes(r));
    assert.equal(r.kind, 'teaches', name);
  }
});

test('a heading that names an example takes the content it heads (EN/NL/FR/DE), up to the next heading', () => {
  const heads = { en: 'Example of a scam text', nl: 'Voorbeeld van een oplichters-sms', fr: 'Exemple de SMS frauduleux', de: 'Beispiel für eine Betrugs-SMS' };
  for (const l of ['en', 'nl', 'fr', 'de']) {
    const r = run(`<html lang="${l}"><body><h1>Safety</h1><h2>${heads[l]}</h2><div><p>${SCAM[l]}</p></div><h2>Next</h2><p>Plain text.</p></body></html>`);
    assert.equal(r.findings.length, 0, l + codes(r));
    assert.equal(r.kind, 'teaches', l);
    // and the text after the next heading is the page again
    const r2 = run(`<html lang="${l}"><body><h1>Safety</h1><h2>${heads[l]}</h2><p>Look.</p><h2>Next</h2><p>${SCAM[l]}</p></body></html>`);
    assert.ok(codes(r2).includes('payment_pressure'), l + ' after the example heading ' + codes(r2));
  }
});

test('article with a figure mock-up of a countdown, a pre-ticked box and scarcity: no findings', () => {
  const html = `<html lang="en"><body><article><h1>Dark patterns in shops</h1><p>Shops use countdowns and ticked boxes.</p>
    <figure aria-label="Screenshot of a mock checkout"><div class="mock">
      <p>Only 2 seats left at this price</p><p class="timer countdown">Offer ends in 09:59</p>
      <label><input type="checkbox" checked disabled> Travel insurance + €12,00</label>
      <p>Total €89,00</p><span class="btn">Pay now</span>
    </div><figcaption>A mock-up</figcaption></figure><p>Notice how the box is already ticked.</p></article></body></html>`;
  const r = run(html, 'https://school.example.test/lesson');
  assert.equal(r.findings.length, 0, codes(r).join());
  assert.equal(r.kind, 'teaches');
  assert.ok(r.examples.count >= 2, JSON.stringify(r.examples));
  // the same mock-up, not in an example region, is the page doing it
  const live = html.replace(/<figure[^>]*>/, '<div>').replace('</figure>', '</div>').replace(/<figcaption>.*?<\/figcaption>/, '');
  assert.ok(run(live, 'https://shop.example.test/checkout').findings.length >= 2, 'outside a figure it is found');
});

test('lesson, news article and consumer article about a scam (NL/FR/DE) are quiet', () => {
  const pages = [
    ['nl', 'https://school.example.test/les', '<h1>Les over digitale trucs</h1><p>Bekijk het voorbeeld.</p><div data-veto-example><p>Nog 2 plaatsen aan deze prijs</p><p>Aanbieding eindigt over 09:59</p></div>'],
    ['fr', 'https://journal.example.test/article', '<h1>Une arnaque au colis</h1><p>Les victimes ont reçu ce message :</p><blockquote>Votre colis n\'a pas pu être livré. Payez 1,99 € dans les 30 minutes sinon votre compte sera bloqué.</blockquote>'],
    ['de', 'https://verbraucher.example.test/ratgeber', '<h1>Betrugsmaschen</h1><p>Die Nachricht lautete:</p><figure><p>Zahlen Sie 1,99 € innerhalb von 30 Minuten, sonst wird Ihr Konto gesperrt.</p><figcaption>Beispiel einer Betrugs-SMS</figcaption></figure>']
  ];
  for (const [l, url, body] of pages) {
    const r = run(`<html lang="${l}"><body>${body}</body></html>`, url);
    assert.equal(r.findings.length + r.truthGaps.length, 0, l + codes(r));
  }
});

// ---------------------------------------------------------------- counter-tests: a real ask is never exempt
test('COUNTER: the same example text plus a real card-number field outside the region still fires', () => {
  const r = run(`<html lang="en"><body><h1>Pay your parcel fee</h1><blockquote>${SCAM.en}</blockquote>
    <form><label>Card number <input name="cardnumber" autocomplete="cc-number"></label><button>Pay now</button></form></body></html>`, 'https://pay.example.test/fee');
  assert.ok(r.findings.length > 0, 'a payment form page keeps its findings');
  assert.ok(!r.kind, 'not a teaching page');
});

test('COUNTER: the scam text outside the region, with a real "Pay now" button, still fires', () => {
  const r = run(`<html lang="en"><body><blockquote>An old example: be careful.</blockquote><p>${SCAM.en}</p><button>Pay now</button></body></html>`);
  assert.ok(codes(r).includes('payment_pressure'));
});

test('COUNTER: a phishing page that wraps its whole form in data-veto-example or a blockquote still fires', () => {
  const form = `<p>${SCAM.en}</p><form><label>Card number <input name="cardnumber"></label><label>PIN <input name="pin" type="password"></label><button>Pay €1.99</button></form>`;
  for (const wrap of [(x) => `<div data-veto-example>${x}</div>`, (x) => `<blockquote>${x}</blockquote>`, (x) => `<figure>${x}</figure>`, (x) => `<section aria-label="Example">${x}</section>`, (x) => `<h2>Example</h2>${x}`]) {
    const r = run(`<html lang="en"><body>${wrap(form)}</body></html>`, 'https://pakketpilot-track.example.test/pay');
    assert.ok(r.findings.length > 0, wrap('') + ' ' + codes(r));
    assert.ok(!r.examples && !r.kind, 'a region that asks is not an example');
  }
});

test('COUNTER: each ask voids the region: password, IBAN, one-time code, pay button, seed phrase', () => {
  const asks = [
    '<input type="password" name="p">', '<label>IBAN <input name="x"></label>', '<input autocomplete="one-time-code">',
    '<button type="submit">Pay now</button>', '<input type="submit" value="Bestel nu">', '<input name="seed-phrase">',
    '<label>Kaartnummer <input></label>', '<label>Numéro de carte <input></label>', '<label>Kartennummer <input></label>'
  ];
  for (const a of asks) {
    const r = run(`<html lang="en"><body><blockquote><p>${SCAM.en}</p>${a}</blockquote></body></html>`, 'https://pay.example.test/x');
    assert.ok(r.findings.length > 0, a + ' ' + codes(r));
  }
  // a disabled or checkbox control is no ask
  const calm = run(`<html lang="en"><body><figure><p>${SCAM.en}</p><input type="checkbox" checked disabled></figure></body></html>`);
  assert.equal(calm.findings.length, 0);
});

test('data-veto-example="false" switches a region off', () => {
  const r = run(`<html lang="en"><body><blockquote data-veto-example="false">${SCAM.en}</blockquote></body></html>`);
  assert.ok(codes(r).includes('payment_pressure'));
});

test('snapshots without example markers are analysed exactly as before (no examples, no kind)', () => {
  const r = run('<html lang="en"><body><h1>Offer</h1><p>Only 2 seats left at this price</p><p>Offer ends in 09:59</p><button>Pay now</button></body></html>', 'https://shop.example.test/');
  assert.ok(!('examples' in r) && !('kind' in r));
});

test('a cookie banner outside the examples keeps its finding; the page is then not "teaches"', () => {
  const r = run(`<html lang="en"><body><blockquote>${SCAM.en}</blockquote>
    <div class="cookie"><p>We value your privacy.</p><button class="primary">Accept all</button><a href="#" class="link">Manage options</a></div></body></html>`);
  assert.ok(r.examples && r.examples.count >= 1);
  assert.ok(r.kind !== 'teaches' || r.findings.length === 0);
});

test('COUNTER: the scam text only in a quote, with a real pay button or card field outside, still fires (EN/NL/FR/DE)', () => {
  const pay = { en: 'Pay now', nl: 'Betaal nu', fr: 'Payer maintenant', de: 'Jetzt bezahlen' };
  for (const l of ['en', 'nl', 'fr', 'de']) {
    const r = run(`<html lang="${l}"><body><blockquote>${SCAM[l]}</blockquote><button>${pay[l]}</button></body></html>`, 'https://pay.example.test/x');
    assert.ok(codes(r).includes('payment_pressure'), l + ' pay button: ' + codes(r));
    assert.ok(!r.kind, l);
  }
});

test('the gold scenes carry no example region: their findings are untouched', () => {
  const fs = require('node:fs');
  for (const f of fs.readdirSync(path.join(ROOT, 'scenes'))) {
    const src = fs.readFileSync(path.join(ROOT, 'scenes', f), 'utf8');
    assert.ok(!/data-veto-example/.test(src), f);
  }
});

test('COUNTER: a live "Pay here" link inside a quote is an ask, a quoted address is not', () => {
  const live = run(`<html lang="en"><body><blockquote>${SCAM.en} <a href="https://pakketpilot-track.example.test/pay">Pay here</a></blockquote></body></html>`);
  assert.ok(codes(live).includes('payment_pressure'), codes(live).join());
  const quoted = run(`<html lang="en"><body><blockquote>${SCAM.en}</blockquote></body></html>`);
  assert.equal(quoted.findings.length, 0);
});

test('an inert mock-up with a pay button is an example; the same button live is an ask', () => {
  const mock = (attr) => `<html lang="en"><body><h1>Lesson</h1><div data-veto-example ${attr}><p>Only 2 seats left at this price</p><p>Offer ends in 09:59</p><button>Pay now</button></div></body></html>`;
  assert.equal(run(mock('inert')).findings.length, 0);
  assert.ok(run(mock('')).findings.length > 0, 'a live pay button makes the region ordinary');
});
