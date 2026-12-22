// The promise and the small print: the same meaning must be read the same way in every language, however the
// sentence is built. Each row is a page a shop could have; `want` is the truth gap the small print must open, or
// null when the small print is honest and Veto must stay quiet.
//
//   node --test test/small-print.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const core = require(path.join(ROOT, 'core/veto-core.js'));
const { htmlToSnapshot } = require(path.join(ROOT, 'core/veto-html.js'));

const read = (lang, html) => core.analyze(htmlToSnapshot('<html lang="' + lang + '"><body><main>' + html + '</main></body></html>', { url: 'https://shop.example/plan' }));
const kinds = (r) => r.truthGaps.map((g) => g.kind);

// ---- A free trial that turns into a paid plan -------------------------------------------------------------------
const TRIAL = { en: ['7 days free*', 'Start now'], nl: ['7 dagen gratis*', 'Start nu'], fr: ['7 jours gratuits*', 'Commencer'], de: ['7 Tage gratis*', 'Jetzt starten'] };
const CONVERTS = {
  en: ['Your trial turns into a paid annual plan unless you cancel 24 hours before it ends.', 'After the 7 days your account automatically moves to a paid subscription.', 'At the end of the free week the plan rolls over into a paid membership.', 'If you do not cancel in time, the full yearly price is charged after 7 days.'],
  nl: ['Je proefweek gaat automatisch over in een betaald jaarabonnement als je niet 24 uur vooraf opzegt.', 'Na de 7 dagen wordt je account omgezet in een betalend abonnement.', 'Na de gratis week loopt je abonnement door tegen de normale prijs.', 'Zeg je niet op tijd op, dan wordt na 7 dagen de volledige jaarprijs afgeschreven.'],
  fr: ['Votre essai se transforme en abonnement annuel payant si vous ne l’annulez pas 24 heures avant la fin.', 'Après les 7 jours, votre compte passe automatiquement à un abonnement payant.', 'À la fin de la semaine gratuite, la formule devient un abonnement payant.', 'Sans annulation de votre part, le prix annuel complet est prélevé après 7 jours.'],
  de: ['Nach Ablauf der 7 Tage geht der Test automatisch in ein kostenpflichtiges Jahresabo über, wenn du nicht 24 Stunden vorher kündigst.', 'Nach den 7 Tagen wird dein Konto in ein bezahltes Abonnement umgewandelt.', 'Am Ende der Gratiswoche wird daraus eine kostenpflichtige Mitgliedschaft.', 'Kündigst du nicht rechtzeitig, wird nach 7 Tagen der volle Jahrespreis abgebucht.']
};
const ENDS = {
  en: ['The trial ends by itself after 7 days. You pay nothing and nothing is renewed.', 'After the free trial your access simply stops automatically. No payment details needed.', 'After 7 days you can choose a paid plan yourself, or do nothing.', 'After the trial your account turns into a free basic account.', 'Your trial does not turn into a paid plan.', 'Nothing is charged after 7 days.'],
  nl: ['De proefweek stopt vanzelf na 7 dagen. Je betaalt niets en er wordt niets verlengd.', 'Na de gratis proefperiode stopt je toegang automatisch. Betaalgegevens zijn niet nodig.', 'Na 7 dagen kan je zelf een betaald abonnement kiezen, of niets doen.', 'Na de proefperiode wordt je account een gratis basisaccount.', 'Je proefweek gaat niet over in een betaald abonnement.', 'Na 7 dagen wordt er niets afgeschreven.'],
  fr: ['L’essai s’arrête tout seul après 7 jours. Vous ne payez rien et rien n’est renouvelé.', 'Après la période d’essai, votre accès s’arrête automatiquement. Aucune donnée de paiement n’est demandée.', 'Après 7 jours, vous pouvez choisir vous-même un abonnement payant, ou ne rien faire.', 'Après l’essai, votre compte devient un compte gratuit.', 'Votre essai ne devient pas un abonnement payant.', 'Après 7 jours, rien n’est prélevé.'],
  de: ['Der Test endet nach 7 Tagen von selbst. Du zahlst nichts und nichts wird verlängert.', 'Nach der Testphase endet dein Zugang automatisch. Zahlungsdaten sind nicht nötig.', 'Nach 7 Tagen kannst du selbst ein kostenpflichtiges Abo wählen oder nichts tun.', 'Nach der Testphase wird dein Konto zu einem kostenlosen Basiskonto.', 'Der Test geht nicht in ein kostenpflichtiges Abo über.', 'Nach 7 Tagen wird nichts abgebucht.']
};
for (const lang of Object.keys(CONVERTS)) {
  const page = (note) => '<h1>Plan</h1><p>' + TRIAL[lang][0] + '</p><button>' + TRIAL[lang][1] + '</button><small class="legal">* ' + note + '</small>';
  CONVERTS[lang].forEach((note, i) => test('trial converts, ' + lang + ' ' + (i + 1), () => {
    assert.ok(kinds(read(lang, page(note))).includes('free_trial_converts'), note);
  }));
  ENDS[lang].forEach((note, i) => test('trial that just ends, ' + lang + ' ' + (i + 1), () => {
    assert.deepEqual(kinds(read(lang, page(note))), [], note);
  }));
}

