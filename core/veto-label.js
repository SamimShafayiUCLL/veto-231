/* Veto Commitment Label (core/veto-label.js).
   A nutrition label, but for commitments: what a customer agrees to, in one fixed format, each line with the
   sentence it comes from. Two faces of one object:
   - json: schema 'veto-commitment-label/0.1', meant to be published at /.well-known/veto-label.json so an AI agent
     can read the commitments of an offer without parsing the page;
   - html: a printable black-and-white card with food-label typography.
   Veto.label.verify(label, snapshot) re-reads the page and lists every line where the published label and the page
   (or its fine print) disagree.

   API
     Veto.label.fromReport(report, { business: { name, domain }, snapshot?, lang?, date? }) -> { json, html }
     Veto.label.render(json, { lang? }) -> html string
     Veto.label.verify(labelJson | string, snapshot | html string, { lang? }) -> { ok, schemaOk, mismatches, checked, pageLabel }
     Veto.label.SCHEMA, Veto.label.LINES, Veto.label.TEXT

   Pure, synchronous, no DOM, no network. UMD: window.Veto.label in the browser, module.exports.label in Node. */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Veto = root.Veto || {}; Object.assign(root.Veto, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const SCHEMA = 'veto-commitment-label/0.1';
  const VERSION = '0.1.0';
  const LANGS = ['en', 'nl', 'fr', 'de'];
  const LINES = ['price', 'billingPeriod', 'minimumTerm', 'noticePeriod', 'earlyCancelFee', 'autoRenew', 'cancel', 'humanContact', 'virtualCurrency'];

  // The engine, for verify(). In Node, require the core next to this file; in the browser, read window.Veto.
  function engine() {
    const out = {};
    if (typeof module === 'object' && module.exports && typeof require === 'function') {
      ['./veto-i18n.js', './veto-tiny-weights.js', './veto-tiny.js', './veto-core.js', './veto-html.js'].forEach(function (f) {
        try { const m = require(f); if (m && typeof m === 'object') Object.assign(out, m); } catch (e) { /* optional part missing */ }
      });
    }
    const V = root && root.Veto ? root.Veto : {};
    if (!out.analyze && V.analyze) out.analyze = V.analyze;
    if (!out.htmlToSnapshot && V.htmlToSnapshot) out.htmlToSnapshot = V.htmlToSnapshot;
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Words (EN / NL / FR)                                               */
  /* ------------------------------------------------------------------ */
  const T = {
    title: { en: 'Commitment facts', nl: 'Verbintenis in het kort', fr: 'Votre engagement en bref', de: 'Vertrag in Kürze' },
    sub: { en: 'What you agree to when you sign up', nl: 'Waar je mee akkoord gaat als je je inschrijft', fr: 'Ce que vous acceptez en vous inscrivant', de: 'Wozu du dich bei der Anmeldung verpflichtest' },
    line: {
      price: { en: 'Price, everything included', nl: 'Prijs, alles inbegrepen', fr: 'Prix, tout compris', de: 'Preis, alles inklusive' },
      billingPeriod: { en: 'You pay', nl: 'Je betaalt', fr: 'Vous payez', de: 'Du zahlst' },
      minimumTerm: { en: 'Minimum term', nl: 'Minimale looptijd', fr: 'Durée minimale', de: 'Mindestlaufzeit' },
      noticePeriod: { en: 'Notice to cancel', nl: 'Opzegtermijn', fr: 'Préavis de résiliation', de: 'Kündigungsfrist' },
      earlyCancelFee: { en: 'Fee to leave early', nl: 'Kosten bij vroeg opzeggen', fr: 'Frais de résiliation anticipée', de: 'Gebühr bei vorzeitigem Ende' },
      autoRenew: { en: 'Renews by itself', nl: 'Verlengt vanzelf', fr: 'Se renouvelle tout seul', de: 'Verlängert sich automatisch' },
      cancel: { en: 'How to cancel', nl: 'Zo zeg je op', fr: 'Comment résilier', de: 'So kündigst du' },
      humanContact: { en: 'A person to contact', nl: 'Een mens om te contacteren', fr: 'Une personne à contacter', de: 'Ein Mensch als Ansprechpartner' },
      virtualCurrency: { en: 'Game money rate', nl: 'Koers van het speelgeld', fr: 'Taux de la monnaie virtuelle', de: 'Kurs des Spielgelds' }
    },
    notStated: { en: 'Not stated', nl: 'Niet vermeld', fr: 'Non indiqué', de: 'Nicht angegeben' },
    notApplicable: { en: 'Does not apply', nl: 'Niet van toepassing', fr: 'Sans objet', de: 'Trifft nicht zu' },
    none: { en: 'None', nl: 'Geen', fr: 'Aucun', de: 'Keine' },
    yes: { en: 'Yes', nl: 'Ja', fr: 'Oui', de: 'Ja' },
    no: { en: 'No', nl: 'Nee', fr: 'Non', de: 'Nein' },
    finePrintOnly: { en: 'only in the fine print', nl: 'alleen in de kleine letters', fr: 'seulement dans les petits caractères', de: 'nur im Kleingedruckten' },
    warning: { en: 'Warning', nl: 'Let op', fr: 'Attention', de: 'Achtung' },
    pageSays: { en: 'The page says', nl: 'De pagina zegt', fr: 'La page dit', de: 'Die Seite sagt' },
    src: {
      page: { en: 'on the page', nl: 'op de pagina', fr: 'sur la page', de: 'auf der Seite' },
      terms: { en: 'in the terms', nl: 'in de voorwaarden', fr: 'dans les conditions', de: 'in den Bedingungen' },
      footnote: { en: 'in a footnote', nl: 'in een voetnoot', fr: 'dans une note', de: 'in einer Fußnote' },
      faq: { en: 'in the FAQ', nl: 'in de FAQ', fr: 'dans la FAQ', de: 'in den FAQ' },
      chat: { en: 'in the chat', nl: 'in de chat', fr: 'dans le chat', de: 'im Chat' },
      business: { en: 'stated by the business', nl: 'opgegeven door het bedrijf', fr: 'indiqué par l’entreprise', de: 'vom Unternehmen angegeben' }
    },
    every: {
      month: { en: 'Every month', nl: 'Elke maand', fr: 'Chaque mois', de: 'Jeden Monat' },
      year: { en: 'Every year', nl: 'Elk jaar', fr: 'Chaque année', de: 'Jedes Jahr' },
      week: { en: 'Every week', nl: 'Elke week', fr: 'Chaque semaine', de: 'Jede Woche' },
      quarter: { en: 'Every quarter', nl: 'Elk kwartaal', fr: 'Chaque trimestre', de: 'Jedes Quartal' },
      '4 weeks': { en: 'Every 4 weeks', nl: 'Elke 4 weken', fr: 'Toutes les 4 semaines', de: 'Alle 4 Wochen' },
      day: { en: 'Every day', nl: 'Elke dag', fr: 'Chaque jour', de: 'Jeden Tag' },
      once: { en: 'Once', nl: 'Eenmalig', fr: 'Une seule fois', de: 'Einmalig' }
    },
    per: {
      month: { en: 'per month', nl: 'per maand', fr: 'par mois', de: 'pro Monat' },
      year: { en: 'per year', nl: 'per jaar', fr: 'par an', de: 'pro Jahr' },
      week: { en: 'per week', nl: 'per week', fr: 'par semaine', de: 'pro Woche' },
      quarter: { en: 'per quarter', nl: 'per kwartaal', fr: 'par trimestre', de: 'pro Quartal' },
      '4 weeks': { en: 'per 4 weeks', nl: 'per 4 weken', fr: 'par 4 semaines', de: 'pro 4 Wochen' },
      day: { en: 'per day', nl: 'per dag', fr: 'par jour', de: 'pro Tag' }
    },
    months: { en: function (n) { return n + (n === 1 ? ' month' : ' months'); }, nl: function (n) { return n + (n === 1 ? ' maand' : ' maanden'); }, fr: function (n) { return n + ' mois'; }, de: function (n) { return n + (n === 1 ? ' Monat' : ' Monate'); } },
    days: { en: function (n) { return n + (n === 1 ? ' day' : ' days'); }, nl: function (n) { return n + (n === 1 ? ' dag' : ' dagen'); }, de: function (n) { return n + (n === 1 ? ' Tag' : ' Tage'); }, fr: function (n) { return n + (n === 1 ? ' jour' : ' jours'); } },
    renewFor: { en: function (m) { return 'Yes, for ' + T.months.en(m) + ' at a time'; }, nl: function (m) { return 'Ja, telkens ' + T.months.nl(m); }, fr: function (m) { return 'Oui, par période de ' + T.months.fr(m); }, de: function (m) { return 'Ja, jeweils um ' + T.months.de(m); } },
    channel: {
      online: { en: 'online', nl: 'online', fr: 'en ligne', de: 'online' },
      email: { en: 'by email', nl: 'per e-mail', fr: 'par e-mail', de: 'per E-Mail' },
      phone: { en: 'by phone', nl: 'telefonisch', fr: 'par téléphone', de: 'telefonisch' },
      post: { en: 'by post', nl: 'per brief', fr: 'par courrier', de: 'per Brief' },
      'in person': { en: 'in person', nl: 'ter plaatse', fr: 'sur place', de: 'vor Ort' }
    },
    only: { en: 'only', nl: 'enkel', fr: 'uniquement', de: 'nur' },
    or: { en: 'or', nl: 'of', fr: 'ou', de: 'oder' },
    contact: {
      phone: { en: 'Phone', nl: 'Telefoon', fr: 'Téléphone', de: 'Telefon' },
      email: { en: 'Email', nl: 'E-mail', fr: 'E-mail', de: 'E-Mail' },
      form: { en: 'Contact form', nl: 'Contactformulier', fr: 'Formulaire de contact', de: 'Kontaktformular' },
      'login required': { en: 'Only after logging in', nl: 'Pas na inloggen', fr: 'Seulement après connexion', de: 'Erst nach dem Einloggen' }
    },
    notInPrice: { en: 'Not everything is in this price', nl: 'Niet alles zit in deze prijs', fr: 'Tout n’est pas compris dans ce prix', de: 'Nicht alles steckt in diesem Preis' },
    // A price per period with a minimum term: the least you pay in total ("€9.99 per month, at least €119.88")
    atLeast: {
      en: function (total, n, per) { return 'at least ' + total + ' (' + n + ' × ' + per + ')'; },
      nl: function (total, n, per) { return 'minstens ' + total + ' (' + n + ' × ' + per + ')'; },
      fr: function (total, n, per) { return 'au moins ' + total + ' (' + n + ' × ' + per + ')'; },
      de: function (total, n, per) { return 'mindestens ' + total + ' (' + n + ' × ' + per + ')'; }
    },
    // a term with two prices is a sum, not one multiplication
    atLeastSum: {
      en: function (total, sum) { return 'at least ' + total + ' (' + sum + ')'; },
      nl: function (total, sum) { return 'minstens ' + total + ' (' + sum + ')'; },
      fr: function (total, sum) { return 'au moins ' + total + ' (' + sum + ')'; },
      de: function (total, sum) { return 'mindestens ' + total + ' (' + sum + ')'; }
    },
    later: {
      en: function (price) { return 'then ' + price; }, nl: function (price) { return 'daarna ' + price; },
      fr: function (price) { return 'puis ' + price; }, de: function (price) { return 'dann ' + price; }
    },
    priceChanges: { en: 'then the price changes', nl: 'daarna verandert de prijs', fr: 'puis le prix change', de: 'dann ändert sich der Preis' },
    atLeastPrepaid: {
      en: function (total) { return 'at least ' + total + ' (billed up front)'; },
      nl: function (total) { return 'minstens ' + total + ' (vooraf aangerekend)'; },
      fr: function (total) { return 'au moins ' + total + ' (facturé d’avance)'; },
      de: function (total) { return 'mindestens ' + total + ' (im Voraus berechnet)'; }
    },
    atLeastAbout: {
      en: function (total, n, per) { return 'at least about ' + total + ' (about ' + n + ' × ' + per + ')'; },
      nl: function (total, n, per) { return 'minstens ongeveer ' + total + ' (ongeveer ' + n + ' × ' + per + ')'; },
      fr: function (total, n, per) { return 'au moins environ ' + total + ' (environ ' + n + ' × ' + per + ')'; },
      de: function (total, n, per) { return 'mindestens etwa ' + total + ' (etwa ' + n + ' × ' + per + ')'; }
    },
    // The amount due at the last step, against the first total the page showed
    shownFirst: {
      en: function (first) { return 'Amount due at the last step. The page first showed ' + first + '.'; },
      nl: function (first) { return 'Te betalen bij de laatste stap. De pagina toonde eerst ' + first + '.'; },
      fr: function (first) { return 'Montant à payer à la dernière étape. La page affichait d’abord ' + first + '.'; },
      de: function (first) { return 'Fällig im letzten Schritt. Die Seite zeigte zuerst ' + first + '.'; }
    },
    vcRate: {
      en: function (amt, unit) { return '100 ' + unit + ' = ' + amt; },
      nl: function (amt, unit) { return '100 ' + unit + ' = ' + amt; },
      fr: function (amt, unit) { return '100 ' + unit + ' = ' + amt; },
      de: function (amt, unit) { return '100 ' + unit + ' = ' + amt; }
    },
    vcLeft: {
      en: function (units, unit, spend, left) { return 'An item of ' + units + ' ' + unit + ' costs ' + spend + (left ? ' and leaves ' + left + ' ' + unit + ' unused' : ''); },
      nl: function (units, unit, spend, left) { return 'Een item van ' + units + ' ' + unit + ' kost ' + spend + (left ? ' en laat ' + left + ' ' + unit + ' ongebruikt' : ''); },
      fr: function (units, unit, spend, left) { return 'Un objet de ' + units + ' ' + unit + ' coûte ' + spend + (left ? ' et laisse ' + left + ' ' + unit + ' inutilisés' : ''); },
      de: function (units, unit, spend, left) { return 'Ein Gegenstand für ' + units + ' ' + unit + ' kostet ' + spend + (left ? ' und lässt ' + left + ' ' + unit + ' ungenutzt' : ''); }
    },
    vcNoRate: { en: 'Real-money rate not shown', nl: 'Prijs in echt geld niet getoond', fr: 'Prix en argent réel non affiché', de: 'Preis in echtem Geld nicht angezeigt' },
    warnings: {
      en: function (n) { return n === 0 ? 'No warnings: the page and its fine print agree.' : n + (n === 1 ? ' warning' : ' warnings') + ': the page and its fine print do not agree, or something is left out.'; },
      nl: function (n) { return n === 0 ? 'Geen waarschuwingen: de pagina en de kleine letters zeggen hetzelfde.' : n + (n === 1 ? ' waarschuwing' : ' waarschuwingen') + ': de pagina en de kleine letters zeggen niet hetzelfde, of er ontbreekt iets.'; },
      fr: function (n) { return n === 0 ? 'Aucun avertissement : la page et les petits caractères disent la même chose.' : n + (n === 1 ? ' avertissement' : ' avertissements') + ' : la page et les petits caractères ne disent pas la même chose, ou il manque quelque chose.'; },
      de: function (n) { return n === 0 ? 'Keine Warnungen: Die Seite und ihr Kleingedrucktes sagen dasselbe.' : n + (n === 1 ? ' Warnung' : ' Warnungen') + ': Die Seite und ihr Kleingedrucktes sagen nicht dasselbe, oder etwas fehlt.'; }
    },
    foot: {
      en: function (d) { return 'Read by Veto from the page and its fine print' + (d ? ' on ' + d : '') + '. Every quote is copied word for word.'; },
      nl: function (d) { return 'Door Veto gelezen op de pagina en in de kleine letters' + (d ? ' op ' + d : '') + '. Elk citaat is woordelijk overgenomen.'; },
      fr: function (d) { return 'Lu par Veto sur la page et dans les petits caractères' + (d ? ' le ' + d : '') + '. Chaque citation est reprise mot pour mot.'; },
      de: function (d) { return 'Von Veto auf der Seite und im Kleingedruckten gelesen' + (d ? ' am ' + d : '') + '. Jedes Zitat ist wörtlich übernommen.'; }
    },
    machine: { en: 'Machine-readable for AI agents', nl: 'Machineleesbaar voor AI-agents', fr: 'Lisible par les agents IA', de: 'Maschinenlesbar für KI-Agenten' },
    general: { en: 'About this page', nl: 'Over deze pagina', fr: 'À propos de cette page', de: 'Über diese Seite' },
    mismatch: {
      price: { en: 'The label gives a different price from the page.', nl: 'Het etiket geeft een andere prijs dan de pagina.', fr: 'L’étiquette donne un autre prix que la page.', de: 'Das Etikett nennt einen anderen Preis als die Seite.' },
      priceAll: { en: 'The label says the price includes everything; the page adds to it.', nl: 'Het etiket zegt dat alles in de prijs zit; de pagina telt er nog iets bij.', fr: 'L’étiquette dit que tout est compris ; la page ajoute des frais.', de: 'Das Etikett sagt, dass alles im Preis steckt; die Seite rechnet noch etwas dazu.' },
      billingPeriod: { en: 'The label and the page bill over different periods.', nl: 'Het etiket en de pagina rekenen over een andere periode.', fr: 'L’étiquette et la page facturent sur des périodes différentes.', de: 'Das Etikett und die Seite rechnen über unterschiedliche Zeiträume ab.' },
      minimumTerm: { en: 'The label gives a shorter minimum term than the page or its terms.', nl: 'Het etiket geeft een kortere minimale looptijd dan de pagina of de voorwaarden.', fr: 'L’étiquette indique une durée minimale plus courte que la page ou les conditions.', de: 'Das Etikett nennt eine kürzere Mindestlaufzeit als die Seite oder ihre Bedingungen.' },
      minimumTermOther: { en: 'The label and the page give different minimum terms.', nl: 'Het etiket en de pagina geven een andere minimale looptijd.', fr: 'L’étiquette et la page indiquent des durées minimales différentes.', de: 'Das Etikett und die Seite nennen unterschiedliche Mindestlaufzeiten.' },
      noticePeriod: { en: 'The label and the terms give different notice periods.', nl: 'Het etiket en de voorwaarden geven een andere opzegtermijn.', fr: 'L’étiquette et les conditions indiquent des préavis différents.', de: 'Das Etikett und die Bedingungen nennen unterschiedliche Kündigungsfristen.' },
      earlyCancelFee: { en: 'The label says leaving early is free; the terms charge a fee.', nl: 'Het etiket zegt dat vroeg opzeggen gratis is; de voorwaarden rekenen kosten aan.', fr: 'L’étiquette dit que partir plus tôt est gratuit ; les conditions prévoient des frais.', de: 'Das Etikett sagt, vorzeitiges Kündigen ist kostenlos; die Bedingungen verlangen eine Gebühr.' },
      earlyCancelFeeOther: { en: 'The label says there is a fee to leave early; the page says there is none.', nl: 'Het etiket vermeldt kosten bij vroeg opzeggen; de pagina zegt dat er geen zijn.', fr: 'L’étiquette mentionne des frais de résiliation anticipée ; la page dit qu’il n’y en a pas.', de: 'Das Etikett nennt eine Gebühr fürs vorzeitige Kündigen; die Seite sagt, es gibt keine.' },
      autoRenew: { en: 'The label says the plan does not renew; the terms renew it by itself.', nl: 'Het etiket zegt dat het abonnement niet verlengt; de voorwaarden verlengen het vanzelf.', fr: 'L’étiquette dit que la formule ne se renouvelle pas ; les conditions la renouvellent toute seule.', de: 'Das Etikett sagt, das Abo verlängert sich nicht; die Bedingungen verlängern es von selbst.' },
      autoRenewOther: { en: 'The label says the plan renews; the page says it does not.', nl: 'Het etiket zegt dat het abonnement verlengt; de pagina zegt van niet.', fr: 'L’étiquette dit que la formule se renouvelle ; la page dit que non.', de: 'Das Etikett sagt, das Abo verlängert sich; die Seite sagt, es tut es nicht.' },
      cancelOnly: { en: 'The label and the page disagree on whether those are the only ways to cancel.', nl: 'Het etiket en de pagina spreken elkaar tegen over de vraag of dit de enige manieren van opzeggen zijn.', fr: 'L’étiquette et la page se contredisent : ces moyens de résilier sont-ils les seuls ?', de: 'Etikett und Seite widersprechen sich darin, ob das die einzigen Kündigungswege sind.' },
      cancel: { en: 'The label offers a way to cancel that the page or its terms do not allow.', nl: 'Het etiket belooft een manier van opzeggen die de pagina of de voorwaarden niet toelaten.', fr: 'L’étiquette promet un moyen de résilier que la page ou les conditions n’autorisent pas.', de: 'Das Etikett nennt einen Kündigungsweg, den die Seite oder ihre Bedingungen nicht erlauben.' },
      humanContact: { en: 'The label promises a contact the page does not give.', nl: 'Het etiket belooft een contact dat de pagina niet geeft.', fr: 'L’étiquette promet un contact que la page ne donne pas.', de: 'Das Etikett verspricht einen Kontakt, den die Seite nicht nennt.' },
      virtualCurrency: { en: 'The label gives a different game-money rate from the page.', nl: 'Het etiket geeft een andere koers voor het speelgeld dan de pagina.', fr: 'L’étiquette donne un autre taux de monnaie virtuelle que la page.', de: 'Das Etikett nennt einen anderen Spielgeld-Kurs als die Seite.' },
      priceCurrency: { en: 'The label gives the price in a different currency from the page.', nl: 'Het etiket geeft de prijs in een andere munteenheid dan de pagina.', fr: 'L’étiquette donne le prix dans une autre devise que la page.', de: 'Das Etikett nennt den Preis in einer anderen Währung als die Seite.' },
      pricePeriod: { en: 'The label and the page give the price for different periods.', nl: 'Het etiket en de pagina geven de prijs voor een andere periode.', fr: 'L’étiquette et la page donnent le prix pour des périodes différentes.', de: 'Das Etikett und die Seite nennen den Preis für unterschiedliche Zeiträume.' },
      priceMinimum: { en: 'The label gives a different minimum total from the page.', nl: 'Het etiket geeft een ander minimumbedrag dan de pagina.', fr: 'L’étiquette donne un autre montant minimum que la page.', de: 'Das Etikett nennt einen anderen Mindestbetrag als die Seite.' },
      autoRenewPeriod: { en: 'The label and the page renew for different periods.', nl: 'Het etiket en de pagina verlengen telkens met een andere periode.', fr: 'L’étiquette et la page se renouvellent par périodes différentes.', de: 'Das Etikett und die Seite verlängern um unterschiedliche Zeiträume.' },
      invalid: { en: 'A line on the label is malformed (a value is missing or wrong).', nl: 'Een regel op het etiket is onjuist opgebouwd (een waarde ontbreekt of klopt niet).', fr: 'Une ligne de l’étiquette est mal formée (une valeur manque ou est fausse).', de: 'Eine Zeile des Etiketts ist fehlerhaft (ein Wert fehlt oder ist falsch).' },
      unverifiable: { en: 'The label states this, but the page and its terms show nothing to check it against.', nl: 'Het etiket zegt dit, maar de pagina en de voorwaarden tonen niets om het aan te toetsen.', fr: 'L’étiquette l’affirme, mais la page et ses conditions ne montrent rien pour le vérifier.', de: 'Das Etikett behauptet das, aber Seite und Bedingungen zeigen nichts, woran es sich prüfen ließe.' },
      quote: { en: 'A quote on the label is not on the page or in its terms.', nl: 'Een citaat op het etiket staat niet op de pagina of in de voorwaarden.', fr: 'Une citation de l’étiquette ne figure ni sur la page ni dans les conditions.', de: 'Ein Zitat auf dem Etikett steht weder auf der Seite noch in den Bedingungen.' },
      schema: { en: 'This is not a Veto commitment label (schema veto-commitment-label/0.1).', nl: 'Dit is geen Veto-verbintenisetiket (schema veto-commitment-label/0.1).', fr: 'Ce n’est pas une étiquette d’engagement Veto (schéma veto-commitment-label/0.1).', de: 'Das ist kein Veto-Vertragsetikett (Schema veto-commitment-label/0.1).' },
      missing: { en: 'The label leaves out something the page or its terms say.', nl: 'Het etiket laat iets weg dat de pagina of de voorwaarden wel zeggen.', fr: 'L’étiquette omet quelque chose que la page ou les conditions disent.', de: 'Dem Etikett fehlt etwas, das die Seite oder ihre Bedingungen sagen.' }
    }
  };

  function pick(o, lang) {
    if (o == null) return '';
    if (typeof o === 'string') return o;
    return o[lang] || o.en || '';
  }
  function tri(fn) { const o = {}; LANGS.forEach(function (l) { o[l] = fn(l); }); return o; }

  function money(amount, currency, lang) {
    if (typeof amount !== 'number' || !isFinite(amount)) return '';
    const dec = Math.abs(amount - Math.round(amount)) < 1e-9 && amount >= 10 ? 0 : (amount < 0.1 ? 4 : 2);
    let n = amount.toFixed(dec);
    const cur = currency || 'EUR';
    if (cur === 'XKR') return (lang === 'en' ? n : n.replace('.', ',')) + ' kr';
    if (lang === 'en') return (cur === 'EUR' ? '€' : cur + ' ') + n;
    n = n.replace('.', ',');
    if (lang === 'fr' || lang === 'de') return n + (cur === 'EUR' ? ' €' : ' ' + cur);
    return (cur === 'EUR' ? '€ ' : cur + ' ') + n;
  }

  /* ------------------------------------------------------------------ */
  /* Reading the snapshot (only used when one is given)                 */
  /* ------------------------------------------------------------------ */
  function sentencesOf(str) {
    const out = [];
    if (!str) return out;
    let start = 0;
    const push = function (a, b) {
      const s = str.slice(a, b).replace(/^\s+|\s+$/g, '');
      if (s.length >= 3) out.push(s);
    };
    for (let i = 0; i < str.length; i++) {
      const c = str[i];
      if (c === '\u2029' || c === '\n') { push(start, i); start = i + 1; continue; }
      if ((c === '.' || c === '!' || c === '?') && (i + 1 >= str.length || /\s/.test(str[i + 1]))) {
        // "Art. 3" and "p. 2" are not sentence ends
        if (c === '.' && /(?:\b(?:Art|art|p|nr|n°|No|no|ca|vs|e\.g|i\.e|incl|excl|bijv|max|min))$/.test(str.slice(Math.max(0, i - 5), i))) continue;
        push(start, i + 1); start = i + 1;
      }
    }
    push(start, str.length);
    return out;
  }

  // A clause around a match: verbatim, at most ~60 characters before and ~170 after, cut at word boundaries.
  function clauseAround(str, s, e) {
    let a = s;
    const minA = Math.max(0, s - 60);
    while (a > minA && !/[.!?;\u2029]/.test(str[a - 1])) a--;
    if (a === minA && a > 0) {
      // No punctuation nearby: start at the last capitalised word, else at a word boundary.
      const win = str.slice(minA, s);
      const caps = /\s(?=[A-ZÀ-ÖØ-Ý«“])/g;
      let last = -1, mm;
      while ((mm = caps.exec(win))) last = mm.index;
      if (last >= 0) a = minA + last + 1;
      else { const sp = str.indexOf(' ', a); if (sp >= 0 && sp < s) a = sp + 1; }
    }
    let b = e;
    const maxB = Math.min(str.length, e + 170);
    while (b < maxB && !/[.!?;\u2029]/.test(str[b])) b++;
    if (b < str.length && /[.!?]/.test(str[b])) b++;
    else if (b === maxB && maxB < str.length) { const sp = str.lastIndexOf(' ', b); if (sp > e) b = sp; }
    return str.slice(a, b).replace(/^[\s,;:·–-]+|[\s,;:·–-]+$/g, '');
  }

  function corpusOf(snap) {
    const s = snap || {};
    const text = typeof s.text === 'string' ? s.text : '';
    const terms = (Array.isArray(s.terms) ? s.terms : []).filter(function (t) { return t && typeof t.text === 'string' && t.text; });
    const els = Array.isArray(s.elements) ? s.elements : [];
    const inTerms = function (str) {
      for (let i = 0; i < terms.length; i++) { const t = terms[i].text; if (t.indexOf(str) >= 0 || str.indexOf(t) >= 0 || (str.length > 40 && t.indexOf(str.slice(0, 40)) >= 0)) return true; }
      return false;
    };
    const sents = [];
    const seen = {};
    const addS = function (q, source) { if (!seen[source + '|' + q]) { seen[source + '|' + q] = 1; sents.push({ quote: q, source: source }); } };
    // Page: the text of each block first (headings and list items keep their own edges), then the running text.
    els.forEach(function (el) {
      if (!el || typeof el.text !== 'string' || el.text.length < 8 || inTerms(el.text)) return;
      sentencesOf(el.text).forEach(function (q) { addS(q, 'page'); });
    });
    let main = text;
    terms.forEach(function (t) { if (main.indexOf(t.text) >= 0) main = main.split(t.text).join('\u2029'); });
    sentencesOf(main).forEach(function (q) { addS(q, 'page'); });
    terms.forEach(function (t) { sentencesOf(t.text).forEach(function (q) { addS(q, t.source === 'footnote' || t.source === 'faq' || t.source === 'chat' ? t.source : 'terms'); }); });
    const contains = function (q) {
      if (!q) return false;
      if (text.indexOf(q) >= 0) return true;
      for (let i = 0; i < terms.length; i++) if (terms[i].text.indexOf(q) >= 0) return true;
      for (let i = 0; i < els.length; i++) if (els[i] && typeof els[i].text === 'string' && els[i].text.indexOf(q) >= 0) return true;
      return false;
    };
    return {
      has: !!(text || terms.length),
      sents: sents,
      contains: contains,
      sentenceWith: function (q) {
        if (!q) return null;
        for (let i = 0; i < sents.length; i++) if (sents[i].source !== 'page' && sents[i].quote.indexOf(q) >= 0 && sents[i].quote.length <= 320) return sents[i];
        for (let i = 0; i < sents.length; i++) if (sents[i].quote.indexOf(q) >= 0 && sents[i].quote.length <= 240) return sents[i];
        return null;
      },
      // First clause (page first, or fine print first when preferPage === false) where re matches and filter agrees.
      find: function (re, filter, preferPage) {
        const order = preferPage === false ? sents.filter(function (x) { return x.source !== 'page'; }).concat(sents.filter(function (x) { return x.source === 'page'; })) : sents;
        const g = new RegExp(re.source, re.flags.indexOf('g') >= 0 ? re.flags : re.flags + 'g');
        for (let i = 0; i < order.length; i++) {
          const str = order[i].quote;
          g.lastIndex = 0;
          let m;
          while ((m = g.exec(str))) {
            if (!m[0]) { g.lastIndex++; continue; }
            const clause = str.length <= 240 ? str : clauseAround(str, m.index, m.index + m[0].length);
            const local = clause === str ? m : (function () { const r2 = new RegExp(re.source, re.flags.replace('g', '')); return r2.exec(clause); })();
            if (local && contains(clause) && (!filter || filter({ quote: clause, source: order[i].source }, local))) return { quote: clause, source: order[i].source, m: local };
          }
        }
        return null;
      }
    };
  }

  const RE_CANCEL = /cancel|terminat|résili|resili|annul|opzeg|stopzet|beëindig|be[eë]indig|arrêter|arreter|stop(?:pen|per)?\b|unsubscribe|uitschrijv|désabonn/i;
  const RE_PROVIDER = /tarif|modifi|wijzig|aanpass|change (?:the |our |its )?price|prix peuvent|prices? may/i;
  const NEG_BEFORE = /(?:\b(?:pas|sans|not|no|niet|geen|zonder|never|jamais|nooit|aucun[e]?|ni)\b|n['’]est)[^.;:]{0,22}$/i;
  const RE_MIN_NONE = /sans engagement|sans durée minimale|pas de durée minimale|aucune durée minimale|no minimum (?:term|period|contract|commitment)|no (?:lock-?in|commitment|contract)\b|geen minimale (?:looptijd|duur)|zonder (?:minimale )?(?:looptijd|verbintenis|engagement)|maandelijks opzegbaar|(?:cancel|stop|leave|quit)(?: \w+){0,2} (?:at )?any ?time|résiliable à tout moment|résilier à tout moment|arrêter quand vous voulez|à tout moment|op elk moment (?:opzeg|stop)|altijd opzegbaar|wanneer je wilt (?:opzeg|stop)/i;
  const RE_NOTICE_NUM = /(?:(?:préavis|preavis|notice(?: period)?|opzegtermijn|opzeggingstermijn)\D{0,12}?(\d{1,3})\s*(jours?|days?|dagen|dag|weken|weeks?|semaines?|mois|months?|maanden|maand)|(\d{1,3})\s*(jours?|days?|dagen|dag|weken|weeks?|semaines?|mois|months?|maanden|maand)\b[^.;\d]{0,30}?\b(?:avant|before|voor(?:af|dat|aleer)?|prior|à l['’]avance|in advance|de préavis|notice|opzeg))/i;
  const RE_NOTICE_NONE = /sans (?:aucun )?préavis|sans preavis|without (?:any )?notice|no notice(?: period)?|zonder opzegtermijn|geen opzegtermijn|met onmiddellijke ingang|with immediate effect|avec effet immédiat/i;
  const RE_FEE = /frais de résiliation|frais d['’]annulation|frais de sortie|indemnité de (?:rupture|résiliation)|early[- ](?:termination|cancell?ation|exit|cancel) (?:fee|charge)|cancell?ation (?:fee|charge)|termination (?:fee|charge)|exit fee|opzegkosten|opzegvergoeding|verbrekingsvergoeding|annuleringskosten|stopzettingskosten|schadevergoeding bij (?:vroegtijdige )?opzeg/i;
  const RE_FEE_NONE = /sans (?:aucun )?frais|sans pénalité|free of charge|at no (?:extra )?cost|for free|no (?:cancell?ation |exit |early[- ]termination |extra )?(?:fees?|charges?|penalt(?:y|ies))|without (?:any )?(?:fees?|charges?|costs?|penalt(?:y|ies))|kosteloos|zonder (?:extra )?kosten|gratis opzeggen|geen (?:opzeg|extra )?kosten/i;
  const RE_RENEW = /renouvel\w*\s+(?:tacitement|automatiquement)|renouvellement\s+automatique|reconduction\s+tacite|reconduit\w*\s+tacitement|renews?\s+(?:itself\s+)?automatically|automatically\s+renew\w*|auto-?renew\w*|automatisch\s+(?:\w+\s+)?verlengd|automatische\s+verlenging|stilzwijgend\s+verlengd|verlengt\s+(?:zich\s+)?automatisch|renews?\s+(?:every|each)\s+(?:month|year|week)|renouvel\w*\s+chaque\s+(?:mois|année|semaine)|(?:elke|iedere)\s+(?:maand|week|jaar)\s+verlengd/i;
  const RE_STEPS = /mon compte|mon espace|my account|your account|votre compte|mijn account|je account|uw account|account settings|paramètres|instellingen|settings|profil|profile|«|»|>|→/i;
  const RE_ONLY = /\b(?:uniquement|exclusivement|only|solely|enkel|alleen|uitsluitend|seulement|nur|ausschlie(?:ß|ss)lich)\b/i;
  const CHANNEL_RES = [
    ['online', /en ligne|\bonline\b|\bin (?:the )?settings\b|dans les paramètres|in de instellingen|in (?:your|the) account|my account|mon compte|mijn account|in de app|dans l['’]app|in the app|self-service|via (?:de|la|the) (?:website|site)/i],
    ['email', /e-?mail|courriel/i],
    ['phone', /t[ée]l[ée]phon|telephone|\bphone\b|telefon|\bbellen\b|\bbel\b|appel|call us|\bcall\b/i],
    ['post', /by post|per post|par courrier|par lettre|lettre recommandée|registered letter|by letter|aangetekend\w* (?:brief|schrijven)|per brief|\bin writing\b|par écrit|schriftelijk/i],
    ['in person', /au comptoir|comptoir|en personne|en agence|en magasin|in person|in store|in a store|at the (?:desk|counter|shop)|aan de balie|in de winkel|ter plaatse|in ons kantoor|in onze winkel/i]
  ];
  const PERIODS = [
    ['month', /\/\s?(?:mois|month|mo|maand|mnd)\b|\bper (?:maand|month)\b|\bpar mois\b|\ba month\b|\bmonthly\b|\bmaandelijks\b|\bmensuel/i],
    ['year', /\/\s?(?:an|year|yr|jaar)\b|\bper (?:jaar|year)\b|\bpar an\b|\ba year\b|\byearly\b|\bannual\b|\bjaarlijks\b|\bannuel/i],
    ['week', /\/\s?(?:semaine|week|wk)\b|\bper week\b|\bpar semaine\b|\bweekly\b|\bwekelijks\b|\bhebdo/i],
    ['quarter', /\bper (?:kwartaal|quarter)\b|\bpar trimestre\b|\bquarterly\b/i]
  ];

  function durationDays(n, unit) {
    const u = String(unit || '').toLowerCase();
    if (/^(?:week|weken|semaine)/.test(u)) return n * 7;
    if (/^(?:mois|month|maand)/.test(u)) return n * 30;
    return n;
  }
  function durationMonths(str) {
    const m = /(\d{1,3})\s*(mois|months?|maanden|maand|jaar|years?|ans?|année)/i.exec(str || '');
    if (!m) return null;
    const n = Number(m[1]);
    return /jaar|year|an|année/i.test(m[2]) ? n * 12 : n;
  }
  function notNegated(sentence, index) { return !NEG_BEFORE.test(sentence.slice(Math.max(0, index - 40), index)); }
  function channelsOf(str) {
    const out = [];
    const text = str || '';
    CHANNEL_RES.forEach(function (c) { if (c[1].test(text)) out.push(c[0]); });
    // "by phone only, through the line listed in your account": keep the channels next to the word "only".
    const om = RE_ONLY.exec(text);
    if (om && out.length > 1) {
      const near = out.filter(function (ch) {
        const re = new RegExp(CHANNEL_RES.filter(function (c) { return c[0] === ch; })[0][1].source, 'gi');
        let m;
        while ((m = re.exec(text))) if (Math.abs(m.index - om.index) <= 30) return true;
        return false;
      });
      if (near.length) return near;
    }
    return out;
  }
  function periodOf(str) {
    for (let i = 0; i < PERIODS.length; i++) if (PERIODS[i][1].test(str || '')) return PERIODS[i][0];
    return null;
  }
  function q(quote, source) { return quote ? { quote: quote, source: source || 'page' } : null; }

  /* ------------------------------------------------------------------ */
  /* fromReport                                                         */
  /* ------------------------------------------------------------------ */
  const GAP_LINE = { min_term: 'minimumTerm', billed_upfront: 'price', cancel_fee: 'earlyCancelFee', auto_renew: 'autoRenew', notice_period: 'noticePeriod', cancel_channel: 'cancel', hidden_fee: 'price', free_trial_converts: 'billingPeriod', price_change: 'price' };
  const CODE_LINE = { preticked_addon: 'price', drip_pricing: 'price', hidden_fee: 'price', cancel_friction: 'cancel', hidden_bot: 'humanContact', contact_gated: 'humanContact', virtual_currency: 'virtualCurrency', odd_bundles: 'virtualCurrency', payment_pressure: 'general', impersonation: 'general', secrecy_request: 'general', scam_signs: 'general' };

  function blankLine(id) { return { id: id, status: 'not_stated', value: null, quote: null, finePrintOnly: false, warnings: [] }; }

  function build(report, opts) {
    const o = opts || {};
    const r = report || {};
    const c = r.commitment || {};
    const findings = Array.isArray(r.findings) ? r.findings : [];
    const gaps = Array.isArray(r.truthGaps) ? r.truthGaps : [];
    const snap = o.snapshot || null;
    const C = corpusOf(snap);
    const L = {};
    LINES.forEach(function (id) { L[id] = blankLine(id); });
    const general = [];
    const set = function (id, value, quote, source) {
      const ln = L[id];
      ln.status = 'stated'; ln.value = value;
      if (quote && (!C.has || C.contains(quote))) { ln.quote = { quote: quote, source: source || 'page' }; ln.finePrintOnly = !!source && source !== 'page'; }
    };
    const gapOf = function (kind) { for (let i = 0; i < gaps.length; i++) if (gaps[i] && gaps[i].kind === kind) return gaps[i]; return null; };
    const fullSentence = function (quote, source) {
      const s = C.sentenceWith(quote);
      return s ? { quote: s.quote, source: s.source === 'page' ? 'page' : (source && source !== 'page' ? source : s.source) } : { quote: quote, source: source };
    };

    // 1. Price
    const cp = c.price;
    if (cp && cp.value && typeof cp.value.amount === 'number') {
      const period = cp.value.period && T.per[cp.value.period] ? cp.value.period : null;
      set('price', { amount: cp.value.amount, currency: cp.value.currency || 'EUR', period: period, includesEverything: cp.value.atLastStep ? true : null }, cp.quote, cp.source || 'page');
      if (cp.shown && typeof cp.shown.amount === 'number') L.price.value.shown = { amount: cp.shown.amount, currency: cp.shown.currency || 'EUR' };
      // an introductory price: what follows it, or only that something else follows
      if (cp.value.then && typeof cp.value.then.amount === 'number') L.price.value.later = { amount: cp.value.then.amount, currency: cp.value.then.currency || 'EUR' };
      else if (cp.value.otherPrice) L.price.value.changes = true;
      // Tax wording ("incl. VAT", "TTC", "btw inbegrepen") says the tax is in the price; it says nothing of mandatory fees (booking, service,
      // delivery). Only a plain "everything included" says everything.
      const RE_ALL_IN = /tout compris|all[- ]in\b|everything (?:is )?included|all (?:fees|charges|costs|taxes and fees) included|alles inbegrepen|alle kosten inbegrepen|alles inklusive|all-?inclusive price|inklusive aller (?:gebühren|kosten)/i;
      const RE_TAX_IN = /\bincl\b|\bttc\b|tva compr|\bbtw\b|incl\.? (?:btw|vat|tva)|including (?:vat|tax)|inkl\.? (?:mwst|ust)|mwst\.? inbegriffen/i;
      if (RE_ALL_IN.test(cp.quote || '') || (C.has && C.find(RE_ALL_IN))) L.price.value.includesEverything = true;
      if (RE_TAX_IN.test(cp.quote || '') || (C.has && C.find(/TVA compr|incl\.? (?:btw|vat|tva)|including (?:vat|tax)|all taxes included|inkl\.? (?:mwst|ust)/i))) L.price.value.includesTax = true;
    }

    // 2. Billing period
    let every = null, everyQuote = null;
    if (c.recurring && c.recurring.value) {
      if (T.every[c.recurring.value]) every = c.recurring.value;
      else every = periodOf(c.recurring.quote);
      everyQuote = c.recurring;
    } else if (cp && cp.value && cp.value.period && T.every[cp.value.period] && !(c.minTerm && c.minTerm.prepaid)) { every = cp.value.period; everyQuote = cp; }   // a prepaid period is not billed every month

    // 3. Auto-renewal (needed to tell a one-off purchase from a plan)
    const gRenew = gapOf('auto_renew');
    let renew = null;
    if (gRenew && gRenew.fact) {
      renew = { renews: true, periodMonths: durationMonths(gRenew.fact.quote), quote: gRenew.fact.quote, source: gRenew.fact.source };
    } else if (C.has) {
      const hit = C.find(RE_RENEW, function (s, m) { return notNegated(s.quote, m.index); });
      const neg = C.find(RE_RENEW, function (s, m) { return !notNegated(s.quote, m.index); });
      if (hit) renew = { renews: true, periodMonths: durationMonths(hit.quote.slice(hit.m.index)), quote: hit.quote, source: hit.source };
      else if (neg) renew = { renews: false, periodMonths: null, quote: neg.quote, source: neg.source };
    }
    if (!every && renew && renew.renews) { every = periodOf(renew.quote); if (every) everyQuote = renew; }
    // A billing frequency the label cannot name ("firstYear", "auto-renew", a word it does not know) is unknown, not a one-off purchase.
    const unknownBilling = !every && ((c.recurring && c.recurring.value) || (cp && cp.value && cp.value.period && !T.every[cp.value.period]));
    if (!every && !unknownBilling && cp && cp.value && typeof cp.value.amount === 'number' && !(renew && renew.renews) && !(c.minTerm && c.minTerm.prepaid)) { every = 'once'; everyQuote = cp; }
    if (every) set('billingPeriod', { every: every }, everyQuote && everyQuote.quote, everyQuote && everyQuote.source);
    const oneOff = every === 'once';

    if (renew) set('autoRenew', { renews: renew.renews, periodMonths: renew.periodMonths || null }, renew.quote, renew.source);

    // 4. Minimum term
    const gMin = gapOf('min_term');
    if (c.minTerm && typeof c.minTerm.value === 'number' && !c.minTerm.prepaid) set('minimumTerm', { months: c.minTerm.value }, c.minTerm.quote, c.minTerm.source);
    else if (gMin && gMin.fact) set('minimumTerm', { months: durationMonths(gMin.fact.quote) }, gMin.fact.quote, gMin.fact.source);
    else if (C.has) {
      const none = C.find(RE_MIN_NONE, function (s) { return RE_CANCEL.test(s.quote) || /engagement|commitment|looptijd|durée|term\b|contract/i.test(s.quote); });
      if (none) set('minimumTerm', { months: 0 }, none.quote, none.source);
    }
    // The least the whole commitment costs: the price line then says "€9.99 per month, at least €119.88 (12 × €9.99)",
    // so "everything included" is true of the commitment and not only of one month.
    const mc = r.minimumCost;
    if (L.price.value && mc && mc.total && typeof mc.total.amount === 'number' && (mc.count >= 2 || mc.prepaid)) {
      L.price.value.minimum = { count: mc.count, total: mc.total.amount, currency: mc.total.currency || L.price.value.currency };
      if (mc.prepaid) L.price.value.minimum.prepaid = true;
      if (mc.estimate) L.price.value.minimum.estimate = true;
      if (mc.phases) L.price.value.minimum.phases = mc.phases.map(function (x) { return { count: x.count, amount: x.amount }; });
    }

    // 5. Notice period
    const gNotice = gapOf('notice_period');
    const noticeFrom = function (quote) {
      const m = RE_NOTICE_NUM.exec(quote || '');
      if (!m) return null;
      return m[1] ? durationDays(Number(m[1]), m[2]) : durationDays(Number(m[3]), m[4]);
    };
    if (gNotice && gNotice.fact && noticeFrom(gNotice.fact.quote) !== null) set('noticePeriod', { days: noticeFrom(gNotice.fact.quote) }, gNotice.fact.quote, gNotice.fact.source);
    else if (C.has) {
      const hit = C.find(RE_NOTICE_NUM, function (s) { return RE_CANCEL.test(s.quote) && !RE_PROVIDER.test(s.quote); }, false);
      const none = C.find(RE_NOTICE_NONE, function (s) { return RE_CANCEL.test(s.quote); });
      if (hit) set('noticePeriod', { days: noticeFrom(hit.quote) }, hit.quote, hit.source);
      else if (none) set('noticePeriod', { days: 0 }, none.quote, none.source);
    }

    // 6. Early-cancel fee
    const gFee = gapOf('cancel_fee');
    if (gFee && gFee.fact) set('earlyCancelFee', { applies: true }, gFee.fact.quote, gFee.fact.source);
    else if (C.has) {
      const hit = C.find(RE_FEE, function (s, m) { return notNegated(s.quote, m.index); }, false);
      const none = C.find(RE_FEE_NONE, function (s) { return RE_CANCEL.test(s.quote); });
      if (hit) set('earlyCancelFee', { applies: true }, hit.quote, hit.source);
      else if (none) set('earlyCancelFee', { applies: false }, none.quote, none.source);
    }

    // 7. How to cancel
    const gChan = gapOf('cancel_channel');
    const cancelSrc = (gChan && gChan.fact) ? { quote: gChan.fact.quote, source: gChan.fact.source } : (c.cancelPath ? { quote: c.cancelPath.quote, source: c.cancelPath.source } : null);
    if (cancelSrc) {
      const full = C.has ? fullSentence(cancelSrc.quote, cancelSrc.source) : cancelSrc;
      let chans = channelsOf(full.quote);
      if (!chans.length && c.cancelPath && c.cancelPath.value && T.channel[c.cancelPath.value]) chans = [c.cancelPath.value];
      const only = !!gChan || RE_ONLY.test(full.quote);
      set('cancel', { channels: chans, only: only, steps: null }, full.quote, full.source);
    } else if (C.has) {
      const hit = C.find(RE_CANCEL, function (s) { return channelsOf(s.quote).length > 0 && !RE_PROVIDER.test(s.quote); }, false);
      if (hit) set('cancel', { channels: channelsOf(hit.quote), only: RE_ONLY.test(hit.quote), steps: null }, hit.quote, hit.source);
    }
    if (L.cancel.value && C.has) {
      const st = C.find(RE_STEPS, function (s) { return RE_CANCEL.test(s.quote) && !RE_PROVIDER.test(s.quote); });
      if (st && (!L.cancel.value.only || channelsOf(st.quote).every(function (ch) { return L.cancel.value.channels.indexOf(ch) >= 0; }))) L.cancel.value.steps = st.quote;
    }
    const biz = o.business || {};
    if (biz.cancelSteps && L.cancel.value) L.cancel.value.steps = String(biz.cancelSteps);

    // 8. Human contact
    if (c.humanContact && c.humanContact.value) {
      const hq = c.humanContact.quote || '';
      const addr = (/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/.exec(hq) || /(?:\+\d{2}[\s.]?|0)\d{1,3}(?:[\s./-]?\d{2,4}){2,4}/.exec(hq) || [null])[0];
      const hs = C.has && hq.length < 40 ? C.sentenceWith(hq) : null;
      set('humanContact', { channel: c.humanContact.value, address: addr }, hs && hs.quote.length <= 200 ? hs.quote : hq, hs && hs.quote.length <= 200 ? (hs.source === 'page' ? 'page' : (c.humanContact.source || hs.source)) : c.humanContact.source);
    }

    // 9. Virtual currency
    const tc = r.trueCost;
    const vcFinding = findings.filter(function (f) { return f.code === 'virtual_currency' || f.code === 'odd_bundles'; })[0];
    if (tc && tc.unit) {
      const ev = vcFinding && vcFinding.evidence && vcFinding.evidence[1] ? vcFinding.evidence[1] : (vcFinding && vcFinding.evidence ? vcFinding.evidence[0] : null);
      set('virtualCurrency', {
        used: true, unit: tc.unit, eurPerUnit: typeof tc.eurPerUnit === 'number' ? tc.eurPerUnit : null,   // per unit, in `currency` (the key keeps its first name)
        currency: tc.spend && tc.spend.currency ? tc.spend.currency : 'EUR', approx: tc.approx ? true : undefined,
        itemUnits: tc.item && tc.item.units || null, spend: tc.spend ? tc.spend.amount : null, leftoverUnits: tc.leftoverUnits || 0
      }, ev && ev.quote, ev && ev.source);
    } else if (vcFinding) {
      L.virtualCurrency.value = { used: true, unit: null, eurPerUnit: null };
      L.virtualCurrency.status = 'not_stated';
    } else {
      L.virtualCurrency.status = 'not_applicable';
    }

    // Lines that only make sense for an ongoing plan
    if (oneOff && !(renew && renew.renews)) {
      ['minimumTerm', 'noticePeriod', 'earlyCancelFee', 'autoRenew', 'cancel'].forEach(function (id) { if (L[id].status === 'not_stated') L[id].status = 'not_applicable'; });
    }

    // Warnings: truth gaps first, then commitment-related findings
    gaps.forEach(function (g) {
      const id = GAP_LINE[g.kind] || 'general';
      const w = { kind: g.kind, from: 'truth_gap', claim: g.claim ? q(g.claim.quote, 'page') : null, fact: g.fact ? q(g.fact.quote, g.fact.source) : null, text: tri(function (l) { return pick(g.explain, l); }) };
      (id === 'general' ? general : L[id].warnings).push(w);
    });
    findings.forEach(function (f) {
      const id = CODE_LINE[f.code];
      if (!id) return;
      const list = id === 'general' ? general : L[id].warnings;
      if (id === 'cancel' && list.length) return;           // already explained by a truth gap
      if (id === 'price' && f.code === 'hidden_fee' && list.some(function (w) { return w.kind === 'hidden_fee'; })) return;
      if (list.some(function (w) { return w.kind === f.code; })) return;
      const ev = (f.evidence || [])[0];
      list.push({ kind: f.code, from: 'finding', pattern: f.pattern, severity: f.severity, claim: null, fact: ev ? q(ev.quote, ev.source) : null,
        title: tri(function (l) { return pick(f.title, l); }), text: tri(function (l) { return pick(f.explain, l); }) });
    });
    // A first total with extras still to come is not everything. The amount due at the last step is, even when the
    // warnings stay (an extra ticked for you is in it, and you can untick it).
    if (L.price.warnings.some(function (w) { return w.kind === 'preticked_addon' || w.kind === 'drip_pricing' || w.kind === 'hidden_fee'; }) && L.price.value && !(cp && cp.value && cp.value.atLastStep)) L.price.value.includesEverything = false;

    // A line with a value that conflicts with what the page shows openly
    LINES.forEach(function (id) { L[id].ok = L[id].warnings.length === 0; });

    const nWarn = LINES.reduce(function (n, id) { return n + L[id].warnings.length; }, 0) + general.length;
    const url = snap && snap.url ? String(snap.url) : (o.url || null);
    let domain = biz.domain || null;
    if (!domain && url) { const m = /^[a-z]+:\/\/([^\/?#:]+)/i.exec(url); if (m) domain = m[1].toLowerCase(); }
    const date = o.date || new Date().toISOString().slice(0, 10);

    const json = {
      schema: SCHEMA,
      business: { name: biz.name || null, domain: domain },
      offer: { url: url, title: snap && snap.title ? String(snap.title) : (o.title || null), lang: r.lang || null },
      lines: {},
      general: general,
      warnings: nWarn,
      summary: null,
      generated: { by: 'veto-label ' + VERSION, engine: r.engine || null, date: date, quotesVerified: r.quotesVerified !== false },
      publishAt: '/.well-known/veto-label.json'
    };
    LINES.forEach(function (id) {
      const ln = L[id];
      json.lines[id] = { status: ln.status, value: ln.value, quote: ln.quote, finePrintOnly: ln.finePrintOnly, ok: ln.ok, warnings: ln.warnings };
    });
    json.summary = tri(function (l) { return summaryText(json, l); });
    return json;
  }

  /* ------------------------------------------------------------------ */
  /* Display values                                                     */
  /* ------------------------------------------------------------------ */
  function display(id, ln, lang) {
    if (!ln || ln.status === 'not_applicable') return pick(T.notApplicable, lang);
    const v = ln.value;
    if (!v) return id === 'virtualCurrency' && ln.status === 'not_stated' ? pick(T.vcNoRate, lang) : pick(T.notStated, lang);
    switch (id) {
      case 'price': return money(v.amount, v.currency, lang) + (v.period && T.per[v.period] ? ' ' + pick(T.per[v.period], lang) : '') +
        (v.later ? ', ' + T.later[lang](money(v.later.amount, v.later.currency, lang)) : v.changes ? ', ' + pick(T.priceChanges, lang) : '') +
        (v.minimum ? ', ' + (v.minimum.phases ? T.atLeastSum[lang](money(v.minimum.total, v.minimum.currency, lang), v.minimum.phases.map(function (x) { return x.count + ' × ' + money(x.amount, v.currency, lang); }).join(' + ')) : v.minimum.prepaid ? T.atLeastPrepaid[lang](money(v.minimum.total, v.minimum.currency, lang)) : (v.minimum.estimate ? T.atLeastAbout : T.atLeast)[lang](money(v.minimum.total, v.minimum.currency, lang), v.minimum.count, money(v.amount, v.currency, lang))) : '');
      case 'billingPeriod': return pick(T.every[v.every], lang) || String(v.every);
      case 'minimumTerm': return v.months === 0 ? pick(T.none, lang) : (typeof v.months === 'number' ? T.months[lang](v.months) : pick(T.yes, lang));
      case 'noticePeriod': return v.days === 0 ? pick(T.none, lang) : T.days[lang](v.days);
      case 'earlyCancelFee': return v.applies ? pick(T.yes, lang) : pick(T.none, lang);
      case 'autoRenew': return v.renews ? (v.periodMonths ? T.renewFor[lang](v.periodMonths) : pick(T.yes, lang)) : pick(T.no, lang);
      case 'cancel': {
        const names = (v.channels || []).map(function (ch) { return pick(T.channel[ch], lang) || ch; });
        if (!names.length) return pick(T.notStated, lang);
        let s = names.length > 1 ? names.slice(0, -1).join(', ') + ' ' + pick(T.or, lang) + ' ' + names[names.length - 1] : names[0];
        if (v.only && names.length === 1) s = lang === 'en' ? 'Only ' + s : lang === 'nl' ? 'Enkel ' + s : s.charAt(0).toUpperCase() + s.slice(1) + ' ' + pick(T.only, lang);
        return s.charAt(0).toUpperCase() + s.slice(1);
      }
      case 'humanContact': {
        const kind = pick(T.contact[v.channel], lang) || v.channel;
        return v.address ? kind + ': ' + v.address : kind;
      }
      case 'virtualCurrency': {
        if (!v.used) return pick(T.notApplicable, lang);
        if (typeof v.eurPerUnit !== 'number') return pick(T.vcNoRate, lang);
        return T.vcRate[lang](money(Math.round(v.eurPerUnit * 10000) / 100, v.currency || 'EUR', lang), v.unit);
      }
    }
    return '';
  }
  function detail(id, ln, lang) {
    const v = ln && ln.value;
    if (!v) return '';
    if (id === 'virtualCurrency' && v.itemUnits && typeof v.spend === 'number') return T.vcLeft[lang](v.itemUnits, v.unit, money(v.spend, v.currency || 'EUR', lang), v.leftoverUnits);
    if (id === 'price' && v.includesEverything === false) return pick(T.notInPrice, lang);
    if (id === 'price' && v.shown && typeof v.shown.amount === 'number' && Math.abs(v.shown.amount - v.amount) > 0.005) return T.shownFirst[lang](money(v.shown.amount, v.shown.currency, lang));
    if (id === 'cancel' && v.steps && (!ln.quote || ln.quote.quote !== v.steps)) return v.steps;
    return '';
  }

  function summaryText(json, lang) {
    const parts = [];
    const ln = json.lines;
    const add = function (id) {
      const l = ln[id];
      if (!l || l.status !== 'stated') return;
      parts.push(pick(T.line[id], lang) + ': ' + display(id, l, lang));
    };
    LINES.forEach(add);
    const w = json.warnings;
    return parts.join('. ') + (parts.length ? '. ' : '') + T.warnings[lang](w);
  }

  /* ------------------------------------------------------------------ */
  /* HTML: the printed label                                            */
  /* ------------------------------------------------------------------ */
  let uid = 0;
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; });
  }

  const LABEL_CSS = [
    '.vcl{--k:#111;--p:#fff;all:initial;display:block;box-sizing:border-box;width:100%;max-width:27rem;margin:0;background:var(--p);color:var(--k);border:2px solid var(--k);padding:.5rem .75rem .6rem;font:400 15px/1.32 "Helvetica Neue",Helvetica,Arial,"Liberation Sans","Nimbus Sans",sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact;break-inside:avoid;text-align:left;forced-color-adjust:auto}',
    '.vcl *{box-sizing:border-box;margin:0;padding:0;font:inherit;color:inherit;min-width:0}',
    '.vcl .vcl-h{font-size:2.05em;font-weight:900;line-height:1;letter-spacing:-.025em;margin:.06em 0 .12em}',
    '.vcl .vcl-sub{font-size:.86em;padding-bottom:.3em}',
    '.vcl .vcl-biz{display:flex;justify-content:space-between;gap:.6em;flex-wrap:wrap;border-top:1px solid var(--k);padding:.28em 0;font-size:.9em}',
    '.vcl .vcl-biz b{font-weight:800}',
    '.vcl .vcl-bar{height:.62rem;background:var(--k);margin:.1rem -.1rem}',
    '.vcl .vcl-mid{height:.28rem;background:var(--k);margin:.05rem -.1rem}',
    '.vcl dl{display:block}',
    '.vcl .vcl-row{border-top:1px solid var(--k);padding:.34em 0 .36em}',
    '.vcl .vcl-row:first-child{border-top:0}',
    '.vcl .vcl-row.vcl-lead{padding:.4em 0 .45em}',
    '.vcl .vcl-row{display:grid;grid-template-columns:minmax(7.5em,1fr) auto;align-items:baseline;column-gap:1em}',
    '.vcl dt{font-weight:800}',
    '.vcl dd{font-weight:800;text-align:right;font-variant-numeric:tabular-nums;max-width:15em}',
    '.vcl dd.vcl-more{grid-column:1/-1;text-align:left;font-weight:400;max-width:none}',
    '.vcl .vcl-lead dt{font-size:1.12em}',
    '.vcl .vcl-lead dd{font-size:1.5em;font-weight:900;letter-spacing:-.02em;line-height:1.05}',
    '.vcl dd.vcl-na{font-weight:400}',
    '.vcl .vcl-fp{display:block;font-size:.86em;font-weight:800;margin-top:.15em}',
    '.vcl .vcl-fp::first-letter{text-transform:uppercase}',
    '.vcl .vcl-q{display:block;font-style:italic;font-size:max(.84em,12.5px);line-height:1.3;margin-top:.22em}',
    '.vcl .vcl-q q{quotes:"“" "”" "‘" "’"}',
    '.vcl .vcl-q q::before{content:open-quote}.vcl .vcl-q q::after{content:close-quote}',
    '.vcl .vcl-lead dd.vcl-more{font-size:1em;letter-spacing:0;line-height:1.32;font-weight:400}',
    '.vcl .vcl-q cite{font-style:normal;font-size:max(.9em,12px);font-weight:400;white-space:nowrap}',
    '.vcl .vcl-d{display:block;font-size:.86em;margin-top:.2em}',
    '.vcl .vcl-w{display:block;margin-top:.4em;background:color-mix(in srgb,var(--k) 10%,transparent);border-radius:4px;padding:.15em .5em .2em;font-size:.86em}',
    '.vcl .vcl-w>b:first-child{font-weight:900;margin-right:.3em}',
    '.vcl .vcl-w>b:first-child::after{content:":"}',
    '.vcl .vcl-w .vcl-q{margin-top:.15em}',
    '.vcl .vcl-gen{padding:.34em 0 .4em}',
    '.vcl .vcl-foot{border-top:1px solid var(--k);padding-top:.35em;font-size:.86em;line-height:1.35}',
    '.vcl .vcl-foot p+p{margin-top:.25em}',
    '.vcl .vcl-sum{font-weight:800;font-size:1.02em}',
    '.vcl code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.95em;overflow-wrap:anywhere}',
    '@media (max-width:360px){.vcl{font-size:14px;padding:.45rem .55rem}.vcl .vcl-h{font-size:1.8em}}',
    '@media print{.vcl{border-width:2pt;max-width:none;width:9cm;font-size:9.5pt}}'
  ].join('\n');

  function quoteHtml(qo, lang, quoteLang) {
    if (!qo || !qo.quote) return '';
    const where = pick(T.src[qo.source] || T.src.terms, lang);
    return '<span class="vcl-q"><q' + (quoteLang && quoteLang !== lang ? ' lang="' + esc(quoteLang) + '"' : '') + '>' + esc(qo.quote) + '</q> <cite>(' + esc(where) + ')</cite></span>';
  }
  function warnHtml(w, lang, quoteLang) {
    const head = w.title ? pick(w.title, lang) : pick(T.warning, lang);
    let h = '<span class="vcl-w"><b>' + esc(pick(T.warning, lang)) + '</b>';
    if (w.title) h += '<b style="font-weight:800">' + esc(head) + '.</b> ';
    h += esc(pick(w.text, lang));
    if (w.claim) h += ' <span class="vcl-d">' + esc(pick(T.pageSays, lang)) + ':</span>' + quoteHtml(w.claim, lang, quoteLang);
    if (w.fact && w.from === 'finding') h += quoteHtml(w.fact, lang, quoteLang);
    return h + '</span>';
  }

  function render(json, opts) {
    const o = opts || {};
    const lang = LANGS.indexOf(o.lang) >= 0 ? o.lang : 'en';
    const j = json || {};
    const lines = j.lines || {};
    const ql = j.offer && j.offer.lang;
    const id = 'vcl-h-' + (++uid);
    const biz = j.business || {};
    let h = '<section class="vcl" lang="' + lang + '" aria-labelledby="' + id + '">';
    if (o.style !== false) h += '<style>' + LABEL_CSS + '</style>';
    h += '<h2 class="vcl-h" id="' + id + '">' + esc(pick(T.title, lang)) + '</h2>';
    h += '<p class="vcl-sub">' + esc(pick(T.sub, lang)) + '</p>';
    if (biz.name || biz.domain) h += '<p class="vcl-biz"><b>' + esc(biz.name || biz.domain) + '</b>' + (biz.name && biz.domain ? '<span>' + esc(biz.domain) + '</span>' : '') + '</p>';
    h += '<div class="vcl-bar" aria-hidden="true"></div><dl>';
    LINES.forEach(function (lid, i) {
      const ln = lines[lid];
      if (!ln) return;
      if (lid === 'virtualCurrency' && ln.status === 'not_applicable') return;
      const na = ln.status !== 'stated';
      h += (i === 1 ? '</dl><div class="vcl-mid" aria-hidden="true"></div><dl>' : '') +
        '<div class="vcl-row' + (i === 0 ? ' vcl-lead' : '') + '"><dt>' + esc(pick(T.line[lid], lang)) + '</dt><dd' + (na ? ' class="vcl-na"' : '') + '>' + esc(display(lid, ln, lang)) + '</dd>';
      let more = '';
      if (ln.finePrintOnly) more += '<span class="vcl-fp">' + esc(pick(T.finePrintOnly, lang)) + '</span>';
      const d = detail(lid, ln, lang);
      if (d) more += '<span class="vcl-d">' + esc(d) + '</span>';
      more += quoteHtml(ln.quote, lang, ql);
      (ln.warnings || []).forEach(function (w) { more += warnHtml(w, lang, ql); });
      if (more) h += '<dd class="vcl-more">' + more + '</dd>';
      h += '</div>';
    });
    h += '</dl>';
    if (j.general && j.general.length) {
      h += '<div class="vcl-mid" aria-hidden="true"></div><div class="vcl-gen"><p><b>' + esc(pick(T.general, lang)) + '</b></p>';
      j.general.forEach(function (w) { h += warnHtml(w, lang, ql); });
      h += '</div>';
    }
    h += '<div class="vcl-bar" aria-hidden="true"></div><div class="vcl-foot">';
    h += '<p class="vcl-sum">' + esc(T.warnings[lang](j.warnings || 0)) + '</p>';
    h += '<p>' + esc(T.foot[lang](j.generated && j.generated.date)) + '</p>';
    h += '<p>' + esc(pick(T.machine, lang)) + ': <code>' + esc(j.publishAt || '/.well-known/veto-label.json') + '</code> · <code>' + esc(j.schema || SCHEMA) + '</code></p>';
    h += '</div></section>';
    return h;
  }

  function fromReport(report, opts) {
    const o = opts || {};
    const json = build(report, o);
    return { json: json, html: render(json, { lang: o.lang || (report && report.lang) || 'en' }) };
  }

  /* ------------------------------------------------------------------ */
  /* verify: does a published label match the page?                     */
  /* ------------------------------------------------------------------ */
  // The value of a stated line must be what the format says it is: a string is not a price, a missing field is not a zero.
  const isNum = function (x) { return typeof x === 'number' && isFinite(x); };
  const isCur = function (x) { return typeof x === 'string' && /^[A-Z]{3}$/.test(x); };
  const isBool = function (x) { return typeof x === 'boolean'; };
  const orNull = function (f) { return function (x) { return x == null || f(x); }; };
  const LINE_SHAPE = {
    price: { amount: isNum, currency: isCur, period: orNull(function (x) { return typeof x === 'string' && !!T.per[x]; }), includesEverything: orNull(isBool),
      minimum: orNull(function (m) { return !!m && typeof m === 'object' && isNum(m.count) && m.count >= 1 && isNum(m.total) && isCur(m.currency); }) },
    billingPeriod: { every: function (x) { return typeof x === 'string' && !!T.every[x]; } },
    minimumTerm: { months: function (x) { return isNum(x) && x >= 0; } },
    noticePeriod: { days: function (x) { return isNum(x) && x >= 0; } },
    earlyCancelFee: { applies: isBool },
    autoRenew: { renews: isBool, periodMonths: orNull(function (x) { return isNum(x) && x > 0; }) },
    cancel: { channels: function (x) { return Array.isArray(x) && x.every(function (ch) { return typeof ch === 'string' && !!T.channel[ch]; }); }, only: orNull(isBool) },
    humanContact: { channel: function (x) { return typeof x === 'string' && !!T.contact[x]; }, address: orNull(function (x) { return typeof x === 'string'; }) },
    virtualCurrency: { used: isBool, eurPerUnit: orNull(function (x) { return isNum(x) && x >= 0; }), currency: orNull(isCur) }
  };
  function lineProblem(id, ln) {
    if (ln == null || typeof ln !== 'object' || Array.isArray(ln)) return 'the line is not an object';
    if (['stated', 'not_stated', 'not_applicable'].indexOf(ln.status) < 0) return 'status is ' + JSON.stringify(ln.status);
    if (ln.status !== 'stated') return null;
    const v = ln.value, shape = LINE_SHAPE[id];
    if (v == null || typeof v !== 'object' || Array.isArray(v)) return 'a stated line has no value';
    for (const k in shape) if (!shape[k](v[k])) return k + ' is ' + JSON.stringify(v[k]);
    if (ln.quote != null && (typeof ln.quote !== 'object' || typeof ln.quote.quote !== 'string')) return 'quote is malformed';
    return null;
  }

  function verify(labelIn, snapshotIn, opts) {
    const o = opts || {};
    let label = labelIn;
    const out = { ok: false, verified: false, schemaOk: false, mismatches: [], unverifiable: [], checked: [], pageLabel: null };
    if (typeof label === 'string') {
      try { label = JSON.parse(label); } catch (e) {
        out.mismatches.push({ field: 'schema', kind: 'invalid_json', label: null, page: null, text: tri(function (l) { return pick(T.mismatch.schema, l); }), detail: String(e && e.message || e) });
        return out;
      }
    }
    if (!label || typeof label !== 'object' || label.schema !== SCHEMA || !label.lines || typeof label.lines !== 'object' || Array.isArray(label.lines)) {
      out.mismatches.push({ field: 'schema', kind: 'schema', label: label && label.schema || null, page: SCHEMA, text: tri(function (l) { return pick(T.mismatch.schema, l); }) });
      return out;
    }
    // every line that is there must be well formed, or it is not checked (and the label does not pass)
    const bad = LINES.filter(function (id) { return label.lines[id] !== undefined && lineProblem(id, label.lines[id]); });
    if (bad.length) {
      bad.forEach(function (id) {
        out.mismatches.push({ field: id, kind: 'invalid_value', severity: 'high', label: label.lines[id], page: null, labelSays: null, pageSays: null, pageQuote: null, detail: lineProblem(id, label.lines[id]), text: tri(function (l) { return pick(T.mismatch.invalid, l); }) });
      });
      return out;
    }
    out.schemaOk = true;
    const E = o.engine || engine();
    let snap = snapshotIn;
    if (typeof snap === 'string') {
      if (typeof E.htmlToSnapshot !== 'function') throw new Error('Veto.htmlToSnapshot is not loaded');
      snap = E.htmlToSnapshot(snap, { url: label.offer && label.offer.url || 'page.html', examples: false });   // a label reads the whole page; quotes on it are still its words
    }
    if (!snap || (!o.report && typeof E.analyze !== 'function')) throw new Error('verify needs a snapshot and the Veto engine (Veto.analyze)');
    const report = o.report || E.analyze(snap, { useTiny: false });
    const page = build(report, { snapshot: snap, business: label.business || {}, date: label.generated && label.generated.date });
    out.pageLabel = page;
    const C = corpusOf(snap);
    const P = page.lines, Lb = label.lines;
    const mm = function (field, kind, lv, pv, textKey, severity) {
      const pl = P[field] || {};
      out.mismatches.push({
        field: field, kind: kind, severity: severity || 'high', label: lv, page: pv,
        labelSays: tri(function (l) { return Lb[field] ? display(field, Lb[field], l) : ''; }),
        pageSays: tri(function (l) { return display(field, pl, l); }),
        pageQuote: pl.quote || (pl.warnings && pl.warnings[0] && pl.warnings[0].fact) || null,
        text: tri(function (l) { return pick(T.mismatch[textKey || field], l); })
      });
    };
    const val = function (ln) { return ln && ln.status === 'stated' && ln.value ? ln.value : null; };
    LINES.forEach(function (f) { if (Lb[f]) out.checked.push(f); });

    // Quotes on the label must be on the page or in its terms, word for word.
    LINES.forEach(function (f) {
      const ln = Lb[f];
      if (ln && ln.quote && ln.quote.quote && ln.quote.source !== 'business' && !C.contains(ln.quote.quote)) {
        out.mismatches.push({ field: f, kind: 'quote_not_found', severity: 'medium', label: ln.quote.quote, page: null, labelSays: null, pageSays: null, pageQuote: null, text: tri(function (l) { return pick(T.mismatch.quote, l); }) });
      }
    });

    let a, b;
    // price: currency, amount and period are each compared; so is the minimum total
    a = val(Lb.price); b = val(P.price);
    if (a && b) {
      if (String(a.currency || 'EUR') !== String(b.currency || 'EUR')) mm('price', 'price_currency', a.currency, b.currency, 'priceCurrency');
      else if (typeof a.amount === 'number' && typeof b.amount === 'number' && Math.abs(a.amount - b.amount) > 0.005) mm('price', 'price', a.amount, b.amount, 'price');
      else if ((a.period || null) !== (b.period || null)) mm('price', 'price_period', a.period || null, b.period || null, 'pricePeriod', 'medium');
      else if (a.includesEverything === true && b.includesEverything === false) mm('price', 'price_includes', true, false, 'priceAll');
      const am = a.minimum || null, bm = b.minimum || null;
      if (bm && !am) mm('price', 'price_minimum', null, bm, 'priceMinimum');
      else if (am && bm && (am.count !== bm.count || Math.abs(am.total - bm.total) > 0.005 || String(am.currency) !== String(bm.currency))) mm('price', 'price_minimum', am, bm, 'priceMinimum');
    }
    // billing period
    a = val(Lb.billingPeriod); b = val(P.billingPeriod);
    if (a && b && a.every !== b.every) mm('billingPeriod', 'billing_period', a.every, b.every, 'billingPeriod', 'medium');
    // minimum term
    a = val(Lb.minimumTerm); b = val(P.minimumTerm);
    if (a && b && typeof b.months === 'number' && b.months > 0 && typeof a.months === 'number' && a.months < b.months) mm('minimumTerm', 'min_term', a.months, b.months, 'minimumTerm');
    else if (a && b && typeof a.months === 'number' && typeof b.months === 'number' && a.months !== b.months) mm('minimumTerm', 'min_term', a.months, b.months, 'minimumTermOther', 'medium');
    // notice
    a = val(Lb.noticePeriod); b = val(P.noticePeriod);
    if (a && b && typeof b.days === 'number' && b.days > 0 && typeof a.days === 'number' && a.days < b.days) mm('noticePeriod', 'notice_period', a.days, b.days, 'noticePeriod');
    else if (a && b && a.days !== b.days) mm('noticePeriod', 'notice_period', a.days, b.days, 'noticePeriod', 'medium');
    // early-cancel fee
    a = val(Lb.earlyCancelFee); b = val(P.earlyCancelFee);
    if (a && b && b.applies && a.applies === false) mm('earlyCancelFee', 'cancel_fee', false, true, 'earlyCancelFee');
    else if (a && b && a.applies && b.applies === false) mm('earlyCancelFee', 'cancel_fee', true, false, 'earlyCancelFeeOther', 'medium');
    // auto-renew: the yes/no, then the period it renews for
    a = val(Lb.autoRenew); b = val(P.autoRenew);
    if (a && b && b.renews && a.renews === false) mm('autoRenew', 'auto_renew', false, true, 'autoRenew');
    else if (a && b && a.renews && b.renews === false) mm('autoRenew', 'auto_renew', true, false, 'autoRenewOther', 'medium');
    else if (a && b && a.renews && b.renews && typeof a.periodMonths === 'number' && typeof b.periodMonths === 'number' && a.periodMonths !== b.periodMonths) mm('autoRenew', 'auto_renew_period', a.periodMonths, b.periodMonths, 'autoRenewPeriod', 'medium');
    // cancel channels
    a = val(Lb.cancel); b = val(P.cancel);
    if (a && b && Array.isArray(a.channels) && Array.isArray(b.channels) && b.channels.length) {
      const extra = a.channels.filter(function (ch) { return b.channels.indexOf(ch) < 0; });
      if (extra.length) mm('cancel', 'cancel_channel', a.channels, b.channels, 'cancel');
      // "only by email" against a page that names no such limit (or the other way round) is a contradiction, not a detail left unchecked
      else if (typeof a.only === 'boolean' && typeof b.only === 'boolean' && a.only !== b.only) mm('cancel', 'cancel_only', a.only, b.only, 'cancelOnly', a.only ? 'medium' : 'high');
    } else if (a && !b && Array.isArray(a.channels) && a.channels.length && P.cancel && P.cancel.warnings && P.cancel.warnings.length) {
      mm('cancel', 'cancel_channel', a.channels, null, 'cancel');
    }
    // human contact: the channel and the address are compared apart from each other
    a = val(Lb.humanContact); b = val(P.humanContact);
    if (a && a.channel && a.channel !== 'login required') {
      if (!b || b.channel === 'login required') mm('humanContact', 'human_contact', a.channel, b ? b.channel : null, 'humanContact');
      else if (b.channel !== a.channel) mm('humanContact', 'human_contact', a.channel, b.channel, 'humanContact');
      else if (a.address && b.address && String(a.address).replace(/[\s.\-\/]/g, '').toLowerCase() !== String(b.address).replace(/[\s.\-\/]/g, '').toLowerCase()) mm('humanContact', 'human_contact', a.address, b.address, 'humanContact', 'medium');
      else if (a.address && !C.contains(a.address)) mm('humanContact', 'human_contact', a.address, b.address, 'humanContact', 'medium');
    }
    if (P.humanContact && P.humanContact.warnings && P.humanContact.warnings.some(function (w) { return w.kind === 'hidden_bot'; }) && a && a.channel && !(Lb.humanContact.warnings || []).length) {
      mm('humanContact', 'hidden_bot', a.channel, b ? b.channel : null, 'humanContact', 'medium');
    }
    // virtual currency: the rate, in the same currency
    a = val(Lb.virtualCurrency); b = val(P.virtualCurrency);
    if (b && b.used && typeof b.eurPerUnit === 'number' && Lb.virtualCurrency) {
      if (!a || !a.used || typeof a.eurPerUnit !== 'number' || String(a.currency || 'EUR') !== String(b.currency || 'EUR') || Math.abs(a.eurPerUnit - b.eurPerUnit) / b.eurPerUnit > 0.01) mm('virtualCurrency', 'virtual_currency', a ? a.eurPerUnit : null, b.eurPerUnit, 'virtualCurrency');
    }
    // The page knows a commitment the label leaves out entirely (a recurring billing period included).
    ['price', 'billingPeriod', 'minimumTerm', 'noticePeriod', 'earlyCancelFee', 'autoRenew', 'cancel', 'virtualCurrency'].forEach(function (f) {
      const pv = val(P[f]);
      const matters = f === 'minimumTerm' ? pv && pv.months > 0 : f === 'noticePeriod' ? pv && pv.days > 0 : f === 'earlyCancelFee' ? pv && pv.applies : f === 'autoRenew' ? pv && pv.renews : f === 'virtualCurrency' ? pv && pv.used : f === 'billingPeriod' ? pv && pv.every && pv.every !== 'once' : !!pv;
      if (!val(Lb[f]) && matters && !out.mismatches.some(function (m) { return m.field === f; })) mm(f, 'missing', null, pv, 'missing', /^(?:minimumTerm|earlyCancelFee|autoRenew)$/.test(f) ? 'high' : 'medium');
    });
    out.ok = out.mismatches.length === 0;
    // Does a stated label line claim a commitment (as opposed to "none")?
    const affirms = function (f, v) {
      if (f === 'minimumTerm') return typeof v.months !== 'number' || v.months > 0;
      if (f === 'noticePeriod') return typeof v.days !== 'number' || v.days > 0;
      if (f === 'earlyCancelFee') return v.applies !== false;
      if (f === 'autoRenew') return v.renews !== false;
      if (f === 'cancel') return Array.isArray(v.channels) ? v.channels.length > 0 : true;
      return true;
    };
    // A claim the page gives nothing to check it against is not confirmed, and is not a contradiction either: listed apart.
    LINES.forEach(function (f) {
      const lv = val(Lb[f]);
      if (!lv || val(P[f])) return;
      if (f === 'virtualCurrency' && !lv.used) return;
      // Where the page marks a line not applicable, only a claim of "nothing" agrees with it. Every affirmative commitment
      // (a renewal, a minimum term, a notice period, a cancellation fee, a cancel channel) has no support there.
      if (P[f] && P[f].status === 'not_applicable' && !affirms(f, lv)) return;
      if (out.mismatches.some(function (m) { return m.field === f; })) return;
      out.unverifiable.push({ field: f, kind: 'unverifiable', severity: 'low', label: lv, labelSays: tri(function (l) { return display(f, Lb[f], l); }), text: tri(function (l) { return pick(T.mismatch.unverifiable, l); }) });
    });
    // A stated line the page does speak to is still only as good as each claim inside it: a supported parent proves nothing about a detail the
    // page never gives (a renewal period, a minimum total, a channel, an address). Every claimed subfield is checked on its own; one the page does
    // not confirm is listed as unverifiable (a subfield that contradicts the page is already a mismatch above).
    const norm = function (x) { return String(x).replace(/[\s.\-\/]/g, '').toLowerCase(); };
    const same = function (k, x, y) {
      if (typeof x === 'number' && typeof y === 'number') return k === 'eurPerUnit' && y !== 0 ? Math.abs(x - y) / y <= 0.01 : Math.abs(x - y) <= 0.005;
      if (typeof x === 'string' && typeof y === 'string') return k === 'address' ? norm(x) === norm(y) : x.toLowerCase() === y.toLowerCase();
      if (Array.isArray(x) && Array.isArray(y)) return x.every(function (c) { return y.indexOf(c) >= 0; });
      if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) && !Array.isArray(y)) return Object.keys(x).every(function (kk) { return x[kk] == null || same(kk, x[kk], y[kk]); });
      return x === y;
    };
    LINES.forEach(function (f) {
      const lv = val(Lb[f]), pv = val(P[f]);
      if (!lv || !pv) return;   // a whole line the page does not speak to is listed above
      if (f === 'virtualCurrency' && !lv.used) return;
      if (out.mismatches.some(function (m) { return m.field === f; })) return;
      Object.keys(lv).forEach(function (k) {
        const x = lv[k];
        if (x == null || (Array.isArray(x) && !x.length)) return;   // not a claim
        let y = pv[k];
        if (k === 'currency' && y == null) y = 'EUR';   // an unnamed currency is the euro, as in the comparison above
        if (k === 'address' && typeof x === 'string' && C.contains(x)) return;   // the page prints it somewhere
        if (y != null && same(k, x, y)) return;
        out.unverifiable.push({ field: f, subfield: k, kind: 'unverifiable', severity: 'low', label: x, labelSays: tri(function (l) { return display(f, Lb[f], l); }), text: tri(function (l) { return pick(T.mismatch.unverifiable, l); }) });
      });
    });
    out.verified = out.ok && out.unverifiable.length === 0;
    return out;
  }

  return { label: { SCHEMA: SCHEMA, VERSION: VERSION, LINES: LINES, TEXT: T, CSS: LABEL_CSS, fromReport: fromReport, render: render, verify: verify, display: display } };
});
