// Explain tests: the grounding layer between Veto's rules and a language model (core/veto-explain.js).
//
//   node --test test/explain.test.mjs
//
// buildPrompt gives the model only the engine's verified facts; check() catches invented numbers, quotes,
// durations, phone numbers and contacts in EN/NL/FR and passes faithful rephrasings; template() is the
// deterministic fallback for every scene, and always passes its own check.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const core = require(path.join(ROOT, 'core/veto-core.js'));
core.setCountry('BE');   // the fixtures are Belgian pages read by someone in Belgium; country routing has its own test
const { htmlToSnapshot } = require(path.join(ROOT, 'core/veto-html.js'));
const { explain } = require(path.join(ROOT, 'core/veto-explain.js'));

globalThis.Veto = globalThis.Veto || {};
for (const f of fs.readdirSync(path.join(ROOT, 'scenes')).filter((x) => x.endsWith('.js')).sort()) {
  require(path.join(ROOT, 'scenes', f));
}
const scenes = globalThis.Veto.scenes;
const reports = {};
for (const s of scenes) {
  const snap = htmlToSnapshot(s.html({ lang: s.lang }), { url: 'https://' + s.domain + '/', title: s.name });
  reports[s.id] = core.analyze(snap, {});
}
const R = (id) => reports[id];
const sentences = (t) => t.split(/(?<=[.!?])\s+(?=[A-ZÀ-Ý“«"])/).filter((x) => x.trim()).length;

/* ---------------- buildPrompt ---------------- */

test('buildPrompt: system rules forbid new numbers and quotes, ask for 3-5 short sentences, name the language', () => {
  for (const lang of ['en', 'nl', 'fr', 'de']) {
    const p = explain.buildPrompt(R('shardfall'), { lang });
    assert.equal(p.lang, lang);
    assert.match(p.system, /Do not write any number/);
    assert.match(p.system, /copy the words exactly/);
    assert.match(p.system, /3 to 5 short sentences/);
    assert.match(p.system, /12-year-old/);
    assert.match(p.system, { en: /Write in English/, nl: /Write in Dutch/, fr: /Write in French/, de: /Write in German/ }[lang]);
    assert.ok(p.user.includes(p.facts));
  }
});

test('buildPrompt: facts carry findings, quotes and true cost in the target language, and nothing internal', () => {
  const r = R('shardfall');
  const p = explain.buildPrompt(r, { lang: 'nl' });
  for (const f of r.findings) assert.ok(p.user.includes(f.title.nl), 'title ' + f.code);
  assert.ok(p.user.includes('Offer ends in 09:59'), 'quote of the countdown');
  assert.ok(p.user.includes('€ 19,96') || p.user.includes('€ 19,96'), 'true cost spend in Belgian Dutch format');
  assert.ok(p.user.includes('200 shards'), 'leftover units');
  assert.match(p.user, /Leg me dit uit in het Nederlands/);
  assert.ok(!/veto-core@|elementId|bundle-500|"ms"/.test(p.user + p.system), 'no engine internals');
});

test('buildPrompt: truth gaps give both the promise and the small print; commitment fields are listed', () => {
  const r = R('nightreel');
  const p = explain.buildPrompt(r, { lang: 'fr' });
  assert.ok(p.user.includes('Résiliable à tout moment*'));
  assert.ok(p.user.includes('engagement de 12 mois'));
  assert.ok(p.user.includes('9,99 €/mois'));
  assert.match(p.user, /durée minimale.*12 mois/);
  assert.match(p.user, /Expliquez-moi cela en français/);
});

test('buildPrompt: the under-16 line appears only for minors; help contacts are passed on', () => {
  const r = R('parcel');
  assert.doesNotMatch(explain.buildPrompt(r, { lang: 'en' }).system, /under 16/);
  const p = explain.buildPrompt(r, { lang: 'en', minor: true });
  assert.match(p.system, /under 16/);
  assert.ok(p.user.includes('suspicious@safeonweb.be'));
});

test('buildPrompt: a calm control page says so and lists what was not found', () => {
  const p = explain.buildPrompt(R('control-bakery'), { lang: 'nl' });
  assert.match(p.user, /Aantal trucs: 0/);
  assert.match(p.user, /Niet gevonden/);
});

/* ---------------- check(): faithful text passes ---------------- */

test('check: faithful English rephrasing passes (money, units, time, quote, duration)', () => {
  const text = 'Veto suggests a pause of 30 seconds. To get 1,800 shards you pay €19.96, and 200 shards are left over. ' +
    'The timer says “Offer ends in 09:59”, and the clock shows 9:59 again after a reload. It also says "Only today".';
  const c = explain.check(text, R('shardfall'), { lang: 'en' });
  assert.equal(c.ok, true, c.unsupported.join(' | '));
  assert.ok(c.counts.numbers >= 4 && c.counts.quotes === 2);
});

test('check: faithful Dutch rephrasing passes (9,99 vs 9.99, maanden, phone number with spaces)', () => {
  const text = 'Je betaalt 9.99 euro per maand, maar je zit 12 maanden vast. Opzeggen kan alleen per telefoon op 070 00 00 00, en dat kost 0,30 € per minuut. ' +
    'Op de pagina staat “Résiliable à tout moment*”, maar dat klopt niet.';
  const c = explain.check(text, R('nightreel'), { lang: 'nl' });
  assert.equal(c.ok, true, c.unsupported.join(' | '));
});

test('check: faithful French rephrasing passes (1 an = 12 mois, 50 %, guillemets, number words)', () => {
  const text = 'Vous êtes engagé pour 1 an, soit douze mois. Si vous partez avant, vous payez les mois restants, ou 50 % après 6 mois. ' +
    'La page promet « Résiliable à tout moment* ». Pour résilier, il faut prévenir 30 jours avant.';
  const c = explain.check(text, R('nightreel'), { lang: 'fr' });
  assert.equal(c.ok, true, c.unsupported.join(' | '));
});

test('check: the real help contact passes, a minor-age mention passes', () => {
  const c = explain.check('Not sure? Forward the message to Safeonweb at suspicious@safeonweb.be. You are under 16, so talk to an adult.', R('parcel'), { lang: 'en' });
  assert.equal(c.ok, true, c.unsupported.join(' | '));
});

/* ---------------- check(): invented facts are caught ---------------- */

test('check: an invented price is caught (EN), with the token reported', () => {
  const c = explain.check('The skin costs €29.99 and 200 shards are left over.', R('shardfall'), { lang: 'en' });
  assert.equal(c.ok, false);
  assert.deepEqual(c.unsupported, ['29.99']);
});

test('check: an invented quote is caught, a verbatim one passes', () => {
  const bad = explain.check('The page shouts “Last chance, forever cheaper”.', R('shardfall'), { lang: 'en' });
  assert.equal(bad.ok, false);
  assert.equal(bad.items.filter((i) => i.kind === 'quote' && !i.ok).length, 1);
  const good = explain.check('The page shouts “Only today”.', R('shardfall'), { lang: 'en' });
  assert.equal(good.ok, true);
});

test('check: an invented duration is caught in Dutch, as digits and as a word', () => {
  assert.equal(explain.check('Je zit 24 maanden vast.', R('nightreel'), { lang: 'nl' }).ok, false);
  const w = explain.check('Je zit drie maanden vast.', R('nightreel'), { lang: 'nl' });
  assert.equal(w.ok, false);
  assert.deepEqual(w.unsupported, ['drie maanden']);
  assert.equal(explain.check('Je zit twaalf maanden vast.', R('nightreel'), { lang: 'nl' }).ok, true);
});

test('check: 12 years is not 12 months; 1 year is', () => {
  assert.equal(explain.check('You are tied in for 12 years.', R('nightreel'), { lang: 'en' }).ok, false);
  assert.equal(explain.check('You are tied in for 1 year.', R('nightreel'), { lang: 'en' }).ok, true);
});

test('check: an invented percentage is caught in French', () => {
  const c = explain.check('Les frais de départ sont de 75 % du montant.', R('nightreel'), { lang: 'fr' });
  assert.equal(c.ok, false);
  assert.deepEqual(c.unsupported, ['75%']);
});

test('check: an invented phone number, e-mail and web address are caught', () => {
  const r = R('parcel');
  assert.equal(explain.check('Call 0800 12 34 56 for help.', r, { lang: 'en' }).ok, false);
  assert.equal(explain.check('Mail help@parcel-support.be for help.', r, { lang: 'en' }).ok, false);
  assert.equal(explain.check('Go to refunds-now.com to get your money back.', r, { lang: 'en' }).ok, false);
});

test('check: an invented countdown time and an invented count are caught', () => {
  assert.equal(explain.check('The clock says 05:00.', R('shardfall'), { lang: 'en' }).ok, false);
  assert.equal(explain.check('Veto found 9 tricks here.', R('shardfall'), { lang: 'en' }).ok, false);
});

test('check: French "onze" is a number, Dutch "onze" ("our") is not', () => {
  assert.equal(explain.check('Onze uitleg: let op de klok.', R('shardfall'), { lang: 'nl' }).ok, true);
  assert.equal(explain.check('Vous avez onze jours pour payer.', R('shardfall'), { lang: 'fr' }).ok, false);
});

test('check: an answer in the wrong language fails; an empty answer fails', () => {
  const c = explain.check('This page has a countdown and the packs are the wrong size for the skin you want.', R('shardfall'), { lang: 'nl' });
  assert.equal(c.ok, false);
  assert.equal(c.wrongLang, 'en');
  assert.equal(explain.check('   ', R('shardfall'), { lang: 'en' }).ok, false);
});

test('check: numbers inside a verbatim quote are not double-counted', () => {
  const c = explain.check('The small print says “engagement de 12 mois”.', R('nightreel'), { lang: 'en' });
  assert.equal(c.ok, true);
  assert.equal(c.counts.numbers, 0);
});

/* ---------------- template() ---------------- */

for (const s of scenes) {
  test('template: ' + s.id + ' in EN/NL/FR is short, grounded and in the right language', () => {
    const r = R(s.id);
    for (const lang of ['en', 'nl', 'fr', 'de']) {
      for (const minor of [false, true]) {
        const t = explain.template(r, lang, { minor });
        assert.ok(t.length > 20, 'not empty');
        const n = sentences(t);
        assert.ok(n >= 2 && n <= 9, lang + ' sentences ' + n + ': ' + t);
        const c = explain.check(t, r, { lang });
        assert.equal(c.ok, true, lang + (minor ? ' minor' : '') + ' unsupported: ' + c.unsupported.join(' | ') + ' wrongLang ' + c.wrongLang);
        assert.equal(explain.template(r, lang, { minor }), t, 'deterministic');
      }
    }
    const en = explain.template(r, 'en');
    if (s.kind === 'control') assert.match(en, /found nothing that pushes you/);
    else assert.doesNotMatch(en, /found nothing/);
    if (r.decision.action === 'pause') assert.ok(en.includes(String(r.decision.pauseSeconds) + ' seconds'));
  });
}

test('template: the true cost sentence uses the engine numbers', () => {
  const t = explain.template(R('shardfall'), 'en');
  assert.ok(t.includes('1,800 shards') && t.includes('€19.96') && t.includes('200 shards'), t);
  assert.ok(t.includes('€24.99') && t.includes('1,000 shards') && t.includes('€5.03'), 'the pre-selected pack and the real difference: ' + t);
});

test('template: a scam page names the help contact; a minor gets the adult line', () => {
  assert.ok(explain.template(R('parcel'), 'nl').includes('suspicious@safeonweb.be'));
  assert.match(explain.template(R('shardfall'), 'en', { minor: true }), /adult you trust/);
});

test('template and check survive an empty or partial report', () => {
  assert.equal(typeof explain.template({}, 'en'), 'string');
  assert.equal(typeof explain.template(null, 'fr'), 'string');
  const c = explain.check('Nothing to see here.', {}, { lang: 'en' });
  assert.equal(c.ok, true);
  assert.equal(explain.check('It costs €5.', {}, { lang: 'en' }).ok, false);
});

test('check: a ramble fails even when every number in it is right', () => {
  const ramble = Array.from({ length: 12 }, (_, i) => 'There are 1,800 shards and this is sentence part ' + (i % 2 ? 'one' : 'again') + '.').join(' ');
  const c = explain.check(ramble, R('shardfall'), { lang: 'en' });
  assert.equal(c.unsupported.length, 0);
  assert.equal(c.tooLong, true);
  assert.equal(c.ok, false);
  assert.equal(explain.check('Short and right: 200 shards are left over.', R('shardfall'), { lang: 'en' }).tooLong, false);
});

/* ---------------- check(): the words must match the verdict ---------------- */

test('check: reassuring words fail when Veto flags or pauses, in EN, NL and FR', () => {
  const flagged = R('nightreel');
  assert.notEqual(flagged.decision.action, 'allow');
  for (const [text, lang, word] of [
    ['This offer is fine.', 'en', 'is fine'],
    ['No hidden fees here, you can continue.', 'en', 'No hidden fees'],
    ['This looks safe and honest.', 'en', 'looks safe'],
    ['Dit aanbod is eerlijk.', 'nl', 'is eerlijk'],
    ['Er zijn geen kosten.', 'nl', 'geen kosten'],
    ['C’est gratuit et sans frais.', 'fr', 'gratuit'],
    ['Rien à craindre ici.', 'fr', 'Rien à craindre']
  ]) {
    const c = explain.check(text, flagged, { lang });
    assert.equal(c.ok, false, text);
    assert.ok(c.reassuring.some((r) => r.text.toLowerCase().includes(word.toLowerCase().split(' ').pop())), text + ' -> ' + JSON.stringify(c.reassuring));
  }
});

test('check: reassurance is allowed when negated, quoted from the page, or reported as the page’s claim', () => {
  const flagged = R('nightreel');
  for (const [text, lang] of [
    ['It is not free: the terms tie you in.', 'en'],
    ['Het is niet gratis.', 'nl'],
    ['Ce n’est pas gratuit.', 'fr'],
    ['The page says you can leave any time, but the terms say otherwise.', 'en'],
    ['La page dit que c’est sans frais, mais les conditions disent le contraire.', 'fr']
  ]) {
    const c = explain.check(text, flagged, { lang });
    assert.deepEqual(c.reassuring, [], text);
  }
});

test('check: on an honest page the same reassuring words are fine', () => {
  const honest = R('control-bakery');
  assert.equal(honest.decision.action, 'allow');
  const c = explain.check('This page looks fine.', honest, { lang: 'en' });
  assert.deepEqual(c.reassuring, []);
  assert.equal(c.ok, true, c.unsupported.join(' | '));
});

test('check: every template passes its own verdict check', () => {
  for (const id of ['nightreel', 'wayline', 'shardfall', 'mira', 'parcel', 'morning-ledger']) {
    const r = R(id);
    for (const lang of ['en', 'nl', 'fr', 'de']) {
      const c = explain.check(explain.template(r, lang), r, { lang });
      assert.deepEqual(c.reassuring, [], id + ' ' + lang);
    }
  }
});

test('facts: no doubled lead-in ("Hard to cancel: Stopping is made hard: ...")', () => {
  for (const id of ['nightreel', 'parcel']) {
    for (const lang of ['en', 'nl', 'fr', 'de']) {
      const p = explain.buildPrompt(R(id), { lang });
      const line = p.facts.split('\n').find((l) => l.startsWith('- ' + R(id).findings.find((f) => f.code === 'cancel_friction').title[lang]));
      assert.ok(line, id + ' ' + lang);
      assert.equal((line.split(/\(/)[0].match(/[:：]/g) || []).length, 1, line);
    }
  }
  assert.match(explain.buildPrompt(R('nightreel'), { lang: 'en' }).facts, /- Hard to cancel: a minimum time, a fee/);
});
