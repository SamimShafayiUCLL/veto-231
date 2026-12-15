/* Veto extension: commit-moment detection. Pure (no DOM): works on a Snapshot plus the URL.
   A commit moment is the point where money or a contract changes hands: paying, signing up, cancelling.
   Real sites do not carry data-veto-group attributes, so this tags the controls it recognises
   (group 'pay' or 'cancel') before the snapshot goes to Veto.analyze. The core can then apply its
   "stacked pressure at a payment moment" rule on any website, not only on the showcase scenes. */
(function (root) {
  'use strict';
  var V = root.Veto = root.Veto || {};
  var X = V.ext = V.ext || {};

  // Path or query words. Matched against the URL path + search, lower-cased, accents kept.
  var URL_RE = {
    pay: /(^|[\/_\-.?=&])(checkout|check-out|cart|basket|bag|payment|pay|billing|order|kassa|afrekenen|winkelmand|winkelwagen|bestellen|betalen|betaling|bestelling|panier|caisse|paiement|commande|kasse|warenkorb|bezahlen|zahlung)([\/_\-.?=&]|$)/,
    cancel: /(^|[\/_\-.?=&])(cancel|cancellation|unsubscribe|opzeggen|opzegging|stopzetten|resilier|résilier|resiliation|résiliation|desabonnement|désabonnement|desinscription|désinscription|kuendigen|kündigen|kuendigung|kündigung|close-account|delete-account)([\/_\-.?=&]|$)/,
    signup: /(^|[\/_\-.?=&])(subscribe|signup|sign-up|register|join|trial|free-trial|abonneren|inschrijven|registreren|proefperiode|abonnement|sabonner|s-abonner|inscription|essai|anmelden|registrieren)([\/_\-.?=&]|$)/
  };

  // Button labels, matched from the start of the normalized accessible name.
  var BTN_RE = {
    pay: /^(pay|pay now|pay securely|buy|buy now|place (my )?order|complete (my )?(order|purchase|payment)|confirm (and pay|order|purchase|payment|booking)|proceed to payment|checkout|check out|book now|nu betalen|betalen|betaal|veilig betalen|bestelling plaatsen|plaats bestelling|bestellen|nu bestellen|koop nu|nu kopen|kopen|afrekenen|boeken|nu boeken|bevestig (en betaal|bestelling|betaling)|doorgaan naar betalen|payer|payer maintenant|régler|commander|valider (la |ma )?commande|valider (le |mon )?paiement|confirmer (la |ma )?commande|acheter|acheter maintenant|réserver|passer (la )?commande|jetzt kaufen|kaufen|(jetzt )?(zahlungs|kosten)pflichtig bestellen|jetzt bezahlen|bezahlen)\b/,
    cancel: /^(cancel (my |your )?(subscription|membership|plan|account|contract|order|trial)|end (my )?(subscription|membership|plan|trial)|unsubscribe|close (my )?account|delete (my )?account|confirm cancellation|opzeggen|abonnement (opzeggen|stopzetten|beëindigen)|lidmaatschap (opzeggen|stopzetten|beëindigen)|contract opzeggen|account (verwijderen|sluiten)|uitschrijven|bevestig (opzegging|annulering)|résilier|résilier (mon |l')?abonnement|mettre fin (à mon |à l')?abonnement|se désabonner|me désabonner|se désinscrire|supprimer (mon )?compte|confirmer la résiliation|kündigen|abo kündigen|jetzt kündigen)\b/,
    signup: /^(subscribe|subscribe now|start (my |your )?(free )?(trial|subscription|membership)|try (it )?(for )?free|sign up|join now|get started|abonneer|abonneren|nu abonneren|start (je |mijn )?(gratis )?(proefperiode|abonnement)|gratis proberen|probeer gratis|word lid|s'abonner|je m'abonne|commencer (l'|mon )?essai|essai gratuit|essayer gratuitement|démarrer (l'|mon )?essai|abonnieren|jetzt abonnieren|kostenlos testen)\b/
  };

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
    var re = BTN_RE[kind];
    return !!(re && re.test(norm(text)));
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
