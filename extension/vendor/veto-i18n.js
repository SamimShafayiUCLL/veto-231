/* Veto i18n: every text a Veto user sees, in English, Dutch (as spoken in Flanders), French (as in Belgium) and German (informal "du").
   Veto.i18n.t(key, lang, vars?, reg?) -> string (falls back to English, then to the key itself); reg 'tu' = informal French
   Veto.i18n.pick(obj, lang)      -> obj[lang] || obj.en || first value ({en,nl,fr} objects from the engine)
   Veto.i18n.add(table)           -> merge extra keys: { key: { en, nl, fr, de } } or { key: [en, nl, fr, de] }
   Veto.i18n.hasLang(key, lang)   -> true when the key has its own text in that language (no English fallback)
   Veto.i18n.money / num / locale -> number formatting per language (euro amounts as Belgians write them)
   UMD: works as a classic browser script (window.Veto.i18n) and with require() in Node. No DOM access. */
(function (root, factory) {
  if (root.Veto && root.Veto.skip) return;   // a frame too small to show anything (extension: lib/frame.js)
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Veto = root.Veto || {}; Object.assign(root.Veto, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const LANGS = ['en', 'nl', 'fr', 'de'];
  const LOCALES = { en: 'en-IE', nl: 'nl-BE', fr: 'fr-BE', de: 'de-DE' };
  const NB = ' '; // French puts a no-break space before : ; ? !

  // [en, nl, fr, de]
  const S = {
    'veto.name': ['Veto', 'Veto', 'Veto', 'Veto'],
    'veto.tagline': ['Reads the small print for you', 'Leest de kleine lettertjes voor je', 'Lit les petits caractères pour vous', 'Liest das Kleingedruckte für dich'],

    // ---------- the Veto card ----------
    'card.label': ['Veto card', 'Veto-kaart', 'Carte Veto', 'Veto-Karte'],
    'card.verdict.allow': ['Nothing is pushing you here', 'Hier word je nergens toe gepusht', 'Rien ne vous pousse ici', 'Hier drängt dich nichts'],
    'card.verdict.flag': ['Look before you click', 'Eerst kijken, dan klikken', 'Regardez avant de cliquer', 'Erst schauen, dann klicken'],
    'card.verdict.pause': ['Several tricks at once: slow down', 'Meerdere trucs tegelijk: rustig aan', 'Plusieurs pièges à la fois' + NB + ': ralentissez', 'Mehrere Tricks gleichzeitig: Lass dir Zeit'],
    'card.verdict.block': ['Stopped before your agent acted', 'Gestopt voor je agent iets deed', 'Arrêté avant que votre agent agisse', 'Gestoppt, bevor dein Agent etwas getan hat'],
    'card.level.clear': ['Calm page', 'Rustige pagina', 'Page calme', 'Ruhige Seite'],
    'card.level.caution': ['Some pressure', 'Wat druk', 'Un peu de pression', 'Etwas Druck'],
    'card.level.high': ['High pressure', 'Veel druk', 'Forte pression', 'Viel Druck'],
    'card.hide': ['Hide', 'Verbergen', 'Masquer', 'Ausblenden'],
    'card.show': ['Show', 'Tonen', 'Afficher', 'Einblenden'],
    'card.hideLabel': ['Hide the Veto card', 'Veto-kaart verbergen', 'Masquer la carte Veto', 'Veto-Karte ausblenden'],
    'card.showLabel': ['Show the Veto card', 'Veto-kaart tonen', 'Afficher la carte Veto', 'Veto-Karte einblenden'],
    'card.count.one': ['{n} trick', '{n} truc', '{n} piège', '{n} Trick'],
    'card.count.other': ['{n} tricks', '{n} trucs', '{n} pièges', '{n} Tricks'],
    'card.agree': ['What you actually agree to', 'Waar je echt mee akkoord gaat', 'Ce que vous acceptez vraiment', 'Wozu du wirklich zustimmst'],
    'card.notFound': ['Not found in the terms', 'Niet gevonden in de voorwaarden', 'Introuvable dans les conditions', 'In den Bedingungen nicht gefunden'],
    'card.notFoundNote': [
      'Veto looked for these on the page and in the fine print and found nothing. Ask before you agree.',
      'Veto zocht hiernaar op de pagina en in de kleine lettertjes, maar vond niets. Vraag het na voor je akkoord gaat.',
      'Veto a cherché ces points sur la page et dans les petits caractères, sans rien trouver. Posez la question avant d’accepter.',
      'Veto hat auf der Seite und im Kleingedruckten danach gesucht und nichts gefunden. Frag nach, bevor du zustimmst.'
    ],
    'card.claimVsFine': ['Claim vs fine print', 'Belofte tegenover kleine lettertjes', 'Promesse contre petits caractères', 'Versprechen gegen Kleingedrucktes'],
    'card.claim': ['Claim', 'Belofte', 'Promesse', 'Versprechen'],
    'card.fine': ['Fine print', 'Kleine lettertjes', 'Petits caractères', 'Kleingedrucktes'],
    'card.trueCost': ['True cost', 'Echte kostprijs', 'Coût réel', 'Echte Kosten'],
    'card.want': ['What you want', 'Wat je wilt', 'Ce que vous voulez', 'Was du willst'],
    'card.calcAsk': ['How many {unit} do you need?', 'Hoeveel {unit} heb je nodig?', 'Combien de {unit} vous faut-il ?', 'Wie viele {unit} brauchst du?'],
    'card.calcHint': ['Type the price in {unit} of what you want. Veto works out the cheapest packs.', 'Typ de prijs in {unit} van wat je wilt. Veto zoekt de goedkoopste pakketten.', 'Tapez le prix en {unit} de ce que vous voulez. Veto calcule les packs les moins chers.', 'Gib den Preis in {unit} von dem ein, was du willst. Veto rechnet die günstigsten Pakete aus.'],
    'card.calcNone': ['Veto cannot reach that amount with the packs on this page.', 'Veto kan dat bedrag niet halen met de pakketten op deze pagina.', 'Veto ne peut pas atteindre ce montant avec les packs de cette page.', 'Mit den Paketen auf dieser Seite kommt Veto nicht auf diese Menge.'],
    'card.plan': ['Cheapest way to get there', 'Goedkoopste manier om daar te geraken', 'Le moyen le moins cher d’y arriver', 'Der günstigste Weg dorthin'],
    'card.youPay': ['You pay', 'Je betaalt', 'Vous payez', 'Du zahlst'],
    'card.leftover': ['{Unit} left over', 'Overgebleven {unit}', '{Unit} restants', '{Unit} übrig'],
    'card.worth': ['worth {v}', 'ter waarde van {v}', 'd’une valeur de {v}', 'im Wert von {v}'],
    'card.perUnit': ['One {unit1} costs', 'Eén {unit1} kost', 'Un {unit1} coûte', 'Ein {unit1} kostet'],
    'card.leftoverNote': [
      'You cannot buy the exact amount, so the rest stays in the game.',
      'Je kunt niet precies genoeg kopen, dus de rest blijft in het spel hangen.',
      'Impossible d’acheter le montant exact' + NB + ': le surplus reste bloqué dans le jeu.',
      'Du kannst nicht genau die richtige Menge kaufen, also bleibt der Rest im Spiel hängen.'
    ],
    'card.tricks': ['Tricks on this page', 'Trucs op deze pagina', 'Pièges sur cette page', 'Tricks auf dieser Seite'],
    'card.ask': ['Ask yourself:', 'Vraag jezelf af:', 'Demandez-vous' + NB + ':', 'Frag dich:'],
    'card.do': ['What to do:', 'Wat je kunt doen:', 'Que faire' + NB + ':', 'Was du tun kannst:'],
    'card.noPlace': ['Veto read this in the page text but cannot point at it on the page: "{q}"', 'Veto las dit in de paginatekst maar kan het niet aanwijzen op de pagina: "{q}"', 'Veto a lu ceci dans le texte de la page mais ne peut pas le montrer sur la page : « {q} »', 'Veto hat das im Seitentext gelesen, kann es aber auf der Seite nicht zeigen: „{q}“'],
    'card.showOnPage': ['Show on page', 'Toon op de pagina', 'Voir sur la page', 'Auf der Seite zeigen'],
    'card.notTrick': ['Not a trick here', 'Hier geen truc', 'Pas un piège ici', 'Hier kein Trick'],
    'card.checkedSafe': ['I checked, it’s safe here', 'Nagekeken, het is hier veilig', 'J’ai vérifié, c’est sûr ici', 'Geprüft, hier ist es sicher'],
    'card.deep.one': ['hidden on the page (1 click away)', 'verborgen op de pagina (1 klik ver)', 'caché sur la page (à 1 clic)', 'auf der Seite versteckt (1 Klick entfernt)'],
    'card.deep.other': ['hidden on the page ({n} clicks away)', 'verborgen op de pagina ({n} klikken ver)', 'caché sur la page (à {n} clics)', 'auf der Seite versteckt ({n} Klicks entfernt)'],
    'card.noTricks': ['No tricks found', 'Geen trucs gevonden', 'Aucun piège trouvé', 'Keine Tricks gefunden'],
    'card.noTricksBody': [
      'Veto read the page and its fine print. Nothing here is pushing you.',
      'Veto las de pagina en de kleine lettertjes. Niets duwt je hier ergens toe.',
      'Veto a lu la page et les petits caractères. Rien ici ne vous pousse.',
      'Veto hat die Seite und ihr Kleingedrucktes gelesen. Hier drängt dich nichts.'
    ],
    'card.local': ['Analysed on this device. Nothing sent.', 'Geanalyseerd op dit toestel. Er werd niets verstuurd.', 'Analysé sur cet appareil. Rien n’a été envoyé.', 'Auf diesem Gerät analysiert. Nichts wurde gesendet.'],
    'card.verified': [
      'Every quote checked word for word against the page.',
      'Elk citaat woord voor woord nagekeken op de pagina.',
      'Chaque citation vérifiée mot pour mot sur la page.',
      'Jedes Zitat wurde Wort für Wort mit der Seite abgeglichen.'
    ],
    'card.unverified': [
      'Some quotes could not be matched word for word. Read them with care.',
      'Sommige citaten konden niet woord voor woord teruggevonden worden. Lees ze met de nodige voorzichtigheid.',
      'Certaines citations n’ont pas pu être retrouvées mot pour mot. Lisez-les avec prudence.',
      'Einige Zitate konnten nicht Wort für Wort abgeglichen werden. Lies sie mit Vorsicht.'
    ],
    'card.engine': ['Engine', 'Engine', 'Moteur', 'Engine'],
    'card.skipped': [
      'Veto would pause here. You turned the pause off.',
      'Veto zou hier pauzeren. Je hebt de pauze uitgezet.',
      'Veto ferait une pause ici. Vous avez désactivé la pause.',
      'Veto würde hier eine Pause machen. Du hast die Pause ausgeschaltet.'
    ],
    'card.help': ['Talk to someone', 'Praat met iemand', 'Parler à quelqu’un', 'Mit jemandem sprechen'],
    'card.noReport': ['Veto has not read this page yet.', 'Veto heeft deze pagina nog niet gelezen.', 'Veto n’a pas encore lu cette page.', 'Veto hat diese Seite noch nicht gelesen.'],
    'card.legendLook': ['Red outline: Veto found something here', 'Rood kader: Veto vond hier iets', 'Cadre rouge' + NB + ': Veto a trouvé quelque chose ici', 'Rote Umrandung: Veto hat hier etwas gefunden'],
    'card.legendCost': ['The number matches the list in the card', 'Het nummer hoort bij de lijst in de kaart', 'Le numéro renvoie à la liste de la carte', 'Die Zahl passt zur Liste in der Karte'],
    'card.pageWide': ['Whole page', 'Hele pagina', 'Toute la page', 'Ganze Seite'],
    // calm v2 card
    'card.title': ['Before you continue', 'Voor je verdergaat', 'Avant de continuer', 'Bevor du weitermachst'],
    'card.found.one': ['Veto found 1 thing', 'Veto vond 1 ding', 'Veto a trouvé 1 point', 'Veto hat 1 Sache gefunden'],
    'card.found.other': ['Veto found {n} things', 'Veto vond {n} dingen', 'Veto a trouvé {n} points', 'Veto hat {n} Dinge gefunden'],
    'card.nothing': ['Veto checked this page. Nothing found.', 'Veto heeft deze pagina nagekeken. Niets gevonden.', 'Veto a vérifié cette page. Rien trouvé.', 'Veto hat diese Seite geprüft. Nichts gefunden.'],
    'card.checked': ['Checked on this device in {ms}.', 'Nagekeken op dit toestel in {ms}.', 'Vérifié sur cet appareil en {ms}.', 'Auf diesem Gerät in {ms} geprüft.'],
    'card.pageSays': ['The page says', 'De pagina zegt', 'La page dit', 'Die Seite sagt'],
    'card.fineSays': ['The fine print says', 'De kleine lettertjes zeggen', 'Les petits caractères disent', 'Das Kleingedruckte sagt'],
    'card.total': ['Total on the page', 'Totaal op de pagina', 'Total sur la page', 'Summe auf der Seite'],
    'card.withoutExtras': ['Without the extras ticked for you', 'Zonder de extra’s die voor je aangevinkt waren', 'Sans les options cochées pour vous', 'Ohne die für dich angekreuzten Extras'],

    'severity.1': ['Mild', 'Licht', 'Léger', 'Leicht'],
    'severity.2': ['Strong', 'Sterk', 'Fort', 'Stark'],
    'severity.3': ['Serious', 'Ernstig', 'Grave', 'Ernst'],

    'stake.money': ['Money', 'Geld', 'Argent', 'Geld'],
    'stake.data': ['Data', 'Gegevens', 'Données', 'Daten'],
    'stake.safety': ['Safety', 'Veiligheid', 'Sécurité', 'Sicherheit'],
    'stake.attention': ['Attention', 'Aandacht', 'Attention', 'Aufmerksamkeit'],

    // the Fine-Print X-ray fields
    'field.price': ['Price', 'Prijs', 'Prix', 'Preis'],
    'field.recurring': ['Recurring payment', 'Terugkerende betaling', 'Paiement récurrent', 'Wiederkehrende Zahlung'],
    'field.minTerm': ['Minimum term', 'Minimale looptijd', 'Durée minimale', 'Mindestlaufzeit'],
    'field.trialEnds': ['Trial or offer ends', 'Proef of actie stopt', "Fin de l'essai ou de l'offre", 'Test oder Angebot endet'],
    'field.exitFee': ['Fee to cancel', 'Opzegkosten', 'Frais de résiliation', 'Gebühr fürs Kündigen'],
    'field.cancelPath': ['How to cancel', 'Hoe je opzegt', 'Comment résilier', 'So kündigst du'],
    'field.humanContact': ['A real person to talk to', 'Een echte persoon om mee te praten', 'Une vraie personne à qui parler', 'Ein echter Mensch zum Sprechen'],

    // truth gap kinds
    'gap.min_term': ['Minimum term', 'Minimale looptijd', 'Durée minimale', 'Mindestlaufzeit'],
    'gap.cancel_fee': ['Fee to cancel', 'Opzegkosten', 'Frais de résiliation', 'Gebühr fürs Kündigen'],
    'gap.auto_renew': ['Renews by itself', 'Verlengt automatisch', 'Se renouvelle tout seul', 'Verlängert sich von selbst'],
    'gap.notice_period': ['Notice period', 'Opzegtermijn', 'Délai de préavis', 'Kündigungsfrist'],
    'gap.hidden_fee': ['Hidden fee', 'Verborgen kosten', 'Frais cachés', 'Versteckte Gebühr'],
    'gap.free_trial_converts': ['Free trial turns paid', 'Gratis proef wordt betalend', 'L’essai gratuit devient payant', 'Gratis-Test wird kostenpflichtig'],
    'gap.cancel_channel': ['Only one way to cancel', 'Maar één manier om op te zeggen', 'Une seule façon de résilier', 'Nur ein Weg zum Kündigen'],
    'gap.billed_upfront': ['Billed up front', 'Vooraf gefactureerd', 'Facturé d’avance', 'Im Voraus abgerechnet'],
    'gap.price_change': ['Price can change', 'Prijs kan wijzigen', 'Le prix peut changer', 'Preis kann sich ändern'],

    'source.page': ['On the page', 'Op de pagina', 'Sur la page', 'Auf der Seite'],
    'source.terms': ['Terms', 'Voorwaarden', 'Conditions', 'Bedingungen'],
    'source.footnote': ['Footnote', 'Voetnoot', 'Note de bas de page', 'Fußnote'],
    'source.faq': ['FAQ', 'FAQ', 'FAQ', 'FAQ'],
    'source.chat': ['Chat', 'Chat', 'Chat', 'Chat'],

    // ---------- the pause screen ----------
    // the title follows the timer: 'Take 30 seconds', 'Take 20 seconds' (under 16), 'Take 60 seconds' (safety)
    'pause.titleSecs': ['Take {s} seconds', 'Neem {s} seconden', 'Prenez {s} secondes', 'Nimm dir {s} Sekunden'],
    'pause.titleNow': ['Take a moment', 'Neem even de tijd', 'Prenez un moment', 'Nimm dir einen Moment'],
    'pause.lead': [
      'This page stacks several tricks right at the moment you commit. A short pause takes the pressure off. You decide what happens next.',
      'Deze pagina stapelt verschillende trucs op net wanneer je beslist. Een korte pauze haalt de druk weg. Jij beslist wat er daarna gebeurt.',
      'Cette page empile plusieurs pièges au moment précis où vous vous engagez. Une courte pause enlève la pression. C’est vous qui décidez de la suite.',
      'Diese Seite stapelt mehrere Tricks genau in dem Moment, in dem du dich festlegst. Eine kurze Pause nimmt den Druck raus. Du entscheidest, wie es weitergeht.'
    ],
    'pause.leadSafety': [
      'This page may not be who it says it is. Check before you pay or type anything.',
      'Deze pagina is misschien niet wie ze beweert te zijn. Controleer het voor je betaalt of iets invult.',
      'Cette page n’est peut-être pas ce qu’elle prétend être. Vérifiez avant de payer ou de saisir quoi que ce soit.',
      'Diese Seite ist vielleicht nicht das, was sie vorgibt. Prüfe nach, bevor du zahlst oder etwas eingibst.'
    ],
    'pause.leadMinor': [
      'This page is pushing hard right when you are about to pay or share something. That is not your fault. Take a moment, or talk to someone first.',
      'Deze pagina zet je flink onder druk, net nu je wilt betalen of iets delen. Dat is niet jouw schuld. Neem even de tijd, of praat er eerst met iemand over.',
      'Cette page te met la pression juste au moment de payer ou de partager quelque chose. Ce n’est pas ta faute. Prends un moment, ou parles-en d’abord à quelqu’un.',
      'Diese Seite drängt dich stark, genau wenn du zahlen oder etwas teilen willst. Das ist nicht deine Schuld. Nimm dir einen Moment oder sprich zuerst mit jemandem.'
    ],
    'pause.question': ['The question to ask', 'De vraag om te stellen', 'La question à se poser', 'Die Frage, die du dir stellen kannst'],
    'pause.why': ['Why Veto paused', 'Waarom Veto pauzeert', 'Pourquoi Veto fait une pause', 'Warum Veto pausiert hat'],
    'pause.wait': ['Continue in {s} s', 'Verder over {s} s', 'Continuer dans {s} s', 'Weiter in {s} s'],
    'pause.ready': ['You can continue now.', 'Je kunt nu verder.', 'Vous pouvez continuer.', 'Du kannst jetzt weitermachen.'],
    'pause.waitLive': [
      'Veto paused this step. You can continue in {s} seconds, or go back now.',
      'Veto pauzeert deze stap. Je kunt verder over {s} seconden, of nu teruggaan.',
      'Veto met cette étape en pause. Vous pourrez continuer dans {s} secondes, ou revenir en arrière maintenant.',
      'Veto hat diesen Schritt angehalten. Du kannst in {s} Sekunden weitermachen oder jetzt zurückgehen.'
    ],
    'pause.secondsLeft': ['seconds left', 'seconden over', 'secondes restantes', 'Sekunden übrig'],
    'pause.back': ['Take me back', 'Breng me terug', 'Revenir en arrière', 'Bring mich zurück'],
    'pause.continue': ['Continue anyway', 'Toch doorgaan', 'Continuer quand même', 'Trotzdem weiter'],
    'pause.help': ['Talk to someone', 'Praat met iemand', 'Parler à quelqu’un', 'Mit jemandem sprechen'],
    'pause.helpMinor': ['Talk to someone you trust', 'Praat met iemand die je vertrouwt', 'Parles-en à quelqu’un de confiance', 'Sprich mit jemandem, dem du vertraust'],
    'pause.helpMinorNote': [
      'A parent, a teacher, a friend, or one of these free services.',
      'Een ouder, een leerkracht, een vriend, of een van deze gratis diensten.',
      'Un parent, un prof, un ami, ou l’un de ces services gratuits.',
      'Eltern, Lehrkräfte, Freunde oder einer dieser kostenlosen Dienste.'
    ],
    'pause.choice': ['Veto never decides for you.', 'Veto beslist nooit in jouw plaats.', 'Veto ne décide jamais à votre place.', 'Veto entscheidet nie für dich.'],
    'pause.leadCommit': [
      'You were about to pay or agree, and this page stacks several tricks right at this moment. A short pause takes the pressure off. You decide what happens next.',
      'Je stond op het punt te betalen of akkoord te gaan, en net op dit moment stapelt deze pagina verschillende trucs op. Een korte pauze haalt de druk weg. Jij beslist wat er daarna gebeurt.',
      'Vous alliez payer ou accepter, et c’est précisément à ce moment que cette page empile plusieurs pièges. Une courte pause enlève la pression. C’est vous qui décidez de la suite.',
      'Du wolltest gerade zahlen oder zustimmen, und genau in diesem Moment stapelt diese Seite mehrere Tricks. Eine kurze Pause nimmt den Druck raus. Du entscheidest, wie es weitergeht.'
    ],
    'pause.held': ['On hold until you choose', 'In de wacht tot jij kiest', 'En attente de votre choix', 'Angehalten, bis du dich entscheidest'],
    'pause.heldWhat': ['You pressed: {what}', 'Je drukte op: {what}', 'Vous avez appuyé sur' + NB + ': {what}', 'Du hast gedrückt: {what}'],
    'pause.continueDo': ['Continue anyway: {what}', 'Toch doorgaan: {what}', 'Continuer quand même' + NB + ': {what}', 'Trotzdem weiter: {what}'],
    'pause.continued': ['Veto let your choice through.', 'Veto liet je keuze door.', 'Veto a laissé passer votre choix.', 'Veto hat deine Wahl durchgelassen.'],
    // the pause when a page's promise is contradicted by a binding term in its own fine print (min term, renewal...)
    'pause.leadGap': [
      'You are about to sign up, and the promise on this page does not match its own fine print. A short pause gives you time to read it. You decide what happens next.',
      'Je staat op het punt je in te schrijven, en de belofte op deze pagina klopt niet met haar eigen kleine lettertjes. Een korte pauze geeft je tijd om ze te lezen. Jij beslist wat er daarna gebeurt.',
      'Vous êtes sur le point de vous abonner, et la promesse de cette page ne correspond pas à ses propres petits caractères. Une courte pause vous laisse le temps de les lire. C’est vous qui décidez de la suite.',
      'Du willst dich gleich anmelden, und das Versprechen dieser Seite passt nicht zu ihrem eigenen Kleingedruckten. Eine kurze Pause gibt dir Zeit, es zu lesen. Du entscheidest, wie es weitergeht.'
    ],
    'pause.askGap': [
      'What am I really agreeing to, and for how long?',
      'Waar ga ik echt mee akkoord, en voor hoe lang?',
      'À quoi est-ce que je m’engage vraiment, et pour combien de temps' + NB + '?',
      'Wozu stimme ich wirklich zu, und für wie lange?'
    ],
    // one answer line under the question, only with numbers Veto computed from the page
    'pause.answerCost': ['Cheapest way: {plan} for {v}.', 'Goedkoopst: {plan} voor {v}.', 'Le moins cher' + NB + ': {plan} pour {v}.', 'Günstigster Weg: {plan} für {v}.'],
    'pause.answerChosen': [
      'The pack you chose leaves {n} {unit} unused.',
      'Met het pakket dat je koos, blijven {n} {unit} ongebruikt.',
      'Avec le pack choisi, {n} {unit} restent inutilisés.',
      'Das gewählte Paket lässt {n} {unit} ungenutzt.'
    ],
    'pause.answerLeft': [
      'Even then, {n} {unit} ({v}) stay unused.',
      'Ook dan blijven {n} {unit} ({v}) ongebruikt.',
      'Même ainsi, {n} {unit} ({v}) restent inutilisés.',
      'Auch dann bleiben {n} {unit} ({v}) ungenutzt.'
    ],
    'pause.answerMin': [
      'The fine print ties you to {n} months: at least {v} in total.',
      'De kleine lettertjes binden je voor {n} maanden: minstens {v} in totaal.',
      'Les petits caractères vous engagent pour {n} mois' + NB + ': au moins {v} au total.',
      'Das Kleingedruckte bindet dich für {n} Monate: mindestens {v} insgesamt.'
    ],

    // ---------- commit moment ----------
    'commit.armed': [
      'When you press pay or continue, Veto will pause first.',
      'Wanneer je op betalen of doorgaan drukt, pauzeert Veto eerst.',
      'Quand vous appuierez sur payer ou continuer, Veto fera d’abord une pause.',
      'Wenn du auf Bezahlen oder Weiter drückst, macht Veto zuerst eine Pause.'
    ],
    'commit.armedMinor': [
      'When you press pay or continue, Veto will stop you for a moment first.',
      'Wanneer je op betalen of doorgaan drukt, houdt Veto je eerst even tegen.',
      'Quand tu appuieras sur payer ou continuer, Veto t’arrêtera d’abord un instant.',
      'Wenn du auf Bezahlen oder Weiter drückst, hält Veto dich zuerst kurz an.'
    ],
    'commit.armedGap': [
      'When you sign up at {v}, Veto will pause first.',
      'Wanneer je je inschrijft aan {v}, pauzeert Veto eerst.',
      'Quand vous vous abonnerez à {v}, Veto fera d’abord une pause.',
      'Wenn du dich für {v} anmeldest, macht Veto zuerst eine Pause.'
    ],
    'commit.passed': [
      'You chose to continue. Veto will not pause again on this page.',
      'Je koos om door te gaan. Veto pauzeert niet opnieuw op deze pagina.',
      'Vous avez choisi de continuer. Veto ne refera pas de pause sur cette page.',
      'Du hast dich fürs Weitermachen entschieden. Veto pausiert auf dieser Seite nicht noch einmal.'
    ],

    // ---------- read aloud ----------
    'voice.read': ['Read aloud', 'Voorlezen', 'Lire à voix haute', 'Vorlesen'],
    'voice.stop': ['Stop reading', 'Stop met voorlezen', 'Arrêter la lecture', 'Vorlesen stoppen'],
    'voice.reading': ['Reading aloud.', 'Aan het voorlezen.', 'Lecture en cours.', 'Wird vorgelesen.'],
    'voice.unavailable': [
      'Read aloud does not work in this browser. Your device’s own screen reader can read the card.',
      'Voorlezen werkt niet in deze browser. De schermlezer van je toestel kan de kaart wel voorlezen.',
      'La lecture à voix haute ne fonctionne pas dans ce navigateur. Le lecteur d’écran de votre appareil peut lire la carte.',
      'Vorlesen funktioniert in diesem Browser nicht. Der Screenreader deines Geräts kann die Karte vorlesen.'
    ],
    'voice.noVoice': [
      'No on-device voice for this language. Veto does not read it aloud, because a voice from the internet would send the text away.',
      'Geen stem op dit toestel voor deze taal. Veto leest niet voor, want een stem van het internet zou de tekst wegsturen.',
      'Pas de voix sur cet appareil pour cette langue' + NB + ': Veto ne lit pas à voix haute, car une voix en ligne enverrait le texte ailleurs.',
      'Für diese Sprache gibt es keine Stimme auf deinem Gerät. Veto liest nicht vor, weil eine Stimme aus dem Internet den Text wegschicken würde.'
    ],
    'voice.verdict': ['Veto says: {v}', 'Veto zegt: {v}', 'Veto dit' + NB + ': {v}', 'Veto sagt: {v}'],
    'voice.you.pay': ['You pay {v}.', 'Je betaalt {v}.', 'Vous payez {v}.', 'Du zahlst {v}.'],
    'voice.more.one': ['And 1 more trick.', 'En nog 1 truc.', 'Et encore 1 piège.', 'Und 1 weiterer Trick.'],
    'voice.more.other': ['And {n} more tricks.', 'En nog {n} trucs.', 'Et encore {n} pièges.', 'Und {n} weitere Tricks.'],
    'voice.gaps.one': ['1 promise on this page does not match its fine print.', '1 belofte op deze pagina klopt niet met de kleine lettertjes.', '1 promesse sur cette page ne correspond pas aux petits caractères.', '1 Versprechen auf dieser Seite passt nicht zum Kleingedruckten.'],
    'voice.gaps.other': ['{n} promises on this page do not match their fine print.', '{n} beloftes op deze pagina kloppen niet met de kleine lettertjes.', '{n} promesses sur cette page ne correspondent pas aux petits caractères.', '{n} Versprechen auf dieser Seite passen nicht zum Kleingedruckten.'],

    // ---------- ask someone ----------
    'askp.button': ['Ask someone', 'Vraag het iemand', 'Demander à quelqu’un', 'Jemanden fragen'],
    'askp.label': ['Copy a message to send to someone you trust', 'Kopieer een bericht voor iemand die je vertrouwt', 'Copier un message pour une personne de confiance', 'Eine Nachricht kopieren, die du jemandem schicken kannst, dem du vertraust'],
    'askp.msg': [
      'Can you look at this with me before I pay? Veto says: {summary}',
      'Kun je hier samen met mij naar kijken voor ik betaal? Veto zegt: {summary}',
      'Tu peux regarder ça avec moi avant que je paie' + NB + '? Veto dit' + NB + ': {summary}',
      'Kannst du dir das mit mir ansehen, bevor ich bezahle? Veto sagt: {summary}'
    ],
    'askp.page': ['Page: {url}', 'Pagina: {url}', 'Page' + NB + ': {url}', 'Seite: {url}'],
    'askp.copied': [
      'Message copied. Paste it in a chat with someone you trust.',
      'Bericht gekopieerd. Plak het in een chat met iemand die je vertrouwt.',
      'Message copié. Collez-le dans une conversation avec une personne de confiance.',
      'Nachricht kopiert. Füge sie in einen Chat mit jemandem ein, dem du vertraust.'
    ],
    'askp.manual': [
      'Copying did not work here. The message is selected below: copy it yourself.',
      'Kopiëren lukte hier niet. Het bericht staat hieronder geselecteerd: kopieer het zelf.',
      'La copie n’a pas fonctionné ici. Le message est sélectionné ci-dessous' + NB + ': copiez-le vous-même.',
      'Kopieren hat hier nicht geklappt. Die Nachricht ist unten markiert: Kopiere sie selbst.'
    ],
    'askp.field': ['Message to copy', 'Bericht om te kopiëren', 'Message à copier', 'Nachricht zum Kopieren'],

    // ---------- pocket money ----------
    'pocket.weeks.one': [
      'That is {w} week of your pocket money ({pm} a week).',
      'Dat is {w} week zakgeld ({pm} per week).',
      'Ça fait {w} semaine d’argent de poche ({pm} par semaine).',
      'Das ist {w} Woche Taschengeld ({pm} pro Woche).'
    ],
    'pocket.weeks.other': [
      'That is {w} weeks of your pocket money ({pm} a week).',
      'Dat is {w} weken zakgeld ({pm} per week).',
      'Ça fait {w} semaines d’argent de poche ({pm} par semaine).',
      'Das sind {w} Wochen Taschengeld ({pm} pro Woche).'
    ],
    'pocket.less': [
      'That is less than one week of your pocket money ({pm} a week).',
      'Dat is minder dan één week zakgeld ({pm} per week).',
      'Ça fait moins d’une semaine d’argent de poche ({pm} par semaine).',
      'Das ist weniger als eine Woche Taschengeld ({pm} pro Woche).'
    ],
    'pocket.label': ['Your pocket money', 'Jouw zakgeld', 'Ton argent de poche', 'Dein Taschengeld'],

    // ---------- report it ----------
    'report.lead': ['Unfair practice?', 'Oneerlijke praktijk?', 'Pratique déloyale' + NB + '?', 'Unfaire Praxis?'],
    'report.link': ['Report it to the FOD Economie', 'Meld het bij de FOD Economie', 'Signalez-la au SPF Economie', 'Melde es beim FÖD Wirtschaft'],
    'report.short': ['Report it', 'Melden', 'Signaler', 'Melden'],
    'report.to': ['Report it to {name}', 'Meld het bij {name}', 'Signalez-la à {name}', 'Melde es bei {name}'],

    // help contacts (Belgium)
    'help.call': ['Call', 'Bel', 'Appelez le', 'Ruf an:'],
    'help.write': ['Forward suspicious messages to', 'Stuur verdachte berichten door naar', 'Transférez les messages suspects à', 'Leite verdächtige Nachrichten weiter an'],
    'help.report': ['Report it at', 'Meld het via', 'Signalez-le sur', 'Melde es unter'],
    'help.childfocus': [
      'Free number for children, young people and parents.',
      'Gratis nummer voor kinderen, jongeren en ouders.',
      'Numéro gratuit pour les enfants, les jeunes et les parents.',
      'Kostenlose Nummer für Kinder, Jugendliche und Eltern.'
    ],
    'help.safeonweb': [
      'Belgian service for phishing and online fraud.',
      'Belgische dienst rond phishing en onlinefraude.',
      'Service belge contre le phishing et la fraude en ligne.',
      'Belgischer Dienst gegen Phishing und Online-Betrug.'
    ],
    'help.consumer': [
      'Report misleading shops to the FOD Economie.',
      'Meld misleidende winkels bij de FOD Economie.',
      'Signalez les boutiques trompeuses au SPF Economie.',
      'Melde irreführende Shops beim FÖD Wirtschaft.'
    ],

    // screen reader announcements and labels
    // the same count as the card heading: tricks plus promises the fine print contradicts
    'live.found.one': ['Veto found 1 thing on this page.', 'Veto vond 1 ding op deze pagina.', 'Veto a trouvé 1 point sur cette page.', 'Veto hat 1 Sache auf dieser Seite gefunden.'],
    'live.found.other': ['Veto found {n} things on this page.', 'Veto vond {n} dingen op deze pagina.', 'Veto a trouvé {n} points sur cette page.', 'Veto hat {n} Dinge auf dieser Seite gefunden.'],
    'live.none': ['Veto found no tricks on this page.', 'Veto vond geen trucs op deze pagina.', 'Veto n’a trouvé aucun piège sur cette page.', 'Veto hat auf dieser Seite keine Tricks gefunden.'],
    'live.paused': ['Veto paused this step.', 'Veto pauzeert deze stap.', 'Veto met cette étape en pause.', 'Veto hat diesen Schritt angehalten.'],
    'note.gap': ['Fine print says otherwise', 'Kleine lettertjes zeggen iets anders', 'Les petits caractères disent autre chose', 'Das Kleingedruckte sagt etwas anderes'],
    'pin.label': ['Trick {n}: {title}', 'Truc {n}: {title}', 'Piège {n}' + NB + ': {title}', 'Trick {n}: {title}'],

    // settings
    'settings.title': ['Veto settings', 'Veto-instellingen', 'Réglages de Veto', 'Veto-Einstellungen'],
    'settings.veto': ['Veto on', 'Veto aan', 'Veto activé', 'Veto an'],
    'settings.lang': ['Language', 'Taal', 'Langue', 'Sprache'],
    'settings.bigText': ['Bigger text', 'Grotere tekst', 'Texte plus grand', 'Größerer Text'],
    'settings.calm': ['Calm mode, no motion', 'Rustige modus, geen beweging', 'Mode calme, sans animation', 'Ruhemodus, ohne Bewegung'],
    'settings.minor': ['I am under 16', 'Ik ben jonger dan 16', 'J’ai moins de 16 ans', 'Ich bin unter 16'],
    'settings.skipPause': ['Skip the pause', 'Pauze overslaan', 'Passer la pause', 'Pause überspringen'],
    'settings.mode': ['What Veto shows', 'Wat Veto toont', 'Ce que Veto affiche', 'Was Veto zeigt'],
    'settings.mode.markup': ['Marks on the page', 'Markeringen op de pagina', 'Marques sur la page', 'Markierungen auf der Seite'],
    'settings.mode.card': ['Card only', 'Enkel de kaart', 'Carte seulement', 'Nur die Karte'],
    'settings.mode.both': ['Marks and card', 'Markeringen en kaart', 'Marques et carte', 'Markierungen und Karte'],
    'settings.theme': ['Theme', 'Thema', 'Thème', 'Farbschema'],
    'settings.theme.light': ['Light', 'Licht', 'Clair', 'Hell'],
    'settings.theme.dark': ['Dark', 'Donker', 'Sombre', 'Dunkel'],
    'settings.theme.system': ['Like my device', 'Zoals mijn toestel', 'Comme mon appareil', 'Wie mein Gerät'],

    'lang.en': ['English', 'Engels', 'Anglais', 'Englisch'],
    'lang.nl': ['Dutch', 'Nederlands', 'Néerlandais', 'Niederländisch'],
    'lang.fr': ['French', 'Frans', 'Français', 'Französisch'],
    'lang.de': ['German', 'Duits', 'Allemand', 'Deutsch'],

    // values the engine puts in the Fine-Print X-ray
    'per.month': ['a month', 'per maand', 'par mois', 'pro Monat'],
    'per.year': ['a year', 'per jaar', 'par an', 'pro Jahr'],
    'per.firstYear': ['for the first year', 'het eerste jaar', 'la première année', 'im ersten Jahr'],
    'val.upfront': ['billed upfront for {n} months', 'vooraf gefactureerd voor {n} maanden', 'facturé d’avance pour {n} mois', 'im Voraus abgerechnet für {n} Monate'],
    'val.upfrontAmt': ['billed upfront for {n} months ({amount})', 'vooraf gefactureerd voor {n} maanden ({amount})', 'facturé d’avance pour {n} mois ({amount})', 'im Voraus abgerechnet für {n} Monate ({amount})'],
    'val.today': ['{amount} today', '{amount} vandaag', '{amount} aujourd’hui', '{amount} heute'],
    'per.week': ['a week', 'per week', 'par semaine', 'pro Woche'],
    'per.day': ['a day', 'per dag', 'par jour', 'pro Tag'],
    'per.quarter': ['a quarter', 'per kwartaal', 'par trimestre', 'pro Quartal'],
    'per.4 weeks': ['every 4 weeks', 'per 4 weken', 'toutes les 4 semaines', 'alle 4 Wochen'],
    'val.paidUpfront': ['paid upfront', 'vooraf betaald', 'payé d’avance', 'im Voraus bezahlt'],
    'every.month': ['Every month', 'Elke maand', 'Chaque mois', 'Jeden Monat'],
    'every.year': ['Every year', 'Elk jaar', 'Chaque année', 'Jedes Jahr'],
    'every.week': ['Every week', 'Elke week', 'Chaque semaine', 'Jede Woche'],
    'every.day': ['Every day', 'Elke dag', 'Chaque jour', 'Jeden Tag'],
    'every.quarter': ['Every quarter', 'Elk kwartaal', 'Chaque trimestre', 'Jedes Quartal'],
    'every.4 weeks': ['Every 4 weeks', 'Om de 4 weken', 'Toutes les 4 semaines', 'Alle 4 Wochen'],
    'every.auto-renew': ['Renews by itself', 'Verlengt automatisch', 'Se renouvelle tout seul', 'Verlängert sich von selbst'],
    'via.phone': ['By phone', 'Telefonisch', 'Par téléphone', 'Per Telefon'],
    'via.email': ['By email', 'Per e-mail', 'Par e-mail', 'Per E-Mail'],
    'via.online': ['Online', 'Online', 'En ligne', 'Online'],
    'via.post': ['By letter', 'Per brief', 'Par courrier', 'Per Brief'],
    'via.in person': ['In person', 'Ter plaatse', 'En personne', 'Persönlich vor Ort'],
    'via.form': ['Contact form', 'Contactformulier', 'Formulaire de contact', 'Kontaktformular'],
    'via.chat': ['Chat', 'Chat', 'Chat', 'Chat'],
    'via.login required': ['Only after you log in', 'Pas nadat je inlogt', 'Seulement après connexion', 'Erst nach der Anmeldung'],
    'val.months.one': ['{n} month', '{n} maand', '{n} mois', '{n} Monat'],
    'val.months.other': ['{n} months', '{n} maanden', '{n} mois', '{n} Monate'],

    'yes': ['Yes', 'Ja', 'Oui', 'Ja'],
    'no': ['No', 'Nee', 'Non', 'Nein'],

    // in-game currencies used by the fictional scenes
    'unit.shards': ['shards', 'scherven', 'éclats', 'Splitter'],
    'unit1.shards': ['shard', 'scherf', 'éclat', 'Splitter']
  };

  // French has two registers. Veto says 'vous' by default and 'tu' to someone under 16 (the 'I am under 16' setting),
  // so one screen never mixes them. t(key, 'fr', vars, 'tu') takes the line from here when there is one.
  // Strings that are the same in both registers (or already 'tu', like pocket money) are not repeated.
  const TU = {
    'veto.tagline': 'Lit les petits caractères pour toi',
    'card.verdict.allow': 'Rien ne te pousse ici',
    'card.verdict.flag': 'Regarde avant de cliquer',
    'card.verdict.pause': 'Plusieurs pièges à la fois' + NB + ': ralentis',
    'card.verdict.block': 'Arrêté avant que ton agent agisse',
    'card.agree': 'Ce que tu acceptes vraiment',
    'card.notFoundNote': 'Veto a cherché ces points sur la page et dans les petits caractères, sans rien trouver. Pose la question avant d’accepter.',
    'card.want': 'Ce que tu veux',
    'card.calcAsk': 'Combien de {unit} te faut-il ?',
    'card.calcHint': 'Tape le prix en {unit} de ce que tu veux. Veto calcule les packs les moins chers.',
    'card.youPay': 'Tu paies',
    'card.ask': 'Demande-toi' + NB + ':',
    'card.noTricksBody': 'Veto a lu la page et les petits caractères. Rien ici ne te pousse.',
    'card.unverified': 'Certaines citations n’ont pas pu être retrouvées mot pour mot. Lis-les avec prudence.',
    'card.skipped': 'Veto ferait une pause ici. Tu as désactivé la pause.',
    'card.withoutExtras': 'Sans les options cochées pour toi',
    'pause.titleSecs': 'Prends {s} secondes',
    'pause.titleNow': 'Prends un moment',
    'pause.lead': 'Cette page empile plusieurs pièges au moment précis où tu t’engages. Une courte pause enlève la pression. C’est toi qui décides de la suite.',
    'pause.leadSafety': 'Cette page n’est peut-être pas ce qu’elle prétend être. Vérifie avant de payer ou d’écrire quoi que ce soit.',
    'pause.leadCommit': 'Tu allais payer ou accepter, et c’est précisément à ce moment que cette page empile plusieurs pièges. Une courte pause enlève la pression. C’est toi qui décides de la suite.',
    'pause.leadGap': 'Tu es sur le point de t’abonner, et la promesse de cette page ne correspond pas à ses propres petits caractères. Une courte pause te laisse le temps de les lire. C’est toi qui décides de la suite.',
    'pause.answerMin': 'Les petits caractères t’engagent pour {n} mois' + NB + ': au moins {v} au total.',
    'pause.ready': 'Tu peux continuer.',
    'pause.waitLive': 'Veto met cette étape en pause. Tu pourras continuer dans {s} secondes, ou revenir en arrière maintenant.',
    'pause.held': 'En attente de ton choix',
    'pause.heldWhat': 'Tu as appuyé sur' + NB + ': {what}',
    'pause.continued': 'Veto a laissé passer ton choix.',
    'pause.choice': 'Veto ne décide jamais à ta place.',
    'commit.armed': 'Quand tu appuieras sur payer ou continuer, Veto fera d’abord une pause.',
    'commit.armedGap': 'Quand tu t’abonneras à {v}, Veto fera d’abord une pause.',
    'commit.passed': 'Tu as choisi de continuer. Veto ne refera pas de pause sur cette page.',
    'voice.you.pay': 'Tu paies {v}.',
    'voice.unavailable': 'La lecture à voix haute ne fonctionne pas dans ce navigateur. Le lecteur d’écran de ton appareil peut lire la carte.',
    'askp.copied': 'Message copié. Colle-le dans une conversation avec une personne de confiance.',
    'askp.manual': 'La copie n’a pas fonctionné ici. Le message est sélectionné ci-dessous' + NB + ': copie-le toi-même.',
    'report.link': 'Signale-la au SPF Economie',
    'help.call': 'Appelle le',
    'help.write': 'Transfère les messages suspects à',
    'help.report': 'Signale-le sur',
    'help.consumer': 'Signale les boutiques trompeuses au SPF Economie.'
  };

  const IDX = { en: 0, nl: 1, fr: 2, de: 3 };
  const extra = Object.create(null); // keys added at runtime: { key: { en, nl, fr } }

  function norm(lang) {
    const l = String(lang || '').slice(0, 2).toLowerCase();
    return l === 'nl' || l === 'fr' || l === 'de' ? l : 'en';
  }

  function raw(key, lang, reg) {
    if (reg === 'tu' && lang === 'fr' && TU[key] != null) return TU[key];
    if (extra[key]) { const e = extra[key]; return e[lang] != null ? e[lang] : (e.en != null ? e.en : null); }
    const row = S[key];
    if (!row) return null;
    const v = row[IDX[lang]];
    return v != null ? v : row[0];
  }

  const pluralCache = {};
  function plural(n, lang) {
    try {
      const pr = pluralCache[lang] || (pluralCache[lang] = new Intl.PluralRules(LOCALES[lang] || 'en'));
      return pr.select(n) === 'one' ? 'one' : 'other';
    } catch (e) {
      return (lang === 'fr' ? (n === 0 || n === 1) : n === 1) ? 'one' : 'other';
    }
  }

  function has(key) { return !!(extra[key] || S[key]); }
  /** True when the key has its own text in this language (no fallback to English). */
  function hasLang(key, lang) { const e = extra[key]; if (e) return e[norm(lang)] != null; const row = S[key]; return !!row && row[IDX[norm(lang)]] != null; }

  /** t(key, lang, vars, reg) — vars fill {name}; {Name} with a capital fills the same var capitalised.
      reg 'tu': French in the informal register (for someone under 16); other languages ignore it. */
  function t(key, lang, vars, reg) {
    const L = norm(lang);
    let s = null;
    if (vars && typeof vars.n === 'number') s = raw(key + '.' + plural(vars.n, L), L, reg);
    if (s == null) s = raw(key, L, reg);
    if (s == null) return String(key);
    if (!vars) return s;
    return s.replace(/\{(\w+)\}/g, function (m, k) {
      if (vars[k] != null) return String(vars[k]);
      const low = k.charAt(0).toLowerCase() + k.slice(1);
      if (low !== k && vars[low] != null) { const v = String(vars[low]); return v.charAt(0).toUpperCase() + v.slice(1); }
      return m;
    });
  }

  /** pick({en,nl,fr}, lang) with English fallback. Strings pass through; null gives ''. */
  function pick(obj, lang) {
    if (obj == null) return '';
    if (typeof obj === 'string' || typeof obj === 'number') return String(obj);
    if (Array.isArray(obj)) return obj.length ? pick(obj[0], lang) : '';
    const L = norm(lang);
    if (obj[L] != null && obj[L] !== '') return String(obj[L]);
    if (obj.en != null && obj.en !== '') return String(obj.en);
    for (const k in obj) if (typeof obj[k] === 'string' && obj[k]) return obj[k];
    return '';
  }

  /** add({ key: {en,nl,fr} | [en,nl,fr] }) lets other parts of the showcase register their own strings. */
  function add(table) {
    if (!table || typeof table !== 'object') return;
    for (const k in table) {
      const v = table[k];
      if (Array.isArray(v)) extra[k] = { en: v[0], nl: v[1], fr: v[2], de: v[3] };
      else if (v && typeof v === 'object') extra[k] = Object.assign({}, v);
    }
  }

  function locale(lang) { return LOCALES[norm(lang)]; }

  const fmtCache = {};
  function fmt(key, make) {
    if (!fmtCache[key]) { try { fmtCache[key] = make(); } catch (e) { fmtCache[key] = null; } }
    return fmtCache[key];
  }

  /** money(14.99, 'EUR', 'nl') -> '€ 14,99'. Small unit prices keep up to 4 decimals. */
  function money(amount, currency, lang) {
    const a = Number(amount);
    if (!isFinite(a)) return '';
    const L = norm(lang);
    const cur = /^[A-Z]{3}$/.test(String(currency || '')) ? currency : 'EUR';
    const small = Math.abs(a) > 0 && Math.abs(a) < 0.1;
    // a krone whose country the page does not say has no code of its own: it is written as the page writes it
    if (cur === 'XKR') return new Intl.NumberFormat(LOCALES[L], { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(a) + ' kr';
    // minor units come from the currency itself (EUR 2, JPY 0, KWD 3), not a fixed 2
    let d = 2;
    try { d = new Intl.NumberFormat('en', { style: 'currency', currency: cur }).resolvedOptions().minimumFractionDigits; } catch (e) { d = 2; }
    if (!(d >= 0 && d <= 20)) d = 2;
    const f = fmt('m' + L + cur + (small ? 's' : ''), function () {
      return new Intl.NumberFormat(LOCALES[L], { style: 'currency', currency: cur, minimumFractionDigits: d, maximumFractionDigits: small ? Math.max(4, d) : d });
    });
    if (f) return f.format(a);
    const sym = cur === 'EUR' ? '€' : cur + ' ';
    return sym + a.toFixed(small ? Math.max(4, d) : d);
  }

  /** num(1800, 'fr') -> '1 800' */
  function num(n, lang) {
    const v = Number(n);
    if (!isFinite(v)) return String(n == null ? '' : n);
    const L = norm(lang);
    const f = fmt('n' + L, function () { return new Intl.NumberFormat(LOCALES[L], { maximumFractionDigits: 2 }); });
    return f ? f.format(v) : String(v);
  }

  return {
    i18n: {
      t: t, pick: pick, add: add, has: has, hasLang: hasLang, money: money, num: num, locale: locale, norm: norm,
      langs: LANGS.slice(),
      keys: function () { return Object.keys(S).concat(Object.keys(extra)); }
    }
  };
});
