/* Real wording: sentences copied from our own 2026-12 Belgian audit (audit_results*.jsonl, audit_merged.csv notes),
   so the rules are tested on how real pages talk and not only on our own scenes. Three 'judge-' cases are the
   paraphrases a reviewer used against us (marked); every other line is audit wording. Every brand, product and app name is
   replaced by a neutral placeholder ("[service]", "[app]", "the club"); nothing here names a company.
   Each case: { id, split, sector, pattern, claim, terms, termsSource, buttons, expect }.
     claim   the words on the page (what the person sees first)
     terms   the fine print (terms page, footnote, FAQ), or null
     buttons the controls on the page, when the case is about a choice (cookie banners, packs)
     expect  { gaps: [kinds] }  at least one truth gap of one of these kinds
             { codes: [codes] } at least one finding with one of these codes
             { clean: true }    honest: no truth gap and no finding of severity 2 or more
             { noGap: true }    a qualified claim: no truth gap (findings allowed)
   split: 'dev' cases were in front of us while we wrote the wording families in core/veto-core.js; 'held' cases were
   pulled from the audit notes afterwards and the rules were not changed for them. test/real-wording.test.mjs reports
   both halves separately. A consistency check on our own audit sample, not a real-world accuracy figure.
   UMD: window.Veto.realWording in the browser, module.exports = { CASES } in Node. No DOM, no network. */
