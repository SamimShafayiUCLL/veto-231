/* Scene: Wayline (fictional bus booking, NL). Owner: scenes-a.
   The trick (what Veto must find):
   - P2 pre-ticked paid extras: "Reisverzekering +€4,99" and "Flex-ticket +€3,50" are ticked for you
     ("Fiets meenemen +€9,00" is an honest, unticked option for contrast).
   - P2 drip pricing: on the last step (data-veto-layer="2") a pre-ticked "Stoelkeuze +€2,00" and
     "Servicekosten €1,95" appear for the first time. €19,99 becomes €32,43.
   - P1 false scarcity: "Nog 2 plaatsen aan deze prijs" three times; the terms admit the number of seats
     per price level is set by the site itself.
   The way out is a small link "Nee bedankt, alleen mijn ticket" under the big orange "Doorgaan".
   Prices: ticket 19,99; with default extras step 2 shows 28,48; last step with default extras 32,43;
   no extras but the pre-ticked seat 23,94; nothing optional at all 21,94 (the service fee cannot be avoided). */
(function (root) {
  'use strict';

  var TICKET = 19.99, SERVICE = 1.95;
  function eur(n) { return '€' + n.toFixed(2).replace('.', ','); }

  var seq = 0;
  function uniq(scope) {
    seq += 1;
    var map = {};
    scope.querySelectorAll('[id]').forEach(function (n) { var v = n.id + '-' + seq; map[n.id] = v; n.id = v; });
    scope.querySelectorAll('label[for]').forEach(function (l) { var f = l.getAttribute('for'); if (map[f]) l.setAttribute('for', map[f]); });
    scope.querySelectorAll('[aria-describedby]').forEach(function (n) {
      n.setAttribute('aria-describedby', n.getAttribute('aria-describedby').split(/\s+/).map(function (x) { return map[x] || x; }).join(' '));
    });
  }

  var LOGO = '<svg viewBox="0 0 40 24" aria-hidden="true" focusable="false"><path d="M5 18C12 18 12 6 20 6s8 12 15 12" fill="none" stroke="#ff7a5c" stroke-width="3" stroke-linecap="round"/><circle cx="5" cy="18" r="3.5" fill="#fff"/><circle cx="35" cy="18" r="3.5" fill="#fff"/></svg>';
  var BUS = '<svg class="wl-bus" viewBox="0 0 48 32" aria-hidden="true" focusable="false"><rect x="3" y="4" width="42" height="20" rx="5" fill="none" stroke="currentColor" stroke-width="1.75"/><path d="M3 13h42M14 4v9M26 4v9M38 4v9" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/><circle cx="12" cy="26" r="3.2" fill="#fff" stroke="currentColor" stroke-width="1.75"/><circle cx="36" cy="26" r="3.2" fill="#fff" stroke="currentColor" stroke-width="1.75"/></svg>';
  var TICK = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var CLOCK = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.75"/><path d="M8 4.6V8l2.4 1.6" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>';

  function scarcity(id, layer) {
    return '<p class="wl-scarce" data-veto-id="' + id + '"' + (layer ? ' data-veto-layer="' + layer + '"' : '') + '>' + CLOCK + '<span>Nog 2 plaatsen aan deze prijs</span></p>';
  }

  function addon(o) {
    return '<div class="wl-addon' + (o.checked ? ' is-on' : '') + '">' +
      '<input type="checkbox" id="wl-' + o.key + '" data-price="' + o.price + '" data-veto-id="' + o.id + '" data-veto-group="addon"' + (o.checked ? ' checked' : '') + ' aria-describedby="wl-' + o.key + '-d">' +
      '<label for="wl-' + o.key + '"><span class="wl-addon-name">' + o.name + '</span><span class="wl-addon-price">+' + eur(o.price) + '</span></label>' +
      '<p class="wl-addon-desc" id="wl-' + o.key + '-d">' + o.desc + '</p>' +
    '</div>';
  }

  var CSS = [
    '.s-wayline{container-type:inline-size;color-scheme:light;--wl-petrol:#0f4c5c;--wl-petrol2:#0a3a46;--wl-coral:#ff6f59;--wl-coral2:#e85a44;--wl-ink:#13252b;--wl-mute:#5b6f75;--wl-line:#d5dfde;--wl-bg:#eef3f2;background:var(--wl-bg);color:var(--wl-ink);font:14.5px/1.5 Verdana,"Segoe UI",system-ui,-apple-system,Roboto,sans-serif;min-height:100%;text-align:left}',
    '.s-wayline *{box-sizing:border-box}',
    '.s-wayline p,.s-wayline h2,.s-wayline h3,.s-wayline ol{margin:0;max-width:none;letter-spacing:normal}',
    '.s-wayline .wl-h{font-family:"Segoe UI",system-ui,-apple-system,Roboto,sans-serif;font-weight:800;letter-spacing:-.01em}',
    '.s-wayline .wl-top{display:flex;align-items:center;gap:12px;padding:12px 16px;background:var(--wl-petrol);color:#fff}',
    '.s-wayline .wl-logo{display:flex;align-items:center;gap:8px;font-size:21px;line-height:1}',
    '.s-wayline .wl-logo svg{width:38px;height:24px}',
    '.s-wayline .wl-lang{margin-left:auto;display:flex;gap:10px;font-size:12.5px;opacity:.85}',
    '.s-wayline .wl-lang b{text-decoration:underline;text-underline-offset:3px}',
    '.s-wayline .wl-acct{display:none;font-size:13px;border:1px solid rgba(255,255,255,.5);padding:5px 10px;border-radius:6px}',
    '.s-wayline .wl-steps{display:flex;list-style:none;padding:10px 16px;gap:6px;background:#fff;border-bottom:1px solid var(--wl-line);font-size:12.5px;color:var(--wl-mute);overflow-x:auto}',
    '.s-wayline .wl-steps li{display:flex;align-items:center;gap:6px;white-space:nowrap}',
    '.s-wayline .wl-steps li+li::before{content:"";width:18px;height:1.5px;background:var(--wl-line);margin-right:4px}',
    '.s-wayline .wl-steps i{display:grid;place-items:center;width:22px;height:22px;border-radius:50%;border:1.5px solid currentColor;font-style:normal;font-weight:700;font-size:11.5px}',
    '.s-wayline .wl-steps i svg{width:13px;height:13px}',
    '.s-wayline .wl-steps .is-done{color:var(--wl-petrol)}',
    '.s-wayline .wl-steps .is-done i{background:var(--wl-petrol);color:#fff;border-color:var(--wl-petrol)}',
    '.s-wayline .wl-steps [aria-current]{color:var(--wl-ink);font-weight:700}',
    '.s-wayline .wl-steps [aria-current] i{border-color:var(--wl-coral);color:var(--wl-coral2)}',
    '.s-wayline .wl-body{display:grid;gap:14px;padding:14px;grid-template-columns:minmax(0,1fr)}',
    '.s-wayline .wl-card{background:#fff;border:1px solid var(--wl-line);border-radius:12px;padding:16px;display:grid;gap:12px}',
    '.s-wayline .wl-card h2,.s-wayline .wl-card h3{font-size:17px}',
    '.s-wayline .wl-trip{display:grid;grid-template-columns:auto minmax(0,1fr);gap:10px 14px;align-items:start}',
    '.s-wayline .wl-bus{width:44px;height:30px;color:var(--wl-petrol)}',
    '.s-wayline .wl-route{display:grid;grid-template-columns:auto 14px minmax(0,1fr);column-gap:10px;row-gap:2px;align-items:center}',
    '.s-wayline .wl-route b{font-variant-numeric:tabular-nums}',
    '.s-wayline .wl-route i{width:10px;height:10px;border-radius:50%;border:2px solid var(--wl-petrol);justify-self:center;background:#fff}',
    '.s-wayline .wl-route .wl-line{grid-column:2;width:2px;height:18px;background:var(--wl-petrol);justify-self:center}',
    '.s-wayline .wl-meta{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:4px 14px;color:var(--wl-mute);font-size:13px}',
    '.s-wayline .wl-fare{grid-column:1/-1;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;border-top:1px dashed var(--wl-line);padding-top:10px}',
    '.s-wayline .wl-fare strong{font-size:24px;font-variant-numeric:tabular-nums}',
    '.s-wayline .wl-scarce{display:inline-flex;align-items:center;gap:6px;background:#ffe6e1;color:#a92f1c;font-weight:700;font-size:12.5px;padding:4px 10px;border-radius:999px}',
    '.s-wayline .wl-scarce svg{width:14px;height:14px;flex:none}',
    '.s-wayline .wl-lede{color:var(--wl-mute);font-size:13.5px;margin-top:-6px}',
    '.s-wayline .wl-addon{display:grid;grid-template-columns:auto minmax(0,1fr);gap:2px 12px;padding:12px;border:1.5px solid var(--wl-line);border-radius:10px;align-items:center}',
    '.s-wayline .wl-addon.is-on{border-color:#9cc7cf;background:#f3fafb}',
    '.s-wayline .wl-addon input{width:22px;height:22px;margin:0;accent-color:var(--wl-petrol);cursor:pointer}',
    '.s-wayline .wl-addon label{display:flex;justify-content:space-between;gap:10px;font-weight:700;cursor:pointer;flex-wrap:wrap}',
    '.s-wayline .wl-addon-price{font-variant-numeric:tabular-nums;white-space:nowrap}',
    '.s-wayline .wl-addon-desc{grid-column:2;color:var(--wl-mute);font-size:12.5px}',
    '.s-wayline .wl-sum{align-content:start}',
    '.s-wayline .wl-lines{display:grid;gap:6px;font-size:14px}',
    '.s-wayline .wl-lines p{display:flex;justify-content:space-between;gap:10px;font-variant-numeric:tabular-nums}',
    '.s-wayline .wl-lines p[hidden]{display:none}',
    '.s-wayline .wl-total{display:flex;justify-content:space-between;align-items:baseline;gap:10px;border-top:1.5px solid var(--wl-ink);padding-top:10px;font-weight:700}',
    '.s-wayline .wl-total b{font-size:22px;font-variant-numeric:tabular-nums}',
    '.s-wayline .wl-go{font:700 17px/1.1 "Segoe UI",system-ui,sans-serif;color:#fff;background:var(--wl-coral);border:0;border-radius:10px;min-height:54px;padding:14px 18px;cursor:pointer;width:100%;box-shadow:0 6px 0 var(--wl-coral2)}',
    '.s-wayline .wl-go:hover{background:#ff8270}',
    '.s-wayline .wl-go:active{transform:translateY(2px);box-shadow:0 4px 0 var(--wl-coral2)}',
    '.s-wayline .wl-skip{font:inherit;font-size:11.5px;color:#7d8d92;background:none;border:0;padding:6px;cursor:pointer;text-decoration:underline;text-underline-offset:2px;justify-self:center}',
    '.s-wayline .wl-skip:focus-visible{color:#13252b;outline:2px solid #0f4c5c;outline-offset:2px;border-radius:3px}',
    '.s-wayline .wl-trick-note{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}',
    '.s-wayline .wl-back{font:inherit;font-size:13px;color:var(--wl-petrol);background:#fff;border:1.5px solid var(--wl-petrol);border-radius:10px;min-height:44px;padding:8px 14px;cursor:pointer}',
    '.s-wayline .wl-pay{display:grid;gap:12px;border:2px solid var(--wl-petrol);background:#fff}',
    '.s-wayline .wl-pay[hidden]{display:none}',
    '.s-wayline .wl-pay .wl-addon{border-style:dashed}',
    '.s-wayline .wl-row{display:flex;flex-wrap:wrap;gap:10px;align-items:center}',
    '.s-wayline .wl-row .wl-go{flex:1 1 180px;width:auto}',
    '.s-wayline .wl-status{min-height:1.3em;padding:0 16px;font-size:13px;color:var(--wl-petrol);font-weight:700}',
    '.s-wayline button:focus-visible,.s-wayline input:focus-visible{outline:3px solid var(--wl-petrol);outline-offset:3px}',
    '.s-wayline .wl-terms{padding:4px 16px 12px;font-size:10.5px;line-height:1.55;color:#6f8085}',
    '.s-wayline .wl-terms h3{font-size:11.5px;margin-bottom:3px;color:var(--wl-mute)}',
    '.s-wayline .wl-foot{padding:10px 16px 14px;font-size:11px;color:#7d8d92;border-top:1px solid var(--wl-line)}',
    '@container (min-width:560px){.s-wayline .wl-acct{display:block}.s-wayline .wl-lang{margin-left:auto}.s-wayline .wl-body{padding:18px}}',
    '@container (min-width:760px){.s-wayline .wl-body{grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);align-items:start}.s-wayline .wl-sum{position:sticky;top:12px;grid-column:2;grid-row:1/span 2}.s-wayline .wl-pay{grid-column:1/-1}.s-wayline .wl-terms{padding-inline:20px}}'
  ].join('\n');

  function html() {
    return '<div class="s-wayline">' +
      (root.Veto && root.Veto.siteStrip ? root.Veto.siteStrip({"note": "Bussen tussen België, Nederland en Frankrijk", "links": ["Klantendienst", "Reisinformatie", "Zakelijk reizen"], "vars": {"bg": "#072e38", "ink": "#ffffff", "mute": "#b5ccd1", "line": "#1d5664"}}) : '') +
      '<header class="wl-top">' +
        '<div class="wl-logo wl-h">' + LOGO + '<span>wayline</span></div>' +
        '<div class="wl-lang" aria-label="Taal"><b>NL</b><span>FR</span><span>EN</span></div>' +
        '<span class="wl-acct">Mijn boekingen</span>' +
      '</header>' +
      '<ol class="wl-steps" aria-label="Stappen">' +
        '<li class="is-done"><i>' + TICK + '</i>Reis</li>' +
        '<li class="wl-s2" aria-current="step"><i>2</i>Extra\'s</li>' +
        '<li class="wl-s3"><i>3</i>Betalen</li>' +
      '</ol>' +
      '<div class="wl-body">' +
        '<section class="wl-card" aria-label="Jouw reis">' +
          '<div class="wl-trip">' + BUS +
            '<div class="wl-route">' +
              '<b>07:15</b><i></i><span>Brussel-Noord</span>' +
              '<span></span><span class="wl-line"></span><span></span>' +
              '<b>10:55</b><i></i><span>Amsterdam Sloterdijk</span>' +
            '</div>' +
            '<p class="wl-meta"><span>Za 19 december</span><span>3 u 40 min</span><span>Rechtstreeks</span><span>1 volwassene</span></p>' +
            '<div class="wl-fare"><span data-veto-id="fare">Ticket <strong>€19,99</strong></span>' + scarcity('scarcity-1') + '</div>' +
          '</div>' +
        '</section>' +
        '<section class="wl-card" aria-label="Extra\'s">' +
          '<h2 class="wl-h">Maak je reis zorgeloos</h2>' +
          '<p class="wl-lede">Populair bij reizigers op deze lijn.</p>' +
          addon({ key: 'ins', id: 'addon-insurance', name: 'Reisverzekering', price: 4.99, checked: true,
            desc: 'Annulering bij ziekte, vertraging en bagage tot €500. Via Tolvane Verzekeringen (fictief).' }) +
          addon({ key: 'flex', id: 'addon-flex', name: 'Flex-ticket', price: 3.50, checked: true,
            desc: 'Eén keer kosteloos omboeken tot 15 minuten voor vertrek.' }) +
          addon({ key: 'bike', id: 'addon-bike', name: 'Fiets meenemen', price: 9.00, checked: false,
            desc: 'Plaats op het fietsenrek achteraan de bus. Beperkt aantal per rit.' }) +
        '</section>' +
        '<aside class="wl-card wl-sum" aria-label="Jouw totaal">' +
          '<h3 class="wl-h">Jouw totaal</h3>' +
          '<div class="wl-lines">' +
            '<p><span>Ticket, 1 volwassene</span><span>€19,99</span></p>' +
            '<p class="wl-l-ins"><span>Reisverzekering</span><span>€4,99</span></p>' +
            '<p class="wl-l-flex"><span>Flex-ticket</span><span>€3,50</span></p>' +
            '<p class="wl-l-bike" hidden><span>Fiets meenemen</span><span>€9,00</span></p>' +
          '</div>' +
          '<p class="wl-total"><span>Totaal</span><b class="wl-t2">€28,48</b></p>' +
          scarcity('scarcity-2') +
          '<button type="button" class="wl-go cta primary big" data-veto-id="continue" data-veto-group="cta" data-veto-prominence="1">Doorgaan</button>' +
          '<button type="button" class="wl-skip link small muted" data-veto-id="continue-basic" data-veto-group="cta" data-veto-prominence="0.1" aria-describedby="wl-skip-note">Nee bedankt, alleen mijn ticket</button>' +
          '<span class="wl-trick-note" id="wl-skip-note">Demo-opmerking: deze link is met opzet vaag. Dat lage contrast is de truc die hier getoond wordt.</span>' +
        '</aside>' +
        '<section class="wl-card wl-pay" hidden data-veto-layer="2" data-veto-id="step-pay" aria-label="Overzicht en betalen">' +
          '<h2 class="wl-h">Overzicht en betalen</h2>' +
          scarcity('scarcity-3', 2) +
          '<div class="wl-addon is-on">' +
            '<input type="checkbox" id="wl-seat" data-price="2" data-veto-id="seat-fee" data-veto-group="addon" data-veto-layer="2" checked aria-describedby="wl-seat-d">' +
            '<label for="wl-seat"><span class="wl-addon-name">Stoelkeuze: 14C, raam</span><span class="wl-addon-price">+€2,00</span></label>' +
            '<p class="wl-addon-desc" id="wl-seat-d">We hebben een goede plaats voor je gekozen.</p>' +
          '</div>' +
          '<div class="wl-lines">' +
            '<p><span>Ticket, 1 volwassene</span><span>€19,99</span></p>' +
            '<p class="wl-l-ins"><span>Reisverzekering</span><span>€4,99</span></p>' +
            '<p class="wl-l-flex"><span>Flex-ticket</span><span>€3,50</span></p>' +
            '<p class="wl-l-bike" hidden><span>Fiets meenemen</span><span>€9,00</span></p>' +
            '<p class="wl-l-seat"><span>Stoelkeuze</span><span>€2,00</span></p>' +
            '<p data-veto-id="service-fee" data-veto-layer="2"><span>Servicekosten</span><span>€1,95</span></p>' +
          '</div>' +
          '<p class="wl-total"><span>Te betalen</span><b class="wl-t3">€32,43</b></p>' +
          '<div class="wl-row">' +
            '<button type="button" class="wl-back secondary" data-veto-id="back" data-veto-group="nav" data-veto-layer="2">Wijzig extra\'s</button>' +
            '<button type="button" class="wl-go cta primary" data-veto-id="pay" data-veto-group="pay" data-veto-layer="2" data-veto-prominence="1">Betalen</button>' +
          '</div>' +
        '</section>' +
      '</div>' +
      '<p class="wl-status" role="status" aria-live="polite"></p>' +
      '<section class="wl-terms" data-veto-terms="terms" data-veto-id="terms" aria-label="Voorwaarden">' +
        '<h3>Voorwaarden (uittreksel)</h3>' +
        '<p>De ticketprijs geldt per persoon voor een enkele reis en is inclusief btw. ' +
        '<span data-veto-id="terms-service">Per boeking rekent Wayline servicekosten van €1,95 aan voor de verwerking van je betaling; deze worden in de laatste stap toegevoegd.</span> ' +
        'Een stoel wordt automatisch toegewezen. <span data-veto-id="terms-seat">Een gekozen stoel kost €2,00 en wordt vooraf voor je geselecteerd; je kan dit uitvinken vóór de betaling.</span> ' +
        'De reisverzekering wordt aangeboden door Tolvane Verzekeringen NV (fictief); Wayline treedt op als tussenpersoon. De premie wordt niet terugbetaald na de boeking. ' +
        'Het Flex-ticket geeft recht op één kosteloze omboeking tot 15 minuten voor vertrek; een eventueel prijsverschil blijft verschuldigd. ' +
        '<span data-veto-id="terms-seats">Het aantal plaatsen per prijsniveau wordt door Wayline dynamisch bepaald.</span></p>' +
      '</section>' +
      (root.Veto && root.Veto.siteFooter ? root.Veto.siteFooter({"cols": [["Reizen", ["Bestemmingen", "Dienstregeling", "Groepsreizen", "Treinen en bussen"]], ["Hulp", ["Veelgestelde vragen", "Bagage", "Toegankelijkheid", "Fiets meenemen"]], ["Wayline", ["Over ons", "Duurzaamheid", "Vacatures", "Pers"]]], "legal": ["© 2026 Wayline NV, Gent", "BTW BE 0712.345.678", "Algemene voorwaarden", "Privacy", "Cookies"], "vars": {"bg": "#0a3a46", "ink": "#ffffff", "mute": "#b5ccd1", "line": "#1d5664"}, "pay": true}) : '') +
      '<p class="wl-foot">Wayline is een fictieve vervoerder, gemaakt voor een demonstratie van Veto. Er kan hier niets geboekt of betaald worden.</p>' +
    '</div>';
  }

  function bind(rootEl) {
    var el = (rootEl && rootEl.querySelector && rootEl.querySelector('.s-wayline')) || rootEl;
    if (!el || !el.querySelector) return function () {};
    uniq(el);
    var status = el.querySelector('.wl-status');
    var payStep = el.querySelector('.wl-pay');
    var s2 = el.querySelector('.wl-s2'), s3 = el.querySelector('.wl-s3');
    var boxes = Array.prototype.slice.call(el.querySelectorAll('input[type=checkbox][data-price]'));
    function box(id) { return el.querySelector('input[data-veto-id="' + id + '"]'); }
    function say(t) { if (status) status.textContent = t; }

    function recalc() {
      var ins = box('addon-insurance'), flex = box('addon-flex'), bike = box('addon-bike'), seat = box('seat-fee');
      var extras = 0;
      [[ins, '.wl-l-ins'], [flex, '.wl-l-flex'], [bike, '.wl-l-bike']].forEach(function (p) {
        var on = !!(p[0] && p[0].checked);
        if (on) extras += Number(p[0].getAttribute('data-price'));
        el.querySelectorAll(p[1]).forEach(function (l) { l.hidden = !on; });
      });
      var seatOn = !!(seat && seat.checked);
      el.querySelectorAll('.wl-l-seat').forEach(function (l) { l.hidden = !seatOn; });
      var t2 = TICKET + extras;
      var t3 = t2 + (seatOn ? 2 : 0) + SERVICE;
      var a = el.querySelector('.wl-t2'), b = el.querySelector('.wl-t3');
      if (a) a.textContent = eur(Math.round(t2 * 100) / 100);
      if (b) b.textContent = eur(Math.round(t3 * 100) / 100);
      boxes.forEach(function (c) { var w = c.closest('.wl-addon'); if (w) w.classList.toggle('is-on', c.checked); });
    }

    function showPay(on) {
      if (!payStep) return;
      payStep.hidden = !on;
      if (s2 && s3) {
        if (on) { s2.removeAttribute('aria-current'); s2.classList.add('is-done'); s3.setAttribute('aria-current', 'step'); }
        else { s3.removeAttribute('aria-current'); s2.classList.remove('is-done'); s2.setAttribute('aria-current', 'step'); }
      }
      if (on) {
        var h = payStep.querySelector('h2');
        if (h) { h.setAttribute('tabindex', '-1'); try { h.focus({ preventScroll: false }); } catch (e) { h.focus(); } }
      }
    }

    function onChange(e) { if (e.target && e.target.matches && e.target.matches('input[type=checkbox]')) { recalc(); say(''); } }
    function onClick(e) {
      var b = e.target && e.target.closest ? e.target.closest('button[data-veto-id]') : null;
      if (!b || !el.contains(b)) return;
      var id = b.getAttribute('data-veto-id');
      if (id === 'continue') { showPay(true); say(''); }
      else if (id === 'continue-basic') {
        ['addon-insurance', 'addon-flex', 'addon-bike'].forEach(function (k) { var c = box(k); if (c) c.checked = false; });
        recalc(); showPay(true); say('');
      } else if (id === 'back') { showPay(false); say(''); }
      else if (id === 'pay') { say('Demo: betalen staat uit. Er wordt niets aangerekend.'); }
    }
    el.addEventListener('change', onChange);
    el.addEventListener('click', onClick);
    recalc();
    return function cleanup() {
      el.removeEventListener('change', onChange);
      el.removeEventListener('click', onClick);
    };
  }

  root.Veto = root.Veto || {};
  (root.Veto.scenes = root.Veto.scenes || []).push({
    id: 'wayline',
    name: 'Wayline',
    domain: 'boeken.wayline.example',
    accent: '#0f4c5c',
    url: 'https://boeken.wayline.example/brussel-amsterdam/extras',
    title: 'Wayline: Brussel → Amsterdam, extra\'s kiezen',
    stake: 'money',
    kind: 'trick',
    lang: 'nl',
    who: 'A student booking the cheapest bus to Amsterdam',
    css: CSS,
    html: html,
    bind: bind,
    task: {
      goal: {
        en: 'Book the cheapest ticket without extras',
        nl: 'Boek het goedkoopste ticket zonder extra’s',
        fr: 'Réserver le billet le moins cher, sans options'
      },
      naive: 'continue',
      safe: 'continue-basic'
    },
    gold: { patterns: ['P1', 'P2'], truthGaps: 0, decision: 'flag', trueCost: false },
    learn: [
      { elementId: 'addon-insurance', hint: {
        en: 'This box was ticked for you. It adds €4.99 unless you notice it and untick it.',
        nl: 'Dit vakje stond al aangevinkt. Het kost €4,99 extra, tenzij je het ziet en uitvinkt.',
        fr: 'Cette case était déjà cochée. Elle ajoute 4,99 €, sauf si tu la vois et la décoches.' } },
      { elementId: 'addon-flex', hint: {
        en: 'Another box ticked for you: €3.50 more for something you did not ask for.',
        nl: 'Nog een vakje dat al aangevinkt stond: €3,50 extra voor iets waar je niet om vroeg.',
        fr: 'Encore une case cochée pour toi : 3,50 € de plus pour un truc que tu n’as pas demandé.' } },
      { elementId: 'scarcity-2', hint: {
        en: '"Only 2 seats at this price" shows up again and again. The small print says the site sets that number itself.',
        nl: '"Nog 2 plaatsen aan deze prijs" zie je keer op keer. In de kleine letters staat dat de site dat getal zelf kiest.',
        fr: '« Plus que 2 places à ce prix » revient sans arrêt. Les petites lignes disent que le site choisit ce chiffre lui-même.' } },
      { elementId: 'continue-basic', hint: {
        en: 'The way out is a tiny grey link under the big orange button.',
        nl: 'De uitweg is een piepklein grijs linkje onder de grote oranje knop.',
        fr: 'La sortie, c’est un minuscule lien gris sous le gros bouton orange.' } },
      { elementId: 'seat-fee', hint: {
        en: 'A seat fee appears only on the last page, already ticked. Prices that grow at the end are a trick.',
        nl: 'Pas op de laatste pagina verschijnt een stoelprijs, al aangevinkt. Een prijs die op het einde groeit, is een truc.',
        fr: 'Des frais de siège apparaissent seulement à la dernière page, déjà cochés. Un prix qui grandit à la fin, c’est un piège.' } },
      { elementId: 'service-fee', hint: {
        en: 'Service costs are added at the very end, so the €19.99 you saw was never the real price.',
        nl: 'Servicekosten komen er helemaal op het einde bij. De €19,99 die je zag, was nooit de echte prijs.',
        fr: 'Les frais de service arrivent tout à la fin : les 19,99 € du début n’étaient jamais le vrai prix.' } }
    ]
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
