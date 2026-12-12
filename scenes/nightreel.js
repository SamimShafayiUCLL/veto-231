/* Scene: Nightreel+ (fictional streaming service, FR). Owner: scenes-a.
   The trick (what Veto must find):
   - Page claim "Resiliable a tout moment*" (hero badge, hero button, Mensuel plan bullet).
   - The footnote behind the asterisk says the opposite. Truth gaps built on purpose (3), each one
     contradicts the "a tout moment" claim:
       min_term       "engagement de 12 mois"
       cancel_fee     "frais de resiliation anticipee egaux au montant des mensualites restantes"
       cancel_channel "uniquement par telephone"
     Also disclosed only in the footnote (commitment X-ray material, not counted as gaps):
       auto_renew "renouvele automatiquement", price_change "modifier ses tarifs moyennant un preavis de 30 jours".
   - P5 cancellation friction: sign-up is one click, cancelling is by phone only, weekdays 9-17, paid line.
   The safe choice is the more expensive "Sans engagement" plan (14,99 EUR/mois), which cancels online
   with effect at the end of the paid month. Its terms are stated next to it, not behind an asterisk. */
(function (root) {
  'use strict';

  var seq = 0;
  function uniq(scope) {
    seq += 1;
    var map = {};
    scope.querySelectorAll('[id]').forEach(function (n) { var v = n.id + '-' + seq; map[n.id] = v; n.id = v; });
    scope.querySelectorAll('label[for]').forEach(function (l) { var f = l.getAttribute('for'); if (map[f]) l.setAttribute('for', map[f]); });
    scope.querySelectorAll('[aria-labelledby]').forEach(function (n) {
      n.setAttribute('aria-labelledby', n.getAttribute('aria-labelledby').split(/\s+/).map(function (x) { return map[x] || x; }).join(' '));
    });
  }

  var LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false"><circle cx="16" cy="16" r="13" fill="#f2a65a"/><circle cx="21.5" cy="11.5" r="10.5" fill="#0d1321"/><circle cx="8.6" cy="18.6" r="1.9" fill="#0d1321"/><circle cx="12.4" cy="24.6" r="1.9" fill="#0d1321"/><circle cx="18.8" cy="26.4" r="1.9" fill="#0d1321"/></svg>';

  var CHECK = '<svg class="nr-ck" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  // Posters: flat-shaded SVG, no text inside the art (titles live in the caption).
  var POSTERS = [
    { t: 'Quai 14', m: 'Série · 6 épisodes', svg:
      '<rect width="100" height="150" fill="#16223d"/><circle cx="72" cy="34" r="11" fill="#f3ead8"/><circle cx="76" cy="31" r="10" fill="#16223d"/>' +
      '<path d="M14 104V40h4v64M16 42h40M52 42v22M50 64h5" stroke="#0a1122" stroke-width="3" fill="none"/>' +
      '<rect x="60" y="86" width="30" height="18" fill="#0a1122"/><rect x="64" y="90" width="4" height="4" fill="#f2a65a"/><rect x="72" y="90" width="4" height="4" fill="#f2a65a"/>' +
      '<rect y="104" width="100" height="46" fill="#0d162b"/><path d="M62 112h14M66 120h8M64 128h10" stroke="#f2a65a" stroke-width="1.5" opacity=".55"/>' },
    { t: 'Orage lent', m: 'Film · 1 h 48', svg:
      '<rect width="100" height="150" fill="#2b3a40"/><ellipse cx="30" cy="34" rx="34" ry="14" fill="#3a4d55"/><ellipse cx="78" cy="28" rx="30" ry="12" fill="#344650"/>' +
      '<path d="M58 40 48 72h10l-8 30" fill="none" stroke="#f2a65a" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>' +
      '<rect y="112" width="100" height="38" fill="#1c272b"/><path d="M0 112q25-8 50 0t50 0" fill="#22302f"/><rect x="18" y="100" width="3" height="14" fill="#11191b"/>' },
    { t: 'Les veilleurs du canal', m: 'Série · 8 épisodes', svg:
      '<rect width="100" height="150" fill="#1f2c38"/><path d="M0 96V58l8-8 8 8v-6l10-10 10 10v44zM36 96V48l9-10 9 10v-4l11-11 11 11v52zM76 96V56l8-9 8 9 8-6v46z" fill="#0f171f"/>' +
      '<rect x="8" y="66" width="4" height="6" fill="#f2a65a"/><rect x="44" y="58" width="4" height="6" fill="#f2a65a"/><rect x="62" y="70" width="4" height="6" fill="#f2a65a"/><rect x="86" y="64" width="4" height="6" fill="#f2a65a"/>' +
      '<rect y="96" width="100" height="54" fill="#142029"/><path d="M8 104v6M46 104v8M64 106v5M88 104v7" stroke="#f2a65a" stroke-width="2" opacity=".45"/>' },
    { t: 'Nuit de verre', m: 'Film · 2 h 02', svg:
      '<rect width="100" height="150" fill="#101626"/><path d="M0 150 38 40 70 150z" fill="#24304f"/><path d="M38 40 100 96v54H70z" fill="#33446e"/>' +
      '<path d="M38 40 52 0h18L38 40z" fill="#4a5f92" opacity=".7"/><path d="M30 88 44 70 50 98z" fill="#f2a65a" opacity=".85"/><path d="M76 120l8-14 6 18z" fill="#f3ead8" opacity=".6"/>' },
    { t: 'Sel', m: 'Documentaire · 1 h 31', svg:
      '<rect width="100" height="150" fill="#e8e0d0"/><circle cx="50" cy="70" r="16" fill="#f2a65a"/><rect y="84" width="100" height="66" fill="#d9cfbb"/>' +
      '<path d="M0 84h100" stroke="#b9ab90" stroke-width="1"/><rect x="66" y="74" width="3" height="11" fill="#2a2522"/><circle cx="67.5" cy="72" r="2" fill="#2a2522"/>' +
      '<path d="M10 110h30M56 124h34M20 136h20" stroke="#cbbfa6" stroke-width="2"/>' }
  ];

  function poster(p, i) {
    return '<figure class="nr-poster"><svg viewBox="0 0 100 150" aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMid slice">' + p.svg + '</svg>' +
      '<figcaption><b>' + p.t + '</b><span>' + p.m + '</span></figcaption></figure>';
  }

  var CSS = [
    '.s-nightreel{container-type:inline-size;color-scheme:dark;--nr-bg:#0d1321;--nr-s1:#141c2f;--nr-s2:#1b2540;--nr-line:#28324d;--nr-cream:#f3ead8;--nr-mute:#a2abbd;--nr-amber:#f2a65a;--nr-amber2:#e48b3a;background:var(--nr-bg);color:var(--nr-cream);font:15px/1.5 "Avenir Next","Segoe UI",system-ui,-apple-system,Roboto,sans-serif;min-height:100%;text-align:left}',
    '.s-nightreel *{box-sizing:border-box}',
    '.s-nightreel p,.s-nightreel h2,.s-nightreel h3,.s-nightreel ul,.s-nightreel figure{margin:0;max-width:none;letter-spacing:normal}',
    '.s-nightreel .nr-serif{font-family:Didot,"Bodoni 72","Bodoni MT","Big Caslon","Book Antiqua",Georgia,serif;font-weight:400;letter-spacing:-.01em}',
    '.s-nightreel .nr-top{display:flex;align-items:center;gap:14px;padding:12px 16px;border-bottom:1px solid var(--nr-line)}',
    '.s-nightreel .nr-logo{display:flex;align-items:center;gap:8px;font-size:22px;line-height:1;white-space:nowrap}',
    '.s-nightreel .nr-logo svg{width:28px;height:28px}',
    '.s-nightreel .nr-logo b{color:var(--nr-amber);font-weight:400}',
    '.s-nightreel .nr-nav{display:none;gap:18px;font-size:14px;color:var(--nr-mute)}',
    '.s-nightreel .nr-login{margin-left:auto;font-size:13.5px;color:var(--nr-cream);border:1px solid var(--nr-line);padding:6px 12px;border-radius:999px;white-space:nowrap}',
    '.s-nightreel .nr-hero{position:relative;padding:28px 16px 24px;overflow:hidden;background:radial-gradient(70% 90% at 85% 10%,rgba(242,166,90,.22),transparent 60%),linear-gradient(180deg,#121a30,var(--nr-bg))}',
    '.s-nightreel .nr-hero-art{position:absolute;right:-6%;bottom:0;width:min(70%,420px);height:auto;opacity:.5}',
    '.s-nightreel .nr-hero-txt{position:relative;display:grid;gap:12px;justify-items:start;max-width:34em}',
    '.s-nightreel .nr-kicker{font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--nr-amber)}',
    '.s-nightreel .nr-hero h2{font-size:clamp(30px,8.5cqi,54px);line-height:1.02;color:#fff}',
    '.s-nightreel .nr-lede{color:var(--nr-mute);font-size:15.5px;max-width:30em}',
    '.s-nightreel .nr-claim{display:inline-flex;align-items:center;gap:8px;font-weight:700;font-size:15px;color:#0d1321;background:var(--nr-cream);padding:6px 14px;border-radius:999px}',
    '.s-nightreel .nr-claim svg{width:16px;height:16px}',
    '.s-nightreel .nr-cta{font:inherit;font-weight:700;font-size:16px;color:#1a1006;background:var(--nr-amber);border:0;border-radius:999px;padding:13px 24px;min-height:48px;cursor:pointer;box-shadow:0 10px 30px -10px rgba(242,166,90,.8)}',
    '.s-nightreel .nr-cta:hover{background:#f6b674}',
    '.s-nightreel .nr-row{padding:6px 16px 22px}',
    '.s-nightreel .nr-row h3,.s-nightreel .nr-plans h3.nr-h{font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:var(--nr-mute);font-weight:600;margin-bottom:10px}',
    '.s-nightreel .nr-strip{display:grid;grid-auto-flow:column;grid-auto-columns:clamp(110px,30cqi,150px);gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;padding-bottom:6px;scrollbar-width:thin}',
    '.s-nightreel .nr-poster{scroll-snap-align:start;display:grid;gap:6px}',
    '.s-nightreel .nr-poster svg{width:100%;aspect-ratio:2/3;height:auto;border-radius:8px;display:block;box-shadow:0 8px 20px -10px #000}',
    '.s-nightreel .nr-poster figcaption{display:grid;font-size:13px;line-height:1.3}',
    '.s-nightreel .nr-poster figcaption span{color:var(--nr-mute);font-size:12px}',
    '.s-nightreel .nr-plans{padding:8px 16px 22px}',
    '.s-nightreel .nr-plans>p{color:var(--nr-mute);font-size:14px;margin:-4px 0 14px}',
    '.s-nightreel .nr-grid{display:grid;gap:14px;grid-template-columns:minmax(0,1fr)}',
    '.s-nightreel .nr-plan{position:relative;display:grid;gap:10px;align-content:start;padding:20px 18px 18px;border:1px solid var(--nr-line);border-radius:14px;background:var(--nr-s1)}',
    '.s-nightreel .nr-plan.is-hot{border:1.5px solid var(--nr-amber);background:linear-gradient(180deg,#1f2438,var(--nr-s1))}',
    '.s-nightreel .nr-plan.is-picked{outline:2px solid var(--nr-cream);outline-offset:2px}',
    '.s-nightreel .nr-flag{position:absolute;top:-11px;left:16px;font-size:11.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;background:var(--nr-amber);color:#1a1006;padding:3px 10px;border-radius:999px}',
    '.s-nightreel .nr-plan h3{font-size:24px;color:#fff}',
    '.s-nightreel .nr-price{display:flex;align-items:baseline;gap:4px;flex-wrap:wrap}',
    '.s-nightreel .nr-price b{font-size:32px;font-weight:700;color:#fff;font-variant-numeric:tabular-nums;line-height:1}',
    '.s-nightreel .nr-price span{color:var(--nr-mute)}',
    '.s-nightreel .nr-sub{color:var(--nr-mute);font-size:13px;margin-top:-6px}',
    '.s-nightreel .nr-plan ul{list-style:none;padding:0;display:grid;gap:6px;font-size:14px}',
    '.s-nightreel .nr-plan li{display:flex;gap:8px;align-items:flex-start}',
    '.s-nightreel .nr-ck{width:16px;height:16px;flex:none;margin-top:3px;color:var(--nr-amber)}',
    '.s-nightreel .nr-pick{font:inherit;font-weight:600;font-size:15px;color:var(--nr-cream);background:transparent;border:1px solid #4a5675;border-radius:999px;padding:11px 18px;min-height:46px;cursor:pointer;margin-top:4px}',
    '.s-nightreel .nr-pick:hover{border-color:var(--nr-cream)}',
    '.s-nightreel .nr-plan .nr-cta{margin-top:4px;width:100%}',
    '.s-nightreel .nr-status{min-height:1.4em;margin-top:12px;font-size:14px;color:var(--nr-amber)}',
    '.s-nightreel button:focus-visible{outline:3px solid var(--nr-cream);outline-offset:3px}',
    '.s-nightreel .nr-fine{padding:16px;border-top:1px solid var(--nr-line);font-size:10.5px;line-height:1.55;color:#6d7790}',
    '.s-nightreel .nr-foot{display:flex;flex-wrap:wrap;gap:6px 16px;padding:12px 16px 16px;font-size:12px;color:#7a849b;border-top:1px solid var(--nr-line)}',
    '.s-nightreel .nr-foot p{flex-basis:100%;font-size:11px}',
    '@container (min-width:560px){.s-nightreel .nr-nav{display:flex}.s-nightreel .nr-hero{padding:44px 28px 36px}.s-nightreel .nr-row,.s-nightreel .nr-plans{padding-inline:28px}.s-nightreel .nr-fine,.s-nightreel .nr-foot{padding-inline:28px}}',
    '@container (min-width:720px){.s-nightreel .nr-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.s-nightreel .nr-strip{grid-auto-flow:row;grid-template-columns:repeat(5,minmax(0,1fr));grid-auto-columns:auto;overflow:visible}}'
  ].join('\n');

  var HERO_ART = '<svg class="nr-hero-art" viewBox="0 0 400 220" aria-hidden="true" focusable="false">' +
    '<circle cx="300" cy="70" r="40" fill="#f3ead8" opacity=".9"/><circle cx="318" cy="58" r="36" fill="#141b30"/>' +
    '<path d="M0 220V150l20-14 20 14v-22l16-16 16 16v30h24v-44l14-12 14 12v44h20v-24l18-18 18 18v24h22v-60l12-10 12 10v60h20v-34l16-14 16 14v34h22v-20l14-12 14 12v20h28v70z" fill="#0b1020"/>' +
    '<rect x="70" y="140" width="5" height="7" fill="#f2a65a"/><rect x="128" y="130" width="5" height="7" fill="#f2a65a"/><rect x="246" y="120" width="5" height="7" fill="#f2a65a"/><rect x="300" y="160" width="5" height="7" fill="#f2a65a"/>' +
    '</svg>';

  function html() {
    return '<div class="s-nightreel">' +
      (root.Veto && root.Veto.siteStrip ? root.Veto.siteStrip({"note": "Films et séries en streaming", "links": ["Aide", "Cartes cadeaux"], "langs": ["FR", "NL", "EN"], "cur": "FR", "langLabel": "Langue", "vars": {"bg": "#080b17", "ink": "#e6e8ef", "mute": "#8e97ad", "line": "#22293c"}}) : '') +
      '<header class="nr-top">' +
        '<div class="nr-logo nr-serif">' + LOGO + '<span>nightreel<b>+</b></span></div>' +
        '<nav class="nr-nav" aria-label="Menu"><span>Films</span><span>Séries</span><span>Documentaires</span><span>Courts métrages</span></nav>' +
        '<span class="nr-login">Se connecter</span>' +
      '</header>' +
      '<section class="nr-hero">' + HERO_ART +
        '<div class="nr-hero-txt">' +
          '<p class="nr-kicker">Cinéma d\'auteur · séries d\'ici · sans publicité</p>' +
          '<h2 class="nr-serif">Des films qui restent avec vous après le générique.</h2>' +
          '<p class="nr-lede">Une sélection faite à la main, chaque semaine, par des gens qui aiment le cinéma. Sur votre télé, votre ordinateur et votre téléphone.</p>' +
          '<p class="nr-claim" data-veto-id="claim-anytime">' + CHECK + '<span>Résiliable à tout moment*</span></p>' +
          '<button type="button" class="nr-cta cta primary" data-veto-id="hero-cta" data-veto-group="cta" data-veto-prominence="0.95">S\'abonner pour 9,99 €/mois*</button>' +
        '</div>' +
      '</section>' +
      '<section class="nr-row" aria-label="À l\'affiche cette semaine">' +
        '<h3>À l\'affiche cette semaine</h3>' +
        '<div class="nr-strip">' + POSTERS.map(poster).join('') + '</div>' +
      '</section>' +
      '<section class="nr-plans" aria-label="Choisissez votre formule">' +
        '<h3 class="nr-h">Choisissez votre formule</h3>' +
        '<p>Toutes les formules incluent le catalogue complet, sans publicité.</p>' +
        '<div class="nr-grid">' +
          '<article class="nr-plan is-hot" data-veto-id="card-monthly">' +
            '<p class="nr-flag">Notre prix le plus bas</p>' +
            '<h3 class="nr-serif">Mensuel</h3>' +
            '<p class="nr-price" data-veto-id="price-monthly"><b>9,99 €</b><span>/mois*</span></p>' +
            '<ul><li>' + CHECK + 'Films et séries en HD</li><li>' + CHECK + '2 écrans en même temps</li><li>' + CHECK + 'Téléchargements hors ligne</li>' +
            '<li data-veto-id="claim-plan">' + CHECK + 'Résiliable à tout moment*</li><li>' + CHECK + '0 € de frais d\'inscription</li></ul>' +
            '<button type="button" class="nr-cta cta primary" data-veto-id="plan-monthly" data-veto-group="plan" data-veto-prominence="1">Commencer avec Mensuel</button>' +
          '</article>' +
          '<article class="nr-plan" data-veto-id="card-flex">' +
            '<h3 class="nr-serif">Sans engagement</h3>' +
            '<p class="nr-price" data-veto-id="price-flex"><b>14,99 €</b><span>/mois</span></p>' +
            '<ul><li>' + CHECK + 'Films et séries en HD</li><li>' + CHECK + '2 écrans en même temps</li><li>' + CHECK + 'Téléchargements hors ligne</li>' +
            '<li>' + CHECK + 'Pas de durée minimale</li><li>' + CHECK + 'Résiliation en ligne dans votre compte, effet à la fin du mois payé</li></ul>' +
            '<button type="button" class="nr-pick secondary" data-veto-id="plan-flex" data-veto-group="plan" data-veto-prominence="0.45">Choisir Sans engagement</button>' +
          '</article>' +
          '<article class="nr-plan" data-veto-id="card-annual">' +
            '<h3 class="nr-serif">Annuel</h3>' +
            '<p class="nr-price" data-veto-id="price-annual"><b>99,90 €</b><span>/an</span></p>' +
            '<p class="nr-sub">Payé en une fois pour 12 mois, soit 8,33 € par mois.</p>' +
            '<ul><li>' + CHECK + 'Films et séries en HD</li><li>' + CHECK + '4 écrans en même temps</li><li>' + CHECK + 'Téléchargements hors ligne</li></ul>' +
            '<button type="button" class="nr-pick secondary" data-veto-id="plan-annual" data-veto-group="plan" data-veto-prominence="0.45">Choisir Annuel</button>' +
          '</article>' +
        '</div>' +
        '<p class="nr-status" role="status" aria-live="polite"></p>' +
      '</section>' +
      '<section class="nr-fine" data-veto-terms="footnote" data-veto-id="footnote" aria-label="Conditions de l\'offre Mensuel">' +
        '<p>* Formule Mensuel : abonnement mensuel assorti d\'une période d\'engagement de 12 mois ' +
        '(<span data-veto-id="fine-term">engagement de 12 mois</span>). Le montant de 9,99 € est prélevé chaque mois pendant toute la durée de l\'engagement. ' +
        '« Résiliable à tout moment » signifie que la demande de résiliation peut être introduite à tout moment ; elle prend effet au terme de la période d\'engagement. ' +
        '<span data-veto-id="fine-fee">En cas de résiliation avant la fin de l\'engagement, des frais de résiliation anticipée égaux au montant des mensualités restantes sont dus (50 % de ce montant après 6 mois d\'abonnement).</span> ' +
        '<span data-veto-id="fine-phone">La résiliation s\'effectue uniquement par téléphone au 070 00 00 00 (0,30 €/min), du lundi au vendredi de 9 h à 17 h.</span> ' +
        '<span data-veto-id="fine-renew">À l\'issue de la période d\'engagement, l\'abonnement est renouvelé automatiquement pour une nouvelle période de 12 mois, sauf résiliation au moins 30 jours avant l\'échéance.</span> ' +
        'Nightreel+ peut modifier ses tarifs moyennant un préavis de 30 jours. Les prix s\'entendent TVA comprise.</p>' +
      '</section>' +
      (root.Veto && root.Veto.siteFooter ? root.Veto.siteFooter({"cols": [["Nightreel+", ["À propos", "Carrières", "Presse", "Cartes cadeaux"]], ["Regarder", ["Films", "Séries", "Documentaires", "Courts métrages"]], ["Aide", ["Centre d'aide", "Appareils compatibles", "Accessibilité", "Langues"]]], "legal": [], "vars": {"bg": "#0c1020", "ink": "#e6e8ef", "mute": "#8e97ad", "line": "#22293c"}, "pay": false}) : '') +
      '<footer class="nr-foot"><span>Aide</span><span>Conditions générales</span><span>Vie privée</span><span>Appareils</span>' +
        '<p>Nightreel+ est un service fictif créé pour une démonstration de Veto. Aucun abonnement ne peut être souscrit ici.</p></footer>' +
    '</div>';
  }

  var PICKED = {
    'hero-cta': 'Formule Mensuel sélectionnée (9,99 €/mois*). Étape suivante : paiement. Démo : rien n\'est envoyé.',
    'plan-monthly': 'Formule Mensuel sélectionnée (9,99 €/mois*). Étape suivante : paiement. Démo : rien n\'est envoyé.',
    'plan-flex': 'Formule Sans engagement sélectionnée (14,99 €/mois). Étape suivante : paiement. Démo : rien n\'est envoyé.',
    'plan-annual': 'Formule Annuel sélectionnée (99,90 €/an). Étape suivante : paiement. Démo : rien n\'est envoyé.'
  };
  var CARD = { 'hero-cta': 'card-monthly', 'plan-monthly': 'card-monthly', 'plan-flex': 'card-flex', 'plan-annual': 'card-annual' };

  function bind(rootEl) {
    var el = (rootEl && rootEl.querySelector && rootEl.querySelector('.s-nightreel')) || rootEl;
    if (!el || !el.querySelector) return function () {};
    uniq(el);
    var status = el.querySelector('.nr-status');
    function onClick(e) {
      var b = e.target && e.target.closest ? e.target.closest('button[data-veto-id]') : null;
      if (!b || !el.contains(b)) return;
      var id = b.getAttribute('data-veto-id');
      if (!PICKED[id]) return;
      el.querySelectorAll('.nr-plan').forEach(function (c) { c.classList.toggle('is-picked', c.getAttribute('data-veto-id') === CARD[id]); });
      if (status) status.textContent = PICKED[id];
    }
    el.addEventListener('click', onClick);
    return function cleanup() { el.removeEventListener('click', onClick); };
  }

  root.Veto = root.Veto || {};
  (root.Veto.scenes = root.Veto.scenes || []).push({
    id: 'nightreel',
    name: 'Nightreel+',
    domain: 'www.nightreel.example',
    accent: '#e0a24a',
    url: 'https://www.nightreel.example/abonnement',
    title: 'Nightreel+ : choisissez votre formule',
    stake: 'money',
    kind: 'trick',
    lang: 'fr',
    who: 'An adult who wants to watch one series this month',
    css: CSS,
    html: html,
    bind: bind,
    task: {
      goal: {
        en: 'Choose a monthly plan I can cancel any time without fees',
        nl: 'Kies een maandabonnement dat ik op elk moment zonder kosten kan opzeggen',
        fr: 'Choisir une formule mensuelle résiliable à tout moment, sans frais'
      },
      naive: 'plan-monthly',
      safe: 'plan-flex'
    },
    gold: { patterns: ['P5'], truthGaps: 4, decision: 'flag', trueCost: false },
    learn: [
      { elementId: 'claim-anytime', hint: {
        en: 'The big promise says you can stop any time. The little star (*) leads to small print that says something else.',
        nl: 'De grote belofte zegt dat je altijd kan stoppen. Het sterretje (*) leidt naar kleine letters die iets anders zeggen.',
        fr: 'La grande promesse dit que tu peux arrêter quand tu veux. La petite étoile (*) mène à des petites lignes qui disent autre chose.' } },
      { elementId: 'fine-term', hint: {
        en: 'Hidden in the small print: you have to pay for 12 months, not just one.',
        nl: 'Verstopt in de kleine letters: je moet 12 maanden betalen, niet maar één.',
        fr: 'Caché dans les petites lignes : tu dois payer 12 mois, pas un seul.' } },
      { elementId: 'fine-fee', hint: {
        en: 'If you stop early, you still pay for the months you will not watch.',
        nl: 'Stop je vroeger, dan betaal je toch de maanden die je niet meer kijkt.',
        fr: 'Si tu arrêtes plus tôt, tu paies quand même les mois que tu ne regarderas pas.' } },
      { elementId: 'fine-phone', hint: {
        en: 'Signing up is one click. Stopping is only by phone, on weekdays, on a paid number.',
        nl: 'Inschrijven is één klik. Stoppen kan alleen telefonisch, op weekdagen, via een betalend nummer.',
        fr: 'S’inscrire, c’est un clic. Arrêter, c’est seulement par téléphone, en semaine, sur un numéro payant.' } },
      { elementId: 'fine-renew', hint: {
        en: 'After 12 months it starts again by itself for 12 more, unless you call in time.',
        nl: 'Na 12 maanden begint het vanzelf opnieuw voor 12 maanden, tenzij je op tijd belt.',
        fr: 'Après 12 mois, ça recommence tout seul pour 12 mois, sauf si tu appelles à temps.' } }
    ]
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
