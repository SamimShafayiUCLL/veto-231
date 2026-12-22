// Two things a page can hide from a reader: that it is selling at all (its only button says "Try 7 days free"),
// and what a box really allows (its label runs over several lines in a screenshot).
//   node --test test/labels-and-trials.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const core = require(path.join(ROOT, 'core/veto-core.js'));
const { ocr } = require(path.join(ROOT, 'core/veto-ocr.js'));
const { htmlToSnapshot } = require(path.join(ROOT, 'core/veto-html.js'));

const page = (lang, line, button) => core.analyze(htmlToSnapshot('<html lang="' + lang + '"><main><h1>Plan</h1><p>' + line + '</p><button>' + button + '</button></main></html>', { url: 'https://x.example/' })).findings.map((f) => f.code);

/* 1. a trial button is a sale: scarcity and hurry next to it count */
const TRIAL = [
  ['en', 'Only 3 left', 'Try 7 days free'], ['en', 'Only 3 left', 'Try it free for 30 days'], ['en', 'Only 3 left', 'Start my free month'],
  ['nl', 'Nog 3 beschikbaar', '30 dagen gratis proberen'], ['nl', 'Nog 3 beschikbaar', 'Probeer het nu gratis'], ['nl', 'Nog 3 beschikbaar', 'Start je gratis maand'],
  ['fr', 'Plus que 3 disponibles', 'Essayer 30 jours gratuits'], ['fr', 'Plus que 3 disponibles', 'Essayez gratuitement'], ['fr', 'Plus que 3 disponibles', 'Mon premier mois gratuit'],
  ['de', 'Nur noch 3 verfügbar', '7 Tage gratis testen'], ['de', 'Nur noch 3 verfügbar', 'Jetzt kostenlos ausprobieren'], ['de', 'Nur noch 3 verfügbar', 'Ersten Monat kostenlos sichern']
];
for (const [lang, line, button] of TRIAL) test('selling, ' + lang + ': ' + button, () => { assert.ok(page(lang, line, button).includes('false_scarcity')); });

/* a claim about a price is about a sale, whatever the button says */
for (const [lang, line, button] of [['en', 'Only 2 seats left at this price', 'Continue'], ['nl', 'Nog 2 plaatsen aan deze prijs', 'Doorgaan'], ['fr', 'Plus que 2 places à ce prix', 'Continuer'], ['de', 'Nur noch 2 Plätze zu diesem Preis', 'Weiter']])
  test('a count at a price, ' + lang, () => { assert.ok(page(lang, line, button).includes('false_scarcity')); });

/* honest look-alikes: something limited, nothing sold */
const NOT_SELLING = [
  ['en', 'Only 3 attempts left', 'Test yourself'], ['en', 'Only 2 computers available', 'Show the library map'], ['en', 'Only 3 lives left', 'Try again'],
  ['nl', 'Nog 3 leesplekken vrij in de bibliotheek', 'Toon de plattegrond'], ['nl', 'Nog 2 pogingen over', 'Probeer opnieuw'],
  ['fr', 'Plus que 2 places disponibles à la bibliothèque', 'Voir le plan'], ['fr', 'Plus que 2 essais', 'Essayer encore'],
  ['de', 'Nur noch 3 Versuche', 'Noch einmal versuchen'], ['de', 'Nur noch 2 Arbeitsplätze frei in der Bibliothek', 'Lageplan zeigen']
];
for (const [lang, line, button] of NOT_SELLING) test('not selling, ' + lang + ': ' + line + ' / ' + button, () => { assert.ok(!page(lang, line, button).includes('false_scarcity')); });

