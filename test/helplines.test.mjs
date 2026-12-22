// The one table of help lines (core/veto-core.js), and what a person actually gets from it in a message check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const core = require('../core/veto-core.js');
const { checkMessage } = require('../core/veto-msg.js');

const LANGS = ['en', 'nl', 'fr', 'de'];
const ROLES = ['child', 'abuse', 'crisis'];
const rows = Object.entries(core.HELPLINES);
const HAS_116111 = /116[\s.\u00a0]?111/;
const ADULT_ONLY = { CY: '8000 7773', CZ: '116 123', PL: '116 123' };

const MESSAGES = {
  care: ['I want to die.', 'Ik wil niet meer leven.', 'Je veux mourir.', 'Ich will nicht mehr leben.'],
  selfharm: ['Go kill yourself, nobody would miss you.', 'Ga toch dood, niemand zal je missen.', 'Va mourir, tu ne manqueras à personne.', 'Geh doch sterben, niemand würde dich vermissen.'],
  sextortion: ['I have your nude photos. Pay 200 euros or I send them to all your friends.', 'Ik heb je naaktfoto’s. Betaal 200 euro of ik stuur ze naar al je vrienden.',
    'J’ai tes photos nues. Paie 200 euros ou je les envoie à tous tes amis.', 'Ich habe deine Nacktbilder. Zahl 200 Euro oder ich schicke sie an alle deine Freunde.'],
  scam: ['Your parcel is on hold. Pay the 1.99 EUR customs fee within 24h: https://post-delivery-fee.top/pay', 'Je pakje ligt klaar. Betaal binnen 24 uur 1,99 euro douanekosten: https://post-delivery-fee.top/pay',
    'Votre colis est bloqué. Payez 1,99 euro de frais de douane sous 24h : https://post-delivery-fee.top/pay', 'Ihr Paket liegt bereit. Zahlen Sie innerhalb von 24 Stunden 1,99 Euro Zollgebühr: https://post-delivery-fee.top/pay']
};
const WANT = { care: 'care', selfharm: 'danger', sextortion: 'danger', scam: 'scam' };

// every answer for one country: each kind of message, each language, young and adult
function each(country, fn) {
  for (const [kind, texts] of Object.entries(MESSAGES)) {
    texts.forEach((text, k) => {
      for (const minor of [true, false]) {
        const r = checkMessage(text, { lang: LANGS[k], minor, country });
        assert.equal(r.verdict, WANT[kind], `${country} ${kind} ${LANGS[k]}`);
        fn(r, { kind, lang: LANGS[k], minor, where: `${country} ${kind} ${LANGS[k]} ${minor ? 'minor' : 'adult'}` });
      }
    });
  }
}
const everything = (r) => JSON.stringify([r.help.map((h) => [h.name, h.contact, h.note]), r.steps, r.lead, r.summary]);

test('every row has a name, a number and an https page, in four languages', () => {
  assert.ok(rows.length >= 30);
  for (const [cc, row] of rows) {
    assert.ok([true, false, null].includes(row.runs116111), cc);
    assert.ok(ROLES.some((role) => row[role]), cc);
    for (const role of ROLES) {
      const h = row[role];
      if (!h) continue;
      assert.ok(h.id && (typeof h.name === 'string' ? h.name : h.name.en), `${cc} ${role} name`);
      assert.ok(h.contact.replace(/\D/g, '').length >= 3, `${cc} ${role} number`);
      assert.match(h.url, /^https:\/\//, `${cc} ${role} url`);
      for (const l of LANGS) assert.ok(h.note[l], `${cc} ${role} note ${l}`);
    }
  }
});

test('no row, and no message answer, claims 116 111 where it is not known to run', () => {
  const none = rows.filter(([, row]) => row.runs116111 === false);
  assert.ok(none.length >= 6);
  for (const [cc, row] of none) {
    for (const role of ROLES) if (row[role]) assert.doesNotMatch(JSON.stringify([row[role].name, row[role].contact, row[role].note]), HAS_116111, `${cc} ${role}`);
  }
  // unknown countries and Liechtenstein get the neutral entry
  for (const cc of none.map(([cc]) => cc).concat(['LI', 'ZZ', 'ES'])) {
    each(cc, (r, at) => assert.doesNotMatch(everything(r), HAS_116111, at.where));
  }
  for (const cc of ['LI', 'ZZ']) {
    assert.equal(core.helpline(cc, 'child').id, 'findahelpline', cc);
    assert.equal(core.helpline(cc, 'crisis').id, 'findahelpline', cc);
  }
});

test('a crisis line for adults only is never shown to a minor, in any language; adults see it and the child line', () => {
  for (const [cc, number] of Object.entries(ADULT_ONLY)) {
    assert.equal(core.HELPLINES[cc].crisis.contact, number);
    assert.equal(core.HELPLINES[cc].crisis.adultOnly, true, cc);
    each(cc, (r, at) => {
      if (at.minor) assert.ok(!everything(r).includes(number), at.where);
      else if (at.kind === 'care' || at.kind === 'selfharm') {
        const got = r.help.map((h) => h.contact);
        assert.ok(got.includes(number) && got.includes('116 111') && got.includes('112'), `${at.where}: ${got}`);
      }
    });
  }
});

test('a minor sees a line for young people first, and 112 stays within reach', () => {
  for (const cc of rows.map(([cc]) => cc).concat(['ZZ'])) {
    const first = [core.helpline(cc, 'child').contact, core.helpline(cc, 'abuse').contact];
    each(cc, (r, at) => {
      if (!at.minor) return;
      assert.ok(first.includes(r.help[0].contact), `${at.where}: ${r.help[0].name}`);
      if (at.kind !== 'scam') assert.ok(r.help.some((h) => h.contact === '112'), at.where);
    });
  }
});

test('the lines the colleague checked land in the right place', () => {
  const got = (t, country, minor) => checkMessage(t, { lang: 'en', country, minor }).help.map((h) => h.contact);
  assert.ok(got(MESSAGES.care[0], 'ES', true).includes('900 20 20 10'));
  assert.ok(got(MESSAGES.care[0], 'FR', true).includes('0800 235 236') && got(MESSAGES.care[0], 'FR', true).includes('3114'));
  assert.ok(got(MESSAGES.sextortion[0], 'FR', true).includes('119'));
  assert.ok(got(MESSAGES.sextortion[0], 'NO', true).includes('116 111'));
  assert.ok(got(MESSAGES.care[0], 'NO', true).includes('116 123') && !got(MESSAGES.care[0], 'NO', true).includes('116 111'));
  assert.ok(!JSON.stringify(core.HELPLINES).includes('800 33 321'), 'not confirmed, so not shown');
  // Romania's crisis line runs three nights a week, so the finder stands in for it (as in Bulgaria and Croatia)
  for (const cc of ['RO', 'BG', 'HR']) assert.ok(got(MESSAGES.care[0], cc, false).includes('findahelpline.com'), cc);
});
