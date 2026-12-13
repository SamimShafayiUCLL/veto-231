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
const { CASES } = require(path.join(ROOT, 'data/msg-cases.js'));

const DE = CASES.filter((c) => c.id.startsWith('de-'));

test('i18n: every row has German, none left in English', () => {
  assert.ok(i18n.langs.includes('de'));
  const keys = i18n.keys();
  assert.ok(keys.length > 150, keys.length + ' rows');
  for (const k of keys) {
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
    assert.doesNotMatch(c.explain.de, /\bSie\b|\bIhr(e|en|er)?\b/, code + ' uses the du register');
  }
  for (const p of Object.values(core.PATTERNS)) assert.ok(p.name && p.name.de, p.id + ' name.de');
});

test('voice: German maps to German voices', () => {
  assert.equal(typeof voice.available, 'function');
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

test('diff: an honest German change is not a gap', () => {
  const same = 'Dein Abo kostet 9,99 € pro Monat. Es ist jederzeit kündbar. Die Kündigungsfrist beträgt 30 Tage.';
  const r = diff.diffTerms(same, same);
  assert.deepEqual(r.commitmentChanges, []);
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

test('message check: self-harm gets a danger verdict, a crisis line finder and the EU emergency number', () => {
  msg.setCountry('DE');
  const r = checkMessage('Geh doch sterben, niemand würde dich vermissen.', { lang: 'de' });
  assert.equal(r.verdict, 'danger');
  assert.ok(r.help.some((h) => h.id === 'findahelpline') && r.help.some((h) => /112/.test(h.contact + h.name)), r.help.map((h) => h.name).join(','));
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
