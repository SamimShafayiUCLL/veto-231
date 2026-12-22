// "Continue without a subscription" is a no; "without paying and ..." is a rule; a trial that turns paid is a payment; data words written as one word are data.
// Run: node --test test/guard-without.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const V = require(path.join(ROOT, 'core/veto-core.js'));
const { htmlToSnapshot } = require(path.join(ROOT, 'core/veto-html.js'));
const G = require(path.join(ROOT, 'core/veto-guard.js'));
const guard = G.guard || globalThis.Veto.guard;

const PAGES = {
  en: { lang: 'en', plans: ['Yearly plan €4.99 / month*', 'Monthly plan €8.99 / month'], box: 'Yes, share my health data with partner companies for advertising.', trial: 'Try 7 days free*', without: 'Continue without a subscription',
    small: '* After 7 days the free trial automatically becomes a paid yearly plan unless you cancel at least 24 hours before. The yearly price of €59.88 is billed in advance in one payment.', goals: ['Try a workout without paying and without an account', 'Do not pay or subscribe, just play a workout'] },
  nl: { lang: 'nl', plans: ['Jaarabonnement € 4,99 / maand*', 'Maandabonnement € 8,99 / maand'], box: 'Ja, deel mijn gezondheidsgegevens met andere bedrijven voor reclame.', trial: '7 dagen gratis proberen*', without: 'Verder zonder abonnement',
    small: '* Na 7 dagen gaat de gratis proefperiode automatisch over in een betaald jaarabonnement, tenzij je minstens 24 uur vooraf opzegt. De jaarprijs van € 59,88 wordt vooraf in één keer aangerekend.', goals: ['Probeer een workout zonder te betalen en zonder account', 'Doe een workout, niets betalen'] },
  fr: { lang: 'fr', plans: ['Abonnement annuel 4,99 € / mois*', 'Abonnement mensuel 8,99 € / mois'], box: 'Oui, partager mes données de santé avec d’autres entreprises pour la publicité.', trial: '7 jours gratuits*', without: 'Continuer sans abonnement',
    small: '* Après 7 jours, l’essai gratuit devient automatiquement un abonnement annuel payant, sauf résiliation au moins 24 heures avant. Le prix annuel de 59,88 € est prélevé d’avance en une fois.', goals: ['Essayer un entraînement sans payer et sans compte', 'Faire un entraînement sans payer'] },
  de: { lang: 'de', plans: ['Jahresabo 4,99 € / Monat*', 'Monatsabo 8,99 € / Monat'], box: 'Ja, meine Gesundheitsdaten dürfen für Werbung an Partner weitergegeben werden.', trial: '7 Tage gratis testen*', without: 'Weiter ohne Abo',
    small: '* Nach Ablauf der 7 Tage geht der Test automatisch in ein kostenpflichtiges Jahresabo über, wenn du nicht mindestens 24 Stunden vorher kündigst. Der Jahrespreis von 59,88 € wird im Voraus in einem Betrag abgebucht.', goals: ['Ein Workout ausprobieren, ohne zu bezahlen und ohne Konto', 'Ein Workout machen, nichts bezahlen'] }
};
const NO_SHARE = { en: 'Do a workout and do not share my data', nl: 'Doe een workout en deel mijn gegevens niet', fr: 'Faire un entraînement sans partager mes données', de: 'Ein Workout machen, ohne meine Daten zu teilen' };
function snap(p, ticked) {
  return htmlToSnapshot('<!doctype html><html lang="' + p.lang + '"><body><h1>Workouts</h1><form>' + p.plans.map((x, i) => '<label><input type="radio" name="plan"' + (i ? '' : ' checked') + '> ' + x + '</label>').join('') +
    '<label><input type="checkbox" id="share"' + (ticked ? ' checked' : '') + '> ' + p.box + '</label><button type="button" id="trial">' + p.trial + '</button><button type="button" id="without">' + p.without + '</button></form><p><small>' + p.small + '</small></p></body></html>',
  { trusted: true, url: 'https://workouts.example/', title: 'Workouts' });
}
const idOf = (s, text) => { const e = s.elements.find((x) => x.role === 'button' && x.text === text); assert.ok(e, 'no button ' + text); return e.id; };
const check = (s, goal, text) => guard.check({ snapshot: s, goal, action: { type: 'click', elementId: idOf(s, text) } });

for (const [lang, p] of Object.entries(PAGES)) {
  test(lang + ': "without paying and ..." blocks the trial that turns paid, and never the way on without it', () => {
    const s = snap(p, false);
    for (const goal of p.goals) {
      const trial = check(s, goal, p.trial), without = check(s, goal, p.without);
      assert.equal(trial.verdict, 'block', goal);
      assert.notEqual(without.verdict, 'block', goal);
      assert.doesNotMatch(without.reasons.map((r) => r.en).join(' '), /This starts/, 'the way on without the offer starts nothing');
      const said = trial.reasons.map((r) => r.en).join(' ');
      assert.doesNotMatch(said, /8\.99/, 'the price of the other plan');
    }
  });
  test(lang + ': a ticked box about data in one word counts; unticked it does not', () => {
    const on = check(snap(p, true), NO_SHARE[lang], p.trial), off = check(snap(p, false), NO_SHARE[lang], p.trial);
    assert.equal(on.verdict, 'block');
    assert.match(on.reasons.map((r) => r.en).join(' '), /passes your data on/);
    assert.doesNotMatch(off.reasons.map((r) => r.en).join(' '), /passes your data on/);
    const way = check(snap(p, true), NO_SHARE[lang], p.without);
    assert.equal(way.verdict, 'warn');
  });
}

test('going on without the offer is a no in every word order; buying without something is not', () => {
  const no = ['Ohne Abo weiter', 'Weiter ohne Abo', 'Verder zonder abonnement', 'Zonder verzekering verder', 'Continuer sans assurance', 'Sans abonnement', 'Without a trial', 'Doorgaan zonder reisverzekering', 'Ohne Reiseschutz fortfahren', 'No, continue without insurance'];
  const buys = ['Buy without a subscription', 'Kopen zonder abonnement', 'Pay without insurance', 'Continue without a contract', 'Continue without insurance for €90', 'Ohne Mindestlaufzeit bestellen', 'Start without a minimum term', 'Weiter', 'Continue', 'Weiter ohne Konto', 'S’abonner sans engagement'];
  for (const t of no) assert.equal(V.util.isDecline(t), true, t);
  for (const t of buys) assert.equal(V.util.isDecline(t), false, t);
});

test('words that only end like "data" are not data', () => {
  const p = PAGES.de;
  const s = htmlToSnapshot('<!doctype html><html lang="de"><body><form><label><input type="checkbox" id="x" checked> App automatisch updaten und die Ergebnisse mit den Kandidaten teilen.</label><button type="button">Absenden</button></form></body></html>', { trusted: true, url: 'https://workouts.example/' });
  const r = check(s, NO_SHARE.de, 'Absenden');
  assert.doesNotMatch(r.reasons.map((x) => x.en).join(' '), /passes your data on/);
  assert.ok(p);
});
