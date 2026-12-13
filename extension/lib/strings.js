/* Veto extension: every word a Veto user sees in the popup, the settings page and the on-page
   commit-moment note, in EN, NL and FR. Classic script; attaches to Veto.ext. No DOM access. */
(function (root) {
  'use strict';
  var V = root.Veto = root.Veto || {};
  var X = V.ext = V.ext || {};

  var LANGS = ['en', 'nl', 'fr'];

  var S = {
    tagline: {
      en: 'Reads the small print before you click.',
      nl: 'Leest de kleine lettertjes voor je klikt.',
      fr: 'Lit les petits caractères avant que vous cliquiez.'
    },

    // ---- popup: status
    'level.clear': { en: 'No tricks found', nl: 'Geen trucs gevonden', fr: 'Aucun piège trouvé' },
    'level.caution': { en: 'Caution', nl: 'Opgelet', fr: 'Attention' },
    'level.high': { en: 'High pressure', nl: 'Hoge druk', fr: 'Forte pression' },
    pressure: { en: 'Pressure', nl: 'Druk', fr: 'Pression' },
    'tricks.one': { en: '1 trick found', nl: '1 truc gevonden', fr: '1 piège trouvé' },
    'tricks.other': { en: '{n} tricks found', nl: '{n} trucs gevonden', fr: '{n} pièges trouvés' },
    'gaps.one': { en: '1 promise the fine print breaks', nl: '1 belofte die de kleine letters breken', fr: '1 promesse que les petits caractères contredisent' },
    'gaps.other': { en: '{n} promises the fine print breaks', nl: '{n} beloftes die de kleine letters breken', fr: '{n} promesses que les petits caractères contredisent' },
    checkedIn: {
      en: 'Checked in {ms} ms, on this device.',
      nl: 'Gecontroleerd in {ms} ms, op dit toestel.',
      fr: 'Vérifié en {ms} ms, sur cet appareil.'
    },
    nothingFound: {
      en: 'Nothing pushy found on this page.',
      nl: 'Niets opdringerigs gevonden op deze pagina.',
      fr: 'Rien de pressant trouvé sur cette page.'
    },
    nothingFoundSub: {
      en: 'Veto stays quiet when a page plays fair.',
      nl: 'Veto blijft stil als een pagina eerlijk speelt.',
      fr: 'Veto reste discret quand une page joue franc jeu.'
    },
    'decision.allow': { en: 'Nothing to do', nl: 'Niets te doen', fr: 'Rien à faire' },
    'decision.flag': { en: 'Marked on the page', nl: 'Aangeduid op de pagina', fr: 'Signalé sur la page' },
    'decision.pause': { en: 'Pause before you pay', nl: 'Pauzeer voor je betaalt', fr: 'Faites une pause avant de payer' },
    pauseFor: { en: '{s} second pause', nl: 'Pauze van {s} seconden', fr: 'Pause de {s} secondes' },
    pauseOffNote: {
      en: 'The pause is switched off, so Veto only marks the page.',
      nl: 'De pauze staat uit, dus Veto duidt alleen de pagina aan.',
      fr: 'La pause est désactivée, Veto se contente donc de signaler.'
    },

    // ---- stakes
    'stake.money': { en: 'Money', nl: 'Geld', fr: 'Argent' },
    'stake.data': { en: 'Data', nl: 'Gegevens', fr: 'Données' },
    'stake.safety': { en: 'Safety', nl: 'Veiligheid', fr: 'Sécurité' },
    'stake.attention': { en: 'Attention', nl: 'Aandacht', fr: 'Attention' },
    atStake: { en: 'At stake', nl: 'Op het spel', fr: 'En jeu' },

    // ---- findings
    tricksHead: { en: 'What Veto marked', nl: 'Wat Veto aanduidde', fr: 'Ce que Veto a signalé' },
    askYourself: { en: 'Ask yourself', nl: 'Vraag jezelf af', fr: 'Demandez-vous' },
    whatToDo: { en: 'What to do', nl: 'Wat je kunt doen', fr: 'Que faire' },
    gapsHead: { en: 'Says one thing, means another', nl: 'Zegt het ene, bedoelt het andere', fr: 'Dit une chose, en signifie une autre' },
    claimLabel: { en: 'The page says', nl: 'De pagina zegt', fr: 'La page dit' },
    factLabel: { en: 'The fine print says', nl: 'De kleine letters zeggen', fr: 'Les petits caractères disent' },
    trueCost: { en: 'True cost', nl: 'Echte kostprijs', fr: 'Coût réel' },
    trueCostLine: {
      en: 'You pay {spend}. {left} {unit} are left over that you cannot use ({value}).',
      nl: 'Je betaalt {spend}. Er blijven {left} {unit} over die je niet kunt gebruiken ({value}).',
      fr: 'Vous payez {spend}. Il reste {left} {unit} inutilisables ({value}).'
    },
    trueCostSpend: { en: 'You pay {spend} in total.', nl: 'Je betaalt in totaal {spend}.', fr: 'Vous payez {spend} au total.' },

    // ---- fine-print X-ray
    xray: { en: 'Fine-print X-ray', nl: 'Kleine letters doorgelicht', fr: 'Petits caractères à la loupe' },
    'x.price': { en: 'Price', nl: 'Prijs', fr: 'Prix' },
    'x.recurring': { en: 'Renews', nl: 'Verlenging', fr: 'Renouvellement' },
    'x.minTerm': { en: 'Minimum term', nl: 'Minimale looptijd', fr: 'Durée minimale' },
    'x.trialEnds': { en: 'Trial or offer ends', nl: 'Proef of actie stopt', fr: "Fin de l'essai ou de l'offre" },
    'x.exitFee': { en: 'Fee to cancel', nl: 'Opzegkosten', fr: 'Frais de résiliation' },
    'x.cancelPath': { en: 'How to cancel', nl: 'Hoe opzeggen', fr: 'Comment résilier' },
    'x.humanContact': { en: 'A human to talk to', nl: 'Een mens om mee te praten', fr: 'Un humain à qui parler' },
    notFound: { en: 'Not stated on this page', nl: 'Niet vermeld op deze pagina', fr: 'Non indiqué sur cette page' },
    yes: { en: 'yes', nl: 'ja', fr: 'oui' },
    no: { en: 'no', nl: 'nee', fr: 'non' },

    // ---- help
    helpHead: { en: 'Where to get help', nl: 'Waar je hulp vindt', fr: 'Où trouver de l’aide' },

    // ---- popup: check a message (pasted, or selected on the page)
    msgHead: { en: 'Check a message', nl: 'Bericht nakijken', fr: 'Vérifier un message' },
    msgLabel: {
      en: 'Paste a text, chat or e-mail. Text you select on the page is filled in for you.',
      nl: 'Plak een sms, chat of e-mail. Tekst die je op de pagina selecteert, staat er al in.',
      fr: 'Collez un SMS, un chat ou un e-mail. Le texte sélectionné sur la page est déjà repris.'
    },
    msgCheck: { en: 'Check with Veto', nl: 'Nakijken met Veto', fr: 'Vérifier avec Veto' },
    msgEmpty: { en: 'Paste or select a message first.', nl: 'Plak of selecteer eerst een bericht.', fr: 'Collez ou sélectionnez d’abord un message.' },
    msgPrivacy: {
      en: 'The text stays in this window. Links are read, never opened. Nothing is sent.',
      nl: 'De tekst blijft in dit venster. Links worden gelezen, nooit geopend. Er wordt niets verstuurd.',
      fr: 'Le texte reste dans cette fenêtre. Les liens sont lus, jamais ouverts. Rien n’est envoyé.'
    },
    'msg.safe': { en: 'No scam signs found', nl: 'Geen tekenen van oplichting', fr: 'Aucun signe d’arnaque' },
    'msg.suspicious': { en: 'Suspicious', nl: 'Verdacht', fr: 'Suspect' },
    'msg.scam': { en: 'Looks like a scam', nl: 'Lijkt op oplichting', fr: 'Ressemble à une arnaque' },
    'msg.danger': { en: 'Danger: get help now', nl: 'Gevaar: zoek nu hulp', fr: 'Danger\u00a0: demandez de l’aide maintenant' },
    msgSteps: { en: 'What to do now', nl: 'Wat je nu doet', fr: 'Que faire maintenant' },
    msgLinks: { en: 'Links in the message', nl: 'Links in het bericht', fr: 'Liens dans le message' },
    'risk.low': { en: 'low risk', nl: 'laag risico', fr: 'risque faible' },
    'risk.medium': { en: 'medium risk', nl: 'gemiddeld risico', fr: 'risque moyen' },
    'risk.high': { en: 'high risk', nl: 'hoog risico', fr: 'risque élevé' },

    // ---- actions
    showOnPage: { en: 'Show on page', nl: 'Toon op de pagina', fr: 'Afficher sur la page' },
    recheck: { en: 'Check again', nl: 'Opnieuw controleren', fr: 'Vérifier à nouveau' },
    allSettings: { en: 'All settings and privacy', nl: 'Alle instellingen en privacy', fr: 'Tous les réglages et la confidentialité' },
    close: { en: 'Close', nl: 'Sluiten', fr: 'Fermer' },

    // ---- popup: states
    unreachableHead: { en: 'Veto can’t read this page', nl: 'Veto kan deze pagina niet lezen', fr: 'Veto ne peut pas lire cette page' },
    unreachableBrowser: {
      en: 'Browser pages, the settings and add-on stores are closed to every extension. That is a good rule.',
      nl: 'Browserpagina’s, instellingen en add-onwinkels zijn voor elke extensie afgesloten. Dat is een goede regel.',
      fr: 'Les pages du navigateur, les réglages et les boutiques d’extensions sont fermés à toute extension. C’est une bonne règle.'
    },
    unreachableReload: {
      en: 'Is this a normal website? Reload the tab once. Veto starts on pages opened after it was installed.',
      nl: 'Is dit een gewone website? Herlaad het tabblad één keer. Veto start op pagina’s die na de installatie geopend zijn.',
      fr: 'Est-ce un site normal ? Rechargez l’onglet une fois. Veto démarre sur les pages ouvertes après son installation.'
    },
    noCore: {
      en: 'The Veto engine did not load on this page. Rebuild the extension (node build.mjs) and reload it.',
      nl: 'De Veto-motor laadde niet op deze pagina. Bouw de extensie opnieuw (node build.mjs) en herlaad ze.',
      fr: 'Le moteur Veto ne s’est pas chargé sur cette page. Reconstruisez l’extension (node build.mjs) et rechargez-la.'
    },
    errorHead: { en: 'Veto hit an error on this page', nl: 'Veto liep vast op deze pagina', fr: 'Veto a rencontré une erreur sur cette page' },
    pendingHead: { en: 'Veto is still reading this page', nl: 'Veto leest deze pagina nog', fr: 'Veto lit encore cette page' },
    siteOffHead: { en: 'Veto is off on this site', nl: 'Veto staat uit op deze site', fr: 'Veto est désactivé sur ce site' },
    siteOffSub: {
      en: 'Nothing on {host} is read while Veto is off here.',
      nl: 'Niets op {host} wordt gelezen zolang Veto hier uit staat.',
      fr: 'Rien sur {host} n’est lu tant que Veto y est désactivé.'
    },
    allOffHead: { en: 'Veto is switched off everywhere', nl: 'Veto staat overal uit', fr: 'Veto est désactivé partout' },
    allOffSub: {
      en: 'Turn it back on in the settings.',
      nl: 'Zet het weer aan in de instellingen.',
      fr: 'Réactivez-le dans les réglages.'
    },
    slowNote: {
      en: 'This page is very large, so Veto checks it once and on request, not on every change.',
      nl: 'Deze pagina is erg groot, dus Veto controleert ze één keer en op vraag, niet bij elke wijziging.',
      fr: 'Cette page est très volumineuse : Veto la vérifie une fois et sur demande, pas à chaque changement.'
    },

    // ---- settings (popup + options)
    settingsHead: { en: 'Settings', nl: 'Instellingen', fr: 'Réglages' },
    siteOn: { en: 'Veto on this site', nl: 'Veto op deze site', fr: 'Veto sur ce site' },
    everywhere: { en: 'Veto on all sites', nl: 'Veto op alle sites', fr: 'Veto sur tous les sites' },
    everywhereHint: {
      en: 'Off means Veto reads nothing anywhere until you switch it back on.',
      nl: 'Uit betekent dat Veto nergens iets leest tot je het weer aanzet.',
      fr: 'Désactivé, Veto ne lit plus rien nulle part jusqu’à ce que vous le réactiviez.'
    },
    language: { en: 'Language', nl: 'Taal', fr: 'Langue' },
    minor: { en: 'I am under 16', nl: 'Ik ben jonger dan 16', fr: 'J’ai moins de 16 ans' },
    minorHint: {
      en: 'Stricter pauses, and help lines for young people when something looks unsafe.',
      nl: 'Strengere pauzes, en hulplijnen voor jongeren als iets onveilig lijkt.',
      fr: 'Des pauses plus strictes, et des lignes d’aide pour les jeunes quand quelque chose semble dangereux.'
    },
    pauseScreen: { en: 'Pause before risky payments', nl: 'Pauze voor riskante betalingen', fr: 'Pause avant un paiement risqué' },
    pauseHint: {
      en: 'A 30 or 60 second pause when several pressure tricks meet at a payment, or when something looks unsafe. You can always continue.',
      nl: 'Een pauze van 30 of 60 seconden als meerdere druktrucs samenkomen bij een betaling, of als iets onveilig lijkt. Je kunt altijd verder.',
      fr: 'Une pause de 30 ou 60 secondes quand plusieurs pièges de pression se cumulent au paiement, ou quand quelque chose semble dangereux. Vous pouvez toujours continuer.'
    },
    modeHead: { en: 'How Veto shows what it finds', nl: 'Hoe Veto toont wat het vindt', fr: 'Comment Veto montre ce qu’il trouve' },
    'mode.auto': {
      en: 'Notes and the card when Veto finds something',
      nl: 'Notities en de kaart als Veto iets vindt',
      fr: 'Notes et fiche quand Veto trouve quelque chose'
    },
    'mode.markup': { en: 'Notes on the page only', nl: 'Alleen notities op de pagina', fr: 'Notes sur la page uniquement' },
    'mode.card': { en: 'The card only', nl: 'Alleen de kaart', fr: 'La fiche uniquement' },
    'mode.both': { en: 'Notes and the card, always', nl: 'Notities en de kaart, altijd', fr: 'Notes et fiche, toujours' },
    dockHead: { en: 'Where the Veto card sits', nl: 'Waar de Veto-kaart staat', fr: 'Où se place la fiche Veto' },
    'dock.auto': { en: 'Bottom, on the side with fewer marks', nl: 'Onderaan, aan de kant met minder markeringen', fr: 'En bas, du côté qui a le moins de marques' },
    'dock.br': { en: 'Bottom right', nl: 'Rechtsonder', fr: 'En bas à droite' },
    'dock.bl': { en: 'Bottom left', nl: 'Linksonder', fr: 'En bas à gauche' },
    'dock.tr': { en: 'Top right', nl: 'Rechtsboven', fr: 'En haut à droite' },
    'dock.tl': { en: 'Top left', nl: 'Linksboven', fr: 'En haut à gauche' },
    motion: { en: 'Animations', nl: 'Animaties', fr: 'Animations' },
    motionHint: {
      en: 'The scan line that shows Veto reading the page, and marks that appear one by one. Off: everything shows at once.',
      nl: 'De scanlijn die toont hoe Veto de pagina leest, en markeringen die een voor een verschijnen. Uit: alles verschijnt meteen.',
      fr: 'La ligne qui montre Veto en train de lire la page, et les marques qui apparaissent une à une. Désactivé : tout s’affiche d’un coup.'
    },
    quiet: { en: 'Stay quiet where nothing costs money', nl: 'Stil blijven waar niets geld kost', fr: 'Rester discret là où rien ne coûte' },
    quietHint: {
      en: 'Hurry, extras and fees only count on pages with a price, a payment field, or a buy, sign-up or cancel step. So a calendar or school site saying “deadline” stays quiet. Cookie choices, scam signs and attention traps still show everywhere.',
      nl: 'Haast, extra’s en kosten tellen alleen op pagina’s met een prijs, een betaalveld, of een stap om te kopen, in te schrijven of op te zeggen. Een agenda of schoolsite die “deadline” zegt, blijft dus stil. Cookiekeuzes, oplichting en aandachtsvallen tonen we overal.',
      fr: 'L’urgence, les options et les frais ne comptent que sur les pages avec un prix, un champ de paiement, ou une étape d’achat, d’inscription ou de résiliation. Un agenda ou un site scolaire qui dit « date limite » reste donc discret. Les choix de cookies, les arnaques et les pièges à attention s’affichent partout.'
    },
    quietHere: { en: 'Nothing on this page costs money, so Veto left out {n} hurry or price signs.', nl: 'Niets op deze pagina kost geld, dus Veto liet {n} tekens van haast of prijs weg.', fr: 'Rien ne coûte sur cette page, alors Veto a laissé de côté {n} signe(s) d’urgence ou de prix.' },
    quietShow: { en: 'Show them anyway', nl: 'Toch tonen', fr: 'Les afficher quand même' },
    country: { en: 'Help lines for', nl: 'Hulplijnen voor', fr: 'Lignes d’aide pour' },
    countryAuto: { en: 'Automatic (from this device)', nl: 'Automatisch (van dit toestel)', fr: 'Automatique (depuis cet appareil)' },
    countryHint: {
      en: 'When something looks like a scam, Veto shows who to report it to in your country. Automatic reads this device’s language and time zone; nothing is sent anywhere.',
      nl: 'Lijkt iets op oplichting, dan toont Veto waar je het meldt in jouw land. Automatisch leest de taal en tijdzone van dit toestel; er wordt niets verstuurd.',
      fr: 'Si quelque chose ressemble à une arnaque, Veto indique où le signaler dans votre pays. Automatique lit la langue et le fuseau horaire de cet appareil ; rien n’est envoyé.'
    },
    saved: { en: 'Saved', nl: 'Opgeslagen', fr: 'Enregistré' },
    notTrick: { en: 'Not a trick here', nl: 'Hier geen truc', fr: 'Pas un piège ici' },
    notTrickDone: { en: 'Hidden on this site', nl: 'Verborgen op deze site', fr: 'Masqué sur ce site' },
    notTrickUndo: { en: 'Show again', nl: 'Weer tonen', fr: 'Afficher à nouveau' },
    copyDetails: { en: 'Copy details for the Veto team', nl: 'Details kopiëren voor het Veto-team', fr: 'Copier les détails pour l’équipe Veto' },
    copied: { en: 'Copied', nl: 'Gekopieerd', fr: 'Copié' },
    copyFailed: { en: 'Could not copy', nl: 'Kopiëren lukte niet', fr: 'Copie impossible' },
    hiddenHere: { en: '{n} marked as not a trick on this site.', nl: '{n} gemarkeerd als geen truc op deze site.', fr: '{n} marqué(s) comme pas un piège sur ce site.' },
    showHidden: { en: 'Show them again', nl: 'Weer tonen', fr: 'Les afficher à nouveau' },
    notTricksHead: { en: 'Marked as not a trick', nl: 'Gemarkeerd als geen truc', fr: 'Marqués comme pas un piège' },
    notTricksNone: { en: 'None. Use “Not a trick here” in the toolbar panel when Veto gets something wrong.', nl: 'Geen. Gebruik “Hier geen truc” in het werkbalkpaneel als Veto zich vergist.', fr: 'Aucun. Utilisez « Pas un piège ici » dans le panneau de la barre d’outils quand Veto se trompe.' },

    // ---- options page
    optTitle: { en: 'Veto settings', nl: 'Veto-instellingen', fr: 'Réglages de Veto' },
    pausedSitesHead: { en: 'Sites where Veto is off', nl: 'Sites waar Veto uit staat', fr: 'Sites où Veto est désactivé' },
    pausedSitesNone: { en: 'None. Veto runs on every site.', nl: 'Geen. Veto werkt op elke site.', fr: 'Aucun. Veto fonctionne sur tous les sites.' },
    turnBackOn: { en: 'Turn back on', nl: 'Weer aanzetten', fr: 'Réactiver' },
    storedHead: { en: 'What Veto stores right now', nl: 'Wat Veto nu bewaart', fr: 'Ce que Veto conserve en ce moment' },
    storedSub: {
      en: 'This is the complete contents of Veto’s storage on this device, read live.',
      nl: 'Dit is de volledige inhoud van Veto’s opslag op dit toestel, live uitgelezen.',
      fr: 'Voici le contenu complet du stockage de Veto sur cet appareil, lu en direct.'
    },
    storedEmpty: {
      en: 'Empty. Veto is using its defaults.',
      nl: 'Leeg. Veto gebruikt de standaardinstellingen.',
      fr: 'Vide. Veto utilise ses réglages par défaut.'
    },
    erase: { en: 'Erase my settings', nl: 'Mijn instellingen wissen', fr: 'Effacer mes réglages' },
    eraseConfirm: { en: 'Press again to erase', nl: 'Druk nogmaals om te wissen', fr: 'Appuyez à nouveau pour effacer' },
    erased: { en: 'Erased. Defaults restored.', nl: 'Gewist. Standaardinstellingen hersteld.', fr: 'Effacé. Réglages par défaut rétablis.' },
    engineHead: { en: 'Check the engine', nl: 'Test de motor', fr: 'Tester le moteur' },
    engineSub: {
      en: 'Runs Veto on a small fictional checkout built into this page, here and offline, and shows exactly what it found.',
      nl: 'Laat Veto los op een kleine fictieve kassa die in deze pagina zit, hier en offline, en toont precies wat het vond.',
      fr: 'Lance Veto sur un petit paiement fictif intégré à cette page, ici et hors ligne, et montre exactement ce qu’il a trouvé.'
    },
    engineRun: { en: 'Run the check', nl: 'Voer de test uit', fr: 'Lancer le test' },
    engineResult: {
      en: '{n} findings in {ms} ms. Quotes checked against the page: {ok}.',
      nl: '{n} vaststellingen in {ms} ms. Citaten nagekeken tegen de pagina: {ok}.',
      fr: '{n} constats en {ms} ms. Citations vérifiées sur la page : {ok}.'
    },
    engineMissing: {
      en: 'The engine files are not in this build yet. Run node build.mjs in the extension folder, then reload the extension.',
      nl: 'De motorbestanden zitten nog niet in deze build. Voer node build.mjs uit in de extensiemap en herlaad de extensie.',
      fr: 'Les fichiers du moteur ne sont pas encore dans cette version. Lancez node build.mjs dans le dossier de l’extension, puis rechargez-la.'
    },
    engineInfo: { en: 'Engine', nl: 'Motor', fr: 'Moteur' },
    modelInfo: {
      en: 'Small language model: {params} parameters, {kb} KB, runs in the tab.',
      nl: 'Klein taalmodel: {params} parameters, {kb} KB, draait in het tabblad.',
      fr: 'Petit modèle de langue : {params} paramètres, {kb} Ko, exécuté dans l’onglet.'
    },
    modelAbsent: {
      en: 'Small language model not included: rules only.',
      nl: 'Klein taalmodel niet inbegrepen: alleen regels.',
      fr: 'Petit modèle de langue absent : règles uniquement.'
    },
    sampleNote: {
      en: 'Fictional sample: rail.tidewell.example',
      nl: 'Fictief voorbeeld: rail.tidewell.example',
      fr: 'Exemple fictif : rail.tidewell.example'
    },
    shortcutNote: {
      en: 'Keyboard: Alt+Shift+V opens Veto for the current tab.',
      nl: 'Toetsenbord: Alt+Shift+V opent Veto voor het huidige tabblad.',
      fr: 'Clavier : Alt+Maj+V ouvre Veto pour l’onglet actuel.'
    },

    // ---- privacy
    privacyHead: { en: 'Privacy', nl: 'Privacy', fr: 'Confidentialité' },
    privacyLine: {
      en: 'Runs only in this tab. Sends nothing. Stores only your settings.',
      nl: 'Werkt alleen in dit tabblad. Verstuurt niets. Bewaart enkel je instellingen.',
      fr: 'Fonctionne uniquement dans cet onglet. N’envoie rien. Ne garde que vos réglages.'
    },
    'privacy.p1': {
      en: 'Veto reads the page you have open, inside that tab, when it loads and when it changes. What it reads stays in the tab’s memory and is gone when you leave the page.',
      nl: 'Veto leest de pagina die je open hebt, in dat tabblad, wanneer ze laadt en wanneer ze verandert. Wat Veto leest blijft in het geheugen van het tabblad en is weg zodra je de pagina verlaat.',
      fr: 'Veto lit la page que vous avez ouverte, dans cet onglet, quand elle se charge et quand elle change. Ce qu’il lit reste dans la mémoire de l’onglet et disparaît dès que vous quittez la page.'
    },
    'privacy.p2': {
      en: 'Veto sends nothing. There is no server, no account, no analytics and no background process. This settings page and the toolbar panel run under a security policy that blocks every network request.',
      nl: 'Veto verstuurt niets. Er is geen server, geen account, geen analytics en geen achtergrondproces. Deze instellingenpagina en het werkbalkpaneel draaien onder een beveiligingsregel die elk netwerkverzoek blokkeert.',
      fr: 'Veto n’envoie rien. Pas de serveur, pas de compte, pas de statistiques, pas de processus en arrière-plan. Cette page de réglages et le panneau de la barre d’outils fonctionnent sous une règle de sécurité qui bloque toute requête réseau.'
    },
    'privacy.p3': {
      en: 'Veto stores only your settings, in the browser’s own extension storage on this device: language, under-16 mode, the pause, how notes are shown, where the card sits, animations, the findings you marked as not a trick, and the sites where you switched Veto off. Nothing about the pages you visit is kept.',
      nl: 'Veto bewaart alleen je instellingen, in de eigen extensieopslag van je browser op dit toestel: taal, de modus voor jongeren onder 16, de pauze, hoe notities verschijnen, waar de kaart staat, animaties, de vondsten die je als geen truc markeerde en de sites waar je Veto uitzette. Over de pagina’s die je bezoekt wordt niets bijgehouden.',
      fr: 'Veto ne conserve que vos réglages, dans le stockage d’extension du navigateur sur cet appareil : langue, mode moins de 16 ans, pause, affichage des notes, place de la fiche, animations, constats marqués comme pas un piège et sites où vous avez désactivé Veto. Rien sur les pages que vous visitez n’est gardé.'
    },
    'privacy.p4': {
      en: 'Permissions: storage, for those settings; activeTab, so the toolbar button can ask the open tab what Veto found. To work on every site Veto must be able to read every site; that reading never leaves the tab.',
      nl: 'Machtigingen: storage, voor die instellingen; activeTab, zodat de werkbalkknop het open tabblad kan vragen wat Veto vond. Om op elke site te werken moet Veto elke site kunnen lezen; dat lezen verlaat het tabblad nooit.',
      fr: 'Autorisations : storage, pour ces réglages ; activeTab, pour que le bouton de la barre d’outils puisse demander à l’onglet ouvert ce que Veto a trouvé. Pour fonctionner partout, Veto doit pouvoir lire chaque site ; cette lecture ne quitte jamais l’onglet.'
    },

    // ---- on-page commit-moment note (content script)
    'commit.pay': { en: 'Payment moment', nl: 'Betaalmoment', fr: 'Moment de paiement' },
    'commit.cancel': { en: 'Cancel page', nl: 'Opzegpagina', fr: 'Page de résiliation' },
    'commit.signup': { en: 'Sign-up moment', nl: 'Inschrijfmoment', fr: 'Moment d’inscription' },
    commitQuiet: {
      en: 'Nothing pushy found.',
      nl: 'Niets opdringerigs gevonden.',
      fr: 'Rien de pressant trouvé.'
    },
    'commitCheck.one': { en: '1 thing to check', nl: '1 ding om na te kijken', fr: '1 point à vérifier' },
    'commitCheck.other': { en: '{n} things to check', nl: '{n} dingen om na te kijken', fr: '{n} points à vérifier' },
    beforePay: { en: 'Before you pay, check:', nl: 'Kijk na voor je betaalt:', fr: 'Avant de payer, vérifiez :' },
    beforeSignup: { en: 'Before you sign up, check:', nl: 'Kijk na voor je je inschrijft:', fr: 'Avant de vous inscrire, vérifiez :' },
    beforeCancel: { en: 'Before you leave this page:', nl: 'Voor je deze pagina verlaat:', fr: 'Avant de quitter cette page :' },
    cancelTip: {
      en: 'Keep the confirmation: a screenshot or the email. It is your proof that you cancelled, and when.',
      nl: 'Bewaar de bevestiging: een schermafbeelding of de e-mail. Dat is je bewijs dat je opzegde, en wanneer.',
      fr: 'Gardez la confirmation : une capture d’écran ou l’e-mail. C’est votre preuve de résiliation, et de sa date.'
    },
    showButton: { en: 'Show the button', nl: 'Toon de knop', fr: 'Montrer le bouton' },
    expand: { en: 'Show details', nl: 'Toon details', fr: 'Voir le détail' },
    collapse: { en: 'Hide details', nl: 'Verberg details', fr: 'Masquer le détail' },
    fictional: { en: 'Fictional', nl: 'Fictief', fr: 'Fictif' },

    // ---- values the core puts in the fine-print X-ray
    'val.month': { en: 'month', nl: 'maand', fr: 'mois' },
    'val.year': { en: 'year', nl: 'jaar', fr: 'an' },
    'val.firstYear': { en: 'first year', nl: 'eerste jaar', fr: 'première année' },
    'val.today': { en: 'today', nl: 'vandaag', fr: 'aujourd’hui' },
    'val.4 weeks': { en: '4 weeks', nl: '4 weken', fr: '4 semaines' },
    'val.week': { en: 'week', nl: 'week', fr: 'semaine' },
    'val.quarter': { en: 'quarter', nl: 'kwartaal', fr: 'trimestre' },
    'val.day': { en: 'day', nl: 'dag', fr: 'jour' },
    'val.auto-renew': { en: 'renews automatically', nl: 'verlengt automatisch', fr: 'renouvellement automatique' },
    'val.phone': { en: 'by phone', nl: 'telefonisch', fr: 'par téléphone' },
    'val.email': { en: 'by email', nl: 'per e-mail', fr: 'par e-mail' },
    'val.online': { en: 'online', nl: 'online', fr: 'en ligne' },
    'val.form': { en: 'contact form', nl: 'contactformulier', fr: 'formulaire de contact' },
    'val.post': { en: 'by letter', nl: 'per brief', fr: 'par courrier' },
    'val.in person': { en: 'in person', nl: 'ter plaatse', fr: 'en personne' },
    'val.login required': { en: 'only after logging in', nl: 'pas na inloggen', fr: 'seulement après connexion' },
    'months.one': { en: '1 month', nl: '1 maand', fr: '1 mois' },
    'months.other': { en: '{n} months', nl: '{n} maanden', fr: '{n} mois' }
  };

  // French typography: a no-break space before : ; ? ! so the mark never starts a new line.
  Object.keys(S).forEach(function (k) {
    if (S[k].fr) S[k].fr = S[k].fr.replace(/ ([:;?!])/g, '\u00a0$1');
  });

  var LOCALE = { en: 'en-IE', nl: 'nl-BE', fr: 'fr-BE' };

  function lang(l) { return LANGS.indexOf(l) >= 0 ? l : 'en'; }

  function fill(s, vars) {
    if (!vars) return s;
    return s.replace(/\{(\w+)\}/g, function (m, k) {
      return Object.prototype.hasOwnProperty.call(vars, k) && vars[k] != null ? String(vars[k]) : m;
    });
  }

  function t(key, l, vars) {
    var e = S[key];
    if (!e) return key;
    return fill(e[lang(l)] || e.en, vars);
  }

  function tn(key, n, l, vars) {
    var v = Object.assign({ n: n }, vars || {});
    return t(key + (n === 1 ? '.one' : '.other'), l, v);
  }

  // A localised object from the core ({en,nl,fr}) or a plain string -> text in the user's language.
  function pick(obj, l) {
    if (obj == null) return '';
    if (typeof obj === 'string' || typeof obj === 'number') return String(obj);
    if (V.i18n && typeof V.i18n.pick === 'function') {
      try { var r = V.i18n.pick(obj, lang(l)); if (r) return String(r); } catch (e) { /* fall through */ }
    }
    return String(obj[lang(l)] || obj.en || obj.nl || obj.fr || '');
  }

  function money(m, l) {
    if (!m || typeof m.amount !== 'number' || !isFinite(m.amount)) return '';
    try {
      return new Intl.NumberFormat(LOCALE[lang(l)], { style: 'currency', currency: m.currency || 'EUR' }).format(m.amount);
    } catch (e) {
      return (m.currency || 'EUR') + ' ' + m.amount.toFixed(2);
    }
  }

  function num(n, l) {
    try { return new Intl.NumberFormat(LOCALE[lang(l)]).format(n); } catch (e) { return String(n); }
  }

  // Format a commitment value of unknown shape: money, number, boolean, localised object or text.
  function fmt(v, l) {
    if (v == null) return '';
    if (typeof v === 'boolean') return t(v ? 'yes' : 'no', l);
    if (typeof v === 'number') return num(v, l);
    if (typeof v === 'string') return S['val.' + v] ? t('val.' + v, l) : v;
    if (Array.isArray(v)) return v.map(function (x) { return fmt(x, l); }).filter(Boolean).join(', ');
    if (typeof v === 'object') {
      if (typeof v.amount === 'number') {
        var s = money(v, l);
        if (v.period || v.per) s += ' / ' + fmt(v.period || v.per, l);
        if (v.today && typeof v.today.amount === 'number') s += ' (' + money(v.today, l) + ' ' + t('val.today', l) + ')';
        return s;
      }
      if (v.en || v.nl || v.fr) return pick(v, l);
      if (v.text) return String(v.text);
      if (v.label) return pick(v.label, l);
      if (v.months) return num(v.months, l) + ' m';
    }
    try { return JSON.stringify(v).slice(0, 80); } catch (e) { return ''; }
  }

  // One X-ray row ({ value, unit, quote }) as text: "12 months", "€9.99 / month", "by phone".
  function fmtEntry(field, e, l) {
    if (!e) return '';
    if (field === 'minTerm' && typeof e.value === 'number' && (!e.unit || e.unit === 'months')) return tn('months', e.value, l);
    return fmt(e.value, l);
  }

  function clip(s, n) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s;
  }

  // The user's browser language, mapped onto the three Veto languages.
  function uiLang() {
    var n = '';
    try { n = String((root.navigator && (root.navigator.language || (root.navigator.languages || [])[0])) || ''); } catch (e) { n = ''; }
    n = n.toLowerCase();
    if (n.indexOf('nl') === 0) return 'nl';
    if (n.indexOf('fr') === 0) return 'fr';
    return 'en';
  }

  X.LANGS = LANGS;
  X.strings = S;
  X.t = t;
  X.tn = tn;
  X.pick = pick;
  X.money = money;
  X.num = num;
  X.fmt = fmt;
  X.fmtEntry = fmtEntry;
  X.clip = clip;
  X.uiLang = uiLang;
})(typeof globalThis !== 'undefined' ? globalThis : this);
