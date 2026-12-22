// The looser wording of real shops: stock that is "nearly gone", the feed of what others just bought, a clock with its units written out,
// and a no that insults itself. Each is a hint (severity 1), in four languages. The honest neighbours of the same words stay clean.
//   node --test test/shop-wording.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const core = require(path.join(ROOT, 'core/veto-core.js'));
const { htmlToSnapshot } = require(path.join(ROOT, 'core/veto-html.js'));
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const page = (lang, body) => core.analyze(htmlToSnapshot('<html lang="' + lang + '"><body><main><h1>Lamp Orla</h1><p>€39.00</p>' + body + '<button type="button">Add to basket</button></main></body></html>', { trusted: true, url: 'https://shop.example/p' }), { useTiny: false });
const line = (lang, t) => page(lang, '<p>' + esc(t) + '</p>').findings;
const button = (lang, t) => page(lang, '<button type="button">Yes</button><button type="button">' + esc(t) + '</button>').findings;
const PRESSURE = ['false_scarcity', 'social_pressure', 'countdown', 'fake_urgency', 'confirmshaming'];
const pressure = (fs) => fs.filter((f) => PRESSURE.includes(f.code));

const STOCK = {
  en: ['Only a few left of this lamp', 'Fewer than 6 left', 'Low in stock, order today', 'Just 4 pieces in stock', 'Limited quantity available', 'This one sells out quickly', 'Last items in stock'],
  nl: ['Nog maar een paar over', 'Minder dan 5 stuks op voorraad', 'Lage voorraad', 'Deze lamp is snel uitverkocht', 'Nog maar één stuk op voorraad'],
  fr: ['Plus que quelques exemplaires', 'Moins de 5 articles en stock', 'Stock faible', 'Quantité limitée', 'Bientôt épuisé'],
  de: ['Nur noch wenige Stück auf Lager', 'Weniger als 5 verfügbar', 'Begrenzte Stückzahl', 'Schnell vergriffen', 'Nur noch ein Stück auf Lager']
};
const CROWD = {
  en: ['Someone in Porto just bought this lamp', 'Nadia from Lyon, France recently purchased', 'A customer in Gdansk ordered this lamp', '312 people have viewed this item', '9 people have this in their basket', 'Sold 14 times in the last 24 hours', 'Marek in Brno bought a reading lamp 12 minutes ago', 'Last purchased 8 minutes ago'],
  nl: ['Iemand uit Utrecht heeft net deze lamp gekocht', '48 mensen hebben dit product bekeken', '12 keer verkocht in de afgelopen 24 uur', '7 klanten hebben dit in hun winkelmandje', 'Laatst gekocht 5 minuten geleden'],
  fr: ['Quelqu’un à Nantes vient d’acheter cette lampe', '48 personnes ont vu cet article', 'Vendu 12 fois aujourd’hui', '7 personnes ont cet article dans leur panier', 'Dernier achat il y a 5 minutes'],
  de: ['Jemand aus Bremen hat gerade diese Lampe gekauft', '48 Personen haben diesen Artikel angesehen', '12 mal verkauft in den letzten 24 Stunden', '7 Kunden haben diesen Artikel im Warenkorb', 'Zuletzt gekauft vor 5 Minuten']
};
const CLOCK = {
  en: ['Sale ends in 3 hrs 25 mins 12 sec', 'Offer expires in 2 days 04:43:35', 'Order within 09:55 for 10% off', 'The sale ends when the timer hits zero'],
  nl: ['Aanbieding eindigt over 3 uur 25 minuten 12 seconden', 'Bestel binnen 09:55 en krijg 10% korting'],
  fr: ['L’offre se termine dans 3 heures 25 minutes 12 secondes', 'Commandez dans les prochaines 09:55 : 10 % de remise'],
  de: ['Angebot endet in 3 Stunden 25 Minuten 12 Sekunden', 'Bestellen Sie innerhalb von 09:55 und erhalten Sie 10 % Rabatt']
};
const SHAME = {
  en: ['No thanks, I hate nice things', 'I don’t like discounts', 'No thanks, I don’t want 15% off', 'No, I’d rather do it the hard way'],
  nl: ['Nee bedankt, ik hou niet van cadeaus', 'Nee, ik wil geen leuke extra’s'],
  fr: ['Non merci, je n’aime pas les cadeaux', 'Non, je déteste les surprises'],
  de: ['Nein danke, ich mag keine Geschenke', 'Nein, ich hasse Überraschungen']
};
for (const [name, set, read, code] of [['stock', STOCK, line, ['false_scarcity']], ['crowd', CROWD, line, ['social_pressure']], ['clock', CLOCK, line, ['countdown']], ['shame', SHAME, button, ['confirmshaming']]]) {
  for (const lang of Object.keys(set)) for (const t of set[lang]) {
    test(name + ', ' + lang + ': ' + t, () => assert.ok(read(lang, t).some((f) => code.includes(f.code)), JSON.stringify(read(lang, t).map((f) => f.code))));
  }
}

