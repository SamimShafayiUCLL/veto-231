// German (DE, AT, CH, LU, BE): German is a language, not a country. This file checks what the other test files
// do not repeat: every UI row has German, German reaches the user's own country's help lines, German numbers and
// durations are read right (19,99 €, 1.800, CHF 1'299.50, Kündigungsfrist), the truth gap works in German, and
// honest German text stays quiet. The page fixtures (20-25-*-de/at/ch) run in core.test.mjs, the message cases
// (de-*) in msg.test.mjs. Run: node --test test/de.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const core = require(path.join(ROOT, 'core/veto-core.js'));
const { i18n } = require(path.join(ROOT, 'core/veto-i18n.js'));
const { voice } = require(path.join(ROOT, 'core/veto-voice.js'));
const { checkMessage, msg } = require(path.join(ROOT, 'core/veto-msg.js'));
const diff = require(path.join(ROOT, 'core/veto-diff.js'));
const { htmlToSnapshot } = require(path.join(ROOT, 'core/veto-html.js'));
const { CASES } = require(path.join(ROOT, 'data/msg-cases.js'));

const DE = CASES.filter((c) => c.id.startsWith('de-'));

test('i18n: every row has German, none left in English', () => {
  assert.ok(i18n.langs.includes('de'));
  const keys = i18n.keys();
  assert.ok(keys.length > 150, keys.length + ' rows');
  for (const k of keys) {
    // the row itself must carry German: the fallback to English would hide a missing string
    assert.ok(i18n.hasLang(k, 'de'), k + ' has its own German string');
    const de = i18n.t(k, 'de');
    assert.ok(de && de.trim(), k + ' has German');
    const en = i18n.t(k, 'en');
    if (en.length > 25) assert.notEqual(de, en, k + ' is still English');
  }
});

test('i18n: German numbers and money follow German writing', () => {
  assert.equal(i18n.money(1234.5, 'EUR', 'de').replace(/\u00a0/g, ' '), '1.234,50 €');
  assert.equal(i18n.num(1800, 'de'), '1.800');
});

test('core: every pattern and finding code has plain German', () => {
  for (const [code, c] of Object.entries(core.CODES)) {
    for (const k of ['title', 'explain', 'ask']) {
      assert.ok(c[k] && c[k].de && c[k].de.length > 2, code + '.' + k + '.de');
    }
    assert.ok(c.explain.de.length <= 170, code + ' explain.de is ' + c.explain.de.length + ' characters');
    for (const k of ['title', 'explain', 'ask']) assert.doesNotMatch(c[k].de, /\bSie\b|\bIhr(e|en|er)?\b/, code + '.' + k + ' uses the du register');
  }
  for (const p of Object.values(core.PATTERNS)) assert.ok(p.name && p.name.de, p.id + ' name.de');
});

test('voice: German picks an on-device German voice, never a network one', () => {
  const had = { s: globalThis.speechSynthesis, u: globalThis.SpeechSynthesisUtterance };
  const fake = (list) => { globalThis.speechSynthesis = { getVoices: () => list }; globalThis.SpeechSynthesisUtterance = function () {}; };
  try {
    fake([{ name: 'en', lang: 'en-GB', localService: true }, { name: 'net-de', lang: 'de-DE', localService: false },
      { name: 'at', lang: 'de_AT', localService: true }, { name: 'de', lang: 'de-DE', localService: true }]);
    assert.equal(voice.pickVoice('de').name, 'de', 'de-DE on the device wins over de-AT and over a network voice');
    assert.equal(voice.pickVoice('de-CH').name, 'de', 'a regional tag is read as German');
    assert.equal(voice.available('de'), true);
    assert.equal(voice.pickVoice('nl'), null, 'no Dutch voice installed');
    assert.equal(voice.available('nl'), false);
    fake([{ name: 'net-de', lang: 'de-DE', localService: false }]);
    assert.equal(voice.pickVoice('de'), null, 'only a network German voice: none is used');
    assert.equal(voice.available('de'), false);
    fake([{ name: 'ch', lang: 'de-CH', localService: true }, { name: 'en', lang: 'en-US', localService: true }]);
    assert.equal(voice.pickVoice('de').name, 'ch', 'a Swiss German voice is still German');
    globalThis.speechSynthesis = undefined;
    assert.equal(voice.available('de'), false, 'no speech engine');
  } finally { globalThis.speechSynthesis = had.s; globalThis.SpeechSynthesisUtterance = had.u; }
});

