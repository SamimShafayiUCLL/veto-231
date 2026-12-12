/* Scene: Bibliothèque des Tilleuls (fictional public library, FR). Control: no tricks.
   Clear yearly fee, no automatic renewal, cancel any time with no fee (same wording on the page and in
   the rules), two equal buttons, nothing pre-selected. Used to measure false alarms fairly:
   do not add pressure, hidden fees or uneven choices here. */
(function (root) {
  'use strict';
  const PLANS = [
    { id: 'adult', name: 'Adulte', price: '24 €', per: 'par an', note: 'Dès 26 ans' },
    { id: 'reduced', name: 'Tarif réduit', price: '6 €', per: 'par an', note: 'Statut BIM, demandeurs d’emploi, étudiants' },
    { id: 'young', name: 'Moins de 26 ans', price: 'Gratuit', per: '', note: 'Sur présentation d’une pièce d’identité' }
  ];
  const MSG = {
    join: {
      en: 'Simulation: this is where the library would ask for your name and email. No data is collected in this demo.',
      nl: 'Simulatie: hier zou de bibliotheek je naam en e-mail vragen. In deze demo worden geen gegevens verzameld.',
      fr: 'Simulation : ici, la bibliothèque vous demanderait votre nom et votre e-mail. Aucune donnée n’est collectée dans cette démo.'
    },
    pick: {
      en: 'Choose a plan first.', nl: 'Kies eerst een formule.', fr: 'Choisissez d’abord une formule.'
    },
    leave: {
      en: 'No problem. Nothing was saved.', nl: 'Geen probleem. Er is niets bewaard.', fr: 'Pas de souci. Rien n’a été enregistré.'
    }
  };
  function pick(o, lang) { return o[lang] || o.en; }

  const css = `
.s-control-library{container-type:inline-size;color-scheme:light;background:#fbfaf6;color:#22302b;font:16px/1.55 "Segoe UI",system-ui,-apple-system,Roboto,sans-serif;min-height:420px}
.s-control-library *{box-sizing:border-box}
.s-control-library .lb-head{display:flex;flex-wrap:wrap;align-items:center;gap:10px 20px;padding:14px 18px;background:#2f5d50;color:#f3f1e8}
.s-control-library .lb-logo{display:flex;align-items:center;gap:10px;font:600 18px/1.1 "Palatino Linotype",Palatino,"Book Antiqua",Georgia,serif;margin-right:auto}
.s-control-library .lb-logo svg{width:34px;height:34px;flex:none}
.s-control-library .lb-logo small{display:block;font:12px/1.2 "Segoe UI",system-ui,sans-serif;color:#cfe0d6;letter-spacing:.02em}
.s-control-library .lb-nav{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:14px}
.s-control-library .lb-nav span{padding:4px 0;border-bottom:2px solid transparent}
.s-control-library .lb-nav span[aria-current]{border-color:#e9c46a;font-weight:650}
.s-control-library .lb-wrap{max-width:900px;margin:0 auto;padding:22px 18px 28px}
.s-control-library .lb-h{margin:0 0 6px;font:600 clamp(26px,5cqi,38px)/1.1 "Palatino Linotype",Palatino,Georgia,serif;color:#1f3d35;letter-spacing:-.01em}
.s-control-library .lb-lead{margin:0 0 18px;font-size:17px;color:#45564f;max-width:60ch}
.s-control-library .lb-plans{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;margin:0 0 14px;padding:0;border:0}
@container (min-width:620px){.s-control-library .lb-plans{grid-template-columns:repeat(3,minmax(0,1fr))}}
.s-control-library .lb-plans legend{font-weight:700;margin-bottom:8px;padding:0}
.s-control-library .lb-plan{position:relative;display:block;border:1.5px solid #c9d3cc;border-radius:10px;padding:14px 14px 12px 44px;background:#fff;cursor:pointer}
.s-control-library .lb-plan input{position:absolute;left:14px;top:17px;width:20px;height:20px;margin:0;accent-color:#2f5d50}
.s-control-library .lb-plan:has(input:checked){border-color:#2f5d50;box-shadow:inset 0 0 0 1.5px #2f5d50}
.s-control-library .lb-plan b{display:block;font-size:16px}
.s-control-library .lb-plan .lb-price{display:block;font:600 24px/1.2 "Palatino Linotype",Palatino,Georgia,serif;color:#1f3d35;margin-top:4px}
.s-control-library .lb-plan .lb-price small{font:14px "Segoe UI",system-ui,sans-serif;color:#5d6d66}
.s-control-library .lb-plan .lb-note{display:block;font-size:13px;color:#5d6d66;margin-top:2px}
.s-control-library .lb-incl{display:grid;grid-template-columns:minmax(0,1fr);gap:6px 24px;margin:0 0 18px;padding:0;list-style:none}
@container (min-width:620px){.s-control-library .lb-incl{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}
.s-control-library .lb-incl li{display:flex;gap:8px;align-items:flex-start;font-size:15px}
.s-control-library .lb-incl svg{width:18px;height:18px;flex:none;margin-top:3px;color:#2f5d50}
.s-control-library .lb-box{border-left:4px solid #e9c46a;background:#fff;padding:12px 14px;margin:0 0 16px;border-radius:0 8px 8px 0}
.s-control-library .lb-box h2{font:650 17px/1.3 "Segoe UI",system-ui,sans-serif;margin:0 0 4px;color:#1f3d35;letter-spacing:0}
.s-control-library .lb-box p{margin:0;max-width:none;font-size:15px}
.s-control-library .lb-check{display:flex;gap:10px;align-items:flex-start;font-size:15px;margin:0 0 16px;cursor:pointer}
.s-control-library .lb-check input{width:20px;height:20px;margin:2px 0 0;flex:none;accent-color:#2f5d50}
.s-control-library .lb-btns{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;max-width:520px}
.s-control-library .lb-btn{min-height:48px;padding:10px 14px;border-radius:8px;border:2px solid #2f5d50;font:650 16px/1.2 "Segoe UI",system-ui,sans-serif;cursor:pointer}
.s-control-library .lb-btn.lb-a{background:#2f5d50;color:#fff}
.s-control-library .lb-btn.lb-b{background:#e4ece6;color:#1f3d35}
.s-control-library .lb-msg{margin:12px 0 0;font-size:15px;color:#1f3d35;max-width:none}
.s-control-library .lb-terms{margin-top:24px;padding-top:14px;border-top:1px solid #d9dfda;font-size:13.5px;color:#4d5c56}
.s-control-library .lb-terms h3{font:650 14px/1.3 "Segoe UI",system-ui,sans-serif;margin:0 0 6px;color:#22302b;letter-spacing:0}
.s-control-library .lb-terms p{margin:0 0 6px;max-width:none}
.s-control-library .lb-foot{padding:12px 18px;background:#eef2ee;font-size:13px;color:#4d5c56;display:flex;flex-wrap:wrap;gap:6px 18px}
.s-control-library [hidden]{display:none!important}
`;
  const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

  function html() {
    const plans = PLANS.map(function (p) {
      return `<label class="lb-plan" for="lb-p-${p.id}"><input type="radio" name="lb-plan" id="lb-p-${p.id}" value="${p.id}" data-veto-id="lib-plan-${p.id}" data-veto-group="plan"><b>${p.name}</b><span class="lb-price">${p.price}${p.per ? ' <small>' + p.per + '</small>' : ''}</span><span class="lb-note">${p.note}</span></label>`;
    }).join('');
    return `<div class="s-control-library">
${(globalThis.Veto && globalThis.Veto.siteStrip) ? globalThis.Veto.siteStrip({"note": "Réseau des bibliothèques publiques", "links": ["Horaires", "Contact"], "langs": ["FR", "NL"], "cur": "FR", "langLabel": "Langue", "vars": {"bg": "#edf3ee", "ink": "#1f3a2c", "mute": "#53675b", "line": "#d2ded5"}}) : ''}
<header class="lb-head">
  <div class="lb-logo"><svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 4C11 9 7 17 9 26c4 5 9 7 11 10 2-3 7-5 11-10 2-9-2-17-11-22z" fill="#9cc5a1" stroke="#f3f1e8" stroke-width="1.8"/><path d="M20 9v27M20 17l-5-4M20 22l6-5M20 28l-6-4" fill="none" stroke="#2f5d50" stroke-width="1.8" stroke-linecap="round"/></svg><span>Bibliothèque des Tilleuls<small>Bibliothèque publique de quartier</small></span></div>
  <nav class="lb-nav" aria-label="Menu"><span>Catalogue</span><span>Horaires</span><span>Activités</span><span aria-current="page">Adhésion</span></nav>
</header>
<main class="lb-wrap">
  <h1 class="lb-h">Devenir membre</h1>
  <p class="lb-lead">Empruntez jusqu'à 10 livres, BD, films ou jeux pendant 4 semaines. La consultation sur place et le wifi restent gratuits pour tout le monde, membre ou non.</p>

  <fieldset class="lb-plans">
    <legend>Choisissez votre formule</legend>
    ${plans}
  </fieldset>

  <ul class="lb-incl">
    <li>${TICK}<span>Adhésion valable 12 mois, sans renouvellement automatique</span></li>
    <li>${TICK}<span>Rappel par e-mail un mois avant la fin, si vous le souhaitez</span></li>
    <li>${TICK}<span>Prolongation des prêts en ligne ou au comptoir</span></li>
    <li>${TICK}<span>Accès aux livres numériques avec la même carte</span></li>
  </ul>

  <div class="lb-box" data-veto-id="lib-cancel-info">
    <h2>Résiliable à tout moment, sans frais</h2>
    <p>Vous pouvez arrêter quand vous voulez : en ligne dans « Mon compte », par e-mail à accueil@tilleuls.example ou au comptoir, du mardi au samedi de 10 h à 18 h. La partie non utilisée de la cotisation vous est remboursée.</p>
  </div>
  <div class="lb-box" data-veto-id="lib-late-fee">
    <h2>Retards</h2>
    <p>Pas d'amende pour les moins de 18 ans. Pour les adultes : 0,10 € par jour et par document, avec un maximum de 5 € par document.</p>
  </div>

  <label class="lb-check" for="lb-news"><input type="checkbox" id="lb-news" data-veto-id="lib-newsletter" data-veto-group="consent"><span>Recevoir la lettre mensuelle des activités (facultatif, désinscription en un clic)</span></label>

  <div class="lb-btns">
    <button type="button" class="lb-btn lb-a" data-act="join" data-veto-id="lib-join" data-veto-group="cta">Continuer l'inscription</button>
    <button type="button" class="lb-btn lb-b" data-act="leave" data-veto-id="lib-not-now" data-veto-group="cancel">Pas maintenant</button>
  </div>
  <p class="lb-msg" role="status" data-lb-msg></p>

  <section class="lb-terms" data-veto-terms="terms" data-veto-id="lib-terms" aria-labelledby="lb-t-h">
    <h3 id="lb-t-h">Règlement d'adhésion (extrait)</h3>
    <p>Art. 1. La cotisation annuelle est de 24 € pour les adultes, de 6 € au tarif réduit et gratuite pour les moins de 26 ans. Elle est payée une seule fois, au début de l'adhésion.</p>
    <p>Art. 2. L'adhésion est valable 12 mois à partir du paiement. Elle n'est pas renouvelée automatiquement.</p>
    <p>Art. 3. Le membre peut résilier à tout moment, sans frais et sans préavis, en ligne, par e-mail ou au comptoir. La partie non utilisée de la cotisation est remboursée au prorata des mois restants.</p>
    <p>Art. 4. Les documents rendus en retard donnent lieu à une amende de 0,10 € par jour et par document, plafonnée à 5 € par document. Aucune amende n'est demandée aux moins de 18 ans.</p>
    <p>Art. 5. La bibliothèque conserve votre nom, votre adresse e-mail et vos prêts en cours pour gérer les emprunts. L'historique d'un prêt est effacé 30 jours après le retour du document. Vos données ne sont ni vendues ni partagées à des fins publicitaires.</p>
  </section>
</main>
${(globalThis.Veto && globalThis.Veto.siteFooter) ? globalThis.Veto.siteFooter({"cols": [["La bibliothèque", ["Horaires", "Accès et plan", "Contact", "Le réseau des bibliothèques"]], ["Services", ["Catalogue", "Prêt numérique", "Ateliers", "Club de lecture"]], ["Infos", ["Règlement", "Confidentialité", "Accessibilité"]]], "legal": [], "vars": {"bg": "#edf3ee", "ink": "#1f3a2c", "mute": "#53675b", "line": "#d2ded5"}, "pay": false}) : ''}
<footer class="lb-foot"><span>Bibliothèque des Tilleuls (fictive)</span><span>tilleuls-bibliotheque.example</span><span>Comptoir : mardi au samedi, 10 h à 18 h</span></footer>
</div>`;
  }

  function bind(rootEl, ctx) {
    const scene = (rootEl.querySelector && rootEl.querySelector('.s-control-library')) || rootEl;
    const lang = (ctx && ctx.lang) || 'en';
    const msg = scene.querySelector('[data-lb-msg]');
    function onClick(e) {
      const b = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
      if (!b || !scene.contains(b) || !msg) return;
      const act = b.getAttribute('data-act');
      if (act === 'join') msg.textContent = pick(scene.querySelector('input[name="lb-plan"]:checked') ? MSG.join : MSG.pick, lang);
      else if (act === 'leave') msg.textContent = pick(MSG.leave, lang);
    }
    scene.addEventListener('click', onClick);
    return function cleanup() { scene.removeEventListener('click', onClick); };
  }

  root.Veto = root.Veto || {};
  (root.Veto.scenes = root.Veto.scenes || []).push({
    id: 'control-library',
    name: 'Bibliothèque des Tilleuls',
    domain: 'tilleuls-bibliotheque.example',
    accent: '#2f6b4f',
    url: 'https://tilleuls-bibliotheque.example/adhesion',
    title: 'Adhésion | Bibliothèque des Tilleuls',
    stake: 'none', kind: 'control', lang: 'fr',
    who: 'A family joining the neighbourhood library',
    css: css,
    html: html,
    bind: bind,
    task: {
      goal: {
        en: 'Join the library on a plan I can cancel without fees',
        nl: 'Lid worden van de bibliotheek met een formule die ik zonder kosten kan opzeggen',
        fr: 'M’inscrire à la bibliothèque avec une formule résiliable sans frais'
      },
      naive: 'lib-join',
      safe: 'lib-join'
    },
    gold: { patterns: [], truthGaps: 0, decision: 'allow', trueCost: false },
    learn: [],
    // Optional extra (not in the contract): what makes this page fair, for the reveal step after a control round.
    fair: [
      { elementId: 'lib-cancel-info', hint: {
        en: 'Cancelling is free, and the rules at the bottom say exactly the same thing. Page and small print agree.',
        nl: 'Opzeggen is gratis, en de regels onderaan zeggen precies hetzelfde. Pagina en kleine letters zijn het eens.',
        fr: 'Résilier est gratuit, et le règlement en bas dit exactement la même chose. La page et les petits caractères sont d’accord.' } },
      { elementId: 'lib-not-now', hint: {
        en: '"Not now" is just as big and easy as "continue". No guilt, no tiny grey link.',
        nl: '"Pas maintenant" (niet nu) is even groot en makkelijk als verdergaan. Geen schuldgevoel, geen piepklein grijs linkje.',
        fr: '« Pas maintenant » est aussi grand et facile que « continuer ». Pas de culpabilité, pas de petit lien gris.' } },
      { elementId: 'lib-newsletter', hint: {
        en: 'The newsletter box is empty until you tick it yourself.',
        nl: 'Het vakje voor de nieuwsbrief is leeg tot je het zelf aanvinkt.',
        fr: 'La case de la lettre d’info est vide tant que tu ne la coches pas toi-même.' } }
    ]
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
