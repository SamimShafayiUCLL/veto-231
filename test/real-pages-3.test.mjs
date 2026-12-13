// Real pages 3, tune3 round: rules added after reading whole saved pages (false alarms on honest pages first, a few misses).
// Every case here is invented text in the shape of the problem, never copied from a site, so it cannot leak a site into the rules.
// Pages are sensor-shaped snapshots (elements with role, layer, prominence, group, checked), not HTML, because the
// problems are about structure: which button sits where, how loud, whether it is ticked, whether it is even visible.
// Run: node --test test/real-pages-3.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = require(path.join(ROOT, 'core/veto-core.js'));

let n = 0;
const el = (role, text, o) => Object.assign({ id: role + '-' + (++n), role, text, layer: 1, prominence: 0.5 }, o || {});
const btn = (text, o) => el('button', text, o);
const box = (text, checked, o) => el('checkbox', text, Object.assign({ checked, preset: checked, prominence: 0 }, o || {}));
function page(lang, text, elements, extra) {
  return Object.assign({ url: 'https://shop.example.test/page', title: '', lang, text, elements: elements || [], terms: [] }, extra || {});
}
const run = (snap) => core.analyze(snap, { useTiny: false, context: {} });
const codes = (snap) => run(snap).findings.map((f) => f.code);
const strong = (snap) => run(snap).findings.filter((f) => f.severity >= 2).map((f) => f.code);

const BANNER_EN = 'We use cookies to measure visits and show ads. Press accept to allow all cookies.';
const BANNER_DE = 'Wir verwenden Cookies, um Besuche zu messen und Werbung zu zeigen.';

// ---------------------------------------------------------------------------------------------------------------
// Cookie banners: a refusal of comparable prominence is honest, whatever its wording
// ---------------------------------------------------------------------------------------------------------------
test('reject wording: "only with technically required cookies" and a bare "No" refuse', () => {
  for (const t of ['Nur mit technisch erforderlichen Cookies fortfahren', 'Nur mit notwendigen Cookies weiter', 'Continue with only essential cookies', 'Doorgaan met alleen noodzakelijke cookies', 'Continuer avec uniquement les cookies nécessaires', 'No', 'Nein']) {
    assert.ok(core.util.isReject(t), t);
    assert.ok(!core.util.isAccept(t), t);
  }
  // choosing the necessary ones plus something else is not a refusal
  for (const t of ['Nur mit notwendigen und Statistik', 'Avec uniquement les nécessaires et la publicité']) assert.ok(!core.util.isReject(t), t);
});

test('banner: accept and a same-size "only required cookies" button is honest, even when the wording is long', () => {
  const s = page('de', BANNER_DE + ' Cookie-Einstellungen', [
    btn('Alle Cookies akzeptieren', { prominence: 0.73 }), btn('Meine Cookie-Auswahl', { prominence: 0.72 }), btn('Nur mit technisch erforderlichen Cookies fortfahren', { prominence: 1 })
  ]);
  assert.ok(!codes(s).includes('buried_reject'), codes(s).join());
});

test('banner: "save settings" with every optional box off is the refusal; with a box ticked for you it is not', () => {
  const mk = (statsTicked) => page('en', BANNER_EN, [
    btn('Accept all cookies', { prominence: 0.8 }), btn('Save settings', { prominence: 0.85 }),
    box('Statistics', statsTicked), box('Marketing', false)
  ]);
  assert.ok(!codes(mk(false)).includes('buried_reject'), 'unticked boxes: ' + codes(mk(false)).join());
  assert.ok(codes(mk(true)).includes('buried_reject') || codes(mk(true)).includes('data_grab'), 'a box ticked for you keeps the finding: ' + codes(mk(true)).join());
  // German and Dutch word order (noun first)
  const de = page('de', BANNER_DE, [btn('Alle erlauben', { prominence: 0.8 }), btn('Einstellungen übernehmen', { prominence: 0.85 }), box('Statistik', false), box('Marketing', false)]);
  assert.ok(!codes(de).includes('buried_reject'), codes(de).join());
  const nl = page('nl', 'We gebruiken cookies voor statistieken en advertenties.', [btn('Alles accepteren', { prominence: 0.8 }), btn('Instellingen opslaan', { prominence: 0.8 }), box('Statistieken', false), box('Marketing', false)]);
  assert.ok(!codes(nl).includes('buried_reject'), codes(nl).join());
});

test('banner: accept plus a plain "settings" link and no boxes on the first layer is still a buried refusal', () => {
  const s = page('en', BANNER_EN, [btn('Accept all', { prominence: 0.9 }), btn('Cookie settings', { prominence: 0.2 })]);
  assert.ok(codes(s).includes('buried_reject'), codes(s).join());
});

test('a yes/no question (was this helpful?) is not a cookie banner, and a bare "No" is as easy as the "Yes"', () => {
  const s = page('en', 'Was this answer helpful? Yes No. Cookies. Learn more about how we work.', [
    btn('Yes', { prominence: 0.03 }), btn('No', { prominence: 0.03 }), btn('Learn more', { prominence: 0.1 }), el('link', 'Cookies', { layer: 2, prominence: 0 })
  ]);
  assert.ok(!codes(s).includes('buried_reject'), codes(s).join());
});