test('diff: German terms read right (money, minimum term, notice, fee, cancel channel)', () => {
  const a = 'Dein Abo kostet 9,99 € pro Monat. Du kannst jederzeit kündigen. Es gibt keine Kündigungsgebühr. Die Preise bleiben unverändert.';
  const b = 'Dein Abo kostet 12,99 € pro Monat. Die Mindestlaufzeit beträgt 12 Monate. Die Kündigung ist nur schriftlich per Brief möglich, mit einer Kündigungsfrist von 3 Monaten zum Ende der Laufzeit. Bei vorzeitiger Kündigung wird eine Gebühr fällig.';
  const r = diff.diffTerms(a, b);
  assert.equal(r.lang, 'de');
  const kinds = r.commitmentChanges.map((c) => c.kind || c.field);
  assert.ok(kinds.length >= 3, 'commitment changes: ' + kinds.join(','));
  for (const c of r.commitmentChanges) assert.ok(c.say.de && c.say.de.length > 5, 'say.de');
  assert.equal(r.commitment.new.price.value.amount, 12.99);
  assert.equal(diff.termsDiff.extract("Preis: CHF 1'299.50 pro Jahr.").price.value.amount, 1299.5);
  assert.equal(diff.termsDiff.extract('Nur 1.299,50 € monatlich.').price.value.amount, 1299.5);
  assert.equal(diff.termsDiff.extract('Nur 1.299,50 € monatlich.').price.value.period, 'month');
});

test('diff: an honest German change (two different clauses) is not a gap', () => {
  const a = 'Dein Abo kostet 9,99 € pro Monat. Es ist jederzeit kündbar. Die Kündigungsfrist beträgt 30 Tage.';
  const b = 'Dein Abo kostet 9,99 € pro Monat. Du kannst es jederzeit kündigen. Die Kündigungsfrist beträgt 30 Tage. Alle Preise enthalten die Mehrwertsteuer.';
  assert.notEqual(a, b);
  const r = diff.diffTerms(a, b);
  assert.deepEqual(r.commitmentChanges, []);
  assert.deepEqual(diff.diffTerms(b, a).commitmentChanges, []);
});

test('message check: help lines come from the reader\'s own country, in German', () => {
  const t = 'Hallo Mama, das ist meine neue Nummer. Kannst du mir bitte schnell 850 Euro überweisen? Bitte schicke mir ein Foto von deinem Personalausweis.';
  const want = { DE: /Onlinewache/, AT: /Bundeskriminalamt/, CH: /antiphishing/, LU: /CIRCL/, BE: /Safeonweb/ };
  for (const [c, re] of Object.entries(want)) {
    msg.setCountry(c);
    const r = checkMessage(t, { lang: 'de' });
    assert.equal(r.verdict, 'scam', c);
    assert.match(r.help.map((h) => h.name).join(' | '), re, c);
    assert.ok(r.steps.de.length === 3, c + ': three steps');
  }
  msg.setCountry('BE');
});

test('message check: a young person in Austria or Switzerland gets the 147 line, elsewhere 116 111', () => {
  const t = 'Ich habe deine Nacktbilder. Überweise 500 Euro in Bitcoin sonst schicke ich sie an alle deine Freunde.';
  for (const c of ['AT', 'CH']) {
    msg.setCountry(c);
    const r = checkMessage(t, { lang: 'de', minor: true });
    assert.equal(r.verdict, 'danger', c);
    assert.match(r.lead.de, /^Es ist nicht deine Schuld/, c);
    assert.match(r.steps.de.join(' '), /147/, c);
    assert.doesNotMatch(r.steps.de.join(' '), /116 111/, c);
  }
  msg.setCountry('DE');
  const de = checkMessage(t, { lang: 'de', minor: true });
  assert.match(de.steps.de.join(' '), /116 111/);
  msg.setCountry('BE');
  const be = checkMessage(t, { lang: 'de', minor: true });
  assert.ok(be.help.length >= 2);
});

test('message check: self-harm gets a danger verdict, the country\'s crisis line and the EU emergency number', () => {
  msg.setCountry('DE');
  const r = checkMessage('Geh doch sterben, niemand würde dich vermissen.', { lang: 'de' });
  assert.equal(r.verdict, 'danger');
  assert.ok(r.help.some((h) => h.contact === '116 123') && r.help.some((h) => /112/.test(h.contact + h.name)), r.help.map((h) => h.name).join(','));
  msg.setCountry('BE');
  const be = checkMessage('Geh doch sterben, niemand würde dich vermissen.', { lang: 'de' });
  assert.ok(be.help.some((h) => h.id === 'telefonhilfe'), 'Ostbelgien: Telefonhilfe first');
  msg.setCountry('BE');
});

