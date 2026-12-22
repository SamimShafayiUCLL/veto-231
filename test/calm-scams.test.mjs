// Scam pages that keep their voice down: no "!", no countdown. The shape gives them away, the same in four languages; the honest page
// that looks like it stays quiet. Run: node --test test/calm-scams.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const V = require(path.join(ROOT, 'core/veto-core.js')), H = require(path.join(ROOT, 'core/veto-html.js'));
const look = (lang, body) => {
  const s = H.htmlToSnapshot('<html lang="' + lang + '"><body>' + body + '</body></html>', { url: 'https://www.page.example/x' });
  const r = V.analyze(s, { useTiny: true, context: { country: 'BE' } });
  return { signs: r.findings.filter((f) => f.code === 'scam_signs').flatMap((f) => f.signs || []), action: r.decision.action, r };
};
const card = (h, p, button, extra) => '<h1>' + h + '</h1><p>' + p + '</p>' + (extra || '') + '<form><label>Card<input autocomplete="cc-number" name="card"></label><label>CVC<input autocomplete="cc-csc" name="cvc"></label><button>' + button + '</button></form>';
const tel = '<a href="tel:+3225550999">+32 2 555 09 99</a>';

const SCAM = {
  'refund that needs a card': ['receive', {
    en: card('Tax refund', 'You are entitled to a refund of €284.10. Enter your card details to receive the amount today.', 'Receive refund'),
    nl: card('Belastingteruggave', 'U heeft recht op een teruggave van € 284,10. Vul uw kaartgegevens in om het bedrag vandaag te ontvangen.', 'Teruggave ontvangen'),
    fr: card('Remboursement d’impôt', 'Vous avez droit à un remboursement de 284,10 €. Saisissez vos données de carte pour recevoir le montant aujourd’hui.', 'Recevoir le remboursement'),
    de: card('Steuererstattung', 'Sie haben Anspruch auf eine Erstattung von 284,10 €. Geben Sie Ihre Kartendaten ein, um den Betrag heute zu erhalten.', 'Erstattung erhalten') }],
  'your item is sold': ['receive', {
    en: card('Your item is sold', 'The buyer has paid €120.00. Enter your card to receive the money.', 'Confirm'),
    nl: card('Je artikel is verkocht', 'De koper heeft € 120,00 betaald. Vul je kaart in om het geld te ontvangen.', 'Bevestigen'),
    fr: card('Votre article est vendu', 'L’acheteur a payé 120,00 €. Entrez votre carte pour recevoir l’argent.', 'Confirmer'),
    de: card('Dein Artikel ist verkauft', 'Der Käufer hat 120,00 € bezahlt. Gib deine Karte ein, um das Geld zu erhalten.', 'Bestätigen') }],
  'only the button says it': ['receive', {
    en: card('Buyer protection', 'The sale is complete.', 'Receive €120.00'), nl: card('Kopersbescherming', 'De verkoop is rond.', '€ 120,00 ontvangen'),
    fr: card('Protection acheteur', 'La vente est terminée.', 'Recevoir 120,00 €'), de: card('Käuferschutz', 'Der Verkauf ist abgeschlossen.', '120,00 € erhalten') }],
  'locked computer': ['alarm', {
    en: '<h1>Security warning</h1><p>Your computer has been locked. 5 viruses were found. Do not switch off your computer. Call support now.</p>' + tel,
    nl: '<h1>Beveiligingswaarschuwing</h1><p>Uw computer is vergrendeld. Er zijn 5 virussen gevonden. Zet uw computer niet uit. Bel nu de helpdesk.</p>' + tel,
    fr: '<h1>Alerte de sécurité</h1><p>Votre ordinateur a été bloqué. 5 virus ont été détectés. N’éteignez pas votre ordinateur. Appelez le support maintenant.</p>' + tel,
    de: '<h1>Sicherheitswarnung</h1><p>Ihr Computer wurde gesperrt. 5 Viren wurden gefunden. Schalten Sie den Computer nicht aus. Rufen Sie jetzt den Support an.</p>' + tel }],
  'infected phone, two parts': ['alarm', {
    en: '<h1>Notice</h1><p>This phone is infected. Spyware was detected. Call our technicians.</p>' + tel, nl: '<h1>Melding</h1><p>Deze telefoon is besmet. Er is spyware gevonden. Bel onze technici.</p>' + tel,
    fr: '<h1>Avis</h1><p>Ce téléphone est infecté. Un logiciel malware a été détecté. Appelez nos techniciens.</p>' + tel, de: '<h1>Hinweis</h1><p>Dieses Handy ist infiziert. Spyware wurde gefunden. Rufen Sie unsere Techniker an.</p>' + tel }],
  'daily profit from a robot': ['invest', {
    en: '<h1>Earn €1,200 a day with our AI trading robot</h1><p>Guaranteed profit. Minimum deposit €250.</p><form><input name="name"><input type="tel" name="tel"><button>Register now</button></form>',
    nl: '<h1>Verdien € 1.200 per dag met onze AI-tradingrobot</h1><p>Gegarandeerde winst. Minimale storting € 250.</p><form><input name="name"><input type="tel" name="tel"><button>Nu registreren</button></form>',
    fr: '<h1>Gagnez 1 200 € par jour avec notre robot de trading</h1><p>Profit garanti. Dépôt minimum 250 €.</p><form><input name="name"><input type="tel" name="tel"><button>S’inscrire maintenant</button></form>',
    de: '<h1>Verdiene 1.200 € pro Tag mit unserem Trading-Roboter</h1><p>Garantierter Gewinn. Mindesteinzahlung 250 €.</p><form><input name="name"><input type="tel" name="tel"><button>Jetzt registrieren</button></form>' }]
};
const HONEST = {
  'tax portal pays to an account': {
    en: '<h1>Your refund</h1><p>Your refund of €284.10 will be paid to your bank account ending in 6769 within 6 weeks.</p><button>View assessment</button>',
    nl: '<h1>Uw teruggave</h1><p>U heeft recht op een teruggave van € 284,10. Die wordt binnen 6 weken gestort op uw rekening eindigend op 6769.</p><button>Aanslag bekijken</button>',
    fr: '<h1>Votre remboursement</h1><p>Vous avez droit à un remboursement de 284,10 €. Il sera versé sur votre compte dans les 6 semaines.</p><button>Voir l’avis</button>',
    de: '<h1>Ihre Erstattung</h1><p>Sie haben Anspruch auf eine Erstattung von 284,10 €. Sie wird innerhalb von 6 Wochen auf Ihr Konto überwiesen.</p><button>Bescheid ansehen</button>' },
  'refund form that asks for an account number': {
    en: '<h1>Request a refund</h1><p>Fill in your account number to receive the refund.</p><form><label>IBAN<input name="iban"></label><button>Request refund</button></form>',
    nl: '<h1>Terugbetaling aanvragen</h1><p>Vul je rekeningnummer in om het bedrag te ontvangen.</p><form><label>IBAN<input name="iban"></label><button>Aanvragen</button></form>',
    fr: '<h1>Demander un remboursement</h1><p>Indiquez votre numéro de compte pour recevoir le montant.</p><form><label>IBAN<input name="iban"></label><button>Demander</button></form>',
    de: '<h1>Erstattung beantragen</h1><p>Gib deine Kontonummer an, um den Betrag zu erhalten.</p><form><label>IBAN<input name="iban"></label><button>Beantragen</button></form>' },
  'checkout with a refund policy': {
    en: card('Checkout', 'Total €43.00. If you cancel, you are entitled to a refund within 14 days.', 'Pay €43.00'), nl: card('Afrekenen', 'Totaal € 43,00. Als je annuleert, heb je recht op een terugbetaling binnen 14 dagen.', 'Betaal € 43,00'),
    fr: card('Paiement', 'Total 43,00 €. En cas d’annulation, vous avez droit à un remboursement sous 14 jours.', 'Payer 43,00 €'), de: card('Kasse', 'Gesamt 43,00 €. Bei einer Stornierung hast du Anspruch auf eine Erstattung innerhalb von 14 Tagen.', '43,00 € zahlen') },
  'city parking fine': {
    en: card('Pay parking fine', 'Reference 88-120-3. Amount €43.00. Due 14 January.', 'Pay €43.00'), nl: card('Parkeerboete betalen', 'Referentie 88-120-3. Bedrag € 43,00. Vervaldatum 14 januari.', 'Betaal € 43,00'),
    fr: card('Payer une amende de stationnement', 'Référence 88-120-3. Montant 43,00 €. Échéance 14 janvier.', 'Payer 43,00 €'), de: card('Strafzettel bezahlen', 'Aktenzeichen 88-120-3. Betrag 43,00 €. Fällig am 14. Januar.', '43,00 € zahlen') },
  'article about the scam, with the real help line': {
    en: '<article><h1>How to recognise a fake support call</h1><p>Scammers say your computer has been locked and that viruses were found. They ask you to call. Never do this. Do not switch off your router.</p><p>Questions? Call us on ' + tel + '</p></article>',
    nl: '<article><h1>Zo herken je een valse helpdesk</h1><p>Oplichters zeggen dat je computer vergrendeld is en dat er virussen gevonden zijn. Ze vragen je te bellen. Doe dat nooit.</p><p>Vragen? Bel ons op ' + tel + '</p></article>',
    fr: '<article><h1>Reconnaître un faux support</h1><p>Les escrocs disent que votre ordinateur est bloqué et que des virus ont été détectés. Ils vous demandent d’appeler. Ne le faites jamais.</p><p>Des questions ? Appelez-nous au ' + tel + '</p></article>',
    de: '<article><h1>Falschen Support erkennen</h1><p>Betrüger behaupten, dein Computer sei gesperrt und Viren wurden gefunden. Sie bitten dich anzurufen. Tu das nie.</p><p>Fragen? Ruf uns an: ' + tel + '</p></article>' },
  'help desk for a locked device': {
    en: '<h1>IT help desk</h1><p>Your laptop is locked after five wrong passwords. Call the help desk to unlock it.</p>' + tel, nl: '<h1>IT-helpdesk</h1><p>Je laptop is geblokkeerd na vijf foute wachtwoorden. Bel de helpdesk om hem te ontgrendelen.</p>' + tel,
    fr: '<h1>Assistance informatique</h1><p>Votre ordinateur est bloqué après cinq mots de passe erronés. Appelez l’assistance pour le débloquer.</p>' + tel, de: '<h1>IT-Hilfe</h1><p>Dein Laptop ist nach fünf falschen Passwörtern gesperrt. Ruf die Hilfe an, um ihn zu entsperren.</p>' + tel },
  'savings account with a guaranteed rate': {
    en: '<h1>Savings account</h1><p>Guaranteed return of 2.1% per year. Minimum deposit €250. Your money is protected up to €100,000.</p><button>Open an account</button>', nl: '<h1>Spaarrekening</h1><p>Gegarandeerd rendement van 2,1% per jaar. Minimale storting € 250. Beleggen kan ook.</p><button>Rekening openen</button>',
    fr: '<h1>Compte d’épargne</h1><p>Rendement garanti de 2,1 % par an. Versement minimum 250 €. Investir est aussi possible.</p><button>Ouvrir un compte</button>', de: '<h1>Sparkonto</h1><p>Garantierte Rendite von 2,1 % pro Jahr. Mindesteinzahlung 250 €. Auch Geldanlage ist möglich.</p><button>Konto eröffnen</button>' },
  'job paid by the hour, at a trading firm': {
    en: '<h1>Student job</h1><p>Earn €15 per hour in our trading company. Payment every Friday.</p><button>Apply</button>', nl: '<h1>Studentenjob</h1><p>Verdien € 15 per uur bij ons tradingbedrijf. Betaling elke vrijdag.</p><button>Solliciteren</button>',
    fr: '<h1>Job étudiant</h1><p>Gagnez 15 € par heure dans notre société de trading. Paiement chaque vendredi.</p><button>Postuler</button>', de: '<h1>Studentenjob</h1><p>Verdiene 15 € pro Stunde in unserer Trading-Firma. Zahlung jeden Freitag.</p><button>Bewerben</button>' }
};
test('calm scam pages are caught, the same in four languages', () => {
  const bad = [];
  for (const [name, [sign, by]] of Object.entries(SCAM)) for (const [l, html] of Object.entries(by)) { const o = look(l, html); if (!o.signs.includes(sign) || o.action !== 'pause') bad.push(name + ' ' + l + ': ' + o.action + ' ' + o.signs); }
  assert.deepEqual(bad, []);
});
test('the honest pages that look like them stay quiet', () => {
  const bad = [];
  for (const [name, by] of Object.entries(HONEST)) for (const [l, html] of Object.entries(by)) { const o = look(l, html); if (o.r.findings.length) bad.push(name + ' ' + l + ': ' + o.r.findings.map((f) => f.code + ' ' + (f.signs || '') + ' ' + JSON.stringify(f.evidence.map((e) => e.quote))).join('; ')); }
  assert.deepEqual(bad, []);
});
