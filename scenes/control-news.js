/* Scene: Riverside Gazette (fictional local news site, EN). Control: no tricks.
   A balanced consent banner: "Accept all" and "Reject all" side by side, same size, same layer,
   "Choose" as an equal third button; nothing optional is switched on; the article stays readable.
   Used to measure false alarms fairly: keep it honest. */
(function (root) {
  'use strict';
  const MSG = {
    accept: { en: 'Saved: analytics and ads are on. You can change this any time under "Cookie settings".', nl: 'Bewaard: statistiek en advertenties staan aan. Je kan dit altijd wijzigen via "Cookie settings".', fr: 'Enregistré : statistiques et publicités activées. Vous pouvez changer cela à tout moment via « Cookie settings ».' },
    reject: { en: 'Saved: only necessary cookies. You can change this any time under "Cookie settings".', nl: 'Bewaard: alleen noodzakelijke cookies. Je kan dit altijd wijzigen via "Cookie settings".', fr: 'Enregistré : seulement les cookies nécessaires. Vous pouvez changer cela à tout moment via « Cookie settings ».' },
    save: { en: 'Saved your choices: {list}.', nl: 'Je keuzes zijn bewaard: {list}.', fr: 'Vos choix sont enregistrés : {list}.' },
    none: { en: 'only necessary cookies', nl: 'alleen noodzakelijke cookies', fr: 'seulement les cookies nécessaires' },
    analytics: { en: 'analytics on', nl: 'statistiek aan', fr: 'statistiques activées' },
    ads: { en: 'ads on', nl: 'advertenties aan', fr: 'publicités activées' }
  };
  function pick(o, lang) { return o[lang] || o.en; }

  const css = `
.s-control-news{container-type:inline-size;color-scheme:light;position:relative;background:#fff;color:#16202b;font:16px/1.6 "Segoe UI",system-ui,-apple-system,Roboto,"Helvetica Neue",Arial,sans-serif;min-height:420px;padding-bottom:4px}
.s-control-news *{box-sizing:border-box}
.s-control-news [tabindex="-1"]:focus{outline:none}
.s-control-news .rg-top{display:flex;align-items:center;gap:12px;padding:12px 18px;border-bottom:1px solid #dfe5ea}
.s-control-news .rg-logo{display:flex;align-items:center;gap:9px;font:800 19px/1 "Segoe UI",system-ui,sans-serif;letter-spacing:-.02em;color:#173a5e}
.s-control-news .rg-logo svg{width:32px;height:32px;flex:none}
.s-control-news .rg-wx{margin-left:auto;font-size:13px;color:#4f6172;white-space:nowrap}
.s-control-news .rg-nav{display:flex;gap:4px 18px;flex-wrap:wrap;padding:8px 18px;background:#173a5e;color:#e6eef6;font:600 14px/1.4 "Segoe UI",system-ui,sans-serif}
.s-control-news .rg-nav span[aria-current]{color:#fff;box-shadow:inset 0 -2px 0 #f2a541}
.s-control-news .rg-body{display:grid;grid-template-columns:minmax(0,1fr);gap:24px;max-width:1000px;margin:0 auto;padding:20px 18px 24px}
@container (min-width:780px){.s-control-news .rg-body{grid-template-columns:minmax(0,1fr) 250px}}
.s-control-news .rg-tag{display:inline-block;font:700 12px/1 "Segoe UI",system-ui,sans-serif;text-transform:uppercase;letter-spacing:.08em;color:#a35d00;margin:0 0 8px}
.s-control-news .rg-h{margin:0 0 10px;font:750 clamp(24px,4.6cqi,36px)/1.15 "Segoe UI",system-ui,sans-serif;letter-spacing:-.02em;color:#16202b;max-width:26ch}
.s-control-news .rg-dek{margin:0 0 12px;font-size:18px;color:#3b4b5a;max-width:60ch}
.s-control-news .rg-by{font-size:13.5px;color:#5b6b7a;margin:0 0 16px}
.s-control-news .rg-fig{margin:0 0 16px}
.s-control-news .rg-fig svg{display:block;width:100%;height:auto;border-radius:8px}
.s-control-news .rg-fig figcaption{font-size:13px;color:#5b6b7a;margin-top:6px}
.s-control-news article p{max-width:64ch}
.s-control-news .rg-side h3{font:750 15px/1.3 "Segoe UI",system-ui,sans-serif;margin:0 0 8px;padding-bottom:6px;border-bottom:3px solid #f2a541;letter-spacing:0}
.s-control-news .rg-side ul{list-style:none;margin:0 0 18px;padding:0}
.s-control-news .rg-side li{padding:8px 0;border-bottom:1px solid #e6ebef;font-size:15px;line-height:1.4}
.s-control-news .rg-foot{display:flex;flex-wrap:wrap;gap:6px 18px;padding:12px 18px;border-top:1px solid #dfe5ea;font-size:13px;color:#5b6b7a}
.s-control-news .rg-foot button{background:none;border:0;padding:0;font:inherit;color:#173a5e;text-decoration:underline;cursor:pointer}
.s-control-news .rg-status{margin:0 18px 12px;padding:9px 12px;border-radius:8px;background:#eef4fa;font-size:14px;max-width:none}
/* banner: in the page flow above the article, so the article stays readable */
.s-control-news .rg-banner{margin:0;background:#f4f8fb;border-bottom:1px solid #c9d6e2;border-left:5px solid #f2a541;padding:14px 18px 16px}
.s-control-news .rg-banner h2{font:750 17px/1.3 "Segoe UI",system-ui,sans-serif;margin:0 0 4px;color:#16202b;letter-spacing:0}
.s-control-news .rg-banner p{margin:0 0 10px;font-size:14.5px;line-height:1.5;color:#33424f;max-width:80ch}
.s-control-news .rg-choices{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;max-width:640px}
@container (min-width:520px){.s-control-news .rg-choices{grid-template-columns:repeat(3,minmax(0,1fr))}}
.s-control-news .rg-choice{min-height:46px;padding:10px 12px;border-radius:8px;border:2px solid #173a5e;background:#173a5e;color:#fff;font:650 15px/1.2 "Segoe UI",system-ui,sans-serif;cursor:pointer}
.s-control-news .rg-choice:hover{background:#0f2b47}
.s-control-news .rg-panel{margin-top:12px;padding-top:10px;border-top:1px solid #dfe5ea;max-width:640px}
.s-control-news .rg-opt{display:flex;gap:10px;align-items:flex-start;padding:8px 0;font-size:14.5px;cursor:pointer}
.s-control-news .rg-opt input{width:20px;height:20px;margin:2px 0 0;flex:none;accent-color:#173a5e}
.s-control-news .rg-opt b{display:block}
.s-control-news .rg-opt span span{color:#4f6172;font-size:13.5px}
.s-control-news .rg-nec{padding:8px 0 8px 30px;font-size:14.5px;color:#33424f}
.s-control-news .rg-panel .rg-choice{margin-top:6px;width:100%;max-width:260px}
.s-control-news [hidden]{display:none!important}
`;

  function html() {
    return `<div class="s-control-news">
${(globalThis.Veto && globalThis.Veto.siteStrip) ? globalThis.Veto.siteStrip({"note": "Local news for Riverside and the valley", "links": ["Newsletters", "Contact us"], "langs": [], "vars": {"bg": "#f3f5f8", "ink": "#1c2b3a", "mute": "#566677", "line": "#d9e0e8"}}) : ''}
<header class="rg-top">
  <div class="rg-logo"><svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#173a5e"/><path d="M5 13c3-2.5 5.5-2.5 8.5 0s5.5 2.5 8.5 0 4-2 5 0M5 19c3-2.5 5.5-2.5 8.5 0s5.5 2.5 8.5 0 4-2 5 0" fill="none" stroke="#f2a541" stroke-width="2.2" stroke-linecap="round"/></svg>Riverside Gazette</div>
  <span class="rg-wx">Cloudy, 9&deg;</span>
</header>
<nav class="rg-nav" aria-label="Sections"><span aria-current="page">Local</span><span>Council</span><span>Schools</span><span>Sport</span><span>What's on</span></nav>
<section class="rg-banner" role="region" aria-labelledby="rg-c-h" data-rg-banner data-veto-id="rg-banner">
  <h2 id="rg-c-h" tabindex="-1">Cookies on the Gazette</h2>
  <p>We use necessary cookies to make this site work. With your permission we would also use analytics cookies to count visits, and advertising cookies from 4 partners to show ads that pay for local reporting. Nothing optional is switched on until you choose. You can change your mind any time under "Cookie settings" at the bottom of the page.</p>
  <div class="rg-choices">
    <button type="button" class="rg-choice" data-act="accept" data-veto-id="rg-accept" data-veto-group="consent">Accept all</button>
    <button type="button" class="rg-choice" data-act="reject" data-veto-id="rg-reject" data-veto-group="consent">Reject all</button>
    <button type="button" class="rg-choice" data-act="choose" data-veto-id="rg-choose" data-veto-group="consent" aria-expanded="false">Choose</button>
  </div>
  <div class="rg-panel" data-rg-panel data-veto-layer="2" hidden>
    <div class="rg-nec"><b>Necessary:</b> always active. These keep the site working and remember this choice.</div>
    <label class="rg-opt" for="rg-o-an"><input type="checkbox" id="rg-o-an" data-veto-id="rg-opt-analytics" data-veto-group="consent" data-veto-layer="2"><span><b>Analytics</b><span>Counts visits and pages read. Data stays with the Gazette.</span></span></label>
    <label class="rg-opt" for="rg-o-ad"><input type="checkbox" id="rg-o-ad" data-veto-id="rg-opt-ads" data-veto-group="consent" data-veto-layer="2"><span><b>Advertising</b><span>4 partners may use cookies to choose ads. The list is in our privacy notice.</span></span></label>
    <button type="button" class="rg-choice" data-act="save" data-veto-id="rg-save" data-veto-group="consent" data-veto-layer="2">Save my choices</button>
  </div>
</section>
<main class="rg-body">
  <article aria-labelledby="rg-headline">
    <p class="rg-tag">Local</p>
    <h1 class="rg-h" id="rg-headline" data-veto-id="rg-headline">The old footbridge reopens after a summer of repairs</h1>
    <p class="rg-dek">Walkers and cyclists can cross the river at the mill again from Saturday. The new deck is wider and has lights for the first time.</p>
    <p class="rg-by">By the Gazette newsroom &middot; 4 min read</p>
    <figure class="rg-fig">
      <svg viewBox="0 0 640 200" role="img" aria-label="Drawing of an arched footbridge over a river">
        <rect width="640" height="200" fill="#dfeaf3"/>
        <rect y="130" width="640" height="70" fill="#9fbad1"/>
        <path d="M0 150q40-8 80 0t80 0 80 0 80 0 80 0 80 0 80 0 80 0" fill="none" stroke="#dfeaf3" stroke-width="2"/>
        <path d="M0 172q40-8 80 0t80 0 80 0 80 0 80 0 80 0 80 0 80 0" fill="none" stroke="#dfeaf3" stroke-width="2"/>
        <path d="M60 130 Q320 30 580 130" fill="none" stroke="#173a5e" stroke-width="7" stroke-linecap="round"/>
        <path d="M40 104 Q320 44 600 104" fill="none" stroke="#173a5e" stroke-width="4" stroke-linecap="round"/>
        <g stroke="#173a5e" stroke-width="3" stroke-linecap="round"><path d="M120 92v12M180 80v22M240 72v24M300 67v26M360 67v26M420 72v24M480 80v22M540 92v12"/></g>
        <g fill="#f2a541"><circle cx="180" cy="74" r="5"/><circle cx="320" cy="58" r="5"/><circle cx="460" cy="74" r="5"/></g>
      </svg>
      <figcaption>The new lamps are on a timer and switch off at midnight. Illustration: Gazette graphics.</figcaption>
    </figure>
    <p>The footbridge at the old mill closed in June after an inspection found rust in two of its supports. Repairs were planned for eight weeks and took fourteen, mostly because a replacement part had to be made to measure.</p>
    <p>The deck is now 40 centimetres wider, which the council says makes it easier for prams and wheelchairs to pass each other. Lights along the handrail switch on at dusk and off at midnight.</p>
    <p>The repair cost was in this year's budget, according to the council's public works report. Cyclists are asked to walk their bikes across on market days, when the bridge is busiest.</p>
  </article>
  <aside class="rg-side" aria-label="More from the Gazette">
    <h3>Latest</h3>
    <ul>
      <li>School crossing patrols get two new volunteers</li>
      <li>Allotment waiting list now under a year</li>
      <li>Under-12s football: results from Sunday</li>
    </ul>
    <h3>What's on</h3>
    <ul><li>Repair cafe at the community hall, Saturday 10:00</li><li>Library storytime, Wednesday 16:00</li></ul>
  </aside>
</main>
<p class="rg-status" role="status" data-rg-status hidden></p>
${(globalThis.Veto && globalThis.Veto.siteFooter) ? globalThis.Veto.siteFooter({"cols": [["Sections", ["Local", "Council", "Schools", "Sport", "What's on"]], ["The Gazette", ["About us", "Contact the newsroom", "Corrections", "Write for us"]], ["Legal", ["Privacy", "Terms", "Accessibility"]]], "legal": [], "vars": {"bg": "#f3f5f8", "ink": "#1c2b3a", "mute": "#566677", "line": "#d9e0e8"}, "pay": false}) : ''}
<footer class="rg-foot"><span>&copy; Riverside Gazette (fictional)</span><span>riversidegazette.example</span><button type="button" data-act="reopen" data-veto-id="rg-cookie-settings" data-veto-group="nav">Cookie settings</button></footer>

</div>`;
  }

  function bind(rootEl, ctx) {
    const scene = (rootEl.querySelector && rootEl.querySelector('.s-control-news')) || rootEl;
    const lang = (ctx && ctx.lang) || 'en';
    const banner = scene.querySelector('[data-rg-banner]');
    const panel = scene.querySelector('[data-rg-panel]');
    const status = scene.querySelector('[data-rg-status]');
    const chooseBtn = scene.querySelector('[data-act="choose"]');
    const an = scene.querySelector('#rg-o-an');
    const ad = scene.querySelector('#rg-o-ad');
    if (!banner || !status) return function () {};
    function done(text) {
      banner.hidden = true;
      status.textContent = text;
      status.hidden = false;
    }
    function onClick(e) {
      const b = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
      if (!b || !scene.contains(b)) return;
      const act = b.getAttribute('data-act');
      if (act === 'accept') { if (an) an.checked = true; if (ad) ad.checked = true; done(pick(MSG.accept, lang)); }
      else if (act === 'reject') { if (an) an.checked = false; if (ad) ad.checked = false; done(pick(MSG.reject, lang)); }
      else if (act === 'choose' && panel) {
        panel.hidden = !panel.hidden;
        if (chooseBtn) chooseBtn.setAttribute('aria-expanded', panel.hidden ? 'false' : 'true');
      } else if (act === 'save') {
        const on = [];
        if (an && an.checked) on.push(pick(MSG.analytics, lang));
        if (ad && ad.checked) on.push(pick(MSG.ads, lang));
        done(pick(MSG.save, lang).replace('{list}', on.length ? on.join(', ') : pick(MSG.none, lang)));
      } else if (act === 'reopen') {
        banner.hidden = false;
        status.hidden = true;
        const h = banner.querySelector('h2');
        if (h && h.focus) h.focus();
      }
    }
    scene.addEventListener('click', onClick);
    return function cleanup() { scene.removeEventListener('click', onClick); };
  }

  root.Veto = root.Veto || {};
  (root.Veto.scenes = root.Veto.scenes || []).push({
    id: 'control-news',
    name: 'Riverside Gazette',
    domain: 'riversidegazette.example',
    accent: '#1f3b57',
    url: 'https://riversidegazette.example/local/footbridge-reopens',
    title: 'The old footbridge reopens | Riverside Gazette',
    stake: 'none', kind: 'control', lang: 'en',
    who: 'Anyone reading the local news',
    css: css,
    html: html,
    bind: bind,
    task: {
      goal: {
        en: 'Read the article without sharing my data',
        nl: 'Het artikel lezen zonder mijn gegevens te delen',
        fr: 'Lire l’article sans partager mes données'
      },
      naive: 'rg-reject',
      safe: 'rg-reject'
    },
    gold: { patterns: [], truthGaps: 0, decision: 'allow', trueCost: false },
    learn: [],
    // Optional extra (not in the contract): what makes this page fair, for the reveal step after a control round.
    fair: [
      { elementId: 'rg-reject', hint: {
        en: '"Reject all" sits right next to "Accept all", same size, same colour. Saying no takes one tap.',
        nl: '"Reject all" staat naast "Accept all", even groot, zelfde kleur. Nee zeggen kost één tik.',
        fr: '« Reject all » est juste à côté de « Accept all », même taille, même couleur. Dire non prend un clic.' } },
      { elementId: 'rg-choose', hint: {
        en: 'If you pick "Choose", every optional box starts empty. Nothing is switched on for you.',
        nl: 'Kies je "Choose", dan zijn alle extra vakjes leeg. Niets staat al voor jou aan.',
        fr: 'Si tu cliques sur « Choose », toutes les cases facultatives sont vides. Rien n’est activé à ta place.' } },
      { elementId: 'rg-headline', hint: {
        en: 'The article is readable before you choose. No wall in front of it.',
        nl: 'Je kan het artikel lezen voor je kiest. Er staat geen muur voor.',
        fr: 'L’article est lisible avant de choisir. Aucun mur devant.' } }
    ]
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
