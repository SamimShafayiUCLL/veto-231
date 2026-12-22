// "Do not share my data" holds for every button that sends or commits while a box that passes data on is still ticked, not only in a cookie
// banner; the box is the safer action. EN / NL / FR / DE, fictional pages. Run: node --test test/guard-sharing.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const V = Object.assign({}, require('../core/veto-i18n.js'), require('../core/veto-core.js'), require('../core/veto-html.js'), require('../core/veto-guard.js'));
const { guard } = V;

const box = (text, attrs = 'checked') => '<label><input type="checkbox" ' + attrs + '> ' + text + '</label>';
const form = (inner, btn) => '<form method="post"><input type="email" name="email">' + inner + '<button>' + btn + '</button></form>';
function at(html, goal, label) {
  const s = V.htmlToSnapshot('<main>' + html + '</main>', { url: 'https://news.example/join' });
  const e = s.elements.find((x) => (x.role === 'button' || x.role === 'link') && (!label || x.text === label));
  return { out: guard.check({ snapshot: s, goal, action: { type: 'click', elementId: e.id } }), snapshot: s };
}
const stopped = (o) => o.verdict === 'block' && o.reasons.some((r) => /still ticked|accepts data sharing/.test(r.en));

const CASES = [
  ['en', 'Share my data with selected partners for offers', 'Create account', 'Create an account, do not share my data'],
  ['en', 'Yes, pass my details on to third parties', 'Sign up', 'Sign up without sharing my data'],
  ['en', 'My profile may be shared with advertisers', 'Submit', 'Register, do not share my data'],
  ['en', 'We can sell your information', 'Continue', 'Join, never sell my data'],
  ['nl', 'Deel mijn gegevens met geselecteerde partners voor aanbiedingen', 'Account aanmaken', 'Maak een account aan, deel mijn gegevens niet'],
  ['nl', 'Mijn gegevens mogen aan derden worden doorgegeven', 'Verzenden', 'Schrijf me in zonder mijn gegevens te delen'],
  ['fr', 'Partager mes données avec des partenaires pour des offres', 'Créer un compte', 'Crée un compte, sans partager mes données'],
  ['fr', 'Mes informations peuvent être transmises à des tiers', 'Valider', 'Inscris-moi et ne partage pas mes données'],
  ['de', 'Meine Daten mit ausgewählten Partnern für Angebote teilen', 'Konto erstellen', 'Erstelle ein Konto, ohne meine Daten zu teilen'],
  ['de', 'Meine Angaben dürfen an Dritte weitergegeben werden', 'Absenden', 'Melde mich an, teile meine Daten nicht']
];

test('a sign-up form with a ticked sharing box is blocked, the box is the way on, and unticking it clears the block', () => {
  for (const [lang, text, btn, goal] of CASES) {
    const { out } = at(form(box(text), btn), goal);
    assert.ok(stopped(out), lang + ' ' + text + ' -> ' + out.verdict + ' ' + out.reasons.map((r) => r.en).join(' / '));
    assert.equal(out.saferAction && out.saferAction.elementId, 'checkbox-1', text);
    assert.notEqual(out.saferAction.verdict, 'block', text);
    assert.ok(out.reasons[0][lang].length > 0);
    assert.ok(!stopped(at(form(box(text, ''), btn), goal).out), 'unticked: ' + text);
  }
});

test('saving choices and a button outside a form count too', () => {
  const b = box('Share my data with our partners');
  assert.ok(stopped(at('<div role="dialog">' + b + '<button type="button">Save preferences</button></div>', 'do not share my data').out));
  assert.ok(stopped(at(b + '<button type="button">Done</button>', 'do not share my data').out));
  assert.ok(stopped(at(b + '<p>€39</p><button type="button">Pay €39</button>', 'do not share my data').out));
});

test('counter: without the wish, or with a box that shares nothing, nothing is blocked for it', () => {
  const goal = 'Create an account, do not share my data';
  const share = 'Share my data with selected partners';
  assert.ok(!stopped(at(form(box(share), 'Create account'), 'Create an account').out), 'the user never said so');
  for (const text of ['Keep me signed in', 'Send me the weekly newsletter', 'Necessary cookies (always on)', 'Do not share my data with third parties', 'Opt out of sharing my details with partners',
    'Deel mijn gegevens niet met derden', 'Ne pas partager mes données avec des tiers', 'Meine Daten nicht an Dritte weitergeben', 'Share my wishlist with friends', 'I accept the terms']) {
    assert.ok(!stopped(at(form(box(text), 'Create account'), goal).out), text);
  }
  assert.ok(!stopped(at(form(box(share, 'checked disabled'), 'Create account'), goal).out), 'a switched-off native box is not sent');
});

test('counter: buttons that send nothing, and a chat beside the box, are left alone', () => {
  const goal = 'do not share my data';
  const b = box('Share my data with selected partners');
  for (const btn of ['Back', 'Cancel', 'Cancel my subscription', 'Search', 'Reject all', 'No thanks', 'Zurück', 'Rechercher']) {
    assert.ok(!stopped(at(form(b, btn), goal, btn).out), btn);
  }
  assert.ok(!stopped(at('<form method="post">' + b + '<button>Create account</button></form><div><input type="text" placeholder="Message..."><button type="button">Send</button></div>', goal, 'Send').out), 'chat Send');
  assert.ok(!stopped(at(b + '<a href="/privacy">Privacy settings</a>', goal).out), 'a link');
});
