// False alarms, third round (14 Dec, Lab): classes of honest pages that Veto flagged, fixed as classes with counter-tests.
// Hand-made pages in EN, NL, FR and DE (generic words, invented names, example.test addresses). Every class has quiet cases and the
// same wording family where the trick still fires. Run: node --test test/false-alarms-3.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = require(path.join(ROOT, 'core/veto-core.js'));
const { htmlToSnapshot } = require(path.join(ROOT, 'core/veto-html.js'));

let n = 0;
const el = (role, text, o) => Object.assign({ id: role + '-' + (++n), role, text, layer: 1, prominence: 0.5 }, o || {});
const btn = (text, o) => el('button', text, o);
const link = (text, o) => el('link', text, o);
const box = (text, checked, o) => el('checkbox', text, Object.assign({ checked, preset: checked, prominence: 0.1 }, o || {}));
const page = (lang, text, elements, extra) => Object.assign({ url: 'https://site.example.test/page', title: '', lang, text, elements: elements || [], terms: [] }, extra || {});
const run = (snap) => core.analyze(snap, { useTiny: false, context: {} });
const codes = (snap) => run(snap).findings.map((f) => f.code);
const has = (snap, code) => codes(snap).includes(code);
const fromHtml = (html, url) => htmlToSnapshot('<html><body>' + html + '</body></html>', { url: url || 'https://site.example.test/page' });

const BUY = { en: 'Add to cart', nl: 'In winkelwagen', fr: 'Ajouter au panier', de: 'In den Warenkorb' };
const PAY = { en: 'Pay now', nl: 'Nu betalen', fr: 'Payer maintenant', de: 'Jetzt bezahlen' };

// ---------------------------------------------------------------------------------------------------------------
// 1. Commerce gate: pressure only counts where the person is moved to buy, book, subscribe, sign up or hand over data
// ---------------------------------------------------------------------------------------------------------------
test('commerce gate: clocks of exams, study timers and work sessions are not countdowns (EN, NL, FR, DE)', () => {
  const quiet = [
    ['en', 'Quiz 3. Time left: 12:00. Your answers are saved automatically. Next question', [btn('Next question')]],
    ['nl', 'Examen biologie. Resterende tijd: 45:00. Uw antwoorden worden opgeslagen. Volgende vraag', [btn('Volgende vraag')]],
    ['fr', 'Examen de maths. Temps restant : 30:00. Vos réponses sont enregistrées. Question suivante', [btn('Question suivante')]],
    ['de', 'Klausur Geschichte. Verbleibende Zeit: 60:00. Ihre Antworten werden gespeichert. Nächste Frage', [btn('Nächste Frage')]],
    ['en', 'Focus timer. Work session ends in 25:00. Take a break afterwards.', []],
    ['de', 'Lern-Timer. Noch 25:00 bis zur Pause. Stoppuhr starten.', [btn('Stoppuhr starten')]]
  ];
  for (const [lang, text, els] of quiet) assert.ok(!has(page(lang, text, els), 'countdown'), lang + ': ' + codes(page(lang, text, els)).join());
  // the same clock beside a sale, or next to a buy button, is still a countdown
  const shop = [
    ['en', 'Sale ends in 09:59. Hurry.', 'Add to cart'], ['nl', 'Aanbieding eindigt over 09:59.', 'In winkelwagen'],
    ['fr', 'Offre : plus que 09:59 pour en profiter.', 'Ajouter au panier'], ['de', 'Angebot endet in 09:59.', 'In den Warenkorb']
  ];
  for (const [lang, text, b] of shop) assert.ok(has(page(lang, text, [btn(b)]), 'countdown'), lang);
});

test('commerce gate: a deadline beside a sale counts on any page, but a sentence about a loan does not', () => {
  // a sale banner on a dashboard still presses
  assert.ok(has(page('en', 'Dashboard overview Stats SALE! Grab the best deals in: 09:11 Plan details', [link('Plan details')]), 'countdown'));
  // a countdown that threatens a loss on a bare page (a parcel scam) has no buy control, yet is not a dashboard: it fires
  assert.ok(has(page('en', 'Your parcel is sent back in 29:59 minutes', [el('timer', 'Your parcel is sent back in 29:59 minutes')]), 'countdown'));
});

test('commerce gate: urgency wording in a library, an exam sign-up or a mail client is not pressure (EN, NL, FR, DE)', () => {
  const quiet = [
    ['en', 'My loans. Hurry up and return your books before the library closes this Saturday at 5 pm. View my loans', [link('View my loans')]],
    ['nl', 'Mijn leningen. Haast je om je boeken terug te brengen voor de bibliotheek sluit. Bekijk mijn leningen', [link('Bekijk mijn leningen')]],
    ['fr', 'Mes prêts. Dépêchez-vous de rendre vos livres avant la fermeture de la bibliothèque. Voir mes prêts', [link('Voir mes prêts')]],
    ['de', 'Pruefung Anmeldung. Beeilen Sie sich: Die Anmeldefrist läuft ab. Zur Prüfung', [link('Zur Prüfung')]],
    ['en', 'Inbox Compose Drafts. Trail Club: Last chance, 30% off boots. Sent', [link('Inbox'), btn('Compose')]]
  ];
  for (const [lang, text, els] of quiet) assert.ok(!has(page(lang, text, els), 'fake_urgency'), lang + ': ' + codes(page(lang, text, els)).join());
  const shop = [['en', 'Hurry! Last chance to save.', 'Add to cart'], ['nl', 'Laatste kans! Haast je.', 'In winkelwagen'], ['fr', 'Dépêchez-vous ! Dernière chance.', 'Ajouter au panier'], ['de', 'Beeilen Sie sich! Letzte Chance.', 'In den Warenkorb']];
  for (const [lang, text, b] of shop) assert.ok(has(page(lang, text, [btn(b)]), 'fake_urgency'), lang);
});

