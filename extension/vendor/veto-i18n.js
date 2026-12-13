/* Veto i18n: every text a Veto user sees, in English, Dutch (as spoken in Flanders) and French (as in Belgium).
   Veto.i18n.t(key, lang, vars?, reg?) -> string (falls back to English, then to the key itself); reg 'tu' = informal French
   Veto.i18n.pick(obj, lang)      -> obj[lang] || obj.en || first value ({en,nl,fr} objects from the engine)
   Veto.i18n.add(table)           -> merge extra keys: { key: { en, nl, fr } } or { key: [en, nl, fr] }
   Veto.i18n.money / num / locale -> number formatting per language (euro amounts as Belgians write them)
   UMD: works as a classic browser script (window.Veto.i18n) and with require() in Node. No DOM access. */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Veto = root.Veto || {}; Object.assign(root.Veto, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const LANGS = ['en', 'nl', 'fr'];
  const LOCALES = { en: 'en-IE', nl: 'nl-BE', fr: 'fr-BE', de: 'de-BE' };
  const NB = ' '; // French puts a no-break space before : ; ? !

  // [en, nl, fr]
  const S = {
    'veto.name': ['Veto', 'Veto', 'Veto'],
    'veto.tagline': ['Reads the small print for you', 'Leest de kleine lettertjes voor je', 'Lit les petits caractères pour vous'],

    // ---------- the Veto card ----------
    'card.label': ['Veto card', 'Veto-kaart', 'Carte Veto'],
    'card.verdict.allow': ['Nothing is pushing you here', 'Hier word je nergens toe gepusht', 'Rien ne vous pousse ici'],
    'card.verdict.flag': ['Look before you click', 'Eerst kijken, dan klikken', 'Regardez avant de cliquer'],
    'card.verdict.pause': ['Several tricks at once: slow down', 'Meerdere trucs tegelijk: rustig aan', 'Plusieurs pièges à la fois' + NB + ': ralentissez'],
    'card.verdict.block': ['Stopped before your agent acted', 'Gestopt voor je agent iets deed', 'Arrêté avant que votre agent agisse'],
    'card.level.clear': ['Calm page', 'Rustige pagina', 'Page calme'],
    'card.level.caution': ['Some pressure', 'Wat druk', 'Un peu de pression'],
    'card.level.high': ['High pressure', 'Veel druk', 'Forte pression'],
    'card.hide': ['Hide', 'Verbergen', 'Masquer'],
    'card.show': ['Show', 'Tonen', 'Afficher'],
    'card.hideLabel': ['Hide the Veto card', 'Veto-kaart verbergen', 'Masquer la carte Veto'],
    'card.showLabel': ['Show the Veto card', 'Veto-kaart tonen', 'Afficher la carte Veto'],
    'card.count.one': ['{n} trick', '{n} truc', '{n} piège'],
    'card.count.other': ['{n} tricks', '{n} trucs', '{n} pièges'],
    'card.agree': ['What you actually agree to', 'Waar je echt mee akkoord gaat', 'Ce que vous acceptez vraiment'],
    'card.notFound': ['Not found in the terms', 'Niet gevonden in de voorwaarden', 'Introuvable dans les conditions'],
    'card.notFoundNote': [
      'Veto looked for these on the page and in the fine print and found nothing. Ask before you agree.',
      'Veto zocht hiernaar op de pagina en in de kleine lettertjes, maar vond niets. Vraag het na voor je akkoord gaat.',
      'Veto a cherché ces points sur la page et dans les petits caractères, sans rien trouver. Posez la question avant d’accepter.'
    ],
    'card.claimVsFine': ['Claim vs fine print', 'Belofte tegenover kleine lettertjes', 'Promesse contre petits caractères'],
    'card.claim': ['Claim', 'Belofte', 'Promesse'],
    'card.fine': ['Fine print', 'Kleine lettertjes', 'Petits caractères'],
    'card.trueCost': ['True cost', 'Echte kostprijs', 'Coût réel'],
    'card.want': ['What you want', 'Wat je wilt', 'Ce que vous voulez'],
    'card.plan': ['Cheapest way to get there', 'Goedkoopste manier om daar te geraken', 'Le moyen le moins cher d’y arriver'],
    'card.youPay': ['You pay', 'Je betaalt', 'Vous payez'],
    'card.leftover': ['{Unit} left over', 'Overgebleven {unit}', '{Unit} restants'],
    'card.worth': ['worth {v}', 'ter waarde van {v}', 'd’une valeur de {v}'],
    'card.perUnit': ['One {unit1} costs', 'Eén {unit1} kost', 'Un {unit1} coûte'],
    'card.leftoverNote': [
      'You cannot buy the exact amount, so the rest stays in the game.',
      'Je kunt niet precies genoeg kopen, dus de rest blijft in het spel hangen.',
      'Impossible d’acheter le montant exact' + NB + ': le surplus reste bloqué dans le jeu.'
    ],
    'card.tricks': ['Tricks on this page', 'Trucs op deze pagina', 'Pièges sur cette page'],
    'card.ask': ['Ask yourself:', 'Vraag jezelf af:', 'Demandez-vous' + NB + ':'],
    'card.do': ['What to do:', 'Wat je kunt doen:', 'Que faire' + NB + ':'],
    'card.showOnPage': ['Show on page', 'Toon op de pagina', 'Voir sur la page'],
    'card.notTrick': ['Not a trick here', 'Hier geen truc', 'Pas un piège ici'],
    'card.checkedSafe': ['I checked, it’s safe here', 'Nagekeken, het is hier veilig', 'J’ai vérifié, c’est sûr ici'],
    'card.deep.one': ['1 click deep', '1 klik diep', 'à 1 clic'],
    'card.deep.other': ['{n} clicks deep', '{n} klikken diep', 'à {n} clics'],
    'card.noTricks': ['No tricks found', 'Geen trucs gevonden', 'Aucun piège trouvé'],
    'card.noTricksBody': [
      'Veto read the page and its fine print. Nothing here is pushing you.',
      'Veto las de pagina en de kleine lettertjes. Niets duwt je hier ergens toe.',
      'Veto a lu la page et les petits caractères. Rien ici ne vous pousse.'
    ],
    'card.local': ['Analysed on this device. Nothing sent.', 'Geanalyseerd op dit toestel. Er werd niets verstuurd.', 'Analysé sur cet appareil. Rien n’a été envoyé.'],
    'card.verified': [
      'Every quote checked word for word against the page.',
      'Elk citaat woord voor woord nagekeken op de pagina.',
      'Chaque citation vérifiée mot pour mot sur la page.'
    ],
    'card.unverified': [
      'Some quotes could not be matched word for word. Read them with care.',
      'Sommige citaten konden niet woord voor woord teruggevonden worden. Lees ze met de nodige voorzichtigheid.',
      'Certaines citations n’ont pas pu être retrouvées mot pour mot. Lisez-les avec prudence.'
    ],
    'card.engine': ['Engine', 'Engine', 'Moteur'],
    'card.skipped': [
      'Veto would pause here. You turned the pause off.',
      'Veto zou hier pauzeren. Je hebt de pauze uitgezet.',
      'Veto ferait une pause ici. Vous avez désactivé la pause.'
    ],
    'card.help': ['Talk to someone', 'Praat met iemand', 'Parler à quelqu’un'],
    'card.noReport': ['Veto has not read this page yet.', 'Veto heeft deze pagina nog niet gelezen.', 'Veto n’a pas encore lu cette page.'],
    'card.legendLook': ['Red outline: Veto found something here', 'Rood kader: Veto vond hier iets', 'Cadre rouge' + NB + ': Veto a trouvé quelque chose ici'],
    'card.legendCost': ['The number matches the list in the card', 'Het nummer hoort bij de lijst in de kaart', 'Le numéro renvoie à la liste de la carte'],
    'card.pageWide': ['Whole page', 'Hele pagina', 'Toute la page'],
    // calm v2 card
    'card.title': ['Before you continue', 'Voor je verdergaat', 'Avant de continuer'],
    'card.found.one': ['Veto found 1 thing', 'Veto vond 1 ding', 'Veto a trouvé 1 point'],
    'card.found.other': ['Veto found {n} things', 'Veto vond {n} dingen', 'Veto a trouvé {n} points'],
    'card.nothing': ['Veto checked this page. Nothing found.', 'Veto heeft deze pagina nagekeken. Niets gevonden.', 'Veto a vérifié cette page. Rien trouvé.'],
    'card.checked': ['Checked on this device in {ms}.', 'Nagekeken op dit toestel in {ms}.', 'Vérifié sur cet appareil en {ms}.'],
    'card.pageSays': ['The page says', 'De pagina zegt', 'La page dit'],
    'card.fineSays': ['The fine print says', 'De kleine lettertjes zeggen', 'Les petits caractères disent'],
    'card.total': ['Total on the page', 'Totaal op de pagina', 'Total sur la page'],
    'card.withoutExtras': ['Without the extras ticked for you', 'Zonder de extra’s die voor je aangevinkt waren', 'Sans les options cochées pour vous'],

    'severity.1': ['Mild', 'Licht', 'Léger'],
    'severity.2': ['Strong', 'Sterk', 'Fort'],
    'severity.3': ['Serious', 'Ernstig', 'Grave'],

    'stake.money': ['Money', 'Geld', 'Argent'],
    'stake.data': ['Data', 'Gegevens', 'Données'],
    'stake.safety': ['Safety', 'Veiligheid', 'Sécurité'],
    'stake.attention': ['Attention', 'Aandacht', 'Attention'],

    // the Fine-Print X-ray fields
    'field.price': ['Price', 'Prijs', 'Prix'],
    'field.recurring': ['Recurring payment', 'Terugkerende betaling', 'Paiement récurrent'],
    'field.minTerm': ['Minimum term', 'Minimale looptijd', 'Durée minimale'],
    'field.trialEnds': ['Trial or offer ends', 'Proef of actie stopt', "Fin de l'essai ou de l'offre"],
    'field.exitFee': ['Fee to cancel', 'Opzegkosten', 'Frais de résiliation'],
    'field.cancelPath': ['How to cancel', 'Hoe je opzegt', 'Comment résilier'],
    'field.humanContact': ['A real person to talk to', 'Een echte persoon om mee te praten', 'Une vraie personne à qui parler'],

    // truth gap kinds
    'gap.min_term': ['Minimum term', 'Minimale looptijd', 'Durée minimale'],
    'gap.cancel_fee': ['Fee to cancel', 'Opzegkosten', 'Frais de résiliation'],
    'gap.auto_renew': ['Renews by itself', 'Verlengt automatisch', 'Se renouvelle tout seul'],
    'gap.notice_period': ['Notice period', 'Opzegtermijn', 'Délai de préavis'],
    'gap.hidden_fee': ['Hidden fee', 'Verborgen kosten', 'Frais cachés'],
    'gap.free_trial_converts': ['Free trial turns paid', 'Gratis proef wordt betalend', 'L’essai gratuit devient payant'],
    'gap.cancel_channel': ['Only one way to cancel', 'Maar één manier om op te zeggen', 'Une seule façon de résilier'],
    'gap.price_change': ['Price can change', 'Prijs kan wijzigen', 'Le prix peut changer'],

    'source.page': ['On the page', 'Op de pagina', 'Sur la page'],
    'source.terms': ['Terms', 'Voorwaarden', 'Conditions'],
    'source.footnote': ['Footnote', 'Voetnoot', 'Note de bas de page'],
    'source.faq': ['FAQ', 'FAQ', 'FAQ'],
    'source.chat': ['Chat', 'Chat', 'Chat'],

    // ---------- the pause screen ----------
    // the title follows the timer: 'Take 30 seconds', 'Take 20 seconds' (under 16), 'Take 60 seconds' (safety)
    'pause.titleSecs': ['Take {s} seconds', 'Neem {s} seconden', 'Prenez {s} secondes'],
    'pause.titleNow': ['Take a moment', 'Neem even de tijd', 'Prenez un moment'],
    'pause.lead': [
      'This page stacks several tricks right at the moment you commit. A short pause takes the pressure off. You decide what happens next.',
      'Deze pagina stapelt verschillende trucs op net wanneer je beslist. Een korte pauze haalt de druk weg. Jij beslist wat er daarna gebeurt.',
      'Cette page empile plusieurs pièges au moment précis où vous vous engagez. Une courte pause enlève la pression. C’est vous qui décidez de la suite.'
    ],
    'pause.leadSafety': [
      'This page may not be who it says it is. Check before you pay or type anything.',
      'Deze pagina is misschien niet wie ze beweert te zijn. Controleer het voor je betaalt of iets invult.',
      'Cette page n’est peut-être pas ce qu’elle prétend être. Vérifiez avant de payer ou de saisir quoi que ce soit.'
    ],
    'pause.leadMinor': [
      'This page is pushing hard right when you are about to pay or share something. That is not your fault. Take a moment, or talk to someone first.',
      'Deze pagina zet je flink onder druk, net nu je wilt betalen of iets delen. Dat is niet jouw schuld. Neem even de tijd, of praat er eerst met iemand over.',
      'Cette page te met la pression juste au moment de payer ou de partager quelque chose. Ce n’est pas ta faute. Prends un moment, ou parles-en d’abord à quelqu’un.'
    ],
    'pause.question': ['The question to ask', 'De vraag om te stellen', 'La question à se poser'],
    'pause.why': ['Why Veto paused', 'Waarom Veto pauzeert', 'Pourquoi Veto fait une pause'],
    'pause.wait': ['Continue in {s} s', 'Verder over {s} s', 'Continuer dans {s} s'],
    'pause.ready': ['You can continue now.', 'Je kunt nu verder.', 'Vous pouvez continuer.'],
    'pause.waitLive': [
      'Veto paused this step. You can continue in {s} seconds, or go back now.',
      'Veto pauzeert deze stap. Je kunt verder over {s} seconden, of nu teruggaan.',
      'Veto met cette étape en pause. Vous pourrez continuer dans {s} secondes, ou revenir en arrière maintenant.'
    ],
    'pause.secondsLeft': ['seconds left', 'seconden over', 'secondes restantes'],
    'pause.back': ['Take me back', 'Breng me terug', 'Revenir en arrière'],
    'pause.continue': ['Continue anyway', 'Toch doorgaan', 'Continuer quand même'],
    'pause.help': ['Talk to someone', 'Praat met iemand', 'Parler à quelqu’un'],
    'pause.helpMinor': ['Talk to someone you trust', 'Praat met iemand die je vertrouwt', 'Parles-en à quelqu’un de confiance'],
    'pause.helpMinorNote': [
      'A parent, a teacher, a friend, or one of these free services.',
      'Een ouder, een leerkracht, een vriend, of een van deze gratis diensten.',
      'Un parent, un prof, un ami, ou l’un de ces services gratuits.'
    ],
    'pause.choice': ['Veto never decides for you.', 'Veto beslist nooit in jouw plaats.', 'Veto ne décide jamais à votre place.'],
    'pause.leadCommit': [
      'You were about to pay or agree, and this page stacks several tricks right at this moment. A short pause takes the pressure off. You decide what happens next.',
      'Je stond op het punt te betalen of akkoord te gaan, en net op dit moment stapelt deze pagina verschillende trucs op. Een korte pauze haalt de druk weg. Jij beslist wat er daarna gebeurt.',
      'Vous alliez payer ou accepter, et c’est précisément à ce moment que cette page empile plusieurs pièges. Une courte pause enlève la pression. C’est vous qui décidez de la suite.'
    ],
    'pause.held': ['On hold until you choose', 'In de wacht tot jij kiest', 'En attente de votre choix'],
    'pause.heldWhat': ['You pressed: {what}', 'Je drukte op: {what}', 'Vous avez appuyé sur' + NB + ': {what}'],
    'pause.continueDo': ['Continue anyway: {what}', 'Toch doorgaan: {what}', 'Continuer quand même' + NB + ': {what}'],
    'pause.continued': ['Veto let your choice through.', 'Veto liet je keuze door.', 'Veto a laissé passer votre choix.'],
    // the pause when a page's promise is contradicted by a binding term in its own fine print (min term, renewal...)
    'pause.leadGap': [
      'You are about to sign up, and the promise on this page does not match its own fine print. A short pause gives you time to read it. You decide what happens next.',
      'Je staat op het punt je in te schrijven, en de belofte op deze pagina klopt niet met haar eigen kleine lettertjes. Een korte pauze geeft je tijd om ze te lezen. Jij beslist wat er daarna gebeurt.',
      'Vous êtes sur le point de vous abonner, et la promesse de cette page ne correspond pas à ses propres petits caractères. Une courte pause vous laisse le temps de les lire. C’est vous qui décidez de la suite.'
    ],
    'pause.askGap': [
      'What am I really agreeing to, and for how long?',
      'Waar ga ik echt mee akkoord, en voor hoe lang?',
      'À quoi est-ce que je m’engage vraiment, et pour combien de temps' + NB + '?'
    ],
    // one answer line under the question, only with numbers Veto computed from the page
    'pause.answerCost': ['Cheapest way: {plan} for {v}.', 'Goedkoopst: {plan} voor {v}.', 'Le moins cher' + NB + ': {plan} pour {v}.'],
    'pause.answerChosen': [
      'The pack you chose leaves {n} {unit} unused.',
      'Met het pakket dat je koos, blijven {n} {unit} ongebruikt.',
      'Avec le pack choisi, {n} {unit} restent inutilisés.'
    ],
    'pause.answerLeft': [
      'Even then, {n} {unit} ({v}) stay unused.',
      'Ook dan blijven {n} {unit} ({v}) ongebruikt.',
      'Même ainsi, {n} {unit} ({v}) restent inutilisés.'
    ],
    'pause.answerMin': [
      'The fine print ties you to {n} months: at least {v} in total.',
      'De kleine lettertjes binden je voor {n} maanden: minstens {v} in totaal.',
      'Les petits caractères vous engagent pour {n} mois' + NB + ': au moins {v} au total.'
    ],

    // ---------- commit moment ----------
    'commit.armed': [
      'When you press pay or continue, Veto will pause first.',
      'Wanneer je op betalen of doorgaan drukt, pauzeert Veto eerst.',
      'Quand vous appuierez sur payer ou continuer, Veto fera d’abord une pause.'
    ],
    'commit.armedMinor': [
      'When you press pay or continue, Veto will stop you for a moment first.',
      'Wanneer je op betalen of doorgaan drukt, houdt Veto je eerst even tegen.',
      'Quand tu appuieras sur payer ou continuer, Veto t’arrêtera d’abord un instant.'
    ],
    'commit.armedGap': [
      'When you sign up at {v}, Veto will pause first.',
      'Wanneer je je inschrijft aan {v}, pauzeert Veto eerst.',
      'Quand vous vous abonnerez à {v}, Veto fera d’abord une pause.'
    ],
    'commit.passed': [
      'You chose to continue. Veto will not pause again on this page.',
      'Je koos om door te gaan. Veto pauzeert niet opnieuw op deze pagina.',
      'Vous avez choisi de continuer. Veto ne refera pas de pause sur cette page.'
    ],

    // ---------- read aloud ----------
    'voice.read': ['Read aloud', 'Voorlezen', 'Lire à voix haute'],
    'voice.stop': ['Stop reading', 'Stop met voorlezen', 'Arrêter la lecture'],
    'voice.reading': ['Reading aloud.', 'Aan het voorlezen.', 'Lecture en cours.'],
    'voice.unavailable': [
      'Read aloud does not work in this browser. Your device’s own screen reader can read the card.',
      'Voorlezen werkt niet in deze browser. De schermlezer van je toestel kan de kaart wel voorlezen.',
      'La lecture à voix haute ne fonctionne pas dans ce navigateur. Le lecteur d’écran de votre appareil peut lire la carte.'
    ],
    'voice.noVoice': [
      'No on-device voice for this language. Veto does not read it aloud, because a voice from the internet would send the text away.',
      'Geen stem op dit toestel voor deze taal. Veto leest niet voor, want een stem van het internet zou de tekst wegsturen.',
      'Pas de voix sur cet appareil pour cette langue' + NB + ': Veto ne lit pas à voix haute, car une voix en ligne enverrait le texte ailleurs.'
    ],
    'voice.verdict': ['Veto says: {v}', 'Veto zegt: {v}', 'Veto dit' + NB + ': {v}'],
    'voice.you.pay': ['You pay {v}.', 'Je betaalt {v}.', 'Vous payez {v}.'],
    'voice.more.one': ['And 1 more trick.', 'En nog 1 truc.', 'Et encore 1 piège.'],
    'voice.more.other': ['And {n} more tricks.', 'En nog {n} trucs.', 'Et encore {n} pièges.'],
    'voice.gaps.one': ['1 promise on this page does not match its fine print.', '1 belofte op deze pagina klopt niet met de kleine lettertjes.', '1 promesse sur cette page ne correspond pas aux petits caractères.'],
    'voice.gaps.other': ['{n} promises on this page do not match their fine print.', '{n} beloftes op deze pagina kloppen niet met de kleine lettertjes.', '{n} promesses sur cette page ne correspondent pas aux petits caractères.'],

    // ---------- ask someone ----------
    'askp.button': ['Ask someone', 'Vraag het iemand', 'Demander à quelqu’un'],
    'askp.label': ['Copy a message to send to someone you trust', 'Kopieer een bericht voor iemand die je vertrouwt', 'Copier un message pour une personne de confiance'],
    'askp.msg': [
      'Can you look at this with me before I pay? Veto says: {summary}',
      'Kun je hier samen met mij naar kijken voor ik betaal? Veto zegt: {summary}',
      'Tu peux regarder ça avec moi avant que je paie' + NB + '? Veto dit' + NB + ': {summary}'
    ],
    'askp.page': ['Page: {url}', 'Pagina: {url}', 'Page' + NB + ': {url}'],
    'askp.copied': [
      'Message copied. Paste it in a chat with someone you trust.',
      'Bericht gekopieerd. Plak het in een chat met iemand die je vertrouwt.',
      'Message copié. Collez-le dans une conversation avec une personne de confiance.'
    ],
    'askp.manual': [
      'Copying did not work here. The message is selected below: copy it yourself.',
      'Kopiëren lukte hier niet. Het bericht staat hieronder geselecteerd: kopieer het zelf.',
      'La copie n’a pas fonctionné ici. Le message est sélectionné ci-dessous' + NB + ': copiez-le vous-même.'
    ],
    'askp.field': ['Message to copy', 'Bericht om te kopiëren', 'Message à copier'],

    // ---------- pocket money ----------
    'pocket.weeks.one': [
      'That is {w} week of your pocket money ({pm} a week).',
      'Dat is {w} week zakgeld ({pm} per week).',
      'Ça fait {w} semaine d’argent de poche ({pm} par semaine).'
    ],
    'pocket.weeks.other': [
      'That is {w} weeks of your pocket money ({pm} a week).',
      'Dat is {w} weken zakgeld ({pm} per week).',
      'Ça fait {w} semaines d’argent de poche ({pm} par semaine).'
    ],
    'pocket.less': [
      'That is less than one week of your pocket money ({pm} a week).',
      'Dat is minder dan één week zakgeld ({pm} per week).',
      'Ça fait moins d’une semaine d’argent de poche ({pm} par semaine).'
    ],
    'pocket.label': ['Your pocket money', 'Jouw zakgeld', 'Ton argent de poche'],

    // ---------- report it ----------
    'report.lead': ['Unfair practice?', 'Oneerlijke praktijk?', 'Pratique déloyale' + NB + '?'],
    'report.link': ['Report it to the FOD Economie', 'Meld het bij de FOD Economie', 'Signalez-la au SPF Economie'],
    'report.short': ['Report it', 'Melden', 'Signaler'],
    'report.to': ['Report it to {name}', 'Meld het bij {name}', 'Signalez-la à {name}'],

    // help contacts (Belgium)
    'help.call': ['Call', 'Bel', 'Appelez le'],
    'help.write': ['Forward suspicious messages to', 'Stuur verdachte berichten door naar', 'Transférez les messages suspects à'],
    'help.report': ['Report it at', 'Meld het via', 'Signalez-le sur'],
    'help.childfocus': [
      'Free number for children, young people and parents.',
      'Gratis nummer voor kinderen, jongeren en ouders.',
      'Numéro gratuit pour les enfants, les jeunes et les parents.'
    ],
    'help.safeonweb': [
      'Belgian service for phishing and online fraud.',
      'Belgische dienst rond phishing en onlinefraude.',
      'Service belge contre le phishing et la fraude en ligne.'
    ],
    'help.consumer': [
      'Report misleading shops to the FOD Economie.',
      'Meld misleidende winkels bij de FOD Economie.',
      'Signalez les boutiques trompeuses au SPF Economie.'
    ],

    // screen reader announcements and labels
    // the same count as the card heading: tricks plus promises the fine print contradicts
    'live.found.one': ['Veto found 1 thing on this page.', 'Veto vond 1 ding op deze pagina.', 'Veto a trouvé 1 point sur cette page.'],
    'live.found.other': ['Veto found {n} things on this page.', 'Veto vond {n} dingen op deze pagina.', 'Veto a trouvé {n} points sur cette page.'],
    'live.none': ['Veto found no tricks on this page.', 'Veto vond geen trucs op deze pagina.', 'Veto n’a trouvé aucun piège sur cette page.'],
    'live.paused': ['Veto paused this step.', 'Veto pauzeert deze stap.', 'Veto met cette étape en pause.'],
    'note.gap': ['Fine print says otherwise', 'Kleine lettertjes zeggen iets anders', 'Les petits caractères disent autre chose'],
    'pin.label': ['Trick {n}: {title}', 'Truc {n}: {title}', 'Piège {n}' + NB + ': {title}'],

    // settings
    'settings.title': ['Veto settings', 'Veto-instellingen', 'Réglages de Veto'],
    'settings.veto': ['Veto on', 'Veto aan', 'Veto activé'],
    'settings.lang': ['Language', 'Taal', 'Langue'],
    'settings.bigText': ['Bigger text', 'Grotere tekst', 'Texte plus grand'],
    'settings.calm': ['Calm mode, no motion', 'Rustige modus, geen beweging', 'Mode calme, sans animation'],
    'settings.minor': ['I am under 16', 'Ik ben jonger dan 16', 'J’ai moins de 16 ans'],
    'settings.skipPause': ['Skip the pause', 'Pauze overslaan', 'Passer la pause'],
    'settings.mode': ['What Veto shows', 'Wat Veto toont', 'Ce que Veto affiche'],
    'settings.mode.markup': ['Marks on the page', 'Markeringen op de pagina', 'Marques sur la page'],
    'settings.mode.card': ['Card only', 'Enkel de kaart', 'Carte seulement'],
    'settings.mode.both': ['Marks and card', 'Markeringen en kaart', 'Marques et carte'],
    'settings.theme': ['Theme', 'Thema', 'Thème'],
    'settings.theme.light': ['Light', 'Licht', 'Clair'],
    'settings.theme.dark': ['Dark', 'Donker', 'Sombre'],
    'settings.theme.system': ['Like my device', 'Zoals mijn toestel', 'Comme mon appareil'],

    'lang.en': ['English', 'Engels', 'Anglais'],
    'lang.nl': ['Dutch', 'Nederlands', 'Néerlandais'],
    'lang.fr': ['French', 'Frans', 'Français'],

    // values the engine puts in the Fine-Print X-ray
    'per.month': ['a month', 'per maand', 'par mois'],
    'per.year': ['a year', 'per jaar', 'par an'],
    'per.firstYear': ['for the first year', 'het eerste jaar', 'la première année'],
    'val.today': ['{amount} today', '{amount} vandaag', '{amount} aujourd’hui'],
    'per.week': ['a week', 'per week', 'par semaine'],
    'per.day': ['a day', 'per dag', 'par jour'],
    'per.quarter': ['a quarter', 'per kwartaal', 'par trimestre'],
    'per.4 weeks': ['every 4 weeks', 'per 4 weken', 'toutes les 4 semaines'],
    'every.month': ['Every month', 'Elke maand', 'Chaque mois'],
    'every.year': ['Every year', 'Elk jaar', 'Chaque année'],
    'every.week': ['Every week', 'Elke week', 'Chaque semaine'],
    'every.day': ['Every day', 'Elke dag', 'Chaque jour'],
    'every.quarter': ['Every quarter', 'Elk kwartaal', 'Chaque trimestre'],
    'every.4 weeks': ['Every 4 weeks', 'Om de 4 weken', 'Toutes les 4 semaines'],
    'every.auto-renew': ['Renews by itself', 'Verlengt automatisch', 'Se renouvelle tout seul'],
    'via.phone': ['By phone', 'Telefonisch', 'Par téléphone'],
    'via.email': ['By email', 'Per e-mail', 'Par e-mail'],
    'via.online': ['Online', 'Online', 'En ligne'],
    'via.post': ['By letter', 'Per brief', 'Par courrier'],
    'via.in person': ['In person', 'Ter plaatse', 'En personne'],
    'via.form': ['Contact form', 'Contactformulier', 'Formulaire de contact'],
    'via.chat': ['Chat', 'Chat', 'Chat'],
    'via.login required': ['Only after you log in', 'Pas nadat je inlogt', 'Seulement après connexion'],
    'val.months.one': ['{n} month', '{n} maand', '{n} mois'],
    'val.months.other': ['{n} months', '{n} maanden', '{n} mois'],

    'yes': ['Yes', 'Ja', 'Oui'],
    'no': ['No', 'Nee', 'Non'],

    // in-game currencies used by the fictional scenes
    'unit.shards': ['shards', 'scherven', 'éclats'],
    'unit1.shards': ['shard', 'scherf', 'éclat']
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

  const IDX = { en: 0, nl: 1, fr: 2 };
  const extra = Object.create(null); // keys added at runtime: { key: { en, nl, fr } }

  function norm(lang) {
    const l = String(lang || '').slice(0, 2).toLowerCase();
    return l === 'nl' || l === 'fr' ? l : 'en';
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
      if (Array.isArray(v)) extra[k] = { en: v[0], nl: v[1], fr: v[2] };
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
    const f = fmt('m' + L + cur + (small ? 's' : ''), function () {
      return new Intl.NumberFormat(LOCALES[L], { style: 'currency', currency: cur, minimumFractionDigits: 2, maximumFractionDigits: small ? 4 : 2 });
    });
    if (f) return f.format(a);
    const sym = cur === 'EUR' ? '€' : cur + ' ';
    return sym + a.toFixed(small ? 4 : 2);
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
      t: t, pick: pick, add: add, has: has, money: money, num: num, locale: locale, norm: norm,
      langs: LANGS.slice(),
      keys: function () { return Object.keys(S).concat(Object.keys(extra)); }
    }
  };
});
