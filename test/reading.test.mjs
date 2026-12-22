// Can Veto read this page? Its rules know four languages. Elsewhere "nothing found" says nothing, so the report has to say so
// (report.unread), and it may never say so about a page it can read.
// Run: node --test test/reading.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const V = require(path.join(ROOT, 'core/veto-core.js'));
const unread = (text, lang) => V.analyze({ url: 'https://shop.example/', title: '', lang: lang || '', text, elements: [], terms: [] }).unread;

// the same small checkout, as a shop would write it
const FOREIGN = {
  it: 'Il tuo carrello. Abbonamento mensile a 9,99 €. L’offerta scade tra 10 minuti e ne restano solo 2. Il contratto dura 12 mesi e si rinnova automaticamente. Paga ora con la tua carta.',
  es: 'Tu cesta. Suscripción mensual por 9,99 €. La oferta termina en 10 minutos y solo quedan 2. El contrato dura 12 meses y se renueva de forma automática. Paga ahora con tu tarjeta.',
  pt: 'O seu carrinho. Assinatura mensal por 9,99 €. A oferta termina em 10 minutos e só restam 2. O contrato dura 12 meses e é renovado de forma automática. Pague já com o seu cartão.',
  pl: 'Twój koszyk. Abonament miesięczny za 9,99 zł. Oferta kończy się za 10 minut i zostały tylko 2 sztuki. Umowa trwa 12 miesięcy i odnawia się automatycznie. Zapłać teraz kartą.',
  ro: 'Coșul tău. Abonament lunar pentru 9,99 €. Oferta se termină în 10 minute și au mai rămas doar 2. Contractul este pe 12 luni și se reînnoiește automat. Plătește acum cu cardul.',
  cs: 'Váš košík. Měsíční předplatné za 9,99 €. Nabídka končí za 10 minut a zbývají už jen 2 kusy. Smlouva je na 12 měsíců a obnovuje se automaticky. Zaplaťte kartou, co si vyberete.',
  sk: 'Váš košík. Mesačné predplatné za 9,99 €. Ponuka končí o 10 minút a zostávajú už len 2 kusy. Zmluva je na 12 mesiacov a obnovuje sa automaticky. Zaplaťte kartou, čo si vyberiete.',
  sv: 'Din varukorg. Månadsabonnemang för 99 kr. Erbjudandet slutar om 10 minuter och det finns bara 2 kvar. Avtalet är på 12 månader och förnyas automatiskt om du inte säger upp det.',
  da: 'Din kurv. Månedligt abonnement for 99 kr. Tilbuddet slutter om 10 minutter, og der er kun 2 tilbage. Aftalen er på 12 måneder og fornyes automatisk, hvis du ikke siger den op.',
  no: 'Handlekurven din. Månedlig abonnement for 99 kr. Tilbudet slutter om 10 minutter, og det er bare 2 igjen. Avtalen er på 12 måneder og fornyes automatisk hvis du ikke sier den opp.',
  fi: 'Ostoskorisi. Kuukausitilaus 9,99 €. Tarjous päättyy 10 minuutin kuluttua ja jäljellä on vain 2. Sopimus on voimassa 12 kuukautta ja se uusitaan automaattisesti, jos et irtisano sitä nyt.',
  hu: 'A kosarad. Havi előfizetés 3 990 Ft. Az ajánlat 10 perc múlva lejár, és már csak 2 maradt. A szerződés 12 hónapra szól, és automatikusan megújul, ha nem mondod fel. Fizess most.',
  hr: 'Vaša košarica. Mjesečna pretplata za 9,99 €. Ponuda istječe za 10 minuta i ostala su samo 2 komada. Ugovor je na 12 mjeseci i obnavlja se automatski ako ga ne otkažete.',
  sl: 'Vaša košarica. Mesečna naročnina za 9,99 €. Ponudba se izteče čez 10 minut in na voljo sta samo še 2 kosa. Pogodba je za 12 mesecev in se podaljša samodejno, če je ne prekličete.',
  et: 'Sinu ostukorv. Kuutellimus 9,99 €. Pakkumine lõpeb 10 minuti pärast ja alles on ainult 2. Leping kehtib 12 kuud ja see pikeneb automaatselt, kui sa seda ei lõpeta. Maksa kohe, nii on see sinu oma.',
  lv: 'Jūsu grozs. Mēneša abonements par 9,99 €. Piedāvājums beidzas pēc 10 minūtēm, un ir palikuši tikai 2. Līgums ir uz 12 mēnešiem un tiek pagarināts automātiski, ja jūs to neatceļat.',
  lt: 'Jūsų krepšelis. Mėnesio prenumerata už 9,99 €. Pasiūlymas baigiasi po 10 minučių ir liko tik 2. Sutartis yra 12 mėnesių ir pratęsiama automatiškai, jei jūs jos neatšaukiate. Tai yra bet kada.',
  el: 'Το καλάθι σας. Μηνιαία συνδρομή 9,99 €. Η προσφορά λήγει σε 10 λεπτά και απομένουν μόνο 2. Το συμβόλαιο διαρκεί 12 μήνες και ανανεώνεται αυτόματα.',
  bg: 'Вашата количка. Месечен абонамент за 9,99 €. Офертата изтича след 10 минути и остават само 2. Договорът е за 12 месеца и се подновява автоматично.',
  tr: 'Sepetiniz. Aylık abonelik 9,99 €. Teklif 10 dakika içinde bitiyor ve sadece 2 tane kaldı. Sözleşme 12 ay için geçerli ve iptal etmezseniz otomatik olarak yenilenir. Bu fiyat şimdi sizin için, bir daha yok.'
};
test('other languages are reported as not read, with and without a declared language', () => {
  const bad = [];
  for (const [l, t] of Object.entries(FOREIGN)) {
    const a = unread(t, l), b = unread(t, '');
    if (!a || a.why !== 'language') bad.push(l + ' declared: ' + JSON.stringify(a));
    if (!b || b.why !== 'language') bad.push(l + ' undeclared: ' + JSON.stringify(b));
    if (a && a.lang !== l) bad.push(l + ' named ' + a.lang);
  }
  assert.deepEqual(bad, []);
});
test('a page whose template says "en" but is written in another language is not read either', () => {
  for (const l of ['it', 'es', 'pl', 'pt', 'sv', 'el']) assert.equal((unread(FOREIGN[l], 'en') || {}).why, 'language', l);
});
test('next to no text is "empty", not "fair"', () => {
  for (const t of ['', '   ', '12,99 €', 'OK']) assert.equal((unread(t, 'en') || {}).why, 'empty', JSON.stringify(t));
});

