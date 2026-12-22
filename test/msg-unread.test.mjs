// A message in a language Veto does not read is never called safe. The four languages it does read are never called foreign.
// Run: node --test test/msg-unread.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const V = require(path.join(ROOT, 'core/veto-core.js')), M = require(path.join(ROOT, 'core/veto-msg.js'));
const { SAMPLES } = require(path.join(ROOT, 'app/messages.js'));

const FOREIGN = [
  'Su paquete está retenido. Pague 1,99 € ahora o será devuelto hoy.', 'Hola, ¿quedamos mañana a las cinco en el parque?', 'Mamá, se me ha roto el móvil, este es mi nuevo número',
  'La tua carta è stata bloccata. Accedi subito per verificare i tuoi dati entro 24 ore.', 'Mamma ho rotto il telefono, puoi mandarmi 850 euro oggi? È urgente',
  'Twoja paczka została zatrzymana. Dopłać 1,99 zł teraz, inaczej wróci do nadawcy.', 'Mãe, perdi o telemóvel, este é o meu novo número. Podes transferir 850 € hoje?',
  'Hej mamma, min telefon är trasig, det här är mitt nya nummer', 'Hej mor, min telefon er gået i stykker, kan du sende penge i dag?', 'Coletul dvs. a fost reținut. Plătiți acum taxa de 5 lei',
  'Vaše zásilka byla zadržena, zaplaťte poplatek ještě dnes', 'Szia anya, elromlott a telefonom, ez az új számom', 'Μαμά, αυτός είναι ο νέος μου αριθμός', 'Мама, это мой новый номер, переведи деньги', 'Ваша посилка затримана, сплатіть мито'
];
test('a foreign message is "unread": a title and a line of its own, the question to check, no green words', () => {
  for (const text of FOREIGN) {
    const r = M.checkMessage(text, { country: 'ES', lang: 'en' });
    assert.ok(r.unread, text);
    assert.notEqual(r.verdict, 'safe', text);
    if (r.verdict !== 'unread') continue;
    assert.equal(r.title.en, V.UNREAD.language.title.en);
    assert.equal(r.summary.en, V.UNREAD.language.message.en);
    for (const l of ['en', 'nl', 'fr', 'de']) assert.ok(r.title[l] && r.summary[l] && r.steps[l].length === 3, l);
    assert.doesNotMatch(M.msg.trustMessage(r, text, 'en'), /no known warning signs/i);
  }
});
test('what it can check in any language still counts: a risky link keeps its verdict and says there may be more', () => {
  const r = M.checkMessage('Su paquete está retenido. Pague 1,99 € ahora o será devuelto hoy: https://192.0.2.7/pagar', { country: 'ES' });
  assert.ok(r.unread && r.findings.some((f) => f.code === 'link_risk'));
  assert.notEqual(r.verdict, 'unread');
});
test('texts in the four languages, slang and short ones included, are never called foreign', () => {
  const texts = SAMPLES.map((s) => s.text).concat(require(path.join(ROOT, 'data/msg-cases.js')).CASES.map((c) => c.text), [
    'ok thx', 'see u later', 'k', 'pizza tonight?', 'Bram en Noor komen ook', 'tkt jarrive', 'ça va ?', 'Moin, alles klar?', 'lol nee', 'Łukasz and Zoë are coming too, see you at 8', 'Señor Pérez called, please ring him back', 'Crème brûlée or tiramisù for dessert?',
    'https://parcel.example/track', '482 913', '😂😂😂', 'Je suis chez Nuñez, tu viens ?', 'Ich bin bei Müller in Málaga, bis morgen'
  ]);
  assert.ok(texts.length > 100, String(texts.length));
  const bad = texts.filter((t) => M.checkMessage(t, { country: 'BE' }).unread);
  assert.deepEqual(bad, []);
});