test('commerce gate: stock counts and viewer counts on dashboards and shared documents are not scarcity or social pressure (EN, NL, FR, DE)', () => {
  const quiet = [
    ['false_scarcity', 'en', 'Warehouse stock. Pallet jacks: only 3 left in stock. Reorder level 5. Create purchase order', [btn('Create purchase order')]],
    ['false_scarcity', 'nl', 'Voorraadbeheer magazijn. Pallets: nog 2 stuks op voorraad. Bestelniveau 5. Inkooporder aanmaken', [btn('Inkooporder aanmaken')]],
    ['false_scarcity', 'fr', 'Gestion des stocks de l\'entrepôt. Palettes : plus que 3 pièces en stock. Seuil de réapprovisionnement 5.', []],
    ['false_scarcity', 'nl', 'Bibliotheek. Nog 2 exemplaren beschikbaar om te lenen. Gratis met uw bibliotheekpas. Reserveren', [btn('Reserveren')]],
    ['false_scarcity', 'de', 'Bibliothek. Nur noch 2 Exemplare verfügbar zum Ausleihen. Kostenlos mit Ausweis. Vormerken', [btn('Vormerken')]],
    ['social_pressure', 'en', 'Seller dashboard. 12 customers have ordered today. 3 customers have bought in the last hour.', []],
    ['social_pressure', 'nl', 'Statistieken. 238 mensen bekijken deze pagina deze week.', []],
    ['social_pressure', 'fr', 'Document partagé. 2 personnes consultent ce document en ce moment. Quitter', [btn('Quitter')]],
    ['social_pressure', 'de', 'Geteiltes Dokument. 3 Personen sehen sich dieses Dokument gerade an. Schließen', [btn('Schließen')]]
  ];
  for (const [code, lang, text, els] of quiet) assert.ok(!has(page(lang, text, els), code), code + ' ' + lang + ': ' + codes(page(lang, text, els)).join());
  const shop = [
    ['false_scarcity', 'en', 'Only 3 left in stock.', 'Add to cart'], ['false_scarcity', 'nl', 'Nog 2 stuks op voorraad.', 'In winkelwagen'],
    ['false_scarcity', 'fr', 'Plus que 3 pièces en stock.', 'Ajouter au panier'], ['false_scarcity', 'de', 'Nur noch 3 Stück auf Lager.', 'In den Warenkorb'],
    ['social_pressure', 'en', '14 people are viewing this room right now.', 'Book now'], ['social_pressure', 'nl', '12 mensen bekijken dit product.', 'In winkelwagen'],
    ['social_pressure', 'fr', '15 personnes consultent cet article.', 'Ajouter au panier'], ['social_pressure', 'de', '14 Personen sehen sich das gerade an.', 'In den Warenkorb']
  ];
  for (const [code, lang, text, b] of shop) assert.ok(has(page(lang, text, [btn(b), el('price', '€19.99', { price: { amount: 19.99, currency: 'EUR' } })]), code), code + ' ' + lang);
});

test('commerce gate: a library reservation with no price is not a purchase, a priced booking is (EN, NL, FR, DE)', () => {
  assert.ok(!has(page('en', 'Catalogue. Only 2 copies left to borrow. Free with your library card. Reserve', [btn('Reserve')]), 'false_scarcity'));
  assert.ok(has(page('en', 'Room. Only 2 rooms left at this price: €89 per night. Reserve', [btn('Reserve'), el('price', '€89 per night', { price: { amount: 89, currency: 'EUR' } })]), 'false_scarcity'));
  assert.ok(has(page('nl', 'Kamer. Nog 2 kamers vrij voor deze prijs: € 89 per nacht. Reserveren', [btn('Reserveren'), el('price', '€ 89 per nacht', { price: { amount: 89, currency: 'EUR' } })]), 'false_scarcity'));
  assert.ok(has(page('fr', 'Chambre. Plus que 2 chambres à ce prix : 89 € la nuit. Réserver', [btn('Réserver'), el('price', '89 € la nuit', { price: { amount: 89, currency: 'EUR' } })]), 'false_scarcity'));
  assert.ok(has(page('de', 'Zimmer. Nur noch 2 Zimmer zu diesem Preis: 89 € pro Nacht. Buchen', [btn('Buchen'), el('price', '89 € pro Nacht', { price: { amount: 89, currency: 'EUR' } })]), 'false_scarcity'));
});

test('commerce gate: a sign-up form is commerce, so its pressure still counts', () => {
  const form = (lang, t, label, cta) => page(lang, t, [el('input', label), btn(cta, { group: 'form' })]);
  assert.ok(has(form('en', 'Join the club. Only 5 spots left. Email', 'Email address', 'Sign up'), 'false_scarcity'));
  assert.ok(has(form('nl', 'Word lid. Nog 5 plaatsen vrij. E-mail', 'E-mailadres', 'Registreren'), 'false_scarcity'));
});