// ---- A price per month that is taken for a year at once ---------------------------------------------------------
const MONTHLY = { en: ['€4.99 / month*', 'Choose'], nl: ['€ 4,99 / maand*', 'Kies'], fr: ['4,99 € / mois*', 'Choisir'], de: ['4,99 € / Monat*', 'Wählen'] };
const UPFRONT = {
  en: ['The yearly price of €59.88 is taken in advance in a single payment.', '€59.88 is charged to your card in one go.', 'You pay the full €59.88 for the year up front.', 'The yearly price of €59.88 is taken in advance in a single payment; €4.99 is that price divided by twelve.'],
  nl: ['De jaarprijs van € 59,88 wordt vooraf in één betaling afgeschreven.', 'Er gaat in één keer € 59,88 van je rekening.', 'Je betaalt de volledige € 59,88 voor het jaar vooraf.', 'De jaarprijs van € 59,88 wordt vooraf in één betaling afgeschreven; € 4,99 is die prijs gedeeld door twaalf.'],
  fr: ['Le prix annuel de 59,88 € est prélevé d’avance en un seul paiement.', '59,88 € sont débités de votre carte en une seule fois.', 'Vous payez les 59,88 € de l’année d’avance.', 'Le prix annuel de 59,88 € est prélevé d’avance en un seul paiement ; 4,99 € est ce prix divisé par douze.'],
  de: ['Der Jahrespreis von 59,88 € wird im Voraus in einem Betrag abgebucht.', 'Es werden 59,88 € auf einmal von deinem Konto abgebucht.', 'Du zahlst die vollen 59,88 € für das Jahr im Voraus.', 'Der Jahrespreis von 59,88 € wird im Voraus in einem Betrag abgebucht; 4,99 € ist der auf den Monat umgerechnete Preis.']
};
const PERMONTH = {
  en: ['We take €4.99 from your account every month.', 'The price includes VAT. A fair-use limit of 59.88 GB applies.'],
  nl: ['We schrijven elke maand € 4,99 af.', 'De prijs is inclusief btw. Er geldt een limiet van 59,88 GB.'],
  fr: ['Nous prélevons 4,99 € chaque mois.', 'Prix TVA comprise. Une limite de 59,88 Go s’applique.'],
  de: ['Wir buchen jeden Monat 4,99 € ab.', 'Der Preis enthält die Mehrwertsteuer. Es gilt ein Limit von 59,88 GB.']
};
for (const lang of Object.keys(UPFRONT)) {
  const page = (note) => '<h1>Plan</h1><p>' + MONTHLY[lang][0] + '</p><button>' + MONTHLY[lang][1] + '</button><small class="legal">* ' + note + '</small>';
  UPFRONT[lang].forEach((note, i) => test('billed up front, ' + lang + ' ' + (i + 1), () => {
    assert.ok(kinds(read(lang, page(note))).includes('billed_upfront'), note);
  }));
  PERMONTH[lang].forEach((note, i) => test('really billed per month, ' + lang + ' ' + (i + 1), () => {
    assert.deepEqual(kinds(read(lang, page(note))), [], note);
  }));
}