test('a preference centre that sits hidden in the page (accept on a deeper layer) is no banner', () => {
  const s = page('de', 'Einstellungen. Wir nutzen Cookies für Statistik. Preise ab 7,98 € pro Monat.', [
    el('link', 'Cookie-Einstellungen', { layer: 1, prominence: 0.1 }),
    btn('Accept recommended settings', { layer: 3, prominence: 0 }), btn('Nicht aktivieren', { layer: 2, prominence: 0 })
  ]);
  assert.ok(!codes(s).includes('buried_reject'), codes(s).join());
});

test('consent dialog that also sells a subscription: the accept button is found by the data wording around it', () => {
  const text = 'We use cookies. By accepting you allow the processing of data for personalised ads and the measurement of our audience, which pays for this site. Accept and continue Subscribe Already a subscriber? Log in';
  const s = page('en', text, [
    btn('Why do we ask you to accept the processing of your data', { prominence: 0.3, group: 'form' }),
    btn('What are cookies?', { prominence: 0.2 }),
    btn('Accept and continue', { prominence: 0.8, group: 'form' }), btn('Subscribe', { prominence: 0.4, group: 'form' })
  ]);
  assert.ok(codes(s).includes('buried_reject'), codes(s).join());
  // the same words in a plain newsletter form (no data wording next to them) stay quiet
  const form = page('en', 'Cookie policy in the footer. ' + 'Our weekly letter brings stories, recipes and travel tips to your inbox. '.repeat(20) + 'Accept and continue Subscribe', [btn('Accept and continue', { group: 'form' }), btn('Subscribe', { group: 'form' })]);
  assert.ok(!codes(form).includes('buried_reject'), codes(form).join());
});

// ---------------------------------------------------------------------------------------------------------------
// Newsletter topic lists
// ---------------------------------------------------------------------------------------------------------------
test('a list of short pre-ticked topic boxes in a newsletter form (own address, own confirm button) is a choice of topics, not a data grab', () => {
  const topics = ['Item alerts', 'Style updates', 'Recommendations', 'Stories', 'Offers and sales', 'Surveys'];
  const boxes = topics.map((t) => box(t, true, { layer: 1 }));
  const form = [el('input', 'Your e-mail address')].concat(boxes, [btn('Confirm my sign-up', { group: 'form', prominence: 1 })]);
  const text = 'Your e-mail address. What interests you most? ' + topics.join(' ') + ' Confirm my sign-up';
  assert.ok(!codes(page('en', text, form)).includes('data_grab'), codes(page('en', text, form)).join());
  // the same boxes with no address field and no sign-up button of their own (a checkout) are still flagged
  assert.ok(codes(page('en', text, boxes)).includes('data_grab'), codes(page('en', text, boxes)).join());
});

test('one sentence-long marketing box ticked for you is still a data grab', () => {
  const s = page('en', 'Create your account. I agree to receive offers and newsletters from your partners.', [box('I agree to receive offers and newsletters from your partners', true)]);
  assert.ok(codes(s).includes('data_grab'), codes(s).join());
});

// ---------------------------------------------------------------------------------------------------------------
// Pay-now pressure needs one message
// ---------------------------------------------------------------------------------------------------------------
test('payment pressure: demand, deadline and threat in one short message fire; the same words pages apart in terms do not', () => {
  const scam = 'Your parcel could not be delivered. Pay the redelivery fee of 1.95 EUR within 24 hours or the parcel will be returned.';
  assert.ok(codes(page('en', scam)).includes('payment_pressure'));
  const filler = ' The provider may update these terms from time to time and will inform members about relevant changes by e-mail.'.repeat(12);
  const terms = 'Members pay the redelivery fee of 1.95 EUR when a parcel is sent again.' + filler + ' Notices are valid immediately after sending.' + filler + ' Accounts can be blocked in case of misuse.';
  assert.ok(!codes(page('en', terms)).includes('payment_pressure'), codes(page('en', terms)).join());
});

// ---------------------------------------------------------------------------------------------------------------
// Cancel path: "unless agreed otherwise in writing" is an exception
// ---------------------------------------------------------------------------------------------------------------
test('cancel channel: a written-agreement exception is not "cancel only in writing"', () => {
  const ok = 'Members can end their membership at any time by deleting the account, unless agreed otherwise in writing.';
  const s = page('en', 'Membership terms.', [], { terms: [{ source: 'terms', text: ok }] });
  assert.ok(!codes(s).includes('cancel_friction'), codes(s).join());
  const bad = 'You can cancel your membership only in writing by registered letter.';
  const t = page('en', 'Membership terms.', [], { terms: [{ source: 'terms', text: bad }] });
  assert.ok(codes(t).includes('cancel_friction'), codes(t).join());
});