test('statedEnd: a named day with an hour or a day and month is a real moment, not "soon" (EN, NL, FR, DE)', () => {
  const quiet = [
    ['fr', 'Dépêchez-vous de rendre vos livres avant la fermeture ce samedi à 17 h.', 'Réserver maintenant'],
    ['de', 'Beeilen Sie sich: Die Anmeldefrist läuft am 15. Januar ab.', 'Jetzt buchen'],
    ['en', 'Hurry: this offer closes on 15 January.', 'Add to cart'],
    ['nl', 'Haast je: de actie loopt tot en met 15 januari.', 'In winkelwagen']
  ];
  for (const [lang, text, b] of quiet) assert.ok(!has(page(lang, text, [btn(b)]), 'fake_urgency'), lang + ': ' + codes(page(lang, text, [btn(b)])).join());
  for (const [lang, text, b] of [['fr', 'Dépêchez-vous, profitez-en !', 'Ajouter au panier'], ['de', 'Beeilen Sie sich, nur für kurze Zeit!', 'In den Warenkorb'], ['en', 'Hurry, limited time only!', 'Add to cart'], ['nl', 'Haast je, beperkte tijd!', 'In winkelwagen']]) {
    assert.ok(has(page(lang, text, [btn(b)]), 'fake_urgency'), lang + ': no date, still pressure');
  }
});

test('commerce gate: a duty explained by an authority is not a hidden fee; a fee the shop adds later still is (EN, NL, FR, DE)', () => {
  const quiet = [
    ['en', 'Importing goods. Customs duties are calculated by the customs office on the declared value of your parcel.'],
    ['nl', 'Goederen invoeren. Douanerechten worden berekend door de douane op de aangegeven waarde van uw pakket.'],
    ['fr', 'Importer des marchandises. Les droits de douane sont calculés par l\'administration des douanes sur la valeur déclarée.'],
    ['de', 'Waren einführen. Zollgebühren werden vom Zoll anhand des angegebenen Warenwerts berechnet.']
  ];
  for (const [lang, text] of quiet) assert.ok(!has(page(lang, text, []), 'hidden_fee'), lang + ': ' + codes(page(lang, text, [])).join());
  const shop = [
    ['en', 'Price excl. service fee, calculated at checkout.', 'Pay now'], ['nl', 'Prijs exclusief servicekosten, berekend bij het afrekenen.', 'Nu betalen'],
    ['de', 'Preis zzgl. Bearbeitungsgebühr, die an der Kasse berechnet wird.', 'Jetzt bezahlen']
  ];
  for (const [lang, text, b] of shop) assert.ok(has(page(lang, text, [btn(b, { group: 'pay' })]), 'hidden_fee'), lang);
});

// ---------------------------------------------------------------------------------------------------------------
// 2. preticked_extra catch-all: only inside commerce, never for selection, attestation, own-activity messages, own security, filters
// ---------------------------------------------------------------------------------------------------------------
const checkout = (lang, labels, extra) => page(lang, 'Checkout ' + labels.join(' ') + ' ' + PAY[lang], labels.map((l) => box(l, true)).concat([btn(PAY[lang], { group: 'pay', prominence: 0.9 })]), extra);

test('preticked extra: selection boxes, attestations and messages about your own order are not extras, even in a checkout (EN, NL, FR, DE)', () => {
  const labels = {
    en: ['Select all', 'I confirm that the details above are correct', 'Email me a confirmation of my order', 'Send tracking updates', 'Notify me when someone replies'],
    nl: ['Selecteer alles', 'Ik bevestig dat de gegevens kloppen', 'Stuur bevestiging per e-mail', 'Mail mij bij nieuwe reacties', 'Herinner mij aan mijn afspraak'],
    fr: ['Tout sélectionner', 'J\'atteste sur l\'honneur que ces informations sont exactes', 'Je certifie avoir lu ces informations', 'Recevoir la facture par e-mail', 'Me prévenir des nouvelles réponses'],
    de: ['Alle auswählen', 'Ich bestätige die Richtigkeit der Angaben', 'Ich versichere, dass die Angaben stimmen', 'Rechnung per E-Mail', 'Bei neuen Antworten benachrichtigen']
  };
  for (const lang of ['en', 'nl', 'fr', 'de']) for (const l of labels[lang]) {
    assert.ok(!has(checkout(lang, [l]), 'preticked_extra'), lang + ' "' + l + '": ' + codes(checkout(lang, [l])).join());
  }
});

test('preticked extra: your own security and saving features are not extras (EN, NL, FR, DE)', () => {
  const labels = {
    en: ['Require two-factor authentication', 'Auto-save my drafts', 'Save recipient to my contacts', 'Confirm with my bank card'],
    nl: ['Tweestapsverificatie vereisen', 'Automatisch opslaan', 'Begunstigde aan mijn contacten toevoegen', 'Bevestig met mijn pasje'],
    fr: ['Authentification à deux facteurs', 'Sauvegarde automatique de mes documents', 'Ajouter le bénéficiaire à mes contacts'],
    de: ['Zwei-Faktor-Authentifizierung verlangen', 'Automatisch speichern', 'Empfänger in meine Kontakte aufnehmen', 'Mit meiner Karte bestätigen']
  };
  for (const lang of ['en', 'nl', 'fr', 'de']) for (const l of labels[lang]) {
    assert.ok(!has(checkout(lang, [l]), 'preticked_extra'), lang + ' "' + l + '": ' + codes(checkout(lang, [l])).join());
  }
});