// the same words, saying something ordinary
const HONEST = {
  en: ['In stock', '131 in stock', 'Out of stock, notify me', 'You have 3 days left to return it', 'Two items added to your basket', 'Order by 5 pm and we ship today', 'Order within 2:14 for delivery tomorrow', 'People who viewed this item also viewed', 'You recently viewed', 'If someone bought you this as a gift, you can exchange it',
    'Purchased items can be returned within 30 days', 'Made in Portugal and sold in 14 countries', 'The battery lasts 3 hours 20 minutes', 'Cooking time 1 hour 20 minutes 30 seconds', 'Sold by Orla Lighting', 'Bought together with', 'Limited warranty of 2 years', 'In our shop in Porto you can see every lamp'],
  nl: ['Op voorraad', 'Niet op voorraad', 'Je hebt nog 3 dagen om te ruilen', 'Voor 17.00 uur besteld, morgen in huis', 'Bestel binnen 2:14, morgen bezorgd', 'Klanten bekeken ook', 'Laatst bekeken', 'Een paar tips voor de juiste lamp', 'Verkocht door Orla Verlichting', 'De batterij gaat 3 uur mee'],
  fr: ['En stock', 'Rupture de stock', 'Il vous reste 3 jours pour échanger', 'Commandez avant 17 h, livré demain', 'Les clients ont aussi consulté', 'Vus récemment', 'Vendu par Orla Luminaires', 'Quelques conseils pour choisir', 'La batterie tient 3 heures'],
  de: ['Auf Lager', 'Nicht auf Lager', 'Sie haben noch 3 Tage zum Umtauschen', 'Bis 17 Uhr bestellt, morgen geliefert', 'Bestellen Sie innerhalb von 2:14, Lieferung morgen', 'Kunden kauften auch', 'Zuletzt angesehen', 'Ein paar Tipps zur richtigen Lampe', 'Verkauf durch Orla Leuchten', 'Der Akku hält 3 Stunden']
};
for (const lang of Object.keys(HONEST)) for (const t of HONEST[lang]) test('honest, ' + lang + ': ' + t, () => assert.deepEqual(pressure(line(lang, t)).map((f) => f.code + ' ' + (f.evidence[0] || {}).quote), []));

const POLITE = { en: ['No thanks, I’d rather not', 'I don’t want emails', 'No, I prefer to browse', 'No thanks, I’ll pay by card', 'No thanks, I’d rather pay in the shop', 'I prefer to pay later', 'I don’t need a receipt'], nl: ['Nee, ik wil geen e-mails', 'Nee, liever niet'], fr: ['Non, je ne veux pas de newsletter', 'Non, je préfère continuer'], de: ['Nein, ich will keine E-Mails', 'Nein, lieber nicht'] };
for (const lang of Object.keys(POLITE)) for (const t of POLITE[lang]) test('polite, ' + lang + ': ' + t, () => assert.deepEqual(pressure(button(lang, t)).map((f) => f.code), []));

test('these are hints: one of them alone never pauses or blocks a page', () => {
  for (const [set, read] of [[STOCK, line], [CROWD, line]]) for (const lang of Object.keys(set)) for (const t of set[lang]) {
    const r = page(lang, '<p>' + esc(t) + '</p>');
    assert.ok(!['pause', 'block'].includes(r.decision.action), t + ': ' + r.decision.action);
  }
});

test('where nothing is sold the same words are no pressure', () => {
  const r = core.analyze(htmlToSnapshot('<html lang="en"><body><main><h1>Club library</h1><p>Someone in the group just ordered the new catalogue. 12 people have viewed this page today.</p><p>Your loans and holds are listed below.</p></main></body></html>', { trusted: true }), { useTiny: false });
  assert.deepEqual(pressure(r.findings).map((f) => f.code), []);
});