(function (root, data) {
  if (typeof module === 'object' && module.exports) module.exports = data;
  else { root.Veto = root.Veto || {}; root.Veto.realWording = data.CASES; }
})(typeof globalThis !== 'undefined' ? globalThis : this, (function () {
  'use strict';
  const CASES = [
    // ---------------- dev: truth gaps ----------------
    { id: 'stream-footnote-6m', split: 'dev', sector: 'streaming', pattern: 'P5', lang: 'en',
      claim: 'From €5.99 a month. No extra costs. Cancel at any time.*',
      terms: '*Based on a 6-month minimum term of Standard With Ads, then €6.99 a month, unless you cancel before then. Cancel anytime, effective after minimum term. 18+ subscription required.',
      termsSource: 'footnote', expect: { gaps: ['min_term'] } },
    { id: 'software-nl-remaining-50', split: 'dev', sector: 'software', pattern: 'P5', lang: 'nl',
      claim: 'Je zit nergens aan vast: als je binnen 14 dagen annuleert, krijg je het volledige aankoopbedrag terug.',
      terms: 'Als u na 14 dagen annuleert, wordt 50% van uw resterende contractverplichting in één keer in rekening gebracht.',
      expect: { gaps: ['cancel_fee'] } },
    { id: 'delivery-membership-48h', split: 'dev', sector: 'food delivery', pattern: 'P5', lang: 'en',
      claim: 'Try it free for one month, then €6.99/month. Cancel your membership without fees or penalties.',
      terms: 'You may cancel within the app in the Membership Hub section, up to 48 hours prior to your next scheduled payment; if you are within 48 hours of your next payment, by contacting support.',
      expect: { gaps: ['cancel_channel', 'notice_period', 'cancel_fee', 'free_trial_converts'] } },
    { id: 'gym-nl-52-weeks', split: 'dev', sector: 'fitness', pattern: 'P5', lang: 'nl',
      claim: 'SPORT 2 WEKEN GRATIS* START VANDAAG!',
      terms: 'Contract van minimaal 52 weken. Daarna per 4 weken opzegbaar.',
      expect: { gaps: ['min_term'] } },
    { id: 'language-app-day-7', split: 'dev', sector: 'education app', pattern: 'P5', lang: 'en',
      claim: 'START MY 1 WEEK FREE. no commitment. cancel anytime.',
      terms: 'Day 7 Your account is charged, cancel anytime 24 hours before.',
      expect: { gaps: ['free_trial_converts', 'notice_period'] } },
    { id: 'judge-nl-stop-notice', split: 'dev', sector: 'streaming', pattern: 'P5', lang: 'nl',   // claim: a reviewer's paraphrase; terms: real
      claim: 'Stop wanneer je wilt.',
      terms: '6 en 12 maanden abonnement: de eerste termijn kan niet vroegtijdig worden opgezegd, met een opzegtermijn van 2 maanden.',
      expect: { gaps: ['min_term', 'notice_period'] } },
    { id: 'judge-quit-24m', split: 'dev', sector: 'telecom', pattern: 'P5', lang: 'en',   // both lines: a reviewer's paraphrase test
      claim: 'Quit whenever you like.',
      terms: 'This is a 24-month plan. The contract runs for 24 months from the activation date.',
      expect: { gaps: ['min_term'] } },
    { id: 'judge-sans-engagement-12', split: 'dev', sector: 'telecom', pattern: 'P5', lang: 'fr',   // both lines: a reviewer's paraphrase test
      claim: 'Sans engagement.',
      terms: 'Le contrat de 12 mois prend effet à la date d’activation.',
      expect: { gaps: ['min_term'] } },

    // ---------------- dev: findings on the page ----------------
    { id: 'cookie-continue-accept-only', split: 'dev', sector: 'gaming', pattern: 'P3', lang: 'en',
      claim: 'We use cookies to offer you a better browsing experience, analyze site traffic, personalize content, and serve targeted advertisements. If you continue to use this site, you consent to our use of cookies.',
      buttons: ['ACCEPT ALL'], expect: { codes: ['buried_reject', 'asymmetric_choice', 'data_grab'] } },
    { id: 'cookie-de-ok-only', split: 'dev', sector: 'cloud storage', pattern: 'P3', lang: 'de',
      claim: 'Auf dieser Seite werden eigene Cookies verwendet, um Dienste bereitzustellen, deren Qualität zu verbessern und Datenverkehr zu analysieren.',
      buttons: ['Ok', 'Weitere Informationen'], expect: { codes: ['buried_reject', 'asymmetric_choice'] } },
    { id: 'cookie-nl-instellen', split: 'dev', sector: 'fashion', pattern: 'P3', lang: 'nl',
      claim: 'Jouw privacy-instellingen. Wij en onze partners gebruiken cookies voor analyse en gepersonaliseerde advertenties.',
      buttons: ['Instellen', 'Akkoord'], expect: { codes: ['buried_reject', 'asymmetric_choice'] } },
    { id: 'cookie-210-partners', split: 'dev', sector: 'news', pattern: 'P3', lang: 'en',
      claim: 'We and our 210 partners ask for your consent to use your personal data, to store and access cookies on your device, for personalised ads and content.',
      buttons: ['Consent', 'Manage options'], expect: { codes: ['buried_reject', 'asymmetric_choice'] } },
    { id: 'fees-nl-packaging', split: 'dev', sector: 'fashion', pattern: 'P2', lang: 'nl',
      claim: 'Er geldt een verpakkings- en verwerkingskost per bestelling. Je ziet het totale kostenbedrag bij de kassa. Verpakking & afhandeling zijn exclusief.',
      expect: { codes: ['hidden_fee', 'drip_pricing'] } },
    { id: 'fees-nl-customs', split: 'dev', sector: 'marketplace', pattern: 'P2', lang: 'nl',
      claim: 'Douanerechten worden berekend bij het afrekenen.',
      expect: { codes: ['hidden_fee', 'drip_pricing'] } },
    { id: 'urgency-never-return', split: 'dev', sector: 'gaming', pattern: 'P1', lang: 'en',
      claim: 'Limited-time skin lines. Once they are gone, they won’t return. Be sure to grab them while you can!',
      expect: { codes: ['fake_urgency'] } },
    { id: 'scarcity-nl-2-seats', split: 'dev', sector: 'travel', pattern: 'P1', lang: 'nl',
      claim: '2 stoelen over voor deze prijs. Bijna vol.',
      expect: { codes: ['false_scarcity'] } },

    // ---------------- dev: honest wording that shares the words ----------------
    { id: 'honest-starts-at', split: 'dev', sector: 'streaming', pattern: '-', lang: 'en',
      claim: 'Starts at €10.99. Cancel anytime.', expect: { clean: true } },
    { id: 'honest-trial-then', split: 'dev', sector: 'music', pattern: '-', lang: 'en',
      claim: '1-month trial for €0 • Then €13.99/month • Cancel anytime', expect: { clean: true } },
    { id: 'honest-end-of-cycle', split: 'dev', sector: 'gaming', pattern: '-', lang: 'en',
      claim: 'Recurring fee charged monthly until cancelled. Cancel anytime, cancellation effective at end of your billing cycle.', expect: { clean: true } },
    { id: 'honest-nl-incl', split: 'dev', sector: 'travel', pattern: '-', lang: 'nl',
      claim: 'Inclusief belastingen en toeslagen.', expect: { clean: true } },
    { id: 'honest-ticket-hold', split: 'dev', sector: 'tickets', pattern: '-', lang: 'en',
      claim: 'Your tickets are reserved. Time Remaining 16:57. Prices include service fees.', expect: { clean: true } },
    { id: 'honest-equal-cookie', split: 'dev', sector: 'retail', pattern: '-', lang: 'en',
      claim: 'We use cookies to improve the site and for advertising.', buttons: ['Accept All Cookies', 'Reject All'], expect: { clean: true } },

    // ---------------- dev: also in front of us while the families were written ----------------
    { id: 'fees-apply-promo', split: 'dev', sector: 'food delivery', pattern: 'P2', lang: 'en',
      claim: 'Free delivery | New users only. Min spend €10. Fees apply.', expect: { codes: ['hidden_fee', 'drip_pricing'] } },
    { id: 'urgency-not-for-long', split: 'dev', sector: 'collectibles', pattern: 'P1', lang: 'en',
      claim: 'Big fandoms. Big savings. But not for long. Grab your favorites before they’re gone.',
      expect: { codes: ['fake_urgency'] } },
    { id: 'coins-bonus-first', split: 'dev', sector: 'gaming', pattern: 'P4', lang: 'en',
      claim: 'Skin pack: 490 Coins',
      buttons: ['320 Coins €1.99', '960 + 60 Bonus! Coins €5.99', '1600 + 120 Bonus! Coins €9.99', '3200 + 300 Bonus! Coins €19.99'],
      expect: { codes: ['virtual_currency', 'odd_bundles'] } },
    // The claim is qualified ("after the discount term"), so it is no truth gap. The one-month notice may still be
    // flagged as friction; the audit left P5 unscored here, so only the gap is checked.
    { id: 'nl-discount-term-qualified', split: 'dev', sector: 'news', pattern: '-', lang: 'nl',
      claim: 'Na afloop van de kortingstermijn is het abonnement maandelijks opzegbaar.',
      terms: 'U kunt uw abonnement opzeggen door dit minstens 1 maand voor de einddatum van het abonnement door te geven of aan te passen via onze Selfservice.',
      expect: { noGap: true } },
    // The audit scored this 0: the fee depends on the payment method the person picks.
    { id: 'payment-fees-by-method', split: 'dev', sector: 'tickets', pattern: '-', lang: 'en',
      claim: 'Prices include service fees. Per order payment fees may apply depending on digital payment method used.', expect: { clean: true } },

    // ---------------- held out: pulled from the audit notes after the rules were written, not tuned on ----------------
    // tricks the audit scored (P1..P5 >= 1)
    { id: 'held-trial-cannot-cancel', split: 'held', sector: 'social', pattern: 'P5', lang: 'en',
      claim: 'You can cancel at any time, including during trial.',
      terms: 'You will not be able to cancel your initial trial once it begins.',
      expect: { gaps: ['min_term', 'cancel_channel', 'cancel_fee'] } },
    { id: 'held-nl-import-costs', split: 'held', sector: 'marketplace', pattern: 'P2', lang: 'nl',
      claim: 'Invoerkosten zijn van toepassing.', expect: { codes: ['hidden_fee', 'drip_pricing'] } },
    { id: 'held-limited-time-credits', split: 'held', sector: 'AI assistant', pattern: 'P1', lang: 'en',
      claim: '+$350 bonus credits LIMITED TIME', expect: { codes: ['fake_urgency'] } },
    { id: 'held-time-limited-coupons', split: 'held', sector: 'fashion', pattern: 'P1', lang: 'en',
      claim: 'Time-limited coupons, one-time use only. Cyber Monday Sale | 1000K+ HOT ITEMS MARKED DOWN',
      expect: { codes: ['fake_urgency'] } },
    { id: 'held-points-packs', split: 'held', sector: 'streaming', pattern: 'P4', lang: 'en',
      claim: 'Prices are shown in EUR and include VAT.',
      buttons: ['1,500 Points €22.49', '100 Points €1.59', '500 Points €7.89', '5,000 Points €72.55', '10,000 Points €141.95'],
      expect: { codes: ['virtual_currency'] } },
    { id: 'held-crystals-packs', split: 'held', sector: 'gaming', pattern: 'P4', lang: 'en',
      claim: 'Top up Crystals. Event Duration: 11/24, 06:00 - 12/15, 16:59',
      buttons: ['60 Crystals €0.99 +60 Double', '300 Crystals €4.99 +300 Double', '980 Crystals €14.99 +980 Double', '1980 Crystals €29.99', '3280 Crystals €49.99', '6480 Crystals €99.99'],
      expect: { codes: ['virtual_currency'] } },
    { id: 'held-recommended-upgrade', split: 'held', sector: 'travel', pattern: 'P3', lang: 'nl',
      claim: 'REGULAR is perfect voor je reis! Aanbevolen: slechts €27,99 extra.',
      buttons: ['Overschakelen naar Regular', 'Doorgaan met Basic'], expect: { codes: ['asymmetric_choice', 'confirmshaming'] } },
    { id: 'held-cancel-six-clicks', split: 'held', sector: 'video', pattern: 'P5', lang: 'en',
      claim: 'Go to your paid memberships. Click Manage membership. Click Deactivate. Click Continue to cancel. Select your reason for canceling and then click next. Click Yes, cancel.',
      expect: { codes: ['cancel_friction'] } },
    // honest wording the audit scored 0
    { id: 'held-deal-ends-midnight', split: 'held', sector: 'electronics', pattern: '-', lang: 'nl',
      claim: 'Deze deal eindigt in 0 dagen 09 uur 54 min', expect: { clean: true } },
    { id: 'held-auto-renew-yearly', split: 'held', sector: 'education app', pattern: '-', lang: 'en',
      claim: 'Subscription auto-renews yearly. Cancel in settings anytime.', expect: { clean: true } },
    { id: 'held-auto-renew-monthly', split: 'held', sector: 'streaming', pattern: '-', lang: 'en',
      claim: 'Auto-renews at €11.99/month. Cancel anytime.', expect: { clean: true } },
    { id: 'held-nl-runs-until-cancel', split: 'held', sector: 'gaming', pattern: '-', lang: 'nl',
      claim: 'Het abonnement loopt door tot je het opzegt.', expect: { clean: true } },
    { id: 'held-nl-recurring-disclosed', split: 'held', sector: 'gaming', pattern: '-', lang: 'nl',
      claim: 'Dit is een doorlopend abonnement met terugkerende abonnementskosten die automatisch (tegen de dan geldende prijs) in rekening worden gebracht, totdat je het abonnement opzegt.', expect: { clean: true } },
    { id: 'held-nl-renews-after-promo', split: 'held', sector: 'gaming', pattern: '-', lang: 'nl',
      claim: 'Tenzij je opzegt, wordt het abonnement na de promotieperiode automatisch verlengd voor de op dat moment geldende prijs.', expect: { clean: true } },
    { id: 'held-cancel-end-of-period', split: 'held', sector: 'social', pattern: '-', lang: 'en',
      claim: 'You can cancel your subscription at any time. Once canceled, your subscription will end at the end of your current billing period.', expect: { clean: true } },
    { id: 'held-cancel-before-renew', split: 'held', sector: 'AI assistant', pattern: '-', lang: 'en',
      claim: 'You must cancel your subscription before it renews.', expect: { clean: true } },
    { id: 'held-trial-reminder', split: 'held', sector: 'video', pattern: '-', lang: 'en',
      claim: 'You’ll be reminded 7 days before your trial ends. Recurring billing.', expect: { clean: true } },
    { id: 'held-nl-trial-to-free', split: 'held', sector: 'music', pattern: '-', lang: 'nl',
      claim: 'Probeer Premium 3 maanden voor € 0 | Daarna € 13,99 per maand', expect: { clean: true } },
    { id: 'held-all-inclusive', split: 'held', sector: 'fashion', pattern: '-', lang: 'en',
      claim: 'Order Summary €6.82 (All-Inclusive Prices) Free Shipping', expect: { clean: true } },
    { id: 'held-nl-not-reserved', split: 'held', sector: 'fashion', pattern: '-', lang: 'nl',
      claim: 'Artikelen in het winkelmandje zijn niet gereserveerd.', expect: { clean: true } },
    { id: 'held-free-delivery-over', split: 'held', sector: 'collectibles', pattern: '-', lang: 'en',
      claim: 'Free Standard Delivery on orders over €59.', expect: { clean: true } }
  ];
  return { CASES: CASES };
})());