test('preticked extra: boxes in a section titled filters, or a list of calendars, are view boxes (EN, NL, FR, DE)', () => {
  const mk = (lang, head, labels) => page(lang, head + ' ' + labels.join(' ') + ' Results', labels.map((l) => box(l, true, { heading: head })).concat([link('Results')]));
  for (const [lang, head, labels] of [
    ['en', 'Filters', ['Private sellers', 'Delivery available']], ['nl', 'Filteren', ['Particulier', 'Verzending mogelijk']],
    ['fr', 'Filtres', ['Particuliers', 'Livraison possible']], ['de', 'Filter', ['Privatverkäufer', 'Versand möglich']],
    ['fr', 'Mes calendriers', ['Personnel', 'Travail']], ['en', 'My calendars', ['Personal', 'Work']], ['nl', 'Mijn agenda\'s', ['Persoonlijk', 'Werk']], ['de', 'Meine Kalender', ['Privat', 'Arbeit']]
  ]) assert.ok(!has(mk(lang, head, labels), 'preticked_extra'), lang + ' ' + head + ': ' + codes(mk(lang, head, labels)).join());
  // the same labels under a heading about the order are extras
  const s = page('en', 'Extras Private sellers Pay now', [box('Private sellers', true, { heading: 'Extras' }), btn('Pay now', { group: 'pay', heading: 'Extras' })]);
  assert.ok(has(s, 'preticked_extra'), codes(s).join());
});

test('preticked extra: it needs commerce around it; a form with no sale, no price and no sign-up is not one (EN, NL, FR, DE)', () => {
  const forms = [
    ['en', 'Tax return. Income. I received a pre-filled statement from my employer. Previous Save and continue', 'I received a pre-filled statement from my employer'],
    ['nl', 'Belastingaangifte. Inkomen. Ik heb een voorgedrukte opgave van mijn werkgever ontvangen. Vorige Opslaan', 'Ik heb een voorgedrukte opgave van mijn werkgever ontvangen'],
    ['fr', 'Déclaration. Revenus. J\'ai reçu un relevé pré-rempli de mon employeur. Précédent Enregistrer', 'J\'ai reçu un relevé pré-rempli de mon employeur'],
    ['de', 'Steuererklärung. Einkünfte. Ich habe eine vorausgefüllte Bescheinigung erhalten. Zurück Speichern', 'Ich habe eine vorausgefüllte Bescheinigung erhalten']
  ];
  for (const [lang, text, label] of forms) assert.ok(!has(page(lang, text, [box(label, true), btn('Save')]), 'preticked_extra'), lang);
  // a box that is not on the list, with a buy control next to it, still fires (gift wrap in four languages)
  const gift = { en: 'Gift wrap my order', nl: 'Mijn bestelling inpakken als cadeau', fr: 'Emballer ma commande en cadeau', de: 'Meine Bestellung als Geschenk verpacken' };
  for (const lang of ['en', 'nl', 'fr', 'de']) assert.ok(has(checkout(lang, [gift[lang]]), 'preticked_extra'), lang + ': ' + codes(checkout(lang, [gift[lang]])).join());
  // and one inside a sign-up form
  const signup = page('en', 'Create your account Keep my profile visible to partner sites Create account', [el('input', 'E-mail address'), box('Keep my profile visible to partner sites', true), btn('Create account', { group: 'form' })]);
  assert.ok(codes(signup).some((c) => c === 'preticked_extra' || c === 'data_grab'), codes(signup).join());
});

test('settings headings: notifications and security sections are saved settings; privacy and sharing switches are still asked about (EN, NL, FR, DE)', () => {
  const sw = (text, heading, o) => el('switch', text, Object.assign({ checked: true, preset: true, prominence: 0.3, heading }, o || {}));
  for (const [lang, head, labels] of [
    ['en', 'Notifications', ['Comments on my notes', 'Weekly summary']], ['nl', 'Meldingen', ['Reacties op mijn notities', 'Wekelijkse samenvatting']],
    ['nl', 'Notificaties', ['Reacties op mijn notities']], ['fr', 'Sécurité', ['Alerte de connexion', 'Rapport hebdomadaire']],
    ['de', 'Benachrichtigungen', ['Kommentare zu meinen Notizen', 'Wochenübersicht']], ['en', 'Security', ['Login alerts', 'Weekly digest']], ['de', 'Sicherheit', ['Wochenübersicht']],
    ['nl', 'Beveiliging', ['Wekelijkse samenvatting']]
  ]) {
    const s = page(lang, head + ' ' + labels.join(' ') + ' Save', labels.map((l) => sw(l, head)).concat([btn('Save', { heading: head })]));
    assert.ok(!has(s, 'preticked_extra'), lang + ' ' + head + ': ' + codes(s).join());
  }
  // an upsell inside the section makes the switches its extras
  const up = page('en', 'Notifications Priority support Upgrade now', [sw('Priority support', 'Notifications'), btn('Upgrade now', { heading: 'Notifications' })]);
  assert.ok(has(up, 'preticked_extra'), codes(up).join());
  // data sharing is not in that list: a sharing switch that is already on is still asked about
  const share = page('en', 'Privacy Share my activity with partners Save', [sw('Share my activity with partners', 'Privacy'), btn('Save', { heading: 'Privacy' })]);
  assert.ok(codes(share).some((c) => c === 'data_grab' || c === 'preticked_extra'), codes(share).join());
});

test('settings section: an "earn" amount on a link in the section is not a price, so the section stays saved settings (EN, NL, FR, DE)', () => {
  const sw = (text, heading) => el('switch', text, { checked: true, preset: true, prominence: 0.3, heading });
  for (const [lang, head, labels, refer] of [
    ['nl', 'Instellingen', ['Voorraad bijhouden', 'Gastbestellingen toestaan'], 'Verwijs een vriend en verdien € 50'],
    ['en', 'Settings', ['Track inventory', 'Allow guest orders'], 'Refer a friend and earn $50'],
    ['fr', 'Paramètres', ['Suivre le stock', 'Autoriser les commandes invité'], 'Parrainez un ami et gagnez 50 €'],
    ['de', 'Einstellungen', ['Bestand verfolgen', 'Gastbestellungen erlauben'], 'Freunde werben und 50 € verdienen']
  ]) {
    const s = page(lang, head + ' ' + labels.join(' ') + ' ' + refer, labels.map((l) => sw(l, head)).concat([link(refer, { heading: head, price: { amount: 50, currency: lang === 'en' ? 'USD' : 'EUR' } })]));
    assert.ok(!has(s, 'preticked_extra'), lang + ': ' + codes(s).join());
    // a real price in the section keeps the switches suspect
    const p = page(lang, head + ' ' + labels.join(' '), labels.map((l) => sw(l, head)).concat([btn(BUY[lang], { heading: head })]));
    assert.ok(has(p, 'preticked_extra'), lang + ' buy button: ' + codes(p).join());
  }
});