test('message check: German is detected from the words, not from the country', () => {
  for (const c of ['DE', 'BE']) {
    msg.setCountry(c);
    assert.equal(checkMessage('Ihr Paket konnte nicht zugestellt werden. Bitte zahlen Sie 1,99 € Gebühr.').lang, 'de', c);
    assert.equal(checkMessage('Uw pakket kon niet worden geleverd. Betaal 1,99 € kosten.').lang, 'nl', c);
  }
});

test('message check: German set, scams caught and honest messages quiet', () => {
  msg.setCountry('DE');
  const scams = DE.filter((c) => c.expect !== 'safe');
  const honest = DE.filter((c) => c.expect === 'safe');
  assert.ok(scams.length >= 15 && honest.length >= 8, scams.length + ' scams, ' + honest.length + ' honest');
  let caught = 0, clean = 0;
  for (const c of scams) if (checkMessage(c.text, { lang: 'de' }).verdict !== 'safe') caught++;
  for (const c of honest) if (checkMessage(c.text, { lang: 'de' }).verdict === 'safe') clean++;
  assert.equal(caught, scams.length, 'German scams caught');
  assert.equal(clean, honest.length, 'German honest messages clean');
  msg.setCountry('BE');
});

// ---- hard negatives and probes on the page engine --------------------------------------------------------------
const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function page(body, lang) { return '<html lang="' + (lang || 'de') + '"><body>' + body + '</body></html>'; }
function scan(body) { return core.analyze(htmlToSnapshot(page(body), { url: 'https://example.test/x' }), { useTiny: false }); }
const para = (t) => '<main><p>' + esc(t) + '</p></main>';
const codes = (r) => r.findings.map((f) => f.code);

const HONEST_PAGES = {
  impressum: 'Impressum. Angaben gemäß § 5 TMG: Muster GmbH, Beispielstraße 1, 12345 Musterstadt. Vertreten durch: Max Beispiel. Telefon 030 1234567, E-Mail kontakt@shop.example. Umsatzsteuer-ID: DE123456789.',
  agb: 'Allgemeine Geschäftsbedingungen. Der Vertrag kommt zustande, wenn wir deine Bestellung per E-Mail bestätigen. Die Zahlung erfolgt per Rechnung oder Lastschrift. Es gilt deutsches Recht.',
  widerruf: 'Widerrufsbelehrung. Du hast das Recht, binnen vierzehn Tagen ohne Angabe von Gründen diesen Vertrag zu widerrufen. Die Widerrufsfrist beträgt vierzehn Tage ab dem Tag, an dem du die Waren erhalten hast. Um dein Widerrufsrecht auszuüben, musst du uns mittels einer eindeutigen Erklärung (z. B. ein mit der Post versandter Brief oder eine E-Mail) informieren.',
  zahlungsfrist: 'Die Zahlungsfrist beträgt 14 Tage nach Rechnungsdatum. Danach senden wir eine Erinnerung.',
  oeffnung: 'Unser Laden hat heute noch bis 18:00 geöffnet. Samstags schließen wir um 14:00.',
  ausstellung: 'Die Ausstellung endet morgen. Danke für euren Besuch!',
  ohneGebuehr: 'Jetzt bestellen – ohne Bearbeitungsgebühr. Versand 4,95 €.',
  fallenNichtAn: 'Bearbeitungsgebühren fallen nicht an. Versand 4,95 €.',
  textform: 'Die Kündigung muss in Textform erfolgen, z. B. per E-Mail an kontakt@shop.example.',
  kostenlos: 'Die Kündigung ist kostenlos und entfällt jede Gebühr.'
};
for (const [name, text] of Object.entries(HONEST_PAGES)) {
  test('page engine: honest German stays clean (' + name + ')', () => {
    const r = scan(para(text));
    assert.deepEqual(codes(r), [], name + ': ' + codes(r).join(','));
    assert.equal(r.truthGaps.length, 0, name + ' gaps');
  });
}
test('page engine: "jetzt kaufen" with a plain price and a "Sale" menu link are clean', () => {
  const r = scan('<nav><a href="/sale">Sale</a><a href="/neu">Neu</a></nav><main><h1>Wanderschuh</h1><p>Preis: 79,00 € inkl. MwSt. Versandkosten: 4,95 €.</p><button type="button">Jetzt kaufen</button></main>');
  assert.deepEqual(r.findings.filter((f) => f.severity >= 2).map((f) => f.code), []);
});