const READABLE = {
  'en shop': ['Your basket. Monthly plan for €9.99. The offer ends in 10 minutes and only 2 are left. The contract runs for 12 months and renews automatically.', 'en'],
  'nl shop': ['Je winkelmand. Maandabonnement voor € 9,99. Het aanbod loopt af over 10 minuten en er zijn er nog maar 2. Het contract duurt 12 maanden.', 'nl'],
  'fr shop': ['Votre panier. Abonnement mensuel à 9,99 €. L’offre se termine dans 10 minutes et il n’en reste que 2. Le contrat dure 12 mois.', 'fr'],
  'de shop': ['Dein Warenkorb. Monatsabo für 9,99 €. Das Angebot endet in 10 Minuten und es sind nur noch 2 da. Der Vertrag läuft 12 Monate.', 'de'],
  'Austrian, Swiss, Belgian tags': ['Ihr Warenkorb. Das Angebot endet in 10 Minuten. Der Vertrag läuft 12 Monate und verlängert sich.', 'de-AT'],
  'no language given, en': ['Pay now to keep your place. Cancel any time.', ''],
  'no language given, nl': ['Nu betalen en je plek houden. Altijd opzegbaar.', ''],
  'no language given, fr': ['Payer maintenant pour garder votre place. Sans engagement.', ''],
  'no language given, de': ['Jetzt bezahlen und den Platz sichern. Jederzeit kündbar.', ''],
  'two words on a button page': ['Checkout. Pay now', 'en'],
  'names and prices only': ['Nike Air Zoom 129,99 € Adidas Samba 99,99 € Puma Suede 79,99 € Asics Gel 119,99 €', 'nl'],
  'English shop with Italian dishes': ['Our menu. Spaghetti alla carbonara, risotto al nero di seppia, tiramisu della casa. Order before 8 and we deliver to your door for free with this code.', 'en'],
  'German page with a Spanish title': ['La Casa del Sol: Ferienwohnung für die ganze Familie. Sie können bis zu 7 Tage vor der Anreise kostenlos stornieren.', 'de'],
  'lang tag wrong, text Dutch': ['Je winkelmand. Het aanbod loopt af over 10 minuten en er zijn er nog maar 2 over voor deze prijs.', 'it'],
  'lang tag wrong, text English': ['Your basket is ready. The offer ends in 10 minutes and you can cancel at any time with this plan.', 'es'],
  'Luxembourg page in French': ['Votre panier est prêt. Vous pouvez annuler à tout moment, sans frais, dans votre compte.', 'lb'],
  'language picker': ['Choose your language. English Nederlands Français Deutsch Español Italiano Polski Português. Your basket and the total for this order.', 'en']
};
test('pages in the four languages are never called unread', () => {
  const bad = [];
  for (const [n, [t, l]] of Object.entries(READABLE)) { const u = unread(t, l); if (u) bad.push(n + ': ' + JSON.stringify(u)); }
  assert.deepEqual(bad, []);
});
test('every fixture, demo message and real-page excerpt we hold is read', () => {
  const bad = [];
  for (const f of fs.readdirSync(path.join(ROOT, 'test/fixtures')).filter((x) => /^\d\d-.*\.json$/.test(x))) {
    const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/fixtures', f), 'utf8')), s = j.snapshot || j;
    if (!s.text) continue;   // kept as an .html file, covered by the reader tests
    if (V.analyze(s).unread) bad.push(f);
  }
  const { CASES: msgs } = require(path.join(ROOT, 'data/msg-cases.js'));
  msgs.forEach((c) => { const r = V.util.readable(c.text, ''); if (r.why === 'language') bad.push('msg ' + c.id + ' ' + JSON.stringify(r)); });
  for (const f of ['real-wording.js', 'real-wording-2.js']) {
    require(path.join(ROOT, 'data', f)).CASES.forEach((c) => {
      [c.claim, c.fact, c.text].filter((x) => typeof x === 'string').forEach((t) => { const r = V.util.readable(t, c.lang); if (r.why === 'language') bad.push(f + ' ' + c.id + ' ' + JSON.stringify(r)); });
    });
  }
  assert.deepEqual(bad, []);
});
test('a long foreign page costs next to nothing', () => {
  const t = (FOREIGN.it + ' ').repeat(3000);
  V.util.readable(t, 'it');
  const t0 = performance.now(); for (let i = 0; i < 20; i++) V.util.readable(t, 'it');
  assert.ok((performance.now() - t0) / 20 < 15, 'ms per page ' + (performance.now() - t0) / 20);
});