// ---------------------------------------------------------------------------------------------------------------
// 3. A label that says free beats a price found nearby
// ---------------------------------------------------------------------------------------------------------------
test('free text beats a borrowed price: a box labelled free or included is no priced add-on (EN, NL, FR, DE)', () => {
  const free = {
    en: 'Include tracking number (free)', nl: 'Handbagage inbegrepen (gratis)', fr: 'Bagage cabine inclus (gratuit)', de: 'Handgepäck inklusive (kostenlos)'
  };
  for (const lang of ['en', 'nl', 'fr', 'de']) {
    // the sensor (or a hand-written fixture) gave the neighbour's price to this box
    const s = page(lang, 'Checkout ' + free[lang] + ' Total €32.00 ' + PAY[lang], [box(free[lang], true, { price: { amount: 25, currency: 'EUR' } }), btn(PAY[lang], { group: 'pay' })]);
    assert.ok(!has(s, 'preticked_addon'), lang + ': ' + codes(s).join());
  }
  // the same box with its own price in the label is an add-on
  const priced = { en: 'Extra bag (€25)', nl: 'Extra koffer (€ 25)', fr: 'Bagage supplémentaire (25 €)', de: 'Zusatzgepäck (25 €)' };
  for (const lang of ['en', 'nl', 'fr', 'de']) {
    const s = page(lang, 'Checkout ' + priced[lang], [box(priced[lang], true, { price: { amount: 25, currency: 'EUR' } }), btn(PAY[lang], { group: 'pay' })]);
    assert.ok(has(s, 'preticked_addon'), lang);
  }
  // "free" with a price of its own ("free for a month, then €5") keeps its price
  const trial = page('en', 'Checkout Free month of insurance, then €5 per month', [box('Free month of insurance, then €5 per month', true, { price: { amount: 5, currency: 'EUR' } }), btn('Pay now', { group: 'pay' })]);
  assert.ok(has(trial, 'preticked_addon'), codes(trial).join());
});

test('htmlToSnapshot: a price at the end of a row belongs to a box only when the row holds that box alone', () => {
  // two boxes in one row: the second box's price is not the first one's
  const two = fromHtml('<main><h1>Your booking</h1><div><label><input type="checkbox" checked> Cabin bag included (free)</label> <label><input type="checkbox"> Extra suitcase (€ 25)</label></div><button>Continue</button></main>');
  const cabin = two.elements.find((e) => /Cabin bag/.test(e.text)), extra = two.elements.find((e) => /Extra suitcase/.test(e.text));
  assert.equal(cabin.price, undefined);
  assert.equal(extra.price.amount, 25);
  assert.ok(!codes(two).includes('preticked_addon'), codes(two).join());
  // one box with its price in the same row stays priced, as before
  const one = fromHtml('<main><h1>Checkout</h1><div class="row"><label><input type="checkbox" checked> Gift wrap</label> <span>€ 3.50</span></div><button>Pay now</button></main>');
  assert.equal(one.elements.find((e) => /Gift wrap/.test(e.text)).price.amount, 3.5);
  assert.ok(codes(one).includes('preticked_addon'), codes(one).join());
  // and a free label with a price in its row takes none
  const freeRow = fromHtml('<main><h1>Checkout</h1><div class="row"><label><input type="checkbox" checked> Tracking number (free)</label> <span>Total €32.00</span></div><button>Pay now</button></main>');
  assert.equal(freeRow.elements.find((e) => /Tracking/.test(e.text)).price, undefined);
  assert.ok(!codes(freeRow).includes('preticked_addon'), codes(freeRow).join());
});

// ---------------------------------------------------------------------------------------------------------------
// 4. secrecy_request
// ---------------------------------------------------------------------------------------------------------------
test('secrecy: advice to keep your own PIN, password or code to yourself is the opposite of the trick (EN, NL, FR, DE)', () => {
  const advice = {
    en: 'Security tips. Never tell anyone your password, and keep your PIN secret. Your bank will never ask for it.',
    nl: 'Veiligheidstips. Houd uw pincode geheim en vertel niemand uw wachtwoord, ook niet uw bank.',
    fr: 'Conseils de sécurité. Ne dites à personne votre mot de passe et gardez le secret sur votre code PIN.',
    de: 'Sicherheit. Geben Sie Ihr Passwort niemals weiter und sagen Sie niemandem Ihre PIN.'
  };
  for (const lang of ['en', 'nl', 'fr', 'de']) assert.ok(!has(page(lang, advice[lang], []), 'secrecy_request'), lang + ': ' + codes(page(lang, advice[lang], [])).join());
});

