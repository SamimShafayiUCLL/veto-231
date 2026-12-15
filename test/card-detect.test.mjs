// Round 8 (agent V2): the engine's shared card detection. util.cardFieldAttrs / util.isCardField read card WORDS (EN / NL / FR / DE, name, id, label, placeholder,
// aria-label); util.looksLikeCardNumber reads a VALUE (13-19 digits once spaces and dashes are gone, Luhn). Fictional numbers only (public test numbers).
// Run: node --test test/card-detect.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const V = Object.assign({}, require('../core/veto-i18n.js'), require('../core/veto-core.js'));
const U = V.util;
const attrs = (o) => U.cardFieldAttrs(Object.assign({ type: 'text' }, o));

test('looksLikeCardNumber: 13-19 digits, spaces and dashes ignored, Luhn checksum', () => {
  for (const v of ['4111111111111111', '4111 1111 1111 1111', '4111-1111-1111-1111', '5555555555554444', '378282246310005', '6011111111111117', '4222222222222', '4012888888881881'])
    assert.equal(U.looksLikeCardNumber(v), true, v);
  assert.equal(U.looksLikeCardNumber('1234567812345678'), false, 'a 16-digit order reference that fails the checksum');
  assert.equal(U.looksLikeCardNumber('000000000000'), false, '12 digits');
  assert.equal(U.looksLikeCardNumber('00000000000000000000'), false, '20 digits');
  assert.equal(U.looksLikeCardNumber('A4111111111111111'), false, 'a letter in it');
  assert.equal(U.looksLikeCardNumber('4111111111111111 4111111111111111'), false, 'two numbers');
  assert.equal(U.looksLikeCardNumber('4111.1111.1111.1111'), false, 'dots are not a card separator');
  for (const v of [null, undefined, 4111111111111111, {}, '', ' ']) assert.equal(U.looksLikeCardNumber(v), false, String(v));
});

test('isCardField with attributes: the value counts too, when it is passed', () => {
  assert.equal(U.isCardField({ type: 'text', value: '4111111111111111' }), true);
  assert.equal(U.isCardField({ type: 'text', value: '1234567812345678' }), false);
  assert.equal(U.isCardField({ type: 'text', name: 'pan' }), true);
  assert.equal(U.isCardField('Number on card'), true);
  assert.equal(U.isCardField('Name'), false);
});

test('card words: pan, number on card, cvn, expiry in four languages', () => {
  for (const o of [
    { name: 'pan' }, { id: 'card_pan' }, { name: 'PAN' }, { placeholder: 'Number on card' }, { ariaLabel: 'Number on the card' }, { label: 'Number on card' },
    { name: 'cardnumber' }, { name: 'ccnum' }, { name: 'cc_number' }, { name: 'cvn' }, { name: 'cvc' }, { name: 'cvv' }, { ariaLabel: 'Security code' },
    { placeholder: 'MM/YY' }, { placeholder: 'MM / YY' }, { placeholder: 'MM-YYYY' }, { name: 'expiry' }, { name: 'expiration' }, { name: 'exp_date' }, { label: 'Expiry date' },
    { placeholder: 'Primary account number' },
    { placeholder: 'Kaartnummer' }, { ariaLabel: 'Nummer op de kaart' }, { placeholder: 'Vervaldatum (MM/JJ)' }, { label: 'Beveiligingscode' },
    { placeholder: 'Numéro de carte' }, { ariaLabel: 'Numéro figurant sur la carte' }, { placeholder: "Date d'expiration" }, { label: 'Cryptogramme' },
    { placeholder: 'Kartennummer' }, { ariaLabel: 'Nummer auf der Karte' }, { placeholder: 'Ablaufdatum' }, { label: 'Prüfziffer' },
    { autocomplete: 'cc-number' }, { autocomplete: 'section-x cc-exp' }
  ]) assert.equal(attrs(o), true, JSON.stringify(o));
});

test('card words: ordinary fields stay quiet', () => {
  for (const o of [
    { name: 'email' }, { name: 'nickname' }, { name: 'span' }, { name: 'company' }, { name: 'panel' }, { name: 'japan' }, { name: 'coupon' }, { name: 'q', placeholder: 'Search a frying pan' },
    { placeholder: 'Pan size' }, { label: 'Postcode' }, { name: 'order_ref' }, { placeholder: 'Street and number' }, { label: 'Phone number' }, { name: 'mmm' },
    { type: 'hidden', name: 'pan' }, { type: 'checkbox', name: 'pan' }, { type: 'submit', name: 'pan' }
  ]) assert.equal(attrs(o), false, JSON.stringify(o));
});