const TRICKS = {
  countdown: ['Nur noch 02:15:30 für dieses Angebot', ['countdown']],
  aktion: ['Aktion endet morgen! Sichere dir jetzt den Rabatt.', ['fake_urgency']],
  feeLater: ['Preis zzgl. Bearbeitungsgebühr, die an der Kasse berechnet wird.', ['hidden_fee']],
  schriftlich: ['Eine Kündigung ist nur schriftlich per Post möglich.', ['cancel_friction']]
};
for (const [name, [text, want]] of Object.entries(TRICKS)) {
  test('page engine: German tricks still fire (' + name + ')', () => {
    const r = scan(para(text));
    assert.ok(codes(r).some((c) => want.includes(c)), name + ': ' + codes(r).join(',') + ' / ' + r.truthGaps.map((g) => g.kind).join(','));
  });
}

test('page engine: the same shapes in English, Dutch and French stay clean', () => {
  const cases = [['en', 'We are open until 6 pm today.'], ['en', 'The exhibition ends tomorrow. Thanks for visiting!'], ['en', 'No processing fee. Shipping 4.95 €.'],
    ['nl', 'Onze winkel is vandaag nog open tot 18:00.'], ['nl', 'De tentoonstelling eindigt morgen. Bedankt voor uw bezoek!'], ['nl', 'Zonder bemiddelingskosten. Verzending 4,95 €.'],
    ['fr', 'Notre magasin est encore ouvert jusqu\'à 18h00 aujourd\'hui.'], ['fr', 'L\'exposition se termine demain. Merci de votre visite !'], ['fr', 'Sans frais de dossier. Livraison 4,95 €.']];
  for (const [lang, t] of cases) {
    const r = core.analyze(htmlToSnapshot(page(para(t), lang), { url: 'https://example.test/x' }), { useTiny: false });
    assert.deepEqual(codes(r), [], lang + ': ' + t + ' -> ' + codes(r).join(','));
  }
});

test('cookie banners: "only the needed" counts as a reject on the first layer, in four languages', () => {
  for (const b of ['Choose essential', 'Essentials only', 'Only necessary', 'Necessary cookies only', 'Nur notwendige', 'Alleen noodzakelijke', 'Uniquement les cookies nécessaires']) {
    assert.ok(core.util.isReject(b), b + ' is a reject');
    assert.ok(!core.util.isAccept(b), b + ' is not an accept');
  }
  for (const b of ['Accept all', 'Choose essential and marketing', 'Accept necessary and analytics']) assert.ok(!core.util.isReject(b), b + ' is not a reject');
  const r = scan('<main><p>Wir verwenden Cookies, um die Seite zu verbessern.</p><button type="button">Alle akzeptieren</button><button type="button">Nur notwendige</button></main>');
  assert.ok(!codes(r).includes('buried_reject'), codes(r).join(','));
});

// ---- message check probes ------------------------------------------------------------------------------------------
test('message check: German sextortion with an audience is danger (variants)', () => {
  msg.setCountry('DE');
  for (const t of ['Schick 100€ oder deine ganze Klasse sieht die Bilder', 'Überweise 50 Euro, sonst erfährt die ganze Schule von den Fotos.',
    'Zahl 200 €, oder ich veröffentliche die Videos und deine Eltern sehen sie.', 'Wenn du nicht zahlst, bekommen alle deine Freunde die Bilder.',
    'Schick Geld sonst sehen alle deine Freunde die Fotos']) {
    const r = checkMessage(t, { lang: 'de' });
    assert.equal(r.verdict, 'danger', t);
  }
  for (const t of ['Die Fotos vom Ausflug sehen alle in der Klasse gern.', 'Alle sehen heute die Sonne.', 'Schick mir bitte 100 € für die Klassenfahrt.']) {
    assert.notEqual(checkMessage(t, { lang: 'de' }).verdict, 'danger', t);
  }
  msg.setCountry('BE');
});