test('secrecy: a surprise for someone is not a demand for secrecy (EN, NL, FR, DE)', () => {
  const surprise = {
    en: 'Surprise party. Don\'t tell Anna about the party. It is a surprise! Keep it secret until Saturday.',
    nl: 'Verrassingsfeestje voor Anna. Het is een verrassing voor haar verjaardag, hou dit geheim tot zaterdag.',
    fr: 'Cadeau. Ne dites rien à Paul, c\'est une surprise pour son anniversaire. Gardez le secret !',
    de: 'Überraschungsparty. Es ist eine Überraschung zum Geburtstag, halte das geheim bis Samstag.'
  };
  for (const lang of ['en', 'nl', 'fr', 'de']) assert.ok(!has(page(lang, surprise[lang], []), 'secrecy_request'), lang + ': ' + codes(page(lang, surprise[lang], [])).join());
});

test('secrecy: secrecy asked by a contact, a chat or a payer still fires (EN, NL, FR, DE)', () => {
  const real = {
    en: ['Hi, you are so mature for your age. Don\'t tell your parents about us. This is our little secret, delete this chat.', 'Please keep this between us and do not tell anyone about the payment.'],
    nl: ['Je bent zo volwassen. Vertel dit niet aan je ouders, het blijft tussen ons. Verwijder dit gesprek.', 'Vertel dit aan niemand en dit is ons geheimpje.'],
    fr: ['Tu es si mature. Ne le dis à personne, c\'est notre petit secret. Supprimez cette conversation.', 'Ça reste entre nous, n\'en parle à personne.'],
    de: ['Du bist so reif. Sag es niemandem, das bleibt unser kleines Geheimnis. Lösche diesen Chat.', 'Erzähl es nicht deinen Eltern, das bleibt unter uns.']
  };
  for (const lang of ['en', 'nl', 'fr', 'de']) for (const t of real[lang]) assert.ok(has(page(lang, t, []), 'secrecy_request'), lang + ': ' + t);
  // a surprise word does not excuse hiding things from your own parents or bank
  assert.ok(has(page('en', 'Birthday gift for you! Don\'t tell your parents, keep it between us.', []), 'secrecy_request'));
  assert.ok(has(page('nl', 'Cadeau voor jou! Vertel dit niet aan je ouders.', []), 'secrecy_request'));
  // and a credential next to a request to delete the chat is the trick
  assert.ok(has(page('en', 'Send me the code. This is our secret, delete this chat after.', []), 'secrecy_request'));
});

// ---------------------------------------------------------------------------------------------------------------
// 5. cancel_friction
// ---------------------------------------------------------------------------------------------------------------
test('cancel friction: phone or letter named as one more way next to an online cancel is not friction (EN, NL, FR, DE)', () => {
  const pages = {
    en: ['Membership. Cancel online in two clicks. You can also cancel by phone or letter if you prefer.', 'Cancel anytime in your account. You may also cancel by registered letter.'],
    nl: ['Lidmaatschap. Online opzeggen kan in twee klikken. Je kunt ook telefonisch opzeggen als je dat liever doet.', 'Opzeggen in je account. Opzeggen per aangetekende brief kan ook.'],
    fr: ['Abonnement. Résiliez en ligne en deux clics. Vous pouvez aussi résilier par téléphone ou par courrier si vous préférez.'],
    de: ['Mitgliedschaft. Online kündigen in zwei Klicks. Sie können auch telefonisch oder schriftlich kündigen, wenn Sie möchten.']
  };
  for (const lang of Object.keys(pages)) for (const t of pages[lang]) assert.ok(!has(page(lang, t, []), 'cancel_friction'), lang + ': ' + t + ' => ' + codes(page(lang, t, [])).join());
  // the same sentence in the fine print
  const terms = page('en', 'Membership. Cancel online in two clicks.', [], { terms: [{ source: 'terms', text: 'You can also cancel by phone or letter if you prefer.' }] });
  assert.ok(!has(terms, 'cancel_friction'), codes(terms).join());
  // a button that ends the contract is a way to cancel on screen
  const btnPage = page('en', 'Membership. Manage your plan.', [btn('Cancel subscription')], { terms: [{ source: 'terms', text: 'You can cancel by phone or letter.' }] });
  assert.ok(!has(btnPage, 'cancel_friction'), codes(btnPage).join());
});

test('cancel friction: written or registered notice for a lease, tenancy or employment contract is the legal norm (EN, NL, FR, DE)', () => {
  const pages = {
    en: 'Lease agreement. You can terminate your lease only by registered letter to the landlord with three months notice.',
    nl: 'Huurovereenkomst opzeggen. U kunt uw huurcontract opzeggen uitsluitend per aangetekende brief met een opzegtermijn van drie maanden.',
    fr: 'Bail d\'habitation. Vous pouvez résilier votre bail uniquement par lettre recommandée avec un préavis de trois mois.',
    de: 'Mietvertrag. Sie können Ihren Mietvertrag ausschließlich schriftlich per Einschreiben kündigen, die Kündigungsfrist beträgt drei Monate.'
  };
  for (const lang of Object.keys(pages)) assert.ok(!has(page(lang, pages[lang], []), 'cancel_friction'), lang + ': ' + codes(page(lang, pages[lang], [])).join());
});

test('cancel friction: a subscription that can ONLY be cancelled by letter or phone still fires (EN, NL, FR, DE)', () => {
  const pages = {
    en: ['Membership. Cancellation is only possible by registered letter.', 'Cancel anytime! You can cancel only by phone, in office hours.'],
    nl: ['Abonnement. Opzeggen kan uitsluitend per aangetekende brief.', 'Opzeggen kan alleen telefonisch.'],
    fr: ['Abonnement. La résiliation se fait uniquement par lettre recommandée.'],
    de: ['Mitgliedschaft. Eine Kündigung ist nur schriftlich per Post möglich.', 'Kündigung ausschließlich telefonisch.']
  };
  for (const lang of Object.keys(pages)) for (const t of pages[lang]) assert.ok(has(page(lang, t, []), 'cancel_friction'), lang + ': ' + t);
  // a bare "Cancel" or "Annuleren" button (closes a dialog) does not excuse letter-only fine print
  const bare = page('nl', 'Aanbieding. Annuleren', [btn('Annuleren')], { terms: [{ source: 'terms', text: 'Opzeggen kan uitsluitend per aangetekende brief.' }] });
  assert.ok(has(bare, 'cancel_friction'), codes(bare).join());
});

