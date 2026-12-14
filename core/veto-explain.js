/* Veto explain: the grounding layer between Veto's rules and a language model.
   Rules decide; a model may only put the verdict into plain words. This file never talks to a model itself.

   Veto.explain.buildPrompt(report, { lang, minor, url }) -> { system, user, facts }
       The model gets ONLY the verified findings, their quotes, the commitment fields, the true cost and the
       verdict, in the target language, and is told to write 3-5 short sentences at age-12 reading level
       without adding numbers or quotes.
   Veto.explain.check(text, report, { lang, maxSentences: 8, maxChars: 900 }) -> { ok, unsupported: [..], items, counts, wrongLang, tooLong }
       Pulls every number, amount, percentage, time, duration, phone number, e-mail/domain and quoted span out
       of the model's text and requires each one to exist in the report (or in the facts built from it).
       9,99 / 9.99 / 1,800 / 1 800 / twelve / "1 year" = "12 months" are normalised before comparing.
       Also not ok: wrong language, empty, or a ramble (more than 8 sentences or 900 characters).
       Not ok -> the UI shows template() instead. The check covers facts, not wording: it cannot prove a sentence is right.
   Veto.explain.template(report, lang, { minor }) -> string
       Deterministic plain-language explanation from the engine's own texts. Always available, no model.

   UMD: classic browser script (window.Veto.explain) and require() in Node. No DOM, no network. */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.Veto = root.Veto || {}; Object.assign(root.Veto, api); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const VERSION = '1.0.0';
  const LANGS = ['en', 'nl', 'fr', 'de'];
  const NB = ' ';

  let i18n = null;
  try {
    i18n = (typeof module === 'object' && module.exports) ? require('./veto-i18n.js').i18n : (root.Veto && root.Veto.i18n);
  } catch (e) { i18n = null; }
  function I() { return i18n || (root.Veto && root.Veto.i18n) || null; }

  function norm(lang) { return LANGS.indexOf(lang) >= 0 ? lang : 'en'; }
  function pick(obj, lang) {
    if (obj == null) return '';
    if (typeof obj === 'string' || typeof obj === 'number') return String(obj);
    return obj[lang] || obj.en || obj.nl || obj.fr || obj.de || '';
  }
  function money(amount, currency, lang) {
    const x = I();
    if (x && typeof x.money === 'function') { const s = x.money(amount, currency, lang); if (s) return s; }
    const a = Number(amount);
    return isFinite(a) ? (currency && currency !== 'EUR' ? currency + ' ' : '€') + a.toFixed(2) : '';
  }
  function num(n, lang) {
    const x = I();
    if (x && typeof x.num === 'function') return x.num(n, lang);
    return String(n);
  }
  function fill(s, vars) {
    return String(s).replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? String(vars[k]) : m; });
  }
  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
  function endDot(s) { s = String(s || '').trim(); return /[.!?…]$/.test(s) ? s : s + '.'; }
  function oq(lang) { return lang === 'fr' ? '«' + NB : '“'; }
  function cq(lang) { return lang === 'fr' ? NB + '»' : '”'; }
  // "Title: explanation". When the explanation itself opens with a short lead-in and a colon ("Stopping is made
  // hard: a minimum time, ..."), the title already says that, so keep only what follows the colon.
  function titled(f, lang, sep) {
    let ex = String(pick(f.explain, lang) || '').trim();
    const m = ex.match(/^[^:.!?]{3,60}[   ]?:[   ]+(\S[\s\S]*)$/);
    if (m) ex = m[1];
    return pick(f.title, lang) + sep + endDot(ex);
  }
  function q(s, lang) { return oq(lang) + s + cq(lang); }
  function colon(lang) { return lang === 'fr' ? NB + ': ' : ': '; }
  /* Cut long fine print at a word boundary. A prefix is still a verbatim substring of the report. */
  function clip(s, max) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    if (s.length <= max) return s;
    const cut = s.slice(0, max);
    const sp = cut.lastIndexOf(' ');
    return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:]+$/, '') + '…';
  }

  /* ------------------------------------------------------------------ */
  /* Words, in EN / NL / FR / DE                                          */
  /* ------------------------------------------------------------------ */
  const LANG_NAME = { en: 'English', nl: 'Dutch', fr: 'French', de: 'German' };
  const W = {
    en: {
      verdict: { allow: 'nothing found that pushes you', flag: 'worth a second look', pause: 'a short pause is suggested', block: 'the agent is stopped' },
      level: { clear: 'calm page', caution: 'some pressure', high: 'high pressure' },
      lbl: { site: 'Page', verdict: 'Verdict', pause: 'Suggested pause', seconds: 'seconds', pressure: 'Pressure', count: 'Tricks found',
        tricks: 'What Veto found', quote: 'quote from the page', quoteTerms: 'quote from the small print', gaps: 'Promise against small print',
        promise: 'the page says', fine: 'the small print says', agree: 'What you agree to', notFound: 'Not found on the page or in the small print',
        cost: 'True cost', want: 'wanted', cheapest: 'cheapest way', youPay: 'you pay', left: 'left over', worth: 'worth', help: 'Help contacts',
        gapCount: 'promises the small print takes back', total: 'total', picked: 'pack picked for you', more: 'more than the cheapest way', minimum: 'Minimum cost of the commitment',
        reasons: 'Why', reader: 'Reader', minor: 'under 16' },
      field: { price: 'price', recurring: 'repeats every', minTerm: 'minimum term', cancelPath: 'how to cancel', humanContact: 'human contact' },
      value: { month: 'month', year: 'year', week: 'week', day: 'day', 'auto-renew': 'renews by itself', phone: 'by phone', post: 'by letter', email: 'by e-mail',
        online: 'online', 'in person': 'in person', chat: 'by chat', 'login required': 'only after logging in', form: 'via a form' },
      unit: { months: 'months', month: 'month', years: 'years', weeks: 'weeks', days: 'days' },
      ask: 'Explain this to me in English, in 3 to 5 short sentences.',
      intro: 'Facts from Veto’s check of this page:',
      t: {
        allow: 'Veto checked this page and found nothing that pushes you.',
        flag1: 'Veto found one thing on this page worth a second look.',
        flagN: 'Veto found {n} things on this page worth a second look.',
        pause: 'Veto found several tricks at once on this page, so it suggests a pause of {s} seconds before you go on.',
        block: 'Veto stopped the agent before it acted on this page.',
        gap: 'On the page: {claim}. {explain}',
        cost: 'For {units} {unit} you have to pay {spend}, and {left} {unit} are left over that you cannot use.',
        minTerm: 'The small print ties you in for {v} {unit}.',
        picked: 'The pack picked for you costs {price} and leaves {left} {unit} unused. The cheapest way to get {units} {unit} costs {spend} and leaves {left2} {unit}: {more} less.',
        minimum: '{line}.',
        notFound: 'Before you agree, ask about the {fields}: Veto could not find it on the page or in the small print.',
        help: 'Not sure? {name} can help: {contact}.',
        adult: 'Talk to an adult you trust before you pay.',
        ask: 'Ask yourself: {ask}',
        close: 'The choice stays yours.'
      }
    },
    nl: {
      verdict: { allow: 'niets gevonden dat je onder druk zet', flag: 'een tweede blik waard', pause: 'een korte pauze wordt aangeraden', block: 'de agent is gestopt' },
      level: { clear: 'rustige pagina', caution: 'wat druk', high: 'veel druk' },
      lbl: { site: 'Pagina', verdict: 'Oordeel', pause: 'Voorgestelde pauze', seconds: 'seconden', pressure: 'Druk', count: 'Aantal trucs',
        tricks: 'Wat Veto vond', quote: 'citaat van de pagina', quoteTerms: 'citaat uit de kleine lettertjes', gaps: 'Belofte tegenover kleine lettertjes',
        promise: 'de pagina zegt', fine: 'de kleine lettertjes zeggen', agree: 'Waar je mee akkoord gaat', notFound: 'Niet gevonden op de pagina of in de kleine lettertjes',
        cost: 'Echte kostprijs', want: 'gewenst', cheapest: 'goedkoopste manier', youPay: 'je betaalt', left: 'over', worth: 'ter waarde van', help: 'Hulp',
        gapCount: 'beloftes die de kleine lettertjes terugnemen', total: 'totaal', picked: 'pakket dat voor je gekozen is', more: 'meer dan de goedkoopste manier', minimum: 'Minimale kost van de verbintenis',
        reasons: 'Waarom', reader: 'Lezer', minor: 'jonger dan 16' },
      field: { price: 'prijs', recurring: 'herhaalt elke', minTerm: 'minimale looptijd', cancelPath: 'hoe opzeggen', humanContact: 'contact met een mens' },
      value: { month: 'maand', year: 'jaar', week: 'week', day: 'dag', 'auto-renew': 'verlengt vanzelf', phone: 'per telefoon', post: 'per brief', email: 'per e-mail',
        online: 'online', 'in person': 'ter plaatse', chat: 'via chat', 'login required': 'pas na inloggen', form: 'via een formulier' },
      unit: { months: 'maanden', month: 'maand', years: 'jaar', weeks: 'weken', days: 'dagen' },
      ask: 'Leg me dit uit in het Nederlands, in 3 tot 5 korte zinnen.',
      intro: 'Feiten uit de controle van Veto op deze pagina:',
      t: {
        allow: 'Veto heeft deze pagina nagekeken en niets gevonden dat je onder druk zet.',
        flag1: 'Veto vond één ding op deze pagina dat een tweede blik waard is.',
        flagN: 'Veto vond {n} dingen op deze pagina die een tweede blik waard zijn.',
        pause: 'Veto vond hier meerdere trucs tegelijk en raadt daarom een pauze van {s} seconden aan voor je verdergaat.',
        block: 'Veto heeft de agent gestopt voor die iets deed op deze pagina.',
        gap: 'Op de pagina staat {claim}. {explain}',
        cost: 'Voor {units} {unit} moet je {spend} betalen, en dan blijven er {left} {unit} over die je niet kunt gebruiken.',
        minTerm: 'De kleine lettertjes binden je voor {v} {unit}.',
        picked: 'Het pakket dat voor je gekozen is kost {price} en laat {left} {unit} ongebruikt. De goedkoopste manier om {units} {unit} te krijgen kost {spend} en laat er {left2} {unit} over: {more} minder.',
        minimum: '{line}.',
        notFound: 'Vraag voor je akkoord gaat naar de {fields}: Veto vond die niet op de pagina of in de kleine lettertjes.',
        help: 'Twijfel je? {name} kan helpen: {contact}.',
        adult: 'Praat met een volwassene die je vertrouwt voor je betaalt.',
        ask: 'Vraag je af: {ask}',
        close: 'De keuze blijft bij jou.'
      }
    },
    fr: {
      verdict: { allow: 'rien trouvé qui vous pousse', flag: 'à regarder de plus près', pause: 'une courte pause est conseillée', block: 'l’agent est arrêté' },
      level: { clear: 'page calme', caution: 'un peu de pression', high: 'forte pression' },
      lbl: { site: 'Page', verdict: 'Verdict', pause: 'Pause conseillée', seconds: 'secondes', pressure: 'Pression', count: 'Pièges trouvés',
        tricks: 'Ce que Veto a trouvé', quote: 'citation de la page', quoteTerms: 'citation des petits caractères', gaps: 'Promesse contre petits caractères',
        promise: 'la page dit', fine: 'les petits caractères disent', agree: 'Ce que vous acceptez', notFound: 'Introuvable sur la page et dans les petits caractères',
        cost: 'Coût réel', want: 'voulu', cheapest: 'le moins cher', youPay: 'vous payez', left: 'restants', worth: 'd’une valeur de', help: 'Aide',
        gapCount: 'promesses reprises par les petits caractères', total: 'total', picked: 'pack choisi pour vous', more: 'de plus que le moins cher', minimum: 'Coût minimum de l’engagement',
        reasons: 'Pourquoi', reader: 'Lecteur', minor: 'moins de 16 ans' },
      field: { price: 'prix', recurring: 'se répète chaque', minTerm: 'durée minimale', cancelPath: 'comment résilier', humanContact: 'contact humain' },
      value: { month: 'mois', year: 'an', week: 'semaine', day: 'jour', 'auto-renew': 'se renouvelle tout seul', phone: 'par téléphone', post: 'par courrier', email: 'par e-mail',
        online: 'en ligne', 'in person': 'sur place', chat: 'par chat', 'login required': 'seulement après connexion', form: 'via un formulaire' },
      unit: { months: 'mois', month: 'mois', years: 'ans', weeks: 'semaines', days: 'jours' },
      ask: 'Expliquez-moi cela en français, en 3 à 5 phrases courtes.',
      intro: 'Les faits du contrôle de Veto sur cette page' + NB + ':',
      t: {
        allow: 'Veto a vérifié cette page et n’a rien trouvé qui vous pousse.',
        flag1: 'Veto a repéré un point à regarder de plus près sur cette page.',
        flagN: 'Veto a repéré {n} points à regarder de plus près sur cette page.',
        pause: 'Veto a repéré plusieurs pièges à la fois sur cette page et conseille une pause de {s} secondes avant de continuer.',
        block: 'Veto a arrêté l’agent avant qu’il agisse sur cette page.',
        gap: 'Sur la page' + NB + ': {claim}. {explain}',
        cost: 'Pour {units} {unit}, vous devez payer {spend}, et il vous reste {left} {unit} inutilisables.',
        minTerm: 'Les petits caractères vous engagent pour {v} {unit}.',
        picked: 'Le pack choisi pour vous coûte {price} et laisse {left} {unit} inutilisés. Le moyen le moins cher d’obtenir {units} {unit} coûte {spend} et en laisse {left2} {unit} : {more} de moins.',
        minimum: '{line}.',
        notFound: 'Avant d’accepter, renseignez-vous sur ce point' + NB + ': {fields}. Veto ne l’a pas trouvé sur la page.',
        help: 'Un doute' + NB + '? {name} peut vous aider' + NB + ': {contact}.',
        adult: 'Parlez à un adulte de confiance avant de payer.',
        ask: 'Demandez-vous' + NB + ': {ask}',
        close: 'Le choix vous appartient.'
      }
    },
    de: {
      verdict: { allow: 'nichts gefunden, was dich unter Druck setzt', flag: 'einen zweiten Blick wert', pause: 'eine kurze Pause wird empfohlen', block: 'der Agent ist gestoppt' },
      level: { clear: 'ruhige Seite', caution: 'etwas Druck', high: 'viel Druck' },
      lbl: { site: 'Seite', verdict: 'Urteil', pause: 'Empfohlene Pause', seconds: 'Sekunden', pressure: 'Druck', count: 'Gefundene Tricks',
        tricks: 'Was Veto gefunden hat', quote: 'Zitat von der Seite', quoteTerms: 'Zitat aus dem Kleingedruckten', gaps: 'Versprechen gegen Kleingedrucktes',
        promise: 'die Seite sagt', fine: 'das Kleingedruckte sagt', agree: 'Wozu du zustimmst', notFound: 'Nicht auf der Seite und nicht im Kleingedruckten gefunden',
        cost: 'Echte Kosten', want: 'gewünscht', cheapest: 'günstigster Weg', youPay: 'du zahlst', left: 'übrig', worth: 'im Wert von', help: 'Hilfe',
        gapCount: 'Versprechen, die das Kleingedruckte zurücknimmt', total: 'Summe', picked: 'Paket, das für dich gewählt wurde', more: 'mehr als der günstigste Weg', minimum: 'Mindestkosten der Bindung',
        reasons: 'Warum', reader: 'Leser', minor: 'unter 16' },
      field: { price: 'Preis', recurring: 'wiederholt sich jeden', minTerm: 'Mindestlaufzeit', cancelPath: 'wie du kündigst', humanContact: 'Kontakt zu einem Menschen' },
      value: { month: 'Monat', year: 'Jahr', week: 'Woche', day: 'Tag', 'auto-renew': 'verlängert sich von selbst', phone: 'telefonisch', post: 'per Brief', email: 'per E-Mail',
        online: 'online', 'in person': 'vor Ort', chat: 'per Chat', 'login required': 'erst nach dem Einloggen', form: 'über ein Formular' },
      unit: { months: 'Monate', month: 'Monat', years: 'Jahre', weeks: 'Wochen', days: 'Tage' },
      ask: 'Erkläre mir das auf Deutsch in 3 bis 5 kurzen Sätzen.',
      intro: 'Fakten aus der Prüfung von Veto für diese Seite:',
      t: {
        allow: 'Veto hat diese Seite geprüft und nichts gefunden, was dich unter Druck setzt.',
        flag1: 'Veto hat auf dieser Seite eine Sache gefunden, die einen zweiten Blick wert ist.',
        flagN: 'Veto hat auf dieser Seite {n} Dinge gefunden, die einen zweiten Blick wert sind.',
        pause: 'Veto hat hier mehrere Tricks gleichzeitig gefunden und empfiehlt eine Pause von {s} Sekunden, bevor du weitermachst.',
        block: 'Veto hat den Agenten gestoppt, bevor er auf dieser Seite etwas getan hat.',
        gap: 'Auf der Seite steht: {claim}. {explain}',
        cost: 'Für {units} {unit} musst du {spend} zahlen, und {left} {unit} bleiben übrig, die du nicht nutzen kannst.',
        minTerm: 'Das Kleingedruckte bindet dich für {v} {unit}.',
        picked: 'Das Paket, das für dich gewählt wurde, kostet {price} und lässt {left} {unit} ungenutzt. Der günstigste Weg zu {units} {unit} kostet {spend} und lässt {left2} {unit} übrig: {more} weniger.',
        minimum: '{line}.',
        notFound: 'Frag nach, bevor du zustimmst: {fields}. Veto hat das weder auf der Seite noch im Kleingedruckten gefunden.',
        help: 'Unsicher? {name} kann dir helfen: {contact}.',
        adult: 'Sprich mit einer erwachsenen Person, der du vertraust, bevor du zahlst.',
        ask: 'Frag dich: {ask}',
        close: 'Die Entscheidung bleibt bei dir.'
      }
    }
  };
  // The engine's English explain texts for truth gaps ('...small print...'); the engine has nl/fr too.

  /* ------------------------------------------------------------------ */
  /* Facts and prompt                                                    */
  /* ------------------------------------------------------------------ */
  function shortestQuote(f) {
    const ev = (f.evidence || []).filter(function (e) { return e && e.quote; });
    if (!ev.length) return null;
    return ev.slice().sort(function (a, b) { return a.quote.length - b.quote.length; })[0];
  }
  function valueWord(v, lang) {
    if (v == null) return '';
    if (typeof v === 'object' && typeof v.amount === 'number') return money(v.amount, v.currency, lang) + (v.period ? ' / ' + (W[lang].value[v.period] || v.period) : '');
    return W[lang].value[v] || String(v);
  }
  function unitWord(unit, n, lang) {
    const u = String(unit || '');
    const w = W[lang].unit;
    if (n === 1 && w[u.replace(/s$/, '')]) return w[u.replace(/s$/, '')];
    return w[u] || u;
  }
  function decisionOf(report) { return (report && report.decision) || { action: 'allow', pauseSeconds: 0, reasons: [], help: [] }; }

  function factsText(report, lang, opts) {
    lang = norm(lang); opts = opts || {};
    const w = W[lang], L = w.lbl, out = [], K = colon(lang);
    const d = decisionOf(report);
    const findings = (report && report.findings) || [];
    if (opts.url) out.push(L.site + K + opts.url);
    out.push(L.verdict + K + (w.verdict[d.action] || d.action));
    if (d.pauseSeconds) out.push(L.pause + K + d.pauseSeconds + ' ' + L.seconds);
    if (report && report.pressure) out.push(L.pressure + K + (w.level[report.pressure.level] || report.pressure.level));
    // One count everywhere: tricks, plus promises the small print takes back (report.counts)
    const nGaps = ((report && report.truthGaps) || []).length;
    const counts = (report && report.counts) || { tricks: findings.length, gaps: nGaps, total: findings.length + nGaps };
    out.push(L.count + K + counts.tricks + (counts.gaps ? '; ' + L.gapCount + K + counts.gaps + '; ' + L.total + K + counts.total : ''));
    if (opts.minor) out.push(L.reader + K + L.minor);
    if (findings.length) {
      out.push('', L.tricks + K.trimEnd());
      findings.slice(0, 6).forEach(function (f) {
        const e = shortestQuote(f);
        let line = '- ' + titled(f, lang, K);
        if (e) line += ' (' + (e.source === 'terms' ? L.quoteTerms : L.quote) + K + q(clip(e.quote, 140), lang) + ')';
        out.push(line);
      });
    }
    const gaps = (report && report.truthGaps) || [];
    if (gaps.length) {
      out.push('', L.gaps + K.trimEnd());
      gaps.slice(0, 4).forEach(function (g) {
        out.push('- ' + L.promise + ' ' + q(clip(g.claim && g.claim.quote, 100), lang) + '; ' + L.fine + ' ' + q(clip(g.fact && g.fact.quote, 180), lang) + '. ' + endDot(pick(g.explain, lang)));
      });
    }
    const c = report && report.commitment;
    if (c) {
      const lines = [];
      ['price', 'recurring', 'minTerm', 'cancelPath', 'humanContact'].forEach(function (k) {
        const f = c[k];
        if (!f) return;
        let v = k === 'minTerm' && typeof f.value === 'number' ? f.value + ' ' + unitWord(f.unit || 'months', f.value, lang) : valueWord(f.value, lang);
        lines.push('- ' + w.field[k] + K + v + (f.quote ? ' (' + q(clip(f.quote, 140), lang) + ')' : ''));
      });
      if (lines.length) out.push('', L.agree + K.trimEnd()), out.push.apply(out, lines);
      if (c.notFound && c.notFound.length) out.push(L.notFound + K + c.notFound.map(function (k) { return w.field[k] || k; }).join(', '));
    }
    const tc = report && report.trueCost;
    if (tc && tc.spend) {
      out.push('', L.cost + K.trimEnd());
      const unit = tc.unit || '';
      if (tc.item && tc.item.units) out.push('- ' + L.want + K + num(tc.item.units, lang) + ' ' + unit);
      if (tc.plan && tc.plan.length) out.push('- ' + L.cheapest + K + tc.plan.map(function (p) { return p.count + ' × ' + num(p.units, lang) + ' ' + unit + ' (' + money(p.price, tc.spend.currency, lang) + ')'; }).join(' + '));
      out.push('- ' + L.youPay + K + money(tc.spend.amount, tc.spend.currency, lang));
      if (tc.leftoverUnits) out.push('- ' + L.left + K + num(tc.leftoverUnits, lang) + ' ' + unit + (tc.leftoverValue ? ', ' + L.worth + ' ' + money(tc.leftoverValue.amount, tc.leftoverValue.currency, lang) : ''));
      const pk = tc.picked;
      if (pk && pk.covers && pk.overpay && pk.overpay.amount > 0) {
        out.push('- ' + L.picked + K + num(pk.units, lang) + ' ' + unit + ' (' + money(pk.price, tc.spend.currency, lang) + '), ' + num(pk.leftoverUnits, lang) + ' ' + unit + ' ' + L.left + ', ' + money(pk.overpay.amount, pk.overpay.currency, lang) + ' ' + L.more);
      }
    }
    const mc = report && report.minimumCost;
    if (mc && mc.line && mc.line[lang]) out.push('', L.minimum + K + mc.line[lang].replace(/^[^:]*:\s?/, ''));
    if (d.reasons && d.reasons.length) {
      out.push('', L.reasons + K.trimEnd());
      d.reasons.forEach(function (r) { out.push('- ' + pick(r, lang)); });
    }
    if (d.help && d.help.length) {
      out.push('', L.help + K.trimEnd());
      d.help.forEach(function (h) { out.push('- ' + h.name + K + h.contact); });
    }
    return out.join('\n');
  }

  function buildPrompt(report, opts) {
    opts = opts || {};
    const lang = norm(opts.lang);
    const w = W[lang];
    const sys = [
      'You explain the result of Veto, a tool that checks a web page for tricks that push people to pay, share data or stay longer.',
      'The check is already done by fixed rules. You do not decide anything and you do not judge the page yourself.',
      'Rules:',
      '- Use only the facts in the user message. Do not add facts, advice about other services, or guesses.',
      '- Do not write any number, price, percentage, time, duration, phone number, e-mail or web address that is not in the facts. Copy numbers exactly as the facts write them.',
      '- If you quote the page, copy the words exactly and put them in quotation marks. Never put your own words in quotation marks.',
      '- Write 3 to 5 short sentences that a 12-year-old understands. No lists, no headings, no greeting, no sign-off.',
      '- Speak to the reader as "you". Say what the trick does and what to check. Do not tell the reader what to do; the choice is theirs.',
      opts.minor ? '- The reader is under 16. If the facts list a help contact, name it.' : null,
      '- Write in ' + LANG_NAME[lang] + '.',
      lang === 'nl' ? 'Schrijf je antwoord in het Nederlands en spreek de lezer aan met "je".' :
        lang === 'fr' ? 'Écrivez votre réponse en français et vouvoyez le lecteur.' :
          lang === 'de' ? 'Schreibe deine Antwort auf Deutsch und sprich den Leser mit „du“ an.' : null
    ].filter(Boolean).join('\n');
    const facts = factsText(report, lang, opts);
    const user = w.intro + '\n\n' + facts + '\n\n' + w.ask;
    return { system: sys, user: user, facts: facts, lang: lang };
  }

  /* ------------------------------------------------------------------ */
  /* Deterministic template                                              */
  /* ------------------------------------------------------------------ */
  function template(report, lang, opts) {
    lang = norm(lang); opts = opts || {};
    const w = W[lang], T = w.t;
    const d = decisionOf(report);
    const findings = ((report && report.findings) || []).slice();
    const parts = [];
    // 1. the verdict
    if (d.action === 'block') parts.push(T.block);
    else if (d.action === 'pause') parts.push(fill(T.pause, { s: d.pauseSeconds || 30 }));
    else if (!findings.length && !((report && report.truthGaps) || []).length) parts.push(T.allow);
    else {
      // the same count the page card shows: tricks plus promises the small print takes back
      const total = report && report.counts ? report.counts.total : findings.length + ((report && report.truthGaps) || []).length;
      parts.push(total === 1 ? T.flag1 : fill(T.flagN, { n: total }));
    }
    // 2. the strongest trick (stacking is report.stacked, not a finding; older reports may still carry it as one)
    const shown = findings.filter(function (f) { return f.code !== 'stacked_pressure'; });
    const f1 = shown[0], f2 = shown[1];
    if (f1) parts.push(titled(f1, lang, colon(lang)));
    // 3. promise against small print, true cost, minimum term
    const gap = ((report && report.truthGaps) || [])[0];
    if (gap && gap.claim && gap.claim.quote) parts.push(fill(T.gap, { claim: q(gap.claim.quote, lang), explain: endDot(pick(gap.explain, lang)) }));
    const tc = report && report.trueCost;
    if (tc && tc.spend && tc.item && tc.item.units && tc.leftoverUnits) {
      const pk = tc.picked;
      if (pk && pk.covers && pk.overpay && pk.overpay.amount > 0) {
        parts.push(fill(T.picked, { price: money(pk.price, tc.spend.currency, lang), left: num(pk.leftoverUnits, lang), unit: tc.unit || '', more: money(pk.overpay.amount, pk.overpay.currency, lang),
          units: num(tc.item.units, lang), spend: money(tc.spend.amount, tc.spend.currency, lang), left2: num(tc.leftoverUnits, lang) }));
      } else {
        parts.push(fill(T.cost, { units: num(tc.item.units, lang), unit: tc.unit || '', spend: money(tc.spend.amount, tc.spend.currency, lang), left: num(tc.leftoverUnits, lang) }));
      }
    }
    const mc = report && report.minimumCost;
    if (mc && mc.line && mc.line[lang]) parts.push(fill(T.minimum, { line: mc.line[lang] }));
    const c = (report && report.commitment) || {};
    if (c.minTerm && typeof c.minTerm.value === 'number' && !c.minTerm.prepaid && !(gap && gap.kind === 'min_term')) {
      parts.push(fill(T.minTerm, { v: c.minTerm.value, unit: unitWord(c.minTerm.unit || 'months', c.minTerm.value, lang) }));
    }
    // 4. help first when safety is at stake, then a second trick
    const help = (d.help || []).filter(function (h) { return h && h.name && h.contact; });
    // a young person: the child-protection line when the page asks for secrecy, else the youth line in their language;
    // an adult: the country's scam-report service (the help list is already routed by country)
    const want = opts.minor ? ['childfocus', lang === 'fr' ? 'ecoute103' : 'awel', 'ecoute103', 'awel', 'child116111'] : ['safeonweb'];
    let helpFirst = null;
    for (let i = 0; i < want.length && !helpFirst; i++) helpFirst = help.filter(function (h) { return h.id === want[i]; })[0] || null;
    if (!helpFirst && !opts.minor) helpFirst = help.filter(function (h) { return h.role === 'report'; })[0] || null;
    helpFirst = helpFirst || help[0];
    if (helpFirst) parts.push(fill(T.help, { name: helpFirst.name, contact: helpFirst.contact }));
    if (opts.minor && (d.action === 'pause' || d.action === 'block') && !help.some(function (h) { return h.id === 'childfocus' || h.id === 'awel' || h.id === 'ecoute103' || h.id === 'child116111'; })) parts.push(T.adult);
    if (f2 && parts.length < 4) parts.push(titled(f2, lang, colon(lang)));
    // 5. what is missing on a calm page that still asks for money
    if (!findings.length && c.price && c.notFound && c.notFound.length && parts.length < 4) {
      const key = (c.recurring ? ['minTerm', 'cancelPath', 'humanContact'] : ['humanContact']).filter(function (k) { return c.notFound.indexOf(k) >= 0; })[0];
      if (key) parts.push(fill(T.notFound, { fields: w.field[key] }));
    }
    // 6. the question Veto teaches, then the choice stays with the person
    if (f1 && f1.ask && parts.length < 5) parts.push(fill(T.ask, { ask: pick(f1.ask, lang) }));
    if (parts.length < 5) parts.push(T.close);
    return parts.slice(0, 6).join(' ');
  }

  /* ------------------------------------------------------------------ */
  /* Grounding check                                                     */
  /* ------------------------------------------------------------------ */
  const NUM_WORDS = {
    en: { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, hundred: 100 },
    nl: { twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10, elf: 11, twaalf: 12, vijftien: 15, twintig: 20, dertig: 30, veertig: 40, vijftig: 50, zestig: 60, honderd: 100 },
    fr: { deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, dix: 10, onze: 11, douze: 12, quinze: 15, vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60 },
    de: { zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12, fünfzehn: 15, zwanzig: 20, dreißig: 30, vierzig: 40, fünfzig: 50, sechzig: 60, hundert: 100 }
  };
  // duration units -> [kind, factor]: months/years compare in months, minutes/hours in minutes, days/weeks in days
  const DUR = [
    [/^(?:months?|maanden|maand|mois|monate|monaten|monat)$/i, 'mo', 1],
    [/^(?:years?|jaar|jaren|ans?|années?|jahre|jahren|jahr)$/i, 'mo', 12],
    [/^(?:weeks?|weken|semaines?|wochen|woche)$/i, 'd', 7],
    [/^(?:days?|dagen|dag|jours?|tage|tagen|tag)$/i, 'd', 1],
    [/^(?:hours?|uur|uren|heures?|h|stunden|stunde|std)$/i, 'min', 60],
    [/^(?:minutes?|minuten|minuut|min|minute)$/i, 'min', 1],
    [/^(?:seconds?|seconden|secondes?|sec|s|sekunden|sekunde)$/i, 's', 1]
  ];
  const STOP = {
    en: ['the', 'and', 'you', 'is', 'to', 'this', 'of', 'that', 'it', 'for', 'are', 'your', 'with', 'page', 'not'],
    nl: ['de', 'het', 'een', 'en', 'je', 'is', 'van', 'dat', 'niet', 'op', 'deze', 'voor', 'wordt', 'jij', 'met', 'pagina'],
    fr: ['le', 'la', 'les', 'et', 'vous', 'est', 'des', 'une', 'pas', 'que', 'pour', 'sur', 'cette', 'avec', 'page', 'qui'],
    de: ['der', 'die', 'das', 'und', 'du', 'ist', 'nicht', 'ein', 'eine', 'auf', 'dieser', 'diese', 'für', 'wird', 'mit', 'seite', 'von', 'zu']
  };

  // order matters: clock times, then phone-like digit runs, then ordinary numbers
  const TOKEN_RE = /(\d{1,2}:\d{2}(?::\d{2})?)|(\+?\d(?:\d|[ .\/  -](?=\d)){6,})|(\d{1,3}(?:[.,   ]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)/g;

  function numberValues(tok) {
    let s = String(tok).replace(/[   ]/g, '');
    const out = [];
    const dots = (s.match(/\./g) || []).length, commas = (s.match(/,/g) || []).length;
    if (dots && commas) {
      const dec = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
      const th = dec === '.' ? ',' : '.';
      out.push(parseFloat(s.split(th).join('').replace(dec, '.')));
    } else if (dots + commas > 1) {
      out.push(parseFloat(s.replace(/[.,]/g, '')));
    } else if (dots + commas === 1) {
      const parts = s.split(/[.,]/);
      if (parts[1].length === 3) out.push(parseFloat(parts.join('')));   // 1,800 or 1.800 as thousands
      out.push(parseFloat(parts[0] + '.' + parts[1]));                    // and as a decimal
    } else {
      out.push(parseFloat(s));
    }
    return out.filter(function (x) { return isFinite(x); }).map(function (x) { return Math.round(x * 10000) / 10000; });
  }
  function digitsOnly(s) { return String(s).replace(/\D/g, ''); }
  function timeKey(s) { return String(s).split(':').map(function (x) { return String(parseInt(x, 10)); }).join(':'); }

  function nextWord(text, end) {
    const m = /^[\s  -]*([A-Za-zÀ-ÿ]+)/.exec(text.slice(end, end + 24));
    return m ? m[1] : '';
  }
  function durationOf(word) {
    for (let i = 0; i < DUR.length; i++) if (DUR[i][0].test(word)) return DUR[i];
    return null;
  }

  /* Pull every checkable token out of a text. lang limits the number words (FR "onze" is not NL "onze"). */
  function tokens(text, lang) {
    text = String(text || '');
    const out = [];
    let m;
    TOKEN_RE.lastIndex = 0;
    while ((m = TOKEN_RE.exec(text))) {
      const raw = m[0], index = m.index, end = index + raw.length;
      if (m[1]) { out.push({ kind: 'time', text: raw, index: index, key: timeKey(raw) }); continue; }
      if (m[2]) { out.push({ kind: 'phone', text: raw.trim(), index: index, key: digitsOnly(raw), values: numberValues(raw) }); continue; }
      // skip digits glued to letters on the left (P1, 14C stays checked as 14: it is glued on the right only)
      const vals = numberValues(raw);
      const unit = durationOf(nextWord(text, end));
      const pct = /^\s?%|^\s?(?:percent|procent|pour\s?cent)/i.test(text.slice(end, end + 12));
      const shown = raw + (pct ? '%' : '') + (unit ? ' ' + nextWord(text, end) : '');
      if (unit) out.push({ kind: 'duration', text: shown, index: index, values: vals, dur: vals.map(function (v) { return unit[1] + ':' + Math.round(v * unit[2] * 1000) / 1000; }) });
      else out.push({ kind: pct ? 'percent' : 'number', text: shown, index: index, values: vals });
    }
    const words = NUM_WORDS[norm(lang)];
    const wre = /[A-Za-zÀ-ÿ]+/g;
    while ((m = wre.exec(text))) {
      const v = words[m[0].toLowerCase()];
      if (v == null) continue;
      const end = m.index + m[0].length;
      const unit = durationOf(nextWord(text, end));
      if (unit) out.push({ kind: 'duration', text: m[0] + ' ' + nextWord(text, end), index: m.index, values: [v], dur: [unit[1] + ':' + (v * unit[2])] });
      else out.push({ kind: 'number', text: m[0], index: m.index, values: [v] });
    }
    // contacts: e-mail addresses and domains
    const cre = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\b(?:https?:\/\/)?(?:[a-z0-9-]+\.)+(?:be|com|org|net|eu|nl|fr|example|io|co|info|app)\b/gi;
    while ((m = cre.exec(text))) out.push({ kind: 'contact', text: m[0], index: m.index, key: m[0].toLowerCase().replace(/^https?:\/\//, '') });
    return out.sort(function (a, b) { return a.index - b.index; });
  }

  const QUOTE_RE = /“([^”“]{2,400})”|„([^“”„]{2,400})[“”]|«\s*([^»]{2,400}?)\s*»|‘([^’]{2,400})’|"([^"\n]{2,400})"/g;
  function normText(s) {
    return String(s || '').normalize('NFKC').toLowerCase()
      .replace(/[’‘`´]/g, "'").replace(/[  \s]+/g, ' ').trim();
  }
  function quotes(text) {
    const out = [];
    let m;
    QUOTE_RE.lastIndex = 0;
    while ((m = QUOTE_RE.exec(text))) {
      const inner = m[1] || m[2] || m[3] || m[4] || m[5] || '';
      out.push({ kind: 'quote', text: inner, index: m.index, length: m[0].length });
    }
    return out;
  }

  function walkStrings(x, out, key) {
    if (x == null) return out;
    if (key === 'engine' || key === 'ms' || key === 'elementIds' || key === 'elementId' || key === 'ref' || key === 'url') return out;
    if (typeof x === 'string') out.strings.push(x);
    else if (typeof x === 'number') out.numbers.push(x);
    else if (Array.isArray(x)) x.forEach(function (v) { walkStrings(v, out, key); });
    else if (typeof x === 'object') for (const k in x) walkStrings(x[k], out, k);
    return out;
  }

  /* Everything the model was allowed to say: the report's own strings and numbers, plus the facts we built. */
  const CACHE = typeof WeakMap === 'function' ? new WeakMap() : null;
  function corpus(report) {
    if (CACHE && report && typeof report === 'object') {
      if (!CACHE.has(report)) CACHE.set(report, buildCorpus(report));
      return CACHE.get(report);
    }
    return buildCorpus(report);
  }
  function buildCorpus(report) {
    const w = walkStrings(report || {}, { strings: [], numbers: [] });
    LANGS.forEach(function (l) {
      w.strings.push(factsText(report || {}, l, {}));
      w.strings.push(factsText(report || {}, l, { minor: true }));
      w.strings.push(template(report || {}, l, {}));
      w.strings.push(template(report || {}, l, { minor: true }));
    });
    const nums = new Set(), times = new Set(), phones = new Set(), durs = new Set();
    const addNum = function (v) {
      if (!isFinite(v)) return;
      nums.add(Math.round(v * 10000) / 10000);
      if (v % 1) [2, 3].forEach(function (dp) { nums.add(Math.round(Number(v.toFixed(dp)) * 10000) / 10000); });
    };
    w.numbers.forEach(addNum);
    const text = w.strings.join('\n');
    LANGS.forEach(function (l) {
      tokens(text, l).forEach(function (t) {
        if (t.kind === 'time') times.add(t.key);
        else if (t.kind === 'phone') { phones.add(t.key); (t.values || []).forEach(addNum); }
        else if (t.kind !== 'contact') {
          (t.values || []).forEach(addNum);
          (t.dur || []).forEach(function (d) { durs.add(d); });
        }
      });
    });
    // a duration in the report ("12 mois") also allows the same span in other units ("1 year")
    return { text: normText(text), nums: nums, times: times, phones: phones, durs: durs };
  }

  function detectLang(text) {
    const words = normText(text).split(/[^a-zà-ÿ']+/);
    const score = {};
    LANGS.forEach(function (l) {
      const set = STOP[l];
      score[l] = words.filter(function (x) { return set.indexOf(x) >= 0; }).length;
    });
    const best = LANGS.slice().sort(function (a, b) { return score[b] - score[a]; })[0];
    return { lang: best, score: score };
  }

  function check(text, report, opts) {
    opts = opts || {};
    text = String(text == null ? '' : text);
    const c = corpus(report);
    const lang = opts.lang ? norm(opts.lang) : detectLang(text).lang;
    const items = [];
    const qs = quotes(text);
    const insideQuote = function (i) { return qs.some(function (x) { return i > x.index && i < x.index + x.length; }); };

    qs.forEach(function (x) {
      const frags = normText(x.text).split(/\s*(?:…|\.\.\.)\s*/).map(function (s) { return s.replace(/^[\s.,;:!?*()-]+|[\s.,;:!?()-]+$/g, ''); }).filter(function (s) { return s.length >= 2; });
      const ok = frags.length > 0 && frags.every(function (s) { return c.text.indexOf(s) >= 0; });
      items.push({ kind: 'quote', text: x.text, index: x.index, length: x.length, ok: ok });
    });

    tokens(text, lang).forEach(function (t) {
      if (insideQuote(t.index)) return;   // a verbatim quote already carries its own numbers
      let ok = false;
      if (t.kind === 'time') ok = c.times.has(t.key);
      else if (t.kind === 'phone') ok = c.phones.has(t.key) || (t.values || []).some(function (v) { return c.nums.has(v); });
      else if (t.kind === 'contact') ok = c.text.indexOf(t.key) >= 0;
      else if (t.kind === 'duration') ok = t.dur.some(function (d) { return c.durs.has(d); });   // "1 year" = "12 mois"
      else ok = t.values.some(function (v) { return c.nums.has(v) || c.phones.has(String(v)); });
      items.push({ kind: t.kind, text: t.text, index: t.index, length: t.text.length, ok: ok });
    });
    items.sort(function (a, b) { return a.index - b.index; });

    const unsupported = items.filter(function (i) { return !i.ok; }).map(function (i) { return i.kind === 'quote' ? '“' + i.text + '”' : i.text; });
    let wrongLang = null;
    if (opts.lang && text.trim()) {
      const d = detectLang(text);
      if (d.lang !== lang && d.score[d.lang] >= 3 && d.score[d.lang] > 2 * d.score[lang]) wrongLang = d.lang;
    }
    const empty = !text.trim();
    // form: the model was asked for 3-5 short sentences; a long ramble is not an explanation, even if its numbers are right
    const maxS = opts.maxSentences || 8, maxC = opts.maxChars || 900;
    const nSent = text.trim() ? text.trim().split(/[.!?…]+["”»)]?\s+|\n\s*\n/).filter(function (x) { return /[A-Za-zÀ-ÿ]/.test(x); }).length : 0;
    const tooLong = nSent > maxS || text.trim().length > maxC;
    const counts = { numbers: 0, quotes: 0, contacts: 0 };
    items.forEach(function (i) { if (i.kind === 'quote') counts.quotes++; else if (i.kind === 'contact') counts.contacts++; else counts.numbers++; });
    // Verdict consistency: when Veto flags, pauses or blocks, an explanation must not reassure ("this is fine", "no
    // fees", "c'est gratuit"). Words inside a quote of the page, after "the page says", or negated do not count.
    const action = report && report.decision ? report.decision.action : null;
    const reassuring = action === 'flag' || action === 'pause' || action === 'block' ? reassurance(text, insideQuote) : [];
    reassuring.forEach(function (r) { unsupported.push(r.text); });
    return { ok: !empty && !tooLong && unsupported.length === 0 && !wrongLang, unsupported: unsupported, items: items, counts: counts, wrongLang: wrongLang, empty: empty, tooLong: tooLong, sentences: nSent, reassuring: reassuring };
  }

  const RE_REASSURE = new RegExp([
    // EN
    "\\b(?:is|are|looks?|seems?|it's|it is|that's|that is|this is|they're)\\s+(?:(?:totally|completely|perfectly|quite|pretty|absolutely|probably)\\s+)?(?:fine|ok|okay|safe|honest|legit(?:imate)?|fair|harmless|trustworthy|free|a good deal)\\b",
    "\\bnothing to worry about\\b", "\\bno (?:need to worry|problem|catch|risk|tricks?)\\b", "\\b(?:no|without any|without) (?:hidden |extra )?(?:fees?|costs?|charges?)\\b",
    "\\bfor free\\b", "\\bcosts? nothing\\b", "\\b(?:you can|feel free to|go ahead and) (?:safely |just )?(?:buy|pay|continue|sign up|accept|subscribe)\\b",
    // NL
    "\\b(?:is|lijkt|lijken|zijn|ziet er)\\s+(?:(?:helemaal|volledig|best|gewoon|perfect)\\s+)?(?:prima|ok[eé]?|in orde|veilig|eerlijk|betrouwbaar|gratis|onschuldig)\\b",
    "\\bgeen (?:verborgen |extra )?kosten\\b", "\\bniets (?:aan de hand|om je zorgen over te maken)\\b", "\\bgeen (?:probleem|zorgen|addertje)\\b",
    "\\bgratis\\b(?!\\s*(?:proef|periode|maand|week|dagen|trial))", "\\bkost(?:en)? niets\\b", "\\bje kunt (?:gerust|veilig|zonder zorgen)\\b",
    // FR
    "\\b(?:est|semble|sont|paraît|c'est|c’est)\\s+(?:(?:tout à fait|totalement|parfaitement|bien)\\s+)?(?:ok|correct|sûr|sans risque|honnête|fiable|gratuit|légitime|une bonne affaire)\\b",
    "\\bsans (?:aucuns? )?frais\\b", "\\baucuns? frais\\b", "\\brien à craindre\\b", "\\bpas de (?:souci|problème|piège|frais)\\b",
    "\\bgratuit(?:e|s|es)?\\b(?!\\s*(?:pendant|d'essai|d’essai))", "\\bne coûte rien\\b", "\\bvous pouvez (?:acheter|payer|continuer|accepter) (?:sans crainte|en toute (?:confiance|sécurité))\\b"
  ].join('|'), 'gi');
  const RE_NEG_BEFORE = /(?:\bnot|n't|n’t|\bniet|\bgeen|\bpas|\bjamais|\bnever|\bno longer|\bniet meer|\bplus|\bnooit)\s+(?:\S+\s+){0,2}$/i;
  const RE_REPORTED = /\b(?:says?|claims?|promises?|calls? (?:it|this)|advertis\w*|zegt|beweert|belooft|noemt|(?:il|elle|on|qui|page) dit|dit que|affirme|prétend|promet|annonce|indique|essai|proef\w*|trial)\b[^.!?]*$/i;
  function reassurance(text, insideQuote) {
    const out = [];
    RE_REASSURE.lastIndex = 0;
    let m;
    while ((m = RE_REASSURE.exec(text))) {
      const i = m.index;
      if (insideQuote(i)) continue;
      const before = text.slice(Math.max(0, i - 160), i);
      const sentence = before.split(/[.!?…]\s/).pop();
      if (RE_NEG_BEFORE.test(sentence) || RE_REPORTED.test(sentence)) continue;
      out.push({ text: m[0], index: i });
    }
    return out;
  }

  return {
    explain: {
      version: VERSION,
      langs: LANGS.slice(),
      langName: function (l) { return LANG_NAME[norm(l)]; },
      buildPrompt: buildPrompt,
      facts: factsText,
      check: check,
      template: template,
      detectLang: function (t) { return detectLang(t).lang; },
      _tokens: tokens,
      _quotes: quotes
    }
  };
});
