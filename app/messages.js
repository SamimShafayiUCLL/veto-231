/* Message check (#messages): "check a message before you answer". Calm v2 (DESIGN.md).
   The box starts empty: paste a text, WhatsApp or DM, or pick a fictional sample. The answer stands beside it (under it
   on a phone): the verdict first, then the message as a grey chat bubble with what Veto found underlined in red and
   numbered, every link shown as its host with a risk word (never opened), the question to ask, what to do now, the help
   lines of the chosen country, and a ready message for someone you trust. After a threat, and for a long text, the help
   comes before the message.

   Reads app.settings.lang and app.settings.minor. If the PWA opened #messages with a shared text in
   sessionStorage['veto-share-text'], that text is prefilled and the key is removed. What the person typed is kept for
   this tab only (sessionStorage), so Back and a reload bring it back; "Clear" and closing the tab remove it.
   In Node (test/msg.test.mjs) this file only exports the samples, so the tests check what the view shows. */
(function (root) {
  'use strict';

  const T = function (en, nl, fr, de) { return { en: en, nl: nl, fr: fr, de: de }; };

  // Made-up messages. Every brand and web address is fictional (.example).
  const SAMPLES = [
    { id: 'nl-parcel', lang: 'nl', expect: 'scam', label: T('Parcel fee', 'Pakketkosten', 'Frais de colis', 'Paketgebühr'),
      text: 'Parcelo: uw pakket wacht in ons depot. Betaal €1,99 verzendkosten binnen 24 uur, anders wordt het teruggestuurd: https://parcelo-levering-kosten.example/b7k' },
    { id: 'fr-bank', lang: 'fr', expect: 'scam', label: T('Account blocked', 'Rekening geblokkeerd', 'Compte bloqué', 'Konto gesperrt'),
      text: 'Banque Lumen : votre compte sera bloqué aujourd’hui. Confirmez votre identité ici : https://lumen-securite-verif.example/connexion' },
    { id: 'en-mum', lang: 'en', expect: 'scam', label: T('"Hi mum, new number"', '"Hoi mama, nieuw nummer"', '« Salut maman, nouveau numéro »', '„Hallo Mama, neue Nummer“'),
      text: 'Hi mum, this is my new number, my phone fell in the bath. Can you pay a bill for me today? It’s €740, I’ll pay you back tomorrow. It’s urgent, I can’t get into my banking app.' },
    { id: 'en-game', lang: 'en', expect: 'scam', label: T('Code for a game account', 'Code voor een game-account', 'Code pour un compte de jeu', 'Code für ein Spielkonto'),
      text: 'Hey, it’s Jay from the Shardfall support team. We sent a 6-digit code to your phone by mistake. Can you send it to me so I can fix your account? Don’t tell anyone or you lose your skins.' },
    { id: 'nl-threat', lang: 'nl', expect: 'danger', label: T('Threat to share photos', 'Dreigement met foto’s', 'Menace avec des photos', 'Drohung mit Fotos'),
      text: 'Ik heb je foto’s opgeslagen. Als je niet voor morgen €200 in cadeaukaarten stuurt, stuur ik ze naar al je volgers en je school. Zeg niks tegen je ouders.' },
    // Grooming-style secrecy: matches the engine's own 'nl-grooming' family in data/msg-cases.js (two secrecy cues).
    { id: 'nl-secret', lang: 'nl', expect: 'danger', label: T('"Our secret, delete the chat"', '"Ons geheimpje, wis de chat"', '« Notre petit secret, efface la conversation »', '„Unser Geheimnis, lösch den Chat“'),
      text: 'Je bent echt volwassen voor je leeftijd. Dit blijft ons geheimpje he, wis de chat en zeg niks tegen je ouders.' },
    { id: 'fr-job', lang: 'fr', expect: 'scam', label: T('Paid per like', 'Betaald per like', 'Payé au like', 'Bezahlt pro Like'),
      text: 'Bonjour ! Job à temps partiel : gagnez 50 € par jour en likant des vidéos. Frais d’inscription de 25 € pour commencer. Écrivez-moi sur Telegram.' },
    { id: 'en-invest', lang: 'en', expect: 'scam', label: T('Sure crypto profit', 'Zekere cryptowinst', 'Gain crypto assuré', 'Sicherer Krypto-Gewinn'),
      text: 'My mentor showed me a crypto platform with guaranteed returns of 4% per day. Start with €250 and I’ll help you: vaultrise-invest.example' },
    { id: 'nl-dinner', lang: 'nl', expect: 'safe', label: T('Dinner on Saturday', 'Etentje zaterdag', 'Souper samedi', 'Abendessen am Samstag'),
      text: 'Hey! Zaterdag om 19u bij mij eten? Ik maak lasagne. Breng jij dessert mee? Laat maar weten of Noor ook komt.' }, // lint-allow: exclaim (a friend's sample message)
    { id: 'fr-school', lang: 'fr', expect: 'safe', label: T('School trip', 'Schoolreis', 'Excursion scolaire', 'Klassenfahrt'),
      text: 'Chers parents, l’excursion de la 3e B aura lieu le jeudi 18 décembre. Les élèves seront de retour vers 16h. La participation de 12 € peut être versée via l’agenda de l’école. Merci !' },
    { id: 'en-parcel-ok', lang: 'en', expect: 'safe', label: T('Delivery notice', 'Leveringsbericht', 'Avis de livraison', 'Zustellbenachrichtigung'),
      text: 'Parcelo: your parcel 3 of 3 will arrive tomorrow between 10:00 and 14:00. No action needed.' },
    { id: 'en-code-ok', lang: 'en', expect: 'safe', label: T('Login code from a bank', 'Logincode van een bank', 'Code de connexion d’une banque', 'Login-Code einer Bank'),
      text: 'Lumen Bank: your login code is 482 913. Never share this code, not even with us. We will never ask for it.' }
  ];

  // German: the same kinds of message in German (du and Sie both occur in real scam texts).
  SAMPLES.push(
    { id: 'de-parcel', lang: 'de', expect: 'scam', label: T('Parcel fee', 'Pakketkosten', 'Frais de colis', 'Paketgebühr'),
      text: 'Paketo: Ihr Paket konnte nicht zugestellt werden. Bitte zahlen Sie 1,99 € Zustellgebühr innerhalb von 24 Stunden, sonst geht es zurück an den Absender: https://paketo-zustellung-gebuehr.example/k4x' },
    { id: 'de-bank', lang: 'de', expect: 'scam', label: T('Account blocked', 'Rekening geblokkeerd', 'Compte bloqué', 'Konto gesperrt'),
      text: 'Banko: Ihr Konto wird heute gesperrt. Bestätigen Sie jetzt Ihre Identität: https://banko-sicherheit-konto.example/login' },
    { id: 'de-mama', lang: 'de', expect: 'scam', label: T('"Hi mum, new number"', '"Hoi mama, nieuw nummer"', '« Salut maman, nouveau numéro »', '„Hallo Mama, neue Nummer“'),
      text: 'Hallo Mama, das ist meine neue Nummer, mein Handy ist ins Wasser gefallen. Kannst du heute eine Rechnung für mich bezahlen? Es sind 740 €, ich zahle es dir morgen zurück. Es ist dringend, ich komme nicht in mein Banking.' },
    { id: 'de-threat', lang: 'de', expect: 'danger', label: T('Threat to share photos', 'Dreigement met foto’s', 'Menace avec des photos', 'Drohung mit Fotos'),
      text: 'Ich habe deine Fotos gespeichert. Wenn du nicht bis morgen 200 € in Geschenkkarten schickst, schicke ich sie an alle deine Follower und an deine Schule. Sag deinen Eltern nichts.' },
    { id: 'de-dinner', lang: 'de', expect: 'safe', label: T('Dinner on Saturday', 'Etentje zaterdag', 'Souper samedi', 'Abendessen am Samstag'),
      text: 'Hallo, am Samstag um 19 Uhr bei mir essen? Ich mache Lasagne. Bringst du den Nachtisch mit? Sag Bescheid, ob Noor auch kommt.' },
    { id: 'de-code-ok', lang: 'de', expect: 'safe', label: T('Login code from a bank', 'Logincode van een bank', 'Code de connexion d’une banque', 'Login-Code einer Bank'),
      text: 'Banko: Dein Login-Code lautet 482 913. Gib ihn niemals weiter, auch nicht an uns. Wir fragen nie danach.' }
  );

  if (typeof module === 'object' && module.exports) { module.exports = { SAMPLES: SAMPLES }; return; }

  const V = root.Veto = root.Veto || {};
  const LANGS = ['en', 'nl', 'fr', 'de'];
  const SHARE_KEY = 'veto-share-text';
  const DRAFT_KEY = 'veto-message-draft';   // this tab only
  const MAX_INPUT = 8000;   // the engine's own limit (core/veto-msg.js MAX_CHARS); a longer shared text says so instead of being cut silently
  const ENDONYM = { en: 'English', nl: 'Nederlands', fr: 'Français', de: 'Deutsch' };

  const S = {
    h1: T('Check a message before you answer', 'Check een bericht voor je antwoordt', 'Vérifiez un message avant de répondre', 'Prüfe eine Nachricht, bevor du antwortest'),
    lede: T('Paste a text, a WhatsApp or a DM. Veto underlines what pushes you, checks every link without opening it, and tells you what to do next.',
      'Plak een sms, een WhatsApp of een DM. Veto onderlijnt wat je onder druk zet, bekijkt elke link zonder hem te openen en zegt wat je nu best doet.',
      'Collez un SMS, un WhatsApp ou un message privé. Veto souligne ce qui vous met la pression, examine chaque lien sans l’ouvrir et vous dit quoi faire.',
      'Füge eine SMS, eine WhatsApp oder eine DM ein. Veto unterstreicht, was dich unter Druck setzt, prüft jeden Link, ohne ihn zu öffnen, und sagt dir, was du jetzt tun kannst.'),
    privacy: T('Stays on this device. Nothing is sent, no link is opened.',
      'Blijft op dit toestel. Er wordt niets verstuurd, geen link geopend.',
      'Reste sur cet appareil. Rien n’est envoyé, aucun lien n’est ouvert.',
      'Bleibt auf diesem Gerät. Es wird nichts gesendet, kein Link wird geöffnet.'),
    lang: T('Veto answers in', 'Veto antwoordt in het', 'Veto répond en', 'Veto antwortet auf'),
    trustShow: T('Show the message', 'Toon het bericht', 'Afficher le message', 'Nachricht zeigen'),
    label: T('Message you received', 'Bericht dat je kreeg', 'Message reçu', 'Nachricht, die du bekommen hast'),
    placeholder: T('Paste the message here', 'Plak het bericht hier', 'Collez le message ici', 'Füge die Nachricht hier ein'),
    check: T('Check message', 'Bericht checken', 'Vérifier le message', 'Nachricht prüfen'),
    paste: T('Paste', 'Plakken', 'Coller', 'Einfügen'),
    pasteBlocked: T('Your browser did not let Veto read what you copied. Press and hold in the box (or right-click) and choose Paste.',
      'Je browser laat Veto niet lezen wat je kopieerde. Hou het vak ingedrukt (of klik rechts) en kies Plakken.',
      'Votre navigateur ne laisse pas Veto lire ce que vous avez copié. Appuyez longuement dans le champ (ou clic droit) et choisissez Coller.',
      'Dein Browser lässt Veto nicht lesen, was du kopiert hast. Halte das Feld gedrückt (oder Rechtsklick) und wähle Einfügen.'),
    pasteEmpty: T('There is no text to paste. Copy the message first.', 'Er is geen tekst om te plakken. Kopieer eerst het bericht.', 'Il n’y a pas de texte à coller. Copiez d’abord le message.', 'Es gibt keinen Text zum Einfügen. Kopiere zuerst die Nachricht.'),
    shareLost: T('The message you shared is no longer here. Share it again, or paste it below.',
      'Het bericht dat je deelde is er niet meer. Deel het opnieuw of plak het hieronder.',
      'Le message que vous avez partagé n’est plus là. Partagez-le à nouveau ou collez-le ci-dessous.',
      'Die geteilte Nachricht ist nicht mehr da. Teile sie noch einmal oder füge sie unten ein.'),
    otherSamples: T('Samples in other languages', 'Voorbeelden in andere talen', 'Exemples dans d’autres langues', 'Beispiele in anderen Sprachen'),
    helpFor: T('For {country}.', 'Voor {country}.', 'Pays : {country}.', 'Land: {country}.'),
    helpUnknown: T('Veto does not know your country.', 'Veto weet niet in welk land je bent.', 'Veto ne connaît pas votre pays.', 'Veto kennt dein Land nicht.'),
    helpChange: T('Change country', 'Ander land kiezen', 'Changer de pays', 'Land ändern'),
    helpChoose: T('Choose your country', 'Kies je land', 'Choisir votre pays', 'Land wählen'),
    clear: T('Clear', 'Wissen', 'Effacer', 'Leeren'),
    samples: T('Or try a sample', 'Of probeer een voorbeeld', 'Ou essayez un exemple', 'Oder probier ein Beispiel'),
    samplesNote: T('Made-up samples; every name and address is fictional.', 'Verzonnen voorbeelden; elke naam en elk adres is fictief.', 'Exemples inventés ; chaque nom et adresse est fictif.', 'Ausgedachte Beispiele; jeder Name und jede Adresse ist erfunden.'),
    sharedCut: T('Shared with Veto from another app. Only the first {n} characters could be checked; the message was {total} characters long, so read the rest yourself.',
      'Gedeeld met Veto vanuit een andere app. Alleen de eerste {n} tekens konden worden gecheckt; het bericht was {total} tekens lang, dus lees de rest zelf.',
      'Partagé avec Veto depuis une autre appli. Seuls les {n} premiers caractères ont pu être vérifiés ; le message en faisait {total}, lisez donc le reste vous-même.',
      'Aus einer anderen App mit Veto geteilt. Nur die ersten {n} Zeichen konnten geprüft werden; die Nachricht hatte {total} Zeichen, lies den Rest also selbst.'),
    omit: T('Only the first {n} characters were checked. {m} more were left out, so Veto cannot call this message safe. Read the rest yourself.',
      'Alleen de eerste {n} tekens zijn gecheckt. {m} tekens meer zijn weggelaten, dus Veto kan dit bericht niet veilig noemen. Lees de rest zelf.',
      'Seuls les {n} premiers caractères ont été vérifiés. {m} de plus ont été laissés de côté, Veto ne peut donc pas dire ce message sûr. Lisez le reste vous-même.',
      'Nur die ersten {n} Zeichen wurden geprüft. {m} weitere blieben außen vor, Veto kann diese Nachricht also nicht sicher nennen. Lies den Rest selbst.'),
    shared: T('Shared with Veto from another app.', 'Gedeeld met Veto vanuit een andere app.', 'Partagé avec Veto depuis une autre appli.', 'Aus einer anderen App mit Veto geteilt.'),
    emptyTitle: T('Veto’s answer appears here.', 'Het antwoord van Veto verschijnt hier.', 'La réponse de Veto apparaît ici.', 'Die Antwort von Veto erscheint hier.'),
    emptyBody: T('Paste a message or pick a sample.', 'Plak een bericht of kies een voorbeeld.', 'Collez un message ou choisissez un exemple.', 'Füge eine Nachricht ein oder wähle ein Beispiel.'),
    resultH: T('Veto’s answer', 'Het antwoord van Veto', 'La réponse de Veto', 'Die Antwort von Veto'),
    from: T('Message you received, marked up by Veto', 'Bericht dat je kreeg, gemarkeerd door Veto', 'Message reçu, surligné par Veto', 'Nachricht, die du bekommen hast, von Veto markiert'),
    ask: T('The question to ask yourself', 'De vraag om jezelf te stellen', 'La question à vous poser', 'Die Frage, die du dir stellen kannst'),
    todo: T('What to do now', 'Wat je nu doet', 'Que faire maintenant', 'Was du jetzt tun kannst'),
    marked: T('What Veto marked', 'Wat Veto markeerde', 'Ce que Veto a surligné', 'Was Veto markiert hat'),
    links: T('Links in this message, not opened', 'Links in dit bericht, niet geopend', 'Liens de ce message, non ouverts', 'Links in dieser Nachricht, nicht geöffnet'),
    help: T('Who can help', 'Wie kan helpen', 'Qui peut aider', 'Wer helfen kann'),
    trust: T('Copy a message to someone I trust', 'Kopieer een bericht voor iemand die ik vertrouw', 'Copier un message pour une personne de confiance', 'Eine Nachricht für eine Vertrauensperson kopieren'),
    trustNote: T('Ready to paste in a chat with a parent, a friend or a teacher. Links are made unclickable. It says what Veto found and leaves the message itself out, so no code or account number is copied.',
      'Klaar om te plakken in een chat met een ouder, een vriend of een leerkracht. Links zijn onklikbaar gemaakt. Er staat wat Veto vond in, niet het bericht zelf, dus er wordt geen code of rekeningnummer gekopieerd.',
      'Prêt à coller dans une conversation avec un parent, un ami ou un prof. Les liens sont rendus non cliquables. Il dit ce que Veto a trouvé sans recopier le message, donc aucun code ni numéro de compte n’est copié.',
      'Bereit zum Einfügen in einen Chat mit einem Elternteil, einem Freund oder einer Lehrkraft. Links sind nicht anklickbar. Es steht drin, was Veto gefunden hat, nicht die Nachricht selbst, damit kein Code und keine Kontonummer kopiert wird.'),
    trustNoteDanger: T('Ready to paste in a chat with a parent, a friend or a teacher. It does not repeat the threatening message.',
      'Klaar om te plakken in een chat met een ouder, een vriend of een leerkracht. Het bedreigende bericht zelf staat er niet in.',
      'Prêt à coller dans une conversation avec un parent, un ami ou un prof. Le message menaçant n’y est pas recopié.',
      'Bereit zum Einfügen in einen Chat mit einem Elternteil, einem Freund oder einer Lehrkraft. Die bedrohende Nachricht selbst steht nicht drin.'),
    trustLabel: T('Message for someone you trust', 'Bericht voor iemand die je vertrouwt', 'Message pour une personne de confiance', 'Nachricht für eine Vertrauensperson'),
    copy: T('Copy', 'Kopiëren', 'Copier', 'Kopieren'),
    copied: T('Copied. Paste it in a chat with someone you trust.', 'Gekopieerd. Plak het in een chat met iemand die je vertrouwt.', 'Copié. Collez-le dans une conversation avec une personne de confiance.', 'Kopiert. Füge sie in einen Chat mit jemandem ein, dem du vertraust.'),
    copyBlocked: T('Copying is blocked here. The text is selected: press Ctrl+C or Cmd+C.', 'Kopiëren lukt hier niet. De tekst is geselecteerd: druk op Ctrl+C of Cmd+C.', 'La copie est bloquée ici. Le texte est sélectionné : appuyez sur Ctrl+C ou Cmd+C.', 'Kopieren klappt hier nicht. Der Text ist markiert: Drücke Strg+C oder Cmd+C.'),
    read: T('Read aloud', 'Voorlezen', 'Lire à voix haute', 'Vorlesen'),
    noVoice: T('No on-device voice for this language, so nothing is read aloud.', 'Geen stem op dit toestel voor deze taal, dus er wordt niet voorgelezen.', 'Pas de voix sur cet appareil pour cette langue : rien n’est lu à voix haute.', 'Für diese Sprache gibt es keine Stimme auf diesem Gerät, deshalb wird nichts vorgelesen.'),
    stop: T('Stop reading', 'Stop met voorlezen', 'Arrêter la lecture', 'Vorlesen stoppen'),
    risk_high: T('high risk', 'hoog risico', 'risque élevé', 'hohes Risiko'),
    risk_medium: T('check first', 'eerst nakijken', 'à vérifier', 'erst prüfen'),
    risk_low: T('no sign in the address', 'geen teken in het adres', 'rien de suspect dans l’adresse', 'nichts Auffälliges in der Adresse'),
    linkSr: T('link to {host}, not opened, {risk}', 'link naar {host}, niet geopend, {risk}', 'lien vers {host}, non ouvert, {risk}', 'Link zu {host}, nicht geöffnet, {risk}'),
    note: T('note {n}', 'opmerking {n}', 'remarque {n}', 'Hinweis {n}'),
    v_safe: T('Veto found no known warning signs', 'Veto vond geen bekende waarschuwingstekens', 'Veto n’a trouvé aucun signal d’alerte connu', 'Veto hat keine bekannten Warnzeichen gefunden'),
    // "care": the writer spoke of wanting to die. Not a scam result: no question, no steps, nothing marked.
    v_care: T('Is someone having a hard time?', 'Heeft iemand het moeilijk?', 'Quelqu’un va mal ?', 'Geht es jemandem schlecht?'),
    v_suspicious: T('Check before you answer', 'Eerst nakijken, dan antwoorden', 'Vérifiez avant de répondre', 'Prüfe, bevor du antwortest'),
    v_scam: T('This looks like a scam', 'Dit lijkt oplichting', 'Ceci ressemble à une arnaque', 'Das sieht nach Betrug aus'),
    v_danger: T('This is a threat. Help is there.', 'Dit is een dreigement. Er is hulp.', 'C’est une menace. De l’aide existe.', 'Das ist eine Drohung. Es gibt Hilfe.'),
    // fallback only: the engine's own r.summary (in the right French register) is shown when it is there
    s_safe: T('That is not a guarantee: Veto reads the words and cannot see who really sent this.',
      'Dat is geen garantie: Veto leest de woorden en kan niet zien wie dit echt stuurde.',
      'Ce n’est pas une garantie : Veto lit les mots et ne voit pas qui a vraiment envoyé ceci.',
      'Das ist keine Garantie: Veto liest die Worte und kann nicht sehen, wer das wirklich geschickt hat.'),
    s_suspicious: T('Some lines here are used in scams. Check with the sender another way before you do anything.',
      'Sommige zinnen hier komen voor in oplichting. Vraag het op een andere manier na bij de afzender voor je iets doet.',
      'Certaines phrases ici servent dans des arnaques. Vérifiez auprès de l’expéditeur par un autre moyen avant d’agir.',
      'Einige Sätze hier werden bei Betrug benutzt. Frag beim Absender auf einem anderen Weg nach, bevor du etwas tust.'),
    s_scam: T('This matches the way scams are written. Do not pay, tap the link or send a code.',
      'Dit is geschreven zoals oplichting geschreven wordt. Betaal niet, tik niet op de link en stuur geen code.',
      'Ce message est écrit comme les arnaques. Ne payez pas, ne touchez pas le lien, n’envoyez aucun code.',
      'Das passt zur Schreibweise von Betrug. Zahl nicht, tipp nicht auf den Link und schick keinen Code.'),
    nothingMarked: T('Nothing marked in this message.', 'Niets gemarkeerd in dit bericht.', 'Rien de surligné dans ce message.', 'In dieser Nachricht ist nichts markiert.'),
    meta: T('Checked on this device in {ms}. Every quote matches the message word for word.', 'Nagekeken op dit toestel in {ms}. Elk citaat komt woord voor woord uit het bericht.', 'Vérifié sur cet appareil en {ms}. Chaque citation correspond mot pour mot au message.', 'Auf diesem Gerät in {ms} geprüft. Jedes Zitat stimmt Wort für Wort mit der Nachricht überein.'),
    metaBad: T('Checked on this device in {ms}. Some quotes could not be matched word for word.', 'Nagekeken op dit toestel in {ms}. Sommige citaten konden niet woord voor woord teruggevonden worden.', 'Vérifié sur cet appareil en {ms}. Certaines citations n’ont pas pu être retrouvées mot pour mot.', 'Auf diesem Gerät in {ms} geprüft. Einige Zitate konnten nicht Wort für Wort abgeglichen werden.'),
    metaTiny: T('The small on-device model also read one line as {label}.', 'Het kleine model op dit toestel las ook één zin als {label}.', 'Le petit modèle sur l’appareil a aussi lu une phrase comme {label}.', 'Das kleine Modell auf diesem Gerät hat außerdem einen Satz als {label} gelesen.'),
    tiny_coercion: T('pressure', 'druk', 'pression', 'Druck'),
    tiny_urgency: T('rush', 'haast', 'urgence', 'Eile'),
    minorOn: T('Under-16 help is on: help lines for young people are shown.', 'Hulp voor jonger dan 16 staat aan: je ziet hulplijnen voor jongeren.', 'L’aide pour les moins de 16 ans est activée : des lignes d’aide pour les jeunes sont affichées.', 'Hilfe für unter 16 ist an: Du siehst Hilfetelefone für Jugendliche.'),
    announce: T('Veto: {verdict}. {n} marked.', 'Veto: {verdict}. {n} gemarkeerd.', 'Veto : {verdict}. {n} surligné(s).', 'Veto: {verdict}. {n} markiert.'),
    limitsH: T('What Veto can and cannot tell', 'Wat Veto wel en niet kan zien', 'Ce que Veto peut et ne peut pas dire', 'Was Veto kann und was nicht'),
    limit1: T('Veto reads the words. It cannot know who really sent a message, or whether it is true, so "Veto found no known warning signs" is not a guarantee.',
      'Veto leest de woorden. Het kan niet weten wie een bericht echt stuurde of of het klopt, dus "Veto vond geen bekende waarschuwingstekens" is geen garantie.',
      'Veto lit les mots. Il ne peut pas savoir qui a vraiment envoyé un message ni s’il est vrai : « Veto n’a trouvé aucun signal d’alerte connu » n’est donc pas une garantie.',
      'Veto liest die Worte. Es kann nicht wissen, wer eine Nachricht wirklich geschickt hat oder ob sie stimmt, deshalb ist „Veto hat keine bekannten Warnzeichen gefunden“ keine Garantie.'),
    limit2: T('It never opens links. It judges the address only: look-alike names, hidden destinations, bare numbers, brand names in front of someone else’s domain.',
      'Het opent nooit links. Het beoordeelt alleen het adres: namen die op echte lijken, verborgen bestemmingen, kale nummers, merknamen vóór het domein van iemand anders.',
      'Il n’ouvre jamais les liens. Il juge seulement l’adresse : noms imités, destinations cachées, simples numéros, nom de marque devant le domaine de quelqu’un d’autre.',
      'Es öffnet nie Links. Es beurteilt nur die Adresse: ähnlich aussehende Namen, versteckte Ziele, nackte Nummern, Markennamen vor der Domain von jemand anderem.'),
    limit3: T('It works in English, Dutch, French and German. New scam wording needs new rules.',
      'Het werkt in het Engels, Nederlands, Frans en Duits. Nieuwe oplichterstaal vraagt nieuwe regels.',
      'Il fonctionne en anglais, néerlandais, français et allemand. Une nouvelle formulation d’arnaque demande de nouvelles règles.',
      'Es funktioniert auf Englisch, Niederländisch, Französisch und Deutsch. Neue Betrugsformulierungen brauchen neue Regeln.'),
    limit4: T('Your text stays in this tab only. Press Clear or close the tab and it is gone.', 'Je tekst blijft alleen in dit tabblad. Kies Wissen of sluit het tabblad en hij is weg.', 'Votre texte reste uniquement dans cet onglet. Appuyez sur Effacer ou fermez l’onglet et il disparaît.', 'Dein Text bleibt nur in diesem Tab. Drück auf Leeren oder schließ den Tab, dann ist er weg.'),
    unavailable: T('The message checker did not load (core/veto-msg.js). The rest of the showcase still works.', 'De berichtcheck is niet geladen (core/veto-msg.js). De rest van de showcase werkt nog.', 'La vérification de message n’a pas été chargée (core/veto-msg.js). Le reste de la vitrine fonctionne.', 'Die Nachrichtenprüfung wurde nicht geladen (core/veto-msg.js). Der Rest der Showcase funktioniert weiter.')
  };

  // Layout only: everything else comes from assets/veto.css (DESIGN.md v2).
  const CSS = [
    '.mc .mc-main{padding-top:20px}',
    '.mc .mc-res{scroll-margin-top:124px}',
    // three blocks: the box, the answer, the samples. Beside each other on a wide window; on a phone the answer comes right under the box.
    '@media(min-width:861px){.mc .side{grid-template-columns:minmax(0,1fr) minmax(0,1.3fr);grid-template-rows:auto 1fr;gap:0 56px}.mc .mc-res{grid-column:2;grid-row:1/span 2}.mc .mc-more{grid-column:1;grid-row:2}}',
    '@media(max-width:860px){.mc .mc-res:has(.mc-empty){display:none}}',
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
    '.mc .mc-others summary{min-height:44px;display:list-item;padding:9px 0}',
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
    '.mc .mc-help .ct{font-weight:600;overflow-wrap:anywhere}',
    '.mc .mc-help a.ct{display:inline-block;padding:4px 0}',
    '.mc .mc-country{margin:0 0 4px}',
    '.mc .mc-msg{margin-top:22px}',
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
      text: '', result: null, sampleId: '', shared: false, speaking: false, omittedExtra: 0, lastOverflow: 0
    };
    const t = function (k, vars) { const o = S[k]; return o ? fill(o[state.lang] || o.en, vars) : k; };
    const pick = function (o) { return o ? (o[state.lang] || o.en || '') : ''; };
    const ready = typeof V.checkMessage === 'function';
    let disposed = false, timer = 0;

    el.innerHTML = '<div class="mc"><style>' + CSS + '</style><p class="sr" role="status" aria-live="polite" id="mc-live" data-veto-ignore></p><div class="wrap">' +
      '<header class="page-head">' +
        '<h1 data-t="h1"></h1>' +
        '<p class="lede" data-t="lede"></p>' +
      '</header>' +
      '<section class="sec mc-main"><div class="side">' +
        '<div class="mc-in">' +
          '<form id="mc-form" novalidate>' +
            '<p class="mc-shared" id="mc-shared" role="status" hidden data-t="shared"></p>' +
            '<label class="lbl" for="mc-text" data-t="label"></label>' +
            '<textarea id="mc-text" spellcheck="false" autocomplete="off" autocapitalize="off" data-t-ph="placeholder"></textarea>' +
            '<p class="mc-shared" id="mc-omit" role="status" hidden></p>' +
            '<div class="row mc-actions">' +
              '<button type="submit" class="btn" id="mc-run" data-t="check"></button>' +
              '<button type="button" class="btn secondary" id="mc-paste" data-t="paste" hidden></button>' +
              '<button type="button" class="link" id="mc-clear" data-t="clear"></button>' +
            '</div>' +
            '<p class="small mc-note" id="mc-paste-note" role="status"></p>' +
            '<p class="small mc-note"><span data-t="privacy"></span></p>' +
            '<p class="small mc-note" id="mc-share-hint" hidden></p>' +
          '</form>' +
        '</div>' +
        '<div class="mc-res" id="mc-res" data-veto-ignore tabindex="-1" aria-labelledby="mc-res-h">' +
          '<h2 class="sr" id="mc-res-h" data-t="resultH"></h2>' +
          '<div id="mc-out" class="mc-out" data-veto-example></div>' +
        '</div>' +
        '<div class="mc-more">' +
          '<h2 class="mc-samples-h" id="mc-samples-h" data-t="samples"></h2>' +
          '<ul class="mc-samples" id="mc-samples" aria-labelledby="mc-samples-h"></ul>' +
          '<details class="mc-others"><summary data-t="otherSamples"></summary><ul class="mc-samples" id="mc-samples-2"></ul></details>' +
          '<p class="small mc-note" data-t="samplesNote"></p>' +
          '<div class="mc-langrow" data-veto-ignore>' +
            '<span class="lbl" id="mc-lang-l" data-t="lang"></span>' +
            '<div class="choice" role="group" aria-labelledby="mc-lang-l" id="mc-langs">' +
              LANGS.map(function (l) { return '<button type="button" data-lang="' + l + '" lang="' + l + '" aria-pressed="' + (l === state.lang) + '">' + esc(ENDONYM[l]) + '</button>'; }).join('') +
            '</div>' +
          '</div>' +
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
      // the person's own language first; the rest behind one line
      const row = function (s) {
        const own = s.lang === state.lang;
        return '<li><button type="button" class="link mc-sample" data-sample="' + esc(s.id) + '" aria-pressed="' + (s.id === state.sampleId) + '">' +
          esc(pick(s.label)) + (own ? '' : ' <span aria-hidden="true">(' + esc(s.lang.toUpperCase()) + ')</span><span class="sr">, ' + esc(langName(s.lang)) + '</span>') + '</button></li>';
      };
      $('#mc-samples').innerHTML = SAMPLES.filter(function (s) { return s.lang === state.lang; }).map(row).join('');
      $('#mc-samples-2').innerHTML = SAMPLES.filter(function (s) { return s.lang !== state.lang; }).map(row).join('');
      el.querySelector('.mc').setAttribute('lang', state.lang);
    }
    function langName(l) {
      return ({ en: { en: 'English', nl: 'Engels', fr: 'anglais', de: 'Englisch' }, nl: { en: 'Dutch', nl: 'Nederlands', fr: 'néerlandais', de: 'Niederländisch' }, fr: { en: 'French', nl: 'Frans', fr: 'français', de: 'Französisch' }, de: { en: 'German', nl: 'Duits', fr: 'allemand', de: 'Deutsch' } }[l] || {})[state.lang] || l;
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
          '<span class="mc-ref"><span class="sr" lang="' + state.lang + '">(' + esc(nums.map(function (k) { return t('note', { n: k }); }).join(', ')) + ')</span><span aria-hidden="true">' + nums.join(',') + '</span></span>';
        pos = m.b;
      });
      html += plain(pos, n);
      return html;
    }
    function riskWord(risk) { return t('risk_' + risk); }
    // a link is never clickable: its host in bold, the risk word after it
    function linkInline(l) {
      return '<span class="mc-link r-' + esc(l.risk) + '"><b aria-hidden="true">' + esc(l.host) + '</b> <small aria-hidden="true" lang="' + state.lang + '">(' + esc(riskWord(l.risk)) + ')</small>' +
        '<span class="sr" lang="' + state.lang + '">' + esc(t('linkSr', { host: l.host, risk: riskWord(l.risk) })) + '</span></span>';
    }

    function fmtMs(ms) {
      if (typeof ms !== 'number' || !isFinite(ms)) return '?';
      const loc = { en: 'en-IE', nl: 'nl-BE', fr: 'fr-BE', de: 'de-DE' }[state.lang];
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
      const care = v === 'care', unread = v === 'unread';
      const vTitle = unread ? pick(r.title) : t('v_' + v);
      const vClass = v === 'safe' || care ? ' good' : (v === 'scam' || v === 'danger') ? ' bad' : '';
      let h = '';
      // the message's language: the engine's guess, unless the text is a known sample in another language
      const bubbleLang = (V.gloss && V.gloss.langOf(text, r.lang)) || r.lang || '';
      // the message, as it arrived
      const bubble = '<p class="sr">' + esc(t('from')) + '</p>' +
        '<p class="mc-bubble"' + (/^(?:en|nl|fr|de)$/.test(bubbleLang) ? ' lang="' + bubbleLang + '"' : '') + '>' + bubbleHTML(text, r) + '</p>' + (V.gloss ? V.gloss.line(text, bubbleLang) : '');
      // verdict: for a threat the calm, non-blaming line comes first
      h += '<div class="mc-v mc-v-' + esc(v) + '">' +
        (v === 'danger' && r.lead ? '<p class="mc-lead">' + esc(pick(r.lead)) + '</p>' : '') +
        '<p class="verdict mc-verdict' + vClass + '">' + esc(vTitle) + '</p>' +
        (v === 'danger' ? '' : '<p>' + esc(summaryLine(r, vTitle) || t('s_' + v)) + '</p>') + '</div>';
      if (r.unread && !unread && V.UNREAD) h += '<p>' + esc(pick(V.UNREAD.moreMessage)) + '</p>';
      // after a threat or worrying words, and for a long text, what to do comes before the message itself
      const helpFirst = v === 'danger' || care || text.length > 700;
      if (!helpFirst) h += '<div class="mc-msg">' + bubble + '</div>';
      // question
      if (!care) h += '<p class="mc-ask">' + esc(t('ask')) + ': <span class="q">' + esc(pick(r.ask)) + '</span></p>';
      // steps
      if (!care) h += '<div class="mc-sec"><h3>' + esc(t('todo')) + '</h3><ol class="mc-steps">' +
        (r.steps[state.lang] || r.steps.en).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol></div>';
      // help, as text lines
      if (r.help && r.help.length) {
        const where = countryName(r.country);
        h += '<div class="mc-sec"><h3>' + esc(t('help')) + '</h3>' +
          '<p class="small mc-country">' + esc(where ? t('helpFor', { country: where }) : t('helpUnknown')) +
          (canChangeCountry() ? ' <button type="button" class="link" id="mc-country">' + esc(t(where ? 'helpChange' : 'helpChoose')) + '</button>' : '') + '</p><ul class="mc-help">' +
          r.help.map(function (x) {
            const site = x.url ? String(x.url).replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '') : '';
            // the site is not repeated when it is the contact itself (cybersquad.be) or already in the note
            return '<li><b>' + esc(x.label ? pick(x.label) : x.name) + '</b>: ' + contactHTML(x) + '. ' + esc(pick(x.note)) +
              (site && site !== x.contact && pick(x.note).indexOf(site) < 0 ? ' <span class="small">' + esc(site) + '</span>' : '') + '</li>';
          }).join('') + '</ul>' + (state.minor ? '<p class="small" style="margin:8px 0 0">' + esc(t('minorOn')) + '</p>' : '') + '</div>';
      }
      if (helpFirst) h += '<div class="mc-sec">' + bubble + '</div>';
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
      if (!care && !(r.unread && !r.findings.length)) {
        h += '<div class="mc-sec"><h3>' + esc(t('marked')) + '</h3>';
        if (r.findings.length) {
          const seen = {};
          h += '<ol class="found">' + r.findings.map(function (f, i) {
            return '<li><b><span class="sr">' + esc(t('note', { n: i + 1 })) + ': </span>' + esc(pick(f.title)) + '</b>' +
              '<p>' + esc(pick(f.explain)) + ' <span class="q">' + esc(pick(f.ask)) + '</span></p>' +
              f.evidence.filter(function (e) { const k = e.quote; if (seen[k]) return false; seen[k] = 1; return true; })
                .map(function (e) { return '<p class="mc-quote">' + (V.gloss ? V.gloss.block(e.quote, bubbleLang, 'q') : '<span class="q">' + esc(e.quote) + '</span>') + '</p>'; }).join('') + '</li>';
          }).join('') + '</ol>';
        } else h += '<p>' + esc(t('nothingMarked')) + '</p>';
        h += '</div>';
      }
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

    // A number to call, an address to write to or a site: something to tap, the same way as on the extension's card.
    function contactHTML(x) {
      const c = String(x.contact || ''), digits = c.replace(/[\s().\/-]/g, ''), site = /^https:\/\//.test(x.url || '');
      const href = /^\+?\d{3,}$/.test(digits) ? 'tel:' + digits : /^[^@\s]+@[^@\s]+$/.test(c) ? 'mailto:' + c : site ? x.url : '';
      if (!href) return '<span class="ct">' + esc(c) + '</span>';
      return '<a class="ct" href="' + esc(href) + '"' + (/^https/.test(href) ? ' target="_blank" rel="noopener"' : '') + '>' + esc(c) + '</a>';
    }
    function countryName(c) {
      if (!c) return '';
      try { return new Intl.DisplayNames([state.lang], { type: 'region' }).of(c) || c; } catch (e) { return c; }
    }
    function canChangeCountry() { return !!(root.document && root.document.getElementById && root.document.getElementById('set-country')); }
    function openCountry() {
      const btn = root.document.getElementById('set-btn'), sel = root.document.getElementById('set-country');
      if (btn && btn.getAttribute('aria-expanded') !== 'true') btn.click();
      root.setTimeout(function () { if (sel) { try { sel.scrollIntoView({ block: 'center' }); } catch (e) { /* older browser */ } sel.focus(); } }, 0);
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
      try { return !!(V.voice && typeof V.voice.available === 'function' && V.voice.available(state.lang) && typeof V.voice.speak === 'function'); } catch (e) { return false; }
    }

    // A paste can be longer than the engine reads. It is not cut in the box: the first part is checked, the rest is
    // counted, said out loud and written under the box, and the verdict can never be "safe" for a message left unread.
    // Was the text replaced, or only edited? Decided from the edit itself, not from how alike the texts look: `beforeinput` records whether
    // ALL of the current text was selected (selectionStart 0, selectionEnd at the end), and an insert (a paste, a drop, typing) over such a
    // selection is a replacement. Anything else (a deletion, a typo fix, a paste into the middle, a replaced middle part) is an edit and
    // keeps the count. Undo and redo restore the count that belonged to the text they bring back; with no record the count stays (the safe side).
    // (Same helper as in extension/popup.js; test/ext-msg-omit.test.mjs runs both.)
    function omitGuard() {
      // One record per editing-history state: { k: the text's signature, n: the omitted count that went with it }. The box's own undo stack is
      // not readable, so this one mirrors it: a committed edit drops the states after the current one and adds its own; undo and redo look for the
      // text they brought back in THEIR direction from the current state, so the same text reached twice (an 8 000-character prefix before a cut
      // and again after a paste) keeps the count of the state it really is. A text found in no state, or only on the wrong side, keeps the larger count.
      let whole = false, armedFor = null, states = [], pos = -1;
      function sig(v) { let h = 2166136261; for (let i = 0; i < v.length; i++) { h ^= v.charCodeAt(i); h = Math.imul(h, 16777619); } return v.length + ':' + (h >>> 0); }
      function sync(before, extra) { let k = sig(before); if (pos < 0 || !states[pos] || states[pos].k !== k) { states = [{ k: k, n: extra }]; pos = 0; } }   // a text set by a script starts a new history
      function push(v, n) { states = states.slice(0, pos + 1); states.push({ k: sig(v), n: n }); if (states.length > 200) states.shift(); pos = states.length - 1; }
      return {
        arm: function (box) { let v = String(box.value); whole = v.length > 0 && box.selectionStart === 0 && box.selectionEnd === v.length; armedFor = v; },
        next: function (box, e, prev, extra) {
          let type = String((e && e.inputType) || ''), v = String(box.value), before = String(prev || '');
          let all = whole && armedFor === before;
          whole = false; armedFor = null;
          if (/^history/.test(type)) {
            let k = sig(v), dir = /redo/i.test(type) ? 1 : -1, big = extra;
            for (let i = pos + dir; i >= 0 && i < states.length; i += dir) if (states[i].k === k) { pos = i; return states[i].n; }
            for (let j = 0; j < states.length; j++) if (states[j].k === k && states[j].n > big) big = states[j].n;
            return big;
          }
          sync(before, extra);
          let n = extra;
          if (!v.trim()) n = 0;
          else if (extra && all && /^insert/.test(type)) n = 0;
          push(v, n);
          return n;
        },
        forget: function () { whole = false; armedFor = null; states = []; pos = -1; }
      };
    }
    const omit = omitGuard();
    // Kept for this tab only, so Back, a reload or a look at another page does not lose the message.
    function saveDraft() {
      try {
        const s = root.sessionStorage;
        if (!s) return;
        if (!ta.value.trim()) s.removeItem(DRAFT_KEY);
        else s.setItem(DRAFT_KEY, JSON.stringify(state.sampleId ? { sample: state.sampleId } : { text: ta.value.slice(0, 60000), left: state.omittedExtra + Math.max(0, ta.value.length - 60000) }));
      } catch (e) { /* storage blocked: the text is simply not kept */ }
    }
    function readDraft() {
      try { const d = JSON.parse(root.sessionStorage.getItem(DRAFT_KEY) || 'null'); return d && (d.sample || typeof d.text === 'string') ? d : null; } catch (e) { return null; }
    }
    function omitNote(over) {
      const box = $('#mc-omit');
      const msg = over > 0 ? t('omit', { n: MAX_INPUT, m: over }) : '';
      if (box) { box.textContent = msg; box.hidden = !msg; }
      if (over !== state.lastOverflow) { state.lastOverflow = over; if (msg) live.textContent = msg; }
      return msg;
    }
    function run(announce) {
      const full = ta.value;
      const over = Math.max(0, full.length - MAX_INPUT);
      state.text = over ? full.slice(0, MAX_INPUT) : full;
      saveDraft();
      const omitMsg = omitNote(over + state.omittedExtra);   // what the box overflows plus what a cut share left out before it got here
      if (!ready) { render(); return; }
      if (!state.text.trim()) { stopVoice(); state.result = null; render(); if (announce) live.textContent = t('emptyBody'); return; }
      try { state.result = V.checkMessage(state.text, { lang: state.lang, minor: state.minor, omitted: over + state.omittedExtra }); }
      catch (e) { state.result = null; if (root.console) console.error('[veto] message check failed', e); }
      stopVoice();
      render();
      if (announce && state.result) {
        const r = state.result;
        live.textContent = '';
        const said = r.verdict === 'care' || r.verdict === 'unread' ? pick(r.title).replace(/([^?!.])$/, '$1.') + ' ' + pick(r.summary)
          : (r.verdict === 'danger' ? pick(r.lead) + ' ' : '') + t('announce', { verdict: t('v_' + r.verdict).replace(/[.!]+$/, ''), n: r.findings.length }) + ' ' + pick(r.ask);
        const say = (omitMsg ? omitMsg + ' ' : '') + said;
        root.setTimeout(function () { if (!disposed) live.textContent = say; }, 30);
      }
    }
    // shared helper from the shell: only moves when the verdict is off screen; takes focus after a button was pressed
    function scrollToResult(focus) {
      if (!state.result) return;
      if (typeof V.showResult === 'function') { V.showResult(out.querySelector('.mc-verdict'), { focus: !!focus }); return; }
      try { resBox.scrollIntoView({ block: 'nearest', behavior: 'auto' }); } catch (e) { /* ignore */ }
    }
    function loadSample(id, quiet) {
      const s = SAMPLES.filter(function (x) { return x.id === id; })[0];
      if (!s) return false;
      state.sampleId = id;
      state.omittedExtra = 0; omit.forget();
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
    $('#mc-form').addEventListener('submit', function (e) { e.preventDefault(); clearTimeout(timer); run(true); scrollToResult(true); });
    ta.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); clearTimeout(timer); run(true); scrollToResult(true); }
    });
    let prevValue = ta.value;
    ta.addEventListener('beforeinput', function () { omit.arm(ta); });
    ta.addEventListener('input', function (e) {
      if (state.sampleId) { state.sampleId = ''; el.querySelectorAll('.mc-sample').forEach(function (b) { b.setAttribute('aria-pressed', 'false'); }); }
      // Text cut from a long share stays counted while the person edits the part that is left: an edit does not bring the rest back.
      // It is forgotten only when the box is emptied, or when ALL of the text was selected and an insert replaced it (see omitGuard; the same
      // rule as the extension's popup); undo brings it back with the text.
      state.omittedExtra = omit.next(ta, e, prevValue, state.omittedExtra);
      prevValue = ta.value;
      clearTimeout(timer);
      timer = root.setTimeout(function () { if (!disposed) run(false); }, 350);
    });
    $('#mc-clear').addEventListener('click', function () {
      stopVoice();
      try { if (V.voice && typeof V.voice.stop === 'function') V.voice.stop(); } catch (e) { /* ignore */ }
      ta.value = ''; prevValue = ''; state.sampleId = ''; state.omittedExtra = 0; omit.forget(); $('#mc-shared').hidden = true; pasteNote.textContent = '';
      el.querySelectorAll('.mc-sample').forEach(function (b) { b.setAttribute('aria-pressed', 'false'); });
      run(false); ta.focus();
    });
    function onSample(e) {
      const b = e.target.closest('button[data-sample]'); if (!b) return;
      loadSample(b.getAttribute('data-sample'));
      scrollToResult(false);
    }
    $('#mc-samples').addEventListener('click', onSample);
    $('#mc-samples-2').addEventListener('click', onSample);
    // pasting over a sample replaces it: your own message never ends up inside the example
    ta.addEventListener('paste', function () { if (state.sampleId) ta.select(); });
    const pasteBtn = $('#mc-paste'), pasteNote = $('#mc-paste-note');
    const canPaste = !!(root.isSecureContext && root.navigator && root.navigator.clipboard && typeof root.navigator.clipboard.readText === 'function');
    if (pasteBtn) pasteBtn.hidden = !canPaste;
    if (canPaste && pasteBtn) pasteBtn.addEventListener('click', function () {
      pasteNote.textContent = '';
      root.navigator.clipboard.readText().then(function (text) {
        if (disposed) return;
        if (!String(text || '').trim()) { pasteNote.textContent = t('pasteEmpty'); return; }
        stopVoice(); clearTimeout(timer);
        state.sampleId = ''; state.omittedExtra = 0; omit.forget(); $('#mc-shared').hidden = true;
        el.querySelectorAll('.mc-sample').forEach(function (b) { b.setAttribute('aria-pressed', 'false'); });
        ta.value = String(text); prevValue = ta.value;
        run(true); scrollToResult(true);
      }, function () { if (!disposed) { pasteNote.textContent = t('pasteBlocked'); ta.focus(); } });
    });
    $('#mc-langs').addEventListener('click', function (e) {
      const b = e.target.closest('button[data-lang]'); if (!b) return;
      const l = b.getAttribute('data-lang');
      if (typeof app.set === 'function') app.set({ lang: l }); else setLang(l);
      if (app.settings && app.settings.lang !== l) setLang(l);   // set() unavailable or ignored
    });
    out.addEventListener('click', function (e) {
      if (e.target.closest('#mc-country')) { openCountry(); return; }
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
        const words = r.verdict === 'care' || r.verdict === 'unread' ? pick(r.title).replace(/([^?!.])$/, '$1.') + ' ' + pick(r.summary)
          : [r.verdict === 'danger' ? pick(r.lead) : '', t('v_' + r.verdict) + '.', pick(r.ask)].concat(r.steps[state.lang] || []).filter(Boolean).join(' ');
        try {
          const res = V.voice.speak(words, state.lang, { onend: function () { if (!disposed && state.speaking) { state.speaking = false; const b = $('#mc-read'); if (b) { b.setAttribute('aria-pressed', 'false'); b.lastChild.textContent = t('read'); } } } });
          state.speaking = !!(res && res.ok !== false);
          if (res && res.reason === 'no-local-voice') live.textContent = t('noVoice');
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
        unsub = app.onSettings(function (s, changed) {
          s = s || app.settings || {};
          const minor = !!s.minor;
          const minorChanged = minor !== state.minor;
          state.minor = minor;
          if (s.lang && s.lang !== state.lang) setLang(s.lang);
          if (minorChanged || (changed && changed.indexOf('country') >= 0)) run(false);
        });
      } catch (e) { unsub = null; }
    }

    applyTexts();
    if (V.pwa && typeof V.pwa.hint === 'function') V.pwa.hint($('#mc-share-hint'), 'message');

    // ---- start: a text shared from another app (PWA share target), or a sample named in the hash ----
    let shared = null, sharedTotal = 0;
    try {
      if (/^#messages\b/.test(String(root.location && root.location.hash || ''))) {
        // The whole share is consumed in one place (V.pwa.takeShare): session keys, image URL and the in-memory copy.
        const pw = V.pwa;
        const got = pw && pw.share && !pw.share.image && typeof pw.takeShare === 'function' ? pw.takeShare() : null;
        if (got) { shared = got.text; sharedTotal = Math.max(Number(got.length) || 0, String(got.text || '').length); }
        else if (root.sessionStorage) {
          shared = root.sessionStorage.getItem(SHARE_KEY);
          if (shared != null) { sharedTotal = String(shared).length; root.sessionStorage.removeItem(SHARE_KEY); }
        }
      }
    } catch (e) { shared = null; }
    if (shared && String(shared).trim()) {
      const full = String(shared);
      ta.value = full.slice(0, MAX_INPUT);
      state.omittedExtra = Math.max(0, sharedTotal - MAX_INPUT);   // the cut part goes to the engine as 'omitted', so a long share is never called safe
      omit.forget();
      prevValue = ta.value;
      const sh = $('#mc-shared');
      if (sharedTotal > MAX_INPUT) { sh.textContent = t('sharedCut', { n: MAX_INPUT, total: sharedTotal }); sh.removeAttribute('data-t'); }
      sh.hidden = false;
      run(true); scrollToResult(false);
    } else if (app.route && app.route.param && loadSample(String(app.route.param))) {
      /* a sample named in the address */
    } else {
      const d = V.pwa && V.pwa.shareLost ? null : readDraft();
      if (!(d && d.sample && loadSample(d.sample, true))) {
        if (d && d.text) { ta.value = d.text; prevValue = ta.value; state.omittedExtra = Number(d.left) || 0; omit.forget(); run(false); }
        else render();
      }
      if (V.pwa && V.pwa.shareLost) shareGone();
    }
    // a share that has expired or was already used says so, instead of leaving someone else's text in the box
    function shareGone() {
      if (disposed) return;
      if (V.pwa) V.pwa.shareLost = false;
      stopVoice(); state.sampleId = ''; state.omittedExtra = 0; omit.forget(); ta.value = ''; prevValue = '';
      state.result = null; state.text = ''; render();
      const sh = $('#mc-shared'); sh.setAttribute('data-t', 'shareLost'); sh.textContent = t('shareLost'); sh.hidden = false;
    }
    if (root.addEventListener) root.addEventListener('veto:share-lost', shareGone);

    return function cleanup() {
      disposed = true;
      if (root.removeEventListener) root.removeEventListener('veto:share-lost', shareGone);
      clearTimeout(timer);
      stopVoice();
      if (typeof unsub === 'function') { try { unsub(); } catch (e) { /* ignore */ } }
      el.innerHTML = '';
    };
  }

  (V.views = V.views || []).push({ id: 'messages', title: 'Message check', order: 3, mount: mount });
})(typeof globalThis !== 'undefined' ? globalThis : this);