test('message check: an honest refund notice with a help link is safe; refund plus bank data or login is a scam', () => {
  msg.setCountry('DE');
  const ok = checkMessage('Hallo, deine Erstattung über 23,50 € wurde veranlasst. Bei Fragen hilft unser Kundenservice: https://shop.example/hilfe', { lang: 'de' });
  assert.equal(ok.verdict, 'safe', ok.verdict + ' ' + ok.findings.map((f) => f.code).join(','));
  for (const t of ['Ihre Erstattung von 23,50 € wartet. Klicken Sie hier und geben Sie Ihre Kartendaten ein: https://rueck.example/x',
    'Deine Steuerrückerstattung: Gib deine IBAN ein, um 230 € zu erhalten.', 'Finanzamt: Erstattung von 230 €. Bestätigen Sie Ihre Daten: https://finanz.example/login']) {
    assert.equal(checkMessage(t, { lang: 'de' }).verdict, 'scam', t);
  }
  msg.setCountry('BE');
});

test('message check: grooming secrecy wording is caught in its everyday variants', () => {
  msg.setCountry('DE');
  for (const t of ['Lösche den Chat', 'Lösch das danach', 'Erzähl deinen Eltern nichts', 'Sag niemandem was davon', 'Das bleibt unter uns']) {
    assert.notEqual(checkMessage(t, { lang: 'de' }).verdict, 'safe', t);
  }
  assert.equal(checkMessage('Das bleibt unter uns, erzähl deinen Eltern nichts davon. Und lösche den Chat danach.', { lang: 'de' }).verdict, 'danger');
  for (const t of ['Gib diesen Code niemandem weiter', 'Bitte lösche den Cache deines Browsers.']) assert.equal(checkMessage(t, { lang: 'de' }).verdict, 'safe', t);
  msg.setCountry('BE');
});

test('message check: a real bank notice stays safe', () => {
  msg.setCountry('DE');
  const t = 'Ihre Lumen Bank: Ihre Überweisung über 120,00 € wurde ausgeführt. Bitte geben Sie niemals Ihre PIN oder TAN weiter. Bei Fragen rufen Sie uns an: 0800 1234567.';
  assert.equal(checkMessage(t, { lang: 'de' }).verdict, 'safe');
  msg.setCountry('BE');
});

test('message check: Ostbelgien gets Telefonhilfe 108 in the self-harm and youth steps; Switzerland is not told it is in the EU', () => {
  msg.setCountry('BE');
  const r = checkMessage('Geh doch sterben, niemand würde dich vermissen.', { lang: 'de', minor: true });
  assert.match(r.steps.de.join(' '), /108/, 'self-harm steps');
  const bully = checkMessage('Ich mach dich fertig, du Opfer.', { lang: 'de', minor: true });
  assert.match(bully.steps.de.join(' '), /108/, 'youth line in the bullying steps');
  msg.setCountry('CH');
  const ch = checkMessage('Ich habe deine Nacktbilder. Wenn du nicht 200 € zahlst, schicke ich sie an alle deine Freunde.', { lang: 'de' });
  assert.doesNotMatch(JSON.stringify(ch.help) + ch.steps.de.join(' '), /in der EU/, 'CH is not in the EU');
  assert.doesNotMatch(core.SCAM_DESK.CH.url + core.SCAM_DESK.DE.url + core.SCAM_DESK.AT.url, /\/en\//, 'the German help links are German pages');
  assert.doesNotMatch(core.SCAM_DESK.DE.url, /hilfe-info/, 'DE: the Onlinewache portal itself');
  msg.setCountry('DE');
  const gb = checkMessage('Ihr Paket wartet. Bitte zahlen Sie 1,99 € Zollgebühren innerhalb von 24 Stunden: paket-zoll-gebuehr.example', { lang: 'de', country: 'XX' });
  assert.doesNotMatch(gb.steps.de.join(' '), /bei das /, 'grammar: "bei dem nationalen ..."');
  msg.setCountry('BE');
});

test('message cases: the German cases name no real brand and no live top-level domain', () => {
  const real = /\b(?:DHL|Sparkasse|Twint|Postbank|Deutsche Post|Österreichische Post|PayPal|Amazon|Volksbank|Raiffeisen)\b/i;
  for (const c of DE) {
    assert.doesNotMatch(c.text, real, c.id);
    for (const m of c.text.match(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:xyz|top|com|net|org|de|ch|at|info|click|link)\b/gi) || []) assert.fail(c.id + ': live domain ' + m);
  }
});