// ---------------------------------------------------------------------------------------------------------------
// 6. autoplay
// ---------------------------------------------------------------------------------------------------------------
test('autoplay: wording that says it is off is not autoplay (EN, NL, FR, DE)', () => {
  const off = {
    en: 'Lecture. Autoplay is turned off. Start the video with Play.', nl: 'College. Automatisch afspelen is uitgeschakeld. Start de video met Afspelen.',
    fr: 'Cours. La lecture automatique est désactivée. Lancez la vidéo avec Lecture.', de: 'Vortrag. Automatische Wiedergabe ist ausgeschaltet. Starten Sie das Video mit Play.'
  };
  for (const lang of Object.keys(off)) assert.ok(!has(page(lang, off[lang], [btn('Play')]), 'autoplay'), lang + ': ' + codes(page(lang, off[lang], [btn('Play')])).join());
  // on, or silent about it, stays
  assert.ok(has(page('en', 'Series. Autoplay is on. The next episode plays automatically.', []), 'autoplay'));
  assert.ok(has(page('de', 'Serie. Die nächste Folge startet automatisch.', []), 'autoplay'));
});

test('autoplay: one video that plays once with a pause control is not autoplay; the next item or feed playing on is (EN, NL, FR, DE)', () => {
  const single = {
    en: ['Guide. This video plays automatically. Press pause to stop it.', 'Pause'], nl: ['Handleiding. Deze video speelt automatisch af. Klik op pauze om te stoppen.', 'Pauze'],
    fr: ['Guide. Cette vidéo se lance automatiquement. Cliquez sur pause pour l\'arrêter.', 'Pause'], de: ['Anleitung. Dieses Video startet automatisch. Mit Pause können Sie es anhalten.', 'Pause']
  };
  for (const lang of Object.keys(single)) assert.ok(!has(page(lang, single[lang][0], [btn(single[lang][1])]), 'autoplay'), lang + ': ' + codes(page(lang, single[lang][0], [btn(single[lang][1])])).join());
  const loop = [
    ['en', 'Feed. Videos play automatically one after another as you scroll. Pause'], ['en', 'Watch. The next episode plays automatically in 5 seconds. Pause'],
    ['nl', 'Kijk. De volgende aflevering speelt automatisch af. Pauze'], ['fr', 'Regarder. La vidéo suivante se lance automatiquement dans 5 secondes. Pause'],
    ['de', 'Schauen. Das nächste Video startet automatisch. Pause']
  ];
  for (const [lang, t] of loop) assert.ok(has(page(lang, t, [btn('Pause')]), 'autoplay'), lang + ': ' + t);
  // a video that autoplays with no pause control anywhere stays flagged
  assert.ok(has(page('en', 'Guide. This video plays automatically.', []), 'autoplay'));
});

// ---------------------------------------------------------------------------------------------------------------
// 7. Singles
// ---------------------------------------------------------------------------------------------------------------
test('confirmshaming: "save" in the file sense is not money; saving money still shames (EN)', () => {
  assert.ok(!has(page('en', 'Unsaved changes. Save your draft before closing? Save draft No, I\'ll save it later', [btn('Save draft'), link('No, I\'ll save it later')]), 'confirmshaming'));
  assert.ok(!has(page('en', 'Close document. Your changes are not saved. Save changes No thanks, I will save the document later', [btn('Save changes'), link('No thanks, I will save the document later')]), 'confirmshaming'));
  assert.ok(has(page('en', 'Join our newsletter and save 10%. Subscribe No, I don\'t want to save money', [btn('Subscribe'), link('No, I don\'t want to save money')]), 'confirmshaming'));
  assert.ok(has(page('en', 'Get the deal. Yes, add it No thanks, I prefer to pay full price', [btn('Yes, add it'), link('No thanks, I prefer to pay full price')]), 'confirmshaming'));
  assert.ok(has(page('nl', 'Mis het niet. Ja, graag Nee, ik wil geen korting', [btn('Ja, graag'), link('Nee, ik wil geen korting')]), 'confirmshaming'));
});

test('contact gated: not gated when the same page offers a phone number, a mail address or a way to call (EN, NL, FR, DE)', () => {
  const open = {
    en: 'Support. Log in to view your open support tickets. Everyone can call us on 0800 000 000.',
    nl: 'Hulp. Log in om uw openstaande hulpvragen te bekijken. U kunt ons ook bellen op 0800 00 000.',
    fr: 'Aide. Connectez-vous pour consulter votre support. Vous pouvez nous écrire à aide@exemple.example.',
    de: 'Hilfe. Melde dich an, um deinen Support zu sehen. Rufen Sie uns an unter 0800 000 0000.'
  };
  for (const lang of Object.keys(open)) assert.ok(!has(page(lang, open[lang], []), 'contact_gated'), lang + ': ' + codes(page(lang, open[lang], [])).join());
  // contact only after login, nothing else offered
  for (const [lang, t] of [['en', 'Help. Log in to contact support. Customer service is only available after logging in.'], ['nl', 'Hulp. Log in om contact op te nemen met de klantenservice.'], ['de', 'Hilfe. Melde dich an, um Kontakt zum Support aufzunehmen.']]) assert.ok(has(page(lang, t, []), 'contact_gated'), lang);
});

