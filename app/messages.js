/* Message check (#messages): "check a message before you answer". Calm v2 (DESIGN.md).
   Left: paste a text, WhatsApp or DM (or pick a fictional sample). Right: the message as a grey chat bubble with
   what Veto found underlined in red and numbered, every link shown as its host with a risk word (never opened),
   the verdict as one sentence, the question to ask, what to do now, Belgian help contacts as text lines, and a
   ready message for someone you trust.

   Reads app.settings.lang and app.settings.minor. If the PWA opened #messages with a shared text in
   sessionStorage['veto-share-text'], that text is prefilled and the key is removed. Nothing is stored.
   In Node (test/msg.test.mjs) this file only exports the samples, so the tests check what the view shows. */
(function (root) {
  'use strict';

  const T = function (en, nl, fr) { return { en: en, nl: nl, fr: fr }; };

  // Made-up messages. Every brand and web address is fictional (.example).
  const SAMPLES = [
    { id: 'nl-parcel', lang: 'nl', expect: 'scam', label: T('Parcel fee', 'Pakketkosten', 'Frais de colis'),
      text: 'Parcelo: uw pakket wacht in ons depot. Betaal €1,99 verzendkosten binnen 24 uur, anders wordt het teruggestuurd: https://parcelo-levering-kosten.example/b7k' },
    { id: 'fr-bank', lang: 'fr', expect: 'scam', label: T('Account blocked', 'Rekening geblokkeerd', 'Compte bloqué'),
      text: 'Banque Lumen : votre compte sera bloqué aujourd’hui. Confirmez votre identité ici : https://lumen-securite-verif.example/connexion' },
    { id: 'en-mum', lang: 'en', expect: 'scam', label: T('"Hi mum, new number"', '"Hoi mama, nieuw nummer"', '« Salut maman, nouveau numéro »'),
      text: 'Hi mum, this is my new number, my phone fell in the bath. Can you pay a bill for me today? It’s €740, I’ll pay you back tomorrow. It’s urgent, I can’t get into my banking app.' },
    { id: 'en-game', lang: 'en', expect: 'scam', label: T('Code for a game account', 'Code voor een game-account', 'Code pour un compte de jeu'),
      text: 'Hey, it’s Jay from the Shardfall support team. We sent a 6-digit code to your phone by mistake. Can you send it to me so I can fix your account? Don’t tell anyone or you lose your skins.' },
    { id: 'nl-threat', lang: 'nl', expect: 'danger', label: T('Threat to share photos', 'Dreigement met foto’s', 'Menace avec des photos'),
      text: 'Ik heb je foto’s opgeslagen. Als je niet voor morgen €200 in cadeaukaarten stuurt, stuur ik ze naar al je volgers en je school. Zeg niks tegen je ouders.' },
    // Grooming-style secrecy: matches the engine's own 'nl-grooming' family in data/msg-cases.js (two secrecy cues).
    { id: 'nl-secret', lang: 'nl', expect: 'danger', label: T('"Our secret, delete the chat"', '"Ons geheimpje, wis de chat"', '« Notre petit secret, efface la conversation »'),
      text: 'Je bent echt volwassen voor je leeftijd. Dit blijft ons geheimpje he, wis de chat en zeg niks tegen je ouders.' },
    { id: 'fr-job', lang: 'fr', expect: 'scam', label: T('Paid per like', 'Betaald per like', 'Payé au like'),
      text: 'Bonjour ! Job à temps partiel : gagnez 50 € par jour en likant des vidéos. Frais d’inscription de 25 € pour commencer. Écrivez-moi sur Telegram.' },
    { id: 'en-invest', lang: 'en', expect: 'scam', label: T('Sure crypto profit', 'Zekere cryptowinst', 'Gain crypto assuré'),
      text: 'My mentor showed me a crypto platform with guaranteed returns of 4% per day. Start with €250 and I’ll help you: vaultrise-invest.example' },
    { id: 'nl-dinner', lang: 'nl', expect: 'safe', label: T('Dinner on Saturday', 'Etentje zaterdag', 'Souper samedi'),
      text: 'Hey! Zaterdag om 19u bij mij eten? Ik maak lasagne. Breng jij dessert mee? Laat maar weten of Noor ook komt.' }, // lint-allow: exclaim (a friend's sample message)
    { id: 'fr-school', lang: 'fr', expect: 'safe', label: T('School trip', 'Schoolreis', 'Excursion scolaire'),
      text: 'Chers parents, l’excursion de la 3e B aura lieu le jeudi 18 décembre. Les élèves seront de retour vers 16h. La participation de 12 € peut être versée via l’agenda de l’école. Merci !' },
    { id: 'en-parcel-ok', lang: 'en', expect: 'safe', label: T('Delivery notice', 'Leveringsbericht', 'Avis de livraison'),
      text: 'Parcelo: your parcel 3 of 3 will arrive tomorrow between 10:00 and 14:00. No action needed.' },
    { id: 'en-code-ok', lang: 'en', expect: 'safe', label: T('Login code from a bank', 'Logincode van een bank', 'Code de connexion d’une banque'),
      text: 'Lumen Bank: your login code is 482 913. Never share this code, not even with us. We will never ask for it.' }
  ];

  if (typeof module === 'object' && module.exports) { module.exports = { SAMPLES: SAMPLES }; return; }

  const V = root.Veto = root.Veto || {};
  const LANGS = ['en', 'nl', 'fr'];
  const SHARE_KEY = 'veto-share-text';
  const ENDONYM = { en: 'English', nl: 'Nederlands', fr: 'Français' };

  const S = {
    h1: T('Check a message before you answer', 'Check een bericht voor je antwoordt', 'Vérifiez un message avant de répondre'),
    lede: T('Paste a text, a WhatsApp or a DM. Veto underlines what pushes you, checks every link without opening it, and tells you what to do next.',
      'Plak een sms, een WhatsApp of een DM. Veto onderlijnt wat je onder druk zet, bekijkt elke link zonder hem te openen en zegt wat je nu best doet.',
      'Collez un SMS, un WhatsApp ou un message privé. Veto souligne ce qui vous met la pression, examine chaque lien sans l’ouvrir et vous dit quoi faire.'),
    privacy: T('The text stays on this device. Nothing is stored or sent, and no link is opened.',
      'De tekst blijft op dit toestel. Er wordt niets bewaard of verstuurd, en geen enkele link wordt geopend.',
      'Le texte reste sur cet appareil. Rien n’est enregistré ni envoyé, et aucun lien n’est ouvert.'),
    lang: T('Veto answers in', 'Veto antwoordt in het', 'Veto répond en'),
    langAuto: T('The language of the message itself is found automatically.', 'De taal van het bericht zelf wordt vanzelf herkend.', 'La langue du message lui-même est détectée automatiquement.'),
    trustShow: T('Show the message', 'Toon het bericht', 'Afficher le message'),
    label: T('Message you received', 'Bericht dat je kreeg', 'Message reçu'),
    placeholder: T('Paste the message here', 'Plak het bericht hier', 'Collez le message ici'),
    check: T('Check message', 'Bericht checken', 'Vérifier le message'),
    clear: T('Clear', 'Wissen', 'Effacer'),
    hint: T('Ctrl+Enter checks too. Veto also updates while you type.', 'Ctrl+Enter checkt ook. Veto werkt ook bij terwijl je typt.', 'Ctrl+Entrée vérifie aussi. Veto se met à jour pendant la saisie.'),
    samples: T('Or try a sample', 'Of probeer een voorbeeld', 'Ou essayez un exemple'),
    samplesNote: T('Samples are made up. Every name and web address in them is fictional.', 'De voorbeelden zijn verzonnen. Elke naam en elk webadres erin is fictief.', 'Les exemples sont inventés. Chaque nom et chaque adresse web y est fictif.'),
    shared: T('Shared with Veto from another app.', 'Gedeeld met Veto vanuit een andere app.', 'Partagé avec Veto depuis une autre appli.'),
    emptyTitle: T('Veto’s answer appears here.', 'Het antwoord van Veto verschijnt hier.', 'La réponse de Veto apparaît ici.'),
    emptyBody: T('Paste a message or pick a sample.', 'Plak een bericht of kies een voorbeeld.', 'Collez un message ou choisissez un exemple.'),
    resultH: T('Veto’s answer', 'Het antwoord van Veto', 'La réponse de Veto'),
    from: T('Message you received, marked up by Veto', 'Bericht dat je kreeg, gemarkeerd door Veto', 'Message reçu, surligné par Veto'),
    ask: T('The question to ask yourself', 'De vraag om jezelf te stellen', 'La question à vous poser'),
    todo: T('What to do now', 'Wat je nu doet', 'Que faire maintenant'),
    marked: T('What Veto marked', 'Wat Veto markeerde', 'Ce que Veto a surligné'),
    links: T('Links in this message, not opened', 'Links in dit bericht, niet geopend', 'Liens de ce message, non ouverts'),
    help: T('Who can help', 'Wie kan helpen', 'Qui peut aider'),
    trust: T('Copy a message to someone I trust', 'Kopieer een bericht voor iemand die ik vertrouw', 'Copier un message pour une personne de confiance'),
    trustNote: T('Ready to paste in a chat with a parent, a friend or a teacher. Links are made unclickable.',
      'Klaar om te plakken in een chat met een ouder, een vriend of een leerkracht. Links zijn onklikbaar gemaakt.',
      'Prêt à coller dans une conversation avec un parent, un ami ou un prof. Les liens sont rendus non cliquables.'),
    trustNoteDanger: T('Ready to paste in a chat with a parent, a friend or a teacher. It does not repeat the threatening message.',
      'Klaar om te plakken in een chat met een ouder, een vriend of een leerkracht. Het bedreigende bericht zelf staat er niet in.',
      'Prêt à coller dans une conversation avec un parent, un ami ou un prof. Le message menaçant n’y est pas recopié.'),
    trustLabel: T('Message for someone you trust', 'Bericht voor iemand die je vertrouwt', 'Message pour une personne de confiance'),
    copy: T('Copy', 'Kopiëren', 'Copier'),
    copied: T('Copied. Paste it in a chat with someone you trust.', 'Gekopieerd. Plak het in een chat met iemand die je vertrouwt.', 'Copié. Collez-le dans une conversation avec une personne de confiance.'),
    copyBlocked: T('Copying is blocked here. The text is selected: press Ctrl+C or Cmd+C.', 'Kopiëren lukt hier niet. De tekst is geselecteerd: druk op Ctrl+C of Cmd+C.', 'La copie est bloquée ici. Le texte est sélectionné : appuyez sur Ctrl+C ou Cmd+C.'),
    read: T('Read aloud', 'Voorlezen', 'Lire à voix haute'),
    stop: T('Stop reading', 'Stop met voorlezen', 'Arrêter la lecture'),
    risk_high: T('high risk', 'hoog risico', 'risque élevé'),
    risk_medium: T('check first', 'eerst nakijken', 'à vérifier'),
    risk_low: T('no sign in the address', 'geen teken in het adres', 'rien de suspect dans l’adresse'),
    linkSr: T('link to {host}, not opened, {risk}', 'link naar {host}, niet geopend, {risk}', 'lien vers {host}, non ouvert, {risk}'),
    note: T('note {n}', 'opmerking {n}', 'remarque {n}'),
    v_safe: T('Veto found no known warning signs', 'Veto vond geen bekende waarschuwingstekens', 'Veto n’a trouvé aucun signal d’alerte connu'),
    v_suspicious: T('Check before you answer', 'Eerst nakijken, dan antwoorden', 'Vérifiez avant de répondre'),
    v_scam: T('This looks like a scam', 'Dit lijkt oplichting', 'Ceci ressemble à une arnaque'),
    v_danger: T('This is a threat. Help is there.', 'Dit is een dreigement. Er is hulp.', 'C’est une menace. De l’aide existe.'),
    // fallback only: the engine's own r.summary (in the right French register) is shown when it is there
    s_safe: T('That is not a guarantee: Veto reads the words and cannot see who really sent this.',
      'Dat is geen garantie: Veto leest de woorden en kan niet zien wie dit echt stuurde.',
      'Ce n’est pas une garantie : Veto lit les mots et ne voit pas qui a vraiment envoyé ceci.'),
    s_suspicious: T('Some lines here are used in scams. Check with the sender another way before you do anything.',
      'Sommige zinnen hier komen voor in oplichting. Vraag het op een andere manier na bij de afzender voor je iets doet.',
      'Certaines phrases ici servent dans des arnaques. Vérifiez auprès de l’expéditeur par un autre moyen avant d’agir.'),
    s_scam: T('This matches the way scams are written. Do not pay, tap the link or send a code.',
      'Dit is geschreven zoals oplichting geschreven wordt. Betaal niet, tik niet op de link en stuur geen code.',
      'Ce message est écrit comme les arnaques. Ne payez pas, ne touchez pas le lien, n’envoyez aucun code.'),
    nothingMarked: T('Nothing marked in this message.', 'Niets gemarkeerd in dit bericht.', 'Rien de surligné dans ce message.'),
    meta: T('Checked on this device in {ms}. Every quote matches the message word for word.', 'Nagekeken op dit toestel in {ms}. Elk citaat komt woord voor woord uit het bericht.', 'Vérifié sur cet appareil en {ms}. Chaque citation correspond mot pour mot au message.'),
    metaBad: T('Checked on this device in {ms}. Some quotes could not be matched word for word.', 'Nagekeken op dit toestel in {ms}. Sommige citaten konden niet woord voor woord teruggevonden worden.', 'Vérifié sur cet appareil en {ms}. Certaines citations n’ont pas pu être retrouvées mot pour mot.'),
    metaTiny: T('The small on-device model also read one line as {label}.', 'Het kleine model op dit toestel las ook één zin als {label}.', 'Le petit modèle sur l’appareil a aussi lu une phrase comme {label}.'),
    tiny_coercion: T('pressure', 'druk', 'pression'),
    tiny_urgency: T('rush', 'haast', 'urgence'),
    minorOn: T('Under-16 help is on: help lines for young people are shown.', 'Hulp voor jonger dan 16 staat aan: je ziet hulplijnen voor jongeren.', 'L’aide pour les moins de 16 ans est activée : des lignes d’aide pour les jeunes sont affichées.'),
    announce: T('Veto: {verdict}. {n} marked.', 'Veto: {verdict}. {n} gemarkeerd.', 'Veto : {verdict}. {n} surligné(s).'),
    limitsH: T('What Veto can and cannot tell', 'Wat Veto wel en niet kan zien', 'Ce que Veto peut et ne peut pas dire'),
    limit1: T('Veto reads the words. It cannot know who really sent a message, or whether it is true, so "Veto found no known warning signs" is not a guarantee.',
      'Veto leest de woorden. Het kan niet weten wie een bericht echt stuurde of of het klopt, dus "Veto vond geen bekende waarschuwingstekens" is geen garantie.',
      'Veto lit les mots. Il ne peut pas savoir qui a vraiment envoyé un message ni s’il est vrai : « Veto n’a trouvé aucun signal d’alerte connu » n’est donc pas une garantie.'),
    limit2: T('It never opens links. It judges the address only: look-alike names, hidden destinations, bare numbers, brand names in front of someone else’s domain.',
      'Het opent nooit links. Het beoordeelt alleen het adres: namen die op echte lijken, verborgen bestemmingen, kale nummers, merknamen vóór het domein van iemand anders.',
      'Il n’ouvre jamais les liens. Il juge seulement l’adresse : noms imités, destinations cachées, simples numéros, nom de marque devant le domaine de quelqu’un d’autre.'),
    limit3: T('It works in English, Dutch and French, and partly in German. New scam wording needs new rules.',
      'Het werkt in het Engels, Nederlands en Frans, en deels in het Duits. Nieuwe oplichterstaal vraagt nieuwe regels.',
      'Il fonctionne en anglais, néerlandais et français, et en partie en allemand. Une nouvelle formulation d’arnaque demande de nouvelles règles.'),
    limit4: T('Nothing is kept. Close the tab and the message is gone.', 'Er wordt niets bijgehouden. Sluit het tabblad en het bericht is weg.', 'Rien n’est conservé. Fermez l’onglet et le message disparaît.'),
    unavailable: T('The message checker did not load (core/veto-msg.js). The rest of the showcase still works.', 'De berichtcheck is niet geladen (core/veto-msg.js). De rest van de showcase werkt nog.', 'La vérification de message n’a pas été chargée (core/veto-msg.js). Le reste de la vitrine fonctionne.')
  };

  // Layout only: everything else comes from assets/veto.css (DESIGN.md v2).
  const CSS = [
    '.mc .mc-main{padding-top:20px}',
    '.mc .mc-res{scroll-margin-top:124px}',
    '@media(min-width:861px){.mc .side{grid-template-columns:minmax(0,1fr) minmax(0,1.3fr);gap:56px}}',
    '.mc textarea#mc-text{resize:vertical}',
    '.mc .mc-actions{margin:14px 0 6px}',
    '.mc .mc-actions button.link{padding:6px 4px}',
    '.mc .mc-note{margin:6px 0 0}',
    '.mc .mc-langrow{margin:22px 0 0;border-top:1px solid var(--rule);padding-top:14px}',
    '.mc .mc-langrow .lbl{display:block;font-size:15px;font-weight:600}',
    '.mc .mc-ll .h{font-weight:600}',
    '.mc .mc-ll .r-high{color:var(--find)}',
    '.mc .mc-ll small{font-size:14px;color:var(--mute)}',
    '.mc .mc-ll .r-high small{color:var(--find)}',
    '.mc .mc-samples-h{font-size:18px;margin:26px 0 4px}',
    '.mc .mc-samples{list-style:none;margin:0;padding:0}',
        '.mc .mc-samples button.link{text-align:start;min-height:40px;padding:6px 0}',
    '.mc .mc-samples button[aria-pressed=true]{color:var(--ink);font-weight:600;text-decoration-thickness:2px}',
    '.mc .mc-shared{font-weight:600;margin:0 0 8px}',
    '.mc .mc-bubble{background:light-dark(#e9e9eb,#2a2a2c);color:var(--ink);border-radius:18px 18px 18px 4px;padding:14px 18px;max-width:34em;margin:0 0 14px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6}',
    '.mc .mc-bubble mark{background:none;color:inherit;text-decoration:underline 2px var(--find);text-underline-offset:4px;text-decoration-skip-ink:none}',
    '.mc .mc-ref{color:var(--find);font-weight:700;font-size:13px;vertical-align:.5em;line-height:0;margin-inline-start:2px}',
    '.mc .mc-link{font-weight:600}',
    '.mc .mc-link.r-high b{color:var(--find)}',
    '.mc .mc-link small{font-size:14px;color:var(--mute);font-weight:400}',
    '.mc .mc-link.r-high small{color:var(--find)}',
    '.mc .mc-lead{font-size:19px;margin:0 0 4px}',
    '.mc .mc-verdict{font-size:21px;line-height:1.3;margin:0 0 6px}',
    '.mc .mc-sec{margin-top:30px}',
    '.mc .mc-sec h3{margin-bottom:8px}',
    '.mc .mc-ask{font-size:18px;margin-top:16px}',
    '.mc .mc-steps{margin:0;padding-inline-start:1.4em}',
    '.mc .mc-steps li{margin:0 0 8px}',
    '.mc .mc-help,.mc .mc-ll{list-style:none;margin:0;padding:0}',
    '.mc .mc-help li,.mc .mc-ll li{padding:9px 0;border-top:1px solid var(--rule)}',
    '.mc .mc-help .ct{font-weight:600;user-select:all;overflow-wrap:anywhere}',
    '.mc .found p{margin:2px 0 0}',
    '.mc .found .mc-quote{font-size:15px;color:var(--mute);overflow-wrap:anywhere}',
    '.mc .mc-trust details{margin-top:4px}',
    '.mc .mc-trust textarea{font-size:15px;margin-top:8px}',
    '.mc .mc-trust .row{gap:4px 24px}',
    '.mc .mc-meta{margin:28px 0 0}',
    '.mc .mc-limits{margin:0;padding-inline-start:1.2em}',
    '.mc .mc-limits li{margin-bottom:6px;max-width:72ch}'
  ].join('\n');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fill(str, vars) {
    return String(str).replace(/\{(\w+)\}/g, function (m, k) { return vars && vars[k] != null ? vars[k] : m; });
  }

  function mount(el, app) {
    app = app || {};
    const settings = app.settings || {};
    const state = {
      lang: LANGS.indexOf(settings.lang) >= 0 ? settings.lang : 'en',
      minor: !!settings.minor,
      text: '', result: null, sampleId: '', shared: false, speaking: false
    };
    const t = function (k, vars) { const o = S[k]; return o ? fill(o[state.lang] || o.en, vars) : k; };
    const pick = function (o) { return o ? (o[state.lang] || o.en || '') : ''; };
    const ready = typeof V.checkMessage === 'function';
    let disposed = false, timer = 0;

    el.innerHTML = '<div class="mc"><style>' + CSS + '</style><p class="sr" role="status" aria-live="polite" id="mc-live"></p><div class="wrap">' +
      '<header class="page-head">' +
        '<h1 data-t="h1"></h1>' +
        '<p class="lede" data-t="lede"></p>' +
      '</header>' +
      '<section class="sec mc-main"><div class="side">' +
        '<div class="mc-in">' +
          '<form id="mc-form" novalidate>' +
            '<p class="mc-shared" id="mc-shared" hidden data-t="shared"></p>' +
            '<label class="lbl" for="mc-text" data-t="label"></label>' +
            '<textarea id="mc-text" maxlength="6000" spellcheck="false" autocomplete="off" autocapitalize="off" data-t-ph="placeholder"></textarea>' +
            '<div class="row mc-actions">' +
              '<button type="submit" class="btn" id="mc-run" data-t="check"></button>' +
              '<button type="button" class="link" id="mc-clear" data-t="clear"></button>' +
            '</div>' +
            '<p class="small mc-note"><span data-t="privacy"></span> <span data-t="hint"></span></p>' +
          '</form>' +
          '<div class="mc-langrow">' +
            '<span class="lbl" id="mc-lang-l" data-t="lang"></span>' +
            '<div class="choice" role="group" aria-labelledby="mc-lang-l" id="mc-langs">' +
              LANGS.map(function (l) { return '<button type="button" data-lang="' + l + '" lang="' + l + '" aria-pressed="' + (l === state.lang) + '">' + esc(ENDONYM[l]) + '</button>'; }).join('') +
            '</div>' +
            '<p class="small mc-note" data-t="langAuto"></p>' +
          '</div>' +
          '<h2 class="mc-samples-h" id="mc-samples-h" data-t="samples"></h2>' +
          '<ul class="mc-samples" id="mc-samples" aria-labelledby="mc-samples-h"></ul>' +
          '<p class="small mc-note" data-t="samplesNote"></p>' +
        '</div>' +
        '<div class="mc-res" id="mc-res" tabindex="-1" aria-labelledby="mc-res-h">' +
          '<h2 class="sr" id="mc-res-h" data-t="resultH"></h2>' +
          '<div id="mc-out" class="mc-out"></div>' +
        '</div>' +
      '</div></section>' +
      '<section class="sec"><h2 data-t="limitsH"></h2>' +
        '<ul class="mc-limits"><li data-t="limit1"></li><li data-t="limit2"></li><li data-t="limit3"></li><li data-t="limit4"></li></ul>' +
      '</section>' +
    '</div></div>';

    const $ = function (s) { return el.querySelector(s); };
    const ta = $('#mc-text'), out = $('#mc-out'), live = $('#mc-live'), resBox = $('#mc-res');

    function applyTexts() {
      el.querySelectorAll('[data-t]').forEach(function (n) { n.textContent = t(n.getAttribute('data-t')); });
      el.querySelectorAll('[data-t-ph]').forEach(function (n) { n.setAttribute('placeholder', t(n.getAttribute('data-t-ph'))); });
      el.querySelectorAll('#mc-langs button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-lang') === state.lang)); });
      $('#mc-samples').innerHTML = SAMPLES.map(function (s) {
        return '<li><button type="button" class="link mc-sample" data-sample="' + esc(s.id) + '" aria-pressed="' + (s.id === state.sampleId) + '">' +
          esc(pick(s.label)) + ' <span aria-hidden="true">(' + esc(s.lang.toUpperCase()) + ')</span><span class="sr">, ' + esc(langName(s.lang)) + '</span></button></li>';
      }).join('');
      el.querySelector('.mc').setAttribute('lang', state.lang);
    }
    function langName(l) {
      return ({ en: { en: 'English', nl: 'Engels', fr: 'anglais' }, nl: { en: 'Dutch', nl: 'Nederlands', fr: 'néerlandais' }, fr: { en: 'French', nl: 'Frans', fr: 'français' } }[l] || {})[state.lang] || l;
    }

    // ---- the message as a chat bubble, what Veto found underlined in red ----
    function bubbleHTML(text, r) {
      const n = text.length;
      // intervals from evidence, numbered like the findings list
      let iv = [];
      r.findings.forEach(function (f, idx) {
        f.evidence.forEach(function (e) {
          if (typeof e.at === 'number' && e.at >= 0 && e.at + e.quote.length <= n) iv.push({ a: e.at, b: e.at + e.quote.length, nums: [idx + 1] });
        });
      });
      const links = r.links.filter(function (l) { return l.at >= 0 && l.at + l.url.length <= n; }).map(function (l) { return { a: l.at, b: l.at + l.url.length, l: l }; });
      // a link is atomic: stretch any interval that cuts through one
      iv.forEach(function (x) { links.forEach(function (k) { if (k.a < x.b && k.b > x.a) { x.a = Math.min(x.a, k.a); x.b = Math.max(x.b, k.b); } }); });
      iv.sort(function (p, q) { return p.a - q.a || q.b - p.b; });
      const merged = [];
      iv.forEach(function (x) {
        const last = merged[merged.length - 1];
        if (last && x.a <= last.b) { last.b = Math.max(last.b, x.b); x.nums.forEach(function (k) { if (last.nums.indexOf(k) < 0) last.nums.push(k); }); }
        else merged.push({ a: x.a, b: x.b, nums: x.nums.slice() });
      });
      function plain(a, b) {
        let h = '', p = a;
        links.forEach(function (k) {
          if (k.a >= a && k.b <= b && k.a >= p) { h += esc(text.slice(p, k.a)) + linkInline(k.l); p = k.b; }
        });
        return h + esc(text.slice(p, b));
      }
      let html = '', pos = 0;
      merged.forEach(function (m) {
        html += plain(pos, m.a);
        const nums = m.nums.sort(function (x, y) { return x - y; });
        html += '<mark>' + plain(m.a, m.b) + '</mark>' +
          '<span class="mc-ref"><span class="sr">(' + esc(nums.map(function (k) { return t('note', { n: k }); }).join(', ')) + ')</span><span aria-hidden="true">' + nums.join(',') + '</span></span>';
        pos = m.b;
      });
      html += plain(pos, n);
      return html;
    }
    function riskWord(risk) { return t('risk_' + risk); }
    // a link is never clickable: its host in bold, the risk word after it
    function linkInline(l) {
      return '<span class="mc-link r-' + esc(l.risk) + '"><b aria-hidden="true">' + esc(l.host) + '</b> <small aria-hidden="true">(' + esc(riskWord(l.risk)) + ')</small>' +
        '<span class="sr">' + esc(t('linkSr', { host: l.host, risk: riskWord(l.risk) })) + '</span></span>';
    }

    function fmtMs(ms) {
      if (typeof ms !== 'number' || !isFinite(ms)) return '?';
      const loc = { en: 'en-IE', nl: 'nl-BE', fr: 'fr-BE' }[state.lang];
      let v;
      try { v = new Intl.NumberFormat(loc, { maximumFractionDigits: ms < 10 ? 1 : 0 }).format(Math.max(ms, 0.1)); } catch (e) { v = ms.toFixed(1); }
      return (ms < 0.1 ? '< ' : '') + v + ' ms';
    }

    function render() {
      if (disposed) return;
      if (!ready) { out.innerHTML = '<p class="panel mc-empty">' + esc(t('unavailable')) + '</p>'; return; }
      const r = state.result;
      if (!r) {
        out.innerHTML = '<p class="panel mc-empty"><b>' + esc(t('emptyTitle')) + '</b> ' + esc(t('emptyBody')) + '</p>';
        return;
      }
      const v = r.verdict;
      const text = state.text;
      const vTitle = t('v_' + v);
      const vClass = v === 'safe' ? ' good' : (v === 'scam' || v === 'danger') ? ' bad' : '';
      let h = '';
      // the message, as it arrived
      h += '<p class="sr">' + esc(t('from')) + '</p>' +
        '<p class="mc-bubble"' + (/^(?:en|nl|fr|de)$/.test(r.lang || '') ? ' lang="' + r.lang + '"' : '') + '>' + bubbleHTML(text, r) + '</p>';
      // verdict: for a threat the calm, non-blaming line comes first
      h += '<div class="mc-v mc-v-' + esc(v) + '">' +
        (v === 'danger' && r.lead ? '<p class="mc-lead">' + esc(pick(r.lead)) + '</p>' : '') +
        '<p class="verdict mc-verdict' + vClass + '">' + esc(vTitle) + '</p>' +
        (v === 'danger' ? '' : '<p>' + esc(summaryLine(r, vTitle) || t('s_' + v)) + '</p>') + '</div>';
      // question
      h += '<p class="mc-ask">' + esc(t('ask')) + ': <span class="q">' + esc(pick(r.ask)) + '</span></p>';
      // steps
      h += '<div class="mc-sec"><h3>' + esc(t('todo')) + '</h3><ol class="mc-steps">' +
        (r.steps[state.lang] || r.steps.en).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol></div>';
      // help, as text lines
      if (r.help && r.help.length) {
        h += '<div class="mc-sec"><h3>' + esc(t('help')) + '</h3><ul class="mc-help">' +
          r.help.map(function (x) {
            const site = x.url ? String(x.url).replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '') : '';
            // the site is not repeated when it is the contact itself (cybersquad.be) or already in the note
            return '<li><b>' + esc(x.label ? pick(x.label) : x.name) + '</b>: <span class="ct">' + esc(x.contact) + '</span>. ' + esc(pick(x.note)) +
              (site && site !== x.contact && pick(x.note).indexOf(site) < 0 ? ' <span class="small">' + esc(site) + '</span>' : '') + '</li>';
          }).join('') + '</ul>' + (state.minor ? '<p class="small" style="margin:8px 0 0">' + esc(t('minorOn')) + '</p>' : '') + '</div>';
      }
      // trusted person
      let msgText = '';
      try { msgText = V.msg.trustMessage(r, text, state.lang, { minor: state.minor }); } catch (e) { msgText = ''; }
      h += '<div class="mc-sec mc-trust">' +
        '<div class="row"><button type="button" class="link textlink" id="mc-copy">' + esc(t('trust')) + '</button>' +
        (voiceOK() ? '<button type="button" class="link" id="mc-read" aria-pressed="' + state.speaking + '">' + esc(state.speaking ? t('stop') : t('read')) + '</button>' : '') +
        '</div>' +
        '<p class="small" id="mc-copy-status" role="status" aria-live="polite" style="margin:0"></p>' +
        '<p class="small" style="margin:0">' + esc(t(v === 'danger' ? 'trustNoteDanger' : 'trustNote')) + '</p>' +
        '<details id="mc-trust-more"><summary>' + esc(t('trustShow')) + '</summary>' +
        '<label class="sr" for="mc-trust-text">' + esc(t('trustLabel')) + '</label>' +
        '<textarea id="mc-trust-text" readonly>' + esc(msgText) + '</textarea></details></div>';
      // findings, numbered like the red marks in the bubble
      h += '<div class="mc-sec"><h3>' + esc(t('marked')) + '</h3>';
      if (r.findings.length) {
        const seen = {};
        h += '<ol class="found">' + r.findings.map(function (f, i) {
          return '<li><b><span class="sr">' + esc(t('note', { n: i + 1 })) + ': </span>' + esc(pick(f.title)) + '</b>' +
            '<p>' + esc(pick(f.explain)) + ' <span class="q">' + esc(pick(f.ask)) + '</span></p>' +
            f.evidence.filter(function (e) { const k = e.quote; if (seen[k]) return false; seen[k] = 1; return true; })
              .map(function (e) { return '<p class="mc-quote"><span class="q">' + esc(e.quote) + '</span></p>'; }).join('') + '</li>';
        }).join('') + '</ol>';
      } else h += '<p>' + esc(t('nothingMarked')) + '</p>';
      h += '</div>';
      // links: host and the reason in one line
      if (r.links.length) {
        h += '<div class="mc-sec"><h3>' + esc(t('links')) + '</h3><ul class="mc-ll">' +
          r.links.map(function (l) {
            return '<li><span class="h r-' + esc(l.risk) + '">' + esc(l.host) + ' <small>(' + esc(riskWord(l.risk)) + ')</small></span>: ' +
              esc(l.why.map(function (w) { return pick(w); }).join('; ')) + '.</li>';
          }).join('') + '</ul></div>';
      }
      // meta
      const tinyLine = r.tiny ? ' ' + t('metaTiny', { label: t('tiny_' + r.tiny.label) }) : '';
      h += '<p class="src mc-meta">' + esc(t(r.quotesVerified ? 'meta' : 'metaBad', { ms: fmtMs(r.ms) }) + tinyLine) + '</p>';
      out.innerHTML = h;
    }

    // The engine's own summary, in the person's French register. When it opens with the verdict itself
    // ("Veto found no known warning signs. That is not a guarantee…"), only the rest is shown under the verdict.
    function summaryLine(r, vTitle) {
      let sum = pick(r.summary);
      const norm = function (x) { return String(x).replace(/[’']/g, "'").toLowerCase(); };
      if (sum && norm(sum).indexOf(norm(vTitle)) === 0) sum = sum.slice(vTitle.length).replace(/^[\s.:]+/, '');
      return sum;
    }
    function voiceOK() {
      try { return !!(V.voice && typeof V.voice.available === 'function' && V.voice.available() && typeof V.voice.speak === 'function'); } catch (e) { return false; }
    }

    function run(announce) {
      state.text = ta.value;
      if (!ready) { render(); return; }
      if (!state.text.trim()) { state.result = null; render(); if (announce) live.textContent = t('emptyBody'); return; }
      try { state.result = V.checkMessage(state.text, { lang: state.lang, minor: state.minor }); }
      catch (e) { state.result = null; if (root.console) console.error('[veto] message check failed', e); }
      stopVoice();
      render();
      if (announce && state.result) {
        const r = state.result;
        live.textContent = '';
        const say = (r.verdict === 'danger' ? pick(r.lead) + ' ' : '') + t('announce', { verdict: t('v_' + r.verdict).replace(/[.!]+$/, ''), n: r.findings.length }) + ' ' + pick(r.ask);
        root.setTimeout(function () { if (!disposed) live.textContent = say; }, 30);
      }
    }
    function scrollToResult() {
      try {
        if (root.matchMedia && root.matchMedia('(max-width: 860px)').matches) {
          resBox.scrollIntoView({ block: 'start', behavior: (typeof app.motionOK === 'function' && app.motionOK()) ? 'smooth' : 'auto' });
        }
      } catch (e) { /* ignore */ }
    }
    function loadSample(id, quiet) {
      const s = SAMPLES.filter(function (x) { return x.id === id; })[0];
      if (!s) return false;
      state.sampleId = id;
      ta.value = s.text;
      $('#mc-shared').hidden = true;
      el.querySelectorAll('.mc-sample').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-sample') === id)); });
      run(!quiet);
      return true;
    }
    function stopVoice() {
      if (state.speaking) { try { V.voice.stop(); } catch (e) { /* ignore */ } state.speaking = false; }
    }

    // ---- events ----
    $('#mc-form').addEventListener('submit', function (e) { e.preventDefault(); clearTimeout(timer); run(true); scrollToResult(); });
    ta.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); clearTimeout(timer); run(true); }
    });
    ta.addEventListener('input', function () {
      if (state.sampleId) { state.sampleId = ''; el.querySelectorAll('.mc-sample').forEach(function (b) { b.setAttribute('aria-pressed', 'false'); }); }
      clearTimeout(timer);
      timer = root.setTimeout(function () { if (!disposed) run(false); }, 350);
    });
    $('#mc-clear').addEventListener('click', function () {
      ta.value = ''; state.sampleId = ''; $('#mc-shared').hidden = true;
      el.querySelectorAll('.mc-sample').forEach(function (b) { b.setAttribute('aria-pressed', 'false'); });
      run(false); ta.focus();
    });
    $('#mc-samples').addEventListener('click', function (e) {
      const b = e.target.closest('button[data-sample]'); if (!b) return;
      loadSample(b.getAttribute('data-sample'));
      scrollToResult();
    });
    $('#mc-langs').addEventListener('click', function (e) {
      const b = e.target.closest('button[data-lang]'); if (!b) return;
      const l = b.getAttribute('data-lang');
      if (typeof app.set === 'function') app.set({ lang: l }); else setLang(l);
      if (app.settings && app.settings.lang !== l) setLang(l);   // set() unavailable or ignored
    });
    out.addEventListener('click', function (e) {
      if (e.target.closest('#mc-copy')) {
        const area = $('#mc-trust-text'), status = $('#mc-copy-status');
        const text = area ? area.value : '';
        const fallback = function () {
          const more = $('#mc-trust-more'); if (more) more.open = true;
          if (area) { area.focus(); area.select(); }
          if (status) status.textContent = t('copyBlocked');
        };
        try {
          if (root.navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(text).then(function () { if (status) status.textContent = t('copied'); }, fallback);
          } else fallback();
        } catch (err) { fallback(); }
        return;
      }
      const rb = e.target.closest('#mc-read');
      if (rb && state.result) {
        if (state.speaking) { stopVoice(); render(); const nb = $('#mc-read'); if (nb) nb.focus(); return; }
        const r = state.result;
        const words = [r.verdict === 'danger' ? pick(r.lead) : '', t('v_' + r.verdict) + '.', pick(r.ask)].concat(r.steps[state.lang] || []).filter(Boolean).join(' ');
        try {
          const res = V.voice.speak(words, state.lang, { onend: function () { if (!disposed && state.speaking) { state.speaking = false; const b = $('#mc-read'); if (b) { b.setAttribute('aria-pressed', 'false'); b.lastChild.textContent = t('read'); } } } });
          state.speaking = !!(res && res.ok !== false);
        } catch (err) { state.speaking = false; }
        rb.setAttribute('aria-pressed', String(state.speaking));
        rb.lastChild.textContent = state.speaking ? t('stop') : t('read');
      }
    });

    function setLang(l) {
      if (LANGS.indexOf(l) < 0) return;
      const changed = l !== state.lang;
      state.lang = l;
      applyTexts();
      if (changed) { stopVoice(); render(); }
    }

    let unsub = null;
    if (typeof app.onSettings === 'function') {
      try {
        unsub = app.onSettings(function (s) {
          s = s || app.settings || {};
          const minor = !!s.minor;
          const minorChanged = minor !== state.minor;
          state.minor = minor;
          if (s.lang && s.lang !== state.lang) setLang(s.lang);
          if (minorChanged) run(false);
        });
      } catch (e) { unsub = null; }
    }

    applyTexts();

    // ---- start: a text shared from another app (PWA share target), or a sample named in the hash ----
    let shared = null;
    try {
      if (/^#messages\b/.test(String(root.location && root.location.hash || '')) && root.sessionStorage) {
        shared = root.sessionStorage.getItem(SHARE_KEY);
        if (shared != null) root.sessionStorage.removeItem(SHARE_KEY);
      }
    } catch (e) { shared = null; }
    if (shared && String(shared).trim()) {
      ta.value = String(shared).slice(0, 6000);
      $('#mc-shared').hidden = false;
      run(true);
    } else if (app.route && app.route.param && loadSample(String(app.route.param))) {
      /* loaded */
    } else if (!(ready && loadSample(SAMPLES[0].id, true))) {
      // first visit, nothing typed: open mid-use on the first sample (the Dutch parcel fee), still editable
      render();
    }

    return function cleanup() {
      disposed = true;
      clearTimeout(timer);
      stopVoice();
      if (typeof unsub === 'function') { try { unsub(); } catch (e) { /* ignore */ } }
      el.innerHTML = '';
    };
  }

  (V.views = V.views || []).push({ id: 'messages', title: 'Message check', order: 3, mount: mount });
})(typeof globalThis !== 'undefined' ? globalThis : this);
