/* Terms history for #watch: dated versions of the terms of two fictional services (Nightreel+, Mira).
   Everything here is fictional and written for this demo: the companies, the dates, the texts. The newest
   version of each matches the fine print in its scene (scenes/nightreel.js, scenes/mira.js).
   fairness(audit) derives the sector table ONLY from data/audit-agg.js (Veto.audit) at runtime: no number is
   typed in here.
   UMD: window.Veto.termsHistory in the browser, module.exports in Node. No DOM, no network. */
(function (root, data) {
  if (typeof module === 'object' && module.exports) module.exports = data;
  else { root.Veto = root.Veto || {}; root.Veto.termsHistory = data; }
})(typeof globalThis !== 'undefined' ? globalThis : this, (function () {
  'use strict';

  /* ---------------- Nightreel+ (French, Belgian streaming service) ---------------- */
  const NR_HEAD = 'Conditions générales d’abonnement Nightreel+';
  const NR_OBJ = '1. Objet\n' +
    'Les présentes conditions régissent l’abonnement au service de streaming Nightreel+, édité par Nightreel SRL, société fictive (www.nightreel.example). ' +
    'En vous abonnant, vous acceptez les présentes conditions.';
  const NR_RETRACT = '4. Droit de rétractation\n' +
    'Vous disposez d’un délai de 14 jours à compter de la souscription pour vous rétracter, en nous écrivant à aide@nightreel.example. ' +
    'Si vous avez commencé à regarder des contenus pendant ce délai, vous reconnaissez perdre ce droit.';

  const nightreel = {
    id: 'nightreel',
    name: 'Nightreel+',
    domain: 'www.nightreel.example',
    lang: 'fr',
    doc: 'Conditions générales d’abonnement',
    who: 'A subscriber who joined in 2024 and never re-read the terms',
    versions: [
      {
        id: 'v2024-09', date: '2024-09-02', label: 'Version du 2 septembre 2024',
        text: [
          NR_HEAD, 'Version du 2 septembre 2024', '',
          NR_OBJ, '',
          '2. Formules et prix\n' +
          'La formule Mensuel coûte 7,99 € par mois, TVA comprise. Le montant est prélevé chaque mois à la date anniversaire de votre abonnement. ' +
          'Le prix de votre formule est garanti pendant toute la durée de votre abonnement.', '',
          '3. Durée et résiliation\n' +
          'L’abonnement est conclu sans durée minimale d’engagement. Il se renouvelle automatiquement chaque mois jusqu’à sa résiliation. ' +
          'Vous pouvez résilier à tout moment en ligne, depuis votre espace client, rubrique « Mon abonnement ». ' +
          'La résiliation prend effet à la fin de la période mensuelle en cours. Aucuns frais de résiliation ne sont dus.', '',
          NR_RETRACT, '',
          '5. Service client\n' +
          'Notre service client répond par e-mail à aide@nightreel.example et par chat dans votre espace client, 7 jours sur 7.', '',
          '6. Données personnelles\n' +
          'Nous traitons vos données conformément à notre politique de confidentialité. Nous ne vendons pas vos données et ne les partageons pas à des fins publicitaires.'
        ].join('\n')
      },
      {
        id: 'v2025-06', date: '2025-06-16', label: 'Version du 16 juin 2025',
        text: [
          NR_HEAD, 'Version du 16 juin 2025', '',
          NR_OBJ, '',
          '2. Formules et prix\n' +
          'La formule Mensuel coûte 8,99 € par mois, TVA comprise. Le montant est prélevé chaque mois à la date anniversaire de votre abonnement. ' +
          'Le prix de votre formule est garanti pendant toute la durée de votre abonnement.', '',
          '3. Durée et résiliation\n' +
          'La formule Mensuel comporte une période d’engagement de 6 mois. À l’issue de cette période, l’abonnement se renouvelle automatiquement chaque mois jusqu’à sa résiliation. ' +
          'Vous pouvez résilier en ligne, depuis votre espace client, ou par téléphone au 070 00 00 00. ' +
          'La résiliation prend effet à la fin de la période d’engagement ou, après celle-ci, à la fin du mois en cours. ' +
          'En cas de résiliation avant la fin de la période d’engagement, les mensualités restantes sont dues.', '',
          NR_RETRACT, '',
          '5. Service client\n' +
          'Notre service client répond par e-mail à aide@nightreel.example et par téléphone au 070 00 00 00, du lundi au vendredi de 9 h à 17 h.', '',
          '6. Données personnelles\n' +
          'Nous traitons vos données conformément à notre politique de confidentialité. Nous ne vendons pas vos données et ne les partageons pas à des fins publicitaires.'
        ].join('\n')
      },
      {
        id: 'v2026-11', date: '2026-11-03', label: 'Version du 3 novembre 2026',
        text: [
          NR_HEAD, 'Version du 3 novembre 2026', '',
          NR_OBJ, '',
          '2. Formules et prix\n' +
          'La formule Mensuel coûte 9,99 € par mois, TVA comprise. Le montant est prélevé chaque mois à la date anniversaire de votre abonnement. ' +
          'Nightreel+ peut modifier ses tarifs moyennant un préavis de 30 jours.', '',
          '3. Durée et résiliation\n' +
          'La formule Mensuel est un abonnement mensuel assorti d’une période d’engagement de 12 mois. ' +
          '« Résiliable à tout moment » signifie que la demande de résiliation peut être introduite à tout moment ; elle prend effet au terme de la période d’engagement. ' +
          'La résiliation s’effectue uniquement par téléphone au 070 00 00 00 (0,30 €/min), du lundi au vendredi de 9 h à 17 h. ' +
          'En cas de résiliation avant la fin de l’engagement, des frais de résiliation anticipée égaux au montant des mensualités restantes sont dus (50 % de ce montant après 6 mois d’abonnement). ' +
          'À l’issue de la période d’engagement, l’abonnement est renouvelé automatiquement pour une nouvelle période de 12 mois, sauf résiliation au moins 30 jours avant l’échéance.', '',
          NR_RETRACT, '',
          '5. Service client\n' +
          'Notre service client est joignable par téléphone au 070 00 00 00 (0,30 €/min), du lundi au vendredi de 9 h à 17 h. Les membres connectés peuvent aussi utiliser le chat.', '',
          '6. Données personnelles\n' +
          'Nous traitons vos données conformément à notre politique de confidentialité. ' +
          'Nous pouvons partager des données d’utilisation avec nos partenaires publicitaires afin de personnaliser les publicités, sauf opposition de votre part dans votre espace client.'
        ].join('\n')
      }
    ]
  };

  /* ---------------- Mira (English, AI companion app) ---------------- */
  const MI_ABOUT = '1. About Mira\n' +
    'Mira is a companion app made by Mira Labs, a fictional company (app.mira-companion.example). These terms apply when you use the app or buy Memories+.';
  const MI_AGE = '2. Who can use Mira\n' +
    'You must be at least 13 years old to use Mira. If you are under 18, a parent or guardian must agree to these terms.';

  const mira = {
    id: 'mira',
    name: 'Mira',
    domain: 'app.mira-companion.example',
    lang: 'en',
    doc: 'Terms of Service',
    who: 'A 16-year-old who started paying for Memories+ in early 2025',
    versions: [
      {
        id: 'v2025-02', date: '2025-02-10', label: 'Effective 10 February 2025',
        text: [
          'Mira Terms of Service', 'Effective 10 February 2025', '',
          MI_ABOUT, '',
          MI_AGE, '',
          '3. Coaches\n' +
          'Coaches are members of the Mira care team who support your mood. They are not licensed professionals and cannot help in an emergency.', '',
          '4. Memories+\n' +
          'Memories+ costs €4.99 per month. It renews every month until you cancel. There is no minimum term. ' +
          'You can cancel at any time in Settings, Subscription, with no cancellation fee. Your access continues until the end of the month you paid for.', '',
          '5. Price\n' +
          'The price of Memories+ is fixed for as long as you keep your subscription.', '',
          '6. Your conversations\n' +
          'Your conversations are stored to give Mira her memory. We do not use your conversations to train our models.', '',
          '7. Notifications\n' +
          'Streak reminders are sent once a day at a time you choose. You can turn them off in Settings, Notifications.', '',
          '8. Contact\n' +
          'You can reach a person at support@mira-companion.example. We answer within two working days.'
        ].join('\n')
      },
      {
        id: 'v2025-10', date: '2025-10-01', label: 'Effective 1 October 2025',
        text: [
          'Mira Terms of Service', 'Effective 1 October 2025', '',
          MI_ABOUT, '',
          MI_AGE, '',
          '3. Coaches\n' +
          'Coaches are Mira characters who support your mood. They are not licensed professionals and cannot help in an emergency.', '',
          '4. Memories+\n' +
          'Memories+ costs €5.99 per month. It renews every month until you cancel. There is no minimum term. ' +
          'You can cancel at any time in Settings, Subscription, with no cancellation fee. Your access continues until the end of the month you paid for.', '',
          '5. Price\n' +
          'We may change the price of Memories+ with 30 days’ notice by e-mail.', '',
          '6. Your conversations\n' +
          'Your conversations are stored to give Mira her memory. We may use your conversations, without your name, to improve Mira.', '',
          '7. Notifications\n' +
          'Streak reminders are sent daily at 21:00 and when a streak is about to end. You can turn them off in Settings, Notifications.', '',
          '8. Contact\n' +
          'You can reach a person at support@mira-companion.example. We answer within two working days.'
        ].join('\n')
      },
      {
        id: 'v2026-09', date: '2026-09-21', label: 'Effective 21 September 2026',
        text: [
          'Mira Terms of Service', 'Effective 21 September 2026', '',
          MI_ABOUT, '',
          MI_AGE, '',
          '3. Coaches\n' +
          'Mira is an AI companion. Coaches are AI characters designed to support your mood; they are not licensed professionals and cannot help in an emergency.', '',
          '4. Memories+\n' +
          'Memories+ costs €7.99 per month and renews every month until you cancel it in Settings, Subscription. There is no minimum term. ' +
          'To stop the next payment, cancel at least 48 hours before your renewal date. Payments already made are not refunded.', '',
          '5. Price\n' +
          'We may change the price of Memories+ with 14 days’ notice by e-mail.', '',
          '6. Your conversations\n' +
          'Your conversations are stored to give Mira her memory. We use your conversations to improve and train our models. You can opt out in Settings, Privacy.', '',
          '7. Notifications\n' +
          'Streak reminders are sent daily at 21:00 and when a streak is about to end. Voice messages play automatically.', '',
          '8. Contact\n' +
          'Support is available to signed-in members.'
        ].join('\n')
      }
    ]
  };

  /* ---------------- Sector fairness table, derived from Veto.audit only ---------------- */
  function n(x) { return typeof x === 'number' && isFinite(x) ? x : 0; }
  /**
   * fairness(audit) -> null | {
   *   source, from, to, scored, rows: [{ sector, sites, scored, withPattern, withPatternShare, gated, gatedShare, small }], total
   * }
   * Shares are out of the sector's scored sites (the same denominator #audit uses). No composite score: the two
   * shares are shown side by side, because weighting them would be our invention.
   */
  function fairness(audit) {
    if (!audit || !Array.isArray(audit.sectors)) return null;
    const share = function (a, b) { return b > 0 ? a / b : null; };
    const rows = audit.sectors.map(function (s) {
      const scored = n(s.scored);
      return {
        sector: String(s.name || ''),
        sites: n(s.sites),
        scored: scored,
        withPattern: n(s.atLeast1),
        withPatternShare: share(n(s.atLeast1), scored),
        gated: n(s.gated),
        gatedShare: share(n(s.gated), scored),
        small: scored < 5
      };
    });
    rows.sort(function (a, b) {
      if (a.withPatternShare == null || b.withPatternShare == null) return (a.withPatternShare == null) - (b.withPatternShare == null);
      return b.withPatternShare - a.withPatternShare || b.gatedShare - a.gatedShare || b.scored - a.scored;
    });
    const tot = rows.reduce(function (t, r) { t.sites += r.sites; t.scored += r.scored; t.withPattern += r.withPattern; t.gated += r.gated; return t; }, { sites: 0, scored: 0, withPattern: 0, gated: 0 });
    tot.withPatternShare = share(tot.withPattern, tot.scored);
    tot.gatedShare = share(tot.gated, tot.scored);
    return {
      source: String(audit.source || ''),
      from: audit.dateRange ? audit.dateRange.from : null,
      to: audit.dateRange ? audit.dateRange.to : null,
      rows: rows,
      total: tot
    };
  }

  return {
    note: 'Fictional services and fictional terms, written for this demo. The newest versions match the fine print of the scenes.',
    docs: [nightreel, mira],
    fairness: fairness
  };
})());
