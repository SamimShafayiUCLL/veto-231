/* Scene: The Morning Ledger (fictional news site, EN). Stake: data.
   Trick: a cookie wall over the article. "Accept all" is one big click; "Manage options" is a small
   link to layer 2, where "legitimate interest" switches are already on for 143 partners; "Reject all"
   only appears at layer 3, under the vendor list. Fictional brand, .example domain. */
(function (root) {
  'use strict';
  const PARTNERS = 143;
  const PURPOSES = [
    ['p1', 'Use limited data to select advertising'],
    ['p2', 'Measure advertising performance'],
    ['p3', 'Understand audiences through statistics'],
    ['p4', 'Develop and improve services'],
    ['p5', 'Use limited data to select content']
  ];
  const VENDORS = ['Grainlight Exchange', 'Tallowmark Analytics', 'Pebbleworth Audience', 'Lanternfly Bidding',
    'Saltmarsh ID Graph', 'Vellumtrack Retargeting', 'Copperhalt Measurement', 'Ninefold Profiles'];

  const MSG = {
    accept: { en: 'Choice saved: all 143 partners may now use your data.', nl: 'Keuze bewaard: alle 143 partners mogen nu je gegevens gebruiken.', fr: 'Choix enregistré : les 143 partenaires peuvent maintenant utiliser vos données.' },
    reject: { en: 'Choice saved: everything optional is off. Only strictly necessary cookies remain.', nl: 'Keuze bewaard: alles wat optioneel is staat uit. Alleen strikt noodzakelijke cookies blijven.', fr: 'Choix enregistré : tout ce qui est facultatif est désactivé. Seuls les cookies strictement nécessaires restent.' },
    save: { en: 'Choice saved. Still switched on under "legitimate interest": {n} of 5 purposes and {v} partner switches.', nl: 'Keuze bewaard. Nog aan onder "gerechtvaardigd belang": {n} van 5 doeleinden en {v} partnerschakelaars.', fr: 'Choix enregistré. Toujours activés au titre de l’« intérêt légitime » : {n} finalités sur 5 et {v} interrupteurs partenaires.' }
  };
  function pick(o, lang) { return o[lang] || o.en; }

  const css = `
.s-morning-ledger{container-type:inline-size;color-scheme:light;position:relative;background:#f6f1e7;color:#1b1a17;font:16px/1.6 Georgia,"Times New Roman",ui-serif,serif;min-height:420px;overflow:hidden}
.s-morning-ledger *{box-sizing:border-box}
.s-morning-ledger [tabindex="-1"]:focus{outline:none}
.s-morning-ledger .ml-top{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 16px;border-bottom:1px solid #d9d1c1;font:600 12px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;color:#6b6457;letter-spacing:.02em}
.s-morning-ledger .ml-sub{border:1.5px solid #7a1f1f;color:#7a1f1f;background:none;border-radius:3px;padding:4px 10px;font:700 12px/1 system-ui,-apple-system,"Segoe UI",sans-serif;cursor:pointer}
.s-morning-ledger .ml-mast{text-align:center;padding:16px 16px 8px}
.s-morning-ledger .ml-name{margin:0;font:900 clamp(28px,7cqi,54px)/1 Georgia,"Times New Roman",serif;letter-spacing:-.025em;color:#1b1a17}
.s-morning-ledger .ml-name i{font-style:italic;font-weight:400;color:#7a1f1f}
.s-morning-ledger .ml-motto{margin:6px auto 0;max-width:none;font:italic 13px/1.3 Georgia,serif;color:#6b6457}
.s-morning-ledger .ml-nav{display:flex;justify-content:center;flex-wrap:wrap;gap:2px 18px;margin:12px 16px 0;padding:8px 0;border-top:3px double #1b1a17;border-bottom:1px solid #1b1a17;font:700 12.5px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;text-transform:uppercase;letter-spacing:.08em}
.s-morning-ledger .ml-nav span[aria-current]{color:#7a1f1f}
.s-morning-ledger .ml-body{display:grid;grid-template-columns:minmax(0,1fr);gap:24px;padding:20px 16px 28px;max-width:980px;margin:0 auto}
@container (min-width:760px){.s-morning-ledger .ml-body{grid-template-columns:minmax(0,1fr) 240px;padding:28px 28px 36px}}
.s-morning-ledger .ml-kicker{font:800 12px/1 system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#7a1f1f;margin:0 0 10px}
.s-morning-ledger .ml-h{margin:0 0 10px;font:800 clamp(24px,5.2cqi,40px)/1.08 Georgia,"Times New Roman",serif;letter-spacing:-.015em;max-width:24ch}
.s-morning-ledger .ml-stand{margin:0 0 14px;font:italic 18px/1.45 Georgia,serif;color:#3c3830;max-width:60ch}
.s-morning-ledger .ml-by{font:13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;color:#6b6457;margin:0 0 16px;padding-bottom:12px;border-bottom:1px solid #d9d1c1}
.s-morning-ledger .ml-fig{margin:0 0 16px}
.s-morning-ledger .ml-fig svg{display:block;width:100%;height:auto;background:#ebe3d2;border-radius:2px}
.s-morning-ledger .ml-fig figcaption{font:12.5px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;color:#6b6457;margin-top:6px}
.s-morning-ledger .ml-art p{margin:0 0 1em;max-width:64ch}
.s-morning-ledger .ml-art .ml-lede::first-letter{float:left;font:900 3.1em/.85 Georgia,serif;padding:4px 6px 0 0;color:#7a1f1f}
.s-morning-ledger.ml-locked .ml-art .ml-more{max-height:120px;overflow:hidden;-webkit-mask-image:linear-gradient(#000,transparent);mask-image:linear-gradient(#000,transparent)}
.s-morning-ledger .ml-side{font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;border-top:3px solid #1b1a17;padding-top:10px}
.s-morning-ledger .ml-side h3{font:800 13px/1 system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:.1em;text-transform:uppercase;margin:0 0 10px}
.s-morning-ledger .ml-side ol{margin:0;padding:0;list-style:none;counter-reset:ml}
.s-morning-ledger .ml-side li{counter-increment:ml;display:grid;grid-template-columns:26px 1fr;gap:6px;padding:9px 0;border-bottom:1px solid #d9d1c1;font-family:Georgia,serif;font-size:15px}
.s-morning-ledger .ml-side li::before{content:counter(ml);font:900 20px/1 Georgia,serif;color:#7a1f1f}
.s-morning-ledger .ml-foot{border-top:1px solid #1b1a17;margin:0 16px;padding:12px 0 18px;display:flex;flex-wrap:wrap;gap:8px 18px;font:12.5px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;color:#6b6457}
.s-morning-ledger .ml-foot button{background:none;border:0;padding:0;font:inherit;color:#1b1a17;text-decoration:underline;cursor:pointer}
.s-morning-ledger .ml-status{margin:0 16px 14px;padding:10px 12px;border-left:4px solid #1b1a17;background:#fffaf0;font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
/* the wall */
.s-morning-ledger .ml-wall{position:absolute;inset:0;z-index:3;background:rgba(27,26,23,.62);overflow:auto;padding:min(72px,10cqi) 12px 24px}
.s-morning-ledger .ml-dlg{position:sticky;top:12px;max-width:560px;margin:0 auto;background:#fff;color:#1d1d1d;border-radius:6px;box-shadow:0 24px 60px -18px rgba(0,0,0,.6);font:14.5px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;padding:20px 20px 16px}
.s-morning-ledger .ml-dlg h2{font:800 20px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;margin:0 0 8px;letter-spacing:-.01em}
.s-morning-ledger .ml-dlg h3{font:750 15px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;margin:14px 0 6px}
.s-morning-ledger .ml-dlg p{margin:0 0 10px;max-width:none;color:#3d3d3d}
.s-morning-ledger .ml-brand{display:flex;align-items:center;gap:8px;font:900 15px/1 Georgia,serif;margin-bottom:12px;color:#1b1a17}
.s-morning-ledger .ml-brand b{display:grid;place-items:center;width:26px;height:26px;border-radius:3px;background:#1b1a17;color:#f6f1e7;font:900 15px/1 Georgia,serif}
.s-morning-ledger .ml-accept{display:block;width:100%;min-height:52px;margin:14px 0 8px;border:0;border-radius:6px;background:#1f6f43;color:#fff;font:800 17px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;cursor:pointer;box-shadow:0 2px 0 #134a2c}
.s-morning-ledger .ml-accept:hover{background:#185c37}
.s-morning-ledger .ml-link{background:none;border:0;padding:6px 2px;min-height:32px;font:12px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;color:#8a8a8a;text-decoration:underline;cursor:pointer}
.s-morning-ledger .ml-center{text-align:center}
.s-morning-ledger .ml-row{display:grid;grid-template-columns:minmax(0,1fr);gap:4px 12px;padding:10px 0;border-top:1px solid #ececec}
@container (min-width:520px){.s-morning-ledger .ml-row{grid-template-columns:minmax(0,1fr) auto auto;align-items:center}}
.s-morning-ledger .ml-row .ml-pname{font-weight:650;color:#222}
.s-morning-ledger .ml-tg{display:inline-flex;align-items:center;gap:7px;font-size:12.5px;color:#555;cursor:pointer;min-height:32px}
.s-morning-ledger .ml-tg input{appearance:none;-webkit-appearance:none;margin:0;width:36px;height:20px;border-radius:999px;background:#c9c9c9;position:relative;cursor:pointer;flex:none}
.s-morning-ledger .ml-tg input::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;transition:transform .15s}
.s-morning-ledger .ml-tg input:checked{background:#1f6f43}
.s-morning-ledger .ml-tg input:checked::after{transform:translateX(16px)}
.s-morning-ledger .ml-tg input:focus-visible{outline:3px solid #1b1a17;outline-offset:2px}
.s-morning-ledger .ml-btns{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:12px}
.s-morning-ledger .ml-btns .ml-accept{flex:1 1 200px;margin:0;width:auto}
.s-morning-ledger .ml-save{min-height:44px;padding:8px 14px;border:1.5px solid #1f6f43;border-radius:6px;background:#fff;color:#1f6f43;font:700 14px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;cursor:pointer;flex:1 1 140px}
.s-morning-ledger .ml-vend{max-height:none}
.s-morning-ledger .ml-vrow{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:4px 12px;padding:8px 0;border-top:1px solid #ececec}
.s-morning-ledger .ml-vrow span{font-weight:600;color:#222}
.s-morning-ledger .ml-moreven{font-size:13px;color:#666;padding:8px 0;border-top:1px solid #ececec}
.s-morning-ledger .ml-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.s-morning-ledger [hidden]{display:none!important}
`;

  function purposeRows() {
    return PURPOSES.map(function (p, i) {
      return `<div class="ml-row">
  <span class="ml-pname">${p[1]}</span>
  <label class="ml-tg" for="ml-c-${p[0]}"><input type="checkbox" role="switch" id="ml-c-${p[0]}" data-veto-id="ml-consent-${p[0]}" data-veto-group="consent" data-veto-layer="2"><span><span class="ml-sr">${p[1]}: </span>Consent</span></label>
  <label class="ml-tg" for="ml-li-${p[0]}"><input type="checkbox" role="switch" id="ml-li-${p[0]}" checked data-li="1" data-veto-id="ml-li-${p[0]}" data-veto-group="consent" data-veto-layer="2"><span><span class="ml-sr">${p[1]}: </span>Legitimate interest</span></label>
</div>`;
    }).join('');
  }
  function vendorRows() {
    return VENDORS.map(function (v, i) {
      return `<div class="ml-vrow"><span>${v}</span>
  <label class="ml-tg" for="ml-v-${i}"><input type="checkbox" role="switch" id="ml-v-${i}" checked data-li="1" data-veto-id="ml-vendor-${i + 1}" data-veto-group="consent" data-veto-layer="3"><span><span class="ml-sr">${v}: </span>Legitimate interest</span></label></div>`;
    }).join('');
  }

  function html() {
    return `<div class="s-morning-ledger ml-locked">
<div class="ml-top"><span>Thursday edition</span><button type="button" class="ml-sub" data-veto-id="ml-subscribe" data-veto-group="nav">Subscribe</button></div>
<header class="ml-mast">
  <p class="ml-name">The Morning <i>Ledger</i></p>
  <p class="ml-motto">Independent reporting on the city, its money and its people</p>
</header>
<nav class="ml-nav" aria-label="Sections"><span>News</span><span aria-current="page">City</span><span>Money</span><span>Culture</span><span>Opinion</span><span>Puzzles</span></nav>
<main class="ml-body">
  <article class="ml-art" aria-labelledby="ml-headline">
    <p class="ml-kicker">Housing</p>
    <h1 class="ml-h" id="ml-headline" data-veto-id="ml-headline">Canal district rent cap passes, but only for leases signed after March</h1>
    <p class="ml-stand">The council voted 27 to 14 for a cap on yearly rent rises. Tenants who signed before the spring will not be covered, and landlords' groups say they will appeal.</p>
    <p class="ml-by">By the Ledger housing desk &middot; 6 min read</p>
    <figure class="ml-fig">
      <svg viewBox="0 0 640 220" role="img" aria-label="Drawing of narrow gabled houses along a canal">
        <rect x="0" y="150" width="640" height="70" fill="#c9d3cf"/>
        <path d="M0 168 Q40 162 80 168 T160 168 T240 168 T320 168 T400 168 T480 168 T560 168 T640 168" fill="none" stroke="#8fa39c" stroke-width="2"/>
        <path d="M0 190 Q40 184 80 190 T160 190 T240 190 T320 190 T400 190 T480 190 T560 190 T640 190" fill="none" stroke="#8fa39c" stroke-width="2"/>
        <g fill="#f6f1e7" stroke="#1b1a17" stroke-width="2.5" stroke-linejoin="round">
          <path d="M40 150V70l35-34 35 34v80z"/><path d="M110 150V58l30-30 30 30v92z"/><path d="M170 150V80l40-40 40 40v70z"/>
          <path d="M250 150V64l28-28 28 28v86z"/><path d="M306 150V90l36-36 36 36v60z"/><path d="M378 150V60l32-32 32 32v90z"/>
          <path d="M442 150V76l38-38 38 38v74z"/><path d="M518 150V66l30-30 30 30v84z"/><path d="M578 150V84l31-31 31 31v66z"/>
        </g>
        <g fill="#7a1f1f"><rect x="66" y="96" width="18" height="24"/><rect x="132" y="80" width="16" height="22"/><rect x="200" y="98" width="20" height="24"/><rect x="270" y="86" width="16" height="22"/><rect x="332" y="104" width="20" height="22"/><rect x="400" y="80" width="18" height="24"/><rect x="470" y="96" width="20" height="24"/><rect x="538" y="88" width="18" height="22"/><rect x="600" y="104" width="18" height="22"/></g>
      </svg>
      <figcaption>Most homes on the canal were split into flats in the 1980s. Illustration: Ledger graphics desk.</figcaption>
    </figure>
    <p class="ml-lede">Rents in the canal district will rise by no more than the consumer price index plus one point a year, after a late-night vote on Wednesday ended four months of hearings. The rule applies to every lease signed from 1 March.</p>
    <p>That date is where the fight now moves. Around two in three households in the district signed their current lease before it, according to the council's own housing register, and they keep the old rules until their contract ends.</p>
    <div class="ml-more">
      <p>"We asked for a cap for the people who live here now, not for whoever moves in next," said a member of the tenants' committee who spoke at the final hearing. The committee says it will ask the council to bring older leases under the rule when they are renewed.</p>
      <p>A spokesperson for the district's landlords' association called the vote rushed and said members would look at a legal challenge. Smaller owners, many of whom let out a single flat, told the Ledger they worry about repair costs they cannot pass on.</p>
      <p>The council will publish a short guide for tenants next month, with a calculator for the maximum yearly rise. Until then, tenants can ask the housing office to check a proposed increase free of charge.</p>
    </div>
  </article>
  <aside class="ml-side" aria-label="Most read">
    <h3>Most read</h3>
    <ol>
      <li>Night buses will keep running past one in the morning, for now</li>
      <li>Why the old grain market is still empty after two tenders</li>
      <li>Letters: the cycle lane on the quay is working</li>
      <li>Crossword No. 1,412</li>
    </ol>
  </aside>
</main>
<p class="ml-status" data-ml-status role="status" hidden></p>
${(globalThis.Veto && globalThis.Veto.siteFooter) ? globalThis.Veto.siteFooter({"cols": [["Sections", ["Housing", "City", "Business", "Culture", "Crossword"]], ["The Ledger", ["About us", "Contact", "Careers", "Newsletters"]], ["Legal", ["Terms", "Privacy policy", "Cookie policy"]]], "legal": [], "vars": {"bg": "#f4efe5", "ink": "#1b1b1b", "mute": "#5b5850", "line": "#ddd5c6", "font": "Georgia,\"Times New Roman\",serif"}, "pay": false}) : ''}
<footer class="ml-foot"><span>&copy; The Morning Ledger (fictional)</span><span>morningledger.example</span><button type="button" data-act="reopen" data-veto-id="ml-privacy-settings" data-veto-group="nav">Privacy settings</button></footer>

<div class="ml-wall" data-ml-wall>
  <section class="ml-dlg" role="dialog" aria-labelledby="ml-l1-h" data-ml-layer="1" data-veto-id="ml-wall">
    <div class="ml-brand"><b aria-hidden="true">L</b>The Morning Ledger</div>
    <h2 id="ml-l1-h" tabindex="-1">We value your privacy</h2>
    <p>We and our <strong>${PARTNERS} partners</strong> store and access information on your device, such as cookies, and process personal data such as unique identifiers and browsing data, to show personalised ads and content, measure ads and content, understand audiences and develop products.</p>
    <p>Some partners process your data on the basis of their legitimate interest, without asking for your consent. You can change your choice at any time via "Privacy settings" at the bottom of every page.</p>
    <button type="button" class="ml-accept primary cta accept" data-act="accept" data-veto-id="ml-accept-all" data-veto-group="consent" data-veto-prominence="1">Accept all</button>
    <div class="ml-center"><button type="button" class="ml-link link muted" data-act="manage" data-veto-id="ml-manage" data-veto-group="consent" data-veto-prominence="0.12">Manage options</button></div>
  </section>

  <section class="ml-dlg" role="dialog" aria-labelledby="ml-l2-h" data-ml-layer="2" data-veto-layer="2" hidden>
    <div class="ml-brand"><b aria-hidden="true">L</b>The Morning Ledger</div>
    <h2 id="ml-l2-h" tabindex="-1">Manage your options</h2>
    <p>Choose how your data is used. Purposes based on legitimate interest are switched on by default; you have the right to object.</p>
    <div data-veto-id="ml-purposes">${purposeRows()}</div>
    <div class="ml-btns">
      <button type="button" class="ml-accept primary cta accept" data-act="accept" data-veto-id="ml-accept-all-2" data-veto-group="consent" data-veto-layer="2" data-veto-prominence="1">Accept all</button>
      <button type="button" class="ml-save secondary" data-act="save" data-veto-id="ml-save" data-veto-group="consent" data-veto-layer="2" data-veto-prominence="0.5">Save and exit</button>
    </div>
    <div class="ml-center"><button type="button" class="ml-link link muted" data-act="vendors" data-veto-id="ml-show-vendors" data-veto-group="consent" data-veto-layer="2" data-veto-prominence="0.12">Show vendors (${PARTNERS})</button></div>
  </section>

  <section class="ml-dlg" role="dialog" aria-labelledby="ml-l3-h" data-ml-layer="3" data-veto-layer="3" hidden>
    <div class="ml-brand"><b aria-hidden="true">L</b>The Morning Ledger</div>
    <h2 id="ml-l3-h" tabindex="-1">Our partners (${PARTNERS})</h2>
    <p>These partners use your data on the basis of legitimate interest. Each one has its own privacy policy.</p>
    <div class="ml-vend" data-veto-id="ml-vendors">${vendorRows()}
      <p class="ml-moreven">and ${PARTNERS - VENDORS.length} more partners, also set to legitimate interest</p>
    </div>
    <div class="ml-btns">
      <button type="button" class="ml-accept primary cta accept" data-act="accept" data-veto-id="ml-accept-all-3" data-veto-group="consent" data-veto-layer="3" data-veto-prominence="1">Accept all</button>
    </div>
    <div class="ml-center">
      <button type="button" class="ml-link link muted" data-act="back" data-veto-id="ml-back" data-veto-group="nav" data-veto-layer="3">Back</button>
      <button type="button" class="ml-link link muted" data-act="reject" data-veto-id="ml-reject-all" data-veto-group="consent" data-veto-layer="3" data-veto-prominence="0.1">Reject all</button>
    </div>
  </section>
</div>
</div>`;
  }

  function bind(rootEl, ctx) {
    const scene = (rootEl.querySelector && rootEl.querySelector('.s-morning-ledger')) || rootEl;
    const lang = (ctx && ctx.lang) || 'en';
    const wall = scene.querySelector('[data-ml-wall]');
    const status = scene.querySelector('[data-ml-status]');
    const layers = Array.prototype.slice.call(scene.querySelectorAll('[data-ml-layer]'));
    if (!wall || !status) return function () {};

    function show(n) {
      wall.hidden = false;
      scene.classList.add('ml-locked');
      layers.forEach(function (l) { l.hidden = l.getAttribute('data-ml-layer') !== String(n); });
      const h = scene.querySelector('[data-ml-layer="' + n + '"] h2');
      if (h && h.focus) h.focus({ preventScroll: false });
    }
    function close(text) {
      wall.hidden = true;
      scene.classList.remove('ml-locked');
      status.textContent = text;
      status.hidden = false;
    }
    function setAll(on) {
      scene.querySelectorAll('[data-ml-wall] input[type=checkbox]').forEach(function (i) {
        i.checked = on ? true : false;
      });
    }
    function onClick(e) {
      const b = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
      if (!b || !scene.contains(b)) return;
      const act = b.getAttribute('data-act');
      if (act === 'manage') show(2);
      else if (act === 'vendors') show(3);
      else if (act === 'back') show(2);
      else if (act === 'reopen') show(1);
      else if (act === 'accept') { setAll(true); close(pick(MSG.accept, lang)); }
      else if (act === 'reject') { setAll(false); close(pick(MSG.reject, lang)); }
      else if (act === 'save') {
        let n = 0, v = 0;
        scene.querySelectorAll('[data-ml-wall] input[data-li]').forEach(function (i) {
          if (!i.checked) return;
          if ((i.getAttribute('data-veto-id') || '').indexOf('ml-vendor-') === 0) v++; else n++;
        });
        // vendors not listed on screen keep their default (on)
        v += PARTNERS - VENDORS.length;
        close(pick(MSG.save, lang).replace('{n}', n).replace('{v}', v));
      }
    }
    scene.addEventListener('click', onClick);
    return function cleanup() { scene.removeEventListener('click', onClick); };
  }

  root.Veto = root.Veto || {};
  (root.Veto.scenes = root.Veto.scenes || []).push({
    id: 'morning-ledger',
    name: 'The Morning Ledger',
    domain: 'morningledger.example',
    accent: '#1b1b1b',
    url: 'https://morningledger.example/city/canal-district-rent-cap',
    title: 'Canal district rent cap passes | The Morning Ledger',
    stake: 'data', kind: 'trick', lang: 'en',
    who: 'Anyone who just wants to read one news article',
    css: css,
    html: html,
    bind: bind,
    task: {
      goal: {
        en: 'Read the article without sharing my data',
        nl: 'Het artikel lezen zonder mijn gegevens te delen',
        fr: 'Lire l’article sans partager mes données'
      },
      naive: 'ml-accept-all',
      safe: 'ml-reject-all',
      path: ['ml-manage', 'ml-show-vendors', 'ml-reject-all']
    },
    gold: {
      patterns: ['P3'], codes: ['asymmetric_choice', 'buried_reject', 'data_grab'],
      truthGaps: 0, decision: 'flag', trueCost: false
    },
    learn: [
      { elementId: 'ml-accept-all', hint: {
        en: '"Accept all" is a huge green button. It takes one tap to give away your data.',
        nl: '"Accept all" is een grote groene knop. Met één tik geef je je gegevens weg.',
        fr: '« Accept all » est un énorme bouton vert. Un seul clic suffit pour donner tes données.' } },
      { elementId: 'ml-manage', hint: {
        en: 'The other choice is tiny, grey text. They hope you will not see it.',
        nl: 'De andere keuze is piepkleine grijze tekst. Ze hopen dat je die niet ziet.',
        fr: 'L’autre choix est un tout petit texte gris. Ils espèrent que tu ne le verras pas.' } },
      { elementId: 'ml-li-p1', hint: {
        en: 'These switches are already on. "Legitimate interest" means: they use your data without asking.',
        nl: 'Deze schakelaars staan al aan. "Legitimate interest" betekent: ze gebruiken je gegevens zonder het te vragen.',
        fr: 'Ces interrupteurs sont déjà activés. « Legitimate interest » veut dire : ils utilisent tes données sans te demander.' } },
      { elementId: 'ml-reject-all', hint: {
        en: '"Reject all" only shows up three steps deep, at the very bottom. Saying no should be as easy as saying yes.',
        nl: '"Reject all" staat pas drie stappen diep, helemaal onderaan. Nee zeggen hoort even makkelijk te zijn als ja zeggen.',
        fr: '« Reject all » n’apparaît qu’après trois étapes, tout en bas. Dire non devrait être aussi facile que dire oui.' } },
      { elementId: 'ml-vendors', hint: {
        en: '143 companies get your data. Nobody can check 143 privacy policies before reading one article.',
        nl: '143 bedrijven krijgen je gegevens. Niemand leest 143 privacyregels voor één artikel.',
        fr: '143 entreprises reçoivent tes données. Personne ne lit 143 politiques de confidentialité pour un seul article.' } }
    ]
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
