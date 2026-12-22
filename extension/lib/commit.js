/* Veto extension: commit-moment detection. Pure (no DOM): works on a Snapshot plus the URL.
   A commit moment is the point where money or a contract changes hands: paying, signing up, cancelling.
   Real sites do not carry data-veto-group attributes, so this tags the controls it recognises
   (group 'pay' or 'cancel') before the snapshot goes to Veto.analyze. The core can then apply its
   "stacked pressure at a payment moment" rule on any website, not only on the showcase scenes. */
(function (root) {
  'use strict';
  if (root.Veto && root.Veto.skip) return;   // a frame too small to show anything (lib/frame.js)
  var V = root.Veto = root.Veto || {};
  var X = V.ext = V.ext || {};

  // Path or query words. Matched against the URL path + search, lower-cased, accents kept.
  var URL_RE = {
    pay: /(^|[\/_\-.?=&])(checkout|check-out|cart|basket|bag|payment|pay|billing|order|kassa|afrekenen|winkelmand|winkelwagen|bestellen|betalen|betaling|bestelling|panier|caisse|paiement|commande|kasse|warenkorb|bezahlen|zahlung)([\/_\-.?=&]|$)/,
    cancel: /(^|[\/_\-.?=&])(cancel|cancellation|unsubscribe|opzeggen|opzegging|stopzetten|resilier|résilier|resiliation|résiliation|desabonnement|désabonnement|desinscription|désinscription|kuendigen|kündigen|kuendigung|kündigung|close-account|delete-account)([\/_\-.?=&]|$)/,
    signup: /(^|[\/_\-.?=&])(subscribe|signup|sign-up|register|join|trial|free-trial|abonneren|inschrijven|registreren|proefperiode|abonnement|sabonner|s-abonner|inscription|essai|anmelden|registrieren)([\/_\-.?=&]|$)/
  };

  // Button labels, matched from the start of the normalized accessible name. Built from what the words do (a paying verb, what is paid,
  // two verbs joined by "and"), not from a list of whole labels: "Order and pay", "Agree & subscribe" and "Pay €12 now" are one kind.
  function any() { return '(?:' + Array.prototype.slice.call(arguments).join('|') + ')'; }
  var AND = ' (?:and|&|\\+|en|et|und|to) ';
  var MY = '(?:(?:the|my|your|this|a|an|de|het|je|jouw|uw|mijn|een|la|le|les|ma|mon|ta|ton|votre|un|une|die|den|das|meine?n?|deine?n?|ihre?n?|eine?n?) |l\')?';
  var NOW = '(?:(?:nu|nu direct|direct|meteen|veilig|online|jetzt|nun|sofort|sicher|hier|verbindlich|kostenpflichtig|zahlungspflichtig|securely|safely|yes,?|ja,?|oui,?) )*';
  var THING = any('orders?', 'purchase', 'payment', 'booking', 'reservation', 'checkout', 'transaction', 'bestelling', 'betaling', 'aankoop', 'boeking', 'reservering', 'reservatie',
    'commande', 'paiement', 'achat', 'réservation', 'bestellung', 'zahlung', 'bezahlung', 'kauf', 'buchung', 'reservierung');
  var PAY = any('pay', 'buy', 'purchase', 'betaal', 'betalen', 'koop', 'kopen', 'bestel', 'bestellen', 'afrekenen', 'payer', 'payez', 'acheter', 'achetez', 'commander', 'commandez', 'bezahlen', 'zahlen(?! und fakten| & fakten)', 'kaufen');
  var LATER = '(?! ?(?:history|status|overview|number|details|tracking|guide|attention|types?|methods?|options?|info|information|terms|conditions))';
  var BTN_RE = {
    pay: new RegExp('^' + NOW + any(
      PAY + LATER,
      '(?:order|book|reserve|donate|top up|check ?out|boek|boeken|reserveer|reserveren|doneer|doneren|opwaarderen|réserver|réservez|donner|buchen|reservieren|spenden)(?= ?(?:$|[€£$\\d(]|now\\b|nu\\b|maintenant\\b|jetzt\\b|with\\b|and pay|& pay|en betaal|en betalen|et payer|et régler|und bezahlen|und zahlen))',
      // two steps in one press: the second word is the one that counts
      '(?:order|book|reserve|review|agree|accept|continue|confirm|submit|save|sign|register|send|boek|boeken|reserveer|reserveren|akkoord|bevestig|bevestigen|doorgaan|opslaan|réserver|valider|validez|confirmer|confirmez|accepter|continuer|buchen|bestätigen|zustimmen|weiter|absenden)' + AND + '(?:' + PAY + '|order|purchase|book|checkout|régler)',
      // what is being done to the order or the payment
      '(?:place|complete|confirm|finish|finali[sz]e|submit|send|make|plaats|bevestig|voltooi|rond|verstuur|passer|valider|validez|confirmer|confirmez|finaliser|finalisez|effectuer|terminer|envoyer) ' + MY + THING + '\\b' + LATER,
      THING + ' (?:plaatsen|bevestigen|afronden|voltooien|verzenden|versturen|betalen|abschicken|absenden|aufgeben|abschließen|abschliessen|bestätigen|ausführen|bezahlen)',
      '(?:régler|réglez)(?= ?(?:$|[€\\d]|maintenant|' + MY + '(?:commande|facture|achat|solde|montant|impayés?)))',
      '(?:order|bestelling|commande|bestellung) (?:with|met|avec) (?:an )?(?:obligation|betalingsverplichting|obligation de paiement|zahlungspflicht)',
      '(?:je|j\')\\s?(?:paie|paye|commande|achète|réserve)\\b',
      '(?:secure|express|veilig) checkout', 'faire un don\\b',
      // on the way to the till
      '(?:proceed|continue|go|on|next|ga|ga verder|verder|doorgaan|door|passer|procéder|continuer|aller|accéder|weiter)? ?(?:to|naar|naar de|au|à la|vers le|vers la|zur|zum) ' + MY + '(?:' + THING + '|pay|till|betalen|afrekenen|bestellen|kassa|caisse|kasse|bezahlen)\\b'
    ) + '(?![\\p{L}\\p{N}])', 'u'),
    cancel: new RegExp('^' + NOW + any(
      '(?:cancel|end|stop|terminate|annuleer|beëindig|stop|zeg|annuler|annulez|arrêter|résilier|résiliez|mettre fin à|supprimer|close|delete|verwijder|sluit)(?: and close)? ' + MY + '(?:free |current |gratis |lopende |essai |votre )?' +
        any('subscription', 'membership', 'plan', 'account', 'contract', 'order', 'trial', 'renewal', 'auto-?renewal', 'abonnement', 'lidmaatschap', 'proefperiode', 'proefabonnement', 'contrat', 'compte', 'adhésion', 'essai', 'commande', 'bestelling'),
      '(?:cancel|leave|end) (?:it )?anyway', '(?:confirm|continue|proceed|finish|complete)(?: to| with| my| the)*(?: to)? (?:cancel|cancell?ation|cancell?ing|unsubscrib\\w+)',
      'unsubscribe', '(?:turn|switch) off (?:the |my )?auto(?:matic)?[- ]?(?:renew(?:al)?)',
      '(?:toch |doorgaan met |verder met )?(?:opzeggen|uitschrijven)', '(?:abonnement|lidmaatschap|contract|proefperiode|account|automatische verlenging|verlenging) (?:nu )?(?:opzeggen|stopzetten|stoppen|beëindigen|annuleren|verwijderen|sluiten|uitzetten)',
      'bevestig (?:' + MY + ')?(?:opzegging|annulering)',
      '(?:quand même )?résilier', '(?:se|me) (?:désabonner|désinscrire)', '(?:confirmer|continuer|poursuivre) (?:la |ma )?(?:résiliation|désinscription)', 'désactiver (?:le )?renouvellement(?: automatique)?',
      '(?:trotzdem )?kündigen', MY + '(?:abo|abonnement|vertrag|verträge|mitgliedschaft|probeabo|konto|automatische verlängerung) (?:hier |jetzt )?(?:kündigen|beenden|stornieren|löschen|schließen|deaktivieren|ausschalten)', 'kündigung (?:bestätigen|absenden|einreichen|abschicken)'
    ) + '(?![\\p{L}\\p{N}])', 'u'),
    signup: new RegExp('^' + NOW + any(
      'subscribe', 'sign up', 'join (?:now|today|free|for)', 'join$', 'get started', 'become a member',
      '(?:start|begin|try|get|claim|activate|redeem|enjoy)\\b[^.!?]{0,24}?\\b(?:free trial|trial|subscription|membership|free (?:month|week|days?)|(?:\\d{1,3}|one|two|three|a|first) (?:days?|weeks?|months?)(?: for)? free|free for (?:\\d{1,3}|one|two|three|a) (?:days?|weeks?|months?))',
      'try (?:it |premium |plus |pro )?(?:for )?free', 'start (?:with )?(?:monthly|yearly|annual(?:ly)?)', '(?:continue|agree|accept|register|confirm)' + AND + '(?:subscribe|join)',
      '(?:s\'|m\'|je m\')abonner?', 'devenir membre', '(?:souscrire|souscrivez)', '(?:commencer|démarrer|débuter|activer|profiter de) ' + MY + '(?:période d\')?(?:essai|abonnement|mois gratuit)', 'essai gratuit',
      'essay(?:er|ez)(?: \\S+){0,3} (?:gratuit(?:ement)?|gratis)', 'gratuit pendant \\d+ (?:jours|semaines|mois)', '\\d+ (?:jours|semaines|mois) (?:gratuits?|offerts?|d\'essai)',
      'abonneer', 'abonneren', '(?:abonnement|proefperiode|proefabonnement) (?:nemen|afsluiten|starten|activeren)', '(?:neem|start|activeer|sluit|begin)(?: met)? ' + MY + '(?:gratis )?(?:proef\\w*|abonnement|maand)',
      '(?:probeer|test)(?: \\S+){0,4} (?:gratis|voor niets)', '(?:probeer )?gratis (?:proberen|uitproberen|testen)', 'probeer gratis', '(?:\\d+|een|één|twee|drie) (?:dagen?|weken?|week|maanden?) gratis', '(?:word|worden) lid', 'lid worden',
      'abonnieren', MY + '(?:abo|probeabo|abonnement|mitgliedschaft|probemonat) (?:abschließen|abschliessen|starten|bestellen|aktivieren)', 'mitglied werden',
      '(?:(?:\\d+|einen?|zwei|drei) (?:tage?|wochen?|monate?n?) )?(?:kostenlos|gratis|kostenfrei|unverbindlich) (?:testen|probieren|ausprobieren|starten)'
    ) + '(?![\\p{L}\\p{N}])', 'u')
  };
  // Not the moment itself: an appointment, a question about paying, a page of figures ("Zahlen und Fakten").
  var NOT_RE = /\b(?:demo|démo|appointment|afspraak|rendez-vous|termin|newsletter|nieuwsbrief|a call|gesprek|gespräch)\b|\?$/u;
  // One word that is also the name of a shop section ("Boeken" is books, "Order" a page of orders): as a link it proves nothing.
  var LINK_NOUNS = /^(?:boeken|boek|order|book|buchen|join|kopen|kaufen|acheter|buy|donate|doneren|spenden|donner)$/u;

  // "Add to cart": not a payment yet. It counts only when the offer has a catch (see content.js render).
  var CART_RE = /^(add to (cart|basket|bag)|add to my (cart|basket)|in (de |je |mijn )?(winkelwagen|winkelmand|mandje)|aan (de |je |mijn )?(winkelwagen|winkelmand|mandje) toevoegen|toevoegen aan (de |je |mijn )?(winkelwagen|winkelmand|mandje)|ajouter au panier|mettre (dans le|au) panier|in den warenkorb|zum warenkorb hinzuf)/;

  // Input labels that only appear where card or bank details are typed.
  var CARD_RE = /(card ?number|credit card|debit card|cvc|cvv|security code|expiry|expiration date|name on card|kaartnummer|kredietkaart|bankkaart|vervaldatum|beveiligingscode|numéro de carte|carte bancaire|date d'expiration|cryptogramme|kartennummer|prüfnummer|\biban\b)/;

  var CONTROL_ROLES = { button: 1, link: 1, input: 1 };

  function norm(s) {
    return String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim()
      .replace(/^[^\p{L}\p{N}]+/u, '');
  }

  function matchButton(text, kind) {
    var re = BTN_RE[kind], label = norm(text);
    return !!(re && label.length <= 90 && re.test(label) && !NOT_RE.test(label));
  }

  // What the address says about the SCREEN: the path, a single-page route in the hash ("#/checkout/pay", "#!/cart"), and the value of the
  // few query keys that name a screen (?page=checkout, ?route=checkout/cart, ?step=payment). Any other query text is not evidence: a
  // tracking or referrer parameter ("utm_campaign=cart-abandon", "ref=checkout") says where the visitor came from, not what this page is.
  var ROUTE_KEYS = /^(?:page|route|view|step|action|do|task|controller|module|section|screen|stage|tab|p)$/;
  function safeDecode(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
  function urlPart(url) {
    try {
      var u = new URL(url);
      var s = u.pathname;
      var h = u.hash.replace(/^#!?/, '');
      if (h.charAt(0) === '/') s += '/' + h.split('?')[0];
      u.searchParams.forEach(function (v, k) { if (ROUTE_KEYS.test(String(k).toLowerCase())) s += '/' + v; });
      return safeDecode(s).toLowerCase();
    } catch (e) {
      return String(url || '').split(/[?#]/)[0].toLowerCase();
    }
  }

  /* detect(snapshot, { url, paymentField }) ->
       { kind: 'pay'|'cancel'|'signup'|null, score, elementIds: [], why: [] }
     Scores: URL word 2, matching button 2 (+1 if it is the most prominent control), card field 3, price shown 1.
     A kind needs a score of 3 or more, so a lone "Buy" link in a menu is not a commit moment. */
  function detect(snap, opts) {
    opts = opts || {};
    var out = { kind: null, score: 0, elementIds: [], why: [], cart: false };
    if (!snap) return out;
    var path = urlPart(opts.url || snap.url || '');
    var els = Array.isArray(snap.elements) ? snap.elements : [];
    var kinds = ['cancel', 'pay', 'signup'];
    var score = { pay: 0, cancel: 0, signup: 0 };
    var ids = { pay: [], cancel: [], signup: [] };
    var why = { pay: [], cancel: [], signup: [] };

    kinds.forEach(function (k) {
      if (URL_RE[k].test(path)) { score[k] += 2; why[k].push('url'); }
    });

    var hasCard = !!opts.paymentField;
    var hasPrice = false;
    var topProm = { pay: 0, cancel: 0, signup: 0 };   // the most prominent matching control per kind: the strongest match counts, not the first
    for (var i = 0; i < els.length; i++) {
      var el = els[i] || {};
      if (el.role === 'price' || el.price) hasPrice = true;
      if (el.role === 'input' && CARD_RE.test(norm(el.text))) hasCard = true;
      if (!CONTROL_ROLES[el.role]) continue;
      if ((el.layer || 1) > 1) continue; // only what the user can see right now
      if (CART_RE.test(norm(el.text))) out.cart = true;
      for (var j = 0; j < kinds.length; j++) {
        var k = kinds[j];
        // A quiet link to a sign-up page (footer newsletter, menu entry) leads somewhere; it is not the sign-up moment itself.
        if (k === 'signup' && el.role === 'link' && (el.prominence || 0) < 0.25) continue;
        if (el.role === 'link' && LINK_NOUNS.test(norm(el.text))) continue;
        if (matchButton(el.text, k)) {
          if (ids[k].length === 0) {
            score[k] += 2;
            why[k].push('button');
          }
          if ((el.prominence || 0) > topProm[k]) topProm[k] = el.prominence || 0;
          if (el.id != null) ids[k].push(el.id);
          break;
        }
      }
    }
    kinds.forEach(function (k) { if (ids[k].length && topProm[k] >= 0.66) { score[k] += 1; why[k].push('prominent'); } });
    if (hasCard) { score.pay += 3; why.pay.push('card-field'); }
    if (hasPrice) { score.pay += 1; score.signup += 1; why.pay.push('price'); why.signup.push('price'); }

    // Highest score wins; ties go to cancel, then pay, then signup (the order in `kinds`).
    var best = null;
    kinds.forEach(function (k) { if (score[k] >= 3 && (!best || score[k] > score[best])) best = k; });
    if (best) {
      out.kind = best; out.score = score[best]; out.elementIds = ids[best].slice(0, 8); out.why = why[best];
    }
    return out;
  }

  // Give the recognised controls a group so the core knows this is a commit moment. Never overwrites.
  function tag(snap, res) {
    if (!snap || !res || !res.kind || !Array.isArray(snap.elements)) return 0;
    var group = res.kind === 'cancel' ? 'cancel' : 'pay';
    var n = 0;
    snap.elements.forEach(function (el) {
      if (el && !el.group && res.elementIds.indexOf(el.id) >= 0) { el.group = group; n++; }
    });
    return n;
  }

  X.commit = { detect: detect, tag: tag, matchButton: matchButton, norm: norm, URL_RE: URL_RE, BTN_RE: BTN_RE, CART_RE: CART_RE };
})(typeof globalThis !== 'undefined' ? globalThis : this);