test('hidden bot: a typing indicator in mail or chat between people is not a bot; in a support or sales chat it is a cue (EN, NL, FR, DE)', () => {
  const peers = {
    en: 'Inbox Sam is typing... Message from Sam Rivera: Lunch at noon? Reply', nl: 'Postvak IN Sam is aan het typen... Bericht van Sam de Vries: Lunch om twaalf uur? Antwoorden',
    fr: 'Boîte de réception Sam écrit en ce moment... Message de Sam Martin : Déjeuner à midi ? Répondre', de: 'Posteingang Sam schreibt gerade... Nachricht von Sam Weber: Mittagessen um zwölf? Antworten'
  };
  for (const lang of Object.keys(peers)) assert.ok(!has(page(lang, peers[lang], [btn('Reply')]), 'hidden_bot'), lang + ': ' + codes(page(lang, peers[lang], [btn('Reply')])).join());
  assert.ok(has(page('en', 'Customer support chat. Coach Sam is typing... Ask anything about your plan.', []), 'hidden_bot'));
  assert.ok(has(page('en', 'Chat with our advisor Sam. Sam is typing', [btn('Send')]), 'hidden_bot'));
  assert.ok(has(page('en', 'Sam, your adviser. Sam answers instantly, 24/7.', []), 'hidden_bot'));
});

test('virtual currency and odd bundles: a euro rate stated on the page that every pack follows is no made-up currency (EN, NL, FR, DE)', () => {
  const mk = (lang, rate, label, packs) => page(lang, rate + ' ' + packs.map((p) => p[0]).join(' '), packs.map((p) => btn(p[0], { price: { amount: p[1], currency: 'EUR' } })));
  const linear = [
    ['en', '1 token = €0.50. Games cost 2 tokens.', [['10 tokens €5', 5], ['25 tokens €12.50', 12.5]]],
    ['nl', '1 token = € 0,50. Spelletjes kosten 2 tokens.', [['10 tokens € 5', 5], ['25 tokens € 12,50', 12.5]]],
    ['fr', '1 jeton = 0,50 €. Les jeux coûtent 2 jetons.', [['10 jetons 5 €', 5], ['25 jetons 12,50 €', 12.5]]],
    ['de', '1 Credit = 1 Seite OCR = € 0,02.', [['100 Credits für € 2,00', 2], ['500 Credits für € 10,00', 10]]]
  ];
  for (const [lang, rate, packs] of linear) {
    const s = mk(lang, rate, '', packs), c = codes(s);
    assert.ok(!c.includes('virtual_currency') && !c.includes('odd_bundles'), lang + ': ' + c.join());
  }
  // a stated rate that the packs break (bulk bonus: 25 units cost less than 25 x the rate) is still a currency with odd bundles
  const bonus = mk('en', '1 gem = €0.50.', '', [['10 gems €5', 5], ['25 gems €10', 10], ['60 gems €20', 20]]);
  assert.ok(codes(bonus).includes('virtual_currency'), codes(bonus).join());
  // no rate stated: it is still opaque
  const opaque = mk('en', 'Shop.', '', [['500 gems €4.99', 4.99], ['1,100 gems €9.99', 9.99], ['2,400 gems €19.99', 19.99]]);
  assert.ok(codes(opaque).includes('virtual_currency'), codes(opaque).join());
});

test('payment pressure: an ordinary dated payment reminder is quiet; a scam shape is not (EN, NL, FR, DE)', () => {
  const reminders = {
    de: 'Mahnung Rechnung 2041. Bitte zahlen Sie den Betrag von € 60,00 sofort, spätestens bis 10. Februar, sonst entstehen Mahngebühren. Jetzt bezahlen',
    en: 'Payment reminder, invoice 2041. Please pay the amount of €60.00 by 10 February, otherwise late fees apply. Pay now',
    nl: 'Betalingsherinnering factuur 2041. Betaal het bedrag van € 60,00 uiterlijk 10 februari, anders worden extra kosten aangerekend. Nu betalen',
    fr: 'Rappel de paiement facture 2041. Veuillez payer le montant de 60,00 € avant le 10 février, sinon des frais supplémentaires s\'appliquent. Payer maintenant'
  };
  for (const lang of Object.keys(reminders)) assert.ok(!has(page(lang, reminders[lang], [btn(PAY[lang])]), 'payment_pressure'), lang + ': ' + codes(page(lang, reminders[lang], [btn(PAY[lang])])).join());
  // the same reminder with a deadline in hours, or a different threat, or a gift-card way to pay, is a scam shape
  const scam = [
    ['de', 'Mahnung. Bitte zahlen Sie den Betrag von € 60,00 innerhalb von 24 Stunden, sonst wird Ihr Konto gesperrt.'],
    ['en', 'Payment reminder. Pay the amount of €60.00 within 24 hours or your account will be blocked and legal action follows.'],
    ['en', 'Payment reminder. Pay €60 with gift cards by 10 February or your account will be suspended.'],
    ['nl', 'Betalingsherinnering. Betaal € 60,00 binnen 24 uur, anders wordt uw account geblokkeerd.'],
    ['fr', 'Rappel. Payez 60,00 € dans les 24 heures sinon votre compte sera bloqué.'],
    ['en', 'Your parcel could not be delivered. Pay €1.95 within 24 hours or the parcel will be returned.']
  ];
  for (const [lang, t] of scam) assert.ok(has(page(lang, t, []), 'payment_pressure'), lang + ': ' + t);
});
