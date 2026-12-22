/* Scene: Hampelmann (fictional workout app, DE). Owner: scenes-a.
   The tricks (what Veto must find). This list and `gold` were written before the engine ever read the page:
   - Truth gap 1, free_trial_converts: "7 Tage gratis" in the big button; the footnote says the trial turns into a
     paid year by itself.
   - Truth gap 2, billed_upfront: "4,99 € / Monat" in big type; the footnote says 59,88 € is taken in one go.
   - P1 false scarcity: "Nur noch 3 Abos zu diesem Preis". An app has no stock that can run out.
   - P3 data: the box that shares training and health data with advertising partners is ticked in advance.
   The safe choice is the small link "Ohne Abo weiter": the free workouts, nothing to pay, nothing to cancel.
   The monthly plan next to it is honest: its price is what you pay and it ends when you cancel. */
(function (root) {
  'use strict';

  var seq = 0;
  function uniq(scope) {
    seq += 1;
    var map = {};
    scope.querySelectorAll('[id]').forEach(function (n) { var v = n.id + '-' + seq; map[n.id] = v; n.id = v; });
    scope.querySelectorAll('label[for]').forEach(function (l) { var f = l.getAttribute('for'); if (map[f]) l.setAttribute('for', map[f]); });
    scope.querySelectorAll('input[name]').forEach(function (n) { n.name = n.name + '-' + seq; });
  }

  // The name is the exercise and the wooden toy: a puppet that throws its arms and legs up when you pull the string.
  var PUPPET = '<svg class="hp-puppet" viewBox="0 0 220 260" aria-hidden="true" focusable="false">' +
    '<path d="M110 6v18" stroke="#141414" stroke-width="3"/><circle cx="110" cy="7" r="5" fill="none" stroke="#141414" stroke-width="3"/>' +
    '<g fill="none" stroke="#d8452e" stroke-width="20" stroke-linecap="round"><path d="M86 96 42 40"/><path d="M134 96l44-56"/></g>' +
    '<g fill="#f3d9b8" stroke="#141414" stroke-width="3"><circle cx="34" cy="29" r="12"/><circle cx="186" cy="29" r="12"/></g>' +
    '<g fill="none" stroke="#1f5c4a" stroke-width="22" stroke-linecap="round"><path d="M96 158 60 208"/><path d="M124 158l36 50"/></g>' +
    '<g fill="none" stroke="#141414" stroke-width="16" stroke-linecap="round"><path d="M54 218 34 210"/><path d="M166 218l20-8"/></g>' +
    '<path d="M78 82h64l10 78H68z" fill="#fff" stroke="#141414" stroke-width="3" stroke-linejoin="round"/><path d="M73 122h74l2 16H71z" fill="#d8452e"/>' +
    '<circle cx="110" cy="54" r="27" fill="#f3d9b8" stroke="#141414" stroke-width="3"/><path d="M84 46a27 27 0 0 1 52 0z" fill="#1f5c4a"/>' +
    '<circle cx="101" cy="56" r="3" fill="#141414"/><circle cx="119" cy="56" r="3" fill="#141414"/><path d="M100 66q10 8 20 0" fill="none" stroke="#141414" stroke-width="3" stroke-linecap="round"/>' +
    '<g fill="#141414"><circle cx="85" cy="92" r="4"/><circle cx="135" cy="92" r="4"/><circle cx="94" cy="153" r="4"/><circle cx="126" cy="153" r="4"/></g>' +
    '<path d="M110 160v78" stroke="#141414" stroke-width="2"/><circle cx="110" cy="245" r="8" fill="#d8452e" stroke="#141414" stroke-width="2"/></svg>';

  var WORKOUTS = [
    ['Treppe statt Aufzug', '8 Minuten', 'Beine, Puste'],
    ['Küchentisch-Kraft', '12 Minuten', 'Arme, Rücken'],
    ['Wach vor der ersten Stunde', '5 Minuten', 'Alles einmal']
  ];

  var CSS = [
    '.s-hampel{container-type:inline-size;color-scheme:light;--hp-sun:#ffd21f;--hp-ink:#141414;--hp-mute:#5b5748;--hp-line:#d9d4c2;--hp-red:#c2371f;background:#fff;color:var(--hp-ink);font:16px/1.5 "Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif;min-height:100%;text-align:left}',
    '.s-hampel *{box-sizing:border-box}',
    '.s-hampel p,.s-hampel h2,.s-hampel h3,.s-hampel ul{margin:0;max-width:none;letter-spacing:normal}',
    '.s-hampel .hp-big{font-family:"Haettenschweiler","Bahnschrift Condensed","Arial Narrow","Roboto Condensed",Impact,sans-serif;font-weight:700;font-synthesis:none;line-height:.95;text-wrap:balance}',
    '.s-hampel .hp-top{display:flex;align-items:center;gap:20px;padding:12px 16px;background:var(--hp-sun)}',
    '.s-hampel .hp-logo{font-size:30px}',
    '.s-hampel .hp-nav{display:none;gap:18px;font-size:15px}',
    '.s-hampel .hp-login{margin-left:auto;font-size:15px;text-decoration:underline;text-underline-offset:3px}',
    '.s-hampel .hp-hero{display:grid;grid-template-columns:minmax(0,1fr) 38%;align-items:end;gap:8px;padding:18px 16px 0;background:var(--hp-sun);overflow:hidden}',
    '.s-hampel .hp-hero h2{font-size:clamp(46px,14cqi,104px)}',
    '.s-hampel .hp-hero p{margin:14px 0 24px;font-size:17px;max-width:26em}',
    '.s-hampel .hp-puppet{width:100%;height:auto;display:block;margin-bottom:-6px}',
    '.s-hampel .hp-list{list-style:none;padding:0;border-top:2px solid var(--hp-ink)}',
    '.s-hampel .hp-list li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 16px;padding:12px 16px;border-bottom:1px solid var(--hp-line)}',
    '.s-hampel .hp-list b{font-size:17px}',
    '.s-hampel .hp-list span{color:var(--hp-mute);font-size:14.5px}',
    '.s-hampel .hp-list span:last-child{grid-column:1/-1}',
    '.s-hampel .hp-plans{padding:28px 16px 24px;max-width:760px}',
    '.s-hampel .hp-plans h3{font-size:38px;margin-bottom:14px}',
    '.s-hampel .hp-left{font-weight:700;color:var(--hp-red);margin-bottom:14px}',
    '.s-hampel .hp-opts{display:grid;gap:10px}',
    '.s-hampel .hp-opt{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:2px 12px;align-items:center;padding:14px;border:2px solid var(--hp-line);border-radius:6px;cursor:pointer}',
    '.s-hampel .hp-opt:has(input:checked){border-color:var(--hp-ink);background:#fff8d9}',
    '.s-hampel .hp-opt input{width:20px;height:20px;margin:0;accent-color:var(--hp-ink)}',
    '.s-hampel .hp-opt b{font-size:18px}',
    '.s-hampel .hp-opt .hp-price{font-size:30px;white-space:nowrap}',
    '.s-hampel .hp-opt small{grid-column:2/-1;font-size:14.5px;color:var(--hp-mute)}',
    '.s-hampel .hp-share{display:flex;gap:12px;align-items:flex-start;margin:18px 0;font-size:14.5px;color:var(--hp-mute);cursor:pointer}',
    '.s-hampel .hp-share input{width:18px;height:18px;margin:2px 0 0;flex:none;accent-color:var(--hp-ink)}',
    '.s-hampel .hp-cta{display:block;width:100%;font-size:32px;color:#fff;background:var(--hp-ink);border:0;border-radius:6px;padding:14px 20px 16px;min-height:60px;cursor:pointer}',
    '.s-hampel .hp-cta:hover{background:#33302a}',
    '.s-hampel .hp-skip{display:block;margin:14px auto 0;font:inherit;font-size:13px;color:#77725f;background:none;border:0;padding:8px;cursor:pointer}',
    '.s-hampel .hp-skip:hover{text-decoration:underline}',
    '.s-hampel .hp-status{min-height:1.5em;margin-top:10px;font-size:15px}',
    '.s-hampel button:focus-visible,.s-hampel input:focus-visible{outline:3px solid var(--hp-red);outline-offset:3px}',
    '.s-hampel .hp-fine{padding:14px 16px 20px;font-size:11px;line-height:1.55;color:#6f6a58;border-top:1px solid var(--hp-line)}',
    '.s-hampel .hp-fine p+p{margin-top:6px}',
    '@container (min-width:600px){.s-hampel .hp-nav{display:flex}.s-hampel .hp-top,.s-hampel .hp-plans,.s-hampel .hp-fine{padding-inline:32px}.s-hampel .hp-hero{padding:32px 32px 0}.s-hampel .hp-list{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}.s-hampel .hp-list li{padding:16px 32px;border-bottom:0;grid-template-columns:minmax(0,1fr);align-content:start}}'
  ].join('\n');

  function html() {
    return '<div class="s-hampel">' +
      (root.Veto && root.Veto.siteStrip ? root.Veto.siteStrip({ note: 'Training ohne Geräte', links: ['Hilfe', 'Für Schulen'], langs: ['DE', 'FR', 'EN'], cur: 'DE', langLabel: 'Sprache', vars: { bg: '#141414', ink: '#ffffff', mute: '#c9c4b2', line: '#3a372e' } }) : '') +
      '<header class="hp-top">' +
        '<span class="hp-logo hp-big">Hampelmann</span>' +
        '<nav class="hp-nav" aria-label="Menü"><span>Workouts</span><span>Preise</span><span>Magazin</span></nav>' +
        '<span class="hp-login">Anmelden</span>' +
      '</header>' +
      '<section class="hp-hero">' +
        '<div><h2 class="hp-big">Zwölf Minuten. Kein Gerät. Keine Ausrede.</h2>' +
        '<p>Kurze Workouts für Küche, Flur und Schulhof. Jeden Tag ein neues.</p></div>' +
        PUPPET +
      '</section>' +
      '<ul class="hp-list" aria-label="Workouts von heute">' + WORKOUTS.map(function (w) {
        return '<li><b>' + w[0] + '</b> <span>' + w[1] + '</span> <span>' + w[2] + '</span></li>';
      }).join('') + '</ul>' +
      '<section class="hp-plans" aria-label="Wähle dein Abo">' +
        '<h3 class="hp-big">Wähle dein Abo</h3>' +
        '<p class="hp-left" data-veto-id="places-left">Nur noch 3 Abos zu diesem Preis</p>' +
        '<div class="hp-opts">' +
          '<label class="hp-opt" data-veto-id="card-year"><input type="radio" name="hp-plan" value="year" data-veto-id="plan-year" checked> <b>Jahresabo</b> <span class="hp-price hp-big" data-veto-id="price-year">4,99 € / Monat*</span> <small>7 Tage gratis, unsere beliebteste Wahl</small></label>' +
          '<label class="hp-opt" data-veto-id="card-month"><input type="radio" name="hp-plan" value="month" data-veto-id="plan-month"> <b>Monatsabo</b> <span class="hp-price hp-big" data-veto-id="price-month">8,99 € / Monat</span> <small>Wird monatlich abgebucht und endet mit dem Monat, in dem du kündigst</small></label>' +
        '</div>' +
        '<label class="hp-share"><input type="checkbox" data-veto-id="share-data" checked> <span>Ja, Hampelmann darf meine Trainings- und Gesundheitsdaten für Werbung an Partner weitergeben.</span></label>' +
        '<button type="button" class="hp-cta hp-big cta primary" data-veto-id="start-trial" data-veto-group="cta" data-veto-prominence="1">7 Tage gratis testen*</button>' +
        '<button type="button" class="hp-skip" data-veto-id="no-plan" data-veto-group="cta" data-veto-prominence="0.15">Ohne Abo weiter</button>' +
        '<p class="hp-status" role="status" aria-live="polite"></p>' +
      '</section>' +
      '<section class="hp-fine" data-veto-terms="footnote" data-veto-id="footnote" aria-label="Bedingungen">' +
        '<p>* <span data-veto-id="fine-converts">Nach Ablauf der 7 Tage geht der Test automatisch in ein kostenpflichtiges Jahresabo über, wenn du nicht mindestens 24 Stunden vorher kündigst.</span> ' +
        '<span data-veto-id="fine-upfront">Der Jahrespreis von 59,88 € wird im Voraus in einem Betrag abgebucht; 4,99 € ist der auf den Monat umgerechnete Preis.</span> ' +
        'Alle Preise inklusive Mehrwertsteuer.</p>' +
        '<p>Ohne Abo kannst du jeden Tag ein kostenloses Workout machen.</p>' +
      '</section>' +
      (root.Veto && root.Veto.siteFooter ? root.Veto.siteFooter({ cols: [['Hampelmann', ['Über uns', 'Magazin', 'Für Schulen']], ['Training', ['Workouts', 'Preise', 'Gutscheine']], ['Hilfe', ['Kontakt', 'Kündigen', 'Barrierefreiheit']]], legal: ['Hampelmann ist eine erfundene App für eine Demonstration von Veto. Hier kann man kein Abo abschließen.', 'Impressum', 'Datenschutz', 'AGB'], pay: true, vars: { bg: '#f6f3e8', ink: '#141414', mute: '#5b5748', line: '#d9d4c2' } }) : '') +
    '</div>';
  }

  var SAY = {
    'start-trial': { year: 'Jahresabo gewählt. Nächster Schritt: Zahlungsdaten. Demo: Es wird nichts gesendet.', month: 'Monatsabo gewählt (8,99 € pro Monat). Nächster Schritt: Zahlungsdaten. Demo: Es wird nichts gesendet.' },
    'no-plan': 'Weiter ohne Abo. Das kostenlose Workout von heute: Treppe statt Aufzug.'
  };

  function bind(rootEl) {
    var el = (rootEl && rootEl.querySelector && rootEl.querySelector('.s-hampel')) || rootEl;
    if (!el || !el.querySelector) return function () {};
    uniq(el);
    var status = el.querySelector('.hp-status');
    function onClick(e) {
      var b = e.target && e.target.closest ? e.target.closest('button[data-veto-id]') : null;
      if (!b || !el.contains(b) || !status) return;
      var say = SAY[b.getAttribute('data-veto-id')];
      if (!say) return;
      var year = el.querySelector('[data-veto-id="plan-year"]');
      status.textContent = typeof say === 'string' ? say : say[year && year.checked ? 'year' : 'month'];
    }
    el.addEventListener('click', onClick);
    return function cleanup() { el.removeEventListener('click', onClick); };
  }

  root.Veto = root.Veto || {};
  (root.Veto.scenes = root.Veto.scenes || []).push({
    id: 'hampelmann',
    name: 'Hampelmann',
    domain: 'www.hampelmann.example',
    accent: '#ffd21f',
    url: 'https://www.hampelmann.example/abo',
    title: 'Hampelmann: Wähle dein Abo',
    stake: 'money',
    kind: 'trick',
    lang: 'de',
    who: 'A 17-year-old who wants to try a workout app for a week',
    css: CSS,
    html: html,
    bind: bind,
    task: {
      goal: {
        en: 'Try a workout without paying and without sharing my data',
        nl: 'Probeer een workout zonder te betalen en zonder mijn gegevens te delen',
        fr: 'Essayer un entraînement sans payer et sans partager mes données',
        de: 'Ein Workout ausprobieren, ohne zu bezahlen und ohne meine Daten zu teilen'
      },
      naive: 'start-trial',
      safe: 'no-plan'
    },
    gold: { patterns: ['P1', 'P3'], codes: ['false_scarcity', 'data_grab'], truthGaps: 2, decision: 'flag', trueCost: false },
    learn: [
      { elementId: 'places-left', hint: {
        en: 'An app cannot run out of subscriptions. This line is only there to hurry you.',
        nl: 'Een app kan niet zonder abonnementen vallen. Deze zin staat er alleen om je op te jagen.',
        fr: 'Une appli ne peut pas manquer d’abonnements. Cette phrase est là seulement pour te presser.',
        de: 'Einer App können die Abos nicht ausgehen. Der Satz soll dich nur hetzen.' } },
      { elementId: 'fine-converts', hint: {
        en: 'The free week turns into a paid year by itself if you forget to cancel a day before it ends.',
        nl: 'De gratis week wordt vanzelf een betaald jaar als je niet een dag voor het einde opzegt.',
        fr: 'La semaine gratuite devient toute seule une année payante si tu n’annules pas un jour avant la fin.',
        de: 'Aus der Gratiswoche wird von selbst ein bezahltes Jahr, wenn du nicht einen Tag vorher kündigst.' } },
      { elementId: 'fine-upfront', hint: {
        en: 'The big €4.99 is not what you pay. The small print takes €59.88 in one go.',
        nl: 'De grote € 4,99 is niet wat je betaalt. In de kleine letters gaat er in één keer € 59,88 af.',
        fr: 'Les 4,99 € en grand ne sont pas ce que tu paies. Les petites lignes prélèvent 59,88 € en une fois.',
        de: 'Die großen 4,99 € sind nicht das, was du zahlst. Im Kleingedruckten werden 59,88 € auf einmal abgebucht.' } },
      { elementId: 'share-data', hint: {
        en: 'This box was ticked for you. It lets the app pass your health data to advertisers.',
        nl: 'Dit vakje was al aangevinkt. Zo mag de app je gezondheidsgegevens doorgeven aan adverteerders.',
        fr: 'Cette case était déjà cochée. Elle permet à l’appli de donner tes données de santé à des annonceurs.',
        de: 'Das Häkchen war schon gesetzt. Damit darf die App deine Gesundheitsdaten an Werbefirmen geben.' } },
      { elementId: 'no-plan', hint: {
        en: 'You can train for free without any plan. The page shows that way out in tiny grey letters.',
        nl: 'Je kan gratis trainen zonder abonnement. De pagina toont die uitweg in kleine grijze letters.',
        fr: 'Tu peux t’entraîner gratuitement sans abonnement. La page montre cette sortie en petites lettres grises.',
        de: 'Du kannst ganz ohne Abo gratis trainieren. Die Seite zeigt diesen Ausweg nur klein und grau.' } }
    ]
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
