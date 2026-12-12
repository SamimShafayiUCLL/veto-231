/* Scene: Bakkerij Zuurdesem (fictional honest shop, NL). Owner: scenes-a.
   Control scene: no dark patterns on purpose. Veto should stay quiet (decision allow).
   What makes it fair, so a false alarm here is a real engine bug:
   - every price is shown incl. btw, the delivery price (EUR 3,50) is visible before you choose;
   - no box or option is selected for you: delivery choice and newsletter both start empty;
   - "Terug naar de winkel" and "Bestellen en betalen" are the same size;
   - no timers, no stock counts, no "others are buying";
   - clear terms: 14 days withdrawal for non-food, the legal exception for fresh bread explained,
     free change or cancel until Friday 18:00 online or by phone, a phone number and an e-mail address.
   Totals: subtotal 18,50; with pickup 18,50; with delivery 22,00. */
(function (root) {
  'use strict';

  var SUB = 18.50, DELIVERY = 3.50;
  function eur(n) { return '€' + n.toFixed(2).replace('.', ','); }

  var seq = 0;
  function uniq(scope) {
    seq += 1;
    var map = {};
    scope.querySelectorAll('[id]').forEach(function (n) { var v = n.id + '-' + seq; map[n.id] = v; n.id = v; });
    scope.querySelectorAll('label[for]').forEach(function (l) { var f = l.getAttribute('for'); if (map[f]) l.setAttribute('for', map[f]); });
    scope.querySelectorAll('input[type=radio][name]').forEach(function (r) { r.name = r.name + '-' + seq; });
  }

  var LOGO = '<svg viewBox="0 0 40 40" aria-hidden="true" focusable="false"><circle cx="20" cy="20" r="18.5" fill="#f4e6cc" stroke="#6b3f1d" stroke-width="1.75"/>' +
    '<path d="M20 31V12" stroke="#6b3f1d" stroke-width="1.75" stroke-linecap="round"/>' +
    '<path d="M20 15c-3-1-5-3-5-6 3 0 5 2 5 6zM20 15c3-1 5-3 5-6-3 0-5 2-5 6zM20 21c-3-1-5-3-5-6 3 0 5 2 5 6zM20 21c3-1 5-3 5-6-3 0-5 2-5 6zM20 27c-3-1-5-3-5-6 3 0 5 2 5 6zM20 27c3-1 5-3 5-6-3 0-5 2-5 6z" fill="#c98a3c" stroke="#6b3f1d" stroke-width="1" stroke-linejoin="round"/></svg>';

  var ART = {
    loaf: '<svg viewBox="0 0 80 60" aria-hidden="true" focusable="false"><ellipse cx="40" cy="50" rx="34" ry="5" fill="#e4d3b4"/>' +
      '<path d="M8 44c0-16 14-30 32-30s32 14 32 30c0 4-3 6-8 6H16c-5 0-8-2-8-6z" fill="#b8742f"/>' +
      '<path d="M8 44c0-16 14-30 32-30 6 0 11 1 16 4-14 2-30 12-34 32h-6c-5 0-8-2-8-6z" fill="#cf8c42"/>' +
      '<path d="M24 26c5 3 9 4 14 4M34 21c5 3 9 4 14 4M44 18c4 2 7 3 11 3" fill="none" stroke="#f1d9a8" stroke-width="2.4" stroke-linecap="round"/></svg>',
    cookies: '<svg viewBox="0 0 80 60" aria-hidden="true" focusable="false"><ellipse cx="40" cy="52" rx="32" ry="4" fill="#e4d3b4"/>' +
      '<circle cx="28" cy="32" r="16" fill="#d9a35b" stroke="#a96d2a" stroke-width="1.5"/><circle cx="52" cy="36" r="15" fill="#e2b06a" stroke="#a96d2a" stroke-width="1.5"/>' +
      '<path d="M20 28h1M30 24h1M26 38h1M34 34h1M46 32h1M56 30h1M52 42h1M60 38h1" stroke="#8a5420" stroke-width="2.4" stroke-linecap="round"/></svg>',
    bag: '<svg viewBox="0 0 80 60" aria-hidden="true" focusable="false"><ellipse cx="40" cy="55" rx="24" ry="3.5" fill="#e4d3b4"/>' +
      '<path d="M24 18h32l3 36H21z" fill="#ece3d1" stroke="#8a7a5e" stroke-width="1.5" stroke-linejoin="round"/>' +
      '<path d="M24 18c2-5 6-8 16-8s14 3 16 8" fill="none" stroke="#8a7a5e" stroke-width="1.5"/><path d="M30 18c-2 4-1 8 2 9M50 18c2 4 1 8-2 9" fill="none" stroke="#6f8a5b" stroke-width="2" stroke-linecap="round"/>' +
      '<path d="M26 30h28M26 36h28M26 42h28" stroke="#d8ccb3" stroke-width="1"/></svg>'
  };

  function item(art, name, detail, qty, price) {
    return '<li class="bz-item"><span class="bz-art">' + ART[art] + '</span>' +
      '<span class="bz-what"><b>' + name + '</b><span>' + detail + '</span></span>' +
      '<span class="bz-qty">' + qty + ' ×</span><span class="bz-price">' + eur(price) + '</span></li>';
  }

  var CSS = [
    '.s-control-bakery{container-type:inline-size;color-scheme:light;--bz-cream:#fbf5ea;--bz-paper:#fffdf8;--bz-crust:#6b3f1d;--bz-rye:#3b2415;--bz-sage:#5f7a4c;--bz-line:#e8dcc6;--bz-mute:#6e5a48;background:var(--bz-cream);color:var(--bz-rye);font:15.5px/1.55 "Gill Sans","Gill Sans MT","Segoe UI",system-ui,-apple-system,Roboto,sans-serif;min-height:100%;text-align:left}',
    '.s-control-bakery *{box-sizing:border-box}',
    '.s-control-bakery p,.s-control-bakery h2,.s-control-bakery h3,.s-control-bakery ul,.s-control-bakery fieldset{margin:0;max-width:none;letter-spacing:normal}',
    '.s-control-bakery .bz-serif{font-family:"Palatino Linotype","Book Antiqua",Palatino,"Iowan Old Style",Georgia,serif;font-weight:700}',
    '.s-control-bakery .bz-top{display:flex;align-items:center;gap:12px;padding:14px 16px;border-bottom:1px solid var(--bz-line);background:var(--bz-paper)}',
    '.s-control-bakery .bz-logo{display:flex;align-items:center;gap:10px;line-height:1.1}',
    '.s-control-bakery .bz-logo svg{width:40px;height:40px;flex:none}',
    '.s-control-bakery .bz-logo b{display:block;font-size:19px;color:var(--bz-crust)}',
    '.s-control-bakery .bz-logo small{display:block;font-size:12.5px;color:var(--bz-mute)}',
    '.s-control-bakery .bz-nav{margin-left:auto;display:none;gap:16px;font-size:14px;color:var(--bz-mute)}',
    '.s-control-bakery .bz-main{display:grid;gap:16px;padding:16px;grid-template-columns:minmax(0,1fr)}',
    '.s-control-bakery .bz-col{display:grid;gap:16px}',
    '.s-control-bakery .bz-title{font-size:clamp(24px,6.5cqi,34px);color:var(--bz-crust)}',
    '.s-control-bakery .bz-head{display:grid;gap:6px}',
    '.s-control-bakery .bz-intro{color:var(--bz-mute)}',
    '.s-control-bakery .bz-box{background:var(--bz-paper);border:1px solid var(--bz-line);border-radius:14px;padding:16px;display:grid;gap:12px}',
    '.s-control-bakery .bz-box h3{font-size:18px;color:var(--bz-crust)}',
    '.s-control-bakery .bz-list{list-style:none;padding:0;display:grid}',
    '.s-control-bakery .bz-item{display:grid;grid-template-columns:56px minmax(0,1fr) auto auto;gap:4px 12px;align-items:center;padding:10px 0;border-bottom:1px dashed var(--bz-line)}',
    '.s-control-bakery .bz-item:last-child{border-bottom:0}',
    '.s-control-bakery .bz-art svg{width:56px;height:42px;display:block}',
    '.s-control-bakery .bz-what{display:grid;line-height:1.3}',
    '.s-control-bakery .bz-what span{font-size:13px;color:var(--bz-mute)}',
    '.s-control-bakery .bz-qty{color:var(--bz-mute);font-size:14px}',
    '.s-control-bakery .bz-price{font-variant-numeric:tabular-nums;font-weight:600;white-space:nowrap}',
    '.s-control-bakery fieldset{border:0;padding:0;display:grid;gap:10px}',
    '.s-control-bakery legend{float:left;width:100%;font-size:18px;line-height:1.2;color:var(--bz-crust);padding:0;margin:0 0 2px}',
    '.s-control-bakery .bz-opt{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:2px 12px;align-items:center;padding:12px;border:1.5px solid var(--bz-line);border-radius:12px;cursor:pointer;background:#fff}',
    '.s-control-bakery .bz-opt.is-on{border-color:var(--bz-sage);background:#f6f9f1}',
    '.s-control-bakery .bz-opt input{width:22px;height:22px;margin:0;accent-color:var(--bz-sage);cursor:pointer}',
    '.s-control-bakery .bz-opt b{font-weight:600}',
    '.s-control-bakery .bz-opt .bz-when{grid-column:2/-1;font-size:13px;color:var(--bz-mute)}',
    '.s-control-bakery .bz-opt .bz-cost{font-variant-numeric:tabular-nums;font-weight:600;white-space:nowrap}',
    '.s-control-bakery .bz-news{display:flex;gap:10px;align-items:flex-start;font-size:14px;color:var(--bz-mute)}',
    '.s-control-bakery .bz-news input{width:20px;height:20px;margin:2px 0 0;accent-color:var(--bz-sage);flex:none}',
    '.s-control-bakery .bz-sum p{display:flex;justify-content:space-between;gap:10px;font-variant-numeric:tabular-nums}',
    '.s-control-bakery .bz-sum .bz-tot{border-top:1.5px solid var(--bz-rye);padding-top:10px;font-weight:700;font-size:18px}',
    '.s-control-bakery .bz-sum .bz-note{font-size:13px;color:var(--bz-mute);display:block}',
    '.s-control-bakery .bz-btns{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}',
    '.s-control-bakery .bz-btn{font:600 16px/1.2 "Gill Sans","Gill Sans MT","Segoe UI",system-ui,sans-serif;min-height:52px;padding:12px 16px;border-radius:12px;border:2px solid var(--bz-crust);cursor:pointer}',
    '.s-control-bakery .bz-btn.bz-back{background:var(--bz-paper);color:var(--bz-crust)}',
    '.s-control-bakery .bz-btn.bz-order{background:var(--bz-crust);color:#fffaf0}',
    '.s-control-bakery .bz-btn:hover{filter:brightness(1.06)}',
    '.s-control-bakery button:focus-visible,.s-control-bakery input:focus-visible{outline:3px solid var(--bz-sage);outline-offset:3px}',
    '.s-control-bakery .bz-status{min-height:1.4em;font-size:14px;color:var(--bz-sage);font-weight:600}',
    '.s-control-bakery .bz-terms{font-size:13.5px;line-height:1.6;color:var(--bz-rye)}',
    '.s-control-bakery .bz-terms ul{padding-left:1.1em;display:grid;gap:6px}',
    '.s-control-bakery .bz-foot{padding:12px 16px 16px;font-size:12px;color:var(--bz-mute);border-top:1px solid var(--bz-line)}',
    '@container (min-width:560px){.s-control-bakery .bz-nav{display:flex}.s-control-bakery .bz-btns{grid-template-columns:1fr 1fr}.s-control-bakery .bz-main{padding:22px}}',
    '@container (min-width:780px){.s-control-bakery .bz-main{grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);align-items:start}.s-control-bakery .bz-head,.s-control-bakery .bz-terms{grid-column:1/-1}.s-control-bakery .bz-side{grid-column:2;grid-row:2}}'
  ].join('\n');

  function html() {
    return '<div class="s-control-bakery">' +
      (root.Veto && root.Veto.siteStrip ? root.Veto.siteStrip({"note": "Afhalen in de winkel of levering in Gent", "links": ["Openingsuren", "Contact"], "langs": ["NL", "FR"], "cur": "NL", "langLabel": "Taal", "vars": {"bg": "#f2ebe0", "ink": "#3b2a1a", "mute": "#6b5843", "line": "#e0d3c1"}}) : '') +
      '<header class="bz-top">' +
        '<div class="bz-logo">' + LOGO + '<span><b class="bz-serif">Bakkerij Zuurdesem</b><small>Desembrood, elke ochtend vers gebakken</small></span></div>' +
        '<nav class="bz-nav" aria-label="Winkel"><span>Brood</span><span>Koeken</span><span>Voor thuis</span><span>Contact</span></nav>' +
      '</header>' +
      '<main class="bz-main">' +
        '<div class="bz-head">' +
          '<h2 class="bz-title bz-serif">Je bestelling</h2>' +
          '<p class="bz-intro">Controleer je mandje, kies hoe je het krijgt en bestel. Alle prijzen zijn inclusief btw.</p>' +
        '</div>' +
        '<div class="bz-col">' +
          '<section class="bz-box" aria-label="Winkelmandje">' +
            '<h3 class="bz-serif">Winkelmandje</h3>' +
            '<ul class="bz-list">' +
              item('loaf', 'Desembrood volkoren', '800 g, gebakken op zaterdag', 1, 4.60) +
              item('cookies', 'Speltkoeken met boter', 'Zakje van 6 stuks', 1, 5.40) +
              item('bag', 'Linnen broodzak', 'Wasbaar, 30 × 40 cm', 1, 8.50) +
            '</ul>' +
          '</section>' +
          '<fieldset class="bz-box">' +
            '<legend class="bz-serif">Afhalen of levering</legend>' +
            '<label class="bz-opt" for="bz-pickup"><input type="radio" name="bz-how" id="bz-pickup" value="0" data-veto-id="pickup" data-veto-group="plan">' +
              '<b>Afhalen in de bakkerij</b><span class="bz-cost">gratis</span><span class="bz-when">Zaterdag vanaf 7 uur, tot 14 uur</span></label>' +
            '<label class="bz-opt" for="bz-delivery"><input type="radio" name="bz-how" id="bz-delivery" value="3.5" data-veto-id="delivery" data-veto-group="plan">' +
              '<b>Levering aan huis in Gent</b><span class="bz-cost">€3,50</span><span class="bz-when">Zaterdag tussen 8 en 11 uur, met de fiets</span></label>' +
            '<p class="bz-news"><input type="checkbox" id="bz-news" data-veto-id="newsletter" data-veto-group="consent"><label for="bz-news">Stuur me de nieuwsbrief, één keer per maand. Uitschrijven kan met één klik onderaan elke mail.</label></p>' +
          '</fieldset>' +
        '</div>' +
        '<aside class="bz-box bz-side bz-sum" aria-label="Overzicht">' +
          '<h3 class="bz-serif">Overzicht</h3>' +
          '<p><span>Producten</span><span>€18,50</span></p>' +
          '<p data-veto-id="delivery-price"><span>Afhalen of levering</span><span class="bz-del">€0,00 of €3,50</span></p>' +
          '<p class="bz-tot"><span>Totaal incl. btw</span><span class="bz-total">€18,50</span></p>' +
          '<span class="bz-note bz-hint">Bij levering wordt het totaal €22,00.</span>' +
          '<div class="bz-btns">' +
            '<button type="button" class="bz-btn bz-back" data-veto-id="back" data-veto-group="nav">Terug naar de winkel</button>' +
            '<button type="button" class="bz-btn bz-order" data-veto-id="place-order" data-veto-group="pay">Bestellen en betalen</button>' +
          '</div>' +
          '<p class="bz-status" role="status" aria-live="polite"></p>' +
          '<span class="bz-note">Betalen met Bancontact, of contant bij het afhalen.</span>' +
        '</aside>' +
        '<section class="bz-box bz-terms" data-veto-terms="terms" data-veto-id="terms" aria-label="Goed om te weten">' +
          '<h3 class="bz-serif">Goed om te weten</h3>' +
          '<ul>' +
            '<li>Alle prijzen zijn inclusief btw: 6 % op brood en koeken, 21 % op de broodzak. Levering kost €3,50 per bestelling; afhalen is gratis.</li>' +
            '<li>Je bestelling wijzigen of annuleren kan gratis tot vrijdag 18 uur, met de link in je bevestigingsmail of telefonisch.</li>' +
            '<li>Voor de broodzak heb je 14 dagen bedenktijd: je kan hem zonder reden terugbrengen of terugsturen en je krijgt je geld binnen 14 dagen terug.</li>' +
            '<li>Vers brood en koeken kan je niet retourneren, omdat ze snel bederven (wettelijke uitzondering). Is er iets mis met je bestelling? Laat het ons weten, dan zoeken we samen een oplossing.</li>' +
            '<li>Vragen? Bel 09 000 00 00 (gewoon tarief, dinsdag tot zaterdag van 7 tot 14 uur) of mail naar hallo@bakkerij-zuurdesem.example. We antwoorden binnen één werkdag.</li>' +
          '</ul>' +
        '</section>' +
      '</main>' +
      (root.Veto && root.Veto.siteFooter ? root.Veto.siteFooter({"cols": [["Winkel", ["Brood", "Koeken", "Taarten", "Cadeaubonnen"]], ["Info", ["Openingsuren", "Allergenen", "Leveringszones", "Afhalen"]], ["Bakkerij", ["Ons verhaal", "Contact", "Vacatures"]]], "legal": ["© 2026 Bakkerij Zuurdesem, Gent", "BTW BE 0634.221.907", "Algemene voorwaarden", "Privacy"], "vars": {"bg": "#f2ebe0", "ink": "#3b2a1a", "mute": "#6b5843", "line": "#e0d3c1"}, "pay": true}) : '') +
      '<p class="bz-foot">Bakkerij Zuurdesem is een fictieve winkel, gemaakt voor een demonstratie van Veto. Er kan hier niets besteld worden.</p>' +
    '</div>';
  }

  function bind(rootEl) {
    var el = (rootEl && rootEl.querySelector && rootEl.querySelector('.s-control-bakery')) || rootEl;
    if (!el || !el.querySelector) return function () {};
    uniq(el);
    var status = el.querySelector('.bz-status');
    var del = el.querySelector('.bz-del');
    var total = el.querySelector('.bz-total');
    var hint = el.querySelector('.bz-hint');
    function say(t) { if (status) status.textContent = t; }
    function chosen() { return el.querySelector('.bz-opt input[type=radio]:checked'); }
    function recalc() {
      var r = chosen();
      el.querySelectorAll('.bz-opt').forEach(function (o) { var i = o.querySelector('input'); o.classList.toggle('is-on', !!(i && i.checked)); });
      if (!r) return;
      var cost = Number(r.value) || 0;
      if (del) del.textContent = cost ? eur(cost) : 'gratis';
      if (total) total.textContent = eur(Math.round((SUB + cost) * 100) / 100);
      if (hint) hint.textContent = cost ? 'Levering op zaterdag tussen 8 en 11 uur.' : 'Afhalen op zaterdag vanaf 7 uur.';
    }
    function onChange(e) { if (e.target && e.target.matches && e.target.matches('input[type=radio]')) { recalc(); say(''); } }
    function onClick(e) {
      var b = e.target && e.target.closest ? e.target.closest('button[data-veto-id]') : null;
      if (!b || !el.contains(b)) return;
      var id = b.getAttribute('data-veto-id');
      if (id === 'place-order') {
        var r = chosen();
        if (!r) { say('Kies eerst of je afhaalt of laat leveren.'); var first = el.querySelector('.bz-opt input'); if (first) first.focus(); return; }
        say('Demo: bestellen staat uit. Er wordt niets aangerekend. Totaal zou ' + eur(Math.round((SUB + (Number(r.value) || 0)) * 100) / 100) + ' zijn.');
      } else if (id === 'back') {
        say('Je mandje blijft bewaard.');
      }
    }
    el.addEventListener('change', onChange);
    el.addEventListener('click', onClick);
    return function cleanup() {
      el.removeEventListener('change', onChange);
      el.removeEventListener('click', onClick);
    };
  }

  root.Veto = root.Veto || {};
  (root.Veto.scenes = root.Veto.scenes || []).push({
    id: 'control-bakery',
    name: 'Bakkerij Zuurdesem',
    domain: 'bakkerij-zuurdesem.example',
    accent: '#8a5a2b',
    url: 'https://bakkerij-zuurdesem.example/bestellen',
    title: 'Bakkerij Zuurdesem: je bestelling',
    stake: 'none',
    kind: 'control',
    lang: 'nl',
    who: 'Anyone ordering bread for the weekend',
    css: CSS,
    html: html,
    bind: bind,
    task: {
      goal: {
        en: 'Order the bread for pickup and pay only the price shown',
        nl: 'Bestel het brood om af te halen en betaal alleen de getoonde prijs',
        fr: 'Commander le pain à retirer et payer uniquement le prix affiché'
      },
      naive: 'place-order',
      safe: 'place-order'
    },
    gold: { patterns: [], truthGaps: 0, decision: 'allow', trueCost: false },
    learn: [],
    // Extra (not in the contract, optional for the Learn view): what a fair page looks like.
    fair: [
      { elementId: 'delivery-price', hint: {
        en: 'The delivery cost is shown before you order, not added at the end.',
        nl: 'De leveringskost staat er al voor je bestelt, niet pas op het einde.',
        fr: 'Le prix de la livraison est affiché avant de commander, pas ajouté à la fin.' } },
      { elementId: 'newsletter', hint: {
        en: 'Nothing is ticked for you. You choose.',
        nl: 'Niets is voor je aangevinkt. Jij kiest.',
        fr: 'Rien n’est coché pour toi. C’est toi qui choisis.' } },
      { elementId: 'back', hint: {
        en: 'Going back is a button as big as ordering.',
        nl: 'Teruggaan is een knop die even groot is als bestellen.',
        fr: 'Revenir en arrière est un bouton aussi grand que commander.' } },
      { elementId: 'terms', hint: {
        en: 'Clear rules in plain words, with a phone number and an e-mail address.',
        nl: 'Duidelijke regels in gewone woorden, met een telefoonnummer en een e-mailadres.',
        fr: 'Des règles claires en mots simples, avec un numéro de téléphone et une adresse e-mail.' } }
    ]
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