// ---------------------------------------------------------------------------------------------------------------
// A menu entry is not a fee
// ---------------------------------------------------------------------------------------------------------------
test('drip pricing: a hidden menu link that names a service quotes no fee', () => {
  const s = page('de', 'Tickets Zusatzleistungen Preise ab 29,90 €', [el('link', 'Sitzplatzreservierung', { layer: 2, prominence: 0 })]);
  assert.ok(!codes(s).includes('drip_pricing'), codes(s).join());
  const fee = page('de', 'Tickets Preise ab 29,90 €', [el('text', 'Sitzplatzreservierung + 4,50 €', { layer: 2, prominence: 0 })]);
  assert.ok(codes(fee).includes('drip_pricing'), 'a fee with an amount still counts: ' + codes(fee).join());
});

// ---------------------------------------------------------------------------------------------------------------
// Autoplay needs something that plays
// ---------------------------------------------------------------------------------------------------------------
test('autoplay: "automatic" readings and expiries are not autoplay; a video that starts by itself is', () => {
  for (const [lang, t] of [['fr', 'Autorisez la lecture automatique des relevés de votre compteur.'], ['de', 'Die Karte läuft automatisch nach einem Jahr aus.'], ['nl', 'De meter wordt automatisch afgelezen.']]) {
    assert.ok(!codes(page(lang, t)).includes('autoplay'), t);
  }
  assert.ok(codes(page('fr', 'La vidéo suivante démarre automatiquement dans 5 secondes.')).includes('autoplay'));
  assert.ok(codes(page('de', 'Die nächste Folge startet automatisch.')).includes('autoplay'));
  assert.ok(codes(page('en', 'Autoplay is on. The next episode plays automatically.')).includes('autoplay'));
});

// ---------------------------------------------------------------------------------------------------------------
// Game currency: "Preis" is not a coin
// ---------------------------------------------------------------------------------------------------------------
test('bundles: a number before the word "price" in a product list is not a pack of a currency', () => {
  const text = 'Wallet top up. Boxbett H3 Preis 499,99 Euro. Unverbindliche Preisempfehlung 840,00 Euro. Haarstyler HS 3020 Preis 16,99 Euro. Waschmaschine 9 Preis 399,00 Euro.';
  const s = page('de', text);
  assert.ok(!codes(s).includes('odd_bundles') && !codes(s).includes('virtual_currency'), codes(s).join());
});

// ---------------------------------------------------------------------------------------------------------------
// Countdown written out in words; a card fee that "may be applied"
// ---------------------------------------------------------------------------------------------------------------
test('countdown: "Nur noch 04 Stunden : 46 Minuten : 33 Sekunden" is a clock', () => {
  assert.ok(codes(page('de', 'Extra-Rabatt auf ausgewählte Artikel. Nur noch 04 Stunden : 46 Minuten : 33 Sekunden Jetzt sparen')).includes('countdown'));
  assert.ok(codes(page('en', 'Sale. Only 04 hours : 46 minutes : 33 seconds left')).includes('countdown'));
  // opening hours and durations without a cue stay quiet
  assert.ok(!codes(page('de', 'Geöffnet von 9 Uhr bis 18 Uhr. Dauer: 2 Stunden 30 Minuten.')).includes('countdown'));
});

test('hidden fee: "a card fee may be applied" with no amount is a fee with no number', () => {
  for (const [lang, t] of [['en', 'Prices. A card payment processing fee may be applied to your booking. See the terms.'], ['en', 'Booking fees can be charged when you pay by card.']]) {
    const f = run(page(lang, t)).findings.map((x) => x.code);
    assert.ok(f.includes('hidden_fee'), t + ' => ' + f.join());
  }
  // a fee that is named with its amount, or that depends on the payment method you pick, is not hidden
  assert.ok(!codes(page('en', 'Prices. A processing fee of 2.50 EUR is included in the total.')).includes('hidden_fee'));
});

// ---------------------------------------------------------------------------------------------------------------
// Autoplay switch as a plain button: "Autoplay is on" is a visible switch (no finding: it opens no card), a cancel button is a way out
// ---------------------------------------------------------------------------------------------------------------
test('autoplay button: a visible "is on" switch with an end-screen cancel gives no autoplay finding', () => {
  const s = page('en', 'Harbour lights, part 2. Next episode starts in 5 seconds.', [btn('Autoplay is on'), btn('Cancel autoplay'), btn('Play now')]);
  assert.ok(!codes(s).includes('autoplay'));
  // the same button, switched off, gives no autoplay finding at all
  assert.ok(!codes(page('en', 'Harbour lights, part 2. Next episode starts in 5 seconds.', [btn('Autoplay is off'), btn('Play now')])).includes('autoplay'));
});

test('autoplay button: Dutch "Automatisch afspelen staat aan" with a cancel button gives no autoplay finding', () => {
  const s = page('nl', 'Haven in het licht, deel 2. De volgende aflevering begint over 5 seconden.', [btn('Automatisch afspelen staat aan'), btn('Automatisch afspelen annuleren')]);
  assert.ok(!codes(s).includes('autoplay'));
});

test('autoplay text without a switch stays a full warning', () => {
  const s = page('en', 'The next episode starts in 5 seconds.', []);
  const af = run(s).findings.filter((f) => f.code === 'autoplay');
  assert.equal(af.length, 1);
  assert.equal(af[0].severity, 2);
});