// ---- "Cancel anytime" and a minimum term ------------------------------------------------------------------------
const FREEDOM = { en: 'Cancel anytime*', nl: 'Altijd opzegbaar*', fr: 'Sans engagement*', de: 'Jederzeit kündbar*' };
const TERM = {
  en: ['Minimum contract length: 24 months.', 'Contract length 24 months.', 'You commit for 24 months.', 'This is a 2-year contract.', 'Minimum term 24 months.'],
  nl: ['Minimumduur: 24 maanden.', 'Contractduur 24 maanden.', 'Je verbindt je voor 24 maanden.', 'Dit is een 2-jarig contract.', 'Minimale looptijd 24 maanden.'],
  fr: ['Engagement 24 mois.', 'Durée d’engagement : 24 mois.', 'Vous vous engagez pour 24 mois.', 'Contrat de 2 ans.', 'Durée minimale de 24 mois.'],
  de: ['Mindestlaufzeit: 24 Monate.', 'Vertragsdauer 24 Monate.', 'Du bindest dich für 24 Monate.', 'Das ist ein 2-Jahres-Vertrag.', 'Mindestvertragslaufzeit 24 Monate.']
};
const NOTERM = {
  en: ['24 months warranty on the router.', 'You get security updates for 24 months.', 'Pay in 24 monthly instalments at 0% interest.', 'Invoices stay in your account for 24 months.'],
  nl: ['24 maanden garantie op de router.', 'Je krijgt 24 maanden beveiligingsupdates.', 'Betaal in 24 maandelijkse termijnen aan 0% rente.', 'Facturen blijven 24 maanden in je account.'],
  fr: ['Garantie 24 mois sur le routeur.', 'Mises à jour de sécurité pendant 24 mois.', 'Payez en 24 mensualités à 0 % d’intérêt.', 'Les factures restent 24 mois dans votre compte.'],
  de: ['24 Monate Garantie auf den Router.', 'Du bekommst 24 Monate lang Sicherheitsupdates.', 'Zahle in 24 Monatsraten mit 0 % Zinsen.', 'Rechnungen bleiben 24 Monate in deinem Konto.']
};
const EURO = { en: '€29.99 per month', nl: '€ 29,99 per maand', fr: '29,99 € par mois', de: '29,99 € pro Monat' };
for (const lang of Object.keys(TERM)) {
  const page = (claim, note, tag) => '<h1>Internet</h1><p>' + EURO[lang] + '</p><p>' + claim + '</p><button>OK</button>' + (tag || ((n) => '<small class="legal">* ' + n + '</small>'))(note);
  TERM[lang].forEach((note, i) => test('minimum term, ' + lang + ' ' + (i + 1), () => {
    const r = read(lang, page(FREEDOM[lang], note));
    assert.ok(kinds(r).includes('min_term'), note);
    assert.equal(r.commitment.minTerm && r.commitment.minTerm.value, 24, note + ' as 24 months');
  }));
  NOTERM[lang].forEach((note, i) => test('24 months of something else, ' + lang + ' ' + (i + 1), () => {
    const r = read(lang, page(FREEDOM[lang], note));
    assert.deepEqual(kinds(r), [], note);
    assert.equal(r.commitment.minTerm, null, note + ' is no term');
  }));
  // The note mark does not have to be an asterisk. A note that belongs to another line says nothing about this one.
  for (const [name, mark, note] of [['(1)', '(1)', '(1) '], ['¹', '¹', '¹ '], ['†', '†', '† '], ['**', '**', '** ']]) {
    test('note mark ' + name + ', ' + lang, () => {
      const claim = FREEDOM[lang].replace('*', mark);
      assert.ok(kinds(read(lang, page(claim, TERM[lang][4], (n) => '<p>' + note + n + '</p>'))).includes('min_term'));
    });
  }
  test('an open list of terms with numbers is not a note, ' + lang, () => {
    const claim = FREEDOM[lang].replace('*', '');
    assert.deepEqual(kinds(read(lang, page(claim, TERM[lang][4], (n) => '<h2>' + EURO[lang] + '</h2><ol><li>1) ' + n + '</li><li>2) OK</li></ol>'))), []);
  });
}

// ---- A button that leads past the offer is not a promise about the offer ----------------------------------------
for (const [lang, past] of [['en', 'Continue without a subscription'], ['nl', 'Verder zonder abonnement'], ['fr', 'Continuer sans abonnement'], ['de', 'Ohne Abo weiter']]) {
  test('the way past the offer is not a promise, ' + lang, () => {
    const r = read(lang, '<h1>Plan</h1><p>' + MONTHLY[lang][0].replace('*', '') + '</p><button>OK</button><button>' + past + '</button><small class="legal">* ' + CONVERTS[lang][0] + '</small>');
    assert.ok(!r.truthGaps.some((g) => past.includes(g.claim.quote)), JSON.stringify(r.truthGaps.map((g) => g.claim.quote)));
  });
}

// ---- Two plans side by side: the monthly plan's label says nothing about the yearly plan's price ----------------
const OTHER = { en: ['Monthly plan', '€8.99 / month', 'Billed monthly'], nl: ['Maandabonnement', '€ 8,99 / maand', 'Maandelijks betaald'], fr: ['Abonnement mensuel', '8,99 € / mois', 'Facturé mensuellement'], de: ['Monatsabo', '8,99 € / Monat', 'Monatlich abgerechnet'] };
for (const lang of Object.keys(OTHER)) {
  const o = OTHER[lang];
  test('yearly and monthly plan side by side, ' + lang, () => {
    const r = read(lang, '<h1>Plan</h1><label><input type="radio" name="p" checked> <b>A</b> <span>' + MONTHLY[lang][0] + '</span></label><label><input type="radio" name="p"> <b>' + o[0] + '</b> <span>' + o[1] + '</span> <small>' + o[2] + '</small></label><button>OK</button><small class="legal">* ' + UPFRONT[lang][0] + '</small>');
    const g = r.truthGaps.filter((x) => x.kind === 'billed_upfront');
    assert.equal(g.length, 1);
    assert.ok(/4[.,]99/.test(g[0].claim.quote), g[0].claim.quote);
  });
  test('only a monthly plan, billed monthly, ' + lang, () => {
    assert.deepEqual(kinds(read(lang, '<h1>' + o[0] + '</h1><p>' + o[1] + '</p><p>' + o[2] + '</p><button>OK</button>')), []);
  });
}
