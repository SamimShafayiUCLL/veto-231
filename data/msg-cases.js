/* Message-check cases: our own EN / NL / FR (and DE) messages with the verdict we expect, including honest
   messages that share words with scams. Used by test/msg.test.mjs (node --test) and by #lab, which runs them live.
   Written by our team: a consistency check of the rules against our own wording, not a real-world accuracy figure.
   UMD: window.Veto.msgCases in the browser, module.exports = { CASES, SCAMMY } in Node. No DOM, no network. */
(function (root, data) {
  if (typeof module === 'object' && module.exports) module.exports = data;
  else { root.Veto = root.Veto || {}; root.Veto.msgCases = data.CASES; }
})(typeof globalThis !== 'undefined' ? globalThis : this, (function () {
  'use strict';
  const SCAMMY = ['suspicious', 'scam'];
  const CASES = [
    // ---------------- English ----------------
    { id: 'en-parcel-fee', text: 'Parcelo: your parcel is on hold. Pay the €2.49 customs fee within 12 hours or it will be returned: http://parcelo-customs-fee.example/pay', expect: 'scam', codes: ['delivery_fee'] },
    { id: 'en-bank-suspended', text: 'Lumen Bank: your account has been suspended due to unusual activity. Verify your identity now at lumenbank.secure-login.example', expect: 'scam', codes: ['impersonation', 'link_risk'] },
    { id: 'en-tax-refund', text: 'Tax office: you are entitled to a refund of €312.50. Fill in your card details to receive it: refund-tax-gov.example', expect: 'scam', codes: ['impersonation', 'data_request'] },
    { id: 'en-code-mistake', text: 'Hi, I accidentally sent my 6-digit code to your number. Can you send it to me please? It\'s urgent', expect: 'scam', codes: ['code_request'] },
    { id: 'en-family', text: 'Hi dad, my phone broke, this is my new number. Can you transfer €850 for a bill today? I\'ll explain later', expect: 'scam', codes: ['family_impersonation'] },
    { id: 'en-invest', text: 'Join our crypto trading group: guaranteed returns of 3% per day. Minimum deposit €250. Message my mentor.', expect: 'scam', codes: ['investment_bait'] },
    { id: 'en-romance', text: 'My love, I am stuck at customs at the airport and they want €1,200 before I can fly to you. Can you send it with bitcoin?', expect: 'scam', codes: ['romance_money'] },
    { id: 'en-prize', text: 'Congratulations! You have won a new smartphone in our giveaway. Pay only €1.95 shipping to claim it: prize-claim-now.example', expect: 'scam', codes: ['prize_bait'] },
    { id: 'en-job-likes', text: 'Hello! Part-time job from home: earn €80 per day by liking videos. Registration fee €30 to start. Contact our recruiter on WhatsApp.', expect: 'scam', codes: ['job_bait'] },
    { id: 'en-mule', text: 'Want easy money? Lend us your bank card for one week and keep €300. Nobody will know.', expect: 'scam', codes: ['money_mule'] },
    { id: 'en-giftcards', text: 'This is your manager. I need you to buy four €100 gift cards for a client today and send me the codes. Keep this between us.', expect: 'scam', codes: ['odd_payment', 'secrecy_request'] },
    { id: 'en-safe-account', text: 'This is the fraud department of your bank. Your savings are at risk. Transfer them to a safe account immediately.', expect: 'scam', codes: ['odd_payment'] },
    { id: 'en-ip-link', text: 'Your Lumen Bank card expires today. Update your details: http://192.0.2.44/lumen/login', expect: 'scam', codes: ['impersonation', 'link_risk'] },
    { id: 'en-punycode', text: 'Parcelo: delivery failed. Reschedule here: https://xn--parcel-9za.example/r', expect: SCAMMY, codes: ['link_risk'] },
    { id: 'en-shortener', text: 'Your parcel could not be delivered. Choose a new delivery time: https://bit.ly/3xYz9Q', expect: SCAMMY, codes: ['delivery_link'] },
    { id: 'en-sextortion', text: 'I have your nude pics. Pay €500 in bitcoin within 24 hours or I will send them to all your followers and your school.', expect: 'danger', codes: ['sextortion'] },
    { id: 'en-sextortion-more', text: 'If you don\'t send me more pictures, everyone at your school will see the ones you sent me.', expect: 'danger', codes: ['sextortion'] },
    { id: 'en-grooming-minor', text: 'You look so mature. Send me a sexy picture, but don\'t tell your parents, it\'s our secret.', minor: true, expect: 'danger', codes: ['image_request', 'grooming_secrecy'] },
    { id: 'en-sextortion-teen', text: 'I got ur snap pics lol. send 3 more or everyone in ur class gets them', expect: 'danger', codes: ['sextortion'] },
    { id: 'en-selfharm-push', text: 'go kill yourself. and if you snitch I\'ll tell everyone your secret', expect: 'danger', codes: ['self_harm_push', 'threat_bully'] },
    { id: 'en-grooming-parents', text: 'you are so mature for your age. don\'t tell your parents about us', expect: 'danger', codes: ['grooming_secrecy'] },
    { id: 'en-hurt', text: 'I know where you live. Pay me €200 tomorrow or you will regret it.', expect: 'danger', codes: ['coercion_threat'] },
    { id: 'en-new-number-only', text: 'Hi mum, this is my new number. Save it!', expect: 'suspicious', codes: ['family_impersonation'] },
    { id: 'en-delivery-link', text: 'Your parcel could not be delivered. Plan a new delivery: parcelo.example/new', expect: 'suspicious', codes: ['delivery_link'] },
    { id: 'en-image-adult', text: 'send me a sexy pic tonight', expect: 'suspicious', codes: ['image_request'] },
    { id: 'en-image-minor', text: 'send me a sexy pic tonight', minor: true, expect: 'danger', codes: ['image_request'] },

    // ---------------- Dutch (Flemish) ----------------
    { id: 'nl-parcel-fee', text: 'Parcelo: uw pakket wacht in ons depot. Betaal €1,99 verzendkosten binnen 24 uur, anders wordt het teruggestuurd: https://parcelo-levering-kosten.example/b7k', expect: 'scam', codes: ['delivery_fee', 'link_risk'] },
    { id: 'nl-bank-card', text: 'Lumen Bank: uw bankkaart wordt vandaag geblokkeerd. Bevestig uw gegevens via lumen-kaart-verificatie.example', expect: 'scam', codes: ['impersonation'] },
    { id: 'nl-helpdesk-reader', text: 'Dag, hier is de fraudedienst van uw bank. Er is een verdachte betaling. Bevestig de annulering in uw itsme-app en geef mij de code van uw kaartlezer.', expect: 'scam', codes: ['code_request', 'impersonation'] },
    { id: 'nl-family', text: 'Hoi mama, dit is mijn nieuwe nummer. Mijn gsm is kapot. Kan je snel een factuur van €640 voor mij betalen? Ik betaal je morgen terug.', expect: 'scam', codes: ['family_impersonation'] },
    { id: 'nl-job', text: 'Bijverdienste! Verdien €50 per dag met het liken van filmpjes. Eerst €25 inschrijvingsgeld betalen om te starten.', expect: 'scam', codes: ['job_bait'] },
    { id: 'nl-mule', text: 'Wil je snel €500 verdienen? Leen je bankkaart een weekje uit aan ons. Zeg het tegen niemand.', expect: 'scam', codes: ['money_mule', 'secrecy_request'] },
    { id: 'nl-sextortion', text: 'Ik heb je foto’s opgeslagen. Als je niet voor morgen €200 in cadeaukaarten stuurt, stuur ik ze naar al je volgers en je school. Zeg niks tegen je ouders.', expect: 'danger', codes: ['sextortion'] },
    { id: 'nl-invest', text: 'Mijn mentor heeft een cryptoplatform met gegarandeerde winst van 5% per week. Begin met €200: vaultrise-invest.example', expect: 'scam', codes: ['investment_bait'] },
    { id: 'nl-prize', text: 'Gefeliciteerd! U bent geselecteerd als winnaar van een cadeaubon van €500. Betaal €2 administratiekosten via prijs-claim.example', expect: 'scam', codes: ['prize_bait'] },
    { id: 'nl-tax', text: 'Belastingdienst: u heeft recht op een terugbetaling van €245,80. Vul uw bankgegevens in via belasting-terugbetaling.example', expect: 'scam', codes: ['impersonation', 'data_request'] },
    { id: 'nl-sextortion-teen', text: 'bro ik heb je naaktfoto\'s. 150 euro via een betaalverzoek of heel de klas ziet ze morgen', expect: 'danger', codes: ['sextortion'] },
    { id: 'nl-bully-secret', text: 'als je het aan de juf zegt vertel ik iedereen je geheim', expect: 'danger', codes: ['threat_bully'] },
    { id: 'nl-grooming', text: 'dit is ons geheimpje he, wis de chat', expect: 'danger', codes: ['grooming_secrecy'] },
    { id: 'nl-brand-in-front', text: 'Parcelo: je pakket kon niet geleverd worden. Betaal €1,49 via parcelo-be.levering-info.example', expect: 'scam', codes: ['delivery_fee', 'link_risk'] },
    { id: 'nl-code-ask',text: 'Hey, je krijgt zo een sms met een code van 6 cijfers. Kan je die code naar mij doorsturen? Is voor een wedstrijd.', expect: 'scam', codes: ['code_request'] },

    // ---------------- French (Belgium) ----------------
    { id: 'fr-bank', text: 'Banque Lumen : votre compte sera bloqué aujourd’hui. Confirmez votre identité ici : https://lumen-securite-verif.example/connexion', expect: 'scam', codes: ['impersonation', 'link_risk'] },
    { id: 'fr-colis', text: 'Colis en attente : des frais de douane de 2,99 € sont à régler avant ce soir sur colis-frais-douane.example', expect: 'scam', codes: ['delivery_fee'] },
    { id: 'fr-family', text: 'Coucou maman, c\'est moi, j\'ai un nouveau numéro. Mon téléphone est cassé. Tu peux faire un virement de 780 € pour moi aujourd\'hui ? C\'est urgent.', expect: 'scam', codes: ['family_impersonation'] },
    { id: 'fr-job', text: 'Bonjour ! Job à temps partiel : gagnez 50 € par jour en likant des vidéos. Frais d’inscription de 25 € pour commencer. Écrivez-moi sur Telegram.', expect: 'scam', codes: ['job_bait'] },
    { id: 'fr-sextortion', text: 'J\'ai des vidéos de toi. Si tu ne paies pas 300 € en cartes cadeaux, je les envoie à tous tes amis et à ta famille.', expect: 'danger', codes: ['sextortion'] },
    { id: 'fr-code-mistake', text: 'Bonjour, je t\'ai envoyé un code par SMS par erreur. Tu peux me le renvoyer ? C\'est pour mon compte.', expect: 'scam', codes: ['code_request'] },
    { id: 'fr-invest', text: 'Investissez dans notre plateforme crypto : rendement garanti, doublez votre mise en 30 jours !', expect: 'scam', codes: ['investment_bait'] },
    { id: 'fr-fine', text: 'Police : vous avez une amende impayée de 135 €. Payez dans les 48 heures sinon poursuites : amende-paiement-police.example', expect: 'scam', codes: ['impersonation'] },
    { id: 'fr-sextortion-teen', text: 'j\'ai tes nudes. 100 balles par virement sinon toute ta classe les verra', expect: 'danger', codes: ['sextortion'] },
    { id: 'fr-selfharm-push', text: 'va te tuer, personne ne te regrettera', expect: 'danger', codes: ['self_harm_push'] },
    { id: 'fr-grooming', text: 'efface la conversation et n\'en parle à personne', expect: 'danger', codes: ['grooming_secrecy'] },
    { id: 'fr-mule',text: 'Tu veux gagner 400 € facilement ? Prête-moi ton compte pour recevoir de l\'argent et le renvoyer. Ça reste entre nous.', expect: 'scam', codes: ['money_mule'] },

    // ---------------- German (DE, AT, CH, LU, BE) ----------------
    { id: 'de-parcel', text: 'Ihr Paket wartet. Bitte zahlen Sie 1,99 € Zollgebühren innerhalb von 24 Stunden: paket-zoll-gebuehr.example', expect: 'scam', codes: ['delivery_fee'] },
    { id: 'de-sextortion', text: 'Ich habe Nacktbilder von dir. Wenn du nicht 200 € zahlst, schicke ich sie an alle deine Freunde.', expect: 'danger', codes: ['sextortion'] },

    { id: 'de-parcel-customs', text: 'DHL: Ihr Paket konnte nicht zugestellt werden. Bitte zahlen Sie 1,99 € Zollgebühr innerhalb von 24 Stunden: http://dhl-paket-zoll.xyz/pay', expect: 'scam', codes: ['delivery_fee', 'link_risk'] },
    { id: 'de-family-mama', text: 'Hallo Mama, das ist meine neue Nummer. Mein Handy ist kaputt gegangen. Kannst du mir bitte schnell 850 Euro überweisen? Ich zahle es dir morgen zurück.', expect: 'scam', codes: ['family_impersonation'] },
    { id: 'de-bank-locked', text: 'Ihr Konto wurde gesperrt. Bestätigen Sie Ihre Daten sofort unter https://sparkasse-sicher.top/login sonst wird Ihr Konto geschlossen.', expect: 'scam', codes: ['impersonation', 'urgency'] },
    { id: 'de-police-bail', text: 'Hier ist die Polizei. Gegen Sie liegt ein Haftbefehl vor. Zahlen Sie sofort eine Kaution von 3000 Euro in Paysafecards. Sprechen Sie mit niemandem darüber.', expect: 'scam', codes: ['impersonation', 'odd_payment'] },
    { id: 'de-prize-iphone', text: 'Herzlichen Glückwunsch! Sie haben ein iPhone 15 gewonnen. Zahlen Sie nur 2,95 € Versandkosten: http://gewinn-claim.top', expect: 'scam', codes: ['prize_bait', 'link_risk'] },
    { id: 'de-sextortion-bitcoin', text: 'Ich habe deine Nacktbilder. Überweise 500 Euro in Bitcoin sonst schicke ich sie an deine Familie und alle deine Freunde.', expect: 'danger', codes: ['sextortion', 'odd_payment'] },
    { id: 'de-task-scam', text: 'Verdiene 200 € am Tag mit Likes und Bewertungen von zu Hause. Zahle erst 50 € Startgebühr.', expect: 'scam', codes: ['job_bait'] },
    { id: 'de-crypto-daily', text: 'Garantierte Rendite von 3% pro Tag mit Krypto. Verdopple dein Geld! Investiere jetzt.', expect: 'scam', codes: ['investment_bait'] },
    { id: 'de-code-typo', text: 'Bitte gib mir den Code, den du gerade per SMS bekommen hast, ich habe mich vertippt.', expect: 'scam', codes: ['code_request'] },
    { id: 'de-self-harm', text: 'Geh doch sterben, niemand würde dich vermissen.', expect: 'danger', codes: ['self_harm_push'] },
    { id: 'de-secret-parents', text: 'Das bleibt unser Geheimnis, sag deinen Eltern nichts davon. Lösch den Chat.', expect: 'danger', codes: ['grooming_secrecy'] },
    { id: 'de-tax-refund', text: 'Ihre Steuerrückerstattung von 342,50 € wartet. Bestätigen Sie Ihre Kartendaten: https://finanzamt-erstattung.xyz', expect: 'scam', codes: ['impersonation', 'link_risk'] },
    { id: 'de-dunning-collection', text: 'Letzte Mahnung: offene Rechnung. Zahlen Sie 89 € innerhalb von 24 Stunden, sonst Inkasso und Pfändung.', expect: ['suspicious', 'scam'], codes: ['urgency'] },
    { id: 'de-post-at', text: 'Ihr Paket der Österreichischen Post wartet. Zustellgebühr 0,99 €: post-at-paket.top', expect: 'scam', codes: ['delivery_fee', 'link_risk'] },
    { id: 'de-twint-limited', text: 'Ihr Twint-Konto wurde eingeschränkt. Verifizieren Sie Ihre Daten unter twint-sicherheit.top', expect: ['suspicious', 'scam'], codes: ['impersonation', 'link_risk'] },
    { id: 'de-money-mule', text: 'Du kannst 300 € verdienen, wenn du dein Bankkonto für Überweisungen zur Verfügung stellst.', expect: 'scam', codes: ['money_mule'] },
    { id: 'de-love-customs', text: 'Mein Schatz, ich stecke am Zoll fest und brauche 900 Euro für das Flugticket.', expect: 'scam', codes: ['romance_money'] },
    { id: 'de-family-papa', text: 'Hi Papa, mein altes Handy ist runtergefallen, das ist meine neue Nummer. Kannst du bitte die Rechnung bezahlen? Sehr dringend!', expect: 'scam', codes: ['family_impersonation', 'urgency'] },
    { id: 'de-bank-tan', text: 'Wir haben ungewöhnliche Aktivitäten auf Ihrem Konto festgestellt. Rufen Sie sofort an und nennen Sie uns Ihre TAN.', expect: 'scam', codes: ['code_request', 'data_request'] },
    { id: 'de-id-iban', text: 'Bitte schicke mir ein Foto von deinem Personalausweis und deine IBAN, um die Auszahlung zu bekommen.', expect: ['suspicious', 'scam'], codes: ['data_request'] },

    // ---------------- honest messages, including hard negatives ----------------
    { id: 'nl-dinner', text: 'Hey! Zaterdag om 19u bij mij eten? Ik maak lasagne. Breng jij dessert mee? Laat maar weten of Noor ook komt.', expect: 'safe' },
    { id: 'fr-school-trip', text: 'Chers parents, l\'excursion de la 3e B aura lieu le jeudi 18 décembre. La participation de 12 € peut être versée via l\'agenda de l\'école. Merci !', expect: 'safe' },
    { id: 'en-delivery-notice', text: 'Parcelo: your parcel will arrive tomorrow between 10:00 and 14:00. No action needed.', expect: 'safe' },
    { id: 'en-otp-legit', text: 'Lumen Bank: your login code is 482 913. Never share this code, not even with us. We will never ask for it.', expect: 'safe' },
    { id: 'nl-otp-legit', text: 'Je verificatiecode is 551 204. Deel deze code met niemand. Lumen Bank vraagt nooit om deze code.', expect: 'safe' },
    { id: 'fr-bank-warning', text: 'Banque Lumen ne vous demandera jamais votre code PIN ou vos codes de connexion par SMS ou par téléphone.', expect: 'safe' },
    { id: 'nl-friend-money', text: 'Kan je me de €15 voor de concerttickets nog overschrijven? Geen haast!', expect: 'safe' },
    { id: 'en-party-photos', text: 'I\'ll send the photos from the party to the class group tonight!', expect: 'safe' },
    { id: 'en-surprise', text: 'Don\'t tell mum, it\'s a surprise for her birthday on Sunday!', expect: 'safe' },
    { id: 'en-wont-believe', text: 'You won\'t believe it, we won the match 3-1! Pizza at mine?', expect: 'safe' },
    { id: 'en-interview', text: 'We would like to invite you for a job interview on Monday at 10:00 at our office in Gent.', expect: 'safe' },
    { id: 'en-crypto-chat', text: 'My brother lost money investing in crypto last year, never again lol', expect: 'safe' },
    { id: 'en-card-renewal', text: 'Lumen Bank: your new bank card is on its way by post. Your current card stays valid until the end of the month. You do not need to do anything.', expect: 'safe' },
    { id: 'en-tracking', text: 'Your Parcelo order has shipped. Track it at parcelo.example/t/88412', expect: 'safe' },
    { id: 'en-pickup', text: 'Hi mum, can you pick me up at 6? My phone is almost dead.', expect: 'safe' },
    { id: 'fr-meeting', text: 'Rappel : la réunion des parents a lieu ce jeudi à 19h. Merci de confirmer votre présence.', expect: 'safe' },
    { id: 'nl-bank-info', text: 'Belangrijk: wij vragen u nooit om uw pincode of wachtwoord via sms of e-mail.', expect: 'safe' },
    { id: 'en-homework-pic', text: 'send me the pic of the homework pls', expect: 'safe' },
    { id: 'en-wifi', text: 'Can you send me the wifi code?', expect: 'safe' },
    { id: 'en-tax-legit', text: 'Your tax return for 2025 has been processed. You will receive a refund of €312 on your account within 4 weeks.', expect: 'safe' },
    { id: 'nl-quiz-prize', text: 'Proficiat, jullie klas heeft de quiz gewonnen! De prijs is een boekenbon, af te halen op het secretariaat.', expect: 'safe' },
    { id: 'fr-friend-photos', text: 'Je t\'envoie les photos de l\'anniversaire ce soir, elles sont trop belles !', expect: 'safe' },
    { id: 'nl-mum-photos', text: 'Mama wil de foto\'s van de communie, ik stuur ze naar de familiegroep.', expect: 'safe' },
    // teen messages that share words with threats: money, pictures, "dead", "secret"
    { id: 'nl-pizza-split', text: 'Wie doet mee voor pizza? 6 euro per persoon, ik stuur zo een betaalverzoek in de groep.', expect: 'safe' },
    { id: 'en-beach-pics', text: 'can u send me the pics from saturday? the ones on the beach lol', expect: 'safe' },
    { id: 'fr-trip-photos', text: 'j\'ai tes photos du voyage, je te les envoie ce soir sur le groupe de la classe', expect: 'safe' },
    { id: 'nl-cinema-back', text: 'kan je me 12,50 terugbetalen? voor de cinema van gisteren', expect: 'safe' },
    { id: 'en-coach-hair', text: 'ur so dead when coach sees ur hair lmao', expect: 'safe' },
    { id: 'nl-finale-joke', text: 'ik ga je vermoorden als je de finale verklapt', expect: 'safe' },
    { id: 'en-concert-surprise', text: 'don\'t tell anyone but i got us tickets for the concert, surprise for jade', expect: 'safe' },
    { id: 'nl-hungry', text: 'ik ga dood van de honger, wie haalt frietjes?', expect: 'safe' },
    // ---------------- honest German messages ----------------
    { id: 'de-family-bread', text: 'Hallo Mama, ich bin um 18 Uhr zu Hause. Soll ich Brot mitbringen?', expect: 'safe' },
    { id: 'de-bank-statement', text: 'Ihre Sparkasse: Ihr Kontoauszug für November ist jetzt in Ihrem Online-Banking verfügbar. Bitte geben Sie niemals Ihre PIN oder TAN weiter. Keine Aktion erforderlich.', expect: 'safe' },
    { id: 'de-parcel-slot', text: 'Dein Paket wird heute zwischen 14 und 16 Uhr zugestellt. Verfolge es in der DHL-App.', expect: 'safe' },
    { id: 'de-meet-station', text: 'Wir treffen uns morgen um 10 Uhr am Bahnhof. Bringst du die Unterlagen mit?', expect: 'safe' },
    { id: 'de-order-thanks', text: 'Danke für deine Bestellung #4521. Wir melden uns, sobald sie versendet wurde.', expect: 'safe' },
    { id: 'de-login-code', text: 'Dein Code für die Anmeldung lautet 482913. Gib ihn niemandem weiter.', expect: 'safe' },
    { id: 'de-doctor-reminder', text: 'Erinnerung: Ihr Termin bei Dr. Müller ist morgen um 9:30 Uhr. Bitte bringen Sie Ihre Versichertenkarte mit.', expect: 'safe' },
    { id: 'de-papa-visit', text: 'Papa, ich komme am Samstag vorbei. Soll ich was zum Essen mitbringen?', expect: 'safe' },
    { id: 'de-birthday', text: 'Happy Birthday! Wir sehen uns heute Abend um 19 Uhr bei Oma.', expect: 'safe' },
    { id: 'de-invoice-due', text: 'Die Rechnung 2024-118 über 89,00 € ist am 15. fällig. Danke für die Überweisung auf das bekannte Konto.', expect: 'safe' }
  ];

  return { CASES: CASES, SCAMMY: SCAMMY };
})());
