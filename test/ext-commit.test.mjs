// Which button is the moment to pay, sign up or cancel (extension/lib/commit.js). Labels come in many shapes and four languages; a
// near miss (a page about paying, a list of orders, an appointment) must stay quiet. Run: node --test test/ext-commit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
createRequire(import.meta.url)('../extension/lib/commit.js');
const { matchButton, detect } = globalThis.Veto.ext.commit;

const YES = {
  pay: ['Pay', 'Pay now', 'Pay €12.50', 'Pay with card', 'Order and pay', 'Order & pay', 'Review and pay', 'Agree and order', 'Continue to payment', 'Go to checkout', 'Proceed to checkout', 'Place order',
    'Place your order', 'Complete purchase', 'Finish booking', 'Submit order', 'Confirm and pay €1.99', 'Buy now €24.99', '🔒 Pay securely', 'Yes, order now', 'Donate €10', 'Secure checkout', 'Order with obligation to pay', 'Make a payment',
    'Bestellen en betalen', 'Bestel nu', 'Betaal met kaart', 'Naar betaling', 'Ga verder naar betalen', 'Bestelling plaatsen', 'Plaats je bestelling', 'Bevestig en betaal', 'Bestelling met betalingsverplichting', 'Boeken en betalen', 'Akkoord en bestellen', 'Ja, nu kopen', 'Aankoop afronden', 'Direct kopen',
    'Commander et payer', 'Payer 12,50 €', 'Passer au paiement', 'Valider et payer', 'Valider ma commande', 'Finaliser la commande', 'Commande avec obligation de paiement', 'Je commande', 'J’achète', 'Régler ma commande', 'Continuer vers le paiement', 'Réserver et payer', 'Faire un don',
    'Zahlungspflichtig bestellen', 'Jetzt kostenpflichtig bestellen', 'Bestellen und bezahlen', 'Bestellung abschicken', 'Kauf abschließen', 'Zur Kasse', 'Weiter zur Zahlung', 'Jetzt buchen', 'Mit Karte bezahlen'.replace('Mit Karte ', 'Jetzt '), 'Zustimmen und kaufen', 'Zahlung bestätigen'],
  signup: ['Subscribe', 'Subscribe for €9.99/month*', 'Try 7 days free*', 'Start your 30-day free trial', 'Start free trial', 'Get 1 month free', 'Try it free', 'Claim your free month', 'Agree and subscribe', 'Join for free', 'Start with Monthly',
    'Probeer 7 dagen gratis', '14 dagen gratis proberen', 'Abonnement afsluiten', 'Start je proefperiode', 'Neem een abonnement', 'Nu lid worden', 'Gratis uitproberen',
    'Essayer 7 jours gratuitement', '7 jours gratuits', 'Je m’abonne', 'M’abonner', 'Commencer mon essai', 'Démarrer l’essai gratuit', 'Devenir membre',
    '7 Tage kostenlos testen', 'Jetzt gratis testen', 'Abo abschließen', 'Probeabo starten', 'Jetzt Mitglied werden', 'Einen Monat gratis testen'],
  cancel: ['Cancel subscription', 'Yes, cancel my subscription', 'Cancel anyway', 'Confirm cancellation', 'Continue to cancel', 'End membership', 'Turn off auto-renewal', 'Delete my account', 'Unsubscribe',
    'Opzeggen', 'Ja, nu opzeggen', 'Abonnement stopzetten', 'Toch opzeggen', 'Doorgaan met opzeggen', 'Automatische verlenging uitzetten', 'Bevestig opzegging',
    'Résilier mon contrat', 'Résilier', 'Annuler mon abonnement', 'Confirmer la résiliation', 'Me désabonner', 'Désactiver le renouvellement automatique',
    'Kündigen', 'Vertrag hier kündigen', 'Verträge hier kündigen', 'Mitgliedschaft beenden', 'Trotzdem kündigen', 'Kündigung absenden', 'Abonnement jetzt kündigen']
};
const NO = ['Order history', 'Order status', 'Orders', 'Payment methods', 'Pay attention to this', 'Purchase type', 'Buying guide', 'Book a demo', 'Book an appointment', 'How do I pay?', 'Checkout our blog', 'Check out our collection', 'Cancel', 'Back', 'Save',
  'Confirm my email', 'Continue', 'Continue without a plan', 'Get a free quote', 'Get free shipping', 'Start a chat', 'Try again', 'Join the conversation', 'Subscriptions explained',
  'Betaalmethoden', 'Bestellingen', 'Boek een afspraak', 'Boekenbon', 'Annuleren', 'Bevestig je e-mail', 'Hoe kan ik betalen?', 'Gratis verzending', 'Meer over gratis proberen',
  'Mes commandes', 'Régler les cookies', 'Régler mes préférences', 'Paiements acceptés', 'Annuler', 'Réserver une démo', 'Livraison gratuite', 'Essayer de nouveau',
  'Zahlen und Fakten', 'Zahlungsarten', 'Bestellungen', 'Termin buchen', 'Abbrechen', 'Kostenloser Versand', 'Bestätigen', 'Weiter'];

for (const kind of Object.keys(YES)) {
  test('every way of saying it: ' + kind, () => {
    const missed = YES[kind].filter((l) => !matchButton(l, kind));
    assert.deepEqual(missed, []);
  });
}
test('near misses stay quiet', () => {
  const wrong = NO.flatMap((l) => ['pay', 'signup', 'cancel'].filter((k) => matchButton(l, k)).map((k) => k + ': ' + l));
  assert.deepEqual(wrong, []);
});
test('a label that says two things counts for one moment only', () => {
  for (const [kind, list] of Object.entries(YES)) for (const l of list) {
    if (kind !== 'cancel') assert.equal(matchButton(l, 'cancel'), false, l);
  }
});
test('a shop section called "Boeken" is not a step to pay; the same word on the big button is', () => {
  const price = { id: 'p', role: 'price', text: '€12.00', layer: 1 };
  const page = (role, text) => ({ url: 'https://shop.example/', elements: [price, { id: 'b', role, text, layer: 1, prominence: role === 'button' ? 0.9 : 0.2 }] });
  assert.equal(detect(page('link', 'Boeken')).kind, null);
  assert.equal(detect(page('button', 'Boeken')).kind, 'pay');
  assert.equal(detect(page('link', 'Jetzt buchen')).kind, 'pay');
});
test('no label takes long, however odd', () => {
  const t = performance.now();
  for (const s of ['pay '.repeat(5000), 'confirm my '.repeat(3000), 'nu '.repeat(9000) + 'x', 'start ' + 'a '.repeat(9000), 'yes, '.repeat(17) + '!']) for (const k of ['pay', 'signup', 'cancel']) matchButton(s, k);
  assert.ok(performance.now() - t < 200, 'took ' + Math.round(performance.now() - t) + ' ms');
});
