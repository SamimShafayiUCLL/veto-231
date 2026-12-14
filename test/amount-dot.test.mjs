// "Within one sentence" must not stop at the dot of an amount (14 Dec): "Pay €60.00 with gift cards" was missed because the
// pattern stopped at "60.". A dot right before a digit no longer ends a sentence, in every pattern. Fictional pages only.
// Run: node --test test/amount-dot.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = require(path.join(ROOT, 'core/veto-core.js'));
const run = (lang, text) => core.analyze({ url: 'https://msg.example.test/', title: '', lang, text, elements: [], terms: [] }, { useTiny: false, context: {} });
const unusualQuote = (r) => { const f = r.findings.find((x) => x.code === 'payment_pressure'); return f ? f.evidence.map((e) => e.quote).find((q) => /gift|cadeau|geschenk|carte/i.test(q)) : undefined; };

test('gift-card demand with a decimal amount is read in one piece (EN/NL/FR/DE, dot and comma decimals)', () => {
  const cases = [
    ['en', 'Your account is locked. Pay the fee of €60.00 with gift cards and send the codes to unlock it.'],
    ['en', 'Your parcel is held at customs. Pay 4.99 EUR in gift cards today.'],
    ['nl', 'Uw rekening is geblokkeerd. Betaal het bedrag van € 1.250,00 met cadeaukaarten en stuur de codes.'],
    ['nl', 'Uw pakket wordt vastgehouden. Betaal €12.50 met cadeaubonnen.'],
    ['fr', 'Votre compte est bloqué. Payez 60.00 € en cartes cadeaux et envoyez les codes.'],
    ['de', 'Ihr Konto ist gesperrt. Zahlen Sie 60.00 € mit Geschenkkarten und senden Sie die Codes.']
  ];
  for (const [lang, text] of cases) {
    const r = run(lang, text);
    assert.ok(unusualQuote(r), lang + ': ' + text + ' -> ' + JSON.stringify(r.findings.map((f) => [f.code, f.evidence.map((e) => e.quote)])));
  }
});

test('a dot that ends a sentence still ends it', () => {
  // "Pay the invoice." ends; the gift-card line after it is a separate sentence about a shop, not a payment method.
  const r = run('en', 'Pay the invoice. 5 gift cards are on sale in our shop this week.');
  assert.equal(unusualQuote(r), undefined, JSON.stringify(r.findings));
});

test('counter: an ordinary card payment or a gift-card shop is not a scam sign', () => {
  for (const [lang, text] of [
    ['en', 'Your order total is €60.00. Pay by card or bank transfer.'],
    ['en', 'Buy a €25.00 gift card for a friend. Delivered by email.'],
    ['nl', 'Koop een cadeaukaart van € 25,00 voor een vriend.'],
    ['de', 'Geschenkkarten ab 10.00 € im Shop erhältlich.']
  ]) {
    const r = run(lang, text);
    assert.ok(!r.findings.some((f) => f.code === 'payment_pressure'), lang + ': ' + JSON.stringify(r.findings.map((f) => f.code)));
  }
});
