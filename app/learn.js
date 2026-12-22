/* Veto showcase: #learn, "Spot the trick".
   A fictional site is shown without Veto. The player marks what looks like a trick, then Reveal
   runs Veto on the same page (sensor -> engine -> markup) and scores found / missed / wrong marks.
   Then: eight trick cards (P1-P8) and a note for teachers. Everything a player reads is in EN, NL
   and FR (app.settings.lang). Nothing is sent. Scores live in memory for this visit only; a running class also keeps its counts in this tab's
   sessionStorage (no names), so a reload can continue it. */
(function (root) {
  'use strict';
  var V = root.Veto = root.Veto || {};
  var doc = root.document;

  /* ------------------------------------------------------------------ text */
  /* the line under the game page about its language (app/scene-en.js), in the view's four languages */
  var PAGE_T = {
    en: { names: { nl: 'Dutch', fr: 'French', de: 'German' }, orig: 'The page is in {x}.', shown: 'Shown in English; the original page is in {x}.', read: 'Read it in English', back: 'Show the original' },
    nl: { names: { nl: 'het Nederlands', fr: 'het Frans', de: 'het Duits' }, orig: 'De pagina is in {x}.', shown: 'In het Engels getoond; de originele pagina is in {x}.', read: 'Lees ze in het Engels', back: 'Toon het origineel' },
    fr: { names: { nl: 'néerlandais', fr: 'français', de: 'allemand' }, orig: 'La page est en {x}.', shown: 'Affichée en anglais ; la page d’origine est en {x}.', read: 'La lire en anglais', back: 'Voir l’original' },
    de: { names: { nl: 'Niederländisch', fr: 'Französisch', de: 'Deutsch' }, orig: 'Die Seite ist auf {x}.', shown: 'Auf Englisch angezeigt; das Original ist auf {x}.', read: 'Auf Englisch lesen', back: 'Original zeigen' }
  };

  var T = {
    en: {
      kicker: 'For teenagers, and anyone who buys online',
      h1: 'Spot the trick',
      lede: 'Shops, games and apps use small tricks to make you pay more, share more or stay longer. Mark what looks like a trick, then see what Veto saw.',
      pickH: 'Pick a site',
      siteLang: { en: 'Site in English', nl: 'Site in Dutch', fr: 'Site in French', de: 'Site in German' },
      played: 'played',
      mission: 'Your mission',
      fictional: 'fictional site',
      modeLabel: 'What a tap does',
      modeMark: 'Mark tricks',
      modeUse: 'Click around',
      helpMark: 'Tap anything that looks like a trick: a button, a price, a timer, a line of text. Tap it again to remove your mark.',
      helpUse: 'The site works as normal now, so you can open menus, tabs and small print. Switch back to mark tricks.',
      marked: function (n) { return n === 1 ? '1 mark' : n + ' marks'; },
      reveal: 'Reveal',
      hint: 'How many?',
      hintN: function (n) { return n === 1 ? 'Veto counts 1 trick you can tap on this page.' : 'Veto counts ' + n + ' tricks you can tap on this page.'; },
      hintZero: 'Veto counts no tricks on this page. Look again at your marks.',
      again: 'Start again',
      next: 'Next site',
      noTarget: 'Nothing to mark there. Try a button, a price, a timer or a line of text.',
      listSum: 'Mark from a list instead (keyboard and screen reader)',
      listHelp: 'Everything on the page you can mark. Hidden parts appear here once you open them in "Click around" mode.',
      yourMark: 'your mark',
      scoreOf: function (f, t, v) { return v === t ? 'You found ' + f + ' of ' + t + '. Veto found ' + v + '.' : 'You found ' + f + ' of the ' + t + ' you can tap. Veto found ' + v + ' in all.'; },
      extraN: function (n) { return 'You also spotted ' + (n === 1 ? '1 more thing' : n + ' more things') + ' worth a look.'; },
      tip: 'Worth a look',
      stacked: function (n) { return 'Veto also saw ' + n + ' of these tricks push at the same moment, right where you pay or agree. Together they push harder.'; },
      decoy: function (o) { return (o.perUnit ? 'A "best value" label on the pack the page picked for you is true per ' + o.one + '. But you' : 'The page picked a pack for you. You') + ' need ' + o.need + ': this pack leaves ' + o.left + ' unused and costs ' + o.more + ' more than the cheapest way (' + o.cheap + ').'; },
      wrongN: function (w) { return w === 1 ? '1 mark on something that was fine' : w + ' marks on things that were fine'; },
      vAll: 'Sharp eyes. You saw everything Veto saw.',
      vAllW: 'All found. Some marks were on honest parts, which is fine: when in doubt, look twice.',
      vNone: 'These tricks are built to be missed. Now you know where to look.',
      vSome: 'Good start. The ones you missed are explained below.',
      honest0: 'Nothing marked, nothing to find. Well judged: this site plays fair, and Veto stayed quiet.',
      honestW: 'This site plays fair: Veto found no tricks. Not every bright button is a trick, and a tool that warns about everything gets ignored.',
      untappable: 'Nothing here to tap, but Veto found something in the page text or the small print:',
      found: 'Found', missed: 'Missed', fine: 'Was fine',
      ask: 'Ask yourself',
      show: 'Show me',
      fineExplain: 'Veto found nothing wrong here.',
      notTappable: 'Veto also found this (nothing to tap)',
      pause: function (s) { return 'On a real page Veto would also pause before paying, for ' + s + ' seconds, and ask you one question. You can still go on; you decide.'; },
      fromScene: 'Veto’s engine did not load here, so these are the site’s own hints.',
      noScenes: 'The fictional sites did not load, so the game is not available. The trick cards below still work.',
      session: function (s, f, t) { return 'This visit: ' + s + (s === 1 ? ' site' : ' sites') + ' played, ' + f + ' of ' + t + ' tricks found. Nothing is saved.'; },
      cardsH: 'Trick cards',
      cardsLede: 'Eight tricks, one question each.',
      prev: 'Previous card', nextC: 'Next card',
      cardOf: function (i, n) { return i + ' of ' + n; },
      inAudit: function (k, n) { return 'Our audit: ' + k + ' of ' + n + ' real sites.'; },
      genericAsk: 'Who gains if I decide right now?',
      trick: 'Trick',
      helpH: 'If something online scares you',
      helpP: 'If someone pushes you to pay fast, to keep a secret or to send photos, it is not your fault and you can stop. Talk to someone you trust.',
      helpCF: 'Child Focus: call 116 000 (free)',
      helpYoung: 'Help line: {name}, call {number}',
      helpFind: 'Helplines for your country: findahelpline.com',
      helpRep: 'Suspicious message? Report it to {name}',
      helpSW: 'Suspicious message? Forward it to suspicious@safeonweb.be',
      teachH: 'For teachers: a 20-minute lesson',
      teach: [
        ['0–5 min', 'Show two trick cards on the board. Ask the class where they have seen them.'],
        ['5–15 min', 'In pairs, on a phone or laptop: play two sites. Mark the tricks, then press Reveal. Which pair found the most? Which had the fewest wrong marks?'],
        ['15–20 min', 'Talk about the questions on the cards. Which one would have helped the last time you bought something online?']
      ],
      teachNote: 'No accounts, no names, nothing sent. In class mode only the counts stay in this tab, so a reload can continue the class; closing the tab removes them. The page makes no network requests. Every site is fictional and uses an .example address. Works in English, Dutch, French and German: change the language in Settings.'
    },
    nl: {
      kicker: 'Voor jongeren, en iedereen die online koopt',
      h1: 'Zie de truc',
      lede: 'Winkels, games en apps gebruiken kleine trucs zodat je meer betaalt, meer deelt of langer blijft. Duid aan wat op een truc lijkt en kijk dan wat Veto zag.',
      pickH: 'Kies een site',
      siteLang: { en: 'Site in het Engels', nl: 'Site in het Nederlands', fr: 'Site in het Frans', de: 'Site in het Duits' },
      played: 'gespeeld',
      mission: 'Je opdracht',
      fictional: 'fictieve site',
      modeLabel: 'Wat een tik doet',
      modeMark: 'Trucs aanduiden',
      modeUse: 'Rondklikken',
      helpMark: 'Tik op alles wat op een truc lijkt: een knop, een prijs, een timer, een zin. Tik nog eens om je markering weg te halen.',
      helpUse: 'De site werkt nu gewoon, dus je kunt menu’s, tabbladen en kleine lettertjes openen. Schakel terug om trucs aan te duiden.',
      marked: function (n) { return n === 1 ? '1 markering' : n + ' markeringen'; },
      reveal: 'Onthul',
      hint: 'Hoeveel?',
      hintN: function (n) { return n === 1 ? 'Veto telt 1 truc waarop je kunt tikken.' : 'Veto telt ' + n + ' trucs waarop je kunt tikken.'; },
      hintZero: 'Veto telt geen enkele truc op deze pagina. Bekijk je markeringen nog eens.',
      again: 'Opnieuw',
      next: 'Volgende site',
      noTarget: 'Daar valt niets aan te duiden. Probeer een knop, een prijs, een timer of een zin.',
      listSum: 'Duid aan via een lijst (toetsenbord en schermlezer)',
      listHelp: 'Alles op de pagina wat je kunt aanduiden. Verborgen delen verschijnen hier zodra je ze opent met "Rondklikken".',
      yourMark: 'jouw markering',
      scoreOf: function (f, t, v) { return v === t ? 'Je vond ' + f + ' van de ' + t + '. Veto vond er ' + v + '.' : 'Je vond ' + f + ' van de ' + t + ' waarop je kunt tikken. Veto vond er ' + v + ' in totaal.'; },
      extraN: function (n) { return 'Je zag ook nog ' + (n === 1 ? '1 ander ding' : n + ' andere dingen') + ' dat het bekijken waard is.'; },
      tip: 'Kijk ook hier',
      stacked: function (n) { return 'Veto zag ook dat ' + n + ' van deze trucs tegelijk duwen, net waar je betaalt of akkoord gaat. Samen duwen ze harder.'; },
      decoy: function (o) { return (o.perUnit ? 'Een label "beste deal" op het pakket dat de pagina voor je koos, klopt per ' + o.one + '. Maar je' : 'De pagina koos een pakket voor je. Je') + ' hebt er ' + o.need + ' nodig: dit pakket laat er ' + o.left + ' ongebruikt en kost ' + o.more + ' meer dan de goedkoopste manier (' + o.cheap + ').'; },
      wrongN: function (w) { return w === 1 ? '1 markering op iets dat in orde was' : w + ' markeringen op dingen die in orde waren'; },
      vAll: 'Scherp gezien. Je zag alles wat Veto zag.',
      vAllW: 'Alles gevonden. Een paar markeringen stonden op eerlijke delen, en dat mag: bij twijfel kijk je twee keer.',
      vNone: 'Deze trucs zijn gemaakt om gemist te worden. Nu weet je waar je moet kijken.',
      vSome: 'Goed begin. Wat je miste, staat hieronder uitgelegd.',
      honest0: 'Niets aangeduid, niets te vinden. Goed gezien: deze site speelt eerlijk en Veto bleef stil.',
      honestW: 'Deze site speelt eerlijk: Veto vond geen trucs. Niet elke opvallende knop is een truc, en een hulpmiddel dat overal voor waarschuwt, negeer je snel.',
      untappable: 'Niets om op te tikken, maar Veto vond wel iets in de tekst of de kleine lettertjes:',
      found: 'Gevonden', missed: 'Gemist', fine: 'Was in orde',
      ask: 'Vraag jezelf af',
      show: 'Toon',
      fineExplain: 'Veto vond hier niets mis.',
      notTappable: 'Veto vond ook dit (niets om op te tikken)',
      pause: function (s) { return 'Op een echte pagina zou Veto ook pauzeren voor je betaalt, ' + s + ' seconden lang, en je één vraag stellen. Je kunt daarna gewoon verder; jij beslist.'; },
      fromScene: 'De motor van Veto laadde hier niet, dus dit zijn de eigen hints van de site.',
      noScenes: 'De fictieve sites zijn niet geladen, dus het spel werkt niet. De trukaartjes hieronder werken wel.',
      session: function (s, f, t) { return 'Dit bezoek: ' + s + (s === 1 ? ' site' : ' sites') + ' gespeeld, ' + f + ' van de ' + t + ' trucs gevonden. Er wordt niets bewaard.'; },
      cardsH: 'Trukaartjes',
      cardsLede: 'Acht trucs, telkens één vraag.',
      prev: 'Vorig kaartje', nextC: 'Volgend kaartje',
      cardOf: function (i, n) { return i + ' van ' + n; },
      inAudit: function (k, n) { return 'Onze audit: ' + k + ' van ' + n + ' echte sites.'; },
      genericAsk: 'Wie wint erbij als ik nu meteen beslis?',
      trick: 'Truc',
      helpH: 'Als iets online je bang maakt',
      helpP: 'Als iemand je opjaagt om snel te betalen, iets geheim te houden of foto’s te sturen, is dat niet jouw schuld en mag je stoppen. Praat erover met iemand die je vertrouwt.',
      helpCF: 'Child Focus: bel 116 000 (gratis)',
      helpYoung: 'Hulplijn: {name}, bel {number}',
      helpFind: 'Hulplijnen voor jouw land: findahelpline.com',
      helpRep: 'Verdacht bericht? Meld het bij {name}',
      helpSW: 'Verdacht bericht? Stuur het door naar suspicious@safeonweb.be',
      teachH: 'Voor leerkrachten: een les van 20 minuten',
      teach: [
        ['0–5 min', 'Toon twee trukaartjes op het bord. Vraag de klas waar ze die al zagen.'],
        ['5–15 min', 'In duo’s, op een gsm of laptop: speel twee sites. Duid de trucs aan en druk op Onthul. Welk duo vond er het meest? Wie had de minste foute markeringen?'],
        ['15–20 min', 'Bespreek de vragen op de kaartjes. Welke had je geholpen de laatste keer dat je iets online kocht?']
      ],
      teachNote: 'Geen accounts, geen namen, niets verstuurd. In de klasmodus blijven alleen de aantallen in dit tabblad, zodat je na herladen verder kunt; sluit je het tabblad, dan zijn ze weg. De pagina maakt geen netwerkverbindingen. Elke site is fictief en gebruikt een .example-adres. Werkt in het Nederlands, Frans, Engels en Duits: kies de taal bij Settings.'
    },
    fr: {
      kicker: 'Pour les ados, et pour tous ceux qui achètent en ligne',
      h1: 'Repère l’astuce',
      lede: 'Boutiques, jeux et applis utilisent de petites astuces pour te faire payer plus, partager plus ou rester plus longtemps. Marque ce qui ressemble à un piège, puis regarde ce que Veto a vu.',
      pickH: 'Choisis un site',
      siteLang: { en: 'Site en anglais', nl: 'Site en néerlandais', fr: 'Site en français', de: 'Site en allemand' },
      played: 'joué',
      mission: 'Ta mission',
      fictional: 'site fictif',
      modeLabel: 'Ce que fait un tap',
      modeMark: 'Marquer les pièges',
      modeUse: 'Naviguer',
      helpMark: 'Tape sur tout ce qui ressemble à un piège : un bouton, un prix, un compte à rebours, une phrase. Tape encore pour enlever ta marque.',
      helpUse: 'Le site fonctionne normalement : tu peux ouvrir les menus, les onglets et les petits caractères. Reviens ensuite au marquage.',
      marked: function (n) { return n === 1 ? '1 marque' : n + ' marques'; },
      reveal: 'Révéler',
      hint: 'Combien ?',
      hintN: function (n) { return n === 1 ? 'Veto compte 1 piège sur lequel tu peux taper.' : 'Veto compte ' + n + ' pièges sur lesquels tu peux taper.'; },
      hintZero: 'Veto ne compte aucun piège sur cette page. Regarde encore tes marques.',
      again: 'Recommencer',
      next: 'Site suivant',
      noTarget: 'Rien à marquer ici. Essaie un bouton, un prix, un compte à rebours ou une phrase.',
      listSum: 'Marquer depuis une liste (clavier et lecteur d’écran)',
      listHelp: 'Tout ce que tu peux marquer sur la page. Les parties cachées apparaissent ici quand tu les ouvres en mode « Naviguer ».',
      yourMark: 'ta marque',
      scoreOf: function (f, t, v) { return v === t ? 'Tu en as trouvé ' + f + ' sur ' + t + '. Veto en a trouvé ' + v + '.' : 'Tu en as trouvé ' + f + ' sur les ' + t + ' que tu peux taper. Veto en a trouvé ' + v + ' en tout.'; },
      extraN: function (n) { return 'Tu as aussi repéré ' + (n === 1 ? '1 autre chose' : n + ' autres choses') + ' à regarder de près.'; },
      tip: 'À regarder',
      stacked: function (n) { return 'Veto a aussi vu que ' + n + ' de ces pièges poussent en même temps, juste là où tu paies ou acceptes. Ensemble, ils poussent plus fort.'; },
      decoy: function (o) { return (o.perUnit ? 'Une étiquette « meilleure offre » sur le pack choisi pour toi est vraie par ' + o.one + '. Mais il' : 'La page a choisi un pack pour toi. Il') + ' t’en faut ' + o.need + ' : ce pack en laisse ' + o.left + ' inutilisés et coûte ' + o.more + ' de plus que la solution la moins chère (' + o.cheap + ').'; },
      wrongN: function (w) { return w === 1 ? '1 marque sur quelque chose de correct' : w + ' marques sur des choses correctes'; },
      vAll: 'Bien vu. Tu as tout repéré, comme Veto.',
      vAllW: 'Tout trouvé. Quelques marques étaient sur des parties honnêtes, ce n’est pas grave : dans le doute, on regarde deux fois.',
      vNone: 'Ces pièges sont faits pour passer inaperçus. Maintenant, tu sais où regarder.',
      vSome: 'Bon début. Ce que tu as raté est expliqué ci-dessous.',
      honest0: 'Rien marqué, rien à trouver. Bien jugé : ce site est honnête et Veto est resté silencieux.',
      honestW: 'Ce site est honnête : Veto n’a trouvé aucun piège. Un bouton voyant n’est pas toujours un piège, et un outil qui alerte pour tout finit ignoré.',
      untappable: 'Rien à taper, mais Veto a trouvé quelque chose dans le texte ou les petits caractères :',
      found: 'Trouvé', missed: 'Raté', fine: 'Était correct',
      ask: 'Demande-toi',
      show: 'Montrer',
      fineExplain: 'Veto n’a rien trouvé d’anormal ici.',
      notTappable: 'Veto a aussi trouvé ceci (rien à taper)',
      pause: function (s) { return 'Sur une vraie page, Veto ferait aussi une pause avant le paiement, pendant ' + s + ' secondes, et te poserait une question. Tu peux continuer ensuite : c’est toi qui décides.'; },
      fromScene: 'Le moteur de Veto ne s’est pas chargé ici : ce sont les indices du site lui-même.',
      noScenes: 'Les sites fictifs ne se sont pas chargés, le jeu n’est donc pas disponible. Les cartes ci-dessous fonctionnent.',
      session: function (s, f, t) { return 'Cette visite : ' + s + ' ' + (s === 1 ? 'site joué' : 'sites joués') + ', ' + f + ' pièges trouvés sur ' + t + '. Rien n’est enregistré.'; },
      cardsH: 'Cartes pièges',
      cardsLede: 'Huit pièges, une question chacun.',
      prev: 'Carte précédente', nextC: 'Carte suivante',
      cardOf: function (i, n) { return i + ' sur ' + n; },
      inAudit: function (k, n) { return 'Notre audit : ' + k + ' sur ' + n + ' vrais sites.'; },
      genericAsk: 'Qui y gagne si je décide tout de suite ?',
      trick: 'Piège',
      helpH: 'Si quelque chose en ligne te fait peur',
      helpP: 'Si quelqu’un te pousse à payer vite, à garder un secret ou à envoyer des photos, ce n’est pas ta faute et tu peux arrêter. Parles-en à quelqu’un de confiance.',
      helpCF: 'Child Focus : appelle le 116 000 (gratuit)',
      helpYoung: 'Ligne d’aide : {name}, appelle le {number}',
      helpFind: 'Lignes d’aide pour ton pays : findahelpline.com',
      helpRep: 'Message suspect ? Signale-le à {name}',
      helpSW: 'Message suspect ? Transfère-le à suspicious@safeonweb.be',
      teachH: 'Pour les enseignants : une leçon de 20 minutes',
      teach: [
        ['0–5 min', 'Montrez deux cartes au tableau. Demandez à la classe où elle les a déjà vues.'],
        ['5–15 min', 'Par deux, sur un smartphone ou un portable : jouez deux sites. Marquez les pièges, puis appuyez sur Révéler. Quel duo en a trouvé le plus ? Lequel a fait le moins d’erreurs ?'],
        ['15–20 min', 'Discutez des questions des cartes. Laquelle vous aurait aidés la dernière fois que vous avez acheté en ligne ?']
      ],
      teachNote: 'Pas de compte, pas de nom, rien d’envoyé. En mode classe, seuls les nombres restent dans cet onglet, pour reprendre après un rechargement ; ils disparaissent à la fermeture de l’onglet. La page ne fait aucune requête réseau. Tous les sites sont fictifs et utilisent une adresse .example. Fonctionne en français, néerlandais, anglais et allemand : changez la langue dans Settings.'
    },
    de: {
      kicker: 'Für Jugendliche und alle, die online einkaufen',
      h1: 'Erkenne den Trick',
      lede: 'Shops, Spiele und Apps nutzen kleine Tricks, damit du mehr zahlst, mehr teilst oder länger bleibst. Markiere, was nach einem Trick aussieht, und sieh dann, was Veto gesehen hat.',
      pickH: 'Wähle eine Seite',
      siteLang: { en: 'Seite auf Englisch', nl: 'Seite auf Niederländisch', fr: 'Seite auf Französisch', de: 'Seite auf Deutsch' },
      played: 'gespielt',
      mission: 'Dein Auftrag',
      fictional: 'erfundene Seite',
      modeLabel: 'Was ein Tippen macht',
      modeMark: 'Tricks markieren',
      modeUse: 'Herumklicken',
      helpMark: 'Tippe auf alles, was nach einem Trick aussieht: einen Button, einen Preis, einen Timer, eine Textzeile. Tippe noch einmal, um deine Markierung zu entfernen.',
      helpUse: 'Die Seite funktioniert jetzt ganz normal, du kannst Menüs, Tabs und das Kleingedruckte öffnen. Wechsle zurück zum Markieren.',
      marked: function (n) { return n === 1 ? '1 Markierung' : n + ' Markierungen'; },
      reveal: 'Auflösen',
      hint: 'Wie viele?',
      hintN: function (n) { return n === 1 ? 'Veto zählt 1 Trick, auf den du auf dieser Seite tippen kannst.' : 'Veto zählt ' + n + ' Tricks, auf die du auf dieser Seite tippen kannst.'; },
      hintZero: 'Veto zählt auf dieser Seite keine Tricks. Sieh dir deine Markierungen noch einmal an.',
      again: 'Noch einmal von vorn',
      next: 'Nächste Seite',
      noTarget: 'Dort gibt es nichts zu markieren. Probier einen Button, einen Preis, einen Timer oder eine Textzeile.',
      listSum: 'Stattdessen aus einer Liste markieren (Tastatur und Screenreader)',
      listHelp: 'Alles auf der Seite, was du markieren kannst. Versteckte Teile erscheinen hier, sobald du sie im Modus „Herumklicken“ öffnest.',
      yourMark: 'deine Markierung',
      scoreOf: function (f, t, v) { return v === t ? 'Du hast ' + f + ' von ' + t + ' gefunden. Veto hat ' + v + ' gefunden.' : 'Du hast ' + f + ' von den ' + t + ' gefunden, auf die man tippen kann. Veto hat insgesamt ' + v + ' gefunden.'; },
      extraN: function (n) { return 'Du hast außerdem ' + (n === 1 ? '1 weitere Sache' : n + ' weitere Dinge') + ' entdeckt, die einen Blick wert sind.'; },
      tip: 'Einen Blick wert',
      stacked: function (n) { return 'Veto hat außerdem gesehen, wie ' + n + ' dieser Tricks im selben Moment drücken, genau dort, wo du zahlst oder zustimmst. Zusammen drücken sie stärker.'; },
      decoy: function (o) { return (o.perUnit ? 'Ein „Bestpreis“-Hinweis am Paket, das die Seite für dich gewählt hat, stimmt pro ' + o.one + '. Aber du' : 'Die Seite hat ein Paket für dich gewählt. Du') + ' brauchst ' + o.need + ': Dieses Paket lässt ' + o.left + ' ungenutzt und kostet ' + o.more + ' mehr als der günstigste Weg (' + o.cheap + ').'; },
      wrongN: function (w) { return w === 1 ? '1 Markierung bei etwas, das in Ordnung war' : w + ' Markierungen bei Dingen, die in Ordnung waren'; },
      vAll: 'Scharfe Augen. Du hast alles gesehen, was Veto gesehen hat.',
      vAllW: 'Alles gefunden. Einige Markierungen lagen auf ehrlichen Teilen, das ist in Ordnung: Im Zweifel sieh zweimal hin.',
      vNone: 'Diese Tricks sind so gebaut, dass man sie übersieht. Jetzt weißt du, wo du hinschauen musst.',
      vSome: 'Guter Anfang. Die, die du verpasst hast, werden unten erklärt.',
      honest0: 'Nichts markiert, nichts zu finden. Gut eingeschätzt: Diese Seite spielt fair, und Veto blieb ruhig.',
      honestW: 'Diese Seite spielt fair: Veto hat keine Tricks gefunden. Nicht jeder bunte Button ist ein Trick, und ein Werkzeug, das vor allem warnt, wird ignoriert.',
      untappable: 'Hier gibt es nichts zum Antippen, aber Veto hat etwas im Seitentext oder im Kleingedruckten gefunden:',
      found: 'Gefunden', missed: 'Verpasst', fine: 'War in Ordnung',
      ask: 'Frag dich',
      show: 'Zeig es mir',
      fineExplain: 'Veto hat hier nichts Auffälliges gefunden.',
      notTappable: 'Das hat Veto auch gefunden (nichts zum Antippen)',
      pause: function (s) { return 'Auf einer echten Seite würde Veto vor dem Bezahlen auch ' + s + ' Sekunden pausieren und dir eine Frage stellen. Du kannst trotzdem weitermachen; du entscheidest.'; },
      fromScene: 'Die Engine von Veto wurde hier nicht geladen, deshalb sind das die eigenen Hinweise der Seite.',
      noScenes: 'Die erfundenen Seiten wurden nicht geladen, deshalb ist das Spiel nicht verfügbar. Die Trick-Karten unten funktionieren trotzdem.',
      session: function (s, f, t) { return 'Dieser Besuch: ' + s + (s === 1 ? ' Seite' : ' Seiten') + ' gespielt, ' + f + ' von ' + t + ' Tricks gefunden. Es wird nichts gespeichert.'; },
      cardsH: 'Trick-Karten',
      cardsLede: 'Acht Tricks, je eine Frage.',
      prev: 'Vorherige Karte', nextC: 'Nächste Karte',
      cardOf: function (i, n) { return i + ' von ' + n; },
      inAudit: function (k, n) { return 'Unser Audit: ' + k + ' von ' + n + ' echten Seiten.'; },
      genericAsk: 'Wer profitiert, wenn ich mich jetzt entscheide?',
      trick: 'Trick',
      helpH: 'Wenn dir etwas im Netz Angst macht',
      helpP: 'Wenn dich jemand drängt, schnell zu zahlen, ein Geheimnis zu behalten oder Fotos zu schicken, ist das nicht deine Schuld, und du kannst aufhören. Sprich mit jemandem, dem du vertraust.',
      helpCF: 'Child Focus: Ruf die 116 000 an (kostenlos)',
      helpYoung: 'Hilfetelefon: {name}, ruf {number} an',
      helpFind: 'Hilfetelefone für dein Land: findahelpline.com',
      helpYT: 'Telefonhilfe Ostbelgien: Ruf die 108 an (kostenlos)',
      helpRep: 'Verdächtige Nachricht? Melde sie bei {name}',
      helpSW: 'Verdächtige Nachricht? Leite sie an suspicious@safeonweb.be weiter',
      teachH: 'Für Lehrkräfte: eine Lektion von 20 Minuten',
      teach: [
        ['0–5 Min.', 'Zeig zwei Trick-Karten an der Tafel. Frag die Klasse, wo sie die schon gesehen hat.'],
        ['5–15 Min.', 'Zu zweit, am Handy oder Laptop: Spielt zwei Seiten. Markiert die Tricks und drückt dann auf Auflösen. Welches Paar hat die meisten gefunden? Welches hatte die wenigsten falschen Markierungen?'],
        ['15–20 Min.', 'Sprecht über die Fragen auf den Karten. Welche hätte dir beim letzten Online-Kauf geholfen?']
      ],
      teachNote: 'Keine Konten, keine Namen, nichts wird gesendet. Im Klassenmodus bleiben nur die Zahlen in diesem Tab, damit es nach dem Neuladen weitergeht; beim Schließen des Tabs sind sie weg. Die Seite stellt keine Netzwerkanfragen. Jede Seite ist erfunden und nutzt eine .example-Adresse. Funktioniert auf Englisch, Niederländisch, Französisch und Deutsch: Ändere die Sprache in den Einstellungen.'
    }
  };

  /* ------------------------------------------------------- the trick cards */
  var CARDS = [
    { id: 'P1',
      name: { en: 'Fake hurry', nl: 'Valse haast', fr: 'Fausse urgence', de: 'Falsche Eile' },
      plain: {
        en: 'A timer or an “only 2 left” makes you feel you must decide now. Often the clock starts again when you reload the page.',
        nl: 'Een timer of “nog maar 2 over” geeft je het gevoel dat je nu moet beslissen. Vaak begint de klok opnieuw als je de pagina herlaadt.',
        fr: 'Un compte à rebours ou « plus que 2 » te donne l’impression de devoir décider tout de suite. Souvent, il repart à zéro quand tu recharges la page.',
        de: 'Ein Timer oder „nur noch 2“ gibt dir das Gefühl, sofort entscheiden zu müssen. Oft startet die Uhr neu, wenn du die Seite neu lädst.' },
      ask: { en: 'What happens if I wait until tomorrow?', nl: 'Wat gebeurt er als ik tot morgen wacht?', fr: 'Que se passe-t-il si j’attends demain ?', de: 'Was passiert, wenn ich bis morgen warte?' } },
    { id: 'P2',
      name: { en: 'Sneaky extras', nl: 'Stiekeme extra’s', fr: 'Options en douce', de: 'Heimliche Extras' },
      plain: {
        en: 'Insurance or “priority” is already ticked for you, or a fee only shows up at the very last step.',
        nl: 'Een verzekering of “voorrang” staat al voor je aangevinkt, of er duikt pas bij de allerlaatste stap een kost op.',
        fr: 'Une assurance ou une option « prioritaire » est déjà cochée pour toi, ou des frais n’apparaissent qu’à la toute dernière étape.',
        de: 'Eine Versicherung oder „Priorität“ ist schon für dich angekreuzt, oder eine Gebühr taucht erst im allerletzten Schritt auf.' },
      ask: { en: 'What is the total, and did I choose every line on it?', nl: 'Wat is het totaal, en koos ik zelf elke regel?', fr: 'Quel est le total, et ai-je choisi chaque ligne moi-même ?', de: 'Wie hoch ist die Summe, und habe ich jede Zeile selbst gewählt?' } },
    { id: 'P3',
      name: { en: 'The hidden no', nl: 'Het verstopte nee', fr: 'Le non caché', de: 'Das versteckte Nein' },
      plain: {
        en: 'Yes is a big bright button. No is small grey text, takes extra clicks, or tries to make you feel bad: “No thanks, I like paying more.”',
        nl: 'Ja is een grote felle knop. Nee is een klein grijs tekstje, kost extra klikken of geeft je een schuldgevoel: “Nee, ik betaal liever meer.”',
        fr: 'Oui est un grand bouton coloré. Non est un petit lien gris, demande plus de clics ou essaie de te culpabiliser : « Non merci, je préfère payer plus. »',
        de: 'Ja ist ein großer, bunter Button. Nein ist ein kleiner grauer Text, kostet zusätzliche Klicks oder macht dir ein schlechtes Gewissen: „Nein danke, ich zahle gern mehr.“' },
      ask: { en: 'Where is the button for no, and why is it harder to find?', nl: 'Waar is de knop voor nee, en waarom is die moeilijker te vinden?', fr: 'Où est le bouton pour dire non, et pourquoi est-il plus dur à trouver ?', de: 'Wo ist der Button für Nein, und warum ist er schwerer zu finden?' } },
    { id: 'P4',
      name: { en: 'Play money', nl: 'Speelgeld', fr: 'L’argent de jeu', de: 'Spielgeld' },
      plain: {
        en: 'Prices in gems or coins hide the euro amount. The packs never match the price, so you buy more than you need and coins are left over.',
        nl: 'Prijzen in gems of munten verbergen het bedrag in euro. De pakketten passen nooit precies, dus je koopt meer dan nodig en houdt munten over.',
        fr: 'Les prix en gemmes ou en pièces cachent le montant en euros. Les packs ne tombent jamais juste : tu achètes plus que nécessaire et il te reste des pièces.',
        de: 'Preise in Edelsteinen oder Münzen verstecken den Betrag in Euro. Die Pakete passen nie genau, also kaufst du mehr als nötig und behältst Münzen übrig.' },
      ask: { en: 'How much is this in euro, and what is left over?', nl: 'Hoeveel is dit in euro, en wat blijft er over?', fr: 'Combien ça coûte en euros, et que reste-t-il ?', de: 'Wie viel sind das in Euro, und was bleibt übrig?' } },
    { id: 'P5',
      name: { en: 'Easy in, hard out', nl: 'Makkelijk in, moeilijk uit', fr: 'Facile d’entrer, dur de sortir', de: 'Leicht rein, schwer raus' },
      plain: {
        en: 'Signing up takes one click. Stopping takes a phone call, many screens, or a minimum term hidden behind an asterisk.',
        nl: 'Inschrijven is één klik. Stoppen vraagt een telefoontje, veel schermen of een minimale looptijd achter een sterretje.',
        fr: 'S’abonner prend un clic. Arrêter demande un appel, plein d’écrans ou une durée minimale cachée derrière un astérisque.',
        de: 'Anmelden ist ein Klick. Aufhören verlangt einen Anruf, viele Bildschirme oder eine Mindestlaufzeit hinter einem Sternchen.' },
      ask: { en: 'How do I stop this, and from when am I allowed to?', nl: 'Hoe stop ik hiermee, en vanaf wanneer mag dat?', fr: 'Comment j’arrête, et à partir de quand ai-je le droit ?', de: 'Wie höre ich auf, und ab wann darf ich das?' } },
    { id: 'P6',
      name: { en: 'The loop with no exit', nl: 'De lus zonder uitgang', fr: 'La boucle sans sortie', de: 'Die Schleife ohne Ausgang' },
      plain: {
        en: 'Streaks, autoplay and endless feeds keep you there, and there is no simple switch to turn them off.',
        nl: 'Streaks, autoplay en eindeloze feeds houden je vast, en er is geen eenvoudige knop om ze uit te zetten.',
        fr: 'Les séries (streaks), la lecture automatique et les fils sans fin te retiennent, sans bouton simple pour les couper.',
        de: 'Serien (Streaks), Autoplay und endlose Feeds halten dich fest, und es gibt keinen einfachen Schalter, um sie auszustellen.' },
      ask: { en: 'Am I still here because I want to be?', nl: 'Ben ik hier nog omdat ik dat zelf wil?', fr: 'Est-ce que je suis encore là parce que je le veux ?', de: 'Bin ich noch hier, weil ich es selbst will?' } },
    { id: 'P7',
      name: { en: 'Who is talking?', nl: 'Wie praat er?', fr: 'Qui te parle ?', de: 'Wer spricht da?' },
      plain: {
        en: 'A friendly “coach” or “support agent” is really a bot, or there is no way at all to reach a person.',
        nl: 'Een vriendelijke “coach” of “medewerker” is eigenlijk een bot, of je kunt nergens een echt mens bereiken.',
        fr: 'Un « coach » ou un « conseiller » sympa est en fait un robot, ou il n’y a aucun moyen de joindre une vraie personne.',
        de: 'Ein freundlicher „Coach“ oder „Berater“ ist in Wirklichkeit ein Bot, oder man kommt gar nicht an einen echten Menschen heran.' },
      ask: { en: 'Is this a person, and how do I reach a real one?', nl: 'Is dit een mens, en hoe bereik ik een echte?', fr: 'Est-ce une personne, et comment joindre un vrai humain ?', de: 'Ist das ein Mensch, und wie erreiche ich einen echten?' } },
    { id: 'P8',
      name: { en: 'Pressure pile-up', nl: 'Druk op druk', fr: 'La pression empilée', de: 'Druck auf Druck' },
      plain: {
        en: 'A timer, “3 left” and “12 people are looking” all at once, right next to the pay button. Each one alone is small; together they rush you.',
        nl: 'Een timer, “nog 3” en “12 mensen kijken” tegelijk, vlak naast de betaalknop. Apart zijn ze klein, samen jagen ze je op.',
        fr: 'Un compte à rebours, « plus que 3 » et « 12 personnes regardent » en même temps, juste à côté du bouton payer. Seul, chacun est petit ; ensemble, ils te pressent.',
        de: 'Ein Timer, „nur noch 3“ und „12 Leute schauen gerade“ gleichzeitig, direkt neben dem Bezahlen-Button. Einzeln ist jedes klein; zusammen hetzen sie dich.' },
      ask: { en: 'Would I still buy this if the page were quiet?', nl: 'Zou ik dit ook kopen als de pagina rustig was?', fr: 'Est-ce que j’achèterais encore si la page était calme ?', de: 'Würde ich das auch kaufen, wenn die Seite ruhig wäre?' } }
  ];

  // Small drawings, one per trick. Strokes in currentColor, highlighter yellow for "look here",
  // red for "this costs you". Language-neutral on purpose (numbers and shapes only).
  var S = 'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" focusable="false" aria-hidden="true"';
  var ILL = {
    P1: '<svg ' + S + '><rect class="mk" x="34" y="34" width="116" height="56" rx="10"/><text class="tb" x="92" y="72" text-anchor="middle">09:59</text>' +
        '<path d="M160 30a20 20 0 1 1-17-9"/><path d="M137 14l6 7-8 4"/><path class="rd" d="M40 104h104" stroke-dasharray="3 6"/></svg>',
    P2: '<svg ' + S + '><rect x="26" y="14" width="18" height="18" rx="4"/><path d="M54 23h70"/>' +
        '<rect class="mk" x="26" y="44" width="18" height="18" rx="4"/><path d="M30 53l4 4 7-8"/><path d="M54 53h58"/><text class="ts rdf" x="176" y="58" text-anchor="end">+€9.90</text>' +
        '<path d="M26 80h150" stroke-dasharray="2 5"/><path d="M26 100h40"/><text class="ts rdf" x="176" y="105" text-anchor="end">+€4.50</text></svg>',
    P3: '<svg ' + S + '><rect class="ink" x="26" y="24" width="148" height="44" rx="22"/><path class="inv" d="M86 46l9 9 18-19"/>' +
        '<path class="mu" d="M84 96h32" stroke-width="1.5"/><path class="mu" d="M84 100h32" stroke-width="1" opacity=".5"/></svg>',
    P4: '<svg ' + S + '><ellipse class="mk" cx="62" cy="94" rx="32" ry="10"/><ellipse class="mk" cx="62" cy="80" rx="32" ry="10"/><ellipse class="mk" cx="62" cy="66" rx="32" ry="10"/><ellipse class="mk" cx="62" cy="52" rx="32" ry="10"/>' +
        '<text class="ts" x="62" y="40" text-anchor="middle">1,800</text><text class="tb rdf" x="150" y="76" text-anchor="middle">€?</text></svg>',
    P5: '<svg ' + S + '><rect x="84" y="18" width="34" height="86" rx="3"/><path d="M12 62h62"/><path d="M66 54l9 8-9 8"/>' +
        '<path class="rd" d="M118 62h10V30h12v66h12V40h12v40h12v-22h8"/><path class="rd" d="M182 52l6 6-7 5"/></svg>',
    P6: '<svg ' + S + '><path d="M100 60c-14-26-52-26-52 0s38 26 52 0 52-26 52 0-38 26-52 0z"/><path d="M140 41l10-4-1 11"/>' +
        '<rect class="mk" x="148" y="80" width="38" height="28" rx="6"/><text class="ts" x="167" y="100" text-anchor="middle">41</text></svg>',
    P7: '<svg ' + S + '><path d="M18 22h96a10 10 0 0 1 10 10v28a10 10 0 0 1-10 10H50l-16 14V70H18A10 10 0 0 1 8 60V32a10 10 0 0 1 10-10z"/>' +
        '<circle cx="46" cy="46" r="3" class="dot"/><circle cx="66" cy="46" r="3" class="dot"/><circle cx="86" cy="46" r="3" class="dot"/>' +
        '<rect x="136" y="52" width="46" height="40" rx="8" stroke-dasharray="4 5"/><path d="M159 52V40" stroke-dasharray="3 4"/><circle cx="159" cy="36" r="3"/><path d="M151 70v4M167 70v4"/></svg>',
    P8: '<svg ' + S + '><rect class="mk" x="22" y="14" width="56" height="30" rx="6" transform="rotate(-6 50 29)"/><circle cx="40" cy="29" r="7"/><path d="M40 25v4l3 2"/><text class="tx" x="62" y="35" text-anchor="middle">9:59</text>' +
        '<rect class="mk" x="74" y="20" width="48" height="30" rx="6" transform="rotate(4 98 35)"/><text class="tx" x="98" y="41" text-anchor="middle">×3</text>' +
        '<rect class="mk" x="118" y="12" width="60" height="30" rx="6" transform="rotate(-3 148 27)"/><path d="M128 27c4-6 12-6 16 0-4 6-12 6-16 0z"/><text class="tx" x="162" y="33" text-anchor="middle">12</text>' +
        '<rect class="ink" x="44" y="70" width="112" height="36" rx="18"/><text class="tb inv-t" x="100" y="96" text-anchor="middle">€</text></svg>'
  };

  /* ------------------------------------------- class mode + teacher notes */
  // Class mode: two rounds on two different sites, no hints, a reveal in between, and an anonymous
  // result line at the end. For a 20-minute lesson or the mini user test in docs/user-test/.
  var TC = {
    en: {
      viewLabel: 'How to play',
      free: 'Free play',
      resume: 'Continue class {code}',
      skipSite: 'Skip the site',
      cls: 'Class mode',
      clsH: 'Class mode',
      clsLede: 'Two rounds on two different sites, without hints. In between, Veto shows what you missed. At the end you get an anonymous result line. Nothing is sent; only the counts stay in this tab.',
      code: 'Session code',
      codeNote: 'Random words made on this device. Note it down if you might want your result removed later.',
      newCode: 'New code',
      siteX: 'Site X', siteY: 'Site Y',
      order: 'Order',
      orderA: function (x, y) { return 'A: ' + x + ' first'; },
      orderB: function (x, y) { return 'B: ' + y + ' first'; },
      orderHelp: 'Your teacher or test leader tells you A or B, so that half the group starts on each site.',
      same: 'Pick two different sites.',
      confPre: 'Before you start: how sure are you that you can spot a trick on a shopping or game page?',
      confPost: 'And now: how sure are you that you can spot a trick on a shopping or game page?',
      conf: ['not sure at all', '', '', '', 'very sure'],
      optional: 'optional',
      wouldUse: 'Would you use a tool like Veto when you shop or play online?',
      yes: 'Yes', maybe: 'Maybe', no: 'No',
      start1: 'Start round 1',
      start2: 'Start round 2',
      roundOf: function (r) { return 'Round ' + r + ' of 2'; },
      noHints: 'No hints in this round. Tap what looks like a trick. Press "Done: reveal" when you are ready.',
      revealDone: 'Done: reveal',
      after1: 'Round 1 done. Read what Veto found and what you missed. Then play a different site, again without hints.',
      finalH: 'Both rounds done',
      lineH: 'Your result line',
      lineNote: 'Only counts, times, your answers above and the random code. No name, nothing about your device. Copy it only if your teacher or test leader asks for it.',
      copy: 'Copy the line',
      copied: 'Copied.',
      copyFail: 'Copying did not work here. The line is selected: copy it by hand.',
      end: 'End session',
      endNote: 'Ending clears the code and both rounds from this screen.',
      round: 'Round', site: 'Site', time: 'Time',
      found: 'found', missed: 'missed', wrong: 'wrong marks',
      sec: function (s) { var m = Math.floor(s / 60), r = s % 60; return (m ? m + ' min ' : '') + r + ' s'; },
      cols: 'Columns, for the spreadsheet'
    },
    nl: {
      viewLabel: 'Hoe speel je',
      free: 'Vrij spelen',
      resume: 'Klas {code} voortzetten',
      skipSite: 'Sla de site over',
      cls: 'Klasmodus',
      clsH: 'Klasmodus',
      clsLede: 'Twee rondes op twee verschillende sites, zonder hints. Daartussen toont Veto wat je miste. Op het einde krijg je een anonieme resultaatregel. Er wordt niets verstuurd; alleen de aantallen blijven in dit tabblad.',
      code: 'Sessiecode',
      codeNote: 'Willekeurige woorden, gemaakt op dit toestel. Schrijf ze op als je je resultaat later misschien wilt laten schrappen.',
      newCode: 'Nieuwe code',
      siteX: 'Site X', siteY: 'Site Y',
      order: 'Volgorde',
      orderA: function (x, y) { return 'A: eerst ' + x; },
      orderB: function (x, y) { return 'B: eerst ' + y; },
      orderHelp: 'Je leerkracht of testleider zegt je A of B, zodat de helft van de groep op elke site begint.',
      same: 'Kies twee verschillende sites.',
      confPre: 'Voor je begint: hoe zeker ben je dat je een truc herkent op een winkel- of gamepagina?',
      confPost: 'En nu: hoe zeker ben je dat je een truc herkent op een winkel- of gamepagina?',
      conf: ['helemaal niet zeker', '', '', '', 'heel zeker'],
      optional: 'niet verplicht',
      wouldUse: 'Zou je een hulpmiddel zoals Veto gebruiken als je online winkelt of speelt?',
      yes: 'Ja', maybe: 'Misschien', no: 'Nee',
      start1: 'Start ronde 1',
      start2: 'Start ronde 2',
      roundOf: function (r) { return 'Ronde ' + r + ' van 2'; },
      noHints: 'Geen hints in deze ronde. Tik op wat op een truc lijkt. Druk op "Klaar: onthul" als je klaar bent.',
      revealDone: 'Klaar: onthul',
      after1: 'Ronde 1 is klaar. Lees wat Veto vond en wat je miste. Speel daarna een andere site, weer zonder hints.',
      finalH: 'Beide rondes zijn klaar',
      lineH: 'Je resultaatregel',
      lineNote: 'Alleen aantallen, tijden, je antwoorden hierboven en de willekeurige code. Geen naam, niets over je toestel. Kopieer de regel alleen als je leerkracht of testleider erom vraagt.',
      copy: 'Kopieer de regel',
      copied: 'Gekopieerd.',
      copyFail: 'Kopiëren lukte hier niet. De regel is geselecteerd: kopieer hem met de hand.',
      end: 'Sessie beëindigen',
      endNote: 'Beëindigen wist de code en beide rondes van dit scherm.',
      round: 'Ronde', site: 'Site', time: 'Tijd',
      found: 'gevonden', missed: 'gemist', wrong: 'foute markeringen',
      sec: function (s) { var m = Math.floor(s / 60), r = s % 60; return (m ? m + ' min ' : '') + r + ' s'; },
      cols: 'Kolommen, voor het rekenblad'
    },
    fr: {
      viewLabel: 'Comment jouer',
      free: 'Jeu libre',
      resume: 'Reprendre la classe {code}',
      skipSite: 'Passer le site',
      cls: 'Mode classe',
      clsH: 'Mode classe',
      clsLede: 'Deux manches sur deux sites différents, sans indices. Entre les deux, Veto montre ce que tu as raté. À la fin, tu obtiens une ligne de résultat anonyme. Rien n’est envoyé ; seuls les nombres restent dans cet onglet.',
      code: 'Code de session',
      codeNote: 'Des mots au hasard, créés sur cet appareil. Note-les si tu veux peut-être faire retirer ton résultat plus tard.',
      newCode: 'Nouveau code',
      siteX: 'Site X', siteY: 'Site Y',
      order: 'Ordre',
      orderA: function (x, y) { return 'A : d’abord ' + x; },
      orderB: function (x, y) { return 'B : d’abord ' + y; },
      orderHelp: 'Ton enseignant ou l’animateur du test te dit A ou B, pour que la moitié du groupe commence sur chaque site.',
      same: 'Choisis deux sites différents.',
      confPre: 'Avant de commencer : à quel point es-tu sûr·e de repérer un piège sur une page d’achat ou de jeu ?',
      confPost: 'Et maintenant : à quel point es-tu sûr·e de repérer un piège sur une page d’achat ou de jeu ?',
      conf: ['pas du tout sûr·e', '', '', '', 'très sûr·e'],
      optional: 'facultatif',
      wouldUse: 'Utiliserais-tu un outil comme Veto quand tu achètes ou joues en ligne ?',
      yes: 'Oui', maybe: 'Peut-être', no: 'Non',
      start1: 'Commencer la manche 1',
      start2: 'Commencer la manche 2',
      roundOf: function (r) { return 'Manche ' + r + ' sur 2'; },
      noHints: 'Pas d’indice dans cette manche. Tape sur ce qui ressemble à un piège. Appuie sur « Fini : révéler » quand tu es prêt·e.',
      revealDone: 'Fini : révéler',
      after1: 'Manche 1 terminée. Lis ce que Veto a trouvé et ce que tu as raté. Ensuite, joue un autre site, toujours sans indice.',
      finalH: 'Les deux manches sont terminées',
      lineH: 'Ta ligne de résultat',
      lineNote: 'Seulement des nombres, des durées, tes réponses ci-dessus et le code au hasard. Pas de nom, rien sur ton appareil. Copie-la seulement si ton enseignant ou l’animateur du test le demande.',
      copy: 'Copier la ligne',
      copied: 'Copié.',
      copyFail: 'La copie n’a pas fonctionné ici. La ligne est sélectionnée : copie-la à la main.',
      end: 'Terminer la session',
      endNote: 'Terminer efface le code et les deux manches de cet écran.',
      round: 'Manche', site: 'Site', time: 'Durée',
      found: 'trouvés', missed: 'ratés', wrong: 'marques fausses',
      sec: function (s) { var m = Math.floor(s / 60), r = s % 60; return (m ? m + ' min ' : '') + r + ' s'; },
      cols: 'Colonnes, pour le tableur'
    },
    de: {
      viewLabel: 'So spielst du',
      free: 'Freies Spiel',
      resume: 'Klasse {code} fortsetzen',
      skipSite: 'Website überspringen',
      cls: 'Klassenmodus',
      clsH: 'Klassenmodus',
      clsLede: 'Zwei Runden auf zwei verschiedenen Seiten, ohne Hinweise. Dazwischen zeigt Veto, was du verpasst hast. Am Ende bekommst du eine anonyme Ergebniszeile. Es wird nichts gesendet; nur die Zahlen bleiben in diesem Tab.',
      code: 'Sitzungscode',
      codeNote: 'Zufällige Wörter, auf diesem Gerät erzeugt. Notiere sie dir, falls dein Ergebnis später entfernt werden soll.',
      newCode: 'Neuer Code',
      siteX: 'Seite X', siteY: 'Seite Y',
      order: 'Reihenfolge',
      orderA: function (x, y) { return 'A: zuerst ' + x; },
      orderB: function (x, y) { return 'B: zuerst ' + y; },
      orderHelp: 'Deine Lehrkraft oder die Testleitung sagt dir A oder B, damit die Hälfte der Gruppe auf jeder Seite anfängt.',
      same: 'Wähle zwei verschiedene Seiten.',
      confPre: 'Bevor du anfängst: Wie sicher bist du, dass du auf einer Shopping- oder Spieleseite einen Trick erkennst?',
      confPost: 'Und jetzt: Wie sicher bist du, dass du auf einer Shopping- oder Spieleseite einen Trick erkennst?',
      conf: ['überhaupt nicht sicher', '', '', '', 'sehr sicher'],
      optional: 'freiwillig',
      wouldUse: 'Würdest du ein Werkzeug wie Veto nutzen, wenn du online einkaufst oder spielst?',
      yes: 'Ja', maybe: 'Vielleicht', no: 'Nein',
      start1: 'Runde 1 starten',
      start2: 'Runde 2 starten',
      roundOf: function (r) { return 'Runde ' + r + ' von 2'; },
      noHints: 'In dieser Runde gibt es keine Hinweise. Tippe auf alles, was nach einem Trick aussieht. Drücke auf „Fertig: auflösen“, wenn du so weit bist.',
      revealDone: 'Fertig: auflösen',
      after1: 'Runde 1 ist vorbei. Lies, was Veto gefunden hat und was du verpasst hast. Spiel dann eine andere Seite, wieder ohne Hinweise.',
      finalH: 'Beide Runden sind vorbei',
      lineH: 'Deine Ergebniszeile',
      lineNote: 'Nur Zahlen, Zeiten, deine Antworten von oben und der zufällige Code. Kein Name, nichts über dein Gerät. Kopiere sie nur, wenn deine Lehrkraft oder die Testleitung darum bittet.',
      copy: 'Zeile kopieren',
      copied: 'Kopiert.',
      copyFail: 'Kopieren hat hier nicht geklappt. Die Zeile ist markiert: Kopiere sie von Hand.',
      end: 'Sitzung beenden',
      endNote: 'Beim Beenden werden der Code und beide Runden von diesem Bildschirm gelöscht.',
      round: 'Runde', site: 'Seite', time: 'Zeit',
      found: 'gefunden', missed: 'verpasst', wrong: 'falsche Markierungen',
      sec: function (s) { var m = Math.floor(s / 60), r = s % 60; return (m ? m + ' Min. ' : '') + r + ' s'; },
      cols: 'Spalten, für die Tabelle'
    }
  };

  // Teacher notes: the lesson plan for class mode, in the teacher's language.
  var TN = {
    en: {
      h: 'Teacher notes: a 20-minute lesson',
      aim: 'Aim: pupils learn to see four common tricks (fake hurry, sneaky extras, the hidden no, play money) and to ask one question before they pay.',
      prepH: 'Before the lesson',
      prep: [
        'One phone, tablet or laptop per pupil or per pair. No accounts, no install: open this page and choose Class mode (or go to #learn:class).',
        'Pick the language in Settings. A site in another language opens in English, with a button to show the original.',
        'Do not show the trick cards before round 1, so that round 1 shows what pupils already see on their own.',
        'Tell half the class "order A" and the other half "order B". Then the difference between the rounds is not just one site being easier.'
      ],
      planH: 'The 20 minutes',
      plan: [
        ['0–3 min', 'Ask: "Has a shop or a game ever made you feel you had to decide right now?" Collect two or three examples. No names of classmates.'],
        ['3–8 min', 'Round 1, no hints. Pupils mark what looks like a trick and press "Done: reveal". Stop at 5 minutes.'],
        ['8–12 min', 'Read the reveal together. Show two trick cards on the board. Ask what the trick wanted them to do, and who gains if they do it fast.'],
        ['12–16 min', 'Round 2 on the other site, again without hints.'],
        ['16–20 min', 'Compare round 1 and round 2. Which question on the cards would have helped the last time you bought something online?']
      ],
      askH: 'Questions for the discussion',
      ask: [
        'What happens if I wait until tomorrow?',
        'What is the total in euro, and did I choose every line?',
        'Where is the button for no, and why is it harder to find?'
      ],
      careH: 'If a pupil tells you about something real',
      care: 'Someone may mention a real scam, pressure to pay, or pressure to send photos. Listen, say it is not their fault, and follow your school’s care procedure. findahelpline.com lists the helplines for your country (in Belgium: Child Focus, 116 000). Suspicious messages go to your national scam-report service (in Belgium: suspicious@safeonweb.be).',
      privH: 'Privacy',
      priv: 'No names, no accounts, nothing sent; a running class keeps its counts in this tab only. The page makes no network requests. The result line holds only counts, times, optional answers and a random code. When the page closes, everything is gone.',
      resH: 'If you want to collect results',
      res: 'For a lesson, nothing needs to be collected. For research, our protocol is for adults only for now (docs/user-test/ in the project). With pupils under 18 only later, through a partner organisation, with the school’s approval and written consent from parents.'
    },
    nl: {
      h: 'Notities voor leerkrachten: een les van 20 minuten',
      aim: 'Doel: leerlingen leren vier vaak gebruikte trucs herkennen (valse haast, stiekeme extra’s, het verstopte nee, speelgeld) en één vraag stellen voor ze betalen.',
      prepH: 'Voor de les',
      prep: [
        'Eén gsm, tablet of laptop per leerling of per duo. Geen accounts, niets installeren: open deze pagina en kies Klasmodus (of ga naar #learn:class).',
        'Kies de taal bij Settings. De sites houden hun eigen taal (Engels, Nederlands of Frans); kies twee sites die je klas kan lezen.',
        'Toon de trukaartjes niet voor ronde 1, zodat ronde 1 laat zien wat leerlingen al zelf zien.',
        'Zeg de helft van de klas "volgorde A" en de andere helft "volgorde B". Dan komt het verschil tussen de rondes niet alleen doordat één site makkelijker is.'
      ],
      planH: 'De 20 minuten',
      plan: [
        ['0–3 min', 'Vraag: "Gaf een winkel of een game je ooit het gevoel dat je nu meteen moest beslissen?" Verzamel twee of drie voorbeelden. Geen namen van klasgenoten.'],
        ['3–8 min', 'Ronde 1, zonder hints. Leerlingen duiden aan wat op een truc lijkt en drukken op "Klaar: onthul". Stop na 5 minuten.'],
        ['8–12 min', 'Lees de onthulling samen. Toon twee trukaartjes op het bord. Vraag wat de truc wilde dat ze deden, en wie er wint als ze dat snel doen.'],
        ['12–16 min', 'Ronde 2 op de andere site, weer zonder hints.'],
        ['16–20 min', 'Vergelijk ronde 1 en ronde 2. Welke vraag op de kaartjes had je geholpen de laatste keer dat je iets online kocht?']
      ],
      askH: 'Vragen voor het gesprek',
      ask: [
        'Wat gebeurt er als ik tot morgen wacht?',
        'Wat is het totaal in euro, en koos ik zelf elke regel?',
        'Waar is de knop voor nee, en waarom is die moeilijker te vinden?'
      ],
      careH: 'Als een leerling iets echts vertelt',
      care: 'Iemand vertelt misschien over echte oplichting, druk om te betalen of druk om foto’s te sturen. Luister, zeg dat het niet hun schuld is en volg de zorgprocedure van je school. Op findahelpline.com staan de hulplijnen van jouw land (in België: Child Focus, 116 000). Verdachte berichten meld je bij het nationale meldpunt voor oplichting (in België: suspicious@safeonweb.be).',
      privH: 'Privacy',
      priv: 'Geen namen, geen accounts, niets verstuurd; een lopende klas bewaart alleen haar aantallen in dit tabblad. De pagina maakt geen netwerkverbindingen. De resultaatregel bevat alleen aantallen, tijden, antwoorden die niet verplicht zijn en een willekeurige code. Als de pagina sluit, is alles weg.',
      resH: 'Als je resultaten wilt verzamelen',
      res: 'Voor een les hoef je niets te verzamelen. Voor onderzoek geldt ons protocol voorlopig alleen voor volwassenen (docs/user-test/ in het project). Met leerlingen onder 18 pas later, via een partnerorganisatie, met akkoord van de school en schriftelijke toestemming van de ouders.'
    },
    fr: {
      h: 'Notes pour l’enseignant : une leçon de 20 minutes',
      aim: 'Objectif : les élèves apprennent à voir quatre pièges courants (fausse urgence, options en douce, le non caché, l’argent de jeu) et à poser une question avant de payer.',
      prepH: 'Avant la leçon',
      prep: [
        'Un smartphone, une tablette ou un portable par élève ou par duo. Pas de compte, rien à installer : ouvrez cette page et choisissez Mode classe (ou allez sur #learn:class).',
        'Choisissez la langue dans Settings. Les sites gardent leur propre langue (anglais, néerlandais ou français) ; choisissez deux sites que votre classe peut lire.',
        'Ne montrez pas les cartes pièges avant la manche 1 : ainsi, la manche 1 montre ce que les élèves voient déjà seuls.',
        'Dites « ordre A » à la moitié de la classe et « ordre B » à l’autre moitié. Ainsi, la différence entre les manches ne vient pas seulement d’un site plus facile.'
      ],
      planH: 'Les 20 minutes',
      plan: [
        ['0–3 min', 'Demandez : « Une boutique ou un jeu vous a-t-il déjà donné l’impression de devoir décider tout de suite ? » Recueillez deux ou trois exemples. Pas de nom de camarade.'],
        ['3–8 min', 'Manche 1, sans indice. Les élèves marquent ce qui ressemble à un piège et appuient sur « Fini : révéler ». Arrêtez après 5 minutes.'],
        ['8–12 min', 'Lisez la révélation ensemble. Montrez deux cartes pièges au tableau. Demandez ce que le piège voulait leur faire faire, et qui y gagne s’ils le font vite.'],
        ['12–16 min', 'Manche 2 sur l’autre site, toujours sans indice.'],
        ['16–20 min', 'Comparez les manches 1 et 2. Quelle question des cartes vous aurait aidés la dernière fois que vous avez acheté en ligne ?']
      ],
      askH: 'Questions pour la discussion',
      ask: [
        'Que se passe-t-il si j’attends demain ?',
        'Quel est le total en euros, et ai-je choisi chaque ligne moi-même ?',
        'Où est le bouton pour dire non, et pourquoi est-il plus dur à trouver ?'
      ],
      careH: 'Si un élève parle de quelque chose de réel',
      care: 'Un élève peut évoquer une vraie arnaque, une pression pour payer ou pour envoyer des photos. Écoutez, dites que ce n’est pas sa faute et suivez la procédure d’accompagnement de votre école. findahelpline.com liste les lignes d’aide de votre pays (en Belgique : Child Focus, 116 000). Les messages suspects se signalent au service national contre les arnaques (en Belgique : suspicious@safeonweb.be).',
      privH: 'Vie privée',
      priv: 'Pas de nom, pas de compte, rien d’envoyé ; une classe en cours garde seulement ses nombres dans cet onglet. La page ne fait aucune requête réseau. La ligne de résultat ne contient que des nombres, des durées, des réponses facultatives et un code au hasard. Quand la page se ferme, tout disparaît.',
      resH: 'Si vous voulez recueillir des résultats',
      res: 'Pour une leçon, il n’y a rien à recueillir. Pour la recherche, notre protocole vaut pour l’instant uniquement pour des adultes (docs/user-test/ dans le projet). Avec des élèves de moins de 18 ans seulement plus tard, via une organisation partenaire, avec l’accord de l’école et le consentement écrit des parents.'
    },
    de: {
      h: 'Hinweise für Lehrkräfte: eine Lektion von 20 Minuten',
      aim: 'Ziel: Die Schülerinnen und Schüler lernen, vier häufige Tricks zu erkennen (falsche Eile, heimliche Extras, das versteckte Nein, Spielgeld) und vor dem Bezahlen eine Frage zu stellen.',
      prepH: 'Vor der Lektion',
      prep: [
        'Ein Handy, Tablet oder Laptop pro Person oder pro Paar. Keine Konten, keine Installation: Öffnet diese Seite und wählt den Klassenmodus (oder geht auf #learn:class).',
        'Wähle die Sprache in den Einstellungen. Die Seiten behalten ihre eigene Sprache (Englisch, Niederländisch, Französisch oder Deutsch); wählt zwei Seiten, die eure Klasse lesen kann.',
        'Zeig die Trick-Karten nicht vor Runde 1, damit Runde 1 zeigt, was die Schülerinnen und Schüler schon allein sehen.',
        'Sag der einen Hälfte der Klasse „Reihenfolge A“ und der anderen „Reihenfolge B“. Dann liegt der Unterschied zwischen den Runden nicht nur daran, dass eine Seite leichter ist.'
      ],
      planH: 'Die 20 Minuten',
      plan: [
        ['0–3 Min.', 'Frag: „Hat dich ein Shop oder ein Spiel schon einmal glauben lassen, du müsstest sofort entscheiden?“ Sammle zwei oder drei Beispiele. Keine Namen von Mitschülern.'],
        ['3–8 Min.', 'Runde 1, ohne Hinweise. Die Schülerinnen und Schüler markieren, was nach einem Trick aussieht, und drücken „Fertig: auflösen“. Nach 5 Minuten Schluss.'],
        ['8–12 Min.', 'Lest die Auflösung gemeinsam. Zeig zwei Trick-Karten an der Tafel. Frag, was der Trick von ihnen wollte und wer profitiert, wenn sie es schnell tun.'],
        ['12–16 Min.', 'Runde 2 auf der anderen Seite, wieder ohne Hinweise.'],
        ['16–20 Min.', 'Vergleicht Runde 1 und Runde 2. Welche Frage auf den Karten hätte euch beim letzten Online-Kauf geholfen?']
      ],
      askH: 'Fragen für das Gespräch',
      ask: [
        'Was passiert, wenn ich bis morgen warte?',
        'Wie hoch ist die Summe in Euro, und habe ich jede Zeile selbst gewählt?',
        'Wo ist der Button für Nein, und warum ist er schwerer zu finden?'
      ],
      careH: 'Wenn dir jemand etwas Echtes erzählt',
      care: 'Jemand erwähnt vielleicht einen echten Betrug, Druck zu zahlen oder Druck, Fotos zu schicken. Hör zu, sag, dass es nicht seine Schuld ist, und folge dem Vorgehen deiner Schule bei Verdachtsfällen. Auf findahelpline.com stehen die Hilfetelefone deines Landes (in Belgien: Child Focus, 116 000). Verdächtige Nachrichten gehören zur Meldestelle deines Landes (in Belgien: suspicious@safeonweb.be).',
      privH: 'Datenschutz',
      priv: 'Keine Namen, keine Konten, nichts wird gesendet; eine laufende Klasse behält nur ihre Zahlen in diesem Tab. Die Seite stellt keine Netzwerkanfragen. Die Ergebniszeile enthält nur Zahlen, Zeiten, freiwillige Antworten und einen zufälligen Code. Wenn die Seite geschlossen wird, ist alles weg.',
      resH: 'Wenn ihr Ergebnisse sammeln wollt',
      res: 'Für eine Lektion muss nichts gesammelt werden. Für Forschung gilt unser Protokoll vorerst nur für Erwachsene (docs/user-test/ im Projekt). Mit Schülerinnen und Schülern unter 18 erst später, über eine Partnerorganisation, mit Zustimmung der Schule und schriftlicher Einwilligung der Eltern.'
    }
  };

  // Session code words: short, neutral, easy to say in EN, NL and FR classrooms.
  var WORDS = ['amber', 'anchor', 'apple', 'arrow', 'basil', 'birch', 'brick', 'cedar', 'cloud', 'comet', 'coral', 'delta',
    'ember', 'fern', 'flint', 'frost', 'grove', 'harbor', 'hazel', 'iris', 'ivory', 'jade', 'kite', 'lemon', 'lilac', 'lotus',
    'maple', 'meadow', 'mint', 'nova', 'olive', 'opal', 'orbit', 'otter', 'pebble', 'pine', 'plum', 'polar', 'quartz', 'raven',
    'reed', 'river', 'sage', 'salt', 'sierra', 'slate', 'sonar', 'spruce', 'stone', 'tango', 'thyme', 'tulip', 'violet', 'walnut',
    'willow', 'zephyr'];
  var CSV_COLS = ['date', 'session_code', 'order', 'lang', 'round1_scene', 'round1_found', 'round1_missed', 'round1_wrong', 'round1_total', 'round1_seconds',
    'round2_scene', 'round2_found', 'round2_missed', 'round2_wrong', 'round2_total', 'round2_seconds', 'confidence_pre', 'confidence_post', 'would_use', 'app'];
  var APP_TAG = 'veto-learn-class@1';
  var DEFAULT_PAIR = ['shardfall', 'mira'];

  function randInt(n) {
    try {
      var a = new root.Uint32Array(1);
      root.crypto.getRandomValues(a);
      return a[0] % n;
    } catch (e) { return Math.floor(Math.random() * n); }
  }
  function newCode() { return [WORDS[randInt(WORDS.length)], WORDS[randInt(WORDS.length)], WORDS[randInt(WORDS.length)]].join('-'); }

  // The class session lives in memory; a running one is also kept in this tab's sessionStorage (counts, never names),
  // so a reload (phones reload background tabs on their own) does not lose the first round.
  var cls = null;
  var CLASS_KEY = 'veto.class';
  var PHASES = ['play', 'revealed', 'done'];
  function count(v) { return typeof v === 'number' && isFinite(v) && v >= 0 ? Math.round(v) : 0; }
  function packClass(c) {
    return JSON.stringify({ code: c.code, x: c.x, y: c.y, order: c.order, phase: c.phase, round: c.round,
      results: c.results.map(function (r) {
        return r ? { scene: r.scene, found: r.found, missed: r.missed, wrong: r.wrong, total: r.total, secs: r.secs } : null;
      }),
      confPre: c.confPre, confPost: c.confPost, wouldUse: c.wouldUse });
  }
  // What was stored, checked: null when it is not a running class of two sites that still exist.
  function unpackClass(text, sceneIds) {
    var o;
    try { o = JSON.parse(text); } catch (e) { return null; }
    if (!o || typeof o !== 'object' || !/^[a-z]+(-[a-z]+){2}$/.test(o.code) || PHASES.indexOf(o.phase) < 0) return null;
    if (o.round !== 1 && o.round !== 2) return null;
    if (o.x === o.y || (sceneIds && (sceneIds.indexOf(o.x) < 0 || sceneIds.indexOf(o.y) < 0))) return null;
    var pick = function (v, list) { return list.indexOf(String(v)) >= 0 ? String(v) : ''; };
    var results = [0, 1].map(function (i) {
      var r = o.results && o.results[i];
      return r ? { scene: String(r.scene), found: count(r.found), missed: count(r.missed), wrong: count(r.wrong), total: count(r.total), secs: count(r.secs) } : null;
    });
    return { code: o.code, x: o.x, y: o.y, order: o.order === 'B' ? 'B' : 'A', phase: o.phase, round: o.round, t0: 0, results: results,
      confPre: pick(o.confPre, ['1', '2', '3', '4', '5']), confPost: pick(o.confPost, ['1', '2', '3', '4', '5']),
      wouldUse: pick(o.wouldUse, ['yes', 'maybe', 'no']) };
  }
  function classStore(fn) { try { return fn(root.sessionStorage); } catch (e) { return null; } }   // blocked storage: memory only
  function saveClass() { if (cls && cls.phase !== 'setup') classStore(function (s) { s.setItem(CLASS_KEY, packClass(cls)); }); }
  function clearClass() { classStore(function (s) { s.removeItem(CLASS_KEY); }); }
  V.learnKit = { packClass: packClass, unpackClass: unpackClass, KEY: CLASS_KEY };
  // "Forget my settings" on How it works also ends the class. Capture phase: before that page reads the storage again.
  if (doc && doc.addEventListener) doc.addEventListener('click', function (e) {
    if (e.target && e.target.closest && e.target.closest('#hw-forget')) { cls = null; clearClass(); }
  }, true);
  function freshClass(pair) {
    return { code: newCode(), x: pair[0], y: pair[1], order: 'A', phase: 'setup', round: 0, t0: 0,
      results: [null, null], confPre: '', confPost: '', wouldUse: '' };
  }
  function classOrder(c) { return c.order === 'B' ? [c.y, c.x] : [c.x, c.y]; }
  function csvRow(c, lang) {
    var d = new Date();
    var date = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    var sc = classOrder(c);
    var r = function (i) { var x = c.results[i] || {}; return [sc[i], x.found, x.missed, x.wrong, x.total, x.secs]; };
    var vals = [date, c.code, c.order, lang].concat(r(0), r(1), [c.confPre, c.confPost, c.wouldUse, APP_TAG]);
    return vals.map(function (v) { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',');
  }

  var CSS = [
    /* scoped to .ln so the Screenshots view (which also uses ln-) never picks these up */
    '.ln .page-head{padding-bottom:12px}',
    '.ln .ln-viewseg{margin:0 0 6px}',
    /* picker: a compact list of site names */
    '.ln .ln-picker{display:flex;flex-wrap:wrap;gap:0 26px;margin:0;padding:12px 0 6px;list-style:none;border-top:1px solid var(--rule)}',
    '.ln .ln-pick{font:inherit;background:none;border:0;border-bottom:2px solid transparent;color:var(--ink);padding:8px 0;min-height:44px;cursor:pointer;text-align:start}',
    '.ln .ln-pick small{color:var(--mute);font-size:15px}',
    '.ln .ln-pick .done{margin-inline-start:6px}',
    '.ln .ln-pick:hover .nm{text-decoration:underline;text-underline-offset:3px}',
    '.ln .ln-pick[aria-pressed=true]{border-color:var(--ink)}',
    '.ln .ln-pick[aria-pressed=true] .nm{font-weight:600}',
    '@media(max-width:640px){.ln .ln-picker{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;gap:0 22px}.ln .ln-picker::-webkit-scrollbar{display:none}.ln .ln-picker li{flex:none}}',
    /* play area: the frame left, the game column right */
    '.ln .ln-play{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:28px 40px;align-items:start;margin-top:22px}',
    '@media(max-width:900px){.ln .ln-play{grid-template-columns:minmax(0,1fr)}}',
    '.ln .ln-stage{position:relative;isolation:isolate}',
    '.ln .ln-stage.marking .site{cursor:crosshair}',
    '.ln .ln-stage.marking .site [data-veto-id]{cursor:pointer}',
    '.ln .ln-pins{position:absolute;inset:0;pointer-events:none;z-index:40;overflow:hidden}',
    '.ln .ln-box{position:absolute;border:2px dashed #1b1b1b;border-radius:3px;outline:1px solid #fff}',
    '.ln .ln-box.found{border-style:solid}',
    '.ln .ln-box.wrong{border-color:#575757}',
    '.ln .ln-hl{position:absolute;border-radius:3px;border:2px solid #a4262c;outline:1px solid #fff}',
    '.ln .ln-pin{position:absolute;transform:translate(-50%,-50%);display:inline-flex;align-items:center;justify-content:center;min-width:24px;height:24px;padding:0 7px;border-radius:12px;background:#1b1b1b;color:#fff;font:600 13px/1 var(--font);white-space:nowrap;outline:2px solid #fff}',
    '.ln .ln-pin.found,.ln .ln-pin.wrong,.ln .ln-pin.missed{height:22px;border-radius:3px;padding:0 7px}',
    '.ln .ln-pin.found,.ln .ln-pin.wrong{transform:translate(-88%,-60%)}',
    '.ln .ln-pin.missed{transform:translate(-12%,-85%);background:#a4262c}',
    '.ln .ln-pin.wrong{background:#fff;color:#1b1b1b;outline:1px solid #575757}',
    '.ln .ln-pin.out{transform:translate(0,-50%)}',
    '.ln .ln-pin.tl{transform:translate(0,-100%)}',
    '.ln .ln-pin.tr{transform:translate(-100%,-100%)}',
    '.ln .ln-side{display:flex;flex-direction:column;gap:12px}',
    '@media(min-width:901px){.ln .ln-side{position:sticky;top:76px;max-height:calc(100dvh - 92px);overflow:auto;padding-inline-end:4px}}',
    '.ln .ln-mission{margin:0}',
    '.ln .ln-actions{display:flex;flex-direction:column;gap:8px}',
    '@media(max-width:900px){.ln .ln-side{display:contents}.ln .ln-mission,.ln .ln-help{order:-1}.ln .ln-actions{position:sticky;bottom:0;z-index:39;background:var(--bg);border-top:1px solid var(--rule);padding:4px 0 8px;gap:4px}.ln .ln-actions .choice button{min-height:36px;padding:4px 0}.ln .ln-actions .btn{min-height:40px;padding:6px 14px}.ln .ln-btns{gap:4px 14px}.ln .ln-btns button.link{font-size:15px}.ln .ln-play{row-gap:14px}}',
    '.ln .ln-actions p{margin:0}',
    '.ln .ln-actrow{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:2px 20px}',
    '.ln .ln-count{font-weight:600;font-variant-numeric:tabular-nums}',
    '.ln .ln-help{font-size:15px;color:var(--mute);margin:0}',
    '.ln .ln-toast{font-size:15px;margin:0}',
    '.ln .ln-toast:empty{display:none}',
    '.ln .ln-btns{display:flex;flex-wrap:wrap;gap:4px 20px;align-items:center}',
    '.ln details.ln-list>summary{font-size:15px}',
    '.ln .ln-list ul{list-style:none;margin:6px 0 0;padding:0;max-height:300px;overflow:auto}',
    '.ln .ln-list li label{display:flex;gap:10px;align-items:center;min-height:40px;font-size:15px;cursor:pointer;border-top:1px solid var(--rule)}',
    '.ln .ln-list input{flex:none}',
    /* result: a sentence, then a plain list */
    '.ln .ln-res:empty{display:none}',
    '.ln .ln-res{border-top:1px solid var(--rule);padding-top:12px}',
    '.ln .ln-score{font-size:19px;margin:0 0 6px}',
    '.ln .ln-score b{color:var(--act)}',
    '.ln .ln-verdict{margin:0 0 6px}',
    '.ln .ln-tricks{list-style:none;margin:10px 0 0;padding:0}',
    '.ln .ln-tricks li{padding:12px 0;border-top:1px solid var(--rule)}',
    '.ln .ln-tricks h3{font-size:17px;margin:2px 0 4px}',
    '.ln .ln-tricks p{margin:0 0 6px;font-size:16px}',
    '.ln .ln-tricks .hd{display:flex;gap:8px 16px;flex-wrap:wrap;justify-content:space-between;align-items:center}',
    '.ln .ln-st{font-size:15px;font-weight:600;color:var(--mute)}',
    '.ln .ln-st.miss{color:var(--find)}',
    '.ln .ln-st.got{color:var(--ink)}',
    '.ln .ln-tricks button.link{min-height:32px;padding:2px 0;font-size:15px}',
    '.ln .ln-ask{font-style:italic}',
    '.ln .ln-ask b{font-style:normal;font-weight:600}',
    '.ln .ln-sub{font-size:15px;font-weight:600;color:var(--mute);margin:14px 0 0}',
    '.ln .ln-note{font-size:15px;margin-top:12px}',
    '.ln .ln-nextrow{margin:0 0 4px}',
    '.ln .ln-nextrow button.link{min-height:44px;padding:0}',
    '.ln .ln-session{font-size:14px;color:var(--mute);margin:0}',
    '.ln .ln-session:empty{display:none}',
    /* trick cards: plain panels in a row */
    '.ln .ln-deck{display:flex;gap:16px;overflow-x:auto;scroll-snap-type:x mandatory;padding:4px 0 14px;overscroll-behavior-x:contain;scrollbar-width:thin}',
    '.ln .ln-deck:focus-visible{outline:3px solid var(--act);outline-offset:4px}',
    '.ln .ln-card{flex:0 0 min(84%,300px);scroll-snap-align:start;display:flex;flex-direction:column;gap:8px;background:var(--sub);padding:18px 20px}',
    '.ln .ln-card .ill{color:var(--mute);border-bottom:1px solid var(--rule);padding-bottom:8px}',
    '.ln .ln-card .ill svg{display:block;width:100%;height:auto;max-height:84px}',
    '.ln .ln-card .ill .mk{fill:none;stroke:var(--mute)}',
    '.ln .ln-card .ill .ink{fill:var(--mute);stroke:none}',
    '.ln .ln-card .ill .inv{stroke:var(--sub)}',
    '.ln .ln-card .ill .rd{stroke:var(--find)}',
    '.ln .ln-card .ill .mu{stroke:var(--mute)}',
    '.ln .ln-card .ill .dot{fill:currentColor;stroke:none}',
    '.ln .ln-card .ill text{stroke:none;fill:var(--ink);font-family:var(--font);font-weight:600}',
    '.ln .ln-card .ill .tb{font-size:28px}',
    '.ln .ln-card .ill .ts{font-size:18px}',
    '.ln .ln-card .ill .tx{font-size:15px}',
    '.ln .ln-card .ill .rdf{fill:var(--find)}',
    '.ln .ln-card .ill .inv-t{fill:var(--sub)}',
    '.ln .ln-card h3{font-size:19px;margin:4px 0 0}',
    '.ln .ln-card p{margin:0;font-size:16px}',
    '.ln .ln-card .ln-ask{margin-top:auto;padding-top:6px}',
    '.ln .ln-card .aud{font-size:14px;color:var(--mute)}',
    '.ln .ln-decknav{display:flex;align-items:center;gap:20px;margin-top:2px}',
    '.ln .ln-decknav .pos{font-variant-numeric:tabular-nums;color:var(--mute);min-width:5em;text-align:center}',
    /* lesson and help */
    '.ln .ln-more{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:24px 56px;align-items:start}',
    '@media(max-width:860px){.ln .ln-more{grid-template-columns:minmax(0,1fr)}}',
    '.ln .ln-more details>summary{font-size:19px}',
    '.ln .ln-more details[open]>summary{margin-bottom:8px}',
    '.ln .ln-teach h3{margin:18px 0 6px;font-size:17px}',
    '.ln .ln-teach ul{margin:0;padding-left:1.2em}',
    '.ln .ln-teach ul li{margin-bottom:6px}',
    '.ln .ln-teach ol{list-style:none;margin:0;padding:0}',
    '.ln .ln-teach ol>li{display:grid;grid-template-columns:6.2em minmax(0,1fr);gap:12px;padding:8px 0;border-top:1px solid var(--rule)}',
    '.ln .ln-teach ol>li b{font-variant-numeric:tabular-nums;font-weight:600}',
    '.ln .ln-helpbox h2{font-size:21px}',
    '.ln .ln-helpbox ul{margin:8px 0 0;padding-left:1.1em}',
    '.ln .ln-helpbox li{margin-bottom:6px}',
    /* class mode */
    '.ln a.ln-skip{display:inline-block;padding:6px 0;margin-bottom:6px}',
    '.ln a.ln-skip:not(:focus){position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}',
    '.ln .ln-cls{display:flex;flex-direction:column;gap:16px;margin-top:6px}',
    '.ln .ln-cls h2{margin:0}',
    '.ln .ln-cls p{margin:0}',
    '.ln .ln-cls fieldset{border:0;margin:0;padding:0;min-width:0}',
    '.ln .ln-cls legend{font-weight:600;font-size:15px;margin-bottom:2px;padding:0}',
    '.ln .ln-code{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 16px}',
    '.ln .ln-code .lbl{font-size:15px;font-weight:600;color:var(--mute)}',
    '.ln .ln-code b{font-size:22px;font-weight:700;overflow-wrap:anywhere}',
    '.ln .ln-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 24px}',
    '@media(max-width:520px){.ln .ln-pair{grid-template-columns:minmax(0,1fr)}}',
    '.ln .ln-pair label{display:grid;gap:4px;font-weight:600;font-size:15px}',
    '.ln .ln-scale .opts{display:flex;flex-wrap:wrap;gap:0 22px}',
    '.ln .ln-scale label{display:inline-flex;align-items:center;gap:8px;min-height:44px;cursor:pointer}',
    '.ln .ln-scale input{margin:0}',
    '.ln .ln-scale .ends{font-size:14px;color:var(--mute);margin-top:0}',
    '.ln .ln-warn{color:var(--find);font-weight:600}',
    '.ln .ln-warn:empty{display:none}',
    '.ln .ln-clsbar{display:flex;flex-wrap:wrap;align-items:center;gap:6px 20px;border-top:1px solid var(--rule);border-bottom:1px solid var(--rule);padding:10px 0;margin-top:6px}',
    '.ln .ln-clsbar p{margin:0;flex:1 1 260px}',
    '.ln .ln-line{min-height:0;height:auto;font:13px/1.45 var(--mono);resize:vertical}',
    '.ln .ln-copyrow{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px}',
    '.ln .ln-copyrow [role=status]{font-size:15px}',
    '.ln .ln-cols code{display:block;font-size:13px;overflow-wrap:anywhere}',
    '.ln .ln-back{margin:4px 0 0}'
  ].join('\n');

  /* ------------------------------------------------------------- helpers */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function cssEsc(s) {
    if (root.CSS && root.CSS.escape) return root.CSS.escape(s);
    return String(s).replace(/["\\\]\[]/g, '\\$&');
  }
  function injectCSS() {
    if (!doc || doc.getElementById('ln-css')) return;
    var s = doc.createElement('style');
    s.id = 'ln-css';
    s.textContent = CSS;
    doc.head.appendChild(s);
  }
  function injectSceneCSS(sc) {
    if (!sc || !sc.css || !doc) return;
    var id = 'scene-css-' + sc.id;
    if (doc.getElementById(id)) return;
    var s = doc.createElement('style');
    s.id = id;
    s.textContent = sc.css;
    doc.head.appendChild(s);
  }
  // english: the same text in English, for an element of a demo page that is shown in its own language ('' when there is none)
  function elText(el, english) {
    var from = el, t = (el.getAttribute('aria-label') || '').trim();
    if (!t) t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!t && el.labels && el.labels[0]) { from = el.labels[0]; t = (from.textContent || '').replace(/\s+/g, ' ').trim(); }
    if (!t && el.id) {
      var lab = el.ownerDocument.querySelector('label[for="' + cssEsc(el.id) + '"]');
      if (lab) { from = lab; t = (lab.textContent || '').replace(/\s+/g, ' ').trim(); }
    }
    if (!t) t = el.getAttribute('data-veto-id') || '';
    if (english) t = (V.sceneEn && V.sceneEn.lineOf(english, from, t)) || '';
    return t.length > 70 ? t.slice(0, 67) + '…' : t;
  }
  // A radio or checkbox inside its label is drawn around the whole label (the pack, not the dot).
  function boxOf(el) {
    if (el && /^(radio|checkbox)$/i.test(el.type || '') && el.closest) {
      var lab = el.closest('label') || (el.labels && el.labels[0]);
      if (lab && visible(lab)) return lab;
    }
    return el;
  }
  function visible(el) {
    if (!el || !el.getClientRects || !el.getClientRects().length) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  /* ---------------------------------------------------------------- view */
  // Session memory only (cleared on reload): scores per scene for this visit.
  var tally = {};

  function mount(el, app) {
    injectCSS();
    var settings = app.settings || {};
    var state = {
      sceneId: null,
      view: 'free',         // 'free' play or 'class' mode
      mode: 'mark',
      picks: [],            // { id, fx, fy }
      revealed: false,
      deckIndex: 0,
      toast: '',
      hintMsg: ''
    };
    var siteEl = null, stageEl = null, pinsEl = null, sideEl = null, deckEl = null;
    var sceneCleanup = null, vetoHandle = null, lastResult = null;
    var raf = 0, toastTimer = 0, deckRaf = 0;
    var ro = null, mo = null;

    function lang() { var l = settings.lang; return T[l] ? l : 'en'; }
    function L() { return T[lang()]; }
    function pickL(obj) {
      if (!obj) return '';
      if (typeof obj === 'string') return obj;
      if (V.i18n && typeof V.i18n.pick === 'function') {
        try { var r = V.i18n.pick(obj, lang()); if (r) return r; } catch (e) { /* fall through */ }
      }
      return obj[lang()] || obj.en || '';
    }
    function icon(name, label) { return app.icon ? app.icon(name, label) : (V.icon ? V.icon(name, label) : ''); }
    function motion() { return app.motionOK ? app.motionOK() : !settings.calm; }

    function allScenes() {
      var list = (app.scenes || V.scenes || []).filter(function (s) { return s && s.id && typeof s.html === 'function'; });
      var tricks = list.filter(function (s) { return s.kind !== 'control'; });
      var controls = list.filter(function (s) { return s.kind === 'control'; });
      return tricks.concat(controls);   // honest sites last, but not labelled: part of the game
    }
    function currentScene() {
      var list = allScenes();
      for (var i = 0; i < list.length; i++) if (list[i].id === state.sceneId) return shown(list[i]);
      return null;
    }
    /* the scene as it is shown: its English version, or the original (app/scene-en.js decides) */
    function shown(s) { return V.sceneEn ? V.sceneEn.view(s, V.sceneEn.isOn(s, lang())) : s; }
    function findEl(id) {
      if (!siteEl || !id) return null;
      try { return siteEl.querySelector('[data-veto-id="' + cssEsc(id) + '"]'); } catch (e) { return null; }
    }

    /* ---------- skeleton ---------- */
    function render() {
      var t = L();
      var scenes = allScenes();
      if (state.view === 'class') ensureClass();
      if (!state.sceneId || !currentScene()) {
        var want = app.route && app.route.param;
        var first = scenes.filter(function (s) { return s.id === want; })[0] || scenes.filter(function (s) { return s.id === 'shardfall'; })[0] || scenes[0];
        state.sceneId = first ? first.id : null;
      }
      teardownScene();
      var c = TC[lang()];
      var body;
      if (!scenes.length) body = '<p class="panel">' + esc(t.noScenes) + '</p>';
      else if (state.view === 'class') body = '<div class="ln-classwrap" id="ln-class" data-veto-ignore></div>' + (classOnStage() ? '<div class="ln-play" id="ln-play"></div>' : '') +
        '<p class="ln-back"><button type="button" class="link" data-view="free">' + esc(c.free) + '</button></p>';
      else body = pickerHTML(scenes) + '<div class="ln-play" id="ln-play"></div>';
      el.innerHTML =
        '<div class="ln wrap" lang="' + lang() + '">' +
          '<header class="page-head">' +
            '<h1>' + esc(state.view === 'class' ? c.clsH : t.h1) + '</h1>' +
            '<p class="lede">' + esc(state.view === 'class' ? c.clsLede : t.lede) + '</p>' +
          '</header>' +
          body +
          '<section class="sec" aria-labelledby="ln-cards-h">' +
            '<h2 id="ln-cards-h">' + esc(t.cardsH) + '</h2><p>' + esc(t.cardsLede) + '</p>' +
            deckHTML() +
          '</section>' +
          '<section class="sec ln-more">' +
            '<div>' + (scenes.length ? classEntryHTML() : '') + teachHTML() + '</div>' +
            helpHTML() +
          '</section>' +
        '</div>';
      deckEl = el.querySelector('.ln-deck');
      bindDeck();
      if (state.view === 'class') renderClass();
      if (scenes.length && el.querySelector('#ln-play')) renderPlay();
    }

    // A class continued after a reload has no marks to show: the site comes back with the next round.
    function classOnStage() { return !!cls && cls.phase !== 'setup' && (cls.phase === 'play' || !cls.restored); }
    function storedClass() {
      return unpackClass(classStore(function (s) { return s.getItem(CLASS_KEY); }), trickScenes().map(function (s) { return s.id; }));
    }
    function resumeHTML(kind) {
      var s = (!cls || cls.phase === 'setup') ? storedClass() : null;
      return s ? '<p><button type="button" class="' + kind + '" data-cls="resume">' + esc(TC[lang()].resume.replace('{code}', s.code)) + '</button></p>' : '';
    }
    function resumeClass() {
      if (!cls || cls.phase === 'setup') {
        var s = storedClass();
        if (!s) return;
        cls = s; cls.restored = true;
      }
      state.view = 'class';
      if (cls.phase === 'play') { startRound(cls.round); return; }
      render();
      focusClass();
    }
    // after a round starts or a class is continued: focus the class bar (or the final heading), in view
    function focusClass() {
      var box = el.querySelector('#ln-class');
      var n = box && box.querySelector('.ln-clsbar b, h2');
      if (!n) return;
      if (box.scrollIntoView) { try { box.scrollIntoView({ block: 'start', behavior: motion() ? 'smooth' : 'auto' }); } catch (e) {} }
      n.setAttribute('tabindex', '-1');
      try { n.focus({ preventScroll: true }); } catch (e) { n.focus(); }
    }

    /* Class mode is a choice for teachers, so it waits in a <details> under the game. */
    function classEntryHTML() {
      var c = TC[lang()];
      var on = state.view === 'class';
      var resume = on ? '' : resumeHTML('link');
      return '<details class="ln-classentry"' + (on || resume ? ' open' : '') + '><summary>' + esc(c.cls) + '</summary>' +
        '<p>' + esc(c.clsLede) + '</p>' + resume +
        '<div class="choice ln-viewseg" data-veto-ignore role="group" aria-label="' + esc(c.viewLabel) + '">' +
          '<button type="button" data-view="free" aria-pressed="' + !on + '">' + esc(c.free) + '</button>' +
          '<button type="button" data-view="class" aria-pressed="' + on + '">' + esc(c.cls) + '</button></div>' +
      '</details>';
    }
    function viewSegHTML() { return classEntryHTML(); }

    /* ---------- class mode ---------- */
    function trickScenes() { return allScenes().filter(function (s) { return s.kind !== 'control'; }); }
    function sceneName(id) {
      var s = allScenes().filter(function (x) { return x.id === id; })[0];
      return s ? (s.name || s.id) : id;
    }
    function ensureClass() {
      var tricks = trickScenes().map(function (s) { return s.id; });
      if (!cls) {
        var pair = DEFAULT_PAIR.filter(function (id) { return tricks.indexOf(id) >= 0; });
        tricks.forEach(function (id) { if (pair.length < 2 && pair.indexOf(id) < 0) pair.push(id); });
        cls = freshClass([pair[0] || null, pair[1] || null]);
      }
      if (cls.phase !== 'setup') state.sceneId = classOrder(cls)[cls.round - 1];
    }
    function scaleHTML(name, legend, val) {
      var c = TC[lang()];
      return '<fieldset class="ln-scale" aria-describedby="ln-' + name + '-ends"><legend>' + esc(legend) + ' <span class="small">(' + esc(c.optional) + ')</span></legend><div class="opts">' +
        [1, 2, 3, 4, 5].map(function (n) {
          return '<label><input type="radio" name="' + name + '" value="' + n + '" data-clsf="' + name + '"' + (String(val) === String(n) ? ' checked' : '') + '>' + n + '</label>';
        }).join('') + '</div><p class="ends" id="ln-' + name + '-ends">1 = ' + esc(c.conf[0]) + ' · 5 = ' + esc(c.conf[4]) + '</p></fieldset>';
    }
    function classBar(extra) {
      var c = TC[lang()];
      return '<div class="ln-clsbar"><b>' + esc(c.roundOf(cls.round)) + '</b>' +
        '<span class="small">' + esc(c.code) + ': ' + esc(cls.code) + '</span>' + (extra || '') + '</div>';
    }
    function renderClass() {
      var box = el.querySelector('#ln-class');
      if (!box || !cls) return;
      var c = TC[lang()];
      var html = '';
      if (cls.phase === 'setup') {
        var opts = function (sel) {
          return trickScenes().map(function (s) {
            return '<option value="' + esc(s.id) + '"' + (s.id === sel ? ' selected' : '') + '>' + esc((s.name || s.id) + ' (' + (s.lang || '').toUpperCase() + ')') + '</option>';
          }).join('');
        };
        var same = !cls.x || cls.x === cls.y;
        html = '<div class="panel ln-cls">' + resumeHTML('btn secondary') +
          '<div><div class="ln-code"><span class="lbl">' + esc(c.code) + '</span><b>' + esc(cls.code) + '</b>' +
            '<button type="button" class="link" data-cls="newcode">' + esc(c.newCode) + '</button></div>' +
            '<p class="small">' + esc(c.codeNote) + '</p></div>' +
          '<div class="ln-pair"><label>' + esc(c.siteX) + '<select data-clsf="x">' + opts(cls.x) + '</select></label>' +
            '<label>' + esc(c.siteY) + '<select data-clsf="y">' + opts(cls.y) + '</select></label></div>' +
          '<fieldset><legend>' + esc(c.order) + '</legend><div class="choice" role="group">' +
            '<button type="button" data-cls="orderA" aria-pressed="' + (cls.order === 'A') + '">' + esc(c.orderA(sceneName(cls.x), sceneName(cls.y))) + '</button>' +
            '<button type="button" data-cls="orderB" aria-pressed="' + (cls.order === 'B') + '">' + esc(c.orderB(sceneName(cls.x), sceneName(cls.y))) + '</button></div>' +
            '<p class="small" style="margin-top:6px">' + esc(c.orderHelp) + '</p></fieldset>' +
          scaleHTML('confPre', c.confPre, cls.confPre) +
          '<p class="ln-warn" role="status">' + (same ? esc(c.same) : '') + '</p>' +
          '<p><button type="button" class="btn" data-cls="start"' + (same ? ' disabled' : '') + '>' + esc(c.start1) + '</button></p>' +
        '</div>';
      } else if (cls.phase === 'play') {
        html = classBar('<p>' + esc(c.noHints) + '</p>');
      } else if (cls.phase === 'revealed') {
        html = classBar('<p>' + esc(c.after1) + '</p><button type="button" class="btn" data-cls="next">' + esc(c.start2) + '</button>');
      } else {
        var order = classOrder(cls);
        var rows = cls.results.map(function (r, i) {
          r = r || {};
          return '<tr><td data-l="' + esc(c.round) + '">' + (i + 1) + '</td><td data-l="' + esc(c.site) + '">' + esc(sceneName(order[i])) + '</td>' +
            '<td class="num" data-l="' + esc(c.found) + '">' + (r.found != null ? r.found + ' / ' + r.total : '') + '</td>' +
            '<td class="num" data-l="' + esc(c.missed) + '">' + (r.missed != null ? r.missed : '') + '</td>' +
            '<td class="num" data-l="' + esc(c.wrong) + '">' + (r.wrong != null ? r.wrong : '') + '</td>' +
            '<td class="num" data-l="' + esc(c.time) + '">' + (r.secs != null ? esc(c.sec(r.secs)) : '') + '</td></tr>';
        }).join('');
        html = '<div class="panel ln-cls">' +
          '<h2>' + esc(c.finalH) + '</h2>' +
          '<div class="scroll"><table class="stack ln-rounds"><thead><tr><th>' + esc(c.round) + '</th><th>' + esc(c.site) + '</th><th class="num">' + esc(c.found) + '</th><th class="num">' + esc(c.missed) + '</th><th class="num">' + esc(c.wrong) + '</th><th class="num">' + esc(c.time) + '</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
          scaleHTML('confPost', c.confPost, cls.confPost) +
          '<fieldset class="ln-scale"><legend>' + esc(c.wouldUse) + ' <span class="small">(' + esc(c.optional) + ')</span></legend><div class="opts">' +
            [['yes', c.yes], ['maybe', c.maybe], ['no', c.no]].map(function (o) {
              return '<label><input type="radio" name="wouldUse" value="' + o[0] + '" data-clsf="wouldUse"' + (cls.wouldUse === o[0] ? ' checked' : '') + '>' + esc(o[1]) + '</label>';
            }).join('') + '</div></fieldset>' +
          '<div><label for="ln-line"><b>' + esc(c.lineH) + '</b></label>' +
            '<textarea id="ln-line" class="ln-line" rows="3" readonly spellcheck="false">' + esc(csvRow(cls, lang())) + '</textarea>' +
            '<p class="small">' + esc(c.lineNote) + '</p></div>' +
          '<div class="ln-copyrow"><button type="button" class="btn" data-cls="copy">' + esc(c.copy) + '</button><span role="status" id="ln-copied"></span></div>' +
          '<details class="ln-cols"><summary>' + esc(c.cols) + '</summary><code>' + esc(CSV_COLS.join(',')) + '</code></details>' +
          '<div><button type="button" class="btn secondary small" data-cls="end">' + esc(c.end) + '</button> <span class="small">' + esc(c.endNote) + '</span></div>' +
        '</div>';
      }
      box.innerHTML = html;
    }
    function startRound(r) {
      cls.round = r;
      cls.phase = 'play';
      cls.t0 = Date.now();
      state.picks = [];
      state.revealed = false;
      state.hintMsg = '';
      state.mode = 'mark';
      lastResult = null;
      state.sceneId = classOrder(cls)[r - 1];
      saveClass();
      render();
      focusClass();
    }
    function onClassAction(act) {
      var c = TC[lang()];
      if (!cls) return;
      if (act === 'newcode') { cls.code = newCode(); renderClass(); focusIn('[data-cls="newcode"]'); }
      else if (act === 'orderA' || act === 'orderB') { cls.order = act === 'orderA' ? 'A' : 'B'; renderClass(); focusIn('[data-cls="' + act + '"]'); }
      else if (act === 'start') { if (cls.x && cls.x !== cls.y) startRound(1); }
      else if (act === 'next') startRound(2);
      else if (act === 'copy') copyLine(c);
      else if (act === 'end') {
        cls = null;
        clearClass();
        state.picks = []; state.revealed = false; lastResult = null;
        render();
        focusIn('[data-cls="start"]');
      }
    }
    function focusIn(sel) {
      var n = el.querySelector(sel);
      if (n && n.focus) { try { n.focus({ preventScroll: true }); } catch (e) { n.focus(); } }
    }
    function onClassChange(e) {
      var f = e.target && e.target.getAttribute && e.target.getAttribute('data-clsf');
      if (!f || !cls) return;
      cls[f] = e.target.value;
      saveClass();
      if (f === 'x' || f === 'y') { renderClass(); focusIn('[data-clsf="' + f + '"]'); return; }
      var line = el.querySelector('#ln-line');
      if (line) line.value = csvRow(cls, lang());
    }
    function copyLine(c) {
      var line = el.querySelector('#ln-line');
      var out = el.querySelector('#ln-copied');
      if (!line) return;
      var fallback = function () {
        try { line.focus(); line.select(); } catch (e) {}
        if (out) out.textContent = c.copyFail;
      };
      try {
        if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
          root.navigator.clipboard.writeText(line.value).then(function () { if (out) out.textContent = c.copied; }, fallback);
        } else fallback();
      } catch (e) { fallback(); }
    }

    function pickerHTML(scenes) {
      var t = L();
      return '<h2 class="sr" id="ln-pick-h">' + esc(t.pickH) + '</h2><ul class="ln-picker" data-veto-ignore aria-labelledby="ln-pick-h">' + scenes.map(function (s) {
        var on = s.id === state.sceneId;
        var done = tally[s.id];
        return '<li><button type="button" class="ln-pick" data-scene="' + esc(s.id) + '" aria-pressed="' + on + '" title="' + esc((s.domain || '') + ', ' + (t.siteLang[s.lang] || '')) + '">' +
          '<span class="nm">' + esc(s.name || s.id) + '</span>' +
          '<small>' + (done ? '<span class="done">' + esc(t.played) + '</span>' : '') + '</small>' +
        '</button></li>';
      }).join('') + '</ul>';
    }

    function renderPlay() {
      var sc = currentScene();
      var play = el.querySelector('#ln-play');
      if (!play || !sc) return;
      var t = L();
      var goal = sc.task && sc.task.goal ? pickL(sc.task.goal) : '';
      var inClass = state.view === 'class' && !!cls;
      play.innerHTML =
        '<div class="ln-scene">' +
          '<a class="ln-skip" href="#learn" data-act="skip" data-veto-ignore>' + esc(TC[lang()].skipSite) + '</a>' +
          '<div class="frame ln-browser"><div class="frame-bar">' +
            '<span class="url">' + esc(sc.domain || 'site.example') + '</span><span class="fict">' + esc(t.fictional) + '</span></div>' +
            '<div class="ln-stage' + (state.mode === 'mark' && !state.revealed ? ' marking' : '') + '">' +
              '<div class="site" lang="' + esc(sc.lang || 'en') + '"></div>' +
              '<div class="ln-pins" data-veto-ignore aria-hidden="true"></div>' +
            '</div></div>' +
          (V.sceneEn && V.sceneEn.has(sc) ? '<p class="small ln-pagelang" data-veto-ignore>' + V.sceneEn.caption(sc, PAGE_T[lang()]) + '</p>' : '') +
        '</div>' +
        '<div class="ln-side" data-veto-ignore>' +
          (goal ? '<p class="ln-mission"><b>' + esc(t.mission) + ':</b> ' + esc(goal) + '</p>' : '') +
          '<p class="ln-help" id="ln-help"></p>' +
          '<div class="ln-actions">' +
            '<div class="ln-actrow"><div class="choice" role="group" aria-label="' + esc(t.modeLabel) + '">' +
              '<button type="button" data-mode="mark" aria-pressed="' + (state.mode === 'mark') + '">' + esc(t.modeMark) + '</button>' +
              '<button type="button" data-mode="use" aria-pressed="' + (state.mode === 'use') + '">' + esc(t.modeUse) + '</button></div>' +
            '<p><span class="ln-count" id="ln-count"></span> <span class="ln-toast" id="ln-toast" role="status" aria-live="polite"></span></p></div>' +
            '<div class="ln-btns">' +
              '<button type="button" class="btn" data-act="reveal" id="ln-reveal">' + esc(inClass ? TC[lang()].revealDone : t.reveal) + '</button>' +
              (inClass ? '' :
              '<button type="button" class="link" data-act="hint">' + esc(t.hint) + '</button>' +
              '<button type="button" class="link" data-act="again">' + esc(t.again) + '</button>' +
              '<button type="button" class="link" data-act="next">' + esc(t.next) + '</button>') +
            '</div>' +
          '</div>' +
          '<details class="ln-list" id="ln-list"><summary>' + esc(t.listSum) + '</summary><p class="ln-help">' + esc(t.listHelp) + '</p><ul></ul></details>' +
          '<div class="ln-res" id="ln-res" aria-live="polite"></div>' +
          '<p class="ln-session" id="ln-session"></p>' +
        '</div>';

      stageEl = play.querySelector('.ln-stage');
      siteEl = play.querySelector('.site');
      pinsEl = play.querySelector('.ln-pins');
      sideEl = play.querySelector('.ln-side');

      injectSceneCSS(sc);
      var html = '';
      try { html = sc.html({ lang: sc.lang || 'en' }); }
      catch (e) { html = '<p style="padding:24px">This fictional site failed to render.</p>'; if (root.console) console.error('[learn] scene html failed', sc.id, e); }
      siteEl.innerHTML = html;
      if (typeof sc.bind === 'function') {
        try { var c = sc.bind(siteEl, { lang: sc.lang || 'en' }); if (typeof c === 'function') sceneCleanup = c; }
        catch (e) { if (root.console) console.error('[learn] scene bind failed', sc.id, e); }
      }

      stageEl.addEventListener('click', onStageClick, true);
      stageEl.addEventListener('submit', onStageSubmit, true);
      var list = play.querySelector('#ln-list');
      list.addEventListener('toggle', function () { if (list.open) fillList(); });
      list.addEventListener('change', onListChange);

      if (root.ResizeObserver) { ro = new root.ResizeObserver(schedule); ro.observe(stageEl); }
      if (root.MutationObserver) { mo = new root.MutationObserver(schedule); mo.observe(siteEl, { attributes: true, childList: true, subtree: true, characterData: false }); }

      // Drop picks whose element no longer exists (language re-render keeps them otherwise).
      state.picks = state.picks.filter(function (p) { return !!findEl(p.id); });
      updateSide();
      if (state.revealed) doReveal(true);
      else schedule();
    }

    function teardownScene() {
      if (vetoHandle) { try { vetoHandle.destroy(); } catch (e) {} vetoHandle = null; }
      if (sceneCleanup) { try { sceneCleanup(); } catch (e) {} sceneCleanup = null; }
      if (ro) { ro.disconnect(); ro = null; }
      if (mo) { mo.disconnect(); mo = null; }
      if (raf) { root.cancelAnimationFrame(raf); raf = 0; }
      if (stageEl) {
        stageEl.removeEventListener('click', onStageClick, true);
        stageEl.removeEventListener('submit', onStageSubmit, true);
      }
      siteEl = stageEl = pinsEl = sideEl = null;
      pinNodes = {};
    }

    /* ---------- marking ---------- */
    function onStageSubmit(e) { e.preventDefault(); }
    function onStageClick(e) {
      if (!siteEl || !siteEl.contains(e.target)) return;   // Veto overlay or pins: leave alone
      var link = e.target.closest ? e.target.closest('a[href]') : null;
      if (state.revealed || state.mode === 'use') {
        if (link) e.preventDefault();   // never leave the showcase or change the route
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      var target = e.target.closest ? e.target.closest('[data-veto-id]') : null;
      if (!target) {
        // A tap on a label, a badge or a price inside a pack marks the choice it belongs to.
        var lab = e.target.closest ? e.target.closest('label') : null;
        var ctl = lab && siteEl.contains(lab) ? (lab.control || lab.querySelector('[data-veto-id]')) : null;
        if (ctl && ctl.hasAttribute && ctl.hasAttribute('data-veto-id')) target = ctl;
      }
      if (!target || !siteEl.contains(target)) { showToast(L().noTarget); return; }
      var id = target.getAttribute('data-veto-id');
      var r = target.getBoundingClientRect();
      var fx = 0.08, fy = 0.5;
      if (e.detail !== 0 && r.width > 0 && r.height > 0 && typeof e.clientX === 'number') {
        fx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
        fy = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      }
      togglePick(id, fx, fy);
    }
    function togglePick(id, fx, fy) {
      var i = indexOfPick(id);
      if (i >= 0) state.picks.splice(i, 1);
      else state.picks.push({ id: id, fx: fx == null ? 0.08 : fx, fy: fy == null ? 0.5 : fy });
      state.hintMsg = '';
      updateSide();
      schedule();
      syncList();
    }
    function indexOfPick(id) {
      for (var i = 0; i < state.picks.length; i++) if (state.picks[i].id === id) return i;
      return -1;
    }

    function fillList() {
      var list = sideEl && sideEl.querySelector('#ln-list ul');
      if (!list || !siteEl) return;
      var seen = {};
      var items = Array.prototype.filter.call(siteEl.querySelectorAll('[data-veto-id]'), function (n) {
        var id = n.getAttribute('data-veto-id');
        if (seen[id] || !visible(n)) return false;
        seen[id] = 1; return true;
      });
      list.innerHTML = items.map(function (n, i) {
        var id = n.getAttribute('data-veto-id');
        var on = indexOfPick(id) >= 0;
        return '<li><label><input type="checkbox" data-pick="' + esc(id) + '"' + (on ? ' checked' : '') + (state.revealed ? ' disabled' : '') + '><span>' + sceneGloss(elText(n), '', n) + '</span></label></li>';
      }).join('');
    }
    function syncList() {
      var list = sideEl && sideEl.querySelector('#ln-list');
      if (!list || !list.open) return;
      var boxes = list.querySelectorAll('input[data-pick]');
      for (var i = 0; i < boxes.length; i++) boxes[i].checked = indexOfPick(boxes[i].getAttribute('data-pick')) >= 0;
    }
    function onListChange(e) {
      var id = e.target && e.target.getAttribute('data-pick');
      if (!id || state.revealed) return;
      var has = indexOfPick(id) >= 0;
      if (e.target.checked !== has) togglePick(id, null, null);
    }

    function showToast(msg) {
      state.toast = msg;
      var n = sideEl && sideEl.querySelector('#ln-toast');
      if (n) n.textContent = msg;
      root.clearTimeout(toastTimer);
      toastTimer = root.setTimeout(function () {
        state.toast = '';
        var m = sideEl && sideEl.querySelector('#ln-toast');
        if (m) m.textContent = '';
      }, 3200);
    }

    function updateSide() {
      if (!sideEl) return;
      var t = L();
      var help = sideEl.querySelector('#ln-help');
      if (help) help.textContent = state.revealed ? '' : (state.hintMsg || (state.mode === 'mark' ? t.helpMark : t.helpUse));
      var cnt = sideEl.querySelector('#ln-count');
      if (cnt) cnt.textContent = t.marked(state.picks.length);
      var segs = sideEl.querySelectorAll('[data-mode]');
      for (var i = 0; i < segs.length; i++) {
        segs[i].setAttribute('aria-pressed', segs[i].getAttribute('data-mode') === state.mode ? 'true' : 'false');
        segs[i].disabled = state.revealed;
      }
      var rv = sideEl.querySelector('#ln-reveal');
      if (rv) rv.setAttribute('aria-disabled', String(state.revealed));   // just pressed: stays focusable
      var hb = sideEl.querySelector('[data-act=hint]');
      if (hb) hb.disabled = state.revealed;
      if (stageEl) stageEl.classList.toggle('marking', state.mode === 'mark' && !state.revealed);
      var ses = sideEl.querySelector('#ln-session');
      if (ses) {
        var keys = Object.keys(tally), f = 0, tt = 0;
        keys.forEach(function (k) { f += tally[k].found; tt += tally[k].total; });
        ses.textContent = keys.length ? t.session(keys.length, f, tt) : '';
      }
    }

    /* ---------- pins ---------- */
    function schedule() {
      if (raf) return;
      raf = root.requestAnimationFrame(function () { raf = 0; layoutPins(); });
    }
    function relRect(node) {
      var s = stageEl.getBoundingClientRect(), r = node.getBoundingClientRect();
      return { left: r.left - s.left, top: r.top - s.top, width: r.width, height: r.height };
    }
    // After Reveal, a verdict tag sits just outside its box so it never covers the words, a badge
    // ("Best value") or Veto's numbered marker: to the right if that spot is free, else above the
    // top-left corner (shifted clear of the marker), else above the top-right corner.
    function tagSpot(r, others, sw) {
      var W = 72, H = 22, cy = r.top + r.height / 2;
      var cands = [
        { l: r.left + r.width + 8, tp: cy, cls: ' out', box: [r.left + r.width + 8, cy - H / 2, r.left + r.width + 8 + W, cy + H / 2] },
        { l: r.left + 16, tp: r.top + 4, cls: ' tl', box: [r.left + 16, r.top + 4 - H, r.left + 16 + W, r.top] },
        { l: r.left + r.width, tp: r.top + 4, cls: ' tr', box: [r.left + r.width - W, r.top + 4 - H, r.left + r.width, r.top] }
      ];
      function hits(b) {
        for (var i = 0; i < others.length; i++) {
          var o = others[i];
          if (o.left <= r.left + 1 && o.top <= r.top + 1 && o.left + o.width >= r.left + r.width - 1 && o.top + o.height >= r.top + r.height - 1) continue;   // the box itself or a wrapper around it
          if (b[0] < o.left + o.width && b[2] > o.left && b[1] < o.top + o.height && b[3] > o.top) return true;
        }
        return false;
      }
      for (var i = 0; i < cands.length; i++) {
        var c = cands[i];
        if (c.box[0] >= 2 && c.box[2] <= sw - 2 && c.box[1] >= 2 && !hits(c.box)) return c;
      }
      return cands[r.left + r.width + 8 + W <= sw - 2 ? 0 : 2];
    }
    function markRects() {
      var out = [];
      if (!siteEl) return out;
      Array.prototype.forEach.call(siteEl.querySelectorAll('[data-veto-id]'), function (n) {
        var b = boxOf(n);
        if (!visible(b)) return;
        var r = relRect(b);
        if (r.width > 0 && r.height > 0) out.push({ left: r.left - 4, top: r.top - 4, width: r.width + 8, height: r.height + 8 });
      });
      return out;
    }
    // Pins are keyed and reused, so a scene timer ticking every second only moves them
    // (no re-created nodes, no replayed pop-in animation).
    var pinNodes = {};
    function layoutPins() {
      if (!pinsEl || !stageEl) return;
      var t = L();
      var want = [];   // { key, cls, html, l, tp, w, h }
      var res = state.revealed ? lastResult : null;
      var sw = stageEl.clientWidth;
      if (res && !vetoHandle) {   // fallback highlights only when Veto's own markup is not on screen
        res.tricks.forEach(function (tr, ti) {
          tr.els.forEach(function (n, ni) {
            if (!visible(n)) return;
            var r = relRect(boxOf(n));
            want.push({ key: 'h' + ti + '_' + ni, cls: 'ln-hl', html: '', l: r.left - 3, tp: r.top - 3, w: r.width + 6, h: r.height + 6 });
          });
        });
      }
      var others = res ? markRects() : [];
      state.picks.forEach(function (p, i) {
        var n = findEl(p.id);
        if (!n || !visible(n)) return;
        var bx = boxOf(n), r = relRect(bx);
        var st = res ? (res.pickState[p.id] || 'wrong') : '';
        want.push({ key: 'b' + p.id, cls: 'ln-box' + (st ? ' ' + st : ''), html: '', l: r.left - 4, tp: r.top - 4, w: r.width + 8, h: r.height + 8 });
        var inner = !res ? String(i + 1) : st === 'found' ? esc(t.found) : esc(t.fine);
        // Before Reveal: a numbered pin where you tapped. After: a tag just outside the box, so the
        // verdict never covers the words (or a badge such as "Best value") it is about: to the right
        // when there is room, else above its top-left corner.
        var px, py, pcls = '';
        if (res) {
          var spot = tagSpot(r, others, sw);
          px = spot.l; py = spot.tp; pcls = spot.cls;
        } else {
          px = bx !== n ? Math.min(r.left + r.width, sw - 6) : r.left + p.fx * r.width;
          py = bx !== n ? Math.max(12, r.top) : r.top + p.fy * r.height;
        }
        want.push({ key: 'p' + p.id, cls: 'ln-pin' + (st ? ' ' + st : '') + pcls, html: inner, l: px, tp: py });
      });
      if (res) {
        res.tricks.forEach(function (tr, ti) {
          if (tr.found || !tr.els.length || !tr.veto) return;
          var n = tr.els.filter(visible)[0];
          if (!n) return;
          var r = relRect(boxOf(n));
          var spot = tagSpot(r, others, sw);
          want.push({ key: 'm' + ti, cls: 'ln-pin missed' + spot.cls, html: esc(t.missed), l: spot.l, tp: spot.tp });
        });
      }
      var keep = {};
      want.forEach(function (w) {
        keep[w.key] = 1;
        var node = pinNodes[w.key];
        if (!node || node.getAttribute('data-sig') !== w.cls + '|' + w.html) {
          if (node && node.parentNode) node.parentNode.removeChild(node);
          node = doc.createElement('span');
          node.className = w.cls;
          node.innerHTML = w.html;
          node.setAttribute('data-sig', w.cls + '|' + w.html);
          pinsEl.appendChild(node);
          pinNodes[w.key] = node;
        }
        node.style.left = w.l.toFixed(1) + 'px';
        node.style.top = w.tp.toFixed(1) + 'px';
        if (w.w != null) { node.style.width = w.w.toFixed(1) + 'px'; node.style.height = w.h.toFixed(1) + 'px'; }
      });
      Object.keys(pinNodes).forEach(function (k) {
        if (keep[k]) return;
        var node = pinNodes[k];
        if (node && node.parentNode) node.parentNode.removeChild(node);
        delete pinNodes[k];
      });
    }

    /* ---------- Veto ---------- */
    function analyze() {
      var sc = currentScene();
      var res = { report: null, source: 'none' };
      if (!sc || !siteEl) return res;
      var url = 'https://' + (sc.domain || 'site.example') + '/';
      var opts = { useTiny: true, context: { minor: !!settings.minor } };
      try {
        if (V.sensor && typeof V.sensor.snapshot === 'function' && typeof V.analyze === 'function') {
          res.report = V.analyze(V.sensor.snapshot(siteEl, { url: url, title: sc.name }), opts);
          res.source = 'sensor';
        } else if (typeof V.htmlToSnapshot === 'function' && typeof V.analyze === 'function') {
          res.report = V.analyze(V.htmlToSnapshot(sc.html({ lang: sc.lang || 'en' }), { trusted: true, url: url, title: sc.name }), opts);
          res.source = 'html';
        }
      } catch (e) {
        if (root.console) console.warn('[learn] Veto analysis failed, using scene hints', e);
        res = { report: null, source: 'none' };
      }
      return res;
    }

    function buildTricks(report) {
      var sc = currentScene();
      var tricks = [];
      if (report && report.findings && report.findings.length) {
        report.findings.forEach(function (f, i) {
          var ids = (f.elementIds || []).filter(function (id, j, a) { return a.indexOf(id) === j; });
          var els = ids.map(findEl).filter(Boolean);
          var ev = (f.evidence || []).filter(function (x) { return x && x.quote; })[0];
          tricks.push({
            key: 'f' + i, pattern: f.pattern, els: els,
            ids: els.map(function (n) { return n.getAttribute('data-veto-id'); }),
            title: pickL(f.title), explain: pickL(f.explain), ask: pickL(f.ask),
            quote: ev ? ev.quote : '', hint: '', found: false, veto: true
          });
        });
      }
      (sc && sc.learn || []).forEach(function (l) {
        if (!l || !l.elementId) return;
        var owner = tricks.filter(function (tr) { return tr.ids.indexOf(l.elementId) >= 0; })[0];
        if (owner) { if (!owner.hint) owner.hint = pickL(l.hint); return; }
        var n = findEl(l.elementId);
        tricks.push({ key: 'l' + l.elementId, pattern: l.pattern || null, els: n ? [n] : [], ids: n ? [l.elementId] : [],
          title: '', explain: '', ask: '', quote: '', hint: pickL(l.hint), found: false, veto: !report });
      });
      return tricks;
    }

    // Score = Veto's own tricks you can tap. One mark earns at most one trick (a mark on a pack that
    // two tricks share counts once), so "You found 3" never exceeds the marks made. Marks on a site's
    // extra tip (not a Veto finding) count as good catches, outside the score.
    function score(tricks) {
      var pickState = {};
      var vt = tricks.filter(function (tr) { return tr.els.length && tr.veto; });
      var hits = state.picks.map(function (p) {
        var pe = findEl(p.id);
        var on = function (tr) { return tr.els.some(function (n) { return pe && (n === pe || n.contains(pe)); }); };
        var any = tricks.filter(on);
        pickState[p.id] = any.length ? 'found' : 'wrong';
        return vt.map(function (tr, j) { return on(tr) ? j : -1; }).filter(function (j) { return j >= 0; });
      });
      var owner = vt.map(function () { return -1; });
      function augment(i, seen) {
        for (var k = 0; k < hits[i].length; k++) {
          var j = hits[i][k];
          if (seen[j]) continue;
          seen[j] = 1;
          if (owner[j] < 0 || augment(owner[j], seen)) { owner[j] = i; return true; }
        }
        return false;
      }
      hits.forEach(function (h, i) { augment(i, {}); });
      vt.forEach(function (tr, j) { tr.found = owner[j] >= 0; });
      var extra = 0;
      tricks.forEach(function (tr) {
        if (tr.veto || !tr.els.length) return;
        tr.found = state.picks.some(function (p) { var pe = findEl(p.id); return pe && tr.els.some(function (n) { return n === pe || n.contains(pe); }); });
        if (tr.found) extra++;
      });
      var found = vt.filter(function (tr) { return tr.found; }).length;
      var wrong = state.picks.filter(function (p) { return pickState[p.id] === 'wrong'; });
      return { pickState: pickState, total: vt.length, found: found, wrong: wrong, extra: extra };
    }

    function doReveal(quiet) {
      var sc = currentScene();
      if (!sc || !siteEl) return;
      var a = analyze();
      var tricks = buildTricks(a.report);
      var s = score(tricks);
      lastResult = { tricks: tricks, pickState: s.pickState, total: s.total, found: s.found, wrong: s.wrong, extra: s.extra, report: a.report, source: a.source };
      state.revealed = true;
      tally[sc.id] = { found: s.found, total: s.total, wrong: s.wrong.length };
      if (!quiet && state.view === 'class' && cls && cls.phase === 'play') {
        cls.results[cls.round - 1] = { scene: sc.id, found: s.found, missed: s.total - s.found, wrong: s.wrong.length, total: s.total,
          secs: Math.max(0, Math.round((Date.now() - cls.t0) / 1000)) };
        cls.phase = cls.round === 1 ? 'revealed' : 'done';
        saveClass();
        renderClass();
      }

      if (vetoHandle) { try { vetoHandle.destroy(); } catch (e) {} vetoHandle = null; }
      if (a.report && a.source === 'sensor' && typeof V.sensor.mount === 'function' && a.report.findings && a.report.findings.length) {
        // In Learn we show Veto's marks only. The pause screen is explained in words below,
        // so it does not cover the page the player is studying.
        var r = {};
        for (var k in a.report) r[k] = a.report[k];
        var d = a.report.decision || {};
        r.decision = {};
        for (var k2 in d) r.decision[k2] = d[k2];
        if (r.decision.action === 'pause') { r.decision.action = 'flag'; r.decision.pauseSeconds = 0; }
        try { vetoHandle = V.sensor.mount(siteEl, r, { lang: lang(), mode: 'markup', minor: !!settings.minor }); }
        catch (e) { vetoHandle = null; if (root.console) console.warn('[learn] Veto markup failed', e); }
      }
      updateSide();
      renderResult();
      schedule();
      var pk = el.querySelector('.ln-pick[data-scene="' + cssEsc(sc.id) + '"] small');
      if (pk && !pk.querySelector('.done')) pk.insertAdjacentHTML('beforeend', '<span class="done">' + esc(L().played) + '</span>');
      if (!quiet) V.showResult(sideEl && sideEl.querySelector('#ln-res > p'), { focus: true });
    }

    function renderResult() {
      var box = sideEl && sideEl.querySelector('#ln-res');
      if (!box || !lastResult) return;
      var t = L(), R = lastResult;
      var html = '';
      var other = R.tricks.filter(function (tr) { return !tr.els.length && (tr.title || tr.hint); });
      if (R.total === 0 && other.length) {
        html += '<p class="ln-verdict">' + esc(t.untappable) + '</p>';
      } else if (R.total === 0) {
        html += '<p class="ln-score">' + esc(R.wrong.length ? t.honestW : t.honest0) + '</p>';
      } else {
        // Veto's count is the engine's own tally (tricks + gaps), the number the Veto card shows on a live page.
        var rc = R.report && R.report.counts;
        var vetoN = rc && typeof rc.total === 'number' ? rc.total
          : R.report ? (R.report.findings || []).length + (R.report.truthGaps || []).length : R.total;
        if (vetoN < R.total) vetoN = R.total;
        html += '<p class="ln-score">' + esc(t.scoreOf(R.found, R.total, vetoN)).replace(/(\d+)/g, '<b>$1</b>') + '</p>' +
          (R.extra ? '<p class="small">' + esc(t.extraN(R.extra)) + '</p>' : '') +
          (R.wrong.length ? '<p class="small">' + esc(t.wrongN(R.wrong.length)) + '.</p>' : '');
        var v = R.found === R.total ? (R.wrong.length ? t.vAllW : t.vAll) : R.found === 0 ? t.vNone : t.vSome;
        html += '<p class="ln-verdict">' + esc(v) + '</p>';
      }
      if (state.view !== 'class') html += '<p class="ln-nextrow"><button type="button" class="link" data-act="next">' + esc(t.next) + '</button></p>';
      var stk = R.report && R.report.stacked;
      if (stk && (stk.codes || []).length > 1) html += '<p class="ln-note">' + esc(t.stacked(stk.codes.length)) + '</p>';
      if (R.source !== 'sensor' && R.source !== 'html') html += '<p class="small">' + esc(t.fromScene) + '</p>';

      // Read the results in page order, the way the player scanned the page.
      var tappable = R.tricks.filter(function (tr) { return tr.els.length; }).sort(function (a, b) {
        if (a.els[0] === b.els[0]) return 0;
        return a.els[0].compareDocumentPosition(b.els[0]) & 4 ? -1 : 1;
      });
      var dc = decoyLine(R.report);
      if (tappable.length) {
        var dcDone = false;
        html += '<ol class="ln-tricks">' + tappable.map(function (tr) {
          var extra = '';
          if (dc && !dcDone && tr.ids.indexOf(dc.id) >= 0) { extra = dc.text; dcDone = true; }
          return trickHTML(tr, extra);
        }).join('') + '</ol>';
      }
      if (R.wrong.length && R.total > 0) {
        html += '<ol class="ln-tricks">' + R.wrong.map(function (p) {
          var n = findEl(p.id);
          return '<li><div class="hd"><span class="ln-st">' + esc(t.fine) + '</span>' +
            '<button type="button" class="link" data-show="' + esc(p.id) + '">' + esc(t.show) + '</button></div>' +
            '<p><b>' + (n ? sceneGloss(elText(n), '', n) : esc(p.id)) + '</b></p><p class="small">' + esc(t.fineExplain) + '</p></li>';
        }).join('') + '</ol>';
      }
      if (other.length) {
        html += (R.total ? '<p class="ln-sub">' + esc(t.notTappable) + '</p>' : '') + '<ol class="ln-tricks">' + other.map(function (tr) { return trickHTML(tr); }).join('') + '</ol>';
      }
      var secs = pauseLength(R.report);
      if (secs) html += '<p class="ln-note">' + esc(t.pause(secs)) + '</p>';
      box.innerHTML = html;
    }

    // How long the live pause would last, the way core/veto-sensor.js counts it: the engine's wait (30 s for
    // money, 60 s for safety), 30 s at a sign-up whose promise its fine print contradicts, at most 20 s under 16.
    function pauseLength(report) {
      if (!report) return 0;
      var d = report.decision || {};
      var s = d.action === 'pause' ? Math.round(Number(d.pauseSeconds) || 0) : 0;
      var binding = { min_term: 1, auto_renew: 1, cancel_fee: 1, free_trial_converts: 1 };
      if (!s && (report.truthGaps || []).some(function (g) { return binding[g.kind]; })) s = 30;
      if (s && settings.minor && s > 20) s = 20;
      return s;
    }
    // "Best value" on the pack the page ticked for you: say what it really costs, from Veto's true cost.
    function decoyLine(report) {
      var tc = report && report.trueCost, pk = tc && tc.picked;
      if (!pk || pk.cheapest || !pk.overpay || !(pk.overpay.amount > 0) || !tc.item || !tc.spend) return null;
      var loc = { en: 'en-IE', nl: 'nl-BE', fr: 'fr-BE', de: 'de-DE' }[lang()] || 'en-IE';
      var num = function (n) { try { return new Intl.NumberFormat(loc).format(n); } catch (e) { return String(n); } };
      var eur = function (m) { try { return new Intl.NumberFormat(loc, { style: 'currency', currency: m.currency || 'EUR' }).format(m.amount); } catch (e) { return '€' + m.amount; } };
      var mine = pk.price / pk.units;
      var perUnit = (tc.bundles || []).every(function (b) { return !(b.units > 0) || mine <= b.price / b.units + 1e-9; });
      var unit = String(tc.unit || '');
      return { id: pk.elementId, text: L().decoy({
        perUnit: perUnit, one: unit.replace(/s$/, ''), need: num(tc.item.units) + (unit ? ' ' + unit : ''),
        left: num(pk.leftoverUnits || 0), more: eur(pk.overpay), cheap: eur(tc.spend)
      }) };
    }
    function cardFor(pid) {
      for (var i = 0; i < CARDS.length; i++) if (CARDS[i].id === pid) return CARDS[i];
      return null;
    }
    function trickName(tr) {
      var card = cardFor(tr.pattern);
      return tr.title || (card ? pickL(card.name) : '') || (tr.els[0] ? '“' + elText(tr.els[0]) + '”' : L().trick);
    }
    // text of a page element, kept in the page's own language with an English gloss under it (fixed scene text only)
    function sceneGloss(text, cls, el) {
      var sc = currentScene();
      return V.gloss && sc ? V.gloss.block(text, sc.lang, cls, el && elText(el, sc)) : esc(text);
    }
    function trickHTML(tr, more) {
      var t = L();
      var card = cardFor(tr.pattern);
      var title = trickName(tr);
      var explain = tr.explain || tr.hint || (card ? pickL(card.plain) : '');
      // No generic fallback question: a stock line repeated under unrelated tips reads as filler.
      var ask = tr.ask || (card ? pickL(card.ask) : '');
      var extraHint = tr.explain && tr.hint && tr.hint !== tr.explain ? tr.hint : '';
      var chip = !tr.els.length ? '<span class="ln-st">' + esc(t.trick) + '</span>'
        : tr.found ? '<span class="ln-st got">' + esc(t.found) + '</span>'
        : !tr.veto ? '<span class="ln-st">' + esc(t.tip) + '</span>'
        : '<span class="ln-st miss">' + esc(t.missed) + '</span>';
      var titleHtml = (!tr.title && !card && tr.els[0] && V.gloss && currentScene()) ? V.gloss.inline(elText(tr.els[0]), currentScene().lang, elText(tr.els[0], currentScene())) : esc(title);
      return '<li><div class="hd">' + chip +
        (tr.ids.length ? '<button type="button" class="link" data-show="' + esc(tr.ids[0]) + '">' + esc(t.show) + '</button>' : '') + '</div>' +
        '<h3>' + titleHtml + '</h3>' +
        (explain ? '<p>' + esc(explain) + '</p>' : '') +
        (extraHint ? '<p class="small">' + esc(extraHint) + '</p>' : '') +
        (more ? '<p>' + esc(more) + '</p>' : '') +
        (tr.quote ? '<p>' + sceneGloss(tr.quote, 'q') + '</p>' : '') +
        (ask ? '<p class="ln-ask"><b>' + esc(t.ask) + ':</b> ' + esc(ask) + '</p>' : '') + '</li>';
    }

    function hint() {
      var a = analyze();
      var tricks = buildTricks(a.report);
      var n = tricks.filter(function (tr) { return tr.els.length && tr.veto; }).length;
      var t = L();
      state.hintMsg = n ? t.hintN(n) : t.hintZero;
      updateSide();
    }

    function resetScene(nextScene) {
      state.picks = [];
      state.revealed = false;
      state.hintMsg = '';
      state.mode = 'mark';
      lastResult = null;
      if (nextScene) state.sceneId = nextScene;
      teardownScene();
      var btns = el.querySelectorAll('.ln-pick');
      for (var i = 0; i < btns.length; i++) btns[i].setAttribute('aria-pressed', btns[i].getAttribute('data-scene') === state.sceneId ? 'true' : 'false');
      renderPlay();
    }

    function showEl(id) {
      var n = findEl(id);
      if (!n) return;
      try { n.scrollIntoView({ block: 'center', behavior: motion() ? 'smooth' : 'auto' }); } catch (e) { n.scrollIntoView(); }
    }

    /* ---------- cards ---------- */
    function deckHTML() {
      var t = L();
      var aud = V.audit && V.audit.patterns;
      return '<div class="ln-deckwrap" data-veto-ignore><div class="ln-deck" tabindex="0" role="region" aria-roledescription="carousel" aria-label="' + esc(t.cardsH) + '">' +
        CARDS.map(function (c, i) {
          var a = aud && aud[c.id];
          return '<article class="ln-card" role="group" aria-roledescription="slide" aria-label="' + esc(c.id + ', ' + t.cardOf(i + 1, CARDS.length)) + '">' +
            '<div class="ill">' + (ILL[c.id] || '') + '</div>' +
            '<h3>' + esc(pickL(c.name)) + '</h3>' +
            '<p>' + esc(pickL(c.plain)) + '</p>' +
            (a && a.observed ? '<p class="aud">' + esc(t.inAudit(a.hits, a.observed)) + '</p>' : '') +
            '<p class="ln-ask"><b>' + esc(t.ask) + ':</b> ' + esc(pickL(c.ask)) + '</p>' +
          '</article>';
        }).join('') + '</div>' +
        '<div class="ln-decknav"><button type="button" class="btn secondary small prev" data-deck="-1">' + esc(t.prev) + '</button>' +
        '<span class="pos" aria-live="polite" id="ln-pos"></span>' +
        '<button type="button" class="btn secondary small" data-deck="1">' + esc(t.nextC) + '</button></div></div>';
    }
    function deckCards() { return deckEl ? deckEl.querySelectorAll('.ln-card') : []; }
    function deckPad() { return 4; }
    function deckIndexNow() {
      var cards = deckCards(), best = 0, bestD = Infinity;
      for (var i = 0; i < cards.length; i++) {
        var d = Math.abs(cards[i].offsetLeft - deckPad() - deckEl.scrollLeft);
        if (d < bestD) { bestD = d; best = i; }
      }
      return best;
    }
    function deckGo(i, smooth) {
      var cards = deckCards();
      if (!cards.length) return;
      i = Math.max(0, Math.min(cards.length - 1, i));
      var left = cards[i].offsetLeft - deckPad();
      try { deckEl.scrollTo({ left: left, behavior: smooth && motion() ? 'smooth' : 'auto' }); }
      catch (e) { deckEl.scrollLeft = left; }
      state.deckIndex = i;
      updateDeckNav(i);
    }
    function updateDeckNav(idx) {
      if (!deckEl) return;
      var cards = deckCards(), n = cards.length;
      var i = idx == null ? deckIndexNow() : idx;
      var max = deckEl.scrollWidth - deckEl.clientWidth;
      var atEnd = deckEl.scrollLeft >= max - 2;
      // How many cards fit side by side, to show a range on wide screens.
      var per = 1;
      if (cards.length > 1) {
        var step = cards[1].offsetLeft - cards[0].offsetLeft;
        if (step > 0) per = Math.max(1, Math.floor((deckEl.clientWidth + 16) / step));
      }
      if (atEnd && idx == null) i = Math.max(0, n - per);
      var prev = el.querySelector('[data-deck="-1"]'), next = el.querySelector('[data-deck="1"]');
      // aria-disabled, not disabled: the arrow just pressed must not drop the focus at either end
      if (prev) prev.setAttribute('aria-disabled', String(i <= 0 && deckEl.scrollLeft <= 2));
      if (next) next.setAttribute('aria-disabled', String(atEnd || i >= n - 1));
      var pos = el.querySelector('#ln-pos');
      var t = L();
      if (pos) pos.textContent = per > 1 ? (i + 1) + '–' + Math.min(n, i + per) + ' / ' + n : t.cardOf(i + 1, n);
    }
    function onDeckScroll() {
      if (deckRaf) return;
      deckRaf = root.requestAnimationFrame(function () { deckRaf = 0; state.deckIndex = deckIndexNow(); updateDeckNav(); });
    }
    function onDeckKey(e) {
      var k = e.key;
      if (k === 'ArrowRight') { e.preventDefault(); deckGo(deckIndexNow() + 1, true); }
      else if (k === 'ArrowLeft') { e.preventDefault(); deckGo(deckIndexNow() - 1, true); }
      else if (k === 'Home') { e.preventDefault(); deckGo(0, true); }
      else if (k === 'End') { e.preventDefault(); deckGo(CARDS.length - 1, true); }
    }
    function bindDeck() {
      if (!deckEl) return;
      deckEl.addEventListener('scroll', onDeckScroll, { passive: true });
      deckEl.addEventListener('keydown', onDeckKey);
      deckGo(state.deckIndex, false);
      root.requestAnimationFrame(function () { updateDeckNav(); });
    }

    /* ---------- teachers + help ---------- */
    function teachHTML() {
      var n = TN[lang()];
      var li = function (arr) { return '<ul>' + arr.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>'; };
      return '<details class="ln-teach"><summary id="ln-teach-h">' + esc(n.h) + '</summary>' +
        '<p class="aim">' + esc(n.aim) + '</p>' +
        '<p><a href="#learn:class" data-view="class">' + esc(TC[lang()].cls) + '</a></p>' +
        '<h3>' + esc(n.prepH) + '</h3>' + li(n.prep) +
        '<h3>' + esc(n.planH) + '</h3><ol>' +
          n.plan.map(function (s) { return '<li><b>' + esc(s[0]) + '</b><span>' + esc(s[1]) + '</span></li>'; }).join('') + '</ol>' +
        '<h3>' + esc(n.askH) + '</h3>' + li(n.ask) +
        '<h3>' + esc(n.careH) + '</h3><p>' + esc(n.care) + '</p>' +
        '<h3>' + esc(n.privH) + '</h3><p class="small">' + esc(n.priv) + '</p>' +
        '<h3>' + esc(n.resH) + '</h3><p class="small">' + esc(n.res) + '</p>' +
      '</details>';
    }
    function helpHTML() {
      var t = L();
      // help for the reader's country (read on this device by the engine); Belgium keeps its own services
      var c = '';
      var chosen = (app.settings && app.settings.country) || (settings && settings.country);
      if (chosen && chosen !== 'auto') c = chosen;
      else { try { c = typeof V.deviceCountry === 'function' ? V.deviceCountry() : ''; } catch (e) { c = ''; } }
      var head = '<div class="panel ln-helpbox">' + '<h2>' + esc(t.helpH) + '</h2><p>' + esc(t.helpP) + '</p>';
      if (c === 'BE') return head + '<ul><li>' + esc(t.helpCF) + ' (childfocus.be)</li>' + (t.helpYT ? '<li>' + esc(t.helpYT) + ' (telefonhilfe.be)</li>' : '') + '<li>' + esc(t.helpSW) + ' (safeonweb.be)</li></ul></div>';
      var d = V.SCAM_DESK && V.SCAM_DESK[c];
      var to = d ? d.name + ' (' + d.contact + ')' : 'csirtsnetwork.eu';
      // the country's line for young people, from the one table in the engine; else a finder, with no number claimed
      var line = typeof V.helpline === 'function' ? V.helpline(c, 'child') : null;
      var yl = line && line.id !== 'findahelpline' ? t.helpYoung.replace('{name}', pickL(line.name)).replace('{number}', line.contact) : t.helpFind;
      return head + '<ul><li>' + esc(yl) + '</li><li>' + esc(t.helpRep.replace('{name}', to)) + '</li></ul></div>';
    }

    /* ---------- events ---------- */
    function onClick(e) {
      var n = e.target && e.target.closest ? e.target.closest('[data-scene],[data-mode],[data-act],[data-show],[data-deck],[data-view],[data-cls]') : null;
      if (!n || !el.contains(n) || (stageEl && stageEl.contains(n))) return;
      if (n.hasAttribute('data-view')) {
        var v = n.getAttribute('data-view') === 'class' ? 'class' : 'free';
        if (n.tagName === 'A') e.preventDefault();
        if (v !== state.view) {
          state.view = v; state.picks = []; state.revealed = false; state.hintMsg = ''; lastResult = null;
          if (v === 'free') state.sceneId = null;
          render();
        }
        var dest = el.querySelector(v === 'class' ? '#ln-class' : '#ln-play');
        if (dest && dest.scrollIntoView) { try { dest.scrollIntoView({ block: 'start', behavior: motion() ? 'smooth' : 'auto' }); } catch (er) {} }
        var tgt = v === 'class' ? el.querySelector('[data-cls="start"],[data-cls="next"],#ln-reveal') : el.querySelector('.ln-pick[aria-pressed=true]');
        if (!tgt) tgt = el.querySelector('[data-view="' + v + '"]');
        if (tgt) tgt.focus({ preventScroll: true });
        return;
      }
      if (n.hasAttribute('data-cls')) {
        if (n.getAttribute('data-cls') === 'resume') resumeClass();
        else if (!n.disabled) onClassAction(n.getAttribute('data-cls'));
        return;
      }
      if (n.hasAttribute('data-scene')) {
        var id = n.getAttribute('data-scene');
        if (id !== state.sceneId || state.revealed) resetScene(id);
        return;
      }
      if (n.hasAttribute('data-mode')) {
        if (state.revealed) return;
        state.mode = n.getAttribute('data-mode');
        state.hintMsg = '';
        updateSide();
        return;
      }
      if (n.hasAttribute('data-show')) { showEl(n.getAttribute('data-show')); return; }
      if (n.hasAttribute('data-deck')) { if (n.getAttribute('aria-disabled') !== 'true') deckGo(deckIndexNow() + (+n.getAttribute('data-deck')), true); return; }
      var act = n.getAttribute('data-act');
      if (act === 'page-en') {
        V.sceneEn.set(!currentScene().original);
        teardownScene();
        renderPlay();
        var again = el.querySelector('[data-act=page-en]');
        if (again) again.focus({ preventScroll: true });
      } else if (act === 'skip') {
        e.preventDefault();   // the hash belongs to the router
        var go = sideEl && sideEl.querySelector('#ln-reveal');
        if (go) go.focus();
      } else if (act === 'reveal') { if (!state.revealed) doReveal(false); }
      else if (act === 'hint') hint();
      else if (act === 'again') { resetScene(null); focusSame('again'); }
      else if (act === 'next') {
        var list = allScenes(), i = 0;
        for (var k = 0; k < list.length; k++) if (list[k].id === state.sceneId) i = k;
        var nx = list[(i + 1) % list.length];
        resetScene(nx ? nx.id : null);
        var pb = el.querySelector('.ln-pick[aria-pressed=true]');
        if (pb && pb.scrollIntoView) { try { pb.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (er) {} }
        focusSame('next');
      }
    }
    // the play column is rebuilt for a new round: focus the same button in the new one
    function focusSame(act) {
      var b = sideEl && sideEl.querySelector('[data-act="' + act + '"]');
      if (b) b.focus();
    }
    el.addEventListener('click', onClick);
    el.addEventListener('change', onClassChange);
    function onResize() { schedule(); updateDeckNav(); }
    root.addEventListener('resize', onResize);

    var unsub = app.onSettings ? app.onSettings(function (s, changed) {
      settings = app.settings || s || settings;
      if (!changed || changed.indexOf('lang') >= 0 || changed.indexOf('minor') >= 0 || changed.indexOf('country') >= 0) {
        var sy = root.scrollY;
        render();
        try { root.scrollTo(0, sy); } catch (e) {}
      }
    }) : null;

    if ((app.route && app.route.param === 'class') || (cls && cls.phase !== 'setup')) state.view = 'class';
    render();

    return function cleanup() {
      teardownScene();
      el.removeEventListener('click', onClick);
      el.removeEventListener('change', onClassChange);
      root.removeEventListener('resize', onResize);
      root.clearTimeout(toastTimer);
      if (deckRaf) root.cancelAnimationFrame(deckRaf);
      if (typeof unsub === 'function') unsub();
    };
  }

  (V.views = V.views || []).push({ id: 'learn', title: 'Learn', order: 9, mount: mount });
  // For tests and other views: the card content (P1-P8, EN/NL/FR).
  V.learnCards = CARDS;
})(typeof globalThis !== 'undefined' ? globalThis : this);