/* 2. screenshots: the whole label */
function words(lines) {
  const out = [];
  for (const [x, y, h, text] of lines) {
    let cx = x;
    for (const w of text.split(' ')) { const wdt = Math.max(1, Math.round(w.length * 0.55 * h)); out.push({ text: w, bbox: { x0: cx, y0: y, x1: cx + wdt, y1: y + h }, conf: 92 }); cx += wdt + Math.round(0.3 * h); }
  }
  return out;
}
const box = (y, checked) => ({ kind: 'checkbox', box: { x: 32, y: y, w: 34, h: 34 }, checked });
const LABELS = {
  en: ['Yes, the app may share my training and health', 'data with partners for advertising.'],
  nl: ['Ja, de app mag mijn trainings- en gezondheids-', 'gegevens delen met partners voor reclame.'],
  fr: ['Oui, l’appli peut partager mes données de santé', 'avec des partenaires à des fins publicitaires.'],
  de: ['Ja, die App darf meine Gesundheitsdaten an', 'Partner für Werbung weitergeben.']
};
for (const lang of Object.keys(LABELS)) {
  const [a, b] = LABELS[lang];
  const full = [40, 60, 28, 'Lorem ipsum dolor sit amet consectetur elit nu'];   // the column's full width
  const snap = ocr.toSnapshot(words([full, [90, 200, 28, a], [90, 238, 28, b], [250, 340, 34, 'OK']]), { width: 860, height: 600, lang, controls: [box(198, true)] });
  test('a label over two lines is one label, ' + lang, () => {
    const c = snap.elements.filter((e) => e.role === 'checkbox');
    assert.equal(c.length, 1); assert.equal(c[0].text, a + ' ' + b); assert.equal(c[0].checked, true);
    assert.ok(snap.text.includes(c[0].text), 'still a verbatim slice of the page text');
  });
  test('a pre-ticked data box read from a picture is found, ' + lang, () => { assert.ok(core.analyze(snap).findings.some((f) => f.code === 'data_grab')); });
}
test('short options below each other stay separate', () => {
  const snap = ocr.toSnapshot(words([[40, 60, 28, 'How may we contact you about your order'], [90, 200, 28, 'Email'], [90, 238, 28, 'Phone'], [90, 276, 28, 'Letter']]), { width: 780, height: 600, lang: 'en', controls: [box(198, false), box(236, false), box(274, false)] });
  assert.deepEqual(snap.elements.filter((e) => e.role === 'checkbox').map((e) => e.text), ['Email', 'Phone', 'Letter']);
});
test('a smaller explanation under a label is not part of it', () => {
  const snap = ocr.toSnapshot(words([[40, 60, 28, 'Lorem ipsum dolor sit amet consectetur elit nu'], [90, 200, 34, 'Travel insurance'], [90, 246, 20, 'Covers illness, delays and luggage up to 500 euro.']]), { width: 860, height: 600, lang: 'en', controls: [box(200, true)] });
  assert.equal(snap.elements.find((e) => e.role === 'checkbox').text, 'Travel insurance');
});
test('the second half of a sentence is not a button', () => {
  const snap = ocr.toSnapshot(words([[40, 60, 28, 'Lorem ipsum dolor sit amet consectetur elit nu'], [40, 200, 28, 'Is charged monthly and ends with the month when'], [40, 238, 28, 'you cancel']]), { width: 860, height: 600, lang: 'en' });
  assert.ok(!snap.elements.some((e) => e.role === 'button' || e.role === 'link'));
});

/* 3. the way past an offer is not a promise, also when a picture gives it as plain text */
for (const [lang, line] of [['en', 'Continue without a subscription'], ['nl', 'Doorgaan zonder abonnement'], ['fr', 'Continuer sans abonnement'], ['de', 'Ohne Abo weiter']])
  test('no promise in "' + line + '"', () => {
    const r = core.analyze({ url: 'image:x', lang, elements: [{ id: 'a', role: 'text', text: line }, { id: 'b', role: 'text', text: { en: 'The trial automatically turns into a paid yearly plan after 7 days.', nl: 'De proefperiode gaat na 7 dagen automatisch over in een betaald jaarabonnement.', fr: 'Après 7 jours, l’essai se transforme automatiquement en abonnement annuel payant.', de: 'Nach 7 Tagen geht der Test automatisch in ein kostenpflichtiges Jahresabo über.' }[lang] }] });
    assert.equal((r.truthGaps || []).length, 0);
  });
