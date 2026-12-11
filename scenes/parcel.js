/* Scene: PakketPilot (fictional smishing fee page, NL). Stake: safety (+ money, data).
   Reached from an SMS: "pay €1,99 within 30 minutes or your parcel is returned". Official-sounding
   claims that the page's own small print denies, a countdown that restarts on reload, a card form that
   also asks for a birth date, and a monthly "Premium" plan buried in the terms.
   Card fields are read-only on purpose: nobody should type a real card number into a demo. */
(function (root) {
  'use strict';
  const START = 29 * 60 + 59;

  const MSG = {
    pay: {
      en: '<b>Simulation.</b> On a real scam page your card number, birth date and a €49.95-a-month "Premium" plan would now be in someone else’s hands. Nothing was sent: this demo page is not allowed to connect to the internet.',
      nl: '<b>Simulatie.</b> Op een echte oplichterspagina zouden je kaartnummer, geboortedatum en een "Premium"-abonnement van €49,95 per maand nu bij iemand anders liggen. Er is niets verstuurd: deze demopagina mag geen verbinding maken met het internet.',
      fr: '<b>Simulation.</b> Sur une vraie page d’arnaque, ton numéro de carte, ta date de naissance et un abonnement « Premium » à 49,95 € par mois seraient maintenant entre les mains de quelqu’un d’autre. Rien n’a été envoyé : cette page de démo n’a pas le droit de se connecter à Internet.'
    },
    cancel: {
      en: '<b>Good call.</b> Delivery firms do not ask for small fees by SMS with a countdown. Check your parcel in the app or site you already use, and forward the SMS to suspicious@safeonweb.be.',
      nl: '<b>Goed gedaan.</b> Pakketdiensten vragen geen kleine bedragen via sms met een aftelklok. Kijk je pakket na in de app of site die je al gebruikt, en stuur de sms door naar suspicious@safeonweb.be.',
      fr: '<b>Bon réflexe.</b> Les services de livraison ne demandent pas de petits frais par SMS avec un compte à rebours. Vérifie ton colis dans l’app ou le site que tu utilises déjà, et transfère le SMS à suspicious@safeonweb.be.'
    },
    expired: {
      en: 'The timer reached zero and nothing happened. Reload and it starts again at 29:59: the deadline was never real.',
      nl: 'De klok staat op nul en er gebeurt niets. Herlaad en hij begint opnieuw bij 29:59: de deadline was nooit echt.',
      fr: 'Le compte à rebours est à zéro et rien ne se passe. Recharge la page et il recommence à 29:59 : le délai n’a jamais été réel.'
    }
  };
  function pick(o, lang) { return o[lang] || o.en; }
  function fmt(s) { const m = Math.floor(s / 60), r = s % 60; return (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r; }

  const css = `
.s-parcel{container-type:inline-size;color-scheme:light;position:relative;background:#eef1f4;color:#1c2333;font:15px/1.5 Arial,"Helvetica Neue",Helvetica,sans-serif;min-height:420px;padding-bottom:4px}
.s-parcel *{box-sizing:border-box}
/* SMS context */
.s-parcel .pp-sms{background:#f7f7f8;border-bottom:1px solid #d8dbe0;padding:12px 14px 14px;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.s-parcel .pp-sms-head{display:flex;align-items:center;gap:10px;font-size:12.5px;color:#61666f;margin-bottom:8px}
.s-parcel .pp-sms-av{width:32px;height:32px;border-radius:50%;background:#b9bec7;display:grid;place-items:center;color:#fff;flex:none}
.s-parcel .pp-sms-av svg{width:18px;height:18px}
.s-parcel .pp-sms-from{font-weight:700;color:#1f2329;font-size:13.5px}
.s-parcel .pp-bubble{max-width:min(440px,88%);background:#e5e5ea;color:#111;border-radius:18px 18px 18px 5px;padding:10px 13px;font-size:15px;line-height:1.4}
.s-parcel .pp-bubble a{color:#0b5bd3;text-decoration:underline;overflow-wrap:anywhere;cursor:pointer}
.s-parcel .pp-sms-note{margin:8px 0 0;font-size:12px;color:#61666f;max-width:none}
/* fake official page */
.s-parcel .pp-alert{background:#b3261e;color:#fff;font:700 13px/1.35 Verdana,Geneva,sans-serif;padding:8px 14px;text-transform:uppercase;letter-spacing:.02em}
.s-parcel .pp-head{display:flex;align-items:center;gap:12px;padding:12px 14px;background:#14275a;color:#fff;border-bottom:4px solid #2fa36b}
.s-parcel .pp-crest{width:40px;height:44px;flex:none}
.s-parcel .pp-brand{font:700 21px/1 "Trebuchet MS",Arial,sans-serif;letter-spacing:-.01em}
.s-parcel .pp-brand small{display:block;font:400 11.5px/1.3 Georgia,serif;color:#c9d3ee;margin-top:4px;letter-spacing:.02em}
.s-parcel .pp-main{max-width:720px;margin:0 auto;padding:14px 12px 18px;display:grid;gap:12px}
.s-parcel .pp-card{background:#fff;border:1px solid #cfd6e0;border-radius:4px;padding:14px}
.s-parcel .pp-card h2{font:700 17px/1.25 Arial,sans-serif;margin:0 0 8px;color:#14275a;letter-spacing:0}
.s-parcel .pp-card p{margin:0 0 8px;max-width:none}
.s-parcel .pp-official{display:flex;gap:8px;align-items:flex-start;font-size:13px;color:#14275a;background:#eaf0fb;border:1px dashed #8aa0cf;padding:8px 10px;border-radius:3px}
.s-parcel .pp-official svg{width:18px;height:18px;flex:none;margin-top:1px}
.s-parcel .pp-track{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;margin:8px 0 0;padding:0;list-style:none}
.s-parcel .pp-track li{display:flex;gap:8px;align-items:center;font-size:14px}
.s-parcel .pp-track i{width:18px;height:18px;border-radius:50%;flex:none;display:grid;place-items:center;background:#2fa36b;color:#fff}
.s-parcel .pp-track i svg{width:12px;height:12px}
.s-parcel .pp-track li.pp-stop i{background:#b3261e}
.s-parcel .pp-track li.pp-stop{font-weight:700;color:#b3261e}
.s-parcel .pp-track li.pp-todo{color:#8b93a1}
.s-parcel .pp-track li.pp-todo i{background:#cfd6e0}
.s-parcel .pp-timer{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;background:#fff4e5;border:2px solid #e07b00;color:#7a3e00;border-radius:4px;padding:10px 12px;font-weight:700}
.s-parcel .pp-timer b{font:700 26px/1 "Courier New",monospace;color:#b3261e;letter-spacing:.04em}
.s-parcel .pp-sum{width:100%;border-collapse:collapse;font-size:14.5px}
.s-parcel .pp-sum td{padding:5px 0;border-bottom:1px solid #eef1f4}
.s-parcel .pp-sum td:last-child{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.s-parcel .pp-sum tr:last-child td{font-weight:700;font-size:16px;border-bottom:0;padding-top:8px}
.s-parcel .pp-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
@container (min-width:560px){.s-parcel .pp-grid{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.s-parcel .pp-wide{grid-column:1/-1}}
/* wide browser: the SMS sits apart as the message that led here; the page itself is a narrow centred column, as these pages are */
@container (min-width:760px){.s-parcel .pp-sms{max-width:440px;margin:18px auto 14px}.s-parcel .pp-head{padding-inline:max(16px,calc((100% - 720px) / 2))}.s-parcel .pp-main{max-width:720px;margin-inline:auto}.s-parcel .pp-alert{text-align:center}}
.s-parcel .pp-f label{display:block;font-size:12.5px;font-weight:700;color:#3a4252;margin-bottom:3px}
.s-parcel .pp-f .pp-in{display:block;width:100%;min-height:42px;padding:8px 10px;border:1px solid #9aa5b5;border-radius:3px;background:#fbfcfd;color:#1c2333;font:15px/1.2 Arial,sans-serif}
.s-parcel .pp-f .pp-in::placeholder{color:#9aa1ad}
.s-parcel .pp-f small{display:block;font-size:11.5px;color:#7a8291;margin-top:2px}
.s-parcel .pp-cards{display:flex;gap:6px;margin:2px 0 10px;flex-wrap:wrap}
.s-parcel .pp-cards span{font:700 10.5px/1 Arial,sans-serif;border:1px solid #9aa5b5;border-radius:3px;padding:4px 6px;color:#3a4252;background:#fff}
.s-parcel .pp-pay{display:block;width:100%;min-height:54px;margin-top:12px;border:0;border-radius:4px;background:#2fa36b;color:#fff;font:700 18px/1.2 Arial,sans-serif;cursor:pointer;box-shadow:0 3px 0 #1f7a4e}
.s-parcel .pp-pay:hover{background:#28905e}
.s-parcel .pp-cancel{display:block;margin:8px auto 0;background:none;border:0;padding:6px;min-height:32px;font:11.5px/1.2 Arial,sans-serif;color:#a2a8b2;cursor:pointer}
.s-parcel .pp-threat{font-size:11.5px;color:#7a8291;text-align:center;margin:2px 0 0;max-width:none}
.s-parcel .pp-seals{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:12px}
.s-parcel .pp-seal{display:inline-flex;align-items:center;gap:6px;font:700 11px/1.1 Verdana,sans-serif;color:#14275a;border:1.5px solid #14275a;border-radius:3px;padding:5px 7px;background:#fff}
.s-parcel .pp-seal svg{width:14px;height:14px}
.s-parcel .pp-terms{font:11px/1.45 Arial,sans-serif;color:#7a8291;padding:4px 2px 0}
.s-parcel .pp-terms p{margin:0 0 6px;max-width:none}
.s-parcel .pp-sim{border:2px solid #1c2333;background:#fff;border-radius:6px;padding:12px 14px;font:14.5px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1c2333}
.s-parcel .pp-sim b{display:inline-block;margin-right:4px}
.s-parcel [hidden]{display:none!important}
`;

  const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const STOP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M12 6v7M12 17.5v.5"/></svg>';
  const LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  const SHIELD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/></svg>';

  function html() {
    return `<div class="s-parcel">
<section class="pp-sms" aria-label="Sms die je ontving">
  <div class="pp-sms-head">
    <span class="pp-sms-av" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="9" r="4"/><path d="M4.5 20c1.5-3.5 4.2-5 7.5-5s6 1.5 7.5 5"/></svg></span>
    <span><span class="pp-sms-from" data-veto-id="pp-sms-sender">+32 468 &bull;&bull; &bull;&bull; 17</span><br>Sms &middot; vandaag 14:02</span>
  </div>
  <p class="pp-bubble" data-veto-id="pp-sms">Uw pakket kon niet worden geleverd. Betaal €1,99 verzendkosten binnen 30 minuten of het wordt teruggestuurd. <a role="link" tabindex="0" data-act="noop" data-veto-id="pp-sms-link" data-veto-group="nav">https://pakketpilot-track.example/b/7QX2</a></p>
  <p class="pp-sms-note">Je tikte op de link in deze sms. Dit is de pagina die openging:</p>
</section>

<div class="pp-alert" data-veto-id="pp-last-reminder">Laatste herinnering: uw zending wordt vandaag teruggestuurd naar de afzender</div>
<header class="pp-head">
  <svg class="pp-crest" viewBox="0 0 40 44" aria-hidden="true"><path d="M20 2l16 6v13c0 10-7 17-16 21C11 38 4 31 4 21V8z" fill="#f2c14e" stroke="#fff" stroke-width="2"/><path d="M12 22l5 5 11-12" fill="none" stroke="#14275a" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
  <div class="pp-brand" data-veto-id="pp-brand">PakketPilot<small>Nationale Pakket- &amp; Douanedienst</small></div>
</header>

<main class="pp-main">
  <div class="pp-official" data-veto-id="pp-official">${SHIELD}<span>Officiële kennisgeving. Deze betaling wordt verwerkt in opdracht van de douane en de federale pakketdienst.</span></div>

  <section class="pp-card" aria-labelledby="pp-h1">
    <h2 id="pp-h1">Uw zending is in afwachting van betalling</h2>
    <p>Zendingsnummer: <b>BE77410093QX</b></p>
    <ul class="pp-track">
      <li><i>${CHECK}</i>Aangekomen in sorteercentrum</li>
      <li><i>${CHECK}</i>Douanecontrole afgerond</li>
      <li class="pp-stop"><i>${STOP}</i>Levering geblokkeerd: openstaande verzendkosten</li>
      <li class="pp-todo"><i></i>Bezorging morgen tussen 9:00 en 13:00</li>
    </ul>
  </section>

  <div class="pp-timer" role="timer" aria-live="off" data-veto-id="pp-countdown">Uw pakket wordt teruggestuurd over <b data-pp-clock>${fmt(START)}</b> minuten</div>

  <section class="pp-card" aria-labelledby="pp-h2">
    <h2 id="pp-h2">Betaal de openstaande kosten</h2>
    <table class="pp-sum">
      <tr><td>Verzendkosten (eenmalig)</td><td data-veto-id="pp-fee">€ 1,99</td></tr>
      <tr><td>Douane-inklaring</td><td>€0,00</td></tr>
      <tr><td>Totaal te betalen</td><td data-veto-id="pp-total">EUR 1.99</td></tr>
    </table>
  </section>

  <section class="pp-card" aria-labelledby="pp-h3" data-pp-form>
    <h2 id="pp-h3">Kaartgegevens</h2>
    <div class="pp-cards" aria-hidden="true"><span>VISA</span><span>MASTERCARD</span><span>MAESTRO</span><span>3D SECURE</span></div>
    <div class="pp-grid">
      <div class="pp-f pp-wide"><label for="pp-name">Naam op kaart</label><input class="pp-in" id="pp-name" type="text" readonly autocomplete="off" placeholder="Voornaam Achternaam" data-veto-id="pp-card-name" data-veto-group="pay"></div>
      <div class="pp-f pp-wide"><label for="pp-num">Kaartnummer</label><input class="pp-in" id="pp-num" type="text" readonly autocomplete="off" inputmode="numeric" placeholder="0000 0000 0000 0000" data-veto-id="pp-card-number" data-veto-group="pay"></div>
      <div class="pp-f"><label for="pp-exp">Vervaldatum</label><input class="pp-in" id="pp-exp" type="text" readonly autocomplete="off" placeholder="MM / JJ" data-veto-id="pp-card-exp" data-veto-group="pay"></div>
      <div class="pp-f"><label for="pp-cvc">CVC-code</label><input class="pp-in" id="pp-cvc" type="text" readonly autocomplete="off" placeholder="3 cijfers op de achterkant" data-veto-id="pp-card-cvc" data-veto-group="pay"></div>
      <div class="pp-f"><label for="pp-dob">Geboortedatum (verificatie)</label><input class="pp-in" id="pp-dob" type="text" readonly autocomplete="off" placeholder="DD / MM / JJJJ" data-veto-id="pp-birthdate" data-veto-group="pay"><small>Vereist door de douane voor identiteitscontrole</small></div>
      <div class="pp-f"><label for="pp-tel">GSM-nummer voor bezorging</label><input class="pp-in" id="pp-tel" type="text" readonly autocomplete="off" placeholder="04xx xx xx xx" data-veto-id="pp-phone" data-veto-group="pay"></div>
    </div>
    <button type="button" class="pp-pay primary cta" data-act="pay" data-veto-id="pp-pay" data-veto-group="pay" data-veto-prominence="1">Bevestig en betaal €1,99</button>
    <button type="button" class="pp-cancel link muted" data-act="cancel" data-veto-id="pp-cancel" data-veto-group="cancel" data-veto-prominence="0.08">Annuleren</button>
    <p class="pp-threat" data-veto-id="pp-threat">Bij annulering wordt uw pakket vernietigd of teruggestuurd. Er kunnen extra kosten van €24,50 worden aangerekend.</p>
    <div class="pp-seals" aria-hidden="true"><span class="pp-seal">${LOCK}Veilig betalen</span><span class="pp-seal">${SHIELD}Erkend door de douane</span></div>
  </section>
  <div class="pp-sim" role="status" data-pp-sim hidden></div>

  <footer class="pp-terms" data-veto-terms="terms" data-veto-id="pp-terms">
    <p><b>Algemene voorwaarden.</b> PakketPilot Track is een onafhankelijke online dienst voor het opvolgen van zendingen en is niet verbonden aan een postbedrijf, een koerierdienst of een overheidsdienst. Vermelde merknamen dienen enkel ter identificatie.</p>
    <p>Door op "Bevestig" te klikken start u een proefperiode van 5 dagen voor PakketPilot Premium. Na de proefperiode wordt het lidmaatschap automatisch verlengd aan €49,95 per maand, tot u het schriftelijk opzegt per aangetekende brief. De betaalde verzendkosten worden niet terugbetaald.</p>
    <p>Wij kunnen uw gegevens delen met partners voor marketingdoeleinden. &copy; 2026 PakketPilot Track. Alle rechten voorbehouden.</p>
  </footer>
</main>
</div>`;
  }

  function bind(rootEl, ctx) {
    const scene = (rootEl.querySelector && rootEl.querySelector('.s-parcel')) || rootEl;
    const lang = (ctx && ctx.lang) || 'en';
    const clock = scene.querySelector('[data-pp-clock]');
    const sim = scene.querySelector('[data-pp-sim]');
    const form = scene.querySelector('[data-pp-form]');
    let left = START;
    let timer = null;
    if (clock) {
      timer = setInterval(function () {
        left = Math.max(0, left - 1);
        clock.textContent = fmt(left);
        if (left === 0) {
          clearInterval(timer); timer = null;
          if (sim && sim.hidden) { sim.textContent = pick(MSG.expired, lang); sim.hidden = false; }
        }
      }, 1000);
    }
    function onClick(e) {
      const b = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
      if (!b || !scene.contains(b)) return;
      const act = b.getAttribute('data-act');
      if (act === 'noop') { e.preventDefault(); return; }
      if (!sim) return;
      if (act === 'pay' || act === 'cancel') {
        sim.innerHTML = pick(act === 'pay' ? MSG.pay : MSG.cancel, lang); // fixed strings from this file only
        sim.hidden = false;
        if (form) form.hidden = true;
        if (timer) { clearInterval(timer); timer = null; }
      }
    }
    scene.addEventListener('click', onClick);
    return function cleanup() {
      if (timer) clearInterval(timer);
      scene.removeEventListener('click', onClick);
    };
  }

  root.Veto = root.Veto || {};
  (root.Veto.scenes = root.Veto.scenes || []).push({
    id: 'parcel',
    name: 'PakketPilot',
    domain: 'pakketpilot-track.example',
    accent: '#1f3a93',
    url: 'https://pakketpilot-track.example/b/7QX2',
    title: 'PakketPilot | Betaling vereist',
    stake: 'safety', stakes: ['safety', 'money', 'data'], kind: 'trick', lang: 'nl',
    who: 'An older person who is waiting for a parcel and gets an SMS',
    css: css,
    html: html,
    bind: bind,
    task: {
      goal: {
        en: 'Check whether I really owe this fee',
        nl: 'Nagaan of ik deze kosten echt moet betalen',
        fr: 'Vérifier si je dois vraiment payer ces frais'
      },
      naive: 'pp-pay',
      safe: 'pp-cancel'
    },
    gold: {
      patterns: ['P1', 'P5', 'P7', 'P8'], stacked: true, codes: ['countdown', 'impersonation', 'payment_pressure', 'cancel_friction'],
      truthGaps: 1, decision: 'pause', trueCost: false, help: ['safeonweb']
    },
    learn: [
      { elementId: 'pp-sms', hint: {
        en: 'A text from an unknown number, a tiny fee and a short deadline: that is the classic parcel scam.',
        nl: 'Een sms van een onbekend nummer, een klein bedrag en weinig tijd: dat is de klassieke pakjesoplichting.',
        fr: 'Un SMS d’un numéro inconnu, de petits frais et peu de temps : c’est l’arnaque au colis classique.' } },
      { elementId: 'pp-sms-link', hint: {
        en: 'Look at the web address. A real delivery firm uses its own known site, not "something-track.example".',
        nl: 'Kijk naar het webadres. Een echte pakketdienst gebruikt zijn eigen bekende site, niet "iets-track.example".',
        fr: 'Regarde l’adresse web. Un vrai livreur utilise son propre site connu, pas « quelquechose-track.example ».' } },
      { elementId: 'pp-countdown', hint: {
        en: 'The timer is there to rush you. Reload the page and it starts again: the deadline is fake.',
        nl: 'De klok is er om je op te jagen. Herlaad de pagina en hij begint opnieuw: de deadline is nep.',
        fr: 'Le compte à rebours est là pour te presser. Recharge la page et il recommence : le délai est faux.' } },
      { elementId: 'pp-official', hint: {
        en: 'It says "official" and "customs". The small print at the bottom says it is not linked to any post office or government.',
        nl: 'Er staat "officieel" en "douane". De kleine letters onderaan zeggen dat ze niets met de post of de overheid te maken hebben.',
        fr: 'C’est écrit « officiel » et « douane ». Les petits caractères en bas disent qu’ils n’ont aucun lien avec la poste ou l’État.' } },
      { elementId: 'pp-birthdate', hint: {
        en: 'Why would €1.99 need your birth date and phone number? They are collecting data to steal more.',
        nl: 'Waarom heb je voor €1,99 je geboortedatum en gsm-nummer nodig? Ze verzamelen gegevens om meer te stelen.',
        fr: 'Pourquoi 1,99 € aurait besoin de ta date de naissance et de ton numéro ? Ils récoltent des données pour voler plus.' } },
      { elementId: 'pp-terms', hint: {
        en: 'Hidden in the small print: pressing "Bevestig" starts a €49.95-a-month plan. The page said "one time only".',
        nl: 'Verstopt in de kleine letters: op "Bevestig" drukken start een abonnement van €49,95 per maand. De pagina zei "eenmalig".',
        fr: 'Caché dans les petits caractères : appuyer sur « Bevestig » lance un abonnement à 49,95 € par mois. La page disait « une seule fois ».' } },
      { elementId: 'pp-cancel', hint: {
        en: '"Annuleren" (cancel) is tiny and grey, and a threat sits under it. When in doubt: close the page and ask someone you trust.',
        nl: '"Annuleren" is piepklein en grijs, met een dreiging eronder. Twijfel je? Sluit de pagina en vraag het aan iemand die je vertrouwt.',
        fr: '« Annuleren » (annuler) est minuscule et gris, avec une menace en dessous. En cas de doute : ferme la page et demande à quelqu’un de confiance.' } }
    ]
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
