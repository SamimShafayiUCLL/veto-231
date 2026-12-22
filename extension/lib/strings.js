/* Veto extension: every word a Veto user sees in the popup, the settings page and the on-page
   commit-moment note, in EN, NL, FR and DE. Classic script; attaches to Veto.ext. No DOM access. */
(function (root) {
  'use strict';
  if (root.Veto && root.Veto.skip) return;   // a frame too small to show anything (lib/frame.js)
  var V = root.Veto = root.Veto || {};
  var X = V.ext = V.ext || {};

  var LANGS = ['en', 'nl', 'fr', 'de'];

  var S = {
    tagline: {
      en: 'Reads the small print before you click.',
      nl: 'Leest de kleine lettertjes voor je klikt.',
      fr: 'Lit les petits caractères avant que vous cliquiez.',
      de: 'Liest das Kleingedruckte, bevor du klickst.'
    },

    // ---- popup: status
    'level.clear': { en: 'No tricks found', nl: 'Geen trucs gevonden', fr: 'Aucun piège trouvé', de: 'Keine Tricks gefunden' },
    'level.caution': { en: 'Caution', nl: 'Opgelet', fr: 'Attention', de: 'Vorsicht' },
    'level.high': { en: 'High pressure', nl: 'Hoge druk', fr: 'Forte pression', de: 'Hoher Druck' },
    pressure: { en: 'Pressure', nl: 'Druk', fr: 'Pression', de: 'Druck' },
    'tricks.one': { en: '1 trick found', nl: '1 truc gevonden', fr: '1 piège trouvé', de: '1 Trick gefunden' },
    'tricks.other': { en: '{n} tricks found', nl: '{n} trucs gevonden', fr: '{n} pièges trouvés', de: '{n} Tricks gefunden' },
    'gaps.one': { en: '1 promise the fine print breaks', nl: '1 belofte die de kleine letters breken', fr: '1 promesse que les petits caractères contredisent', de: '1 Versprechen, das das Kleingedruckte bricht' },
    'gaps.other': { en: '{n} promises the fine print breaks', nl: '{n} beloftes die de kleine letters breken', fr: '{n} promesses que les petits caractères contredisent', de: '{n} Versprechen, die das Kleingedruckte bricht' },
    checkedIn: {
      en: 'Checked in {ms} ms, on this device.',
      nl: 'Gecontroleerd in {ms} ms, op dit toestel.',
      fr: 'Vérifié en {ms} ms, sur cet appareil.',
      de: 'In {ms} ms geprüft, auf diesem Gerät.'
    },
    nothingFound: {
      en: 'Nothing pushy found on this page.',
      nl: 'Niets opdringerigs gevonden op deze pagina.',
      fr: 'Rien de pressant trouvé sur cette page.',
      de: 'Hier wird nichts Aufdringliches gefunden.'
    },
    nothingFoundSub: {
      en: 'Veto stays quiet when a page plays fair.',
      nl: 'Veto blijft stil als een pagina eerlijk speelt.',
      fr: 'Veto reste discret quand une page joue franc jeu.',
      de: 'Veto bleibt ruhig, wenn eine Seite fair spielt.'
    },
    'decision.allow': { en: 'Nothing to do', nl: 'Niets te doen', fr: 'Rien à faire', de: 'Nichts zu tun' },
    'decision.flag': { en: 'Marked on the page', nl: 'Aangeduid op de pagina', fr: 'Signalé sur la page', de: 'Auf der Seite markiert' },
    'decision.pause': { en: 'Pause before you pay', nl: 'Pauzeer voor je betaalt', fr: 'Faites une pause avant de payer', de: 'Pause vor dem Bezahlen' },
    pauseFor: { en: '{s} second pause', nl: 'Pauze van {s} seconden', fr: 'Pause de {s} secondes', de: '{s} Sekunden Pause' },
    pauseOffNote: {
      en: 'The pause is switched off, so Veto only marks the page.',
      nl: 'De pauze staat uit, dus Veto duidt alleen de pagina aan.',
      fr: 'La pause est désactivée, Veto se contente donc de signaler.',
      de: 'Die Pause ist aus, deshalb markiert Veto nur die Seite.'
    },

    // ---- stakes
    'stake.money': { en: 'Money', nl: 'Geld', fr: 'Argent', de: 'Geld' },
    'stake.data': { en: 'Data', nl: 'Gegevens', fr: 'Données', de: 'Daten' },
    'stake.safety': { en: 'Safety', nl: 'Veiligheid', fr: 'Sécurité', de: 'Sicherheit' },
    'stake.attention': { en: 'Attention', nl: 'Aandacht', fr: 'Attention', de: 'Aufmerksamkeit' },
    atStake: { en: 'At stake', nl: 'Op het spel', fr: 'En jeu', de: 'Worum es geht' },

    // ---- findings
    tricksHead: { en: 'What Veto marked', nl: 'Wat Veto aanduidde', fr: 'Ce que Veto a signalé', de: 'Was Veto markiert hat' },
    askYourself: { en: 'Ask yourself', nl: 'Vraag jezelf af', fr: 'Demandez-vous', de: 'Frag dich' },
    whatToDo: { en: 'What to do', nl: 'Wat je kunt doen', fr: 'Que faire', de: 'Was du tun kannst' },
    gapsHead: { en: 'Says one thing, means another', nl: 'Zegt het ene, bedoelt het andere', fr: 'Dit une chose, en signifie une autre', de: 'Sagt das eine, meint das andere' },
    claimLabel: { en: 'The page says', nl: 'De pagina zegt', fr: 'La page dit', de: 'Die Seite sagt' },
    factLabel: { en: 'The fine print says', nl: 'De kleine letters zeggen', fr: 'Les petits caractères disent', de: 'Das Kleingedruckte sagt' },
    trueCost: { en: 'True cost', nl: 'Echte kostprijs', fr: 'Coût réel', de: 'Echte Kosten' },
    trueCostLine: {
      en: 'You pay {spend}. {left} {unit} are left over that you cannot use ({value}).',
      nl: 'Je betaalt {spend}. Er blijven {left} {unit} over die je niet kunt gebruiken ({value}).',
      fr: 'Vous payez {spend}. Il reste {left} {unit} inutilisables ({value}).',
      de: 'Du zahlst {spend}. {left} {unit} bleiben übrig, die du nicht nutzen kannst ({value}).'
    },
    trueCostSpend: { en: 'You pay {spend} in total.', nl: 'Je betaalt in totaal {spend}.', fr: 'Vous payez {spend} au total.', de: 'Du zahlst insgesamt {spend}.' },

    // ---- fine-print X-ray
    xray: { en: 'Fine-print X-ray', nl: 'Kleine letters doorgelicht', fr: 'Petits caractères à la loupe', de: 'Röntgenblick aufs Kleingedruckte' },
    'x.price': { en: 'Price', nl: 'Prijs', fr: 'Prix', de: 'Preis' },
    'x.priceVaries': { en: 'Depends on what you choose', nl: 'Hangt af van wat je kiest', fr: 'Dépend de ce que vous choisissez', de: 'Hängt davon ab, was du wählst' },
    'x.recurring': { en: 'Renews', nl: 'Verlenging', fr: 'Renouvellement', de: 'Verlängert sich' },
    'x.minTerm': { en: 'Minimum term', nl: 'Minimale looptijd', fr: 'Durée minimale', de: 'Mindestlaufzeit' },
    'x.trialEnds': { en: 'Trial or offer ends', nl: 'Proef of actie stopt', fr: "Fin de l'essai ou de l'offre", de: 'Testphase oder Angebot endet' },
    'x.exitFee': { en: 'Fee to cancel', nl: 'Opzegkosten', fr: 'Frais de résiliation', de: 'Gebühr fürs Kündigen' },
    'x.cancelPath': { en: 'How to cancel', nl: 'Hoe opzeggen', fr: 'Comment résilier', de: 'So kündigst du' },
    'x.humanContact': { en: 'A human to talk to', nl: 'Een mens om mee te praten', fr: 'Un humain à qui parler', de: 'Ein Mensch zum Sprechen' },
    notFound: { en: 'Not stated on this page', nl: 'Niet vermeld op deze pagina', fr: 'Non indiqué sur cette page', de: 'Auf dieser Seite nicht angegeben' },
    yes: { en: 'yes', nl: 'ja', fr: 'oui', de: 'ja' },
    no: { en: 'no', nl: 'nee', fr: 'non', de: 'nein' },

    // ---- help
    helpHead: { en: 'Where to get help', nl: 'Waar je hulp vindt', fr: 'Où trouver de l’aide', de: 'Hier bekommst du Hilfe' },

    // ---- popup: check a message (pasted, or selected on the page)
    msgHead: { en: 'Check a message', nl: 'Bericht nakijken', fr: 'Vérifier un message', de: 'Nachricht prüfen' },
    msgLabel: {
      en: 'Paste a text, chat or e-mail, or use text you selected on the page.',
      nl: 'Plak een sms, chat of e-mail, of gebruik tekst die je op de pagina selecteerde.',
      fr: 'Collez un SMS, un chat ou un e-mail, ou utilisez le texte sélectionné sur la page.',
      de: 'Füge eine SMS, einen Chat oder eine E-Mail ein, oder nimm Text, den du auf der Seite markiert hast.'
    },
    msgUseSel: { en: 'Use the text I selected on the page', nl: 'Gebruik de tekst die ik op de pagina selecteerde', fr: 'Utiliser le texte sélectionné sur la page', de: 'Den auf der Seite markierten Text verwenden' },
    degradedHead: { en: 'Protection is reduced on this page', nl: 'De bescherming is hier beperkt', fr: 'La protection est réduite sur cette page', de: 'Der Schutz ist auf dieser Seite eingeschränkt' },
    degradedSlow: { en: 'This page is heavy, so Veto does not watch every change. It looks again now and then, and whenever you press a button.', nl: 'Deze pagina is zwaar, dus Veto volgt niet elke wijziging. Veto kijkt af en toe opnieuw en telkens als je op een knop drukt.', fr: 'Cette page est lourde : Veto ne suit pas chaque changement. Il regarde de nouveau de temps en temps, et à chaque fois que vous appuyez sur un bouton.', de: 'Diese Seite ist schwer, daher beobachtet Veto nicht jede Änderung. Veto schaut ab und zu erneut hin und jedes Mal, wenn du eine Schaltfläche drückst.' },
    degradedPartial: { en: 'Part of this page was too big to read in full. Veto may have missed something.', nl: 'Een deel van deze pagina was te groot om helemaal te lezen. Veto heeft misschien iets gemist.', fr: 'Une partie de cette page était trop grande pour être lue en entier. Veto a peut-être manqué quelque chose.', de: 'Ein Teil dieser Seite war zu groß, um ihn ganz zu lesen. Veto hat vielleicht etwas übersehen.' },
    degradedRender: { en: 'Veto found something here but could not mark it on the page, and cannot pause the pay button. Take extra care before you pay or sign.', nl: 'Veto vond hier iets maar kon het niet op de pagina aanduiden en kan de betaalknop niet pauzeren. Wees extra voorzichtig voor je betaalt of tekent.', fr: 'Veto a trouvé quelque chose ici mais n’a pas pu le signaler sur la page, et ne peut pas mettre le bouton de paiement en pause. Redoublez de prudence avant de payer ou de signer.', de: 'Veto hat hier etwas gefunden, konnte es aber nicht auf der Seite markieren und kann die Bezahlschaltfläche nicht pausieren. Sei vor dem Bezahlen oder Unterschreiben besonders vorsichtig.' },
    msgCheck: { en: 'Check with Veto', nl: 'Nakijken met Veto', fr: 'Vérifier avec Veto', de: 'Mit Veto prüfen' },
    msgOmit: {
      en: 'Only the first {n} characters were checked. {m} more were left out, so Veto cannot call this message safe. Read the rest yourself.',
      nl: 'Alleen de eerste {n} tekens zijn gecheckt. {m} tekens meer zijn weggelaten, dus Veto kan dit bericht niet veilig noemen. Lees de rest zelf.',
      fr: 'Seuls les {n} premiers caractères ont été vérifiés. {m} de plus ont été laissés de côté, Veto ne peut donc pas dire ce message sûr. Lisez le reste vous-même.',
      de: 'Nur die ersten {n} Zeichen wurden geprüft. {m} weitere blieben außen vor, Veto kann diese Nachricht also nicht sicher nennen. Lies den Rest selbst.'
    },
    msgClear: { en: 'Clear', nl: 'Wissen', fr: 'Effacer', de: 'Leeren' },
    msgEmpty: { en: 'Paste or select a message first.', nl: 'Plak of selecteer eerst een bericht.', fr: 'Collez ou sélectionnez d’abord un message.', de: 'Füge zuerst eine Nachricht ein oder markiere eine.' },
    msgPrivacy: {
      en: 'The text stays in this window. Links are read, never opened. Nothing is sent.',
      nl: 'De tekst blijft in dit venster. Links worden gelezen, nooit geopend. Er wordt niets verstuurd.',
      fr: 'Le texte reste dans cette fenêtre. Les liens sont lus, jamais ouverts. Rien n’est envoyé.',
      de: 'Der Text bleibt in diesem Fenster. Links werden gelesen, nie geöffnet. Es wird nichts gesendet.'
    },
    'msg.safe': { en: 'No scam signs found', nl: 'Geen tekenen van oplichting', fr: 'Aucun signe d’arnaque', de: 'Keine Betrugszeichen gefunden' },
    'msg.care': { en: 'Is someone having a hard time?', nl: 'Heeft iemand het moeilijk?', fr: 'Quelqu’un va mal\u00a0?', de: 'Geht es jemandem schlecht?' },
    'msg.suspicious': { en: 'Suspicious', nl: 'Verdacht', fr: 'Suspect', de: 'Verdächtig' },
    'msg.scam': { en: 'Looks like a scam', nl: 'Lijkt op oplichting', fr: 'Ressemble à une arnaque', de: 'Sieht nach Betrug aus' },
    'msg.danger': { en: 'Danger: get help now', nl: 'Gevaar: zoek nu hulp', fr: 'Danger\u00a0: demandez de l’aide maintenant', de: 'Gefahr: Hol dir jetzt Hilfe' },
    msgSteps: { en: 'What to do now', nl: 'Wat je nu doet', fr: 'Que faire maintenant', de: 'Was du jetzt tun kannst' },
    msgLinks: { en: 'Links in the message', nl: 'Links in het bericht', fr: 'Liens dans le message', de: 'Links in der Nachricht' },
    'risk.low': { en: 'low risk', nl: 'laag risico', fr: 'risque faible', de: 'geringes Risiko' },
    'risk.medium': { en: 'medium risk', nl: 'gemiddeld risico', fr: 'risque moyen', de: 'mittleres Risiko' },
    'risk.high': { en: 'high risk', nl: 'hoog risico', fr: 'risque élevé', de: 'hohes Risiko' },

    // ---- actions
    showOnPage: { en: 'Show on page', nl: 'Toon op de pagina', fr: 'Afficher sur la page', de: 'Auf der Seite zeigen' },
    recheck: { en: 'Check again', nl: 'Opnieuw controleren', fr: 'Vérifier à nouveau', de: 'Noch einmal prüfen' },
    allSettings: { en: 'All settings and privacy', nl: 'Alle instellingen en privacy', fr: 'Tous les réglages et la confidentialité', de: 'Alle Einstellungen und Datenschutz' },
    close: { en: 'Close', nl: 'Sluiten', fr: 'Fermer', de: 'Schließen' },

    // ---- popup: states
    unreachableHead: { en: 'Veto can’t read this page', nl: 'Veto kan deze pagina niet lezen', fr: 'Veto ne peut pas lire cette page', de: 'Veto kann diese Seite nicht lesen' },
    unreachableBrowser: {
      en: 'Browser pages, the settings and add-on stores are closed to every extension. That is a good rule.',
      nl: 'Browserpagina’s, instellingen en add-onwinkels zijn voor elke extensie afgesloten. Dat is een goede regel.',
      fr: 'Les pages du navigateur, les réglages et les boutiques d’extensions sont fermés à toute extension. C’est une bonne règle.',
      de: 'Browserseiten, die Einstellungen und Add-on-Stores sind für jede Erweiterung gesperrt. Das ist eine gute Regel.'
    },
    unreachableReload: {
      en: 'Just installed Veto? Reload the tab once. If that does not help, this is a page no extension can read, such as an add-on store or a PDF.',
      nl: 'Veto net geïnstalleerd? Herlaad het tabblad één keer. Helpt dat niet, dan is dit een pagina die geen enkele extensie kan lezen, zoals een add-onwinkel of een pdf.',
      fr: 'Vous venez d’installer Veto ? Rechargez l’onglet une fois. Si rien ne change, aucune extension ne peut lire cette page, par exemple une boutique d’extensions ou un PDF.',
      de: 'Veto gerade installiert? Lade den Tab einmal neu. Hilft das nicht, kann keine Erweiterung diese Seite lesen, zum Beispiel einen Add-on-Store oder ein PDF.'
    },
    noCore: {
      en: 'Veto could not start on this page. Reload the page once.',
      nl: 'Veto kon op deze pagina niet starten. Herlaad de pagina één keer.',
      fr: 'Veto n’a pas pu démarrer sur cette page. Recharge la page une fois.',
      de: 'Veto konnte auf dieser Seite nicht starten. Lade die Seite einmal neu.'
    },
    errorHead: { en: 'Veto hit an error on this page', nl: 'Veto liep vast op deze pagina', fr: 'Veto a rencontré une erreur sur cette page', de: 'Veto hatte auf dieser Seite einen Fehler' },
    pendingHead: { en: 'Veto is still reading this page', nl: 'Veto leest deze pagina nog', fr: 'Veto lit encore cette page', de: 'Veto liest diese Seite noch' },
    siteOffHead: { en: 'Veto is off on this site', nl: 'Veto staat uit op deze site', fr: 'Veto est désactivé sur ce site', de: 'Veto ist auf dieser Seite aus' },
    siteOffSub: {
      en: 'Nothing on {host} is read while Veto is off here.',
      nl: 'Niets op {host} wordt gelezen zolang Veto hier uit staat.',
      fr: 'Rien sur {host} n’est lu tant que Veto y est désactivé.',
      de: 'Auf {host} wird nichts gelesen, solange Veto hier aus ist.'
    },
    allOffHead: { en: 'Veto is switched off everywhere', nl: 'Veto staat overal uit', fr: 'Veto est désactivé partout', de: 'Veto ist überall ausgeschaltet' },
    allOffSub: {
      en: 'Turn it back on in the settings.',
      nl: 'Zet het weer aan in de instellingen.',
      fr: 'Réactivez-le dans les réglages.',
      de: 'Schalte es in den Einstellungen wieder ein.'
    },
    slowNote: {
      en: 'This page is very large, so Veto checks it once and on request, not on every change.',
      nl: 'Deze pagina is erg groot, dus Veto controleert ze één keer en op vraag, niet bij elke wijziging.',
      fr: 'Cette page est très volumineuse : Veto la vérifie une fois et sur demande, pas à chaque changement.',
      de: 'Diese Seite ist sehr groß, deshalb prüft Veto sie einmal und auf Wunsch, nicht bei jeder Änderung.'
    },

    // ---- settings (popup + options)
    settingsHead: { en: 'Settings', nl: 'Instellingen', fr: 'Réglages', de: 'Einstellungen' },
    siteOn: { en: 'Veto on this site', nl: 'Veto op deze site', fr: 'Veto sur ce site', de: 'Veto auf dieser Seite' },
    everywhere: { en: 'Veto on all sites', nl: 'Veto op alle sites', fr: 'Veto sur tous les sites', de: 'Veto auf allen Seiten' },
    everywhereHint: {
      en: 'Off means Veto reads nothing anywhere until you switch it back on.',
      nl: 'Uit betekent dat Veto nergens iets leest tot je het weer aanzet.',
      fr: 'Désactivé, Veto ne lit plus rien nulle part jusqu’à ce que vous le réactiviez.',
      de: 'Aus heißt: Veto liest nirgends etwas, bis du es wieder einschaltest.'
    },
    language: { en: 'Language', nl: 'Taal', fr: 'Langue', de: 'Sprache' },
    minor: { en: 'I am under 16', nl: 'Ik ben jonger dan 16', fr: 'J’ai moins de 16 ans', de: 'Ich bin unter 16' },
    minorHint: {
      en: 'Pauses start sooner and last at most 20 seconds, and you see help lines for young people when something looks unsafe.',
      nl: 'Pauzes starten sneller en duren hooguit 20 seconden, en je ziet hulplijnen voor jongeren als iets onveilig lijkt.',
      fr: 'Les pauses démarrent plus tôt et durent 20 secondes au plus, et vous voyez des lignes d’aide pour les jeunes quand quelque chose semble dangereux.',
      de: 'Pausen beginnen früher und dauern höchstens 20 Sekunden, und du siehst Hilfsnummern für junge Menschen, wenn etwas unsicher aussieht.'
    },
    pauseScreen: { en: 'Pause before risky payments', nl: 'Pauze voor riskante betalingen', fr: 'Pause avant un paiement risqué', de: 'Pause vor riskanten Zahlungen' },
    pauseHint: {
      en: 'A 30 or 60 second pause (20 seconds if you are under 16) when several pressure tricks meet at a payment, or when something looks unsafe. It is a strong prompt, not a lock. You can always continue.',
      nl: 'Een pauze van 30 of 60 seconden (20 seconden als je jonger bent dan 16) als meerdere druktrucs samenkomen bij een betaling, of als iets onveilig lijkt. Het is een sterk signaal, geen slot. Je kunt altijd verder.',
      fr: 'Une pause de 30 ou 60 secondes (20 secondes si vous avez moins de 16 ans) quand plusieurs pièges de pression se cumulent au paiement, ou quand quelque chose semble dangereux. C’est un signal fort, pas un verrou. Vous pouvez toujours continuer.',
      de: 'Eine Pause von 30 oder 60 Sekunden (20 Sekunden, wenn du unter 16 bist), wenn bei einer Zahlung mehrere Drucktricks zusammenkommen oder etwas unsicher aussieht. Sie ist ein starker Hinweis, keine Sperre. Du kannst immer weitermachen.'
    },
    modeHead: { en: 'How Veto shows what it finds', nl: 'Hoe Veto toont wat het vindt', fr: 'Comment Veto montre ce qu’il trouve', de: 'Wie Veto zeigt, was es findet' },
    'mode.auto': {
      en: 'Notes and the card when Veto finds something',
      nl: 'Notities en de kaart als Veto iets vindt',
      fr: 'Notes et fiche quand Veto trouve quelque chose',
      de: 'Hinweise und die Karte, wenn Veto etwas findet'
    },
    'mode.markup': { en: 'Notes on the page only', nl: 'Alleen notities op de pagina', fr: 'Notes sur la page uniquement', de: 'Nur Hinweise auf der Seite' },
    'mode.card': { en: 'The card only', nl: 'Alleen de kaart', fr: 'La fiche uniquement', de: 'Nur die Karte' },
    'mode.both': { en: 'Notes and the card, always', nl: 'Notities en de kaart, altijd', fr: 'Notes et fiche, toujours', de: 'Hinweise und Karte, immer' },
    dockHead: { en: 'Where the Veto card sits', nl: 'Waar de Veto-kaart staat', fr: 'Où se place la fiche Veto', de: 'Wo die Veto-Karte sitzt' },
    'dock.auto': { en: 'Bottom, on the side with fewer marks', nl: 'Onderaan, aan de kant met minder markeringen', fr: 'En bas, du côté qui a le moins de marques', de: 'Unten, auf der Seite mit weniger Markierungen' },
    'dock.br': { en: 'Bottom right', nl: 'Rechtsonder', fr: 'En bas à droite', de: 'Unten rechts' },
    'dock.bl': { en: 'Bottom left', nl: 'Linksonder', fr: 'En bas à gauche', de: 'Unten links' },
    'dock.tr': { en: 'Top right', nl: 'Rechtsboven', fr: 'En haut à droite', de: 'Oben rechts' },
    'dock.tl': { en: 'Top left', nl: 'Linksboven', fr: 'En haut à gauche', de: 'Oben links' },
    motion: { en: 'Animations', nl: 'Animaties', fr: 'Animations', de: 'Animationen' },
    motionHint: {
      en: 'The scan line that shows Veto reading the page, and marks that appear one by one. Off: everything shows at once.',
      nl: 'De scanlijn die toont hoe Veto de pagina leest, en markeringen die een voor een verschijnen. Uit: alles verschijnt meteen.',
      fr: 'La ligne qui montre Veto en train de lire la page, et les marques qui apparaissent une à une. Désactivé : tout s’affiche d’un coup.',
      de: 'Die Scanlinie, die zeigt, dass Veto die Seite liest, und Markierungen, die nacheinander erscheinen. Aus: Alles erscheint auf einmal.'
    },
    quiet: { en: 'Stay quiet where nothing costs money', nl: 'Stil blijven waar niets geld kost', fr: 'Rester discret là où rien ne coûte', de: 'Ruhig bleiben, wo nichts Geld kostet' },
    quietHint: {
      en: 'Hurry, extras and fees only count on pages with a price, a payment field, or a buy, sign-up or cancel step. So a calendar or school site saying “deadline” stays quiet. Cookie choices, scam signs and attention traps still show everywhere.',
      nl: 'Haast, extra’s en kosten tellen alleen op pagina’s met een prijs, een betaalveld, of een stap om te kopen, in te schrijven of op te zeggen. Een agenda of schoolsite die “deadline” zegt, blijft dus stil. Cookiekeuzes, oplichting en aandachtsvallen tonen we overal.',
      fr: 'L’urgence, les options et les frais ne comptent que sur les pages avec un prix, un champ de paiement, ou une étape d’achat, d’inscription ou de résiliation. Un agenda ou un site scolaire qui dit « date limite » reste donc discret. Les choix de cookies, les arnaques et les pièges à attention s’affichent partout.',
      de: 'Eile, Extras und Gebühren zählen nur auf Seiten mit einem Preis, einem Zahlungsfeld oder einem Kauf-, Anmelde- oder Kündigungsschritt. Eine Kalender- oder Schulseite mit „Frist“ bleibt also ruhig. Cookie-Auswahl, Betrugszeichen und Aufmerksamkeitsfallen zeigt Veto weiterhin überall.'
    },
    quietHere: { en: 'Nothing on this page costs money, so Veto left out {n} hurry or price signs.', nl: 'Niets op deze pagina kost geld, dus Veto liet {n} tekens van haast of prijs weg.', fr: 'Rien ne coûte sur cette page, alors Veto a laissé de côté {n} signe(s) d’urgence ou de prix.', de: 'Auf dieser Seite kostet nichts Geld, deshalb hat Veto {n} Eile- oder Preiszeichen weggelassen.' },
    // ---- popup: a page that teaches about tricks (examples quoted or drawn; nothing asks the person for money or data)
    teachesHead: { en: 'Examples only', nl: 'Alleen voorbeelden', fr: 'Seulement des exemples', de: 'Nur Beispiele' },
    teachesLine: {
      en: 'This page shows examples of tricks ({n}). Nothing here asks you to pay or log in.',
      nl: 'Deze pagina toont voorbeelden van trucs ({n}). Niets hier vraagt je om te betalen of in te loggen.',
      fr: 'Cette page montre des exemples de pièges ({n}). Rien ici ne vous demande de payer ou de vous connecter.',
      de: 'Diese Seite zeigt Beispiele für Tricks ({n}). Nichts hier verlangt, dass du zahlst oder dich anmeldest.'
    },
    showExamples: { en: 'Show the examples', nl: 'Toon de voorbeelden', fr: 'Afficher les exemples', de: 'Beispiele zeigen' },
    quietShow: { en: 'Show them anyway', nl: 'Toch tonen', fr: 'Les afficher quand même', de: 'Trotzdem zeigen' },
    country: { en: 'Help lines for', nl: 'Hulplijnen voor', fr: 'Lignes d’aide pour', de: 'Hilfsnummern für' },
    countryAuto: { en: 'Automatic (from this device)', nl: 'Automatisch (van dit toestel)', fr: 'Automatique (depuis cet appareil)', de: 'Automatisch (von diesem Gerät)' },
    countryHint: {
      en: 'When something looks like a scam, Veto shows who to report it to in your country. Automatic reads this device’s language and time zone; nothing is sent anywhere.',
      nl: 'Lijkt iets op oplichting, dan toont Veto waar je het meldt in jouw land. Automatisch leest de taal en tijdzone van dit toestel; er wordt niets verstuurd.',
      fr: 'Si quelque chose ressemble à une arnaque, Veto indique où le signaler dans votre pays. Automatique lit la langue et le fuseau horaire de cet appareil ; rien n’est envoyé.',
      de: 'Wenn etwas nach Betrug aussieht, zeigt Veto, wo du es in deinem Land melden kannst. Automatisch liest die Sprache und Zeitzone dieses Geräts; es wird nichts irgendwohin gesendet.'
    },
    saved: { en: 'Saved', nl: 'Opgeslagen', fr: 'Enregistré', de: 'Gespeichert' },
    notTrick: { en: 'Not a trick here', nl: 'Hier geen truc', fr: 'Pas un piège ici', de: 'Hier kein Trick' },
    notTrickDone: { en: 'Hidden on this site', nl: 'Verborgen op deze site', fr: 'Masqué sur ce site', de: 'Auf dieser Seite ausgeblendet' },
    notTrickUndo: { en: 'Show again', nl: 'Weer tonen', fr: 'Afficher à nouveau', de: 'Wieder zeigen' },
    copyDetails: { en: 'Copy details for the Veto team', nl: 'Details kopiëren voor het Veto-team', fr: 'Copier les détails pour l’équipe Veto', de: 'Details für das Veto-Team kopieren' },
    // shown under a copied report: where it can go, and that others can read it there
    reportWhere: { en: 'Paste it into a new report on our GitHub page', nl: 'Plak het in een nieuwe melding op onze GitHub-pagina', fr: 'Collez-le dans un nouveau rapport sur notre page GitHub', de: 'Füge es in eine neue Meldung auf unserer GitHub-Seite ein' },
    reportPublic: { en: 'That page is public and needs a free account.', nl: 'Die pagina is openbaar en vraagt een gratis account.', fr: 'Cette page est publique et demande un compte gratuit.', de: 'Diese Seite ist öffentlich und braucht ein kostenloses Konto.' },
    copied: { en: 'Copied', nl: 'Gekopieerd', fr: 'Copié', de: 'Kopiert' },
    copyFailed: { en: 'Could not copy', nl: 'Kopiëren lukte niet', fr: 'Copie impossible', de: 'Kopieren nicht möglich' },
    hiddenHere: { en: '{n} marked as not a trick on this site.', nl: '{n} gemarkeerd als geen truc op deze site.', fr: '{n} marqué(s) comme pas un piège sur ce site.', de: '{n} auf dieser Seite als „kein Trick“ markiert.' },
    showHidden: { en: 'Show them again', nl: 'Weer tonen', fr: 'Les afficher à nouveau', de: 'Wieder zeigen' },
    notTricksHead: { en: 'Marked as not a trick', nl: 'Gemarkeerd als geen truc', fr: 'Marqués comme pas un piège', de: 'Als „kein Trick“ markiert' },
    notTricksNone: { en: 'None. Use “Not a trick here” in the toolbar panel when Veto gets something wrong.', nl: 'Geen. Gebruik “Hier geen truc” in het werkbalkpaneel als Veto zich vergist.', fr: 'Aucun. Utilisez « Pas un piège ici » dans le panneau de la barre d’outils quand Veto se trompe.', de: 'Keine. Nutze „Hier kein Trick“ im Panel der Symbolleiste, wenn Veto sich irrt.' },

    // ---- opt-in feedback log (settings page + popup)
    fbHead: { en: 'Help improve Veto', nl: 'Help Veto beter te maken', fr: 'Aidez à améliorer Veto', de: 'Hilf, Veto zu verbessern' },
    fbOn: { en: 'Keep a feedback log on this device', nl: 'Bewaar een feedbacklog op dit toestel', fr: 'Garder un journal de retours sur cet appareil', de: 'Feedback-Protokoll auf diesem Gerät führen' },
    fbOnHint: { en: 'Off by default. Nothing is sent.', nl: 'Standaard uit. Er wordt niets verstuurd.', fr: 'Désactivé par défaut. Rien n’est envoyé.', de: 'Standardmäßig aus. Es wird nichts gesendet.' },
    'fb.p1': {
      en: 'When this is on, Veto saves a short note each time you tap “Not a trick here” or “Veto missed a trick”: the site’s domain, the sentence or button text, the trick Veto named or you picked, the language and the day. E-mail addresses, phone numbers, IBANs, card numbers, long numbers and the path of web addresses are blanked first.',
      nl: 'Staat dit aan, dan bewaart Veto een korte notitie telkens als je op “Hier geen truc” of “Veto miste een truc” tikt: het domein van de site, de zin of knoptekst, de truc die Veto noemde of jij koos, de taal en de dag. E-mailadressen, telefoonnummers, IBAN’s, kaartnummers, lange cijfers en het pad van webadressen worden eerst gewist.',
      fr: 'Si cette option est activée, Veto garde une courte note chaque fois que vous touchez « Pas un piège ici » ou « Veto a raté un piège » : le domaine du site, la phrase ou le texte du bouton, le piège nommé par Veto ou choisi par vous, la langue et le jour. Les adresses e-mail, numéros de téléphone, IBAN, numéros de carte, longs nombres et chemins d’adresses web sont d’abord effacés.',
      de: 'Wenn das an ist, speichert Veto jedes Mal eine kurze Notiz, wenn du „Hier kein Trick“ oder „Veto hat einen Trick verpasst“ antippst: die Domain der Seite, den Satz oder Button-Text, den Trick, den Veto genannt oder du gewählt hast, die Sprache und den Tag. E-Mail-Adressen, Telefonnummern, IBANs, Kartennummern, lange Zahlen und der Pfad von Webadressen werden vorher geschwärzt.'
    },
    'fb.p2': {
      en: 'Nothing is sent anywhere. The notes stay on this device until you press “Export feedback” and hand the file over yourself. You can open the file and read it first.',
      nl: 'Er wordt nergens iets naartoe gestuurd. De notities blijven op dit toestel tot je op “Feedback exporteren” drukt en het bestand zelf doorgeeft. Je kunt het bestand eerst openen en lezen.',
      fr: 'Rien n’est envoyé nulle part. Les notes restent sur cet appareil jusqu’à ce que vous appuyiez sur « Exporter les retours » et remettiez le fichier vous-même. Vous pouvez d’abord l’ouvrir et le lire.',
      de: 'Es wird nirgendwohin etwas gesendet. Die Notizen bleiben auf diesem Gerät, bis du „Feedback exportieren“ drückst und die Datei selbst weitergibst. Du kannst die Datei vorher öffnen und lesen.'
    },
    'fb.p3': {
      en: 'The log keeps the latest 2,000 notes. Switching it off stops new notes but keeps the saved ones until you press “Delete all”.',
      nl: 'De log bewaart de laatste 2.000 notities. Uitzetten stopt nieuwe notities maar bewaart de opgeslagen tot je op “Alles wissen” drukt.',
      fr: 'Le journal garde les 2 000 dernières notes. Le désactiver arrête les nouvelles notes mais garde celles déjà enregistrées jusqu’à ce que vous appuyiez sur « Tout supprimer ».',
      de: 'Das Protokoll behält die letzten 2.000 Notizen. Wenn du es ausschaltest, kommen keine neuen dazu, die gespeicherten bleiben aber, bis du „Alles löschen“ drückst.'
    },
    'fbCount.one': { en: '1 note saved on this device.', nl: '1 notitie opgeslagen op dit toestel.', fr: '1 note enregistrée sur cet appareil.', de: '1 Notiz auf diesem Gerät gespeichert.' },
    'fbCount.other': { en: '{n} notes saved on this device.', nl: '{n} notities opgeslagen op dit toestel.', fr: '{n} notes enregistrées sur cet appareil.', de: '{n} Notizen auf diesem Gerät gespeichert.' },
    fbNone: { en: 'No notes saved.', nl: 'Geen notities opgeslagen.', fr: 'Aucune note enregistrée.', de: 'Keine Notizen gespeichert.' },
    fbExport: { en: 'Export feedback', nl: 'Feedback exporteren', fr: 'Exporter les retours', de: 'Feedback exportieren' },
    fbExported: { en: 'Saved as {file}', nl: 'Opgeslagen als {file}', fr: 'Enregistré sous {file}', de: 'Gespeichert als {file}' },
    fbDelete: { en: 'Delete all', nl: 'Alles wissen', fr: 'Tout supprimer', de: 'Alles löschen' },
    fbDeleteAsk: { en: 'Delete all {n} notes? This cannot be undone.', nl: 'Alle {n} notities wissen? Dit kan niet ongedaan worden gemaakt.', fr: 'Supprimer les {n} notes ? C’est définitif.', de: 'Alle {n} Notizen löschen? Das lässt sich nicht rückgängig machen.' },
    fbDeleteYes: { en: 'Yes, delete', nl: 'Ja, wissen', fr: 'Oui, supprimer', de: 'Ja, löschen' },
    fbCancel: { en: 'Cancel', nl: 'Annuleren', fr: 'Annuler', de: 'Abbrechen' },
    fbDeleted: { en: 'Feedback log deleted', nl: 'Feedbacklog gewist', fr: 'Journal de retours supprimé', de: 'Feedback-Protokoll gelöscht' },
    fbShow: { en: 'Read the saved notes', nl: 'De opgeslagen notities lezen', fr: 'Lire les notes enregistrées', de: 'Gespeicherte Notizen lesen' },
    fbShowing: { en: 'Showing the newest {n}. The export has all of them.', nl: 'De nieuwste {n} getoond. De export bevat ze allemaal.', fr: 'Les {n} plus récentes sont affichées. L’export les contient toutes.', de: 'Die neuesten {n} werden gezeigt. Der Export enthält alle.' },
    fbStoredNote: { en: 'The feedback log ({n} notes) is listed under “Help improve Veto”.', nl: 'De feedbacklog ({n} notities) staat onder “Help Veto beter te maken”.', fr: 'Le journal de retours ({n} notes) figure sous « Aidez à améliorer Veto ».', de: 'Das Feedback-Protokoll ({n} Notizen) steht unter „Hilf, Veto zu verbessern“.' },
    fbNoted: { en: 'Noted in your feedback log.', nl: 'Genoteerd in je feedbacklog.', fr: 'Noté dans votre journal de retours.', de: 'In deinem Feedback-Protokoll notiert.' },
    fbMissBtn: { en: 'Veto missed a trick', nl: 'Veto miste een truc', fr: 'Veto a raté un piège', de: 'Veto hat einen Trick verpasst' },
    fbMissNone: {
      en: 'Select the words of the trick on the page, then open Veto again.',
      nl: 'Selecteer de woorden van de truc op de pagina en open Veto opnieuw.',
      fr: 'Sélectionnez sur la page les mots du piège, puis rouvrez Veto.',
      de: 'Markiere auf der Seite die Worte des Tricks und öffne Veto dann noch einmal.'
    },
    fbMissField: {
      en: 'Text selected on the page (this is what is saved)',
      nl: 'Geselecteerde tekst op de pagina (dit wordt bewaard)',
      fr: 'Texte sélectionné sur la page (voici ce qui est gardé)',
      de: 'Auf der Seite markierter Text (das wird gespeichert)'
    },
    fbMissInField: {
      en: 'The selection is inside a form field, so Veto does not read it.',
      nl: 'De selectie staat in een invulveld, dus Veto leest ze niet.',
      fr: 'La sélection est dans un champ de formulaire, Veto ne la lit donc pas.',
      de: 'Die Markierung liegt in einem Eingabefeld, deshalb liest Veto sie nicht.'
    },
    fbKindLabel: { en: 'What kind of trick is it?', nl: 'Wat voor truc is het?', fr: 'De quel genre de piège s’agit-il ?', de: 'Was für ein Trick ist das?' },
    'fbKind.none': { en: 'Not sure', nl: 'Weet ik niet', fr: 'Je ne sais pas', de: 'Weiß ich nicht' },
    'fbKind.P1': { en: 'Fake hurry or scarcity', nl: 'Valse haast of schaarste', fr: 'Fausse urgence ou rareté', de: 'Falsche Eile oder Knappheit' },
    'fbKind.P2': { en: 'Pre-ticked extras or hidden fees', nl: 'Voorgevinkte extra’s of verborgen kosten', fr: 'Options précochées ou frais cachés', de: 'Vorangekreuzte Extras oder versteckte Gebühren' },
    'fbKind.P3': { en: 'Pushy or lopsided choice', nl: 'Opdringerige of scheve keuze', fr: 'Choix insistant ou déséquilibré', de: 'Aufdringliche oder einseitige Auswahl' },
    'fbKind.P4': { en: 'Game money that hides the price', nl: 'Spelgeld dat de prijs verbergt', fr: 'Monnaie de jeu qui cache le prix', de: 'Spielgeld, das den Preis verbirgt' },
    'fbKind.P5': { en: 'Hard to cancel, or the fine print breaks a promise', nl: 'Moeilijk op te zeggen, of de kleine letters breken een belofte', fr: 'Difficile à résilier, ou les petits caractères contredisent une promesse', de: 'Schwer zu kündigen, oder das Kleingedruckte bricht ein Versprechen' },
    'fbKind.P6': { en: 'Hard to stop (streaks, autoplay)', nl: 'Moeilijk te stoppen (reeksen, autoplay)', fr: 'Difficile à arrêter (séries, lecture auto)', de: 'Schwer zu beenden (Serien, Autoplay)' },
    'fbKind.P7': { en: 'A bot posing as a person', nl: 'Een bot die zich als mens voordoet', fr: 'Un robot qui se fait passer pour une personne', de: 'Ein Bot, der sich als Mensch ausgibt' },
    'fbKind.P8': { en: 'Many pressures at once', nl: 'Veel druk tegelijk', fr: 'Beaucoup de pression à la fois', de: 'Viel Druck auf einmal' },
    'fbKind.scam': { en: 'Scam or fake message', nl: 'Oplichting of nepbericht', fr: 'Arnaque ou faux message', de: 'Betrug oder Fake-Nachricht' },
    'fbKind.other': { en: 'Something else', nl: 'Iets anders', fr: 'Autre chose', de: 'Etwas anderes' },
    fbMissSave: { en: 'Save note', nl: 'Notitie bewaren', fr: 'Enregistrer la note', de: 'Notiz speichern' },
    fbMissPriv: { en: 'Kept on this device only. Nothing is sent.', nl: 'Alleen op dit toestel bewaard. Er wordt niets verstuurd.', fr: 'Gardé sur cet appareil uniquement. Rien n’est envoyé.', de: 'Nur auf diesem Gerät gespeichert. Es wird nichts gesendet.' },
    fbMissDone: { en: 'Saved on this device. Thank you.', nl: 'Bewaard op dit toestel. Bedankt.', fr: 'Enregistré sur cet appareil. Merci.', de: 'Auf diesem Gerät gespeichert. Danke.' },
    fbMissFail: { en: 'Could not save the note.', nl: 'De notitie bewaren lukte niet.', fr: 'La note n’a pas pu être enregistrée.', de: 'Die Notiz konnte nicht gespeichert werden.' },
    fbNoteFail: { en: 'The note was not saved to your feedback log.', nl: 'De notitie is niet in je feedbacklog bewaard.', fr: 'La note n’a pas été enregistrée dans votre journal de retours.', de: 'Die Notiz wurde nicht in deinem Feedback-Protokoll gespeichert.' },
    listFull: { en: 'The list is full (500). Remove an entry in Settings first. Nothing was changed.', nl: 'De lijst is vol (500). Verwijder eerst een item in Instellingen. Er is niets gewijzigd.', fr: 'La liste est pleine (500). Supprimez d’abord une entrée dans les réglages. Rien n’a changé.', de: 'Die Liste ist voll (500). Entferne zuerst einen Eintrag in den Einstellungen. Es wurde nichts geändert.' },
    protectionLostHead: { en: 'Veto cannot guard this page', nl: 'Veto kan deze pagina niet bewaken', fr: 'Veto ne peut pas surveiller cette page', de: 'Veto kann diese Seite nicht bewachen' },
    protectionLost: { en: 'The page keeps removing Veto’s note. Veto still reads the page, but a pause may not appear. Take extra care before you pay or sign.', nl: 'De pagina blijft de notitie van Veto verwijderen. Veto leest de pagina nog, maar een pauze verschijnt misschien niet. Wees extra voorzichtig voor je betaalt of tekent.', fr: 'La page retire sans cesse la note de Veto. Veto lit toujours la page, mais une pause peut ne pas apparaître. Redoublez de prudence avant de payer ou de signer.', de: 'Die Seite entfernt die Notiz von Veto immer wieder. Veto liest die Seite weiter, aber eine Pause erscheint vielleicht nicht. Sei vor dem Bezahlen oder Unterschreiben besonders vorsichtig.' },
    saveFailed: { en: 'Could not save your settings. Nothing was changed.', nl: 'Je instellingen opslaan lukte niet. Er is niets gewijzigd.', fr: 'Vos réglages n’ont pas pu être enregistrés. Rien n’a changé.', de: 'Deine Einstellungen konnten nicht gespeichert werden. Es wurde nichts geändert.' },
    settingsReadFail: { en: 'Veto could not read your saved settings, so it is using safe ones (children’s protections on) and will not overwrite what you saved. Reopen this page to try again.', nl: 'Veto kon je opgeslagen instellingen niet lezen en gebruikt veilige (bescherming voor kinderen aan). Wat je bewaarde wordt niet overschreven. Open deze pagina opnieuw om het nog eens te proberen.', fr: 'Veto n’a pas pu lire vos réglages enregistrés et utilise des réglages prudents (protections pour les enfants activées). Rien n’est écrasé. Rouvrez cette page pour réessayer.', de: 'Veto konnte deine gespeicherten Einstellungen nicht lesen und nutzt sichere (Schutz für Kinder an). Gespeichertes wird nicht überschrieben. Öffne diese Seite erneut, um es noch einmal zu versuchen.' },
    copyNone: { en: 'Copying is not available here.', nl: 'Kopiëren is hier niet beschikbaar.', fr: 'La copie n’est pas disponible ici.', de: 'Kopieren ist hier nicht verfügbar.' },
    fbDeleteFail: { en: 'Could not delete the notes.', nl: 'De notities verwijderen lukte niet.', fr: 'Les notes n’ont pas pu être supprimées.', de: 'Die Notizen konnten nicht gelöscht werden.' },

    // ---- options page
    optTitle: { en: 'Veto settings', nl: 'Veto-instellingen', fr: 'Réglages de Veto', de: 'Veto-Einstellungen' },
    pausedSitesHead: { en: 'Sites where Veto is off', nl: 'Sites waar Veto uit staat', fr: 'Sites où Veto est désactivé', de: 'Seiten, auf denen Veto aus ist' },
    pausedSitesNone: { en: 'None. Veto runs on every site.', nl: 'Geen. Veto werkt op elke site.', fr: 'Aucun. Veto fonctionne sur tous les sites.', de: 'Keine. Veto läuft auf jeder Seite.' },
    turnBackOn: { en: 'Turn back on', nl: 'Weer aanzetten', fr: 'Réactiver', de: 'Wieder einschalten' },
    storedHead: { en: 'What Veto stores right now', nl: 'Wat Veto nu bewaart', fr: 'Ce que Veto conserve en ce moment', de: 'Was Veto gerade speichert' },
    storedSub: {
      en: 'This is the complete contents of Veto’s storage on this device, read live.',
      nl: 'Dit is de volledige inhoud van Veto’s opslag op dit toestel, live uitgelezen.',
      fr: 'Voici le contenu complet du stockage de Veto sur cet appareil, lu en direct.',
      de: 'Das ist der komplette Inhalt des Veto-Speichers auf diesem Gerät, live gelesen.'
    },
    storedEmpty: {
      en: 'Empty. Veto is using its defaults.',
      nl: 'Leeg. Veto gebruikt de standaardinstellingen.',
      fr: 'Vide. Veto utilise ses réglages par défaut.',
      de: 'Leer. Veto nutzt seine Standardwerte.'
    },
    erase: { en: 'Erase my settings', nl: 'Mijn instellingen wissen', fr: 'Effacer mes réglages', de: 'Meine Einstellungen löschen' },
    eraseConfirm: { en: 'Press again to erase', nl: 'Druk nogmaals om te wissen', fr: 'Appuyez à nouveau pour effacer', de: 'Noch einmal drücken zum Löschen' },
    erased: { en: 'Erased. Defaults restored.', nl: 'Gewist. Standaardinstellingen hersteld.', fr: 'Effacé. Réglages par défaut rétablis.', de: 'Gelöscht. Standardwerte wiederhergestellt.' },
    engineHead: { en: 'Check the engine', nl: 'Test de motor', fr: 'Tester le moteur', de: 'Engine prüfen' },
    engineSub: {
      en: 'Runs Veto on a small fictional checkout built into this page, here and offline, and shows exactly what it found.',
      nl: 'Laat Veto los op een kleine fictieve kassa die in deze pagina zit, hier en offline, en toont precies wat het vond.',
      fr: 'Lance Veto sur un petit paiement fictif intégré à cette page, ici et hors ligne, et montre exactement ce qu’il a trouvé.',
      de: 'Lässt Veto hier und offline auf einem kleinen erfundenen Checkout laufen, der in diese Seite eingebaut ist, und zeigt genau, was es gefunden hat.'
    },
    engineRun: { en: 'Run the check', nl: 'Voer de test uit', fr: 'Lancer le test', de: 'Prüfung starten' },
    engineResult: {
      en: '{n} findings in {ms} ms. Quotes checked against the page: {ok}.',
      nl: '{n} vaststellingen in {ms} ms. Citaten nagekeken tegen de pagina: {ok}.',
      fr: '{n} constats en {ms} ms. Citations vérifiées sur la page : {ok}.',
      de: '{n} Funde in {ms} ms. Zitate mit der Seite abgeglichen: {ok}.'
    },
    engineMissing: {
      en: 'Veto could not start on this page. Reload the page once.',
      nl: 'Veto kon op deze pagina niet starten. Herlaad de pagina één keer.',
      fr: 'Veto n’a pas pu démarrer sur cette page. Recharge la page une fois.',
      de: 'Veto konnte auf dieser Seite nicht starten. Lade die Seite einmal neu.'
    },
    engineInfo: { en: 'Engine', nl: 'Motor', fr: 'Moteur', de: 'Engine' },
    modelInfo: {
      en: 'Small language model: {params} parameters, {kb} KB, runs in the tab.',
      nl: 'Klein taalmodel: {params} parameters, {kb} KB, draait in het tabblad.',
      fr: 'Petit modèle de langue : {params} paramètres, {kb} Ko, exécuté dans l’onglet.',
      de: 'Kleines Sprachmodell: {params} Parameter, {kb} KB, läuft im Tab.'
    },
    modelAbsent: {
      en: 'Small language model not included: rules only.',
      nl: 'Klein taalmodel niet inbegrepen: alleen regels.',
      fr: 'Petit modèle de langue absent : règles uniquement.',
      de: 'Kleines Sprachmodell nicht enthalten: nur Regeln.'
    },
    sampleNote: {
      en: 'Fictional sample: rail.tidewell.example',
      nl: 'Fictief voorbeeld: rail.tidewell.example',
      fr: 'Exemple fictif : rail.tidewell.example',
      de: 'Erfundenes Beispiel: rail.tidewell.example'
    },
    shortcutNote: {
      en: 'Keyboard: Alt+Shift+V opens Veto for the current tab.',
      nl: 'Toetsenbord: Alt+Shift+V opent Veto voor het huidige tabblad.',
      fr: 'Clavier : Alt+Maj+V ouvre Veto pour l’onglet actuel.',
      de: 'Tastenkürzel: Alt+Umschalt+V öffnet Veto für den aktuellen Tab.'
    },

    // ---- privacy
    privacyHead: { en: 'Privacy', nl: 'Privacy', fr: 'Confidentialité', de: 'Datenschutz' },
    privacyWeb: { en: 'Privacy policy online', nl: 'Privacybeleid online', fr: 'Politique de confidentialité en ligne', de: 'Datenschutzerklärung online' },
    privacyLine: {
      en: 'Runs only in this tab. Sends nothing. Stores your settings, and a feedback log only if you switch it on.',
      nl: 'Werkt alleen in dit tabblad. Verstuurt niets. Bewaart je instellingen, en een feedbacklog alleen als je die aanzet.',
      fr: 'Fonctionne uniquement dans cet onglet. N’envoie rien. Garde vos réglages, et un journal de retours seulement si vous l’activez.',
      de: 'Läuft nur in diesem Tab. Sendet nichts. Speichert deine Einstellungen, und ein Feedback-Protokoll nur, wenn du es einschaltest.'
    },
    'privacy.p1': {
      en: 'Veto reads the page you have open, inside that tab, when it loads and when it changes. What it reads stays in the tab’s memory and is gone when you leave the page.',
      nl: 'Veto leest de pagina die je open hebt, in dat tabblad, wanneer ze laadt en wanneer ze verandert. Wat Veto leest blijft in het geheugen van het tabblad en is weg zodra je de pagina verlaat.',
      fr: 'Veto lit la page que vous avez ouverte, dans cet onglet, quand elle se charge et quand elle change. Ce qu’il lit reste dans la mémoire de l’onglet et disparaît dès que vous quittez la page.',
      de: 'Veto liest die Seite, die du geöffnet hast, innerhalb dieses Tabs, wenn sie lädt und wenn sie sich ändert. Was es liest, bleibt im Speicher des Tabs und ist weg, wenn du die Seite verlässt.'
    },
    'privacy.p2': {
      en: 'Veto sends nothing. There is no server, no account, no analytics and no background process. This settings page and the toolbar panel run under a security policy that blocks every network request.',
      nl: 'Veto verstuurt niets. Er is geen server, geen account, geen analytics en geen achtergrondproces. Deze instellingenpagina en het werkbalkpaneel draaien onder een beveiligingsregel die elk netwerkverzoek blokkeert.',
      fr: 'Veto n’envoie rien. Pas de serveur, pas de compte, pas de statistiques, pas de processus en arrière-plan. Cette page de réglages et le panneau de la barre d’outils fonctionnent sous une règle de sécurité qui bloque toute requête réseau.',
      de: 'Veto sendet nichts. Es gibt keinen Server, kein Konto, keine Analyse und keinen Hintergrundprozess. Diese Einstellungsseite und das Panel der Symbolleiste laufen unter einer Sicherheitsrichtlinie, die jede Netzwerkanfrage blockiert.'
    },
    'privacy.p3': {
      en: 'Veto stores your settings, in the browser’s own extension storage on this device: language, under-16 mode, the pause, how notes are shown, where the card sits, animations, the findings you marked as not a trick, and the sites where you switched Veto off. If you press Hide on the card, it keeps that site’s name and the time for an hour, so the card stays closed there. Nothing else about the pages you visit is kept, with one exception that is off until you switch it on: the feedback log under “Help improve Veto”, which keeps short notes on this device only (domain, the wording you flagged, the date) until you delete them.',
      nl: 'Veto bewaart je instellingen, in de eigen extensieopslag van je browser op dit toestel: taal, de modus voor jongeren onder 16, de pauze, hoe notities verschijnen, waar de kaart staat, animaties, de vondsten die je als geen truc markeerde en de sites waar je Veto uitzette. Druk je op Verbergen op de kaart, dan bewaart Veto een uur lang de naam van die site en het tijdstip, zodat de kaart daar dicht blijft. Verder wordt over de pagina’s die je bezoekt niets bijgehouden, op één uitzondering na die uit staat tot je ze aanzet: de feedbacklog onder “Help Veto beter te maken”, die korte notities alleen op dit toestel bewaart (domein, de gemarkeerde tekst, de datum) tot je ze wist.',
      fr: 'Veto conserve vos réglages, dans le stockage d’extension du navigateur sur cet appareil : langue, mode moins de 16 ans, pause, affichage des notes, place de la fiche, animations, constats marqués comme pas un piège et sites où vous avez désactivé Veto. Si vous appuyez sur Masquer, il garde pendant une heure le nom de ce site et l’heure, pour que la fiche y reste fermée. Rien d’autre sur les pages que vous visitez n’est gardé, sauf une exception désactivée tant que vous ne l’activez pas : le journal de retours sous « Aidez à améliorer Veto », qui garde de courtes notes sur cet appareil seulement (domaine, texte signalé, date) jusqu’à ce que vous les supprimiez.',
      de: 'Veto speichert deine Einstellungen, im eigenen Erweiterungsspeicher des Browsers auf diesem Gerät: Sprache, Unter-16-Modus, die Pause, wie Hinweise gezeigt werden, wo die Karte sitzt, Animationen, die Funde, die du als „kein Trick“ markiert hast, und die Seiten, auf denen du Veto ausgeschaltet hast. Wenn du auf der Karte auf Ausblenden drückst, merkt es sich eine Stunde lang den Namen dieser Seite und die Uhrzeit, damit die Karte dort zu bleibt. Sonst wird nichts über die Seiten gespeichert, die du besuchst, mit einer Ausnahme, die aus ist, bis du sie einschaltest: das Feedback-Protokoll unter „Hilf, Veto zu verbessern“, das kurze Notizen nur auf diesem Gerät behält (Domain, der markierte Text, das Datum), bis du sie löschst.'
    },
    'privacy.p4': {
      en: 'Permissions: storage, for those settings and the optional feedback log; activeTab, so the toolbar button can read the address of the open tab: to name the site and to switch Veto off there. To work on every site Veto must be able to read every site; that reading never leaves the tab.',
      nl: 'Machtigingen: storage, voor die instellingen en de optionele feedbacklog; activeTab, zodat de werkbalkknop het adres van het open tabblad kan lezen: om de site te noemen en Veto daar uit te zetten. Om op elke site te werken moet Veto elke site kunnen lezen; dat lezen verlaat het tabblad nooit.',
      fr: 'Autorisations : storage, pour ces réglages et le journal de retours facultatif ; activeTab, pour que le bouton de la barre d’outils puisse lire l’adresse de l’onglet ouvert : pour nommer le site et y désactiver Veto. Pour fonctionner partout, Veto doit pouvoir lire chaque site ; cette lecture ne quitte jamais l’onglet.',
      de: 'Berechtigungen: storage, für diese Einstellungen und das optionale Feedback-Protokoll; activeTab, damit die Schaltfläche der Symbolleiste die Adresse des geöffneten Tabs lesen kann: um die Seite zu nennen und Veto dort auszuschalten. Damit Veto auf jeder Seite arbeitet, muss es jede Seite lesen können; dieses Lesen verlässt nie den Tab.'
    },

    // ---- on-page commit-moment note (content script)
    'commit.pay': { en: 'Payment moment', nl: 'Betaalmoment', fr: 'Moment de paiement', de: 'Zahlungsmoment' },
    'commit.cancel': { en: 'Cancel page', nl: 'Opzegpagina', fr: 'Page de résiliation', de: 'Kündigungsseite' },
    'commit.signup': { en: 'Sign-up moment', nl: 'Inschrijfmoment', fr: 'Moment d’inscription', de: 'Anmeldemoment' },
    commitQuiet: {
      en: 'Nothing pushy found.',
      nl: 'Niets opdringerigs gevonden.',
      fr: 'Rien de pressant trouvé.',
      de: 'Nichts Aufdringliches gefunden.'
    },
    'commitCheck.one': { en: '1 thing to check', nl: '1 ding om na te kijken', fr: '1 point à vérifier', de: '1 Sache zu prüfen' },
    'commitCheck.other': { en: '{n} things to check', nl: '{n} dingen om na te kijken', fr: '{n} points à vérifier', de: '{n} Dinge zu prüfen' },
    beforePay: { en: 'Before you pay, check:', nl: 'Kijk na voor je betaalt:', fr: 'Avant de payer, vérifiez :', de: 'Prüfe vor dem Bezahlen:' },
    beforeSignup: { en: 'Before you sign up, check:', nl: 'Kijk na voor je je inschrijft:', fr: 'Avant de vous inscrire, vérifiez :', de: 'Prüfe vor der Anmeldung:' },
    beforeCancel: { en: 'Before you leave this page:', nl: 'Voor je deze pagina verlaat:', fr: 'Avant de quitter cette page :', de: 'Bevor du diese Seite verlässt:' },
    cancelTip: {
      en: 'Keep the confirmation: a screenshot or the email. It is your proof that you cancelled, and when.',
      nl: 'Bewaar de bevestiging: een schermafbeelding of de e-mail. Dat is je bewijs dat je opzegde, en wanneer.',
      fr: 'Gardez la confirmation : une capture d’écran ou l’e-mail. C’est votre preuve de résiliation, et de sa date.',
      de: 'Bewahre die Bestätigung auf: einen Screenshot oder die E-Mail. Sie ist dein Beweis, dass und wann du gekündigt hast.'
    },
    showButton: { en: 'Show the button', nl: 'Toon de knop', fr: 'Montrer le bouton', de: 'Button zeigen' },
    expand: { en: 'Show details', nl: 'Toon details', fr: 'Voir le détail', de: 'Details zeigen' },
    collapse: { en: 'Hide details', nl: 'Verberg details', fr: 'Masquer le détail', de: 'Details ausblenden' },
    fictional: { en: 'Fictional', nl: 'Fictief', fr: 'Fictif', de: 'Erfunden' },

    // ---- values the core puts in the fine-print X-ray
    'val.month': { en: 'month', nl: 'maand', fr: 'mois', de: 'Monat' },
    'val.then': { en: 'then', nl: 'daarna', fr: 'puis', de: 'dann' },
    'val.priceChanges': { en: 'then the price changes', nl: 'daarna verandert de prijs', fr: 'puis le prix change', de: 'dann ändert sich der Preis' },
    'val.year': { en: 'year', nl: 'jaar', fr: 'an', de: 'Jahr' },
    'val.firstYear': { en: 'first year', nl: 'eerste jaar', fr: 'première année', de: 'erstes Jahr' },
    'val.today': { en: 'today', nl: 'vandaag', fr: 'aujourd’hui', de: 'heute' },
    'val.4 weeks': { en: '4 weeks', nl: '4 weken', fr: '4 semaines', de: '4 Wochen' },
    'val.week': { en: 'week', nl: 'week', fr: 'semaine', de: 'Woche' },
    'val.quarter': { en: 'quarter', nl: 'kwartaal', fr: 'trimestre', de: 'Quartal' },
    'val.day': { en: 'day', nl: 'dag', fr: 'jour', de: 'Tag' },
    'val.auto-renew': { en: 'renews automatically', nl: 'verlengt automatisch', fr: 'renouvellement automatique', de: 'verlängert sich automatisch' },
    'val.phone': { en: 'by phone', nl: 'telefonisch', fr: 'par téléphone', de: 'telefonisch' },
    'val.email': { en: 'by email', nl: 'per e-mail', fr: 'par e-mail', de: 'per E-Mail' },
    'val.online': { en: 'online', nl: 'online', fr: 'en ligne', de: 'online' },
    'val.form': { en: 'contact form', nl: 'contactformulier', fr: 'formulaire de contact', de: 'Kontaktformular' },
    'val.post': { en: 'by letter', nl: 'per brief', fr: 'par courrier', de: 'per Brief' },
    'val.in person': { en: 'in person', nl: 'ter plaatse', fr: 'en personne', de: 'persönlich' },
    'val.login required': { en: 'only after logging in', nl: 'pas na inloggen', fr: 'seulement après connexion', de: 'erst nach dem Einloggen' },
    'months.one': { en: '1 month', nl: '1 maand', fr: '1 mois', de: '1 Monat' },
    'months.other': { en: '{n} months', nl: '{n} maanden', fr: '{n} mois', de: '{n} Monate' }
  };

  // French typography: a no-break space before : ; ? ! so the mark never starts a new line.
  Object.keys(S).forEach(function (k) {
    if (S[k].fr) S[k].fr = S[k].fr.replace(/ ([:;?!])/g, '\u00a0$1');
  });

  var LOCALE = { en: 'en-IE', nl: 'nl-BE', fr: 'fr-BE', de: 'de-DE' };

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
    return String(obj[lang(l)] || obj.en || obj.nl || obj.fr || obj.de || '');
  }

  function money(m, l) {
    if (!m || typeof m.amount !== 'number' || !isFinite(m.amount)) return '';
    try {
      if (m.currency === 'XKR') return new Intl.NumberFormat(LOCALE[lang(l)], { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(m.amount) + ' kr';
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
        if (v.then && typeof v.then.amount === 'number') s += ', ' + t('val.then', l) + ' ' + fmt(v.then, l);
        else if (v.otherPrice) s += ', ' + t('val.priceChanges', l);
        if (v.today && typeof v.today.amount === 'number') s += ' (' + money(v.today, l) + ' ' + t('val.today', l) + ')';
        return s;
      }
      if (v.en || v.nl || v.fr || v.de) return pick(v, l);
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

  // The user's browser language, mapped onto the four Veto languages.
  function uiLang() {
    var n = '';
    try { n = String((root.navigator && (root.navigator.language || (root.navigator.languages || [])[0])) || ''); } catch (e) { n = ''; }
    n = n.toLowerCase();
    if (n.indexOf('nl') === 0) return 'nl';
    if (n.indexOf('fr') === 0) return 'fr';
    if (n.indexOf('de') === 0) return 'de';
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
